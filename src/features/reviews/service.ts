import { and, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { db } from "@/db";
import { publicVisibleReviewWhere } from "@/db/queries/public-visible-review-where";
import {
  applications,
  auditLogs,
  companyReviewHelpfulVotes,
  companyReviews,
  members,
  organizations,
  reportsFeedbacks,
  users,
  type ReviewProofTier,
  type ReviewStatus,
  type ReviewTrack,
} from "@/db/schema";
import {
  AuthGuardError,
  requireOrgMember,
  requireSession,
} from "@/features/auth/guards";
import {
  validateEmployerReplyAntiDoxxing,
  validateReviewContent,
  type ReviewContentFieldErrors,
} from "@/features/reviews/content-guard";
import {
  computeQuantizedVisibleAt,
  deriveAuthorVaultHash,
  deriveModerationTokenHash,
  deriveOrgScopedNullifier,
  deriveVoterNullifierHash,
  floorToUtcDay,
  floorToUtcHour,
} from "@/features/reviews/crypto";
import {
  checkCompetitorHrConflict,
  checkReviewerConflictOfInterest,
  evaluateReviewEligibility,
} from "@/features/reviews/eligibility";
import {
  evaluateReviewModeration,
  type GeminiReviewModerationClient,
} from "@/features/reviews/moderation";
import { hasCompetitorHrIpOverlap } from "@/features/reviews/office-ip-guard";
import {
  reportCompanyReviewSchema,
  reviewIdInputSchema,
  submitCompanyReviewSchema,
  submitEmployerReviewReplySchema,
  updateMyReviewSchema,
  type ReportCompanyReviewInput,
  type ReviewIdInput,
  type SubmitCompanyReviewInput,
  type SubmitEmployerReviewReplyInput,
  type UpdateMyReviewInput,
} from "@/features/reviews/schemas";
import type { CommunityGateStatus } from "@/features/reviews/types";
import { extractRequestConsentMeta } from "@/lib/consent-context";
import {
  REVIEW_EDIT_GRACE_HOURS,
  REVIEW_EMPLOYER_DISPUTE_CAP_30D,
} from "@/lib/constants";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";

const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;

export interface ReviewActionOptions {
  now?: Date;
  geminiClient?: GeminiReviewModerationClient;
  skipModerationCache?: boolean;
}

export type ReviewActionFailure = {
  ok: false;
  error: string;
  code: string;
  statusCode: number;
  fieldErrors?: ReviewContentFieldErrors;
  cooldownEndsAt?: string | null;
  communityGates?: CommunityGateStatus;
  reasons?: string[];
};

export type SubmitCompanyReviewActionResult =
  | {
      ok: true;
      reviewId: string;
      status: ReviewStatus;
      proofTier: ReviewProofTier;
      reviewTrack: ReviewTrack;
      receiptBurned: boolean;
      editableUntil: string;
      visibleAt: string | null;
      riskFlags: string[];
    }
  | ReviewActionFailure;

export type UpdateMyReviewActionResult =
  | {
      ok: true;
      reviewId: string;
      status: ReviewStatus;
      editableUntil: string | null;
      visibleAt: string | null;
    }
  | ReviewActionFailure;

export type SimpleReviewMutationResult =
  | { ok: true; reviewId: string }
  | ReviewActionFailure;

export type ToggleReviewHelpfulActionResult =
  | { ok: true; reviewId: string; voted: boolean; helpfulCount: number }
  | ReviewActionFailure;

export type SubmitEmployerReviewReplyActionResult =
  | { ok: true; reviewId: string; repliedAt: string }
  | ReviewActionFailure;

export type ReportCompanyReviewActionResult =
  | { ok: true; reportId: string }
  | ReviewActionFailure;

interface NormalizedSubRatings {
  ratingSalary: number | null;
  ratingTraining: number | null;
  ratingManagement: number | null;
  ratingCulture: number | null;
  ratingWorkspace: number | null;
  ratingJdAccuracy: number | null;
  ratingInterviewerRespect: number | null;
  ratingProcessTransparency: number | null;
}

async function resolveRequestHeaders(): Promise<Headers | undefined> {
  try {
    return await headers();
  } catch {
    return undefined;
  }
}

function safeRevalidatePath(path: string): void {
  try {
    revalidatePath(path);
  } catch {
    // No-op outside Next.js request context (e.g. integration tests)
  }
}

function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const err = error as { code?: unknown; cause?: { code?: unknown } };
  return err.code === "23505" || err.cause?.code === "23505";
}

function handleActionError(error: unknown, actionName: string): ReviewActionFailure {
  if (error instanceof AuthGuardError) {
    return {
      ok: false,
      error: error.message,
      code: error.code,
      statusCode: error.statusCode,
    };
  }
  logger.error({ err: error, actionName }, "Review server action failed");
  return {
    ok: false,
    error: "Không thể xử lý yêu cầu đánh giá lúc này. Vui lòng thử lại sau.",
    code: "INTERNAL_ERROR",
    statusCode: 500,
  };
}

