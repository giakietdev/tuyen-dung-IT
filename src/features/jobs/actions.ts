"use server";

import { headers } from "next/headers";
import {
  AuthGuardError,
  UnauthorizedError,
  requireSession,
} from "@/features/auth/guards";
import { submitJobReport, type ReportJobResult } from "@/features/jobs/report-service";
import type { ReportJobInput } from "@/features/jobs/schemas";
import { verifyBotIdBasic } from "@/lib/botid";
import { logger } from "@/lib/logger";
import { extractTrustedClientIp } from "@/lib/request-ip";

export type { ReportJobResult };

async function resolveRequestHeaders(): Promise<Headers | undefined> {
  try {
    return await headers();
  } catch {
    return undefined;
  }
}

/**
 * Thin Server Action wrapper delegating job report persistence and 3-report auto-alerting
 * to `submitJobReport` in `report-service.ts`.
 */
export async function reportJobAction(input: ReportJobInput): Promise<ReportJobResult> {
  try {
    const botCheck = await verifyBotIdBasic("action:report_job");
    if (!botCheck.allowed) {
      return {
        ok: false,
        error:
          "Không thể xác minh phiên trình duyệt hợp lệ. Vui lòng tải lại trang hoặc tắt tiện ích chặn script rồi thử lại.",
      };
    }

    const reqHeaders = await resolveRequestHeaders();
    let reporterUserId: string | null = null;
    let sessionEmail: string | null = null;

    if (reqHeaders) {
      try {
        const session = await requireSession({ headers: reqHeaders });
        reporterUserId = session.user.id;
        sessionEmail = session.user.email;
      } catch (authError) {
        if (!(authError instanceof UnauthorizedError)) {
          throw authError;
        }
      }
    }

    return await submitJobReport(input, {
      reporterUserId,
      sessionEmail,
      clientIp: extractTrustedClientIp(reqHeaders),
    });
  } catch (error) {
    if (error instanceof AuthGuardError) {
      return { ok: false, error: error.message };
    }
    logger.error({ err: error }, "reportJobAction failed");
    return {
      ok: false,
      error: "Đã xảy ra lỗi khi gửi báo cáo. Vui lòng thử lại sau.",
    };
  }
}
