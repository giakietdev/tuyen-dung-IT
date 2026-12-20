import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  lte,
  ne,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { activeJobWhere } from "@/db/queries/active-job-where";
import {
  auditLogs,
  companyReviews,
  jobSkills,
  jobs,
  members,
  organizations,
  reportsFeedbacks,
  skills,
  users,
  type ReportFeedbackStatus,
  type ReportFeedbackType,
  type SkillCategory,
} from "@/db/schema";
import { findAuditActionKeysByLabel } from "@/features/admin/audit-formatters";
import {
  bulkUpdateReportsByTargetSchema,
  createSkillSchema,
  deduplicateStringsCaseInsensitive,
  deleteSkillSchema,
  listReportsAdminFilterSchema,
  listSkillsAdminFilterSchema,
  mergeSkillsSchema,
  queryAuditLogsSchema,
  submitContactFeedbackSchema,
  updateOrganizationQuotaSchema,
  updateReportStatusSchema,
  updateSkillSchema,
  type BulkUpdateReportsByTargetInput,
  type CreateSkillInput,
  type DeleteSkillInput,
  type ListReportsAdminFilterInput,
  type ListSkillsAdminFilterInput,
  type MergeSkillsInput,
  type QueryAuditLogsInput,
  type SubmitContactFeedbackInput,
  type UpdateOrganizationQuotaInput,
  type UpdateReportStatusInput,
  type UpdateSkillInput,
} from "@/features/admin/ops-schemas";
import type { AdminAuditLogItem } from "@/features/admin/queries";
import { insertReportFeedbackRecord } from "@/features/admin/report-feedback-internal";
import {
  detectAdminPromptInjection,
  extractPreRedactionSignals,
  type AdminPreRedactionSignals,
} from "@/lib/pii-redactor";
import { stripHtmlToPlainText } from "@/lib/sanitize-html";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type AdminOpsResult<T extends object = object> =
  ({ ok: true } & T) | { ok: false; error: string; code: string; statusCode: number };

export interface AdminAuditContext {
  ipHash?: string | null;
  userAgent?: string | null;
}

export interface AdminSkillItem {
  id: string;
  name: string;
  canonicalSlug: string;
  category: SkillCategory;
  aliases: string[];
  isFeaturedSeo: boolean;
  jobsCountCached: number;
  jobReferencesCount: number;
}

export interface PaginatedSkillsResult {
  items: AdminSkillItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface MergeSkillsStats {
  migratedJobCount: number;
  deduplicatedJobCount: number;
  upgradedMustHaveCount: number;
  jobsCountCached: number;
}

export interface OrganizationQuotaSnapshot {
  freeActiveJobLimit: number;
  freeMonthlyPublishCap: number;
  dailyTalentInviteCap: number;
}

export interface PaginatedAuditLogsResult {
  items: AdminAuditLogItem[];
  total: number;
  page: number;
  pageSize: number;
}

export type ReportReporterAffiliation = "current_org_member" | "former_org_member" | null;

export interface AdminReportFeedbackItem {
  id: string;
  reporterUserId: string | null;
  reporterName: string | null;
  reporterEmail: string | null;
  type: ReportFeedbackType;
  targetType: string | null;
  targetId: string | null;
  targetTitle?: string | null;
  targetOrganizationName?: string | null;
  targetStatus?: string | null;
  moderationHref?: string | null;
  targetGroupOpenCount?: number;
  targetPreviewPlain?: string | null;
  reporterAffiliation?: ReportReporterAffiliation;
  preRedactionSignals?: AdminPreRedactionSignals;
  promptInjectionSuspected?: boolean;
  descriptionPlain: string;
  status: ReportFeedbackStatus;
  resolvedByUserId: string | null;
  resolvedByName: string | null;
  resolvedByEmail: string | null;
  resolutionNotePlain: string | null;
  resolvedAt: Date | null;
  createdAt: Date;
}

export interface PaginatedReportsResult {
  items: AdminReportFeedbackItem[];
  total: number;
  page: number;
  pageSize: number;
}

function escapeIlikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (match) => `\\${match}`);
}

function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const directCode = "code" in error ? (error as { code?: unknown }).code : undefined;
  if (directCode === "23505") {
    return true;
  }
  const cause = "cause" in error ? (error as { cause?: unknown }).cause : undefined;
  if (cause && typeof cause === "object" && "code" in cause) {
    return (cause as { code?: unknown }).code === "23505";
  }
  return false;
}

function buildSkillsAdminWhereClause(filter: {
  query?: string;
  category?: SkillCategory | "all";
}): SQL | undefined {
  const conditions: SQL[] = [];

  if (filter.category && filter.category !== "all") {
    conditions.push(eq(skills.category, filter.category));
  }

  if (filter.query) {
    const pattern = `%${escapeIlikePattern(filter.query)}%`;
    const searchCondition = or(
      ilike(skills.name, pattern),
      ilike(skills.canonicalSlug, pattern),
      sql`array_to_string(${skills.aliases}, ' ') ILIKE ${pattern}`
    );
    if (searchCondition) {
      conditions.push(searchCondition);
    }
  }

  return conditions.length > 0 ? and(...conditions) : undefined;
}

async function attachSkillRefCounts(
  rows: Array<Omit<AdminSkillItem, "jobReferencesCount">>
): Promise<AdminSkillItem[]> {
  if (rows.length === 0) {
    return [];
  }

  const skillIds = rows.map((row) => row.id);
  const refCounts = await db
    .select({
      skillId: jobSkills.skillId,
      total: count(),
    })
    .from(jobSkills)
    .where(inArray(jobSkills.skillId, skillIds))
    .groupBy(jobSkills.skillId);

  const refCountBySkill = new Map(refCounts.map((row) => [row.skillId, row.total]));

  return rows.map((row) => ({
    ...row,
    jobReferencesCount: refCountBySkill.get(row.id) ?? 0,
  }));
}

