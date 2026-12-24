import { createHash, randomBytes } from "node:crypto";
import { and, count, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, ne, or } from "drizzle-orm";
import { db } from "@/db";
import {
  applications,
  auditLogs,
  jobCollaborators,
  jobPipelineStages,
  jobs,
  jobScreeningQuestions,
  jobSkills,
  organizations,
  skills,
  type JobLevel,
  type JobSkillRequirementType,
  type JobStatus,
  type SalaryCurrency,
  type SalaryType,
  type ScreeningAnswerType,
  type SkillCategory,
  type WorkingForm,
} from "@/db/schema";
import {
  evaluateJobForScam,
  type GeminiScamClient,
  type ScamEvaluationResult,
} from "@/features/ai/scam-moderation";
import type { OrgAccessContext } from "@/features/auth/guards";
import {
  formatSanctionBlockMessage,
  getActiveUserSanction,
} from "@/features/moderation/sanctions-gate";
import {
  countOrgGraduatedJobs,
  getFirstNJobsRequireReview,
} from "@/features/moderation/trust-graduation";
import {
  notifyApplicantsOfMaterialJobEdit,
  notifyCompanyFollowersOfNewJob,
  type MaterialJobEditField,
} from "@/features/notifications/job-events";
import { normalizeJobSalaryToVndGrossEquiv } from "@/features/salary/calculator-2026";
import {
  createWorkspaceJobSchema,
  DEFAULT_JOB_PIPELINE_STAGES,
  updateWorkspaceJobSchema,
  type CreateWorkspaceJobInput,
  type ParsedScreeningQuestionInput,
  type UpdateWorkspaceJobInput,
} from "@/features/workspace/jobs/schemas";
import { JOB_ROLE_EDIT_LOCK_HOURS, MAX_PAUSE_DEADLINE_EXTENSION_DAYS } from "@/lib/constants";
import { getServerEnv } from "@/lib/env";
import { getLocationBySlug } from "@/lib/locations";
import { logger } from "@/lib/logger";
import { sanitizeRichHtml, slugifyVietnamese, stripHtmlToPlainText } from "@/lib/sanitize-html";

const DAY_MS = 24 * 60 * 60 * 1000;
const MONTHLY_QUOTA_WINDOW_MS = 30 * DAY_MS;
const MAX_PAUSE_EXTENSION_MS = MAX_PAUSE_DEADLINE_EXTENSION_DAYS * DAY_MS;
const ROLE_EDIT_LOCK_MS = JOB_ROLE_EDIT_LOCK_HOURS * 60 * 60 * 1000;

export const JOB_WRITE_ROLES = ["owner", "company_admin", "recruiter"] as const;

const CLOSED_JOB_STATUSES = new Set<JobStatus>([
  "closed_filled",
  "closed_expired",
  "closed_manual",
]);

function isPublishableOrAdminHidden(job: {
  status: JobStatus;
  pausedByEmployer: boolean;
}): boolean {
  return (
    job.status === "draft" ||
    job.status === "rejected_moderation" ||
    (job.status === "paused" && !job.pausedByEmployer)
  );
}

export class WorkspaceJobServiceError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode: number, code: string) {
    super(message);
    this.name = "WorkspaceJobServiceError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface WorkspaceQuotaUsage {
  activeJobsUsed: number;
  activeJobsLimit: number;
  monthlyPublishesUsed: number;
  monthlyPublishesCap: number;
  canPublishNew: boolean;
  canResumeExisting: boolean;
}

export interface WorkspaceJobListItem {
  id: string;
  title: string;
  slug: string;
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
  status: JobStatus;
  pausedByEmployer: boolean;
  moderationReason: string | null;
  publishedAt: Date | null;
  firstPublishedAt: Date | null;
  deadlineAt: Date | null;
  viewsCount: number;
  applicationsCount: number;
  roleEditLocked: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface WorkspaceJobDetail extends WorkspaceJobListItem {
  address: string | null;
  benefits: string[];
  descriptionHtml: string;
  mustHaveSkillIds: string[];
  niceToHaveSkillIds: string[];
  screeningQuestions: Array<{
    id: string;
    sortOrder: number;
    questionText: string;
    answerType: ScreeningAnswerType;
    options: string[] | null;
    isRequired: boolean;
    isKnockout: boolean;
    knockoutExpectedAnswer: string | null;
  }>;
}

export interface MutatedJobSummary {
  id: string;
  slug: string;
  title: string;
  status: JobStatus;
  salaryMinVndGrossEquiv: number | null;
  salaryMaxVndGrossEquiv: number | null;
  contentHash: string;
}

export interface PublishWorkspaceJobResult {
  jobId: string;
  slug: string;
  status: "published" | "pending_moderation";
  moderationReason: string | null;
  firstPublishedAt: Date | null;
  publishedAt: Date | null;
  scamEvaluation: ScamEvaluationResult;
}

export interface JobStatusTransitionResult {
  jobId: string;
  status: JobStatus;
  pausedByEmployer: boolean;
  deadlineAt?: Date | null;
  deadlineExtendedDays?: number;
}

export interface DuplicateActiveJobSummary {
  id: string;
  title: string;
  slug: string;
  status: "published" | "pending_moderation";
  citySlug: string;
  createdAt: Date;
}

export interface WorkspaceJobPreviewSkill {
  id: string;
  name: string;
  category: SkillCategory;
}

export interface WorkspaceJobPreviewData {
  job: WorkspaceJobDetail;
  organization: {
    name: string;
    slug: string;
    logoUrl: string | null;
    hasVerifiedDomain: boolean;
  };
  mustHaveSkills: WorkspaceJobPreviewSkill[];
  niceToHaveSkills: WorkspaceJobPreviewSkill[];
}

export interface JobServiceExecutionOptions {
  now?: Date;
  geminiClient?: GeminiScamClient;
  skipScamCache?: boolean;
  ipHash?: string | null;
  userAgent?: string | null;
}

export function isJobRoleEditLocked(params: {
  firstPublishedAt: Date | null;
  applicationsCount: number;
  now?: Date;
}): boolean {
  if (!params.firstPublishedAt) {
    return false;
  }
  if (params.applicationsCount > 0) {
    return true;
  }
  const now = params.now ?? new Date();
  return now.getTime() - params.firstPublishedAt.getTime() > ROLE_EDIT_LOCK_MS;
}

function computeJobContentHash(payload: {
  title: string;
  level: JobLevel;
  workingForm: WorkingForm;
  citySlug: string;
  descriptionPlain: string;
  benefits: readonly string[];
  screeningQuestions: readonly string[];
}): string {
  const canonical = JSON.stringify({
    title: payload.title.trim(),
    level: payload.level,
    workingForm: payload.workingForm,
    citySlug: payload.citySlug,
    descriptionPlain: payload.descriptionPlain,
    benefits: payload.benefits,
    screeningQuestions: payload.screeningQuestions,
  });
  return createHash("sha256").update(canonical).digest("hex");
}

function generateUniqueJobSlug(orgSlug: string, title: string): string {
  const orgPart = slugifyVietnamese(orgSlug).slice(0, 32);
  const titlePart = slugifyVietnamese(title).slice(0, 64);
  const base = [orgPart, titlePart].filter(Boolean).join("-") || "it-job";
  const suffix = randomBytes(4).toString("hex");
  return `${base}-${suffix}`;
}

function buildDisjointSkillRows(
  jobId: string,
  mustHaveSkillIds: readonly string[],
  niceToHaveSkillIds: readonly string[]
): Array<{ jobId: string; skillId: string; requirementType: JobSkillRequirementType }> {
  const mustUnique = Array.from(new Set(mustHaveSkillIds));
  const mustSet = new Set(mustUnique);
  const niceUnique = Array.from(new Set(niceToHaveSkillIds));

  for (const id of niceUnique) {
    if (mustSet.has(id)) {
      throw new WorkspaceJobServiceError(
        "Một kỹ năng không thể xuất hiện đồng thời ở cả Bắt buộc và Ưu tiên.",
        400,
        "OVERLAPPING_SKILLS"
      );
    }
  }

  return [
    ...mustUnique.map((skillId) => ({
      jobId,
      skillId,
      requirementType: "must_have" as const,
    })),
    ...niceUnique.map((skillId) => ({
      jobId,
      skillId,
      requirementType: "nice_to_have" as const,
    })),
  ];
}

function buildScreeningRows(
  jobId: string,
  questions: readonly ParsedScreeningQuestionInput[]
): Array<typeof jobScreeningQuestions.$inferInsert> {
  return questions.map((q, index) => ({
    jobId,
    sortOrder: index,
    questionText: q.questionText,
    answerType: q.answerType,
    optionsJson: q.answerType === "single_choice" ? (q.options ?? []) : null,
    isRequired: q.isRequired,
    isKnockout: q.isKnockout,
    knockoutExpectedAnswer: q.isKnockout ? (q.knockoutExpectedAnswer ?? null) : null,
  }));
}

function getPgErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }
  const direct = (error as { code?: unknown }).code;
  if (typeof direct === "string") {
    return direct;
  }
  const cause = (error as { cause?: { code?: unknown } }).cause;
  return typeof cause?.code === "string" ? cause.code : undefined;
}

