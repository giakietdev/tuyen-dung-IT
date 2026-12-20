import { and, count, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  auditLogs,
  companyReviews,
  organizations,
  reportsFeedbacks,
  reviewerModerationTokens,
  users,
  type ReviewStatus,
} from "@/db/schema";
import type { AdminAuditContext, AdminOpsResult } from "@/features/admin/ops-service";
import { computeQuantizedVisibleAt, floorToUtcDay } from "@/features/reviews/crypto";
import type {
  AdminCompanyReviewItem,
  InterviewSubRatings,
  WorkplaceSubRatings,
} from "@/features/reviews/types";
import { REVIEW_STRIKE_COOLDOWN_DAYS, REVIEW_STRIKE_LOCK_THRESHOLD } from "@/lib/constants";

const MS_PER_DAY = 86_400_000;

export const ADMIN_REVIEW_STATUS_FILTERS = [
  "pending_moderation",
  "published",
  "hidden",
  "rejected",
  "all",
] as const;

export type AdminReviewStatusFilter = (typeof ADMIN_REVIEW_STATUS_FILTERS)[number];

export const ADMIN_REVIEW_DECISIONS = ["approve", "reject", "hide", "restore"] as const;
export type AdminReviewDecision = (typeof ADMIN_REVIEW_DECISIONS)[number];

export const listReviewsAdminFilterSchema = z.object({
  status: z.enum(ADMIN_REVIEW_STATUS_FILTERS).optional().default("pending_moderation"),
  flag: z
    .string()
    .trim()
    .max(64)
    .optional()
    .transform((value) => (value && value !== "all" ? value : undefined)),
  page: z.coerce.number().int().min(1).max(1_000).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(25),
});

export type ListReviewsAdminFilterInput = z.input<typeof listReviewsAdminFilterSchema>;

export const moderateReviewSchema = z.object({
  reviewId: z.string().uuid("ID đánh giá không hợp lệ."),
  decision: z.enum(ADMIN_REVIEW_DECISIONS, {
    message: "Hành động kiểm duyệt không hợp lệ.",
  }),
  reason: z
    .string()
    .trim()
    .min(3, "Vui lòng nhập lý do tối thiểu 3 ký tự.")
    .max(500, "Lý do kiểm duyệt không được vượt quá 500 ký tự."),
  issueStrike: z.boolean().optional().default(false),
});

export type ModerateReviewInput = z.input<typeof moderateReviewSchema>;