function normalizeAndValidateSubRatings(
  track: ReviewTrack,
  input: {
    ratingSalary?: number | null;
    ratingTraining?: number | null;
    ratingManagement?: number | null;
    ratingCulture?: number | null;
    ratingWorkspace?: number | null;
    ratingJdAccuracy?: number | null;
    ratingInterviewerRespect?: number | null;
    ratingProcessTransparency?: number | null;
  }
): { ok: true; values: NormalizedSubRatings } | { ok: false; error: string } {
  if (track === "interview") {
    const hasDisallowedWorkplaceRating =
      input.ratingSalary != null ||
      input.ratingTraining != null ||
      input.ratingManagement != null ||
      input.ratingCulture != null ||
      input.ratingWorkspace != null;
    if (hasDisallowedWorkplaceRating) {
      return {
        ok: false,
        error: "Ứng viên phỏng vấn chỉ được chấm 3 tiêu chí quy trình phỏng vấn, không chấm 5 tiêu chí nội bộ.",
      };
    }

    const jd = input.ratingJdAccuracy ?? null;
    const respect = input.ratingInterviewerRespect ?? null;
    const transparency = input.ratingProcessTransparency ?? null;
    if (jd === null || respect === null || transparency === null) {
      return {
        ok: false,
        error: "Vui lòng chấm đầy đủ 3 tiêu chí quy trình phỏng vấn.",
      };
    }
    return {
      ok: true,
      values: {
        ratingSalary: null,
        ratingTraining: null,
        ratingManagement: null,
        ratingCulture: null,
        ratingWorkspace: null,
        ratingJdAccuracy: jd,
        ratingInterviewerRespect: respect,
        ratingProcessTransparency: transparency,
      },
    };
  }

  const hasDisallowedInterviewRating =
    input.ratingJdAccuracy != null ||
    input.ratingInterviewerRespect != null ||
    input.ratingProcessTransparency != null;
  if (hasDisallowedInterviewRating) {
    return {
      ok: false,
      error: "Đánh giá môi trường làm việc chỉ áp dụng 5 tiêu chí nội bộ, không chấm 3 tiêu chí phỏng vấn.",
    };
  }

  const salary = input.ratingSalary ?? null;
  const training = input.ratingTraining ?? null;
  const management = input.ratingManagement ?? null;
  const culture = input.ratingCulture ?? null;
  const workspace = input.ratingWorkspace ?? null;
  if (
    salary === null ||
    training === null ||
    management === null ||
    culture === null ||
    workspace === null
  ) {
    return {
      ok: false,
      error: "Vui lòng chấm đầy đủ 5 tiêu chí môi trường làm việc.",
    };
  }

  return {
    ok: true,
    values: {
      ratingSalary: salary,
      ratingTraining: training,
      ratingManagement: management,
      ratingCulture: culture,
      ratingWorkspace: workspace,
      ratingJdAccuracy: null,
      ratingInterviewerRespect: null,
      ratingProcessTransparency: null,
    },
  };
}

async function loadOrganizationMemberNames(organizationId: string): Promise<string[]> {
  const rows = await db
    .select({ name: users.name })
    .from(members)
    .innerJoin(users, eq(members.userId, users.id))
    .where(and(eq(members.organizationId, organizationId), isNull(users.deletedAt)));

  return rows.map((row) => row.name).filter((name) => Boolean(name && name.trim().length > 0));
}

/**
 * Submits an anonymous company review through the full 4-threat defense pipeline.
 * Privacy invariants:
 * - Zero `user_id` column on `company_reviews` (Blind Vault + Triple HKDF Nullifiers).
 * - Supports `burnReceiptOnSubmit` (Q3) setting `authorVaultHash = null`.
 * - Sequential `tx.*` writes only (PM-011).
 * - NEVER inserts into `data_consent_logs` or `audit_logs`.
 */
