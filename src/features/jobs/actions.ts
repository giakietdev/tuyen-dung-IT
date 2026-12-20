"use server";

import { and, eq, isNull } from "drizzle-orm";
import { headers } from "next/headers";
import { db } from "@/db";
import { jobs, reportsFeedbacks } from "@/db/schema";
import {
  AuthGuardError,
  UnauthorizedError,
  requireSession,
} from "@/features/auth/guards";
import { reportJobSchema, type ReportJobInput } from "@/features/jobs/schemas";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";
import { extractTrustedClientIp } from "@/lib/request-ip";

export type ReportJobResult =
  | { ok: true; reportId: string }
  | { ok: false; error: string };

async function resolveRequestHeaders(): Promise<Headers | undefined> {
  try {
    return await headers();
  } catch {
    return undefined;
  }
}

/**
 * Allows guests or signed-in users to report suspicious/scam jobs into `reports_feedbacks`.
 * Applies sliding-window rate limiting ("api") and awaits the DB insert before returning.
 */
export async function reportJobAction(input: ReportJobInput): Promise<ReportJobResult> {
  try {
    const parsed = reportJobSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Thông tin báo cáo không hợp lệ.",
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

    const clientIp = extractTrustedClientIp(reqHeaders);
    const rateLimitKey = reporterUserId
      ? `report-job:user:${reporterUserId}`
      : `report-job:guest:${clientIp ?? "anonymous"}`;

    const rateLimit = await checkRateLimit("api", rateLimitKey);
    if (!rateLimit.allowed) {
      return {
        ok: false,
        error: "Bạn gửi yêu cầu quá nhanh. Vui lòng thử lại sau ít phút.",
      };
    }

    const [targetJob] = await db
      .select({ id: jobs.id })
      .from(jobs)
      .where(and(eq(jobs.id, parsed.data.jobId), isNull(jobs.deletedAt)))
      .limit(1);

    if (!targetJob) {
      return {
        ok: false,
        error: "Không tìm thấy tin tuyển dụng cần báo cáo.",
      };
    }

    const [inserted] = await db
      .insert(reportsFeedbacks)
      .values({
        reporterUserId,
        reporterEmail: parsed.data.reporterEmail ?? sessionEmail,
        type: parsed.data.type,
        targetType: "job",
        targetId: targetJob.id,
        descriptionPlain: parsed.data.description,
        status: "open",
      })
      .returning({ id: reportsFeedbacks.id });

    if (!inserted) {
      return {
        ok: false,
        error: "Không thể lưu báo cáo lúc này. Vui lòng thử lại.",
      };
    }

    return { ok: true, reportId: inserted.id };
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