function resolveRegionForCity(citySlug: string) {
  return getLocationBySlug(citySlug)?.region ?? 1;
}

/**
 * Normalizes a Vietnamese job title for diacritic-insensitive, case-insensitive,
 * whitespace-collapsed duplicate detection.
 */
export function normalizeJobTitleForDuplicateCheck(title: string): string {
  return title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function areScreeningQuestionsEqual(
  existingRows: ReadonlyArray<{
    questionText: string;
    answerType: ScreeningAnswerType;
    optionsJson: string[] | null;
    isRequired: boolean;
    isKnockout: boolean;
    knockoutExpectedAnswer: string | null;
  }>,
  incomingQuestions: readonly ParsedScreeningQuestionInput[]
): boolean {
  if (existingRows.length !== incomingQuestions.length) {
    return false;
  }

  for (let i = 0; i < existingRows.length; i += 1) {
    const existing = existingRows[i]!;
    const incoming = incomingQuestions[i]!;

    if (existing.questionText.trim() !== incoming.questionText.trim()) {
      return false;
    }
    if (existing.answerType !== incoming.answerType) {
      return false;
    }
    if (existing.isRequired !== incoming.isRequired) {
      return false;
    }
    if (existing.isKnockout !== incoming.isKnockout) {
      return false;
    }

    const existingExpected = existing.isKnockout
      ? (existing.knockoutExpectedAnswer?.trim() || null)
      : null;
    const incomingExpected = incoming.isKnockout
      ? (incoming.knockoutExpectedAnswer?.trim() || null)
      : null;
    if (existingExpected !== incomingExpected) {
      return false;
    }

    if (existing.answerType === "single_choice") {
      const existingOpts = (existing.optionsJson ?? []).map((opt) => opt.trim());
      const incomingOpts = (incoming.options ?? []).map((opt) => opt.trim());
      if (existingOpts.length !== incomingOpts.length) {
        return false;
      }
      for (let j = 0; j < existingOpts.length; j += 1) {
        if (existingOpts[j] !== incomingOpts[j]) {
          return false;
        }
      }
    }
  }

  return true;
}

/**
 * Finds active jobs (`published` or `pending_moderation`, non-deleted, non-expired, unfilled)
 * in the same organization with the same normalized Vietnamese title and `citySlug`.
 */
export async function findDuplicateActiveJobs(
  orgId: string,
  params: {
    title: string;
    citySlug: string;
    excludeJobId?: string | null;
    now?: Date;
  }
): Promise<DuplicateActiveJobSummary[]> {
  const normalizedTarget = normalizeJobTitleForDuplicateCheck(params.title);
  if (!normalizedTarget) {
    return [];
  }

  const now = params.now ?? new Date();
  const conditions = [
    eq(jobs.organizationId, orgId),
    inArray(jobs.status, ["published", "pending_moderation"]),
    isNull(jobs.deletedAt),
    lt(jobs.hiredCount, jobs.headcount),
    or(isNull(jobs.deadlineAt), gt(jobs.deadlineAt, now)),
    eq(jobs.citySlug, params.citySlug),
  ];

  if (params.excludeJobId) {
    conditions.push(ne(jobs.id, params.excludeJobId));
  }

  const candidates = await db
    .select({
      id: jobs.id,
      title: jobs.title,
      slug: jobs.slug,
      status: jobs.status,
      citySlug: jobs.citySlug,
      createdAt: jobs.createdAt,
    })
    .from(jobs)
    .where(and(...conditions))
    .orderBy(desc(jobs.createdAt));

  return candidates
    .filter((row) => normalizeJobTitleForDuplicateCheck(row.title) === normalizedTarget)
    .map((row) => ({
      id: row.id,
      title: row.title,
      slug: row.slug,
      status: row.status as "published" | "pending_moderation",
      citySlug: row.citySlug,
      createdAt: row.createdAt,
    }));
}

/**
 * Loads full candidate-perspective preview payload for a workspace job (draft or active).
 */
export async function getWorkspaceJobPreview(
  ctx: OrgAccessContext,
  jobId: string,
  now: Date = new Date()
): Promise<WorkspaceJobPreviewData> {
  const detail = await getWorkspaceJobDetail(ctx, jobId, now);
  if (!detail) {
    throw new WorkspaceJobServiceError(
      "Không tìm thấy tin tuyển dụng trong workspace này.",
      404,
      "JOB_NOT_FOUND"
    );
  }

  const [org] = await db
    .select({
      name: organizations.name,
      slug: organizations.slug,
      logoUrl: organizations.logoUrl,
      verifiedEmailDomains: organizations.verifiedEmailDomains,
    })
    .from(organizations)
    .where(eq(organizations.id, ctx.organization.id))
    .limit(1);

  const allSkillIds = Array.from(
    new Set([...detail.mustHaveSkillIds, ...detail.niceToHaveSkillIds])
  );
  const skillRows =
    allSkillIds.length > 0
      ? await db
          .select({
            id: skills.id,
            name: skills.name,
            category: skills.category,
          })
          .from(skills)
          .where(inArray(skills.id, allSkillIds))
      : [];

  const skillById = new Map(skillRows.map((row) => [row.id, row]));

  return {
    job: detail,
    organization: {
      name: org?.name ?? ctx.organization.name,
      slug: org?.slug ?? ctx.organization.slug,
      logoUrl: org?.logoUrl ?? null,
      hasVerifiedDomain: (org?.verifiedEmailDomains.length ?? 0) > 0,
    },
    mustHaveSkills: detail.mustHaveSkillIds
      .map((id) => skillById.get(id))
      .filter((item): item is WorkspaceJobPreviewSkill => Boolean(item)),
    niceToHaveSkills: detail.niceToHaveSkillIds
      .map((id) => skillById.get(id))
      .filter((item): item is WorkspaceJobPreviewSkill => Boolean(item)),
  };
}

export async function getWorkspaceQuotaUsage(
  orgId: string,
  now: Date = new Date()
): Promise<WorkspaceQuotaUsage> {
  const [org] = await db
    .select({
      freeActiveJobLimit: organizations.freeActiveJobLimit,
      freeMonthlyPublishCap: organizations.freeMonthlyPublishCap,
    })
    .from(organizations)
    .where(and(eq(organizations.id, orgId), isNull(organizations.deletedAt)))
    .limit(1);

  if (!org) {
    throw new WorkspaceJobServiceError("Không tìm thấy tổ chức.", 404, "ORG_NOT_FOUND");
  }

  const windowStart = new Date(now.getTime() - MONTHLY_QUOTA_WINDOW_MS);

  const [[activeRow], [monthlyRow]] = await Promise.all([
    db
      .select({ value: count() })
      .from(jobs)
      .where(
        and(
          eq(jobs.organizationId, orgId),
          inArray(jobs.status, ["published", "pending_moderation"]),
          isNull(jobs.deletedAt),
          lt(jobs.hiredCount, jobs.headcount),
          or(isNull(jobs.deadlineAt), gt(jobs.deadlineAt, now))
        )
      ),
    db
      .select({ value: count() })
      .from(jobs)
      .where(
        and(
          eq(jobs.organizationId, orgId),
          isNotNull(jobs.firstPublishedAt),
          gte(jobs.firstPublishedAt, windowStart)
        )
      ),
  ]);

  const activeJobsUsed = Number(activeRow?.value ?? 0);
  const monthlyPublishesUsed = Number(monthlyRow?.value ?? 0);
  const canResumeExisting = activeJobsUsed < org.freeActiveJobLimit;
  const canPublishNew = canResumeExisting && monthlyPublishesUsed < org.freeMonthlyPublishCap;

  return {
    activeJobsUsed,
    activeJobsLimit: org.freeActiveJobLimit,
    monthlyPublishesUsed,
    monthlyPublishesCap: org.freeMonthlyPublishCap,
    canPublishNew,
    canResumeExisting,
  };
}

/**
 * Lists jobs inside a workspace.
 * Strictly scopes results to `job_collaborators` when `ctx.member.role === "hiring_manager"`.
 */
export async function listWorkspaceJobs(
  ctx: OrgAccessContext,
  statusFilter: JobStatus | "all" = "all",
  now: Date = new Date()
): Promise<WorkspaceJobListItem[]> {
  const baseWhere = [
    eq(jobs.organizationId, ctx.organization.id),
    isNull(jobs.deletedAt),
    ...(statusFilter !== "all" ? [eq(jobs.status, statusFilter)] : []),
  ];

  const selectColumns = {
    id: jobs.id,
    title: jobs.title,
    slug: jobs.slug,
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
    status: jobs.status,
    pausedByEmployer: jobs.pausedByEmployer,
    moderationReason: jobs.moderationReason,
    publishedAt: jobs.publishedAt,
    firstPublishedAt: jobs.firstPublishedAt,
    deadlineAt: jobs.deadlineAt,
    viewsCount: jobs.viewsCount,
    createdAt: jobs.createdAt,
    updatedAt: jobs.updatedAt,
  };

  const rows =
    ctx.member.role === "hiring_manager"
      ? await db
          .select(selectColumns)
          .from(jobs)
          .innerJoin(
            jobCollaborators,
            and(
              eq(jobCollaborators.jobId, jobs.id),
              eq(jobCollaborators.userId, ctx.session.user.id)
            )
          )
          .where(and(...baseWhere))
          .orderBy(desc(jobs.updatedAt))
      : await db
          .select(selectColumns)
          .from(jobs)
          .where(and(...baseWhere))
          .orderBy(desc(jobs.updatedAt));

  if (rows.length === 0) {
    return [];
  }

  const jobIds = rows.map((row) => row.id);
  const appCounts = await db
    .select({
      jobId: applications.jobId,
      total: count(),
    })
    .from(applications)
    .where(inArray(applications.jobId, jobIds))
    .groupBy(applications.jobId);

  const countByJobId = new Map(appCounts.map((entry) => [entry.jobId, Number(entry.total)]));

  return rows.map((row) => {
    const applicationsCount = countByJobId.get(row.id) ?? 0;
    return {
      ...row,
      applicationsCount,
      roleEditLocked: isJobRoleEditLocked({
        firstPublishedAt: row.firstPublishedAt,
        applicationsCount,
        now,
      }),
    };
  });
}

export async function getWorkspaceJobDetail(
  ctx: OrgAccessContext,
  jobId: string,
  now: Date = new Date()
): Promise<WorkspaceJobDetail | null> {
  const [job] = await db
    .select()
    .from(jobs)
    .where(
      and(
        eq(jobs.id, jobId),
        eq(jobs.organizationId, ctx.organization.id),
        isNull(jobs.deletedAt)
      )
    )
    .limit(1);

  if (!job) {
    return null;
  }

  if (ctx.member.role === "hiring_manager") {
    const [collab] = await db
      .select({ jobId: jobCollaborators.jobId })
      .from(jobCollaborators)
      .where(
        and(
          eq(jobCollaborators.jobId, job.id),
          eq(jobCollaborators.userId, ctx.session.user.id)
        )
      )
      .limit(1);

    if (!collab) {
      return null;
    }
  }

  const [skillRows, questionRows, [appCountRow]] = await Promise.all([
    db
      .select({
        skillId: jobSkills.skillId,
        requirementType: jobSkills.requirementType,
      })
      .from(jobSkills)
      .where(eq(jobSkills.jobId, job.id)),
    db
      .select()
      .from(jobScreeningQuestions)
      .where(eq(jobScreeningQuestions.jobId, job.id))
      .orderBy(jobScreeningQuestions.sortOrder),
    db
      .select({ total: count() })
      .from(applications)
      .where(eq(applications.jobId, job.id)),
  ]);

  const applicationsCount = Number(appCountRow?.total ?? 0);
  const mustHaveSkillIds = skillRows
    .filter((s) => s.requirementType === "must_have")
    .map((s) => s.skillId);
  const niceToHaveSkillIds = skillRows
    .filter((s) => s.requirementType === "nice_to_have")
    .map((s) => s.skillId);

  return {
    id: job.id,
    title: job.title,
    slug: job.slug,
    level: job.level,
    workingForm: job.workingForm,
    citySlug: job.citySlug,
    address: job.address,
    salaryCurrency: job.salaryCurrency,
    salaryType: job.salaryType,
    salaryMin: job.salaryMin,
    salaryMax: job.salaryMax,
    isNegotiable: job.isNegotiable,
    benefits: job.benefits,
    descriptionHtml: job.descriptionHtml,
    headcount: job.headcount,
    hiredCount: job.hiredCount,
    status: job.status,
    pausedByEmployer: job.pausedByEmployer,
    moderationReason: job.moderationReason,
    publishedAt: job.publishedAt,
    firstPublishedAt: job.firstPublishedAt,
    deadlineAt: job.deadlineAt,
    viewsCount: job.viewsCount,
    applicationsCount,
    roleEditLocked: isJobRoleEditLocked({
      firstPublishedAt: job.firstPublishedAt,
      applicationsCount,
      now,
    }),
    mustHaveSkillIds,
    niceToHaveSkillIds,
    screeningQuestions: questionRows.map((q) => ({
      id: q.id,
      sortOrder: q.sortOrder,
      questionText: q.questionText,
      answerType: q.answerType,
      options: q.optionsJson,
      isRequired: q.isRequired,
      isKnockout: q.isKnockout,
      knockoutExpectedAnswer: q.knockoutExpectedAnswer,
    })),
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  };
}

export async function createWorkspaceJob(
  ctx: OrgAccessContext,
  rawInput: CreateWorkspaceJobInput,
  options: JobServiceExecutionOptions = {}
): Promise<MutatedJobSummary> {
  const parsed = createWorkspaceJobSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new WorkspaceJobServiceError(
      parsed.error.issues[0]?.message ?? "Thông tin tin tuyển dụng không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }

  const data = parsed.data;
  const now = options.now ?? new Date();

  const activeSanction = await getActiveUserSanction(ctx.session.user.id, "job_post_block", now);
  if (activeSanction) {
    throw new WorkspaceJobServiceError(
      formatSanctionBlockMessage(activeSanction),
      403,
      "USER_SANCTIONED_JOB_POST_BLOCK"
    );
  }

  const sanitizedDescriptionHtml = sanitizeRichHtml(data.descriptionHtml);
  const descriptionPlain = stripHtmlToPlainText(sanitizedDescriptionHtml);

  if (descriptionPlain.length < 10) {
    throw new WorkspaceJobServiceError(
      "Mô tả công việc cần chứa ít nhất 10 ký tự văn bản hợp lệ.",
      400,
      "EMPTY_DESCRIPTION"
    );
  }

  const env = getServerEnv();
  const normalizedSalary = normalizeJobSalaryToVndGrossEquiv({
    salaryCurrency: data.salaryCurrency,
    salaryType: data.salaryType,
    salaryMin: data.isNegotiable ? null : (data.salaryMin ?? null),
    salaryMax: data.isNegotiable ? null : (data.salaryMax ?? null),
    isNegotiable: data.isNegotiable,
    usdToVndRate: env.USD_TO_VND_RATE,
    effectiveDate: now,
    region: resolveRegionForCity(data.citySlug),
  });

  const contentHash = computeJobContentHash({
    title: data.title,
    level: data.level,
    workingForm: data.workingForm,
    citySlug: data.citySlug,
    descriptionPlain,
    benefits: data.benefits,
    screeningQuestions: data.screeningQuestions.map((q) => q.questionText),
  });

  const slug = generateUniqueJobSlug(ctx.organization.slug, data.title);

  try {
    return await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(jobs)
        .values({
          organizationId: ctx.organization.id,
          createdByUserId: ctx.session.user.id,
          title: data.title,
          slug,
          level: data.level,
          workingForm: data.workingForm,
          citySlug: data.citySlug,
          address: data.address ?? null,
          salaryCurrency: data.salaryCurrency,
          salaryType: data.salaryType,
          salaryMin: data.isNegotiable ? null : (data.salaryMin ?? null),
          salaryMax: data.isNegotiable ? null : (data.salaryMax ?? null),
          isNegotiable: data.isNegotiable,
          salaryMinVndGrossEquiv: normalizedSalary.minVndGrossEquiv,
          salaryMaxVndGrossEquiv: normalizedSalary.maxVndGrossEquiv,
          benefits: data.benefits,
          descriptionHtml: sanitizedDescriptionHtml,
          headcount: data.headcount,
          hiredCount: 0,
          status: "draft",
          pausedByEmployer: false,
          deadlineAt: data.deadlineAt ?? null,
          contentHash,
          createdAt: now,
          updatedAt: now,
        })
        .returning({
          id: jobs.id,
          slug: jobs.slug,
          title: jobs.title,
          status: jobs.status,
          salaryMinVndGrossEquiv: jobs.salaryMinVndGrossEquiv,
          salaryMaxVndGrossEquiv: jobs.salaryMaxVndGrossEquiv,
          contentHash: jobs.contentHash,
        });

      if (!created) {
        throw new Error("Failed to create job record");
      }

      const skillRows = buildDisjointSkillRows(
        created.id,
        data.mustHaveSkillIds,
        data.niceToHaveSkillIds
      );
      if (skillRows.length > 0) {
        await tx.insert(jobSkills).values(skillRows);
      }

      const questionRows = buildScreeningRows(created.id, data.screeningQuestions);
      if (questionRows.length > 0) {
        await tx.insert(jobScreeningQuestions).values(questionRows);
      }

      await tx.insert(jobPipelineStages).values(
        DEFAULT_JOB_PIPELINE_STAGES.map((stage) => ({
          jobId: created.id,
          name: stage.name,
          stageType: stage.stageType,
          sortOrder: stage.sortOrder,
          isSystemLocked: stage.isSystemLocked,
        }))
      );

      await tx.insert(auditLogs).values({
        actorUserId: ctx.session.user.id,
        organizationId: ctx.organization.id,
        action: "job.create",
        targetType: "job",
        targetId: created.id,
        ipHash: options.ipHash ?? null,
        userAgent: options.userAgent ?? null,
        metadataJson: { slug: created.slug, status: created.status },
      });

      return {
        id: created.id,
        slug: created.slug,
        title: created.title,
        status: created.status,
        salaryMinVndGrossEquiv: created.salaryMinVndGrossEquiv,
        salaryMaxVndGrossEquiv: created.salaryMaxVndGrossEquiv,
        contentHash: created.contentHash ?? contentHash,
      };
    });
  } catch (error) {
    if (getPgErrorCode(error) === "23503") {
      throw new WorkspaceJobServiceError(
        "Danh sách kỹ năng chứa mã kỹ năng không tồn tại.",
        400,
        "INVALID_SKILL_ID"
      );
    }
    throw error;
  }
}