export async function submitCompanyReviewAction(
  input: SubmitCompanyReviewInput,
  options?: ReviewActionOptions
): Promise<SubmitCompanyReviewActionResult> {
  try {
    const parsed = submitCompanyReviewSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: "Dữ liệu đánh giá chưa hợp lệ. Vui lòng kiểm tra lại các trường bắt buộc.",
        code: "VALIDATION_ERROR",
        statusCode: 400,
      };
    }

    const now = options?.now ?? new Date();
    const reqHeaders = await resolveRequestHeaders();
    const session = await requireSession({ headers: reqHeaders });

    const rateLimit = await checkRateLimit("review_submit", session.user.id);
    if (!rateLimit.allowed) {
      return {
        ok: false,
        error: "Bạn đã đạt giới hạn gửi đánh giá trong 24 giờ. Vui lòng thử lại sau.",
        code: "RATE_LIMITED",
        statusCode: 429,
      };
    }

    const [org] = await db
      .select({
        id: organizations.id,
        slug: organizations.slug,
        verificationStatus: organizations.verificationStatus,
        bannedAt: organizations.bannedAt,
        deletedAt: organizations.deletedAt,
      })
      .from(organizations)
      .where(eq(organizations.id, parsed.data.organizationId))
      .limit(1);

    if (
      !org ||
      org.deletedAt !== null ||
      org.bannedAt !== null ||
      org.verificationStatus !== "verified"
    ) {
      return {
        ok: false,
        error: "Không tìm thấy hồ sơ doanh nghiệp hợp lệ để gửi đánh giá.",
        code: "ORG_NOT_FOUND",
        statusCode: 404,
      };
    }

    const eligibility = await evaluateReviewEligibility({
      userId: session.user.id,
      organizationId: org.id,
      now,
    });

    if (!eligibility.eligible) {
      const statusCode =
        eligibility.reason === "ALREADY_REVIEWED"
          ? 409
          : eligibility.reason === "UNAUTHENTICATED"
            ? 401
            : 403;
      return {
        ok: false,
        error: eligibility.message,
        code: eligibility.reason,
        statusCode,
        cooldownEndsAt: eligibility.cooldownEndsAt ?? null,
        communityGates: eligibility.communityGates,
      };
    }

    const subRatingsCheck = normalizeAndValidateSubRatings(eligibility.reviewTrack, parsed.data);
    if (!subRatingsCheck.ok) {
      return {
        ok: false,
        error: subRatingsCheck.error,
        code: "MISSING_SUB_RATINGS",
        statusCode: 400,
      };
    }

    const orgMemberNames = await loadOrganizationMemberNames(org.id);
    const contentGuard = validateReviewContent({
      titlePlain: parsed.data.titlePlain,
      prosPlain: parsed.data.prosPlain,
      consPlain: parsed.data.consPlain,
      orgMemberNames,
    });

    if (!contentGuard.ok) {
      return {
        ok: false,
        error: contentGuard.message,
        code: contentGuard.code,
        statusCode: 400,
        fieldErrors: contentGuard.fieldErrors,
      };
    }

    const { ipHash } = extractRequestConsentMeta(reqHeaders);
    const competitorHrIpOverlap = await hasCompetitorHrIpOverlap(ipHash, org.id, { now });

    const moderationVerdict = await evaluateReviewModeration({
      organizationId: org.id,
      proofTier: eligibility.proofTier,
      reviewTrack: eligibility.reviewTrack,
      overallRating: parsed.data.overallRating,
      titlePlain: parsed.data.titlePlain,
      prosPlain: parsed.data.prosPlain,
      consPlain: parsed.data.consPlain,
      competitorHrIpOverlap,
      geminiClient: options?.geminiClient,
      skipCache: options?.skipModerationCache,
      now,
    });

    if (moderationVerdict.decision === "reject_inline") {
      return {
        ok: false,
        error:
          moderationVerdict.reasons[0] ??
          "Nội dung không đạt quy chuẩn cộng đồng. Vui lòng điều chỉnh câu chữ khách quan hơn.",
        code: "CONTENT_REJECTED_INLINE",
        statusCode: 400,
        reasons: moderationVerdict.reasons,
      };
    }

    const userNullifierHash = deriveOrgScopedNullifier("user", org.id, session.user.id);
    const emailNullifierHash = deriveOrgScopedNullifier("email", org.id, session.user.email);
    const proofNullifierHash = eligibility.proofKey
      ? deriveOrgScopedNullifier("proof", org.id, eligibility.proofKey)
      : null;

    const burnReceipt = Boolean(parsed.data.burnReceiptOnSubmit);
    const authorVaultHash = burnReceipt ? null : deriveAuthorVaultHash(session.user.id);

    const isClean = moderationVerdict.decision === "allow";
    const status: ReviewStatus = isClean ? "published" : "pending_moderation";
    const abuseEscrowTokenHash = isClean ? null : deriveModerationTokenHash(session.user.id);

    const editableUntil = floorToUtcHour(
      new Date(now.getTime() + REVIEW_EDIT_GRACE_HOURS * MS_PER_HOUR)
    );
    const visibleAt = isClean ? computeQuantizedVisibleAt(now) : null;
    const coarseDay = floorToUtcDay(now);

    const moderationSummaryJson: Record<string, unknown> = {
      decision: moderationVerdict.decision,
      category: moderationVerdict.category,
      reasons: moderationVerdict.reasons,
      provider: moderationVerdict.provider,
      modelName: moderationVerdict.modelName,
    };

    try {
      const inserted = await db.transaction(async (tx) => {
        const [row] = await tx
          .insert(companyReviews)
          .values({
            organizationId: org.id,
            proofTier: eligibility.proofTier,
            reviewTrack: eligibility.reviewTrack,
            status,
            overallRating: parsed.data.overallRating,
            isRecommended: parsed.data.isRecommended,
            ...subRatingsCheck.values,
            titlePlain: parsed.data.titlePlain,
            prosPlain: parsed.data.prosPlain,
            consPlain: parsed.data.consPlain,
            userNullifierHash,
            emailNullifierHash,
            proofNullifierHash,
            authorVaultHash,
            abuseEscrowTokenHash,
            riskFlags: moderationVerdict.riskFlags,
            moderationSummaryJson,
            editableUntil,
            visibleAt,
            createdAt: coarseDay,
            updatedAt: coarseDay,
          })
          .returning({ id: companyReviews.id });

        return row;
      });

      if (!inserted) {
        return {
          ok: false,
          error: "Không thể lưu bài đánh giá. Vui lòng thử lại.",
          code: "INSERT_FAILED",
          statusCode: 500,
        };
      }

      safeRevalidatePath(`/companies/${org.slug}`);
      safeRevalidatePath("/candidate/reviews");
      safeRevalidatePath("/admin/reviews");

      return {
        ok: true,
        reviewId: inserted.id,
        status,
        proofTier: eligibility.proofTier,
        reviewTrack: eligibility.reviewTrack,
        receiptBurned: burnReceipt,
        editableUntil: editableUntil.toISOString(),
        visibleAt: visibleAt?.toISOString() ?? null,
        riskFlags: moderationVerdict.riskFlags,
      };
    } catch (insertError) {
      if (isPgUniqueViolation(insertError)) {
        return {
          ok: false,
          error: "Bạn đã gửi đánh giá cho doanh nghiệp này trước đó.",
          code: "ALREADY_REVIEWED",
          statusCode: 409,
        };
      }
      throw insertError;
    }
  } catch (error) {
    return handleActionError(error, "submitCompanyReviewAction");
  }
}

/**
 * Updates an unburned review strictly within its 24h grace window (`now < editableUntil`).
 * Re-runs Content Guard + 4-layer Moderation. NEVER writes consent/audit logs.
 */
