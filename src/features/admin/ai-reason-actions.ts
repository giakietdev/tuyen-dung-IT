"use server";

import { headers } from "next/headers";
import { z } from "zod";
import {
  draftAdminModerationReason,
  isValidModerationReasonDecision,
} from "@/features/admin/ai-reason-drafter";
import {
  MODERATION_REASON_DRAFT_DECISIONS,
  MODERATION_REASON_DRAFT_TARGETS,
  type ModerationReasonDraftResult,
} from "@/features/admin/ai-types";
import { AuthGuardError, requirePlatformAdmin } from "@/features/auth/guards";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";

const draftAdminModerationReasonSchema = z.object({
  targetType: z.enum(MODERATION_REASON_DRAFT_TARGETS),
  targetId: z.uuid("ID mục tiêu không hợp lệ."),
  decision: z.enum(MODERATION_REASON_DRAFT_DECISIONS),
  adminHint: z.string().trim().max(300, "Gợi ý tối đa 300 ký tự.").optional(),
  forceRefresh: z.boolean().optional(),
});

export type DraftAdminModerationReasonInput = z.input<typeof draftAdminModerationReasonSchema>;

export type DraftAdminModerationReasonActionResult =
  | { ok: true; data: ModerationReasonDraftResult }
  | { ok: false; error: string; code?: string };

async function resolveRequestHeaders(): Promise<Headers | undefined> {
  try {
    return await headers();
  } catch {
    return undefined;
  }
}

export async function draftAdminModerationReasonAction(
  input: DraftAdminModerationReasonInput
): Promise<DraftAdminModerationReasonActionResult> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });

    const parsed = draftAdminModerationReasonSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Dữ liệu soạn lý do kiểm duyệt không hợp lệ.",
        code: "VALIDATION_ERROR",
      };
    }

    if (!isValidModerationReasonDecision(parsed.data.targetType, parsed.data.decision)) {
      return {
        ok: false,
        error: "Hành động kiểm duyệt không hợp lệ với loại mục tiêu này.",
        code: "INVALID_DECISION",
      };
    }

    const rateLimit = await checkRateLimit("ai_admin_assist", `admin:${session.user.id}`);
    if (!rateLimit.allowed) {
      return {
        ok: false,
        error: "Bạn đã vượt hạn mức trợ lý AI quản trị (40 lượt/giờ). Vui lòng thử lại sau.",
        code: "RATE_LIMITED",
      };
    }

    return await draftAdminModerationReason({
      targetType: parsed.data.targetType,
      targetId: parsed.data.targetId,
      decision: parsed.data.decision,
      adminHint: parsed.data.adminHint,
      forceRefresh: parsed.data.forceRefresh,
    });
  } catch (error) {
    if (error instanceof AuthGuardError) {
      return { ok: false, error: error.message, code: error.code };
    }
    logger.error({ err: error }, "draftAdminModerationReasonAction failed");
    return {
      ok: false,
      error: "Không thể soạn nháp lý do kiểm duyệt lúc này. Vui lòng thử lại.",
      code: "INTERNAL_ERROR",
    };
  }
}
