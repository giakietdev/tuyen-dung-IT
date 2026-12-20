"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { analyzeAdminReportTriage } from "@/features/admin/ai-report-triage";
import type { ReportTriageResult } from "@/features/admin/ai-types";
import { AuthGuardError, requirePlatformAdmin } from "@/features/auth/guards";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";

const analyzeReportTriageSchema = z.object({
  reportId: z.uuid("ID báo cáo không hợp lệ."),
  forceRefresh: z.boolean().optional(),
});

export type AnalyzeReportTriageInput = z.input<typeof analyzeReportTriageSchema>;

export type AnalyzeReportTriageActionResult =
  | { ok: true; data: ReportTriageResult }
  | { ok: false; error: string; code?: string };

async function resolveRequestHeaders(): Promise<Headers | undefined> {
  try {
    return await headers();
  } catch {
    return undefined;
  }
}

export async function analyzeReportTriageAction(
  input: AnalyzeReportTriageInput
): Promise<AnalyzeReportTriageActionResult> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });

    const parsed = analyzeReportTriageSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Dữ liệu phân tích báo cáo không hợp lệ.",
        code: "VALIDATION_ERROR",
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

    return await analyzeAdminReportTriage(parsed.data.reportId, {
      forceRefresh: parsed.data.forceRefresh,
    });
  } catch (error) {
    if (error instanceof AuthGuardError) {
      return { ok: false, error: error.message, code: error.code };
    }
    logger.error({ err: error }, "analyzeReportTriageAction failed");
    return {
      ok: false,
      error: "Không thể phân tích báo cáo bằng AI lúc này. Vui lòng thử lại.",
      code: "INTERNAL_ERROR",
    };
  }
}