export async function updateMyReviewAction(
  input: UpdateMyReviewInput,
  options?: ReviewActionOptions
): Promise<UpdateMyReviewActionResult> {
  try {
    const parsed = updateMyReviewSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: "Dữ liệu cập nhật đánh giá chưa hợp lệ.",
        code: "VALIDATION_ERROR",
        statusCode: 400,
      };
    }

    const now = options?.now ?? new Date();
    const reqHeaders = await resolveRequestHeaders();
    const session = await requireSession({ headers: reqHeaders });
    const vaultHash = deriveAuthorVaultHash(session.user.id);

    const [existing] = await db
      .select({
        id: companyReviews.id,
        organizationId: companyReviews.organizationId,
        organizationSlug: organizations.slug,
        proofTier: companyReviews.proofTier,
        reviewTrack: companyReviews.reviewTrack,
        status: companyReviews.status,
        editableUntil: companyReviews.editableUntil,
        visibleAt: companyReviews.visibleAt,
      })
      .from(companyReviews)
      .innerJoin(organizations, eq(companyReviews.organizationId, organizations.id))
      .where(
        and(
          eq(companyReviews.id, parsed.data.reviewId),
          eq(companyReviews.authorVaultHash, vaultHash)
        )
      )
      .limit(1);

    if (!existing) {
      return {
        ok: false,
        error: "Không tìm thấy bài đánh giá thuộc tài khoản của bạn (hoặc liên kết đã bị cắt).",
        code: "REVIEW_NOT_FOUND",
        statusCode: 404,
      };
    }

    if (
      !existing.editableUntil ||
      now.getTime() >= existing.editableUntil.getTime() ||
      (existing.status !== "published" && existing.status !== "pending_moderation")
    ) {
      return {
        ok: false,
        error: "Đã quá cửa sổ 24 giờ chỉnh sửa bài đánh giá.",
        code: "EDIT_WINDOW_EXPIRED",
        statusCode: 403,
      };
    }

    const subRatingsCheck = normalizeAndValidateSubRatings(existing.reviewTrack, parsed.data);
    if (!subRatingsCheck.ok) {
      return {
        ok: false,
        error: subRatingsCheck.error,
        code: "MISSING_SUB_RATINGS",
        statusCode: 400,
      };
    }

    const orgMemberNames = await loadOrganizationMemberNames(existing.organizationId);
    const contentGuard = validateReviewContent({
      titlePlain: parsed.data.titlePlain,
      prosPlain: parsed.data.prosPlain,
      consPlain: parsed.data.consPlain,
      orgMemberNames,
    });

    if (!contentGuard.ok) {
      return {
        ok: false,
        error: contentGuard.message,
        code: contentGuard.code,
        statusCode: 400,
        fieldErrors: contentGuard.fieldErrors,
      };
    }

    const { ipHash } = extractRequestConsentMeta(reqHeaders);
    const competitorHrIpOverlap = await hasCompetitorHrIpOverlap(
      ipHash,
      existing.organizationId,
      { now }
    );

    const moderationVerdict = await evaluateReviewModeration({
      organizationId: existing.organizationId,
      proofTier: existing.proofTier,
      reviewTrack: existing.reviewTrack,
      overallRating: parsed.data.overallRating,
      titlePlain: parsed.data.titlePlain,
      prosPlain: parsed.data.prosPlain,
      consPlain: parsed.data.consPlain,
      competitorHrIpOverlap,
      excludeReviewId: existing.id,
      geminiClient: options?.geminiClient,
      skipCache: options?.skipModerationCache,
      now,
    });

    if (moderationVerdict.decision === "reject_inline") {
      return {
        ok: false,
        error:
          moderationVerdict.reasons[0] ??
          "Nội dung chỉnh sửa không đạt quy chuẩn cộng đồng. Vui lòng điều chỉnh lại.",
        code: "CONTENT_REJECTED_INLINE",
        statusCode: 400,
        reasons: moderationVerdict.reasons,
      };
    }

    const isClean = moderationVerdict.decision === "allow";
    const nextStatus: ReviewStatus = isClean ? "published" : "pending_moderation";
    const nextEscrow = isClean ? null : deriveModerationTokenHash(session.user.id);
    const nextVisibleAt = isClean
      ? (existing.visibleAt ?? computeQuantizedVisibleAt(now))
      : null;
    const coarseDay = floorToUtcDay(now);

    const moderationSummaryJson: Record<string, unknown> = {
      decision: moderationVerdict.decision,
      category: moderationVerdict.category,
      reasons: moderationVerdict.reasons,
      provider: moderationVerdict.provider,
      modelName: moderationVerdict.modelName,
    };

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(companyReviews)
        .set({
          status: nextStatus,
          overallRating: parsed.data.overallRating,
          isRecommended: parsed.data.isRecommended,
          ...subRatingsCheck.values,
          titlePlain: parsed.data.titlePlain,
          prosPlain: parsed.data.prosPlain,
          consPlain: parsed.data.consPlain,
          abuseEscrowTokenHash: nextEscrow,
          riskFlags: moderationVerdict.riskFlags,
          moderationSummaryJson,
          visibleAt: nextVisibleAt,
          updatedAt: coarseDay,
        })
        .where(
          and(
            eq(companyReviews.id, existing.id),
            eq(companyReviews.authorVaultHash, vaultHash),
            sql`${companyReviews.editableUntil} > ${now}`
          )
        )
        .returning({ id: companyReviews.id });

      return row;
    });

    if (!updated) {
      return {
        ok: false,
        error: "Đã quá cửa sổ 24 giờ chỉnh sửa hoặc bài đánh giá không còn hợp lệ.",
        code: "EDIT_WINDOW_EXPIRED",
        statusCode: 403,
      };
    }

    safeRevalidatePath(`/companies/${existing.organizationSlug}`);
    safeRevalidatePath("/candidate/reviews");
    safeRevalidatePath("/admin/reviews");

    return {
      ok: true,
      reviewId: updated.id,
      status: nextStatus,
      editableUntil: existing.editableUntil.toISOString(),
      visibleAt: nextVisibleAt?.toISOString() ?? null,
    };
  } catch (error) {
    return handleActionError(error, "updateMyReviewAction");
  }
}