export async function updateWorkspaceJob(
  ctx: OrgAccessContext,
  jobId: string,
  rawInput: UpdateWorkspaceJobInput,
  options: JobServiceExecutionOptions = {}
): Promise<MutatedJobSummary> {
  const parsed = updateWorkspaceJobSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new WorkspaceJobServiceError(
      parsed.error.issues[0]?.message ?? "Dữ liệu cập nhật tin tuyển dụng không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }

  const data = parsed.data;
  const now = options.now ?? new Date();
  const env = getServerEnv();

  // Pre-load job payload outside the FOR UPDATE lock so any scam evaluation never holds a DB lock
  const [preJob] = await db
    .select({
      id: jobs.id,
      title: jobs.title,
      level: jobs.level,
      workingForm: jobs.workingForm,
      citySlug: jobs.citySlug,
      benefits: jobs.benefits,
      descriptionHtml: jobs.descriptionHtml,
      status: jobs.status,
      contentHash: jobs.contentHash,
    })
    .from(jobs)
    .where(
      and(
        eq(jobs.id, jobId),
        eq(jobs.organizationId, ctx.organization.id),
        isNull(jobs.deletedAt)
      )
    )
    .limit(1);

  if (!preJob) {
    throw new WorkspaceJobServiceError(
      "Không tìm thấy tin tuyển dụng trong workspace này.",
      404,
      "JOB_NOT_FOUND"
    );
  }

  if (CLOSED_JOB_STATUSES.has(preJob.status)) {
    throw new WorkspaceJobServiceError(
      "Tin tuyển dụng đã đóng nên không thể chỉnh sửa nội dung.",
      409,
      "JOB_CLOSED_READ_ONLY"
    );
  }

  const preDescriptionHtml =
    data.descriptionHtml !== undefined
      ? sanitizeRichHtml(data.descriptionHtml)
      : preJob.descriptionHtml;
  const preDescriptionPlain = stripHtmlToPlainText(preDescriptionHtml);
  if (preDescriptionPlain.length < 10) {
    throw new WorkspaceJobServiceError(
      "Mô tả công việc cần chứa ít nhất 10 ký tự văn bản hợp lệ.",
      400,
      "EMPTY_DESCRIPTION"
    );
  }

  let preScreeningTexts: string[];
  if (rawInput.screeningQuestions !== undefined && data.screeningQuestions !== undefined) {
    preScreeningTexts = data.screeningQuestions.map((q) => q.questionText);
  } else {
    const existingPreQuestions = await db
      .select({ questionText: jobScreeningQuestions.questionText })
      .from(jobScreeningQuestions)
      .where(eq(jobScreeningQuestions.jobId, preJob.id))
      .orderBy(jobScreeningQuestions.sortOrder);
    preScreeningTexts = existingPreQuestions.map((q) => q.questionText);
  }

  const preNextTitle = data.title ?? preJob.title;
  const preNextLevel = data.level ?? preJob.level;
  const preNextWorkingForm = data.workingForm ?? preJob.workingForm;
  const preNextCitySlug = data.citySlug ?? preJob.citySlug;
  const preNextBenefits =
    rawInput.benefits !== undefined ? (data.benefits ?? preJob.benefits) : preJob.benefits;
  const preNextContentHash = computeJobContentHash({
    title: preNextTitle,
    level: preNextLevel,
    workingForm: preNextWorkingForm,
    citySlug: preNextCitySlug,
    descriptionPlain: preDescriptionPlain,
    benefits: preNextBenefits,
    screeningQuestions: preScreeningTexts,
  });

  let preScamEvaluation: ScamEvaluationResult | null = null;
  if (
    (preJob.status === "published" || preJob.status === "pending_moderation") &&
    preNextContentHash !== preJob.contentHash
  ) {
    preScamEvaluation = await evaluateJobForScam(
      {
        title: preNextTitle,
        descriptionPlain: preDescriptionPlain,
        benefits: preNextBenefits,
        screeningQuestions: preScreeningTexts,
      },
      {
        jobId: preJob.id,
        contentHash: preNextContentHash,
        geminiClient: options.geminiClient,
        skipCache: options.skipScamCache,
        now,
      }
    );
  }

  try {
    const txResult = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(jobs)
        .where(
          and(
            eq(jobs.id, jobId),
            eq(jobs.organizationId, ctx.organization.id),
            isNull(jobs.deletedAt)
          )
        )
        .for("update");

      if (!existing) {
        throw new WorkspaceJobServiceError(
          "Không tìm thấy tin tuyển dụng trong workspace này.",
          404,
          "JOB_NOT_FOUND"
        );
      }

      if (CLOSED_JOB_STATUSES.has(existing.status)) {
        throw new WorkspaceJobServiceError(
          "Tin tuyển dụng đã đóng nên không thể chỉnh sửa nội dung.",
          409,
          "JOB_CLOSED_READ_ONLY"
        );
      }

      const [appCountRow] = await tx
        .select({ total: count() })
        .from(applications)
        .where(eq(applications.jobId, existing.id));

      const applicationsCount = Number(appCountRow?.total ?? 0);

      if (existing.firstPublishedAt !== null) {
        const locked = isJobRoleEditLocked({
          firstPublishedAt: existing.firstPublishedAt,
          applicationsCount,
          now,
        });

        const titleChanged = data.title !== undefined && data.title !== existing.title;
        const levelChanged = data.level !== undefined && data.level !== existing.level;

        if (locked && (titleChanged || levelChanged)) {
          throw new WorkspaceJobServiceError(
            "Không thể thay đổi tiêu đề hoặc cấp bậc sau 48 giờ kể từ lần xuất bản đầu tiên hoặc khi đã có ứng viên nộp hồ sơ.",
            409,
            "JOB_ROLE_EDIT_LOCKED"
          );
        }
      }

      const nextTitle = data.title ?? existing.title;
      const nextLevel = data.level ?? existing.level;
      const nextWorkingForm = data.workingForm ?? existing.workingForm;
      const nextCitySlug = data.citySlug ?? existing.citySlug;
      const nextAddress = data.address !== undefined ? data.address : existing.address;
      const nextBenefits =
        rawInput.benefits !== undefined ? (data.benefits ?? existing.benefits) : existing.benefits;
      const nextHeadcount =
        rawInput.headcount !== undefined
          ? (data.headcount ?? existing.headcount)
          : existing.headcount;
      const nextDeadlineAt = data.deadlineAt !== undefined ? data.deadlineAt : existing.deadlineAt;

      if (nextHeadcount < existing.hiredCount) {
        throw new WorkspaceJobServiceError(
          `Số lượng cần tuyển (${nextHeadcount}) không thể nhỏ hơn số ứng viên đã tuyển (${existing.hiredCount}).`,
          409,
          "HEADCOUNT_BELOW_HIRED"
        );
      }

      const nextDescriptionHtml =
        data.descriptionHtml !== undefined
          ? sanitizeRichHtml(data.descriptionHtml)
          : existing.descriptionHtml;
      const nextDescriptionPlain = stripHtmlToPlainText(nextDescriptionHtml);
      if (nextDescriptionPlain.length < 10) {
        throw new WorkspaceJobServiceError(
          "Mô tả công việc cần chứa ít nhất 10 ký tự văn bản hợp lệ.",
          400,
          "EMPTY_DESCRIPTION"
        );
      }

      const nextIsNegotiable =
        rawInput.isNegotiable !== undefined
          ? (data.isNegotiable ?? existing.isNegotiable)
          : existing.isNegotiable;
      const nextSalaryCurrency =
        rawInput.salaryCurrency !== undefined
          ? (data.salaryCurrency ?? existing.salaryCurrency)
          : existing.salaryCurrency;
      const nextSalaryType =
        rawInput.salaryType !== undefined
          ? (data.salaryType ?? existing.salaryType)
          : existing.salaryType;
      const nextSalaryMin = nextIsNegotiable
        ? null
        : data.salaryMin !== undefined
          ? data.salaryMin
          : existing.salaryMin;
      const nextSalaryMax = nextIsNegotiable
        ? null
        : data.salaryMax !== undefined
          ? data.salaryMax
          : existing.salaryMax;

      if (!nextIsNegotiable && nextSalaryMin === null && nextSalaryMax === null) {
        throw new WorkspaceJobServiceError(
          "Vui lòng nhập khoảng lương hoặc chọn Thỏa thuận.",
          400,
          "VALIDATION_ERROR"
        );
      }
      if (
        nextSalaryMin !== null &&
        nextSalaryMax !== null &&
        nextSalaryMax < nextSalaryMin
      ) {
        throw new WorkspaceJobServiceError(
          "Mức lương tối đa phải lớn hơn hoặc bằng mức lương tối thiểu.",
          400,
          "VALIDATION_ERROR"
        );
      }

      const normalizedSalary = normalizeJobSalaryToVndGrossEquiv({
        salaryCurrency: nextSalaryCurrency,
        salaryType: nextSalaryType,
        salaryMin: nextSalaryMin,
        salaryMax: nextSalaryMax,
        isNegotiable: nextIsNegotiable,
        usdToVndRate: env.USD_TO_VND_RATE,
        effectiveDate: now,
        region: resolveRegionForCity(nextCitySlug),
      });

      if (rawInput.mustHaveSkillIds !== undefined || rawInput.niceToHaveSkillIds !== undefined) {
        const currentSkills = await tx
          .select({
            skillId: jobSkills.skillId,
            requirementType: jobSkills.requirementType,
          })
          .from(jobSkills)
          .where(eq(jobSkills.jobId, existing.id));

        const nextMust =
          rawInput.mustHaveSkillIds !== undefined
            ? (data.mustHaveSkillIds ?? [])
            : currentSkills
                .filter((s) => s.requirementType === "must_have")
                .map((s) => s.skillId);
        const nextNice =
          rawInput.niceToHaveSkillIds !== undefined
            ? (data.niceToHaveSkillIds ?? [])
            : currentSkills
                .filter((s) => s.requirementType === "nice_to_have")
                .map((s) => s.skillId);

        const skillRows = buildDisjointSkillRows(existing.id, nextMust, nextNice);
        await tx.delete(jobSkills).where(eq(jobSkills.jobId, existing.id));
        if (skillRows.length > 0) {
          await tx.insert(jobSkills).values(skillRows);
        }
      }

      let screeningTexts: string[];
      if (rawInput.screeningQuestions !== undefined && data.screeningQuestions !== undefined) {
        if (applicationsCount > 0) {
          const existingQuestions = await tx
            .select({
              questionText: jobScreeningQuestions.questionText,
              answerType: jobScreeningQuestions.answerType,
              optionsJson: jobScreeningQuestions.optionsJson,
              isRequired: jobScreeningQuestions.isRequired,
              isKnockout: jobScreeningQuestions.isKnockout,
              knockoutExpectedAnswer: jobScreeningQuestions.knockoutExpectedAnswer,
            })
            .from(jobScreeningQuestions)
            .where(eq(jobScreeningQuestions.jobId, existing.id))
            .orderBy(jobScreeningQuestions.sortOrder);

          if (!areScreeningQuestionsEqual(existingQuestions, data.screeningQuestions)) {
            throw new WorkspaceJobServiceError(
              "Tin tuyển dụng đã có ứng viên nộp hồ sơ nên không thể chỉnh sửa bộ câu hỏi sàng lọc.",
              409,
              "SCREENING_QUESTIONS_LOCKED"
            );
          }

          screeningTexts = existingQuestions.map((q) => q.questionText);
        } else {
          await tx
            .delete(jobScreeningQuestions)
            .where(eq(jobScreeningQuestions.jobId, existing.id));
          const questionRows = buildScreeningRows(existing.id, data.screeningQuestions);
          if (questionRows.length > 0) {
            await tx.insert(jobScreeningQuestions).values(questionRows);
          }
          screeningTexts = data.screeningQuestions.map((q) => q.questionText);
        }
      } else {
        const existingQuestions = await tx
          .select({ questionText: jobScreeningQuestions.questionText })
          .from(jobScreeningQuestions)
          .where(eq(jobScreeningQuestions.jobId, existing.id))
          .orderBy(jobScreeningQuestions.sortOrder);
        screeningTexts = existingQuestions.map((q) => q.questionText);
      }

      const contentHash = computeJobContentHash({
        title: nextTitle,
        level: nextLevel,
        workingForm: nextWorkingForm,
        citySlug: nextCitySlug,
        descriptionPlain: nextDescriptionPlain,
        benefits: nextBenefits,
        screeningQuestions: screeningTexts,
      });

      const requiresScamCheck =
        (existing.status === "published" || existing.status === "pending_moderation") &&
        contentHash !== existing.contentHash;

      if (requiresScamCheck && (!preScamEvaluation || contentHash !== preNextContentHash)) {
        throw new WorkspaceJobServiceError(
          "Nội dung tin tuyển dụng đã bị chỉnh sửa đồng thời. Vui lòng thử cập nhật lại.",
          409,
          "JOB_CONTENT_CHANGED_CONCURRENTLY"
        );
      }

      const scamFlagged =
        requiresScamCheck &&
        preScamEvaluation !== null &&
        preScamEvaluation.decision !== "allow";

      const nextStatus: JobStatus = scamFlagged ? "pending_moderation" : existing.status;
      const nextModerationReason = scamFlagged
        ? resolvePendingModerationReason({
            scamEvaluation: preScamEvaluation!,
            verificationStatus: "verified",
            verifiedEmailDomains: ["verified"],
          })
        : existing.moderationReason;

      const [updated] = await tx
        .update(jobs)
        .set({
          title: nextTitle,
          level: nextLevel,
          workingForm: nextWorkingForm,
          citySlug: nextCitySlug,
          address: nextAddress,
          salaryCurrency: nextSalaryCurrency,
          salaryType: nextSalaryType,
          salaryMin: nextSalaryMin,
          salaryMax: nextSalaryMax,
          isNegotiable: nextIsNegotiable,
          salaryMinVndGrossEquiv: normalizedSalary.minVndGrossEquiv,
          salaryMaxVndGrossEquiv: normalizedSalary.maxVndGrossEquiv,
          benefits: nextBenefits,
          descriptionHtml: nextDescriptionHtml,
          headcount: nextHeadcount,
          deadlineAt: nextDeadlineAt,
          status: nextStatus,
          moderationReason: nextModerationReason,
          contentHash,
          updatedAt: now,
        })
        .where(eq(jobs.id, existing.id))
        .returning({
          id: jobs.id,
          slug: jobs.slug,
          title: jobs.title,
          status: jobs.status,
          salaryMinVndGrossEquiv: jobs.salaryMinVndGrossEquiv,
          salaryMaxVndGrossEquiv: jobs.salaryMaxVndGrossEquiv,
          contentHash: jobs.contentHash,
        });

      if (!updated) {
        throw new Error("Failed to update job record");
      }

      await tx.insert(auditLogs).values({
        actorUserId: ctx.session.user.id,
        organizationId: ctx.organization.id,
        action: "job.update",
        targetType: "job",
        targetId: updated.id,
        ipHash: options.ipHash ?? null,
        userAgent: options.userAgent ?? null,
        metadataJson: {
          contentHash,
          status: updated.status,
          ...(scamFlagged
            ? {
                downgradedToModeration: true,
                scamRiskLevel: preScamEvaluation?.riskLevel,
                scamSource: preScamEvaluation?.source,
                matchedRules: preScamEvaluation?.matchedRules,
              }
            : {}),
        },
      });

      if (scamFlagged && preScamEvaluation) {
        await tx.insert(auditLogs).values({
          actorUserId: ctx.session.user.id,
          organizationId: ctx.organization.id,
          action: "job.moderation_downgrade",
          targetType: "job",
          targetId: updated.id,
          ipHash: options.ipHash ?? null,
          userAgent: options.userAgent ?? null,
          metadataJson: {
            previousStatus: existing.status,
            status: "pending_moderation",
            contentHash,
            scamRiskLevel: preScamEvaluation.riskLevel,
            scamSource: preScamEvaluation.source,
            deterministicOverride: preScamEvaluation.deterministicOverride,
            matchedRules: preScamEvaluation.matchedRules,
          },
        });
      }

      const materialChangedFields: MaterialJobEditField[] = [];
      if (existing.status === "published" && updated.status === "published") {
        const salaryChanged =
          nextSalaryCurrency !== existing.salaryCurrency ||
          nextSalaryType !== existing.salaryType ||
          nextSalaryMin !== existing.salaryMin ||
          nextSalaryMax !== existing.salaryMax ||
          nextIsNegotiable !== existing.isNegotiable;
        if (salaryChanged) {
          materialChangedFields.push("salary");
        }
        if (nextCitySlug !== existing.citySlug) {
          materialChangedFields.push("location");
        }
        if (nextWorkingForm !== existing.workingForm) {
          materialChangedFields.push("working_form");
        }
      }

      return {
        summary: {
          id: updated.id,
          slug: updated.slug,
          title: updated.title,
          status: updated.status,
          salaryMinVndGrossEquiv: updated.salaryMinVndGrossEquiv,
          salaryMaxVndGrossEquiv: updated.salaryMaxVndGrossEquiv,
          contentHash: updated.contentHash ?? contentHash,
        },
        materialChangedFields,
      };
    });

    if (txResult.materialChangedFields.length > 0) {
      try {
        await notifyApplicantsOfMaterialJobEdit({
          jobId: txResult.summary.id,
          jobSlug: txResult.summary.slug,
          jobTitle: txResult.summary.title,
          organizationName: ctx.organization.name,
          changedFields: txResult.materialChangedFields,
          now,
        });
      } catch (err) {
        logger.error(
          { err, jobId: txResult.summary.id },
          "notifyApplicantsOfMaterialJobEdit failed"
        );
      }
    }

    return txResult.summary;
  } catch (error) {
    if (getPgErrorCode(error) === "23503") {
      throw new WorkspaceJobServiceError(
        "Danh sách kỹ năng chứa mã kỹ năng không tồn tại.",
        400,
        "INVALID_SKILL_ID"
      );
    }
    throw error;
  }
}