export interface PaginatedAdminReviewsResult {
  items: AdminCompanyReviewItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ModerateReviewSuccessData {
  reviewId: string;
  organizationId: string;
  organizationSlug: string | null;
  status: ReviewStatus;
  visibleAt: string | null;
  strikeApplied: boolean;
}

function buildWorkplaceRatings(row: {
  reviewTrack: string;
  ratingSalary: number | null;
  ratingTraining: number | null;
  ratingManagement: number | null;
  ratingCulture: number | null;
  ratingWorkspace: number | null;
}): WorkplaceSubRatings | null {
  if (
    row.reviewTrack !== "workplace" ||
    row.ratingSalary === null ||
    row.ratingTraining === null ||
    row.ratingManagement === null ||
    row.ratingCulture === null ||
    row.ratingWorkspace === null
  ) {
    return null;
  }

  return {
    salary: row.ratingSalary,
    training: row.ratingTraining,
    management: row.ratingManagement,
    culture: row.ratingCulture,
    workspace: row.ratingWorkspace,
  };
}

function buildInterviewRatings(row: {
  reviewTrack: string;
  ratingJdAccuracy: number | null;
  ratingInterviewerRespect: number | null;
  ratingProcessTransparency: number | null;
}): InterviewSubRatings | null {
  if (
    row.reviewTrack !== "interview" ||
    row.ratingJdAccuracy === null ||
    row.ratingInterviewerRespect === null ||
    row.ratingProcessTransparency === null
  ) {
    return null;
  }

  return {
    jdAccuracy: row.ratingJdAccuracy,
    interviewerRespect: row.ratingInterviewerRespect,
    processTransparency: row.ratingProcessTransparency,
  };
}

/**
 * Lists company reviews for the 2FA Platform Admin moderation queue.
 * Security invariant: NEVER selects or returns author nullifier/vault/escrow hashes.
 */
export async function listReviewsForAdmin(
  rawFilter: ListReviewsAdminFilterInput = {}
): Promise<PaginatedAdminReviewsResult> {
  const parsed = listReviewsAdminFilterSchema.safeParse(rawFilter);
  const filter = parsed.success
    ? parsed.data
    : {
        status: "pending_moderation" as const,
        flag: undefined,
        page: 1,
        pageSize: 25,
      };

  const conditions: SQL[] = [];

  if (filter.status !== "all") {
    conditions.push(eq(companyReviews.status, filter.status));
  }
  if (filter.flag) {
    conditions.push(sql`${filter.flag} = ANY(${companyReviews.riskFlags})`);
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const offset = (filter.page - 1) * filter.pageSize;

  const [[countRow], rows] = await Promise.all([
    db.select({ total: count() }).from(companyReviews).where(whereClause),
    db
      .select({
        id: companyReviews.id,
        organizationId: companyReviews.organizationId,
        organizationName: organizations.name,
        organizationSlug: organizations.slug,
        proofTier: companyReviews.proofTier,
        reviewTrack: companyReviews.reviewTrack,
        status: companyReviews.status,
        overallRating: companyReviews.overallRating,
        isRecommended: companyReviews.isRecommended,
        ratingSalary: companyReviews.ratingSalary,
        ratingTraining: companyReviews.ratingTraining,
        ratingManagement: companyReviews.ratingManagement,
        ratingCulture: companyReviews.ratingCulture,
        ratingWorkspace: companyReviews.ratingWorkspace,
        ratingJdAccuracy: companyReviews.ratingJdAccuracy,
        ratingInterviewerRespect: companyReviews.ratingInterviewerRespect,
        ratingProcessTransparency: companyReviews.ratingProcessTransparency,
        titlePlain: companyReviews.titlePlain,
        prosPlain: companyReviews.prosPlain,
        consPlain: companyReviews.consPlain,
        riskFlags: companyReviews.riskFlags,
        moderationSummaryJson: companyReviews.moderationSummaryJson,
        moderationNotePlain: companyReviews.moderationNotePlain,
        moderatedByName: users.name,
        moderatedAt: companyReviews.moderatedAt,
        employerReplyPlain: companyReviews.employerReplyPlain,
        employerRepliedAt: companyReviews.employerRepliedAt,
        helpfulCount: companyReviews.helpfulCount,
        hasAbuseEscrowToken: sql<boolean>`${companyReviews.abuseEscrowTokenHash} IS NOT NULL`,
        visibleAt: companyReviews.visibleAt,
        createdAt: companyReviews.createdAt,
      })
      .from(companyReviews)
      .innerJoin(organizations, eq(organizations.id, companyReviews.organizationId))
      .leftJoin(users, eq(users.id, companyReviews.moderatedByUserId))
      .where(whereClause)
      .orderBy(
        sql`CASE WHEN ${companyReviews.status} = 'pending_moderation' THEN 0 ELSE 1 END`,
        desc(companyReviews.createdAt),
        desc(companyReviews.id)
      )
      .limit(filter.pageSize)
      .offset(offset),
  ]);

  const openReportCountByReviewId = new Map<string, number>();
  if (rows.length > 0) {
    const reviewIds = rows.map((row) => row.id);
    const reportCounts = await db
      .select({
        targetId: reportsFeedbacks.targetId,
        total: count(),
      })
      .from(reportsFeedbacks)
      .where(
        and(
          eq(reportsFeedbacks.targetType, "review"),
          inArray(reportsFeedbacks.status, ["open", "in_review"]),
          inArray(reportsFeedbacks.targetId, reviewIds)
        )
      )
      .groupBy(reportsFeedbacks.targetId);

    for (const reportRow of reportCounts) {
      if (reportRow.targetId) {
        openReportCountByReviewId.set(reportRow.targetId, reportRow.total);
      }
    }
  }

  const items: AdminCompanyReviewItem[] = rows.map((row) => ({
    id: row.id,
    organizationId: row.organizationId,
    organizationName: row.organizationName,
    organizationSlug: row.organizationSlug,
    proofTier: row.proofTier,
    reviewTrack: row.reviewTrack,
    status: row.status,
    overallRating: row.overallRating,
    isRecommended: row.isRecommended,
    workplaceRatings: buildWorkplaceRatings(row),
    interviewRatings: buildInterviewRatings(row),
    titlePlain: row.titlePlain,
    prosPlain: row.prosPlain,
    consPlain: row.consPlain,
    riskFlags: row.riskFlags,
    moderationSummaryJson: row.moderationSummaryJson,
    moderationNotePlain: row.moderationNotePlain,
    moderatedByName: row.moderatedByName,
    moderatedAt: row.moderatedAt ? row.moderatedAt.toISOString() : null,
    employerReplyPlain: row.employerReplyPlain,
    employerRepliedAt: row.employerRepliedAt ? row.employerRepliedAt.toISOString() : null,
    helpfulCount: row.helpfulCount,
    hasAbuseEscrowToken: Boolean(row.hasAbuseEscrowToken),
    openReportsCount: openReportCountByReviewId.get(row.id) ?? 0,
    visibleAt: row.visibleAt ? row.visibleAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  }));

  return {
    items,
    total: countRow?.total ?? 0,
    page: filter.page,
    pageSize: filter.pageSize,
  };
}

function validateDecisionTransition(
  currentStatus: ReviewStatus,
  decision: AdminReviewDecision
): string | null {
  if (currentStatus === "withdrawn" || currentStatus === "retracted_by_author") {
    return "Đánh giá này đã được tác giả tự rút hoặc gỡ bỏ nên không thể kiểm duyệt thêm.";
  }

  switch (decision) {
    case "approve":
      return currentStatus === "pending_moderation"
        ? null
        : "Chỉ có thể phê duyệt đánh giá đang ở trạng thái chờ kiểm duyệt.";
    case "reject":
      return currentStatus === "pending_moderation"
        ? null
        : "Chỉ có thể từ chối đánh giá đang ở trạng thái chờ kiểm duyệt.";
    case "hide":
      return currentStatus === "published"
        ? null
        : "Chỉ có thể tạm ẩn đánh giá đang ở trạng thái đã xuất bản.";
    case "restore":
      return currentStatus === "hidden"
        ? null
        : "Chỉ có thể khôi phục đánh giá đang bị tạm ẩn.";
  }
}

/**
 * Moderates a company review inside a strictly sequential ACID transaction (PM-011).
 * Clears `abuseEscrowTokenHash` and `editableUntil` on approve/reject/hide/restore so no
 * published or settled review ever retains a linkable moderation strike token or open edit window.
 */
export async function moderateReview(
  params: ModerateReviewInput & {
    actorUserId: string;
    now?: Date;
  } & AdminAuditContext
): Promise<AdminOpsResult<ModerateReviewSuccessData>> {
  const parsed = moderateReviewSchema.safeParse(params);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      statusCode: 400,
      error: parsed.error.issues[0]?.message ?? "Dữ liệu kiểm duyệt đánh giá không hợp lệ.",
    };
  }