export async function listSkillsForAdminPaginated(
  rawFilter: ListSkillsAdminFilterInput = {}
): Promise<PaginatedSkillsResult> {
  const parsed = listSkillsAdminFilterSchema.safeParse(rawFilter);
  const filter = parsed.success
    ? parsed.data
    : { query: undefined, category: undefined, limit: 200, page: 1, pageSize: 30 };

  const whereClause = buildSkillsAdminWhereClause(filter);
  const offset = (filter.page - 1) * filter.pageSize;

  const [[countRow], rows] = await Promise.all([
    db.select({ total: count() }).from(skills).where(whereClause),
    db
      .select({
        id: skills.id,
        name: skills.name,
        canonicalSlug: skills.canonicalSlug,
        category: skills.category,
        aliases: skills.aliases,
        isFeaturedSeo: skills.isFeaturedSeo,
        jobsCountCached: skills.jobsCountCached,
      })
      .from(skills)
      .where(whereClause)
      .orderBy(desc(skills.jobsCountCached), asc(skills.name))
      .limit(filter.pageSize)
      .offset(offset),
  ]);

  const items = await attachSkillRefCounts(rows);

  return {
    items,
    total: countRow?.total ?? 0,
    page: filter.page,
    pageSize: filter.pageSize,
  };
}

export async function listSkillsForAdmin(
  rawFilter: ListSkillsAdminFilterInput = {}
): Promise<AdminSkillItem[]> {
  const parsed = listSkillsAdminFilterSchema.safeParse(rawFilter);
  const filter = parsed.success
    ? parsed.data
    : { query: undefined, category: undefined, limit: 200, page: 1, pageSize: 30 };

  const whereClause = buildSkillsAdminWhereClause(filter);

  const rows = await db
    .select({
      id: skills.id,
      name: skills.name,
      canonicalSlug: skills.canonicalSlug,
      category: skills.category,
      aliases: skills.aliases,
      isFeaturedSeo: skills.isFeaturedSeo,
      jobsCountCached: skills.jobsCountCached,
    })
    .from(skills)
    .where(whereClause)
    .orderBy(desc(skills.jobsCountCached), asc(skills.name))
    .limit(filter.limit);

  return attachSkillRefCounts(rows);
}

export async function createSkill(
  params: CreateSkillInput & { actorUserId: string } & AdminAuditContext
): Promise<AdminOpsResult<{ skill: AdminSkillItem }>> {
  const parsed = createSkillSchema.safeParse(params);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      statusCode: 400,
      error: parsed.error.issues[0]?.message ?? "Dữ liệu kỹ năng không hợp lệ.",
    };
  }

  const input = parsed.data;

  try {
    return await db.transaction(async (tx) => {
      const [existingSlug] = await tx
        .select({ id: skills.id })
        .from(skills)
        .where(eq(skills.canonicalSlug, input.canonicalSlug))
        .limit(1);

      if (existingSlug) {
        return {
          ok: false,
          code: "DUPLICATE_SLUG",
          statusCode: 409,
          error: `Canonical slug "${input.canonicalSlug}" đã tồn tại.`,
        };
      }

      const [created] = await tx
        .insert(skills)
        .values({
          name: input.name,
          canonicalSlug: input.canonicalSlug,
          category: input.category,
          aliases: input.aliases,
          isFeaturedSeo: input.isFeaturedSeo,
          jobsCountCached: 0,
        })
        .returning();

      if (!created) {
        return {
          ok: false,
          code: "CREATE_FAILED",
          statusCode: 500,
          error: "Không thể tạo kỹ năng mới.",
        };
      }

      await tx.insert(auditLogs).values({
        actorUserId: params.actorUserId,
        action: "skill.created",
        targetType: "skill",
        targetId: created.id,
        ipHash: params.ipHash ?? null,
        userAgent: params.userAgent ?? null,
        metadataJson: {
          name: created.name,
          canonicalSlug: created.canonicalSlug,
          category: created.category,
          aliases: created.aliases,
          isFeaturedSeo: created.isFeaturedSeo,
        },
      });

      return {
        ok: true,
        skill: {
          ...created,
          jobReferencesCount: 0,
        },
      };
    });
  } catch (error) {
    if (isPgUniqueViolation(error)) {
      return {
        ok: false,
        code: "DUPLICATE_SLUG",
        statusCode: 409,
        error: `Canonical slug "${input.canonicalSlug}" đã tồn tại.`,
      };
    }
    throw error;
  }
}