/**
 * Withdraws an unburned review strictly within its 24h grace window (`now < editableUntil`),
 * releasing all 3 partial unique nullifier locks (`status = 'withdrawn'`).
 * NEVER writes consent/audit logs.
 */
export async function withdrawMyReviewAction(
  input: ReviewIdInput,
  options?: Pick<ReviewActionOptions, "now">
): Promise<SimpleReviewMutationResult> {
  try {
    const parsed = reviewIdInputSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: "Mã bài đánh giá không hợp lệ.",
        code: "VALIDATION_ERROR",
        statusCode: 400,
      };
    }

    const now = options?.now ?? new Date();
    const reqHeaders = await resolveRequestHeaders();
    const session = await requireSession({ headers: reqHeaders });
    const vaultHash = deriveAuthorVaultHash(session.user.id);
    const coarseDay = floorToUtcDay(now);

    const outcome = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({
          id: companyReviews.id,
          organizationSlug: organizations.slug,
          status: companyReviews.status,
          editableUntil: companyReviews.editableUntil,
        })
        .from(companyReviews)
        .innerJoin(organizations, eq(companyReviews.organizationId, organizations.id))
        .where(
          and(
            eq(companyReviews.id, parsed.data.reviewId),
            eq(companyReviews.authorVaultHash, vaultHash)
          )
        )
        .limit(1);

      if (!existing) {
        return { kind: "not_found" as const };
      }

      if (
        !existing.editableUntil ||
        now.getTime() >= existing.editableUntil.getTime() ||
        (existing.status !== "published" && existing.status !== "pending_moderation")
      ) {
        return { kind: "expired" as const };
      }

      const [updated] = await tx
        .update(companyReviews)
        .set({
          status: "withdrawn",
          abuseEscrowTokenHash: null,
          visibleAt: null,
          updatedAt: coarseDay,
        })
        .where(
          and(
            eq(companyReviews.id, existing.id),
            eq(companyReviews.authorVaultHash, vaultHash),
            sql`${companyReviews.editableUntil} > ${now}`
          )
        )
        .returning({ id: companyReviews.id });

      if (!updated) {
        return { kind: "expired" as const };
      }

      return { kind: "ok" as const, id: updated.id, orgSlug: existing.organizationSlug };
    });

    if (outcome.kind === "not_found") {
      return {
        ok: false,
        error: "Không tìm thấy bài đánh giá thuộc tài khoản của bạn.",
        code: "REVIEW_NOT_FOUND",
        statusCode: 404,
      };
    }

    if (outcome.kind === "expired") {
      return {
        ok: false,
        error: "Đã quá cửa sổ 24 giờ rút bài đánh giá.",
        code: "EDIT_WINDOW_EXPIRED",
        statusCode: 403,
      };
    }

    safeRevalidatePath(`/companies/${outcome.orgSlug}`);
    safeRevalidatePath("/candidate/reviews");
    safeRevalidatePath("/admin/reviews");

    return { ok: true, reviewId: outcome.id };
  } catch (error) {
    return handleActionError(error, "withdrawMyReviewAction");
  }
}

/**
 * Permanently severs the Blind Vault receipt (`authorVaultHash = null`) so the review
 * can never be traced back to the author's account even under physical coercion (Q3).
 * NEVER writes consent/audit logs.
 */
export async function burnReviewReceiptAction(
  input: ReviewIdInput,
  options?: Pick<ReviewActionOptions, "now">
): Promise<SimpleReviewMutationResult> {
  try {
    const parsed = reviewIdInputSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: "Mã bài đánh giá không hợp lệ.",
        code: "VALIDATION_ERROR",
        statusCode: 400,
      };
    }

    const now = options?.now ?? new Date();
    const reqHeaders = await resolveRequestHeaders();
    const session = await requireSession({ headers: reqHeaders });
    const vaultHash = deriveAuthorVaultHash(session.user.id);
    const coarseDay = floorToUtcDay(now);

    const [updated] = await db
      .update(companyReviews)
      .set({
        authorVaultHash: null,
        updatedAt: coarseDay,
      })
      .where(
        and(
          eq(companyReviews.id, parsed.data.reviewId),
          eq(companyReviews.authorVaultHash, vaultHash)
        )
      )
      .returning({ id: companyReviews.id });

    if (!updated) {
      return {
        ok: false,
        error: "Không tìm thấy bài đánh giá hoặc liên kết đã được cắt trước đó.",
        code: "REVIEW_NOT_FOUND",
        statusCode: 404,
      };
    }

    safeRevalidatePath("/candidate/reviews");

    return { ok: true, reviewId: updated.id };
  } catch (error) {
    return handleActionError(error, "burnReviewReceiptAction");
  }
}

/**
 * Permanently retracts an author's unburned review (`status = 'retracted_by_author'`)
 * while keeping triple nullifier locks active (preventing delete-and-repost abuse).
 * NEVER writes consent/audit logs.
 */