function resolvePendingModerationReason(params: {
  scamEvaluation: ScamEvaluationResult;
  verificationStatus: string;
  verifiedEmailDomains: readonly string[];
  trustGraduation?: {
    graduatedCount: number;
    threshold: number;
  } | null;
}): string {
  if (params.scamEvaluation.decision !== "allow") {
    return (
      params.scamEvaluation.reasons.join(" ") ||
      "Tin tuyển dụng bị gắn cờ an toàn nội dung và cần kiểm duyệt thủ công."
    );
  }
  if (params.verificationStatus !== "verified") {
    return "Hồ sơ doanh nghiệp chưa hoàn tất xác thực; tin được chuyển hàng đợi kiểm duyệt.";
  }
  if (params.verifiedEmailDomains.length === 0) {
    return "Doanh nghiệp chưa xác minh tên miền email (Verified Domain); tin được chuyển hàng đợi kiểm duyệt.";
  }
  if (
    params.trustGraduation &&
    params.trustGraduation.threshold > 0 &&
    params.trustGraduation.graduatedCount < params.trustGraduation.threshold
  ) {
    return `Doanh nghiệp mới cần quản trị viên duyệt ${params.trustGraduation.threshold} tin tuyển dụng đầu tiên (đã duyệt ${params.trustGraduation.graduatedCount}/${params.trustGraduation.threshold}) trước khi mở tự động xuất bản.`;
  }
  return "Tin tuyển dụng cần kiểm duyệt thủ công.";
}