export async function updateSkill(
  params: UpdateSkillInput & { actorUserId: string } & AdminAuditContext
): Promise<AdminOpsResult<{ skill: AdminSkillItem }>> {
  const parsed = updateSkillSchema.safeParse(params);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      statusCode: 400,
      error: parsed.error.issues[0]?.message ?? "Dữ liệu cập nhật kỹ năng không hợp lệ.",
    };
  }

  const input = parsed.data;

  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(skills)
        .where(eq(skills.id, input.skillId))
        .for("update");

      if (!existing) {
        return {
          ok: false,
          code: "NOT_FOUND",
          statusCode: 404,
          error: "Không tìm thấy kỹ năng cần cập nhật.",
        };
      }

      if (input.canonicalSlug && input.canonicalSlug !== existing.canonicalSlug) {
        const [duplicate] = await tx
          .select({ id: skills.id })
          .from(skills)
          .where(and(eq(skills.canonicalSlug, input.canonicalSlug), ne(skills.id, existing.id)))
          .limit(1);

        if (duplicate) {
          return {
            ok: false,
            code: "DUPLICATE_SLUG",
            statusCode: 409,
            error: `Canonical slug "${input.canonicalSlug}" đã được dùng bởi kỹ năng khác.`,
          };
        }
      }

      const nextName = input.name ?? existing.name;
      const nextSlug = input.canonicalSlug ?? existing.canonicalSlug;
      const nextCategory = input.category ?? existing.category;
      const baseAliases = input.aliases ?? existing.aliases;

      // Preserve old slug & name as aliases when renamed so SEO 308 redirects,
      // saved job_alerts, and candidate skills_json lookups keep resolving.
      const candidateAliases = [...baseAliases];
      if (nextSlug.toLowerCase() !== existing.canonicalSlug.toLowerCase()) {
        candidateAliases.push(existing.canonicalSlug);
      }
      if (nextName.toLowerCase() !== existing.name.toLowerCase()) {
        candidateAliases.push(existing.name);
      }

      const nextSlugLower = nextSlug.toLowerCase();
      const nextNameLower = nextName.toLowerCase();
      const nextAliases = deduplicateStringsCaseInsensitive(candidateAliases).filter((alias) => {
        const lower = alias.toLowerCase();
        return lower !== nextSlugLower && lower !== nextNameLower;
      });
      const nextFeatured = input.isFeaturedSeo ?? existing.isFeaturedSeo;

      const [updated] = await tx
        .update(skills)
        .set({
          name: nextName,
          canonicalSlug: nextSlug,
          category: nextCategory,
          aliases: nextAliases,
          isFeaturedSeo: nextFeatured,
        })
        .where(eq(skills.id, existing.id))
        .returning();

      if (!updated) {
        return {
          ok: false,
          code: "UPDATE_FAILED",
          statusCode: 500,
          error: "Không thể cập nhật kỹ năng.",
        };
      }

      const [refRow] = await tx
        .select({ total: count() })
        .from(jobSkills)
        .where(eq(jobSkills.skillId, existing.id));

      await tx.insert(auditLogs).values({
        actorUserId: params.actorUserId,
        action: "skill.updated",
        targetType: "skill",
        targetId: updated.id,
        ipHash: params.ipHash ?? null,
        userAgent: params.userAgent ?? null,
        metadataJson: {
          before: {
            name: existing.name,
            canonicalSlug: existing.canonicalSlug,
            category: existing.category,
            aliases: existing.aliases,
            isFeaturedSeo: existing.isFeaturedSeo,
          },
          after: {
            name: updated.name,
            canonicalSlug: updated.canonicalSlug,
            category: updated.category,
            aliases: updated.aliases,
            isFeaturedSeo: updated.isFeaturedSeo,
          },
        },
      });

      return {
        ok: true,
        skill: {
          ...updated,
          jobReferencesCount: refRow?.total ?? 0,
        },
      };
    });
  } catch (error) {
    if (isPgUniqueViolation(error)) {
      return {
        ok: false,
        code: "DUPLICATE_SLUG",
        statusCode: 409,
        error: `Canonical slug "${input.canonicalSlug ?? ""}" đã được dùng bởi kỹ năng khác.`,
      };
    }
    throw error;
  }
}

export async function deleteSkill(
  params: DeleteSkillInput & { actorUserId: string } & AdminAuditContext
): Promise<AdminOpsResult<{ deletedSkillId: string }>> {
  const parsed = deleteSkillSchema.safeParse(params);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      statusCode: 400,
      error: parsed.error.issues[0]?.message ?? "ID kỹ năng không hợp lệ.",
    };
  }

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(skills)
      .where(eq(skills.id, parsed.data.skillId))
      .for("update");

    if (!existing) {
      return {
        ok: false,
        code: "NOT_FOUND",
        statusCode: 404,
        error: "Không tìm thấy kỹ năng cần xóa.",
      };
    }

    const [refRow] = await tx
      .select({ total: count() })
      .from(jobSkills)
      .where(eq(jobSkills.skillId, existing.id));

    if ((refRow?.total ?? 0) > 0) {
      return {
        ok: false,
        code: "SKILL_IN_USE",
        statusCode: 409,
        error:
          "Kỹ năng này đang được gắn trên tin tuyển dụng. Vui lòng dùng Gộp kỹ năng trước khi xóa.",
      };
    }

    await tx.delete(skills).where(eq(skills.id, existing.id));

    await tx.insert(auditLogs).values({
      actorUserId: params.actorUserId,
      action: "skill.deleted",
      targetType: "skill",
      targetId: existing.id,
      ipHash: params.ipHash ?? null,
      userAgent: params.userAgent ?? null,
      metadataJson: {
        name: existing.name,
        canonicalSlug: existing.canonicalSlug,
        category: existing.category,
        aliases: existing.aliases,
      },
    });

    return {
      ok: true,
      deletedSkillId: existing.id,
    };
  });
}

/**
 * Atomically merges `sourceSkillId` into `targetSkillId`:
 * 1. Rejects self-merge (400).
 * 2. Locks both skill rows in deterministic `ORDER BY id ASC FOR UPDATE` (zero deadlock).
 * 3. Deduplicates overlapping `job_skills` (upgrading target to `must_have` if either row is
 *    `must_have`) and re-points non-overlapping `job_skills` from source to target.
 * 4. Merges `source.name`, `source.canonicalSlug`, and `source.aliases` (case-insensitive dedup)
 *    into `target.aliases`.
 * 5. Deletes `sourceSkillId`, recomputes `target.jobsCountCached` via `activeJobWhere(now)`,
 *    and appends `audit_logs("skill.merged")` inside the same ACID transaction.
 */