export async function retractPublishedReviewAction(
  input: ReviewIdInput,
  options?: Pick<ReviewActionOptions, "now">
): Promise<SimpleReviewMutationResult> {
  try {
    const parsed = reviewIdInputSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: "Mã bài đánh giá không hợp lệ.",
        code: "VALIDATION_ERROR",
        statusCode: 400,
      };
    }

    const now = options?.now ?? new Date();
    const reqHeaders = await resolveRequestHeaders();
    const session = await requireSession({ headers: reqHeaders });
    const vaultHash = deriveAuthorVaultHash(session.user.id);
    const coarseDay = floorToUtcDay(now);

    const outcome = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({
          id: companyReviews.id,
          organizationSlug: organizations.slug,
          status: companyReviews.status,
        })
        .from(companyReviews)
        .innerJoin(organizations, eq(companyReviews.organizationId, organizations.id))
        .where(
          and(
            eq(companyReviews.id, parsed.data.reviewId),
            eq(companyReviews.authorVaultHash, vaultHash)
          )
        )
        .limit(1);

      if (!existing) {
        return { kind: "not_found" as const };
      }

      if (
        existing.status !== "published" &&
        existing.status !== "pending_moderation" &&
        existing.status !== "hidden"
      ) {
        return { kind: "invalid_status" as const };
      }

      const [updated] = await tx
        .update(companyReviews)
        .set({
          status: "retracted_by_author",
          abuseEscrowTokenHash: null,
          updatedAt: coarseDay,
        })
        .where(
          and(
            eq(companyReviews.id, existing.id),
            eq(companyReviews.authorVaultHash, vaultHash)
          )
        )
        .returning({ id: companyReviews.id });

      if (!updated) {
        return { kind: "not_found" as const };
      }

      return { kind: "ok" as const, id: updated.id, orgSlug: existing.organizationSlug };
    });

    if (outcome.kind === "not_found") {
      return {
        ok: false,
        error: "Không tìm thấy bài đánh giá thuộc tài khoản của bạn.",
        code: "REVIEW_NOT_FOUND",
        statusCode: 404,
      };
    }

    if (outcome.kind === "invalid_status") {
      return {
        ok: false,
        error: "Bài đánh giá ở trạng thái hiện tại không thể gỡ.",
        code: "INVALID_REVIEW_STATUS",
        statusCode: 409,
      };
    }

    safeRevalidatePath(`/companies/${outcome.orgSlug}`);
    safeRevalidatePath("/candidate/reviews");

    return { ok: true, reviewId: outcome.id };
  } catch (error) {
    return handleActionError(error, "retractPublishedReviewAction");
  }
}

/**
 * Toggles an anonymous helpful vote using a review-scoped HKDF voter nullifier.
 * Enforces Conflict-of-Interest (blocks self-org members and competitor HR).
 * NEVER writes consent/audit logs.
 */
export async function toggleReviewHelpfulAction(
  input: ReviewIdInput,
  options?: Pick<ReviewActionOptions, "now">
): Promise<ToggleReviewHelpfulActionResult> {
  try {
    const parsed = reviewIdInputSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: "Mã bài đánh giá không hợp lệ.",
        code: "VALIDATION_ERROR",
        statusCode: 400,
      };
    }

    const now = options?.now ?? new Date();
    const reqHeaders = await resolveRequestHeaders();
    const session = await requireSession({ headers: reqHeaders });

    const rateLimit = await checkRateLimit("review_vote", session.user.id);
    if (!rateLimit.allowed) {
      return {
        ok: false,
        error: "Bạn thao tác bình chọn quá nhanh. Vui lòng thử lại sau ít phút.",
        code: "RATE_LIMITED",
        statusCode: 429,
      };
    }

    const [review] = await db
      .select({
        id: companyReviews.id,
        organizationId: companyReviews.organizationId,
        organizationSlug: organizations.slug,
      })
      .from(companyReviews)
      .innerJoin(organizations, eq(companyReviews.organizationId, organizations.id))
      .where(and(eq(companyReviews.id, parsed.data.reviewId), publicVisibleReviewWhere(now)))
      .limit(1);

    if (!review) {
      return {
        ok: false,
        error: "Không tìm thấy bài đánh giá đang hiển thị.",
        code: "REVIEW_NOT_FOUND",
        statusCode: 404,
      };
    }

    const conflict = await checkReviewerConflictOfInterest(
      session.user.id,
      session.user.email,
      review.organizationId,
      now
    );
    if (conflict.conflict) {
      return {
        ok: false,
        error: conflict.message ?? "Tài khoản không được phép bình chọn do xung đột lợi ích.",
        code: conflict.conflict,
        statusCode: 403,
      };
    }

    const voterNullifierHash = deriveVoterNullifierHash(review.id, session.user.id);
    const coarseDay = floorToUtcDay(now);

    const outcome = await db.transaction(async (tx) => {
      const deleted = await tx
        .delete(companyReviewHelpfulVotes)
        .where(
          and(
            eq(companyReviewHelpfulVotes.reviewId, review.id),
            eq(companyReviewHelpfulVotes.voterNullifierHash, voterNullifierHash)
          )
        )
        .returning({ id: companyReviewHelpfulVotes.id });

      if (deleted.length > 0) {
        const [updated] = await tx
          .update(companyReviews)
          .set({
            helpfulCount: sql`GREATEST(${companyReviews.helpfulCount} - 1, 0)`,
          })
          .where(eq(companyReviews.id, review.id))
          .returning({ helpfulCount: companyReviews.helpfulCount });

        return {
          voted: false,
          helpfulCount: updated?.helpfulCount ?? 0,
        };
      }

      const inserted = await tx
        .insert(companyReviewHelpfulVotes)
        .values({
          reviewId: review.id,
          voterNullifierHash,
          createdAt: coarseDay,
        })
        .onConflictDoNothing()
        .returning({ id: companyReviewHelpfulVotes.id });

      if (inserted.length > 0) {
        const [updated] = await tx
          .update(companyReviews)
          .set({
            helpfulCount: sql`${companyReviews.helpfulCount} + 1`,
          })
          .where(eq(companyReviews.id, review.id))
          .returning({ helpfulCount: companyReviews.helpfulCount });

        return {
          voted: true,
          helpfulCount: updated?.helpfulCount ?? 1,
        };
      }

      const [current] = await tx
        .select({ helpfulCount: companyReviews.helpfulCount })
        .from(companyReviews)
        .where(eq(companyReviews.id, review.id))
        .limit(1);

      return {
        voted: true,
        helpfulCount: current?.helpfulCount ?? 1,
      };
    });

    safeRevalidatePath(`/companies/${review.organizationSlug}`);

    return {
      ok: true,
      reviewId: review.id,
      voted: outcome.voted,
      helpfulCount: outcome.helpfulCount,
    };
  } catch (error) {
    return handleActionError(error, "toggleReviewHelpfulAction");
  }
}