/**
 * Publishes a draft/rejected job with atomic organization-level row locking (`FOR UPDATE`)
 * for Free Quota enforcement (5 active jobs / 10 new publishes per 30 days) and scam evaluation.
 */
export async function publishWorkspaceJob(
  ctx: OrgAccessContext,
  jobId: string,
  options: JobServiceExecutionOptions = {}
): Promise<PublishWorkspaceJobResult> {
  const now = options.now ?? new Date();

  const activeSanction = await getActiveUserSanction(ctx.session.user.id, "job_post_block", now);
  if (activeSanction) {
    throw new WorkspaceJobServiceError(
      formatSanctionBlockMessage(activeSanction),
      403,
      "USER_SANCTIONED_JOB_POST_BLOCK"
    );
  }

  // Read Trust Graduation threshold BEFORE opening any DB row locks
  const firstNJobsRequireReview = await getFirstNJobsRequireReview();

  // Pre-load job payload outside the FOR UPDATE lock so any Gemini API call never holds a DB lock
  const [preJob] = await db
    .select({
      id: jobs.id,
      title: jobs.title,
      descriptionHtml: jobs.descriptionHtml,
      benefits: jobs.benefits,
      status: jobs.status,
      pausedByEmployer: jobs.pausedByEmployer,
      contentHash: jobs.contentHash,
    })
    .from(jobs)
    .where(
      and(
        eq(jobs.id, jobId),
        eq(jobs.organizationId, ctx.organization.id),
        isNull(jobs.deletedAt)
      )
    )
    .limit(1);

  if (!preJob) {
    throw new WorkspaceJobServiceError(
      "Không tìm thấy tin tuyển dụng trong workspace này.",
      404,
      "JOB_NOT_FOUND"
    );
  }

  if (!isPublishableOrAdminHidden(preJob)) {
    throw new WorkspaceJobServiceError(
      "Chỉ có thể xuất bản hoặc gửi duyệt lại tin bản nháp, tin bị từ chối hoặc tin bị quản trị viên tạm ẩn.",
      409,
      "JOB_NOT_PUBLISHABLE"
    );
  }

  const questionRows = await db
    .select({ questionText: jobScreeningQuestions.questionText })
    .from(jobScreeningQuestions)
    .where(eq(jobScreeningQuestions.jobId, preJob.id))
    .orderBy(jobScreeningQuestions.sortOrder);

  const scamEvaluation = await evaluateJobForScam(
    {
      title: preJob.title,
      descriptionPlain: stripHtmlToPlainText(preJob.descriptionHtml),
      benefits: preJob.benefits,
      screeningQuestions: questionRows.map((q) => q.questionText),
    },
    {
      jobId: preJob.id,
      contentHash: preJob.contentHash ?? undefined,
      geminiClient: options.geminiClient,
      skipCache: options.skipScamCache,
      now,
    }
  );

  const txResult = await db.transaction(async (tx) => {
    // Strict lock ordering: organizations FOR UPDATE -> jobs FOR UPDATE (zero deadlocks)
    const [org] = await tx
      .select({
        id: organizations.id,
        name: organizations.name,
        verificationStatus: organizations.verificationStatus,
        bannedAt: organizations.bannedAt,
        deletedAt: organizations.deletedAt,
        verifiedEmailDomains: organizations.verifiedEmailDomains,
        freeActiveJobLimit: organizations.freeActiveJobLimit,
        freeMonthlyPublishCap: organizations.freeMonthlyPublishCap,
      })
      .from(organizations)
      .where(eq(organizations.id, ctx.organization.id))
      .for("update");

    if (!org || org.deletedAt !== null) {
      throw new WorkspaceJobServiceError("Tổ chức không tồn tại.", 404, "ORG_NOT_FOUND");
    }

    if (
      org.bannedAt !== null ||
      org.verificationStatus === "rejected" ||
      org.verificationStatus === "suspended"
    ) {
      throw new WorkspaceJobServiceError(
        "Tổ chức đang bị tạm khóa hoặc bị từ chối xác thực nên không thể xuất bản tin.",
        403,
        "ORG_BLOCKED"
      );
    }

    const [job] = await tx
      .select()
      .from(jobs)
      .where(
        and(
          eq(jobs.id, jobId),
          eq(jobs.organizationId, org.id),
          isNull(jobs.deletedAt)
        )
      )
      .for("update");

    if (!job) {
      throw new WorkspaceJobServiceError(
        "Không tìm thấy tin tuyển dụng trong workspace này.",
        404,
        "JOB_NOT_FOUND"
      );
    }

    if (!isPublishableOrAdminHidden(job)) {
      throw new WorkspaceJobServiceError(
        "Tin tuyển dụng đã được xuất bản hoặc không ở trạng thái có thể xuất bản.",
        409,
        "JOB_NOT_PUBLISHABLE"
      );
    }

    if (job.contentHash !== preJob.contentHash) {
      throw new WorkspaceJobServiceError(
        "Nội dung tin tuyển dụng đã thay đổi đồng thời trong lúc kiểm duyệt. Vui lòng xuất bản lại.",
        409,
        "JOB_CONTENT_CHANGED_CONCURRENTLY"
      );
    }

    if (job.deadlineAt !== null && job.deadlineAt <= now) {
      throw new WorkspaceJobServiceError(
        "Hạn nộp hồ sơ phải lớn hơn thời điểm hiện tại trước khi xuất bản.",
        400,
        "JOB_DEADLINE_EXPIRED"
      );
    }

    if (job.hiredCount >= job.headcount) {
      throw new WorkspaceJobServiceError(
        "Tin tuyển dụng đã tuyển đủ số lượng headcount.",
        409,
        "JOB_ALREADY_FILLED"
      );
    }

    const [activeRow] = await tx
      .select({ value: count() })
      .from(jobs)
      .where(
        and(
          eq(jobs.organizationId, org.id),
          inArray(jobs.status, ["published", "pending_moderation"]),
          isNull(jobs.deletedAt),
          lt(jobs.hiredCount, jobs.headcount),
          or(isNull(jobs.deadlineAt), gt(jobs.deadlineAt, now))
        )
      );

    const activeCount = Number(activeRow?.value ?? 0);
    if (activeCount >= org.freeActiveJobLimit) {
      throw new WorkspaceJobServiceError(
        `Tổ chức đã đạt giới hạn tối đa ${org.freeActiveJobLimit} tin tuyển dụng đang hoạt động.`,
        409,
        "ACTIVE_JOB_QUOTA_EXCEEDED"
      );
    }

    if (job.firstPublishedAt === null) {
      const windowStart = new Date(now.getTime() - MONTHLY_QUOTA_WINDOW_MS);
      const [monthlyRow] = await tx
        .select({ value: count() })
        .from(jobs)
        .where(
          and(
            eq(jobs.organizationId, org.id),
            isNotNull(jobs.firstPublishedAt),
            gte(jobs.firstPublishedAt, windowStart)
          )
        );

      const monthlyCount = Number(monthlyRow?.value ?? 0);
      if (monthlyCount >= org.freeMonthlyPublishCap) {
        throw new WorkspaceJobServiceError(
          `Tổ chức đã dùng hết ${org.freeMonthlyPublishCap} lượt đăng tin mới trong 30 ngày gần nhất.`,
          409,
          "MONTHLY_PUBLISH_CAP_EXCEEDED"
        );
      }
    }

    const isResubmittingAdminHidden = job.status === "paused" && !job.pausedByEmployer;
    const requiresTrustGraduationCheck =
      job.firstPublishedAt === null && firstNJobsRequireReview > 0;
    const graduatedCount = requiresTrustGraduationCheck
      ? await countOrgGraduatedJobs(tx, org.id)
      : firstNJobsRequireReview;
    const isTrustGraduated =
      !requiresTrustGraduationCheck || graduatedCount >= firstNJobsRequireReview;

    const canAutoPublish =
      !isResubmittingAdminHidden &&
      org.verificationStatus === "verified" &&
      org.verifiedEmailDomains.length > 0 &&
      scamEvaluation.decision === "allow" &&
      isTrustGraduated;

    const nextStatus: "published" | "pending_moderation" = canAutoPublish
      ? "published"
      : "pending_moderation";
    const nextPublishedAt = canAutoPublish ? now : job.publishedAt;
    const nextFirstPublishedAt = canAutoPublish ? (job.firstPublishedAt ?? now) : job.firstPublishedAt;
    const nextModerationReason = canAutoPublish
      ? null
      : isResubmittingAdminHidden && scamEvaluation.decision === "allow"
        ? "Nhà tuyển dụng đã chỉnh sửa nội dung và gửi kiểm duyệt lại sau khi tin bị tạm ẩn."
        : resolvePendingModerationReason({
            scamEvaluation,
            verificationStatus: org.verificationStatus,
            verifiedEmailDomains: org.verifiedEmailDomains,
            trustGraduation: requiresTrustGraduationCheck
              ? { graduatedCount, threshold: firstNJobsRequireReview }
              : null,
          });

    const wasFirstPublish = job.firstPublishedAt === null;

    await tx
      .update(jobs)
      .set({
        status: nextStatus,
        publishedAt: nextPublishedAt,
        firstPublishedAt: nextFirstPublishedAt,
        pausedByEmployer: false,
        pausedAt: null,
        moderationReason: nextModerationReason,
        updatedAt: now,
      })
      .where(eq(jobs.id, job.id));

    await tx.insert(auditLogs).values({
      actorUserId: ctx.session.user.id,
      organizationId: org.id,
      action: canAutoPublish ? "job.publish" : "job.submit_moderation",
      targetType: "job",
      targetId: job.id,
      ipHash: options.ipHash ?? null,
      userAgent: options.userAgent ?? null,
      metadataJson: {
        status: nextStatus,
        scamRiskLevel: scamEvaluation.riskLevel,
        scamSource: scamEvaluation.source,
        deterministicOverride: scamEvaluation.deterministicOverride,
        matchedRules: scamEvaluation.matchedRules,
        ...(isResubmittingAdminHidden ? { resubmittedAfterAdminHide: true } : {}),
      },
    });

    return {
      result: {
        jobId: job.id,
        slug: job.slug,
        status: nextStatus,
        moderationReason: nextModerationReason,
        firstPublishedAt: nextFirstPublishedAt,
        publishedAt: nextPublishedAt,
        scamEvaluation,
      },
      wasFirstPublish,
      jobTitle: job.title,
      organizationName: org.name,
    };
  });

  if (txResult.result.status === "published" && txResult.wasFirstPublish) {
    try {
      await notifyCompanyFollowersOfNewJob({
        organizationId: ctx.organization.id,
        organizationName: txResult.organizationName,
        jobId: txResult.result.jobId,
        jobSlug: txResult.result.slug,
        jobTitle: txResult.jobTitle,
        now,
      });
    } catch (err) {
      logger.error(
        { err, jobId: txResult.result.jobId },
        "notifyCompanyFollowersOfNewJob failed"
      );
    }
  }

  return txResult.result;
}