export async function mergeSkills(
  params: MergeSkillsInput & {
    actorUserId: string;
    now?: Date;
  } & AdminAuditContext
): Promise<AdminOpsResult<{ targetSkill: AdminSkillItem; stats: MergeSkillsStats }>> {
  const parsed = mergeSkillsSchema.safeParse(params);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      statusCode: 400,
      error: parsed.error.issues[0]?.message ?? "Dữ liệu gộp kỹ năng không hợp lệ.",
    };
  }

  const { sourceSkillId, targetSkillId } = parsed.data;
  if (sourceSkillId === targetSkillId) {
    return {
      ok: false,
      code: "SAME_SKILL",
      statusCode: 400,
      error: "Không thể gộp một kỹ năng vào chính nó.",
    };
  }

  const now = params.now ?? new Date();

  return db.transaction(async (tx) => {
    // Deterministic lock ordering by UUID ASC guarantees zero deadlock under concurrent merges.
    const lockedRows = await tx
      .select()
      .from(skills)
      .where(inArray(skills.id, [sourceSkillId, targetSkillId]))
      .orderBy(asc(skills.id))
      .for("update");

    const source = lockedRows.find((row) => row.id === sourceSkillId);
    const target = lockedRows.find((row) => row.id === targetSkillId);

    if (!source || !target) {
      return {
        ok: false,
        code: "NOT_FOUND",
        statusCode: 404,
        error: "Không tìm thấy kỹ năng nguồn hoặc kỹ năng đích.",
      };
    }

    const sourceJobLinks = await tx
      .select({
        jobId: jobSkills.jobId,
        requirementType: jobSkills.requirementType,
      })
      .from(jobSkills)
      .where(eq(jobSkills.skillId, source.id));

    const targetJobLinks = await tx
      .select({
        jobId: jobSkills.jobId,
        requirementType: jobSkills.requirementType,
      })
      .from(jobSkills)
      .where(eq(jobSkills.skillId, target.id));

    const targetReqByJob = new Map(targetJobLinks.map((row) => [row.jobId, row.requirementType]));

    const overlappingJobIds: string[] = [];
    const upgradeToMustHaveJobIds: string[] = [];
    const migrateOnlyJobIds: string[] = [];

    for (const link of sourceJobLinks) {
      const targetReq = targetReqByJob.get(link.jobId);
      if (targetReq !== undefined) {
        overlappingJobIds.push(link.jobId);
        if (link.requirementType === "must_have" && targetReq !== "must_have") {
          upgradeToMustHaveJobIds.push(link.jobId);
        }
      } else {
        migrateOnlyJobIds.push(link.jobId);
      }
    }

    if (upgradeToMustHaveJobIds.length > 0) {
      await tx
        .update(jobSkills)
        .set({ requirementType: "must_have" })
        .where(
          and(eq(jobSkills.skillId, target.id), inArray(jobSkills.jobId, upgradeToMustHaveJobIds))
        );
    }

    if (overlappingJobIds.length > 0) {
      await tx
        .delete(jobSkills)
        .where(and(eq(jobSkills.skillId, source.id), inArray(jobSkills.jobId, overlappingJobIds)));
    }

    if (migrateOnlyJobIds.length > 0) {
      await tx
        .update(jobSkills)
        .set({ skillId: target.id })
        .where(and(eq(jobSkills.skillId, source.id), inArray(jobSkills.jobId, migrateOnlyJobIds)));
    }

    const mergedAliases = deduplicateStringsCaseInsensitive([
      ...target.aliases,
      source.name,
      source.canonicalSlug,
      ...source.aliases,
    ]);

    await tx.delete(skills).where(eq(skills.id, source.id));

    const [activeCountRow] = await tx
      .select({ cnt: sql<number>`count(distinct ${jobSkills.jobId})::int` })
      .from(jobSkills)
      .innerJoin(jobs, eq(jobSkills.jobId, jobs.id))
      .innerJoin(organizations, eq(jobs.organizationId, organizations.id))
      .where(and(eq(jobSkills.skillId, target.id), activeJobWhere(now)));

    const [totalRefsRow] = await tx
      .select({ total: count() })
      .from(jobSkills)
      .where(eq(jobSkills.skillId, target.id));

    const jobsCountCached = activeCountRow?.cnt ?? 0;

    const [updatedTarget] = await tx
      .update(skills)
      .set({
        aliases: mergedAliases,
        jobsCountCached,
      })
      .where(eq(skills.id, target.id))
      .returning();

    if (!updatedTarget) {
      return {
        ok: false,
        code: "MERGE_FAILED",
        statusCode: 500,
        error: "Không thể cập nhật kỹ năng đích sau khi gộp.",
      };
    }

    const stats: MergeSkillsStats = {
      migratedJobCount: migrateOnlyJobIds.length,
      deduplicatedJobCount: overlappingJobIds.length,
      upgradedMustHaveCount: upgradeToMustHaveJobIds.length,
      jobsCountCached,
    };

    await tx.insert(auditLogs).values({
      actorUserId: params.actorUserId,
      action: "skill.merged",
      targetType: "skill",
      targetId: target.id,
      ipHash: params.ipHash ?? null,
      userAgent: params.userAgent ?? null,
      metadataJson: {
        sourceSkillId: source.id,
        sourceName: source.name,
        sourceCanonicalSlug: source.canonicalSlug,
        targetSkillId: target.id,
        targetName: target.name,
        targetCanonicalSlug: target.canonicalSlug,
        mergedAliases,
        ...stats,
      },
    });

    return {
      ok: true,
      targetSkill: {
        ...updatedTarget,
        jobReferencesCount: totalRefsRow?.total ?? 0,
      },
      stats,
    };
  });
}

export async function updateOrganizationQuota(
  params: UpdateOrganizationQuotaInput & {
    actorUserId: string;
    now?: Date;
  } & AdminAuditContext
): Promise<
  AdminOpsResult<{
    organizationId: string;
    orgSlug: string;
    before: OrganizationQuotaSnapshot;
    after: OrganizationQuotaSnapshot;
  }>
