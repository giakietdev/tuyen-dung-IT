"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import type { AdminOpsResult } from "@/features/admin/ops-service";
import {
  moderateReview,
  rescanReviewAiSchema,
  rescanReviewWithAdminAi,
  type ModerateReviewInput,
  type ModerateReviewSuccessData,
  type RescanReviewAiInput,
  type RescanReviewAiSuccessData,
} from "@/features/admin/reviews-service";
import { AuthGuardError, requirePlatformAdmin } from "@/features/auth/guards";
import { extractRequestConsentMeta } from "@/lib/consent-context";
import { translate } from "@/lib/i18n";
import { getRequestLocale } from "@/lib/i18n-server";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";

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

function handleReviewActionError(
  error: unknown,
  actionName: string
): { ok: false; error: string; code: string; statusCode: number } {
  if (error instanceof AuthGuardError) {
    return {
      ok: false,
      error: error.message,
      code: error.code,
      statusCode: error.statusCode,
    };
  }
  logger.error({ err: error, actionName }, "Admin review moderation action failed");
  return {
    ok: false,
    error: "Không thể hoàn tất thao tác kiểm duyệt đánh giá lúc này. Vui lòng thử lại.",
    code: "INTERNAL_ERROR",
    statusCode: 500,
  };
}

export async function moderateReviewAction(
  input: ModerateReviewInput
): Promise<AdminOpsResult<ModerateReviewSuccessData>> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });
    const meta = extractRequestConsentMeta(reqHeaders);

    const result = await moderateReview({
      reviewId: input.reviewId,
      decision: input.decision,
      reason: input.reason,
      issueStrike: input.issueStrike,
      actorUserId: session.user.id,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });

    if (result.ok) {
      safeRevalidatePath("/admin");
      safeRevalidatePath("/admin/reviews");
      safeRevalidatePath("/admin/reports");
      safeRevalidatePath("/admin/audit-logs");
      safeRevalidatePath("/candidate/reviews");
      safeRevalidatePath("/companies");
      if (result.organizationSlug) {
        safeRevalidatePath(`/companies/${result.organizationSlug}`);
      }
    }

    return result;
  } catch (error) {
    return handleReviewActionError(error, "moderateReviewAction");
  }
}

export async function rescanReviewAiAction(
  input: RescanReviewAiInput
): Promise<AdminOpsResult<RescanReviewAiSuccessData>> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });

    const parsed = rescanReviewAiSchema.safeParse({ reviewId: input?.reviewId });
    if (!parsed.success) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        statusCode: 400,
        error: parsed.error.issues[0]?.message ?? "ID đánh giá không hợp lệ.",
      };
    }

    const rateLimit = await checkRateLimit("ai_admin_assist", `admin:${session.user.id}`);
    if (!rateLimit.allowed) {
      return {
        ok: false,
        code: "RATE_LIMITED",
        statusCode: 429,
        error: translate(await getRequestLocale(), "adminAi.rateLimitedError"),
      };
    }

    const meta = extractRequestConsentMeta(reqHeaders);
    const result = await rescanReviewWithAdminAi({
      reviewId: parsed.data.reviewId,
      actorUserId: session.user.id,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });

    if (result.ok) {
      safeRevalidatePath("/admin/reviews");
      safeRevalidatePath("/admin/audit-logs");
    }

    return result;
  } catch (error) {
    return handleReviewActionError(error, "rescanReviewAiAction");
  }
}