/**
 * Posts the single official employer reply (`owner` or `company_admin` via URL-scoped
 * `requireOrgMember`) with Anti-Doxxing Guard and immutable `audit_logs("review.employer_replied")`.
 */
export async function submitEmployerReviewReplyAction(
  input: SubmitEmployerReviewReplyInput,
  options?: Pick<ReviewActionOptions, "now">
): Promise<SubmitEmployerReviewReplyActionResult> {
  try {
    const parsed = submitEmployerReviewReplySchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: "Nội dung phản hồi doanh nghiệp chưa hợp lệ (cần từ 10 đến 1.500 ký tự).",
        code: "VALIDATION_ERROR",
        statusCode: 400,
      };
    }

    const now = options?.now ?? new Date();
    const reqHeaders = await resolveRequestHeaders();
    const ctx = await requireOrgMember(parsed.data.orgSlug, ["owner", "company_admin"], {
      headers: reqHeaders,
    });

    const rateLimit = await checkRateLimit(
      "review_reply",
      `${ctx.organization.id}:${ctx.session.user.id}`
    );
    if (!rateLimit.allowed) {
      return {
        ok: false,
        error: "Bạn đã đạt giới hạn gửi phản hồi đánh giá trong giờ này.",
        code: "RATE_LIMITED",
        statusCode: 429,
      };
    }

    const [review] = await db
      .select({
        id: companyReviews.id,
        employerReplyPlain: companyReviews.employerReplyPlain,
      })
      .from(companyReviews)
      .innerJoin(organizations, eq(companyReviews.organizationId, organizations.id))
      .where(
        and(
          eq(companyReviews.id, parsed.data.reviewId),
          eq(companyReviews.organizationId, ctx.organization.id),
          publicVisibleReviewWhere(now)
        )
      )
      .limit(1);

    if (!review) {
      return {
        ok: false,
        error: "Không tìm thấy bài đánh giá đang hiển thị thuộc doanh nghiệp của bạn.",
        code: "REVIEW_NOT_FOUND",
        statusCode: 404,
      };
    }

    if (review.employerReplyPlain !== null) {
      return {
        ok: false,
        error: "Doanh nghiệp chỉ được gửi một phản hồi chính thức cho mỗi bài đánh giá.",
        code: "REPLY_ALREADY_EXISTS",
        statusCode: 409,
      };
    }

    // Load candidate names & emails who applied to this org for Anti-Doxxing Guard
    const applicantRows = await db
      .selectDistinct({
        name: users.name,
        email: users.email,
      })
      .from(applications)
      .innerJoin(users, eq(applications.candidateUserId, users.id))
      .where(and(eq(applications.organizationId, ctx.organization.id), isNull(users.deletedAt)));

    const candidateNames = applicantRows.map((row) => row.name).filter(Boolean);
    const candidateEmails = applicantRows.map((row) => row.email).filter(Boolean);

    const replyCheck = validateEmployerReplyAntiDoxxing({
      replyPlain: parsed.data.replyPlain,
      candidateNames,
      candidateEmails,
    });

    if (!replyCheck.ok) {
      return {
        ok: false,
        error: replyCheck.message,
        code: replyCheck.code,
        statusCode: 400,
      };
    }

    const meta = extractRequestConsentMeta(reqHeaders);
    const coarseDay = floorToUtcDay(now);

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(companyReviews)
        .set({
          employerReplyPlain: parsed.data.replyPlain,
          employerReplyByUserId: ctx.session.user.id,
          employerRepliedAt: now,
          updatedAt: coarseDay,
        })
        .where(
          and(
            eq(companyReviews.id, review.id),
            eq(companyReviews.organizationId, ctx.organization.id),
            isNull(companyReviews.employerReplyPlain)
          )
        )
        .returning({ id: companyReviews.id });

      if (!row) {
        return null;
      }

      await tx.insert(auditLogs).values({
        actorUserId: ctx.session.user.id,
        organizationId: ctx.organization.id,
        action: "review.employer_replied",
        targetType: "review",
        targetId: review.id,
        ipHash: meta.ipHash,
        userAgent: meta.userAgent,
        metadataJson: {
          organizationSlug: ctx.organization.slug,
        },
        createdAt: now,
      });

      return row;
    });

    if (!updated) {
      return {
        ok: false,
        error: "Bài đánh giá này đã có phản hồi chính thức.",
        code: "REPLY_ALREADY_EXISTS",
        statusCode: 409,
      };
    }

    safeRevalidatePath(`/companies/${ctx.organization.slug}`);

    return {
      ok: true,
      reviewId: updated.id,
      repliedAt: now.toISOString(),
    };
  } catch (error) {
    return handleActionError(error, "submitEmployerReviewReplyAction");
  }
}

