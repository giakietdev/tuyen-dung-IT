import { cache } from "react";
import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { db } from "@/db";
import { activeJobWhere } from "@/db/queries/active-job-where";
import {
  aiAnalysisCache,
  auditLogs,
  companyReviews,
  jobScreeningQuestions,
  jobSkills,
  jobs,
  members,
  organizations,
  reportsFeedbacks,
  skills,
  users,
  type CompanyModel,
  type CompanySize,
  type JobLevel,
  type JobSkillRequirementType,
  type JobStatus,
  type OrgVerificationStatus,
  type SalaryCurrency,
  type SalaryType,
  type ScreeningAnswerType,
  type WorkingForm,
} from "@/db/schema";
import { sanitizeRichHtml } from "@/lib/sanitize-html";
import type { OrgKybTier0Summary } from "@/features/admin/ai-types";
import { computeOrgKybTier0ForBatch } from "@/features/admin/kyb-signals";
import { lintJdQuality, type JdLintResult } from "@/features/ai/jd-assistant";

export interface AdminModerationSummary {
  pendingOrgsCount: number;
  verifiedOrgsCount: number;
  suspendedOrgsCount: number;
  totalOrgsCount: number;
  pendingJobsCount: number;
  activeJobsCount: number;
  pausedJobsCount: number;
  totalJobsCount: number;
  totalUsersCount: number;
  bannedUsersCount: number;
  openReportsCount: number;
  pendingReviewsCount: number;
}

