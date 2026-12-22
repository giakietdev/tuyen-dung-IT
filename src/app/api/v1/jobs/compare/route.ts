import { and, eq, inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { activeJobWhere } from "@/db/queries/active-job-where";
import {
  candidateProfiles,
  companyTrustMetrics,
  jobSkills,
  jobs,
  organizations,
  skills,
  type JobSkillRequirementType,
} from "@/db/schema";
import { extractClientIp } from "@/features/agent-readiness/catalog";
import type { JobMatchSkill } from "@/features/ai/skill-matcher";
import { mapTrustMetricsSummary, type PublicJobSkill } from "@/features/jobs/queries";
import {
  extractCandidateMatchProfile,
  hasCandidateProfileSignal,
  scoreJobForCandidateProfile,
  type JobProfileMatchResult,
} from "@/features/jobs/recommendations";
import { getCompanyReviewsSummaryMap } from "@/features/reviews/queries";
import { formatSalaryDisplay, grossToNet2026 } from "@/features/salary/calculator-2026";
import { auth } from "@/lib/auth";
import { MAX_COMPARE_JOBS } from "@/lib/constants";
import { getLocationBySlug } from "@/lib/locations";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS: Readonly<Record<string, string>> = {
  "Cache-Control": "private, no-store",
};

const compareIdsSchema = z
  .array(z.string().uuid("Mã việc làm không hợp lệ."))
  .min(1, "Cần ít nhất 1 việc làm để so sánh.")
  .max(MAX_COMPARE_JOBS, `Chỉ có thể so sánh tối đa ${MAX_COMPARE_JOBS} việc làm.`);

function parseIdsParam(url: URL): string[] {
  const rawValues = url.searchParams.getAll("ids");
  const collected: string[] = [];
  const seen = new Set<string>();

  for (const raw of rawValues) {
    for (const part of raw.split(",")) {
      const trimmed = part.trim();
      if (trimmed.length > 0 && !seen.has(trimmed)) {
        seen.add(trimmed);
        collected.push(trimmed);
      }
    }
  }
  return collected;
}

export interface CompareJobItemDto {
  id: string;
  slug: string;
  title: string;
  level: string;
  workingForm: string;
  citySlug: string;
  isNegotiable: boolean;
  salaryDisplay: {
    primaryText: string;
    typeLabel: string;
  };
  salaryMinVndGrossEquiv: number | null;
  salaryMaxVndGrossEquiv: number | null;
  net2026Estimate: {
    minNetVnd: number | null;
    maxNetVnd: number | null;
  } | null;
  organization: {
    id: string;
    name: string;
    slug: string;
    logoUrl: string | null;
    hasVerifiedDomain: boolean;
    trustMetrics: {
      responseRate90d: number | null;
      medianResponseHours90d: number | null;
      sampleQualified: boolean;
    } | null;
    reviewSummary: {
      displayState: string;
      bayesianScore: number | null;
      recommendRate: number | null;
      totalCount: number;
      verifiedCount: number;
    };
  };
  skills: PublicJobSkill[];
  profileMatch: JobProfileMatchResult | null;
}

export async function GET(request: Request) {
  const ip = extractClientIp(request);
  const limit = await checkRateLimit("api", ip);
  if (!limit.allowed) {
    const retryAfter = Math.max(1, Math.ceil((limit.resetAt - Date.now()) / 1000));
    return NextResponse.json(
      { success: false, error: "Rate limit exceeded." },
      {
        status: 429,
        headers: {
          ...NO_STORE_HEADERS,
          "Retry-After": String(retryAfter),
        },
      }
    );
  }

  const url = new URL(request.url);
  const parsedIds = compareIdsSchema.safeParse(parseIdsParam(url));
  if (!parsedIds.success) {
    return NextResponse.json(
      {
        success: false,
        error: parsedIds.error.issues[0]?.message ?? "Tham số ids không hợp lệ.",
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const ids = parsedIds.data;
  const now = new Date();

  let sessionUserId: string | null = null;
  try {
    const session = await auth.api.getSession({ headers: request.headers });
    sessionUserId = session?.user?.id ?? null;
  } catch {
    sessionUserId = null;
  }

  // Query 1: Fetch active jobs matching requested UUIDs via activeJobWhere(now)
  const rawJobs = await db
    .select({
      id: jobs.id,
      slug: jobs.slug,
      title: jobs.title,
      level: jobs.level,
      workingForm: jobs.workingForm,
      citySlug: jobs.citySlug,
      salaryCurrency: jobs.salaryCurrency,
      salaryType: jobs.salaryType,
      salaryMin: jobs.salaryMin,
      salaryMax: jobs.salaryMax,
      isNegotiable: jobs.isNegotiable,
      salaryMinVndGrossEquiv: jobs.salaryMinVndGrossEquiv,
      salaryMaxVndGrossEquiv: jobs.salaryMaxVndGrossEquiv,
      orgId: organizations.id,
      orgName: organizations.name,
      orgSlug: organizations.slug,
      orgLogoUrl: organizations.logoUrl,
      orgVerifiedEmailDomains: organizations.verifiedEmailDomains,
      trustTotalApps90d: companyTrustMetrics.totalApps90d,
      trustRespondedApps14d90d: companyTrustMetrics.respondedApps14d90d,
      trustResponseRate90d: companyTrustMetrics.responseRate90d,
      trustMedianResponseHours90d: companyTrustMetrics.medianResponseHours90d,
      trustSampleQualified: companyTrustMetrics.sampleQualified,
      trustComputedAt: companyTrustMetrics.computedAt,
    })
    .from(jobs)
    .innerJoin(organizations, eq(jobs.organizationId, organizations.id))
    .leftJoin(companyTrustMetrics, eq(companyTrustMetrics.organizationId, organizations.id))
    .where(and(activeJobWhere(now), inArray(jobs.id, ids)));

  if (rawJobs.length === 0) {
    return NextResponse.json({ success: true, items: [] }, { status: 200, headers: NO_STORE_HEADERS });
  }

  const fetchedJobIds = rawJobs.map((row) => row.id);
  const orgIds = Array.from(new Set(rawJobs.map((row) => row.orgId)));

  // Batch 2: <= 3 concurrent queries (job_skills + Blind Vault reviews + optional candidate profile)
  const [skillRows, reviewSummaryMap, profileRows] = await Promise.all([
    db
      .select({
        jobId: jobSkills.jobId,
        requirementType: jobSkills.requirementType,
        skillId: skills.id,
        skillName: skills.name,
        skillCanonicalSlug: skills.canonicalSlug,
        skillCategory: skills.category,
        skillAliases: skills.aliases,
      })
      .from(jobSkills)
      .innerJoin(skills, eq(jobSkills.skillId, skills.id))
      .where(inArray(jobSkills.jobId, fetchedJobIds)),
    getCompanyReviewsSummaryMap(orgIds, now),
    sessionUserId
      ? db
          .select({
            headline: candidateProfiles.headline,
            bio: candidateProfiles.bio,
            level: candidateProfiles.level,
            preferredCitySlug: candidateProfiles.preferredCitySlug,
            preferredWorkingForm: candidateProfiles.preferredWorkingForm,
            expectedSalaryVndGross: candidateProfiles.expectedSalaryVndGross,
            skillsJson: candidateProfiles.skillsJson,
            projectsJson: candidateProfiles.projectsJson,
            workExperienceJson: candidateProfiles.workExperienceJson,
          })
          .from(candidateProfiles)
          .where(eq(candidateProfiles.userId, sessionUserId))
          .limit(1)
      : Promise.resolve([]),
  ]);

  const candidateProfile = extractCandidateMatchProfile(profileRows[0]);
  const canScoreProfile = Boolean(candidateProfile && hasCandidateProfileSignal(candidateProfile));

  const publicSkillsByJob = new Map<string, PublicJobSkill[]>();
  const matchSkillsByJob = new Map<string, JobMatchSkill[]>();

  for (const row of skillRows) {
    const list = publicSkillsByJob.get(row.jobId) ?? [];
    list.push({
      id: row.skillId,
      name: row.skillName,
      canonicalSlug: row.skillCanonicalSlug,
      category: row.skillCategory,
      requirementType: row.requirementType as JobSkillRequirementType,
    });
    publicSkillsByJob.set(row.jobId, list);

    const matchList = matchSkillsByJob.get(row.jobId) ?? [];
    matchList.push({
      name: row.skillName,
      canonicalSlug: row.skillCanonicalSlug,
      aliases: row.skillAliases,
      requirementType: row.requirementType as JobSkillRequirementType,
    });
    matchSkillsByJob.set(row.jobId, matchList);
  }

  const rowById = new Map(rawJobs.map((row) => [row.id, row]));
  const items: CompareJobItemDto[] = [];

  for (const requestedId of ids) {
    const row = rowById.get(requestedId);
    if (!row) continue;

    const salaryDisplay = formatSalaryDisplay({
      salaryCurrency: row.salaryCurrency,
      salaryType: row.salaryType,
      salaryMin: row.salaryMin,
      salaryMax: row.salaryMax,
      isNegotiable: row.isNegotiable,
    });

    const region = getLocationBySlug(row.citySlug)?.region ?? 1;
    let net2026Estimate: CompareJobItemDto["net2026Estimate"] = null;
    if (
      !row.isNegotiable &&
      (row.salaryMinVndGrossEquiv !== null || row.salaryMaxVndGrossEquiv !== null)
    ) {
      net2026Estimate = {
        minNetVnd:
          row.salaryMinVndGrossEquiv !== null
            ? grossToNet2026({
                grossVnd: row.salaryMinVndGrossEquiv,
                dependents: 0,
                region,
                effectiveDate: now,
              }).netVnd
            : null,
        maxNetVnd:
          row.salaryMaxVndGrossEquiv !== null
            ? grossToNet2026({
                grossVnd: row.salaryMaxVndGrossEquiv,
                dependents: 0,
                region,
                effectiveDate: now,
              }).netVnd
            : null,
      };
    }

    const trust = mapTrustMetricsSummary(row);
    const review = reviewSummaryMap.get(row.orgId);
    const jobPublicSkills = publicSkillsByJob.get(row.id) ?? [];
    const jobMatchSkills = matchSkillsByJob.get(row.id) ?? [];

    const profileMatch =
      canScoreProfile && candidateProfile
        ? scoreJobForCandidateProfile(
            {
              level: row.level,
              citySlug: row.citySlug,
              workingForm: row.workingForm,
              isNegotiable: row.isNegotiable,
              salaryMinVndGrossEquiv: row.salaryMinVndGrossEquiv,
              salaryMaxVndGrossEquiv: row.salaryMaxVndGrossEquiv,
              skills: jobMatchSkills,
            },
            candidateProfile
          )
        : null;

    items.push({
      id: row.id,
      slug: row.slug,
      title: row.title,
      level: row.level,
      workingForm: row.workingForm,
      citySlug: row.citySlug,
      isNegotiable: row.isNegotiable,
      salaryDisplay,
      salaryMinVndGrossEquiv: row.salaryMinVndGrossEquiv,
      salaryMaxVndGrossEquiv: row.salaryMaxVndGrossEquiv,
      net2026Estimate,
      organization: {
        id: row.orgId,
        name: row.orgName,
        slug: row.orgSlug,
        logoUrl: row.orgLogoUrl,
        hasVerifiedDomain: (row.orgVerifiedEmailDomains?.length ?? 0) > 0,
        trustMetrics: trust
          ? {
              responseRate90d: trust.responseRate90d,
              medianResponseHours90d: trust.medianResponseHours90d,
              sampleQualified: trust.sampleQualified,
            }
          : null,
        reviewSummary: {
          displayState: review?.displayState ?? "insufficient",
          bayesianScore: review?.bayesianScore ?? null,
          recommendRate: review?.recommendRate ?? null,
          totalCount: review?.totalCount ?? 0,
          verifiedCount: review?.verifiedCount ?? 0,
        },
      },
      skills: jobPublicSkills,
      profileMatch,
    });
  }

  return NextResponse.json({ success: true, items }, { status: 200, headers: NO_STORE_HEADERS });
}