/**
 * Reports a publicly visible review to Platform Admin triage (`reports_feedbacks`).
 * - Blocks competitor HR (`403 CONFLICT_COMPETITOR_HR`).
 * - Enforces employer dispute cap (`<= 5` open/in_review reports per 30 days).
 */
export async function reportCompanyReviewAction(
  input: ReportCompanyReviewInput,
  options?: Pick<ReviewActionOptions, "now">
): Promise<ReportCompanyReviewActionResult> {
  try {
    const parsed = reportCompanyReviewSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: "Vui lòng mô tả lý do báo cáo chi tiết (từ 15 đến 1.000 ký tự).",
        code: "VALIDATION_ERROR",
        statusCode: 400,
      };
    }

    const now = options?.now ?? new Date();
    const reqHeaders = await resolveRequestHeaders();
    const session = await requireSession({ headers: reqHeaders });

    const rateLimit = await checkRateLimit("review_report", session.user.id);
    if (!rateLimit.allowed) {
      return {
        ok: false,
        error: "Bạn đã đạt giới hạn gửi báo cáo vi phạm trong 24 giờ.",
        code: "RATE_LIMITED",
        statusCode: 429,
      };
    }

    const [review] = await db
      .select({
        id: companyReviews.id,
        organizationId: companyReviews.organizationId,
      })
      .from(companyReviews)
      .innerJoin(organizations, eq(companyReviews.organizationId, organizations.id))
      .where(and(eq(companyReviews.id, parsed.data.reviewId), publicVisibleReviewWhere(now)))
      .limit(1);

    if (!review) {
      return {
        ok: false,
        error: "Không tìm thấy bài đánh giá đang hiển thị để báo cáo.",
        code: "REVIEW_NOT_FOUND",
        statusCode: 404,
      };
    }

    const isCompetitorHr = await checkCompetitorHrConflict(
      session.user.id,
      review.organizationId,
      now
    );
    if (isCompetitorHr) {
      return {
        ok: false,
        error:
          "Tài khoản HR/Quản trị của doanh nghiệp khác không thể gửi báo cáo vi phạm trên trang của công ty đối thủ.",
        code: "CONFLICT_COMPETITOR_HR",
        statusCode: 403,
      };
    }

    // Prevent duplicate open report by same reporter on the same review
    const [existingOpenReport] = await db
      .select({ id: reportsFeedbacks.id })
      .from(reportsFeedbacks)
      .where(
        and(
          eq(reportsFeedbacks.type, "review_violation"),
          eq(reportsFeedbacks.targetType, "review"),
          eq(reportsFeedbacks.targetId, review.id),
          eq(reportsFeedbacks.reporterUserId, session.user.id),
          inArray(reportsFeedbacks.status, ["open", "in_review"])
        )
      )
      .limit(1);

    if (existingOpenReport) {
      return {
        ok: false,
        error: "Bạn đã gửi báo cáo cho bài đánh giá này và yêu cầu đang được xem xét.",
        code: "ALREADY_REPORTED",
        statusCode: 409,
      };
    }

    // Check employer dispute cap (<= 5 open/in_review reports per 30 days per organization)
    const [orgMemberRow] = await db
      .select({ id: members.id })
      .from(members)
      .where(
        and(
          eq(members.userId, session.user.id),
          eq(members.organizationId, review.organizationId)
        )
      )
      .limit(1);

    if (orgMemberRow) {
      const cutoff30d = new Date(now.getTime() - 30 * MS_PER_DAY);
      const [disputeCountRow] = await db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(reportsFeedbacks)
        .innerJoin(companyReviews, eq(reportsFeedbacks.targetId, companyReviews.id))
        .innerJoin(
          members,
          and(
            eq(members.userId, reportsFeedbacks.reporterUserId),
            eq(members.organizationId, review.organizationId)
          )
        )
        .where(
          and(
            eq(reportsFeedbacks.type, "review_violation"),
            eq(reportsFeedbacks.targetType, "review"),
            eq(companyReviews.organizationId, review.organizationId),
            inArray(reportsFeedbacks.status, ["open", "in_review"]),
            gte(reportsFeedbacks.createdAt, cutoff30d)
          )
        );

      if ((disputeCountRow?.cnt ?? 0) >= REVIEW_EMPLOYER_DISPUTE_CAP_30D) {
        return {
          ok: false,
          error: `Doanh nghiệp đã đạt giới hạn tối đa ${REVIEW_EMPLOYER_DISPUTE_CAP_30D} yêu cầu khiếu nại đánh giá đang chờ xử lý trong 30 ngày.`,
          code: "EMPLOYER_DISPUTE_CAP_REACHED",
          statusCode: 429,
        };
      }
    }

    const [created] = await db
      .insert(reportsFeedbacks)
      .values({
        reporterUserId: session.user.id,
        reporterEmail: session.user.email,
        type: "review_violation",
        targetType: "review",
        targetId: review.id,
        descriptionPlain: `[${parsed.data.reasonCode}] ${parsed.data.descriptionPlain}`,
        status: "open",
        createdAt: now,
      })
      .returning({ id: reportsFeedbacks.id });

    if (!created) {
      return {
        ok: false,
        error: "Không thể gửi báo cáo lúc này. Vui lòng thử lại.",
        code: "INSERT_FAILED",
        statusCode: 500,
      };
    }

    safeRevalidatePath("/admin/reports");
    safeRevalidatePath("/admin/reviews");

    return {
      ok: true,
      reportId: created.id,
    };
  } catch (error) {
    return handleActionError(error, "reportCompanyReviewAction");
  }
}
