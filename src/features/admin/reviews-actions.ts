"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import type { AdminOpsResult } from "@/features/admin/ops-service";
import {
  moderateReview,
  type ModerateReviewInput,
  type ModerateReviewSuccessData,
} from "@/features/admin/reviews-service";
import { AuthGuardError, requirePlatformAdmin } from "@/features/auth/guards";
import { extractRequestConsentMeta } from "@/lib/consent-context";
import { logger } from "@/lib/logger";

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