> {
  const parsed = updateOrganizationQuotaSchema.safeParse(params);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      statusCode: 400,
      error: parsed.error.issues[0]?.message ?? "Dữ liệu hạn mức doanh nghiệp không hợp lệ.",
    };
  }

  const input = parsed.data;
  const now = params.now ?? new Date();

  return db.transaction(async (tx) => {
    const [org] = await tx
      .select({
        id: organizations.id,
        slug: organizations.slug,
        name: organizations.name,
        freeActiveJobLimit: organizations.freeActiveJobLimit,
        freeMonthlyPublishCap: organizations.freeMonthlyPublishCap,
        dailyTalentInviteCap: organizations.dailyTalentInviteCap,
        deletedAt: organizations.deletedAt,
      })
      .from(organizations)
      .where(eq(organizations.id, input.organizationId))
      .for("update");

    if (!org || org.deletedAt !== null) {
      return {
        ok: false,
        code: "NOT_FOUND",
        statusCode: 404,
        error: "Không tìm thấy doanh nghiệp.",
      };
    }

    const before: OrganizationQuotaSnapshot = {
      freeActiveJobLimit: org.freeActiveJobLimit,
      freeMonthlyPublishCap: org.freeMonthlyPublishCap,
      dailyTalentInviteCap: org.dailyTalentInviteCap,
    };

    const after: OrganizationQuotaSnapshot = {
      freeActiveJobLimit: input.freeActiveJobLimit,
      freeMonthlyPublishCap: input.freeMonthlyPublishCap,
      dailyTalentInviteCap: input.dailyTalentInviteCap,
    };

    await tx
      .update(organizations)
      .set({
        freeActiveJobLimit: after.freeActiveJobLimit,
        freeMonthlyPublishCap: after.freeMonthlyPublishCap,
        dailyTalentInviteCap: after.dailyTalentInviteCap,
        updatedAt: now,
      })
      .where(eq(organizations.id, org.id));

    await tx.insert(auditLogs).values({
      actorUserId: params.actorUserId,
      organizationId: org.id,
      action: "organization.quota_updated",
      targetType: "organization",
      targetId: org.id,
      ipHash: params.ipHash ?? null,
      userAgent: params.userAgent ?? null,
      metadataJson: {
        organizationName: org.name,
        before,
        after,
        reason: input.reason,
      },
    });

    return {
      ok: true,
      organizationId: org.id,
      orgSlug: org.slug,
      before,
      after,
    };
  });
}

export async function queryAuditLogs(
  rawFilter: QueryAuditLogsInput = {}
): Promise<PaginatedAuditLogsResult> {
  // Parse each filter param independently so one malformed query param (e.g. bad dateFrom)
  // never resets other valid filters.
  const shape = queryAuditLogsSchema.shape;
  const parsedAction = shape.action.safeParse(rawFilter.action);
  const parsedTargetType = shape.targetType.safeParse(rawFilter.targetType);
  const parsedActorQuery = shape.actorQuery.safeParse(rawFilter.actorQuery);
  const parsedDateFrom = shape.dateFrom.safeParse(rawFilter.dateFrom);
  const parsedDateTo = shape.dateTo.safeParse(rawFilter.dateTo);
  const parsedPage = shape.page.safeParse(rawFilter.page);
  const parsedPageSize = shape.pageSize.safeParse(rawFilter.pageSize);

  const filter = {
    action: parsedAction.success ? parsedAction.data : undefined,
    targetType: parsedTargetType.success ? parsedTargetType.data : undefined,
    actorQuery: parsedActorQuery.success ? parsedActorQuery.data : undefined,
    dateFrom: parsedDateFrom.success ? parsedDateFrom.data : undefined,
    dateTo: parsedDateTo.success ? parsedDateTo.data : undefined,
    page: parsedPage.success ? parsedPage.data : 1,
    pageSize: parsedPageSize.success ? parsedPageSize.data : 25,
  };

  const conditions: SQL[] = [];

  if (filter.action) {
    const actionPattern = `%${escapeIlikePattern(filter.action)}%`;
    const matchedLabelKeys = findAuditActionKeysByLabel(filter.action);
    const actionMatchers: SQL[] = [ilike(auditLogs.action, actionPattern)];
    if (matchedLabelKeys.length > 0) {
      actionMatchers.push(inArray(auditLogs.action, matchedLabelKeys));
    }
    const actionCondition = or(...actionMatchers);
    if (actionCondition) {
      conditions.push(actionCondition);
    }
  }
  if (filter.targetType) {
    conditions.push(eq(auditLogs.targetType, filter.targetType));
  }
  if (filter.dateFrom) {
    conditions.push(gte(auditLogs.createdAt, filter.dateFrom));
  }
  if (filter.dateTo) {
    conditions.push(lte(auditLogs.createdAt, filter.dateTo));
  }
  if (filter.actorQuery) {
    const pattern = `%${escapeIlikePattern(filter.actorQuery)}%`;
    const actorMatchers: SQL[] = [ilike(users.email, pattern), ilike(users.name, pattern)];
    if (UUID_REGEX.test(filter.actorQuery)) {
      actorMatchers.push(eq(auditLogs.actorUserId, filter.actorQuery));
    }
    const actorCondition = or(...actorMatchers);
    if (actorCondition) {
      conditions.push(actorCondition);
    }
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const offset = (filter.page - 1) * filter.pageSize;

  const [[countRow], rows] = await Promise.all([
    db
      .select({ total: count() })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.actorUserId))
      .where(whereClause),
    db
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
      .where(whereClause)
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(filter.pageSize)
      .offset(offset),
  ]);

  return {
    items: rows,
    total: countRow?.total ?? 0,
    page: filter.page,
    pageSize: filter.pageSize,
  };
}

export async function getOpenReportsCount(): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(reportsFeedbacks)
    .where(eq(reportsFeedbacks.status, "open"));

  return row?.total ?? 0;
}

const TARGET_PREVIEW_MAX_CHARS = 420;

function truncatePreviewPlain(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }
  const normalized = raw.replace(/\s+/g, " ").trim();
  if (!normalized) {
    return null;
  }
  if (normalized.length <= TARGET_PREVIEW_MAX_CHARS) {
    return normalized;
  }
  return `${normalized.slice(0, TARGET_PREVIEW_MAX_CHARS - 1).trimEnd()}…`;
}

