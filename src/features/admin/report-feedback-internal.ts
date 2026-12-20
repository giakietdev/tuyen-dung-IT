import { db } from "@/db";
import {
  reportsFeedbacks,
  type ReportFeedbackStatus,
  type ReportFeedbackType,
} from "@/db/schema";
import { checkRateLimit } from "@/lib/rate-limit";

export interface InsertReportFeedbackInput {
  type: ReportFeedbackType;
  title?: string | null;
  descriptionPlain: string;
  reporterEmail?: string | null;
  targetType?: string | null;
  targetId?: string | null;
}

export interface InsertReportFeedbackOptions {
  userId?: string | null;
  fallbackEmail?: string | null;
  clientKey?: string | null;
  now?: Date;
}

export type InsertReportFeedbackResult =
  | {
      ok: true;
      reportId: string;
      status: ReportFeedbackStatus;
      createdAt: Date;
    }
  | {
      ok: false;
      error: string;
      code: string;
      statusCode: number;
    };

/**
 * Internal shared helper for persisting `reports_feedbacks` records with
 * `contact_feedback` sliding-window rate limiting and plain-text storage contract.
 *
 * Kept decoupled from `ops-service.ts` so both public contact feedback and
 * authenticated/verified domain actions (e.g. `companies/actions.ts`) can invoke it
 * without circular imports or exposing internal target fields to public forms.
 */
export async function insertReportFeedbackRecord(
  input: InsertReportFeedbackInput,
  options: InsertReportFeedbackOptions = {}
): Promise<InsertReportFeedbackResult> {
  const userId = options.userId ?? null;
  const inputEmail = input.reporterEmail?.trim().toLowerCase() || null;
  const fallbackEmail = options.fallbackEmail?.trim().toLowerCase() || null;
  const effectiveEmail = inputEmail ?? fallbackEmail ?? null;

  if (!userId && !effectiveEmail) {
    return {
      ok: false,
      code: "EMAIL_REQUIRED",
      statusCode: 400,
      error: "Vui lòng nhập email liên hệ hoặc đăng nhập để gửi phản hồi.",
    };
  }

  const normalizedClientKey = options.clientKey?.trim() || null;
  const rateLimitKey = userId
    ? `user:${userId}`
    : `guest:${normalizedClientKey ?? effectiveEmail ?? "anonymous"}`;
  const limitResult = await checkRateLimit("contact_feedback", rateLimitKey);
  if (!limitResult.allowed) {
    return {
      ok: false,
      code: "RATE_LIMITED",
      statusCode: 429,
      error: "Bạn đã gửi quá nhiều phản hồi trong giờ qua. Vui lòng thử lại sau.",
    };
  }

  // Plain-text storage contract: store raw plain text, escape once at render time.
  const trimmedTitle = input.title?.trim() || null;
  const trimmedDescription = input.descriptionPlain.trim();
  const combinedDescription = trimmedTitle
    ? `[${trimmedTitle}]\n${trimmedDescription}`
    : trimmedDescription;

  const now = options.now ?? new Date();

  const [created] = await db
    .insert(reportsFeedbacks)
    .values({
      reporterUserId: userId,
      reporterEmail: effectiveEmail,
      type: input.type,
      targetType: input.targetType ?? null,
      targetId: input.targetId ?? null,
      descriptionPlain: combinedDescription,
      status: "open",
      createdAt: now,
    })
    .returning({
      id: reportsFeedbacks.id,
      status: reportsFeedbacks.status,
      createdAt: reportsFeedbacks.createdAt,
    });

  if (!created) {
    return {
      ok: false,
      code: "INSERT_FAILED",
      statusCode: 500,
      error: "Không thể lưu phản hồi lúc này. Vui lòng thử lại.",
    };
  }

  return {
    ok: true,
    reportId: created.id,
    status: created.status,
    createdAt: created.createdAt,
  };
}