export async function pauseWorkspaceJob(
  ctx: OrgAccessContext,
  jobId: string,
  options: JobServiceExecutionOptions = {}
): Promise<JobStatusTransitionResult> {
  const now = options.now ?? new Date();

  return await db.transaction(async (tx) => {
    const [job] = await tx
      .select({
        id: jobs.id,
        status: jobs.status,
      })
      .from(jobs)
      .where(
        and(
          eq(jobs.id, jobId),
          eq(jobs.organizationId, ctx.organization.id),
          isNull(jobs.deletedAt)
        )
      )
      .for("update");

    if (!job) {
      throw new WorkspaceJobServiceError(
        "Không tìm thấy tin tuyển dụng trong workspace này.",
        404,
        "JOB_NOT_FOUND"
      );
    }

    if (job.status !== "published" && job.status !== "pending_moderation") {
      throw new WorkspaceJobServiceError(
        "Chỉ có thể tạm dừng tin đang hiển thị hoặc đang chờ kiểm duyệt.",
        409,
        "JOB_NOT_PAUSABLE"
      );
    }

    await tx
      .update(jobs)
      .set({
        status: "paused",
        pausedByEmployer: true,
        pausedAt: now,
        updatedAt: now,
      })
      .where(eq(jobs.id, job.id));

    await tx.insert(auditLogs).values({
      actorUserId: ctx.session.user.id,
      organizationId: ctx.organization.id,
      action: "job.pause",
      targetType: "job",
      targetId: job.id,
      ipHash: options.ipHash ?? null,
      userAgent: options.userAgent ?? null,
      metadataJson: { previousStatus: job.status },
    });

    return {
      jobId: job.id,
      status: "paused",
      pausedByEmployer: true,
    };
  });
}