export interface AdminOrganizationListItem {
  id: string;
  name: string;
  slug: string;
  logoUrl?: string | null;
  websiteUrl: string | null;
  googleMapsUrl?: string | null;
  previousNames?: string[];
  citySlug: string | null;
  address?: string | null;
  taxCode: string | null;
  companyModel: CompanyModel | null;
  companySize: CompanySize | null;
  workingTime?: string | null;
  overtimePolicy?: string | null;
  descriptionHtml?: string | null;
  verificationStatus: OrgVerificationStatus;
  verifiedEmailDomains: string[];
  verifiedAt: Date | null;
  bannedAt: Date | null;
  banReason: string | null;
  freeActiveJobLimit: number;
  freeMonthlyPublishCap: number;
  dailyTalentInviteCap: number;
  jobsCount: number;
  membersCount: number;
  owner?: {
    name: string;
    email: string;
  } | null;
  kybTier0?: OrgKybTier0Summary;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminJobSkillItem {
  id: string;
  name: string;
  requirementType: JobSkillRequirementType;
}

export interface AdminJobScreeningQuestionItem {
  id: string;
  questionText: string;
  answerType: ScreeningAnswerType;
  optionsJson: string[] | null;
  isRequired: boolean;
  isKnockout: boolean;
  knockoutExpectedAnswer: string | null;
}

export interface AdminJobScamSummary {
  riskLevel: "low" | "medium" | "high" | null;
  decision: string | null;
  deterministicOverride: boolean;
  matchedRules: string[];
  reasons: string[];
  modelName: string;
  createdAt: Date;
}

export interface AdminJobListItem {
  id: string;
  title: string;
  slug: string;
  status: JobStatus;
  level: JobLevel;
  workingForm: WorkingForm;
  citySlug: string;
  salaryCurrency: SalaryCurrency;
  salaryType: SalaryType;
  salaryMin: number | null;
  salaryMax: number | null;
  isNegotiable: boolean;
  headcount: number;
  hiredCount: number;
  pausedByEmployer: boolean;
  moderationReason: string | null;
  descriptionHtml?: string;
  benefits?: string[];
  skills?: AdminJobSkillItem[];
  screeningQuestions?: AdminJobScreeningQuestionItem[];
  publishedAt: Date | null;
  firstPublishedAt: Date | null;
  deadlineAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  organization: {
    id: string;
    name: string;
    slug: string;
    verificationStatus: OrgVerificationStatus;
    verifiedEmailDomains: string[];
    bannedAt: Date | null;
  };
  scamAssessment: AdminJobScamSummary | null;
  jdQuality?: JdLintResult;
}

export interface AdminAuditLogItem {
  id: string;
  action: string;
  targetType: string;
  targetId: string | null;
  organizationId: string | null;
  organizationName: string | null;
  organizationSlug: string | null;
  actorUserId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  ipHash?: string | null;
  userAgent?: string | null;
  metadataJson: Record<string, unknown> | null;
  createdAt: Date;
}

export interface ListOrganizationsForAdminParams {
  status?: OrgVerificationStatus | "all";
  query?: string;
  targetId?: string;
  page?: number;
  pageSize?: number;
}

export interface PaginatedAdminOrganizationsResult {
  items: AdminOrganizationListItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ListJobsForAdminParams {
  status?: JobStatus | "all";
  query?: string;
  targetId?: string;
  page?: number;
  pageSize?: number;
}

export interface PaginatedAdminJobsResult {
  items: AdminJobListItem[];
  total: number;
  page: number;
  pageSize: number;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function escapeIlikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (match) => `\\${match}`);
}

function parseScamAssessment(
  resultJson: Record<string, unknown>,
  modelName: string,
  createdAt: Date
): AdminJobScamSummary {
  const rawRisk = resultJson.riskLevel;
  const riskLevel =
    rawRisk === "low" || rawRisk === "medium" || rawRisk === "high" ? rawRisk : null;
  const decision = typeof resultJson.decision === "string" ? resultJson.decision : null;
  const deterministicOverride = resultJson.deterministicOverride === true;
  const matchedRules = Array.isArray(resultJson.matchedRules)
    ? resultJson.matchedRules.filter((item): item is string => typeof item === "string")
    : [];
  const reasons = Array.isArray(resultJson.reasons)
    ? resultJson.reasons.filter((item): item is string => typeof item === "string")
    : [];

  return {
    riskLevel,
    decision,
    deterministicOverride,
    matchedRules,
    reasons,
    modelName,
    createdAt,
  };
}

async function fetchAdminModerationSummary(now: Date): Promise<AdminModerationSummary> {
  // Collapse 11 count(*) round-trips into 4 concurrent queries (within max: 5 prod pool)
  // using PostgreSQL COUNT(*) FILTER (WHERE ...) + scalar subquery while preserving exact activeJobWhere(now) SSOT.
  const [[orgStats], [jobStats], [userStats], [reportAndReviewStats]] = await Promise.all([
    db
      .select({
        pendingOrgsCount: sql<number>`count(*) filter (where ${eq(organizations.verificationStatus, "pending")})::int`,
        verifiedOrgsCount: sql<number>`count(*) filter (where ${and(
          eq(organizations.verificationStatus, "verified"),
          isNull(organizations.bannedAt)
        )})::int`,
        suspendedOrgsCount: sql<number>`count(*) filter (where ${or(
          eq(organizations.verificationStatus, "suspended"),
          isNotNull(organizations.bannedAt)
        )})::int`,
        totalOrgsCount: sql<number>`count(*)::int`,
      })
      .from(organizations)
      .where(isNull(organizations.deletedAt)),
    db
      .select({
        pendingJobsCount: sql<number>`count(*) filter (where ${and(
          eq(jobs.status, "pending_moderation"),
          isNull(organizations.deletedAt)
        )})::int`,
        activeJobsCount: sql<number>`count(*) filter (where ${activeJobWhere(now)})::int`,
        pausedJobsCount: sql<number>`count(*) filter (where ${and(
          eq(jobs.status, "paused"),
          isNull(organizations.deletedAt)
        )})::int`,
        totalJobsCount: sql<number>`count(*)::int`,
      })
      .from(jobs)
      .innerJoin(organizations, eq(organizations.id, jobs.organizationId))
      .where(isNull(jobs.deletedAt)),
    db
      .select({
        totalUsersCount: sql<number>`count(*)::int`,
        bannedUsersCount: sql<number>`count(*) filter (where ${isNotNull(users.bannedAt)})::int`,
      })
      .from(users)
      .where(isNull(users.deletedAt)),
    db
      .select({
        openReportsCount: sql<number>`count(*)::int`,
        pendingReviewsCount: sql<number>`(select count(*)::int from ${companyReviews} where ${eq(
          companyReviews.status,
          "pending_moderation"
        )})`,
      })
      .from(reportsFeedbacks)
      .where(inArray(reportsFeedbacks.status, ["open", "in_review"])),
  ]);

  return {
    pendingOrgsCount: orgStats?.pendingOrgsCount ?? 0,
    verifiedOrgsCount: orgStats?.verifiedOrgsCount ?? 0,
    suspendedOrgsCount: orgStats?.suspendedOrgsCount ?? 0,
    totalOrgsCount: orgStats?.totalOrgsCount ?? 0,
    pendingJobsCount: jobStats?.pendingJobsCount ?? 0,
    activeJobsCount: jobStats?.activeJobsCount ?? 0,
    pausedJobsCount: jobStats?.pausedJobsCount ?? 0,
    totalJobsCount: jobStats?.totalJobsCount ?? 0,
    totalUsersCount: userStats?.totalUsersCount ?? 0,
    bannedUsersCount: userStats?.bannedUsersCount ?? 0,
    openReportsCount: reportAndReviewStats?.openReportsCount ?? 0,
    pendingReviewsCount: reportAndReviewStats?.pendingReviewsCount ?? 0,
  };
}

const getCachedDefaultAdminModerationSummary = cache(async () =>
  fetchAdminModerationSummary(new Date())
);

/**
 * Returns platform-wide moderation counters.
 * Deduplicated per RSC request via `React.cache` when called without a custom `now` timestamp
 * (so `AdminLayout` + child `/admin/*` pages share 4 SQL queries instead of 8).
 */
export async function getAdminModerationSummary(now?: Date): Promise<AdminModerationSummary> {
  if (now !== undefined) {
    return fetchAdminModerationSummary(now);
  }
  return getCachedDefaultAdminModerationSummary();
}

export async function listOrganizationsForAdminPaginated(
  params: ListOrganizationsForAdminParams = {}
): Promise<PaginatedAdminOrganizationsResult> {
  const safePage = Math.max(Math.trunc(params.page ?? 1), 1);
  const safePageSize = Math.min(Math.max(Math.trunc(params.pageSize ?? 25), 1), 200);
  const offset = (safePage - 1) * safePageSize;

  const filters: SQL[] = [isNull(organizations.deletedAt)];
  const trimmedTargetId = params.targetId?.trim();
  const hasValidTargetId = Boolean(trimmedTargetId && UUID_REGEX.test(trimmedTargetId));

  if (hasValidTargetId && trimmedTargetId) {
    filters.push(eq(organizations.id, trimmedTargetId));
  } else if (params.status && params.status !== "all") {
    filters.push(eq(organizations.verificationStatus, params.status));
  }

  const trimmedQuery = params.query?.trim();
  if (trimmedQuery) {
    const pattern = `%${escapeIlikePattern(trimmedQuery)}%`;
    const searchCond = or(
      ilike(organizations.name, pattern),
      ilike(organizations.slug, pattern),
      ilike(organizations.taxCode, pattern),
      sql`array_to_string(${organizations.verifiedEmailDomains}, ' ') ILIKE ${pattern}`
    );
    if (searchCond) {
      filters.push(searchCond);
    }
  }

  const whereClause = and(...filters);

  const [[countRow], rows] = await Promise.all([
    db.select({ total: count() }).from(organizations).where(whereClause),
    db
      .select({
        id: organizations.id,
        name: organizations.name,
        slug: organizations.slug,
        logoUrl: organizations.logoUrl,
        websiteUrl: organizations.websiteUrl,
        googleMapsUrl: organizations.googleMapsUrl,
        previousNames: organizations.previousNames,
        citySlug: organizations.citySlug,
        address: organizations.address,
        taxCode: organizations.taxCode,
        companyModel: organizations.companyModel,
        companySize: organizations.companySize,
        workingTime: organizations.workingTime,
        overtimePolicy: organizations.overtimePolicy,
        descriptionHtml: organizations.descriptionHtml,
        verificationStatus: organizations.verificationStatus,
        verifiedEmailDomains: organizations.verifiedEmailDomains,
        verifiedAt: organizations.verifiedAt,
        bannedAt: organizations.bannedAt,
        banReason: organizations.banReason,
        freeActiveJobLimit: organizations.freeActiveJobLimit,
        freeMonthlyPublishCap: organizations.freeMonthlyPublishCap,
        dailyTalentInviteCap: organizations.dailyTalentInviteCap,
        createdAt: organizations.createdAt,
        updatedAt: organizations.updatedAt,
      })
      .from(organizations)
      .where(whereClause)
      .orderBy(
        sql`CASE WHEN ${organizations.verificationStatus} = 'pending' THEN 0 ELSE 1 END`,
        desc(organizations.updatedAt),
        desc(organizations.createdAt)
      )
      .limit(safePageSize)
      .offset(offset),
  ]);

  const total = countRow?.total ?? 0;

  if (rows.length === 0) {
    return { items: [], total, page: safePage, pageSize: safePageSize };
  }

  const orgIds = rows.map((row) => row.id);
  const [jobCounts, memberCounts, ownerRows] = await Promise.all([
    db
      .select({
        organizationId: jobs.organizationId,
        total: count(),
      })
      .from(jobs)
      .where(and(inArray(jobs.organizationId, orgIds), isNull(jobs.deletedAt)))
      .groupBy(jobs.organizationId),
    db
      .select({
        organizationId: members.organizationId,
        total: count(),
      })
      .from(members)
      .where(inArray(members.organizationId, orgIds))
      .groupBy(members.organizationId),
    db
      .select({
        organizationId: members.organizationId,
        userId: users.id,
        name: users.name,
        email: users.email,
        createdAt: users.createdAt,
        emailVerified: users.emailVerified,
      })
      .from(members)
      .innerJoin(users, eq(users.id, members.userId))
      .where(and(inArray(members.organizationId, orgIds), eq(members.role, "owner")))
      .orderBy(asc(members.createdAt)),
  ]);

  const jobCountByOrg = new Map(jobCounts.map((row) => [row.organizationId, row.total]));
  const memberCountByOrg = new Map(memberCounts.map((row) => [row.organizationId, row.total]));
  const ownerByOrg = new Map<
    string,
    { id: string; name: string; email: string; createdAt: Date; emailVerified: boolean }
  >();
  for (const owner of ownerRows) {
    if (!ownerByOrg.has(owner.organizationId)) {
      ownerByOrg.set(owner.organizationId, {
        id: owner.userId,
        name: owner.name,
        email: owner.email,
        createdAt: owner.createdAt,
        emailVerified: owner.emailVerified,
      });
    }
  }

  const kybTier0ByOrg = await computeOrgKybTier0ForBatch(
    rows.map((row) => {
      const owner = ownerByOrg.get(row.id);
      return {
        id: row.id,
        name: row.name,
        websiteUrl: row.websiteUrl,
        taxCode: row.taxCode,
        verifiedEmailDomains: row.verifiedEmailDomains,
        previousNames: row.previousNames,
        verificationStatus: row.verificationStatus,
        owner: owner
          ? {
              id: owner.id,
              email: owner.email,
              createdAt: owner.createdAt,
              emailVerified: owner.emailVerified,
            }
          : null,
      };
    })
  );

  return {
    items: rows.map((row) => {
      const owner = ownerByOrg.get(row.id);
      return {
        ...row,
        descriptionHtml: row.descriptionHtml ? sanitizeRichHtml(row.descriptionHtml) : null,
        jobsCount: jobCountByOrg.get(row.id) ?? 0,
        membersCount: memberCountByOrg.get(row.id) ?? 0,
        owner: owner ? { name: owner.name, email: owner.email } : null,
        kybTier0: kybTier0ByOrg.get(row.id),
      };
    }),
    total,
    page: safePage,
    pageSize: safePageSize,
  };
}

export async function listOrganizationsForAdmin(
  status?: OrgVerificationStatus | "all",
  limit = 100
): Promise<AdminOrganizationListItem[]> {
  const result = await listOrganizationsForAdminPaginated({
    status,
    page: 1,
    pageSize: limit,
  });
  return result.items;
}

export async function listJobsForAdminPaginated(
  params: ListJobsForAdminParams = {}
): Promise<PaginatedAdminJobsResult> {
  const safePage = Math.max(Math.trunc(params.page ?? 1), 1);
  const safePageSize = Math.min(Math.max(Math.trunc(params.pageSize ?? 25), 1), 200);
  const offset = (safePage - 1) * safePageSize;

  const filters: SQL[] = [
    isNull(jobs.deletedAt),
    isNull(organizations.deletedAt),
    ne(jobs.status, "draft"),
  ];

  const trimmedTargetId = params.targetId?.trim();
  const hasValidTargetId = Boolean(trimmedTargetId && UUID_REGEX.test(trimmedTargetId));

  if (hasValidTargetId && trimmedTargetId) {
    filters.push(eq(jobs.id, trimmedTargetId));
  } else if (params.status && params.status !== "all") {
    filters.push(eq(jobs.status, params.status));
  }

  const trimmedQuery = params.query?.trim();
  if (trimmedQuery) {
    const pattern = `%${escapeIlikePattern(trimmedQuery)}%`;
    const searchCond = or(
      ilike(jobs.title, pattern),
      ilike(jobs.slug, pattern),
      ilike(organizations.name, pattern)
    );
    if (searchCond) {
      filters.push(searchCond);
    }
  }

  const whereClause = and(...filters);

  const [[countRow], rows] = await Promise.all([
    db
      .select({ total: count() })
      .from(jobs)
      .innerJoin(organizations, eq(organizations.id, jobs.organizationId))
      .where(whereClause),
    db
      .select({
        id: jobs.id,
        title: jobs.title,
        slug: jobs.slug,
        status: jobs.status,
        level: jobs.level,
        workingForm: jobs.workingForm,
        citySlug: jobs.citySlug,
        salaryCurrency: jobs.salaryCurrency,
        salaryType: jobs.salaryType,
        salaryMin: jobs.salaryMin,
        salaryMax: jobs.salaryMax,
        isNegotiable: jobs.isNegotiable,
        headcount: jobs.headcount,
        hiredCount: jobs.hiredCount,
        pausedByEmployer: jobs.pausedByEmployer,
        moderationReason: jobs.moderationReason,
        descriptionHtml: jobs.descriptionHtml,
        benefits: jobs.benefits,
        publishedAt: jobs.publishedAt,
        firstPublishedAt: jobs.firstPublishedAt,
        deadlineAt: jobs.deadlineAt,
        createdAt: jobs.createdAt,
        updatedAt: jobs.updatedAt,
        organizationId: organizations.id,
        organizationName: organizations.name,
        organizationSlug: organizations.slug,
        organizationVerificationStatus: organizations.verificationStatus,
        organizationVerifiedEmailDomains: organizations.verifiedEmailDomains,
        organizationBannedAt: organizations.bannedAt,
      })
      .from(jobs)
      .innerJoin(organizations, eq(organizations.id, jobs.organizationId))
      .where(whereClause)
      .orderBy(
        sql`CASE WHEN ${jobs.status} = 'pending_moderation' THEN 0 ELSE 1 END`,
        desc(jobs.updatedAt),
        desc(jobs.createdAt)
      )
      .limit(safePageSize)
      .offset(offset),
  ]);

  const total = countRow?.total ?? 0;

  if (rows.length === 0) {
    return { items: [], total, page: safePage, pageSize: safePageSize };
  }

  const jobIds = rows.map((row) => row.id);
  const [scamRows, skillRows, questionRows] = await Promise.all([
    db
      .selectDistinctOn([aiAnalysisCache.jobId], {
        jobId: aiAnalysisCache.jobId,
        modelName: aiAnalysisCache.modelName,
        resultJson: aiAnalysisCache.resultJson,
        createdAt: aiAnalysisCache.createdAt,
      })
      .from(aiAnalysisCache)
      .where(
        and(
          eq(aiAnalysisCache.analysisType, "scam_moderation"),
          inArray(aiAnalysisCache.jobId, jobIds)
        )
      )
      .orderBy(aiAnalysisCache.jobId, desc(aiAnalysisCache.createdAt)),
    db
      .select({
        jobId: jobSkills.jobId,
        skillId: skills.id,
        skillName: skills.name,
        requirementType: jobSkills.requirementType,
      })
      .from(jobSkills)
      .innerJoin(skills, eq(skills.id, jobSkills.skillId))
      .where(inArray(jobSkills.jobId, jobIds))
      .orderBy(asc(skills.name)),
    db
      .select({
        id: jobScreeningQuestions.id,
        jobId: jobScreeningQuestions.jobId,
        questionText: jobScreeningQuestions.questionText,
        answerType: jobScreeningQuestions.answerType,
        optionsJson: jobScreeningQuestions.optionsJson,
        isRequired: jobScreeningQuestions.isRequired,
        isKnockout: jobScreeningQuestions.isKnockout,
        knockoutExpectedAnswer: jobScreeningQuestions.knockoutExpectedAnswer,
      })
      .from(jobScreeningQuestions)
      .where(inArray(jobScreeningQuestions.jobId, jobIds))
      .orderBy(asc(jobScreeningQuestions.sortOrder)),
  ]);

  const latestScamByJobId = new Map<string, AdminJobScamSummary>();
  for (const scamRow of scamRows) {
    if (scamRow.jobId && !latestScamByJobId.has(scamRow.jobId)) {
      latestScamByJobId.set(
        scamRow.jobId,
        parseScamAssessment(scamRow.resultJson, scamRow.modelName, scamRow.createdAt)
      );
    }
  }

  const skillsByJobId = new Map<string, AdminJobSkillItem[]>();
  for (const row of skillRows) {
    const list = skillsByJobId.get(row.jobId) ?? [];
    list.push({
      id: row.skillId,
      name: row.skillName,
      requirementType: row.requirementType,
    });
    skillsByJobId.set(row.jobId, list);
  }

  const questionsByJobId = new Map<string, AdminJobScreeningQuestionItem[]>();
  for (const row of questionRows) {
    const list = questionsByJobId.get(row.jobId) ?? [];
    list.push({
      id: row.id,
      questionText: row.questionText,
      answerType: row.answerType,
      optionsJson: row.optionsJson,
      isRequired: row.isRequired,
      isKnockout: row.isKnockout,
      knockoutExpectedAnswer: row.knockoutExpectedAnswer,
    });
    questionsByJobId.set(row.jobId, list);
  }

  return {
    items: rows.map((row) => {
      const sanitizedDescriptionHtml = sanitizeRichHtml(row.descriptionHtml);
      const jobSkillsList = skillsByJobId.get(row.id) ?? [];
      const mustHaveSkillIds = jobSkillsList
        .filter((skill) => skill.requirementType === "must_have")
        .map((skill) => skill.id);
      const niceToHaveSkillIds = jobSkillsList
        .filter((skill) => skill.requirementType === "nice_to_have")
        .map((skill) => skill.id);
      const jdQuality = lintJdQuality({
        title: row.title,
        level: row.level,
        workingForm: row.workingForm,
        citySlug: row.citySlug,
        descriptionHtml: sanitizedDescriptionHtml,
        salaryCurrency: row.salaryCurrency,
        salaryType: row.salaryType,
        salaryMin: row.salaryMin,
        salaryMax: row.salaryMax,
        isNegotiable: row.isNegotiable,
        mustHaveSkillIds,
        niceToHaveSkillIds,
        benefits: row.benefits,
      });

      return {
        id: row.id,
        title: row.title,
        slug: row.slug,
        status: row.status,
        level: row.level,
        workingForm: row.workingForm,
        citySlug: row.citySlug,
        salaryCurrency: row.salaryCurrency,
        salaryType: row.salaryType,
        salaryMin: row.salaryMin,
        salaryMax: row.salaryMax,
        isNegotiable: row.isNegotiable,
        headcount: row.headcount,
        hiredCount: row.hiredCount,
        pausedByEmployer: row.pausedByEmployer,
        moderationReason: row.moderationReason,
        descriptionHtml: sanitizedDescriptionHtml,
        benefits: row.benefits,
        skills: jobSkillsList,
        screeningQuestions: questionsByJobId.get(row.id) ?? [],
        publishedAt: row.publishedAt,
        firstPublishedAt: row.firstPublishedAt,
        deadlineAt: row.deadlineAt,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        organization: {
          id: row.organizationId,
          name: row.organizationName,
          slug: row.organizationSlug,
          verificationStatus: row.organizationVerificationStatus,
          verifiedEmailDomains: row.organizationVerifiedEmailDomains,
          bannedAt: row.organizationBannedAt,
        },
        scamAssessment: latestScamByJobId.get(row.id) ?? null,
        jdQuality,
      };
    }),
    total,
    page: safePage,
    pageSize: safePageSize,
  };
}

export async function listJobsForAdmin(
  status?: JobStatus | "all",
  limit = 100
): Promise<AdminJobListItem[]> {
  const result = await listJobsForAdminPaginated({
    status,
    page: 1,
    pageSize: limit,
  });
  return result.items;
}

export async function listRecentAuditLogs(limit = 30): Promise<AdminAuditLogItem[]> {
  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 200);

  const rows = await db
    .select({
      id: auditLogs.id,
      action: auditLogs.action,
      targetType: auditLogs.targetType,
      targetId: auditLogs.targetId,
      organizationId: auditLogs.organizationId,
      organizationName: organizations.name,
      organizationSlug: organizations.slug,
      actorUserId: auditLogs.actorUserId,
      actorName: users.name,
      actorEmail: users.email,
      ipHash: auditLogs.ipHash,
      userAgent: auditLogs.userAgent,
      metadataJson: auditLogs.metadataJson,
      createdAt: auditLogs.createdAt,
    })
    .from(auditLogs)
    .leftJoin(users, eq(users.id, auditLogs.actorUserId))
    .leftJoin(organizations, eq(organizations.id, auditLogs.organizationId))
    .orderBy(desc(auditLogs.createdAt))
    .limit(safeLimit);

  return rows;
}