  const input = parsed.data;
  const now = params.now ?? new Date();
  const coarseUpdatedAt = floorToUtcDay(now);

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        id: companyReviews.id,
        organizationId: companyReviews.organizationId,
        status: companyReviews.status,
        visibleAt: companyReviews.visibleAt,
        abuseEscrowTokenHash: companyReviews.abuseEscrowTokenHash,
      })
      .from(companyReviews)
      .where(eq(companyReviews.id, input.reviewId))
      .for("update");

    if (!existing) {
      return {
        ok: false,
        code: "NOT_FOUND",
        statusCode: 404,
        error: "Không tìm thấy đánh giá công ty cần kiểm duyệt.",
      };
    }

    const transitionError = validateDecisionTransition(existing.status, input.decision);
    if (transitionError) {
      return {
        ok: false,
        code: "INVALID_STATE_TRANSITION",
        statusCode: 409,
        error: transitionError,
      };
    }

    const [org] = await tx
      .select({
        slug: organizations.slug,
        name: organizations.name,
      })
      .from(organizations)
      .where(eq(organizations.id, existing.organizationId))
      .limit(1);

    let nextStatus: ReviewStatus;
    let nextVisibleAt: Date | null = existing.visibleAt;
    let auditAction: string;
    let strikeApplied = false;
    let nextStrikeCount: number | null = null;

    if (input.decision === "approve") {
      nextStatus = "published";
      const minQuantizedVisibleAt = computeQuantizedVisibleAt(now, 2);
      nextVisibleAt =
        existing.visibleAt && existing.visibleAt.getTime() > minQuantizedVisibleAt.getTime()
          ? existing.visibleAt
          : minQuantizedVisibleAt;
      auditAction = "admin.review.approved";
    } else if (input.decision === "reject") {
      nextStatus = "rejected";
      auditAction = "admin.review.rejected";

      if (input.issueStrike && existing.abuseEscrowTokenHash) {
        const cooldownTarget = new Date(now.getTime() + REVIEW_STRIKE_COOLDOWN_DAYS * MS_PER_DAY);
        const [strikeRow] = await tx
          .insert(reviewerModerationTokens)
          .values({
            tokenHash: existing.abuseEscrowTokenHash,
            strikeCount: 1,
            cooldownUntil: 1 >= REVIEW_STRIKE_LOCK_THRESHOLD ? cooldownTarget : null,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: reviewerModerationTokens.tokenHash,
            set: {
              strikeCount: sql`${reviewerModerationTokens.strikeCount} + 1`,
              cooldownUntil: sql`CASE WHEN ${reviewerModerationTokens.strikeCount} + 1 >= ${REVIEW_STRIKE_LOCK_THRESHOLD} THEN ${cooldownTarget} ELSE ${reviewerModerationTokens.cooldownUntil} END`,
              updatedAt: now,
            },
          })
          .returning({
            strikeCount: reviewerModerationTokens.strikeCount,
          });

        strikeApplied = true;
        nextStrikeCount = strikeRow?.strikeCount ?? null;
      }
    } else if (input.decision === "hide") {
      nextStatus = "hidden";
      auditAction = "admin.review.hidden";
    } else {
      nextStatus = "published";
      nextVisibleAt = existing.visibleAt ?? computeQuantizedVisibleAt(now, 2);
      auditAction = "admin.review.restored";
    }

    const nextModerationNotePlain =
      input.decision === "approve" || input.decision === "restore" ? null : input.reason;

    await tx
      .update(companyReviews)
      .set({
        status: nextStatus,
        abuseEscrowTokenHash: null,
        editableUntil: null,
        visibleAt: nextVisibleAt,
        moderatedByUserId: params.actorUserId,
        moderatedAt: now,
        moderationNotePlain: nextModerationNotePlain,
        updatedAt: coarseUpdatedAt,
      })
      .where(eq(companyReviews.id, existing.id));

    let autoResolvedReportIds: string[] = [];
    if (input.decision === "reject" || input.decision === "hide") {
      const actionVerb = input.decision === "reject" ? "từ chối" : "tạm ẩn";
      const resolvedReports = await tx
        .update(reportsFeedbacks)
        .set({
          status: "resolved",
          resolvedByUserId: params.actorUserId,
          resolvedAt: now,
          resolutionNotePlain: `Tự động đóng khi quản trị viên ${actionVerb} đánh giá: ${input.reason}`,
        })
        .where(
          and(
            eq(reportsFeedbacks.targetType, "review"),
            eq(reportsFeedbacks.targetId, existing.id),
            inArray(reportsFeedbacks.status, ["open", "in_review"])
          )
        )
        .returning({ id: reportsFeedbacks.id });

      autoResolvedReportIds = resolvedReports.map((row) => row.id);
    }

    await tx.insert(auditLogs).values({
      actorUserId: params.actorUserId,
      organizationId: existing.organizationId,
      action: auditAction,
      targetType: "review",
      targetId: existing.id,
      ipHash: params.ipHash ?? null,
      userAgent: params.userAgent ?? null,
      metadataJson: {
        decision: input.decision,
        previousStatus: existing.status,
        nextStatus,
        reason: input.reason,
        strikeApplied,
        strikeCount: nextStrikeCount,
        autoResolvedReportIds,
        organizationName: org?.name ?? null,
        organizationSlug: org?.slug ?? null,
      },
    });

    return {
      ok: true,
      reviewId: existing.id,
      organizationId: existing.organizationId,
      organizationSlug: org?.slug ?? null,
      status: nextStatus,
      visibleAt: nextVisibleAt ? nextVisibleAt.toISOString() : null,
      strikeApplied,
    };
  });
}