/**
 * Resumes an employer-paused job without consuming a new 30-day firstPublishedAt slot.
 * Pre-loads and evaluates scam moderation outside the lock, verifies contentHash & org verification
 * atomically under `FOR UPDATE`, and routes flagged/unverified jobs to `pending_moderation`.
 */
export async function resumeWorkspaceJob(
  ctx: OrgAccessContext,
  jobId: string,
  options: JobServiceExecutionOptions = {}
): Promise<JobStatusTransitionResult> {
  const now = options.now ?? new Date();

  const [preJob] = await db
    .select({
      id: jobs.id,
      title: jobs.title,
      descriptionHtml: jobs.descriptionHtml,
      benefits: jobs.benefits,
      status: jobs.status,
      pausedByEmployer: jobs.pausedByEmployer,
      contentHash: jobs.contentHash,
    })
    .from(jobs)
    .where(
      and(
        eq(jobs.id, jobId),
        eq(jobs.organizationId, ctx.organization.id),
        isNull(jobs.deletedAt)
      )
    )
    .limit(1);

  if (!preJob) {
    throw new WorkspaceJobServiceError(
      "Không tìm thấy tin tuyển dụng trong workspace này.",
      404,
      "JOB_NOT_FOUND"
    );
  }

  if (preJob.status !== "paused") {
    throw new WorkspaceJobServiceError(
      "Chỉ có thể mở lại tin đang ở trạng thái tạm dừng.",
      409,
      "JOB_NOT_PAUSED"
    );
  }

  if (!preJob.pausedByEmployer) {
    throw new WorkspaceJobServiceError(
      "Tin tuyển dụng này đang bị quản trị viên tạm ẩn và không thể tự mở lại.",
      403,
      "JOB_ADMIN_HIDDEN"
    );
  }

  const questionRows = await db
    .select({ questionText: jobScreeningQuestions.questionText })
    .from(jobScreeningQuestions)
    .where(eq(jobScreeningQuestions.jobId, preJob.id))
    .orderBy(jobScreeningQuestions.sortOrder);

  const scamEvaluation = await evaluateJobForScam(
    {
      title: preJob.title,
      descriptionPlain: stripHtmlToPlainText(preJob.descriptionHtml),
      benefits: preJob.benefits,
      screeningQuestions: questionRows.map((q) => q.questionText),
    },
    {
      jobId: preJob.id,
      contentHash: preJob.contentHash ?? undefined,
      geminiClient: options.geminiClient,
      skipCache: options.skipScamCache,
      now,
    }
  );

  return await db.transaction(async (tx) => {
    // Lock organizations first to match publishWorkspaceJob lock ordering
    const [org] = await tx
      .select({
        id: organizations.id,
        verificationStatus: organizations.verificationStatus,
        bannedAt: organizations.bannedAt,
        deletedAt: organizations.deletedAt,
        verifiedEmailDomains: organizations.verifiedEmailDomains,
        freeActiveJobLimit: organizations.freeActiveJobLimit,
      })
      .from(organizations)
      .where(eq(organizations.id, ctx.organization.id))
      .for("update");

    if (!org || org.deletedAt !== null) {
      throw new WorkspaceJobServiceError("Tổ chức không tồn tại.", 404, "ORG_NOT_FOUND");
    }

    if (
      org.bannedAt !== null ||
      org.verificationStatus === "rejected" ||
      org.verificationStatus === "suspended"
    ) {
      throw new WorkspaceJobServiceError(
        "Tổ chức đang bị tạm khóa hoặc bị từ chối xác thực nên không thể mở lại tin.",
        403,
        "ORG_BLOCKED"
      );
    }

    const [job] = await tx
      .select()
      .from(jobs)
      .where(
        and(
          eq(jobs.id, jobId),
          eq(jobs.organizationId, org.id),
          isNull(jobs.deletedAt)
        )
      )
      .for("update");

    if (!job) {
      throw new WorkspaceJobServiceError(
        "Không tìm thấy tin tuyển dụng trong workspace này.",
        404,
        "JOB_NOT_FOUND"
      );
    }

    if (job.status !== "paused") {
      throw new WorkspaceJobServiceError(
        "Chỉ có thể mở lại tin đang ở trạng thái tạm dừng.",
        409,
        "JOB_NOT_PAUSED"
      );
    }

    if (!job.pausedByEmployer) {
      throw new WorkspaceJobServiceError(
        "Tin tuyển dụng này đang bị quản trị viên tạm ẩn và không thể tự mở lại.",
        403,
        "JOB_ADMIN_HIDDEN"
      );
    }

    if (job.contentHash !== preJob.contentHash) {
      throw new WorkspaceJobServiceError(
        "Nội dung tin tuyển dụng đã thay đổi đồng thời trong lúc mở lại tin. Vui lòng thử lại.",
        409,
        "JOB_CONTENT_CHANGED_CONCURRENTLY"
      );
    }

    if (job.hiredCount >= job.headcount) {
      throw new WorkspaceJobServiceError(
        "Tin tuyển dụng đã tuyển đủ số lượng headcount nên không thể mở lại.",
        409,
        "JOB_ALREADY_FILLED"
      );
    }

    const extensionMs =
      job.pausedByEmployer && job.pausedAt && job.deadlineAt
        ? Math.min(Math.max(0, now.getTime() - job.pausedAt.getTime()), MAX_PAUSE_EXTENSION_MS)
        : 0;
    const effectiveDeadlineAt = job.deadlineAt
      ? new Date(job.deadlineAt.getTime() + extensionMs)
      : null;
    const pausedExtensionDays =
      extensionMs > 0
        ? Math.min(MAX_PAUSE_DEADLINE_EXTENSION_DAYS, Math.round(extensionMs / DAY_MS))
        : 0;

    if (effectiveDeadlineAt !== null && effectiveDeadlineAt <= now) {
      throw new WorkspaceJobServiceError(
        "Tin tuyển dụng đã quá hạn nộp hồ sơ. Vui lòng gia hạn trước khi mở lại.",
        409,
        "JOB_DEADLINE_EXPIRED"
      );
    }

    const [activeRow] = await tx
      .select({ value: count() })
      .from(jobs)
      .where(
        and(
          eq(jobs.organizationId, org.id),
          inArray(jobs.status, ["published", "pending_moderation"]),
          isNull(jobs.deletedAt),
          lt(jobs.hiredCount, jobs.headcount),
          or(isNull(jobs.deadlineAt), gt(jobs.deadlineAt, now))
        )
      );

    const activeCount = Number(activeRow?.value ?? 0);
    if (activeCount >= org.freeActiveJobLimit) {
      throw new WorkspaceJobServiceError(
        `Tổ chức đã đạt giới hạn tối đa ${org.freeActiveJobLimit} tin tuyển dụng đang hoạt động.`,
        409,
        "ACTIVE_JOB_QUOTA_EXCEEDED"
      );
    }

    const orgVerifiedForDirectPublish =
      org.verificationStatus === "verified" && org.verifiedEmailDomains.length > 0;
    const canResumePublished =
      job.firstPublishedAt !== null &&
      orgVerifiedForDirectPublish &&
      scamEvaluation.decision === "allow";

    // Do NOT modify firstPublishedAt so resuming an already-published job never burns a new monthly slot
    const nextStatus: JobStatus = canResumePublished ? "published" : "pending_moderation";
    const nextModerationReason = canResumePublished
      ? null
      : !orgVerifiedForDirectPublish || scamEvaluation.decision !== "allow"
        ? resolvePendingModerationReason({
            scamEvaluation,
            verificationStatus: org.verificationStatus,
            verifiedEmailDomains: org.verifiedEmailDomains,
          })
        : job.moderationReason;

    await tx
      .update(jobs)
      .set({
        status: nextStatus,
        pausedByEmployer: false,
        pausedAt: null,
        deadlineAt: effectiveDeadlineAt,
        moderationReason: nextModerationReason,
        updatedAt: now,
      })
      .where(eq(jobs.id, job.id));

    await tx.insert(auditLogs).values({
      actorUserId: ctx.session.user.id,
      organizationId: org.id,
      action: "job.resume",
      targetType: "job",
      targetId: job.id,
      ipHash: options.ipHash ?? null,
      userAgent: options.userAgent ?? null,
      metadataJson: {
        status: nextStatus,
        scamRiskLevel: scamEvaluation.riskLevel,
        scamSource: scamEvaluation.source,
        matchedRules: scamEvaluation.matchedRules,
        previousDeadlineAt: job.deadlineAt ? job.deadlineAt.toISOString() : null,
        extendedDeadlineAt: effectiveDeadlineAt ? effectiveDeadlineAt.toISOString() : null,
        pausedExtensionDays,
      },
    });

    return {
      jobId: job.id,
      status: nextStatus,
      pausedByEmployer: false,
      deadlineAt: effectiveDeadlineAt,
      deadlineExtendedDays: pausedExtensionDays,
    };
  });
}

