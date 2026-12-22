import { and, desc, eq, inArray, notInArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { activeJobWhere } from "@/db/queries/active-job-where";
import {
  applications,
  candidateBlockedCompanies,
  candidateBlockedDomains,
  candidateProfiles,
  companyTrustMetrics,
  JOB_LEVELS,
  jobSkills,
  jobs,
  members,
  organizations,
  skills,
  type JobLevel,
  type JobSkillRequirementType,
  type WorkingForm,
} from "@/db/schema";
import {
  computeDeterministicSkillMatch,
  type JobMatchSkill,
} from "@/features/ai/skill-matcher";
import { normalizeEmailDomain } from "@/features/candidate/privacy/matcher";
import {
  mapTrustMetricsSummary,
  type PublicJobCardItem,
  type PublicJobSkill,
} from "@/features/jobs/queries";

const RECOMMENDATION_POOL_LIMIT = 60;
const DEFAULT_RECOMMENDATION_LIMIT = 4;
const MAX_RECOMMENDATION_LIMIT = 12;

const LEVEL_INDEX: ReadonlyMap<JobLevel, number> = new Map(
  JOB_LEVELS.map((lv, index) => [lv, index])
);

export interface CandidateMatchSkillInput {
  name?: string | null;
  slug?: string | null;
}

export interface CandidateMatchProjectInput {
  name?: string | null;
  techStack?: string | null;
}

export interface CandidateMatchExperienceInput {
  title?: string | null;
  role?: string | null;
  summary?: string | null;
}

export interface CandidateMatchProfile {
  headline?: string | null;
  bio?: string | null;
  level?: JobLevel | null;
  preferredCitySlug?: string | null;
  preferredWorkingForm?: WorkingForm | null;
  expectedSalaryVndGross?: number | null;
  skills?: readonly CandidateMatchSkillInput[] | null;
  projects?: readonly CandidateMatchProjectInput[] | null;
  workExperience?: readonly CandidateMatchExperienceInput[] | null;
}

export interface ScoreableJobInput {
  level: JobLevel;
  citySlug: string;
  workingForm: WorkingForm;
  isNegotiable: boolean;
  salaryMinVndGrossEquiv: number | null;
  salaryMaxVndGrossEquiv: number | null;
  skills: readonly JobMatchSkill[];
}

export interface JobProfileMatchResult {
  score: number;
  skillScore: number;
  levelScore: number;
  locationScore: number;
  salaryScore: number;
  matchedSkills: string[];
  missingMustHaveSkills: string[];
}

export interface RecommendedJobItem extends PublicJobCardItem {
  match: JobProfileMatchResult;
}

export interface PersonalizedJobsResult {
  hasProfileSignal: boolean;
  items: RecommendedJobItem[];
}

function readOptionalString(record: Record<string, unknown>, key: string): string | null {
  const val = record[key];
  return typeof val === "string" && val.trim().length > 0 ? val.trim() : null;
}

function parseProfileSkills(raw: Record<string, unknown>[] | null | undefined): CandidateMatchSkillInput[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const items: CandidateMatchSkillInput[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const name = readOptionalString(entry, "name");
    const slug = readOptionalString(entry, "slug");
    if (name || slug) {
      items.push({ name, slug });
    }
  }
  return items;
}

function parseProfileProjects(
  raw: Record<string, unknown>[] | null | undefined
): CandidateMatchProjectInput[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const items: CandidateMatchProjectInput[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const name = readOptionalString(entry, "name");
    const techStack = readOptionalString(entry, "techStack");
    if (name || techStack) {
      items.push({ name, techStack });
    }
  }
  return items;
}

function parseProfileExperience(
  raw: Record<string, unknown>[] | null | undefined
): CandidateMatchExperienceInput[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const items: CandidateMatchExperienceInput[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const title = readOptionalString(entry, "title");
    const role = readOptionalString(entry, "role");
    const summary = readOptionalString(entry, "summary");
    if (title || role || summary) {
      items.push({ title, role, summary });
    }
  }
  return items;
}

export function extractCandidateMatchProfile(
  row: {
    headline: string | null;
    bio: string | null;
    level: JobLevel | null;
    preferredCitySlug: string | null;
    preferredWorkingForm: WorkingForm | null;
    expectedSalaryVndGross: number | null;
    skillsJson: Record<string, unknown>[] | null;
    projectsJson: Record<string, unknown>[] | null;
    workExperienceJson: Record<string, unknown>[] | null;
  } | null | undefined
): CandidateMatchProfile | null {
  if (!row) {
    return null;
  }

  return {
    headline: row.headline,
    bio: row.bio,
    level: row.level,
    preferredCitySlug: row.preferredCitySlug,
    preferredWorkingForm: row.preferredWorkingForm,
    expectedSalaryVndGross: row.expectedSalaryVndGross,
    skills: parseProfileSkills(row.skillsJson),
    projects: parseProfileProjects(row.projectsJson),
    workExperience: parseProfileExperience(row.workExperienceJson),
  };
}

/**
 * Returns true if the candidate has enough structured profile signal
 * to rank personalized job recommendations meaningfully.
 */
export function hasCandidateProfileSignal(
  profile: CandidateMatchProfile | null | undefined
): boolean {
  if (!profile) {
    return false;
  }
  if ((profile.skills?.length ?? 0) > 0) {
    return true;
  }
  if (profile.level) {
    return true;
  }
  if (profile.preferredCitySlug || profile.preferredWorkingForm) {
    return true;
  }
  if (
    typeof profile.expectedSalaryVndGross === "number" &&
    Number.isFinite(profile.expectedSalaryVndGross) &&
    profile.expectedSalaryVndGross > 0
  ) {
    return true;
  }
  if (profile.headline && profile.headline.trim().length >= 3) {
    return true;
  }
  return false;
}

export function buildProfileSkillText(profile: CandidateMatchProfile): string {
  const tokens: string[] = [];

  for (const skill of profile.skills ?? []) {
    if (skill.name?.trim()) {
      tokens.push(skill.name.trim());
    }
    if (skill.slug?.trim()) {
      tokens.push(skill.slug.trim());
    }
  }

  if (profile.headline?.trim()) {
    tokens.push(profile.headline.trim());
  }
  if (profile.bio?.trim()) {
    tokens.push(profile.bio.trim());
  }

  for (const project of profile.projects ?? []) {
    if (project.techStack?.trim()) {
      tokens.push(project.techStack.trim());
    }
    if (project.name?.trim()) {
      tokens.push(project.name.trim());
    }
  }

  for (const exp of profile.workExperience ?? []) {
    if (exp.title?.trim()) {
      tokens.push(exp.title.trim());
    }
    if (exp.role?.trim()) {
      tokens.push(exp.role.trim());
    }
  }

  return tokens.join(" , ");
}

function computeLevelScore(jobLevel: JobLevel, profileLevel: JobLevel | null | undefined): number {
  if (!profileLevel) {
    return 0;
  }
  const jobIdx = LEVEL_INDEX.get(jobLevel);
  const profileIdx = LEVEL_INDEX.get(profileLevel);
  if (jobIdx === undefined || profileIdx === undefined) {
    return 0;
  }
  const distance = Math.abs(jobIdx - profileIdx);
  if (distance === 0) {
    return 15;
  }
  if (distance === 1) {
    return 8;
  }
  if (distance === 2) {
    return 3;
  }
  return 0;
}

function computeLocationAndWorkingFormScore(
  job: Pick<ScoreableJobInput, "citySlug" | "workingForm">,
  profile: Pick<CandidateMatchProfile, "preferredCitySlug" | "preferredWorkingForm">
): number {
  if (job.workingForm === "remote") {
    return profile.preferredWorkingForm === "remote" ? 15 : 12;
  }

  let score = 0;
  const preferredCity = profile.preferredCitySlug?.trim().toLowerCase() ?? null;
  const jobCity = job.citySlug.trim().toLowerCase();

  if (preferredCity) {
    if (preferredCity === jobCity || preferredCity === "toan-quoc" || jobCity === "toan-quoc") {
      score += 10;
    }
  }

  if (profile.preferredWorkingForm) {
    if (profile.preferredWorkingForm === job.workingForm) {
      score += 5;
    } else if (profile.preferredWorkingForm !== "remote") {
      score += 2;
    }
  }

  return Math.min(15, score);
}

function computeSalaryScore(
  job: Pick<
    ScoreableJobInput,
    "isNegotiable" | "salaryMinVndGrossEquiv" | "salaryMaxVndGrossEquiv"
  >,
  expectedSalaryVndGross: number | null | undefined
): number {
  if (
    expectedSalaryVndGross === null ||
    expectedSalaryVndGross === undefined ||
    !Number.isFinite(expectedSalaryVndGross) ||
    expectedSalaryVndGross <= 0
  ) {
    return 5;
  }

  if (
    job.isNegotiable ||
    (job.salaryMinVndGrossEquiv === null && job.salaryMaxVndGrossEquiv === null)
  ) {
    return 5;
  }

  const jobMax = job.salaryMaxVndGrossEquiv ?? job.salaryMinVndGrossEquiv;
  if (jobMax === null || !Number.isFinite(jobMax) || jobMax <= 0) {
    return 5;
  }

  if (jobMax >= expectedSalaryVndGross) {
    return 10;
  }
  if (jobMax >= expectedSalaryVndGross * 0.85) {
    return 6;
  }
  if (jobMax >= expectedSalaryVndGross * 0.7) {
    return 3;
  }
  return 0;
}

/**
 * Deterministic 100-point job-to-candidate profile scorer (0 LLM tokens):
 * - 60% Skill overlap via `computeDeterministicSkillMatch`
 * - 15% Level fit (exact +15, +-1 +8, +-2 +3)
 * - 15% City / WorkingForm fit (remote always >= +12)
 * - 10% Salary alignment against candidate expected VND Gross
 */
export function scoreJobForCandidateProfile(
  job: ScoreableJobInput,
  profile: CandidateMatchProfile
): JobProfileMatchResult {
  const profileText = buildProfileSkillText(profile);
  const skillMatch = computeDeterministicSkillMatch({
    rawText: profileText,
    jobSkills: job.skills,
  });

  const skillScore =
    job.skills.length > 0 && profileText.trim().length > 0
      ? Math.round((skillMatch.score / 100) * 60)
      : 0;
  const levelScore = computeLevelScore(job.level, profile.level);
  const locationScore = computeLocationAndWorkingFormScore(job, profile);
  const salaryScore = computeSalaryScore(job, profile.expectedSalaryVndGross);

  const totalScore = Math.max(0, Math.min(100, skillScore + levelScore + locationScore + salaryScore));

  return {
    score: totalScore,
    skillScore,
    levelScore,
    locationScore,
    salaryScore,
    matchedSkills: [...skillMatch.mustHaveMatched, ...skillMatch.niceToHaveMatched],
    missingMustHaveSkills: skillMatch.mustHaveMissing,
  };
}

function orgMatchesBlockedDomains(
  org: { verifiedEmailDomains: string[] | null; websiteUrl: string | null },
  blockedDomainSet: ReadonlySet<string>
): boolean {
  if (blockedDomainSet.size === 0) {
    return false;
  }
  for (const domain of org.verifiedEmailDomains ?? []) {
    const normalized = normalizeEmailDomain(domain);
    if (normalized && blockedDomainSet.has(normalized)) {
      return true;
    }
  }
  if (org.websiteUrl) {
    const websiteDomain = normalizeEmailDomain(org.websiteUrl);
    if (websiteDomain && blockedDomainSet.has(websiteDomain)) {
      return true;
    }
  }
  return false;
}

/**
 * Returns personalized active IT job recommendations for a signed-in candidate.
 * Strictly enforces:
 * - `activeJobWhere(now)` SSOT visibility
 * - Candidate privacy filters (`candidate_blocked_companies` + `candidate_blocked_domains`)
 * - Excludes jobs where the candidate already has an active application
 * - Pool capped at 60 active jobs, every `Promise.all` batch <= 4 DB queries (PM-011)
 */
export async function getPersonalizedJobsForCandidate(
  userId: string,
  options?: { limit?: number; now?: Date }
): Promise<PersonalizedJobsResult> {
  const now = options?.now ?? new Date();
  const limit = Math.min(
    MAX_RECOMMENDATION_LIMIT,
    Math.max(1, Math.floor(options?.limit ?? DEFAULT_RECOMMENDATION_LIMIT))
  );

  // Batch 1: 4 concurrent queries (<= 4 PM-011 budget)
  const [profileRows, blockedCompanyRows, blockedDomainRows, activeApplicationRows] =
    await Promise.all([
      db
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
        .where(eq(candidateProfiles.userId, userId))
        .limit(1),
      db
        .select({ organizationId: candidateBlockedCompanies.organizationId })
        .from(candidateBlockedCompanies)
        .where(eq(candidateBlockedCompanies.candidateUserId, userId)),
      db
        .select({ emailDomain: candidateBlockedDomains.emailDomain })
        .from(candidateBlockedDomains)
        .where(eq(candidateBlockedDomains.candidateUserId, userId)),
      db
        .select({ jobId: applications.jobId })
        .from(applications)
        .where(
          and(
            eq(applications.candidateUserId, userId),
            eq(applications.lifecycleState, "active")
          )
        ),
    ]);

  const profile = extractCandidateMatchProfile(profileRows[0]);
  if (!profile || !hasCandidateProfileSignal(profile)) {
    return { hasProfileSignal: false, items: [] };
  }

  const blockedOrgIds = new Set<string>(blockedCompanyRows.map((row) => row.organizationId));
  const blockedDomainSet = new Set<string>();
  for (const row of blockedDomainRows) {
    const normalized = normalizeEmailDomain(row.emailDomain);
    if (normalized) {
      blockedDomainSet.add(normalized);
    }
  }

  // Resolve organizations whose member workEmailDomain matches any blocked domain (single query)
  if (blockedDomainSet.size > 0) {
    const blockedDomainsList = Array.from(blockedDomainSet);
    const memberDomainMatches = await db
      .select({ organizationId: members.organizationId })
      .from(members)
      .where(sql`lower(${members.workEmailDomain}) IN (${sql.join(blockedDomainsList.map((d) => sql`${d}`), sql`, `)})`);

    for (const match of memberDomainMatches) {
      blockedOrgIds.add(match.organizationId);
    }
  }

  const activeAppliedJobIds = Array.from(new Set(activeApplicationRows.map((row) => row.jobId)));
  const blockedOrgIdList = Array.from(blockedOrgIds);

  const conditions = [activeJobWhere(now)];
  if (blockedOrgIdList.length > 0) {
    conditions.push(notInArray(jobs.organizationId, blockedOrgIdList));
  }
  if (activeAppliedJobIds.length > 0) {
    conditions.push(notInArray(jobs.id, activeAppliedJobIds));
  }

  // Batch 2: single pool query (<= 60 active jobs)
  const rawJobs = await db
    .select({
      id: jobs.id,
      slug: jobs.slug,
      title: jobs.title,
      level: jobs.level,
      workingForm: jobs.workingForm,
      citySlug: jobs.citySlug,
      address: jobs.address,
      salaryCurrency: jobs.salaryCurrency,
      salaryType: jobs.salaryType,
      salaryMin: jobs.salaryMin,
      salaryMax: jobs.salaryMax,
      isNegotiable: jobs.isNegotiable,
      salaryMinVndGrossEquiv: jobs.salaryMinVndGrossEquiv,
      salaryMaxVndGrossEquiv: jobs.salaryMaxVndGrossEquiv,
      benefits: jobs.benefits,
      headcount: jobs.headcount,
      hiredCount: jobs.hiredCount,
      status: jobs.status,
      publishedAt: jobs.publishedAt,
      deadlineAt: jobs.deadlineAt,
      orgId: organizations.id,
      orgName: organizations.name,
      orgSlug: organizations.slug,
      orgLogoUrl: organizations.logoUrl,
      orgCitySlug: organizations.citySlug,
      orgCompanyModel: organizations.companyModel,
      orgCompanySize: organizations.companySize,
      orgVerificationStatus: organizations.verificationStatus,
      orgVerifiedEmailDomains: organizations.verifiedEmailDomains,
      orgWebsiteUrl: organizations.websiteUrl,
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
    .where(and(...conditions))
    .orderBy(desc(jobs.publishedAt), desc(jobs.id))
    .limit(RECOMMENDATION_POOL_LIMIT);

  const visibleJobs = rawJobs.filter(
    (row) =>
      !orgMatchesBlockedDomains(
        {
          verifiedEmailDomains: row.orgVerifiedEmailDomains,
          websiteUrl: row.orgWebsiteUrl,
        },
        blockedDomainSet
      )
  );

  if (visibleJobs.length === 0) {
    return { hasProfileSignal: true, items: [] };
  }

  // Batch 3: single batched skills query (zero N+1)
  const poolJobIds = visibleJobs.map((row) => row.id);
  const skillRows = await db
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
    .where(inArray(jobSkills.jobId, poolJobIds));

  const publicSkillsByJob = new Map<string, PublicJobSkill[]>();
  const matchSkillsByJob = new Map<string, JobMatchSkill[]>();

  for (const row of skillRows) {
    const publicList = publicSkillsByJob.get(row.jobId) ?? [];
    publicList.push({
      id: row.skillId,
      name: row.skillName,
      canonicalSlug: row.skillCanonicalSlug,
      category: row.skillCategory,
      requirementType: row.requirementType as JobSkillRequirementType,
    });
    publicSkillsByJob.set(row.jobId, publicList);

    const matchList = matchSkillsByJob.get(row.jobId) ?? [];
    matchList.push({
      name: row.skillName,
      canonicalSlug: row.skillCanonicalSlug,
      aliases: row.skillAliases,
      requirementType: row.requirementType as JobSkillRequirementType,
    });
    matchSkillsByJob.set(row.jobId, matchList);
  }

  const scored: RecommendedJobItem[] = visibleJobs.map((row) => {
    const jobPublicSkills = publicSkillsByJob.get(row.id) ?? [];
    const jobMatchSkills = matchSkillsByJob.get(row.id) ?? [];
    const match = scoreJobForCandidateProfile(
      {
        level: row.level,
        citySlug: row.citySlug,
        workingForm: row.workingForm,
        isNegotiable: row.isNegotiable,
        salaryMinVndGrossEquiv: row.salaryMinVndGrossEquiv,
        salaryMaxVndGrossEquiv: row.salaryMaxVndGrossEquiv,
        skills: jobMatchSkills,
      },
      profile
    );

    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      level: row.level,
      workingForm: row.workingForm,
      citySlug: row.citySlug,
      address: row.address,
      salaryCurrency: row.salaryCurrency,
      salaryType: row.salaryType,
      salaryMin: row.salaryMin,
      salaryMax: row.salaryMax,
      isNegotiable: row.isNegotiable,
      salaryMinVndGrossEquiv: row.salaryMinVndGrossEquiv,
      salaryMaxVndGrossEquiv: row.salaryMaxVndGrossEquiv,
      benefits: row.benefits,
      headcount: row.headcount,
      hiredCount: row.hiredCount,
      status: row.status,
      publishedAt: row.publishedAt,
      deadlineAt: row.deadlineAt,
      organization: {
        id: row.orgId,
        name: row.orgName,
        slug: row.orgSlug,
        logoUrl: row.orgLogoUrl,
        citySlug: row.orgCitySlug,
        companyModel: row.orgCompanyModel,
        companySize: row.orgCompanySize,
        verificationStatus: row.orgVerificationStatus,
        hasVerifiedDomain: (row.orgVerifiedEmailDomains?.length ?? 0) > 0,
        verifiedEmailDomains: row.orgVerifiedEmailDomains,
        trustMetrics: mapTrustMetricsSummary(row),
      },
      skills: jobPublicSkills,
      match,
    };
  });

  scored.sort((a, b) => {
    if (b.match.score !== a.match.score) {
      return b.match.score - a.match.score;
    }
    const timeA = a.publishedAt ? a.publishedAt.getTime() : 0;
    const timeB = b.publishedAt ? b.publishedAt.getTime() : 0;
    if (timeB !== timeA) {
      return timeB - timeA;
    }
    return a.id.localeCompare(b.id);
  });

  return {
    hasProfileSignal: true,
    items: scored.slice(0, limit),
  };
}
