"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { AuthGuardError, requireJobAccess } from "@/features/auth/guards";
import {
  getWorkspaceJobAnalytics,
  type WorkspaceJobAnalyticsResult,
} from "@/features/workspace/jobs/analytics-service";
import { WorkspaceJobServiceError } from "@/features/workspace/jobs/service";
import { logger } from "@/lib/logger";

const getWorkspaceJobAnalyticsInputSchema = z.object({
  orgSlug: z.string().trim().min(1, "Thiếu mã workspace.").max(100),
  jobId: z.uuid("Mã tin tuyển dụng không hợp lệ."),
  days: z.union([z.literal(7), z.literal(30)]).default(7),
});

export type GetWorkspaceJobAnalyticsInput = z.input<typeof getWorkspaceJobAnalyticsInputSchema>;

export type GetWorkspaceJobAnalyticsActionResult =
  | { ok: true; data: WorkspaceJobAnalyticsResult }
  | { ok: false; error: string; code?: string; statusCode?: number };

async function resolveRequestHeaders(): Promise<Headers | undefined> {
  try {
    return await headers();
  } catch {
    return undefined;
  }
}

export async function getWorkspaceJobAnalyticsAction(
  input: GetWorkspaceJobAnalyticsInput
): Promise<GetWorkspaceJobAnalyticsActionResult> {
  const parsed = getWorkspaceJobAnalyticsInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Tham số thống kê không hợp lệ.",
      code: "VALIDATION_ERROR",
      statusCode: 400,
    };
  }

  try {
    const reqHeaders = await resolveRequestHeaders();
    // requireJobAccess verifies both org membership (requireOrgMember) and hiring_manager job assignment
    const ctx = await requireJobAccess(parsed.data.orgSlug, parsed.data.jobId, {
      headers: reqHeaders,
    });
    const data = await getWorkspaceJobAnalytics({
      orgId: ctx.organization.id,
      jobId: ctx.job.id,
      days: parsed.data.days,
    });
    return { ok: true, data };
  } catch (error) {
    if (error instanceof AuthGuardError) {
      return {
        ok: false,
        error: error.message,
        code: error.code,
        statusCode: error.statusCode,
      };
    }
    if (error instanceof WorkspaceJobServiceError) {
      return {
        ok: false,
        error: error.message,
        code: error.code,
        statusCode: error.statusCode,
      };
    }
    logger.error({ err: error }, "getWorkspaceJobAnalyticsAction failed");
    return {
      ok: false,
      error: "Không thể tải dữ liệu thống kê lúc này. Vui lòng thử lại.",
      code: "INTERNAL_ERROR",
      statusCode: 500,
    };
  }
}