export async function closeWorkspaceJob(
  ctx: OrgAccessContext,
  jobId: string,
  options: JobServiceExecutionOptions = {}
): Promise<JobStatusTransitionResult> {
  const now = options.now ?? new Date();

  return await db.transaction(async (tx) => {
    const [job] = await tx
      .select({
        id: jobs.id,
        status: jobs.status,
      })
      .from(jobs)
      .where(
        and(
          eq(jobs.id, jobId),
          eq(jobs.organizationId, ctx.organization.id),
          isNull(jobs.deletedAt)
        )
      )
      .for("update");

    if (!job) {
      throw new WorkspaceJobServiceError(
        "Không tìm thấy tin tuyển dụng trong workspace này.",
        404,
        "JOB_NOT_FOUND"
      );
    }

    if (
      job.status === "closed_manual" ||
      job.status === "closed_filled" ||
      job.status === "closed_expired"
    ) {
      throw new WorkspaceJobServiceError(
        "Tin tuyển dụng này đã được đóng trước đó.",
        409,
        "JOB_ALREADY_CLOSED"
      );
    }

    await tx
      .update(jobs)
      .set({
        status: "closed_manual",
        pausedByEmployer: false,
        pausedAt: null,
        updatedAt: now,
      })
      .where(eq(jobs.id, job.id));

    await tx.insert(auditLogs).values({
      actorUserId: ctx.session.user.id,
      organizationId: ctx.organization.id,
      action: "job.close",
      targetType: "job",
      targetId: job.id,
      ipHash: options.ipHash ?? null,
      userAgent: options.userAgent ?? null,
      metadataJson: { previousStatus: job.status },
    });

    return {
      jobId: job.id,
      status: "closed_manual",
      pausedByEmployer: false,
    };
  });
}