export async function listReportsForAdmin(
  rawFilter: ListReportsAdminFilterInput = {}
): Promise<PaginatedReportsResult> {
  const parsed = listReportsAdminFilterSchema.safeParse(rawFilter);
  const filter = parsed.success
    ? parsed.data
    : { status: undefined, type: undefined, targetId: undefined, page: 1, pageSize: 25 };

  const conditions: SQL[] = [];

  if (filter.status && filter.status !== "all") {
    conditions.push(eq(reportsFeedbacks.status, filter.status));
  }
  if (filter.type && filter.type !== "all") {
    conditions.push(eq(reportsFeedbacks.type, filter.type));
  }
  if (filter.targetId) {
    conditions.push(eq(reportsFeedbacks.targetId, filter.targetId));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const offset = (filter.page - 1) * filter.pageSize;

  const jobOrgs = alias(organizations, "report_job_org");
  const directOrgs = alias(organizations, "report_direct_org");
  const reviewOrgs = alias(organizations, "report_review_org");

  const [[countRow], rows] = await Promise.all([
    db.select({ total: count() }).from(reportsFeedbacks).where(whereClause),
    db
      .select({
        id: reportsFeedbacks.id,
        reporterUserId: reportsFeedbacks.reporterUserId,
        reporterName: users.name,
        reporterUserEmail: users.email,
        reporterEmail: reportsFeedbacks.reporterEmail,
        type: reportsFeedbacks.type,
        targetType: reportsFeedbacks.targetType,
        targetId: reportsFeedbacks.targetId,
        jobTitle: jobs.title,
        jobStatus: jobs.status,
        jobDescriptionHtml: jobs.descriptionHtml,
        jobOrgName: jobOrgs.name,
        directOrgName: directOrgs.name,
        directOrgStatus: directOrgs.verificationStatus,
        directOrgDescriptionHtml: directOrgs.descriptionHtml,
        reviewOrganizationId: companyReviews.organizationId,
        reviewTitle: companyReviews.titlePlain,
        reviewProsPlain: companyReviews.prosPlain,
        reviewConsPlain: companyReviews.consPlain,
        reviewStatus: companyReviews.status,
        reviewOrgName: reviewOrgs.name,
        descriptionPlain: reportsFeedbacks.descriptionPlain,
        status: reportsFeedbacks.status,
        resolvedByUserId: reportsFeedbacks.resolvedByUserId,
        resolutionNotePlain: reportsFeedbacks.resolutionNotePlain,
        resolvedAt: reportsFeedbacks.resolvedAt,
        createdAt: reportsFeedbacks.createdAt,
      })
      .from(reportsFeedbacks)
      .leftJoin(users, eq(users.id, reportsFeedbacks.reporterUserId))
      .leftJoin(
        jobs,
        and(eq(reportsFeedbacks.targetType, "job"), eq(jobs.id, reportsFeedbacks.targetId))
      )
      .leftJoin(jobOrgs, eq(jobOrgs.id, jobs.organizationId))
      .leftJoin(
        directOrgs,
        and(
          eq(reportsFeedbacks.targetType, "organization"),
          eq(directOrgs.id, reportsFeedbacks.targetId)
        )
      )
      .leftJoin(
        companyReviews,
        and(
          eq(reportsFeedbacks.targetType, "review"),
          eq(companyReviews.id, reportsFeedbacks.targetId)
        )
      )
      .leftJoin(reviewOrgs, eq(reviewOrgs.id, companyReviews.organizationId))
      .where(whereClause)
      .orderBy(
        sql`CASE ${reportsFeedbacks.status} WHEN 'open' THEN 0 WHEN 'in_review' THEN 1 ELSE 2 END`,
        desc(reportsFeedbacks.createdAt)
      )
      .limit(filter.pageSize)
      .offset(offset),
  ]);

  const resolverIds = Array.from(
    new Set(rows.map((row) => row.resolvedByUserId).filter((id): id is string => id !== null))
  );

  const uniqueTargetIds = Array.from(
    new Set(
      rows
        .filter((row) => row.targetType !== null && row.targetId !== null)
        .map((row) => row.targetId as string)
    )
  );

  const reviewAffiliationCandidates = rows.filter(
    (row) =>
      row.type === "review_violation" &&
      row.targetType === "review" &&
      row.reporterUserId !== null &&
      row.reviewOrganizationId !== null
  );
  const reviewReporterIds = Array.from(
    new Set(reviewAffiliationCandidates.map((row) => row.reporterUserId as string))
  );
  const reviewOrgIds = Array.from(
    new Set(reviewAffiliationCandidates.map((row) => row.reviewOrganizationId as string))
  );

  const [resolverRows, targetClusterRows, currentMemberRows, formerMemberRows] = await Promise.all([
    resolverIds.length > 0
      ? db
          .select({
            id: users.id,
            name: users.name,
            email: users.email,
          })
          .from(users)
          .where(inArray(users.id, resolverIds))
      : Promise.resolve([]),
    uniqueTargetIds.length > 0
      ? db
          .select({
            targetType: reportsFeedbacks.targetType,
            targetId: reportsFeedbacks.targetId,
            openCount: count(),
          })
          .from(reportsFeedbacks)
          .where(
            and(
              inArray(reportsFeedbacks.targetId, uniqueTargetIds),
              inArray(reportsFeedbacks.status, ["open", "in_review"])
            )
          )
          .groupBy(reportsFeedbacks.targetType, reportsFeedbacks.targetId)
      : Promise.resolve([]),
    reviewReporterIds.length > 0 && reviewOrgIds.length > 0
      ? db
          .select({
            userId: members.userId,
            organizationId: members.organizationId,
          })
          .from(members)
          .where(
            and(
              inArray(members.userId, reviewReporterIds),
              inArray(members.organizationId, reviewOrgIds)
            )
          )
      : Promise.resolve([]),
    reviewReporterIds.length > 0 && reviewOrgIds.length > 0
      ? db
          .select({
            organizationId: auditLogs.organizationId,
            targetUserId: sql<string | null>`${auditLogs.metadataJson}->>'targetUserId'`,
          })
          .from(auditLogs)
          .where(
            and(
              eq(auditLogs.action, "workspace.member_removed"),
              inArray(auditLogs.organizationId, reviewOrgIds),
              inArray(sql`${auditLogs.metadataJson}->>'targetUserId'`, reviewReporterIds)
            )
          )
      : Promise.resolve([]),
  ]);

  const resolverMap = new Map<string, { name: string; email: string }>();
  for (const resolver of resolverRows) {
    resolverMap.set(resolver.id, { name: resolver.name, email: resolver.email });
  }

  const targetGroupOpenCountMap = new Map<string, number>();
  for (const cluster of targetClusterRows) {
    if (cluster.targetType && cluster.targetId) {
      targetGroupOpenCountMap.set(`${cluster.targetType}:${cluster.targetId}`, cluster.openCount);
    }
  }

  const currentMemberPairs = new Set<string>();
  for (const memberRow of currentMemberRows) {
    currentMemberPairs.add(`${memberRow.userId}:${memberRow.organizationId}`);
  }

  const formerMemberPairs = new Set<string>();
  for (const removedRow of formerMemberRows) {
    if (removedRow.targetUserId && removedRow.organizationId) {
      formerMemberPairs.add(`${removedRow.targetUserId}:${removedRow.organizationId}`);
    }
  }

  const items: AdminReportFeedbackItem[] = rows.map((row) => {
    const resolver = row.resolvedByUserId ? resolverMap.get(row.resolvedByUserId) : undefined;
    let targetTitle: string | null = null;
    let targetOrganizationName: string | null = null;
    let targetStatus: string | null = null;
    let moderationHref: string | null = null;
    let targetPreviewPlain: string | null = null;

    const targetIdParam = row.targetId ? `&id=${encodeURIComponent(row.targetId)}` : "";

    if (row.targetType === "job" && row.jobTitle) {
      targetTitle = row.jobTitle;
      targetOrganizationName = row.jobOrgName ?? null;
      targetStatus = row.jobStatus ?? null;
      targetPreviewPlain = truncatePreviewPlain(
        row.jobDescriptionHtml ? stripHtmlToPlainText(row.jobDescriptionHtml) : null
      );
      const validJobFilter =
        row.jobStatus === "pending_moderation" ||
        row.jobStatus === "published" ||
        row.jobStatus === "paused" ||
        row.jobStatus === "rejected_moderation"
          ? row.jobStatus
          : "all";
      moderationHref = `/admin/jobs?status=${validJobFilter}${targetIdParam}`;
    } else if (row.targetType === "organization" && row.directOrgName) {
      targetTitle = row.directOrgName;
      targetOrganizationName = row.directOrgName;
      targetStatus = row.directOrgStatus ?? null;
      targetPreviewPlain = truncatePreviewPlain(
        row.directOrgDescriptionHtml ? stripHtmlToPlainText(row.directOrgDescriptionHtml) : null
      );
      const validOrgFilter =
        row.directOrgStatus === "pending" ||
        row.directOrgStatus === "verified" ||
        row.directOrgStatus === "rejected" ||
        row.directOrgStatus === "suspended"
          ? row.directOrgStatus
          : "all";
      moderationHref = `/admin/organizations?status=${validOrgFilter}${targetIdParam}`;
    } else if (row.targetType === "review" && row.reviewTitle) {
      targetTitle = `Đánh giá công ty: ${row.reviewTitle}`;
      targetOrganizationName = row.reviewOrgName ?? null;
      targetStatus = row.reviewStatus ?? null;
      const reviewPreviewParts = [
        row.reviewTitle,
        row.reviewProsPlain ? `Ưu điểm: ${row.reviewProsPlain}` : null,
        row.reviewConsPlain ? `Nhược điểm: ${row.reviewConsPlain}` : null,
      ].filter((part): part is string => Boolean(part && part.trim()));
      targetPreviewPlain = truncatePreviewPlain(reviewPreviewParts.join(" · "));
      const validReviewFilter =
        row.reviewStatus === "pending_moderation" ||
        row.reviewStatus === "published" ||
        row.reviewStatus === "hidden" ||
        row.reviewStatus === "rejected"
          ? row.reviewStatus
          : "all";
      moderationHref = `/admin/reviews?status=${validReviewFilter}${targetIdParam}`;
    }

    const targetGroupOpenCount =
      row.targetType && row.targetId
        ? (targetGroupOpenCountMap.get(`${row.targetType}:${row.targetId}`) ?? 0)
        : 0;

    let reporterAffiliation: ReportReporterAffiliation = null;
    if (
      row.type === "review_violation" &&
      row.targetType === "review" &&
      row.reporterUserId &&
      row.reviewOrganizationId
    ) {
      const pairKey = `${row.reporterUserId}:${row.reviewOrganizationId}`;
      if (currentMemberPairs.has(pairKey)) {
        reporterAffiliation = "current_org_member";
      } else if (formerMemberPairs.has(pairKey)) {
        reporterAffiliation = "former_org_member";
      }
    }

    const preRedactionSignals = extractPreRedactionSignals(row.descriptionPlain);
    const promptInjectionSuspected = detectAdminPromptInjection(row.descriptionPlain);

    return {
      id: row.id,
      reporterUserId: row.reporterUserId,
      reporterName: row.reporterName,
      reporterEmail: row.reporterEmail ?? row.reporterUserEmail ?? null,
      type: row.type,
      targetType: row.targetType,
      targetId: row.targetId,
      targetTitle,
      targetOrganizationName,
      targetStatus,
      moderationHref,
      targetGroupOpenCount,
      targetPreviewPlain,
      reporterAffiliation,
      preRedactionSignals,
      promptInjectionSuspected,
      descriptionPlain: row.descriptionPlain,
      status: row.status,
      resolvedByUserId: row.resolvedByUserId,
      resolvedByName: resolver?.name ?? null,
      resolvedByEmail: resolver?.email ?? null,
      resolutionNotePlain: row.resolutionNotePlain,
      resolvedAt: row.resolvedAt,
      createdAt: row.createdAt,
    };
  });

  return {
    items,
    total: countRow?.total ?? 0,
    page: filter.page,
    pageSize: filter.pageSize,
  };
}

export async function updateReportStatus(
  params: UpdateReportStatusInput & {
    actorUserId: string;
    now?: Date;
  } & AdminAuditContext
): Promise<
  AdminOpsResult<{
    reportId: string;
    status: ReportFeedbackStatus;
    resolutionNotePlain: string | null;
    resolvedByUserId: string | null;
    resolvedAt: Date | null;
  }>
> {
  const parsed = updateReportStatusSchema.safeParse(params);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      statusCode: 400,
      error: parsed.error.issues[0]?.message ?? "Dữ liệu cập nhật báo cáo không hợp lệ.",
    };
  }

  const input = parsed.data;
  const now = params.now ?? new Date();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(reportsFeedbacks)
      .where(eq(reportsFeedbacks.id, input.reportId))
      .for("update");

    if (!existing) {
      return {
        ok: false,
        code: "NOT_FOUND",
        statusCode: 404,
        error: "Không tìm thấy báo cáo hoặc góp ý.",
      };
    }

    const isTerminal = input.status === "resolved" || input.status === "dismissed";
    const nextNote =
      input.resolutionNotePlain !== undefined
        ? input.resolutionNotePlain
        : existing.resolutionNotePlain;
    const nextResolvedBy = isTerminal ? params.actorUserId : null;
    const nextResolvedAt = isTerminal ? now : null;

    await tx
      .update(reportsFeedbacks)
      .set({
        status: input.status,
        resolutionNotePlain: nextNote,
        resolvedByUserId: nextResolvedBy,
        resolvedAt: nextResolvedAt,
      })
      .where(eq(reportsFeedbacks.id, existing.id));

    await tx.insert(auditLogs).values({
      actorUserId: params.actorUserId,
      action: "report.status_updated",
      targetType: "report_feedback",
      targetId: existing.id,
      ipHash: params.ipHash ?? null,
      userAgent: params.userAgent ?? null,
      metadataJson: {
        reportType: existing.type,
        previousStatus: existing.status,
        nextStatus: input.status,
        resolutionNotePlain: nextNote,
      },
    });

    return {
      ok: true,
      reportId: existing.id,
      status: input.status,
      resolutionNotePlain: nextNote,
      resolvedByUserId: nextResolvedBy,
      resolvedAt: nextResolvedAt,
    };
  });
}

/**
 * Bulk-closes all open/in_review reports pointing to the same `(targetType, targetId)`
 * inside a single ACID transaction with deterministic `ORDER BY id ASC FOR UPDATE` locking
 * (zero deadlock, strictly sequential statements on `tx`) and writes 1 consolidated audit log.
 */
export async function bulkUpdateReportsByTarget(
  params: BulkUpdateReportsByTargetInput & {
    actorUserId: string;
    now?: Date;
  } & AdminAuditContext
): Promise<
  AdminOpsResult<{
    targetType: string;
    targetId: string;
    status: "resolved" | "dismissed";
    updatedReportIds: string[];
    count: number;
    resolutionNotePlain: string | null;
    resolvedByUserId: string;
    resolvedAt: Date;
  }>
> {
  const parsed = bulkUpdateReportsByTargetSchema.safeParse(params);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      statusCode: 400,
      error: parsed.error.issues[0]?.message ?? "Dữ liệu đóng hàng loạt báo cáo không hợp lệ.",
    };
  }

  const input = parsed.data;
  const now = params.now ?? new Date();
  const nextNote = input.resolutionNotePlain ?? null;

  return db.transaction(async (tx) => {
    const lockedRows = await tx
      .select({
        id: reportsFeedbacks.id,
      })
      .from(reportsFeedbacks)
      .where(
        and(
          eq(reportsFeedbacks.targetType, input.targetType),
          eq(reportsFeedbacks.targetId, input.targetId),
          inArray(reportsFeedbacks.status, ["open", "in_review"])
        )
      )
      .orderBy(asc(reportsFeedbacks.id))
      .for("update");

    const updatedReportIds = lockedRows.map((row) => row.id);
    if (updatedReportIds.length === 0) {
      return {
        ok: true,
        targetType: input.targetType,
        targetId: input.targetId,
        status: input.status,
        updatedReportIds: [],
        count: 0,
        resolutionNotePlain: nextNote,
        resolvedByUserId: params.actorUserId,
        resolvedAt: now,
      };
    }

    await tx
      .update(reportsFeedbacks)
      .set({
        status: input.status,
        resolutionNotePlain: nextNote,
        resolvedByUserId: params.actorUserId,
        resolvedAt: now,
      })
      .where(inArray(reportsFeedbacks.id, updatedReportIds));

    await tx.insert(auditLogs).values({
      actorUserId: params.actorUserId,
      action: "report.bulk_status_updated",
      targetType: input.targetType,
      targetId: input.targetId,
      ipHash: params.ipHash ?? null,
      userAgent: params.userAgent ?? null,
      metadataJson: {
        targetType: input.targetType,
        targetId: input.targetId,
        nextStatus: input.status,
        updatedReportIds,
        count: updatedReportIds.length,
        resolutionNotePlain: nextNote,
      },
    });

    return {
      ok: true,
      targetType: input.targetType,
      targetId: input.targetId,
      status: input.status,
      updatedReportIds,
      count: updatedReportIds.length,
      resolutionNotePlain: nextNote,
      resolvedByUserId: params.actorUserId,
      resolvedAt: now,
    };
  });
}

export async function submitContactFeedback(
  rawInput: SubmitContactFeedbackInput | Record<string, unknown>,
  options: {
    userId?: string | null;
    fallbackEmail?: string | null;
    clientKey?: string;
    now?: Date;
  } = {}
): Promise<
  AdminOpsResult<{
    reportId: string;
    status: ReportFeedbackStatus;
    createdAt: Date;
  }>
> {
  const parsed = submitContactFeedbackSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      statusCode: 400,
      error: parsed.error.issues[0]?.message ?? "Dữ liệu phản hồi không hợp lệ.",
    };
  }

  const input = parsed.data;
  return insertReportFeedbackRecord(
    {
      type: input.type,
      title: input.title ?? null,
      descriptionPlain: input.descriptionPlain,
      reporterEmail: input.reporterEmail ?? null,
      targetType: null,
      targetId: null,
    },
    {
      userId: options.userId,
      fallbackEmail: options.fallbackEmail,
      clientKey: options.clientKey,
      now: options.now,
    }
  );
}
