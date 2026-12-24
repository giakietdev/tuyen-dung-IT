import { and, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { auditLogs, jobs, notifications, reportsFeedbacks, users } from "@/db/schema";
import { reportJobSchema, type ReportJobInput } from "@/features/jobs/schemas";
import {
  JOB_REPORT_ALERT_DEDUPE_SECONDS,
  JOB_REPORT_AUTO_ALERT_THRESHOLD,
} from "@/lib/constants";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";
import { getRedisClient, withRedisTimeout } from "@/lib/redis";

export type ReportJobResult =
  | { ok: true; reportId: string; thresholdAlertTriggered?: boolean }
  | { ok: false; error: string };

export interface SubmitJobReportContext {
  reporterUserId?: string | null;
  sessionEmail?: string | null;
  clientIp?: string | null;
  skipRateLimit?: boolean;
  now?: Date;
}

function buildJobReportAlertRedisKey(jobId: string): string {
  return `vnitjobs:alert:job_reports:${jobId}`;
}

async function claimJobReportSpikeAlertWindow(
  jobId: string,
  actionUrl: string,
  now: Date
): Promise<boolean> {
  const redis = getRedisClient();
  const dedupeKey = buildJobReportAlertRedisKey(jobId);

  if (redis) {
    try {
      const claimed = await withRedisTimeout(
        redis.set(dedupeKey, "1", {
          nx: true,
          ex: JOB_REPORT_ALERT_DEDUPE_SECONDS,
        }),
        "jobReportAlert.dedupe"
      );
      return claimed === "OK";
    } catch (err) {
      logger.warn({ err, jobId }, "Redis dedupe for job report alert failed; falling back to DB check");
    }
  }

  const windowStart = new Date(now.getTime() - JOB_REPORT_ALERT_DEDUPE_SECONDS * 1000);
  const [recentAlert] = await db
    .select({ id: notifications.id })
    .from(notifications)
    .where(
      and(
        eq(notifications.type, "admin_job_report_spike"),
        eq(notifications.actionUrl, actionUrl),
        gte(notifications.createdAt, windowStart)
      )
    )
    .limit(1);

  return !recentAlert;
}

async function maybeTriggerJobReportThresholdAlert(params: {
  jobId: string;
  jobTitle: string;
  organizationId: string;
  now: Date;
}): Promise<boolean> {
  const [distinctRow] = await db
    .select({
      distinctCount: sql<number>`count(distinct coalesce('u:' || ${reportsFeedbacks.reporterUserId}::text, 'e:' || lower(${reportsFeedbacks.reporterEmail})))::int`,
    })
    .from(reportsFeedbacks)
    .where(
      and(
        eq(reportsFeedbacks.targetType, "job"),
        eq(reportsFeedbacks.targetId, params.jobId),
        inArray(reportsFeedbacks.status, ["open", "in_review"])
      )
    );

  const distinctCount = Number(distinctRow?.distinctCount ?? 0);
  if (distinctCount < JOB_REPORT_AUTO_ALERT_THRESHOLD) {
    return false;
  }

  const actionUrl = `/admin/reports?targetId=${params.jobId}`;
  const shouldAlert = await claimJobReportSpikeAlertWindow(params.jobId, actionUrl, params.now);
  if (!shouldAlert) {
    return false;
  }

  // NEVER change `jobs.status` here — prevents mass-report DoS weaponization.
  const activeAdmins = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        inArray(users.platformRole, ["admin", "superadmin"]),
        isNull(users.deletedAt),
        isNull(users.bannedAt)
      )
    );

  if (activeAdmins.length > 0) {
    await db.insert(notifications).values(
      activeAdmins.map((admin) => ({
        userId: admin.id,
        type: "admin_job_report_spike",
        title: "Cảnh báo: Tin tuyển dụng nhận nhiều báo cáo",
        bodyPlain: `Tin tuyển dụng "${params.jobTitle}" đã nhận báo cáo từ ${distinctCount} người dùng khác nhau. Tin vẫn giữ nguyên trạng thái hiển thị — vui lòng kiểm tra sớm.`,
        actionUrl,
        payloadJson: {
          jobId: params.jobId,
          distinctReporters: distinctCount,
          threshold: JOB_REPORT_AUTO_ALERT_THRESHOLD,
        },
        createdAt: params.now,
      }))
    );
  }

  await db.insert(auditLogs).values({
    actorUserId: null,
    organizationId: params.organizationId,
    action: "system.job.report_threshold_alerted",
    targetType: "job",
    targetId: params.jobId,
    metadataJson: {
      distinctReporters: distinctCount,
      threshold: JOB_REPORT_AUTO_ALERT_THRESHOLD,
      notifiedAdminCount: activeAdmins.length,
    },
    createdAt: params.now,
  });

  return true;
}

/**
 * Persists a job report into `reports_feedbacks`, deduplicates open reports per reporter/job,
 * and triggers a 24h-deduped admin spike alert when distinct reporters reach >= 3
 * (WITHOUT ever auto-hiding the job).
 */
export async function submitJobReport(
  input: ReportJobInput,
  context: SubmitJobReportContext = {}
): Promise<ReportJobResult> {
  const parsed = reportJobSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Thông tin báo cáo không hợp lệ.",
    };
  }

  const now = context.now ?? new Date();
  const reporterUserId = context.reporterUserId ?? null;
  const sessionEmail = context.sessionEmail ?? null;

  if (!context.skipRateLimit) {
    const rateLimitKey = reporterUserId
      ? `report-job:user:${reporterUserId}`
      : `report-job:guest:${context.clientIp ?? "anonymous"}`;

    const rateLimit = await checkRateLimit("job_report", rateLimitKey);
    if (!rateLimit.allowed) {
      return {
        ok: false,
        error: "Bạn gửi yêu cầu quá nhanh. Vui lòng thử lại sau ít phút.",
      };
    }
  }

  const [targetJob] = await db
    .select({
      id: jobs.id,
      title: jobs.title,
      organizationId: jobs.organizationId,
    })
    .from(jobs)
    .where(and(eq(jobs.id, parsed.data.jobId), isNull(jobs.deletedAt)))
    .limit(1);

  if (!targetJob) {
    return {
      ok: false,
      error: "Không tìm thấy tin tuyển dụng cần báo cáo.",
    };
  }

  const effectiveReporterEmail = parsed.data.reporterEmail ?? sessionEmail;
  const normalizedReporterEmail = effectiveReporterEmail?.trim().toLowerCase() || null;

  const dedupPredicates = [];
  if (reporterUserId) {
    dedupPredicates.push(eq(reportsFeedbacks.reporterUserId, reporterUserId));
  }
  if (normalizedReporterEmail) {
    dedupPredicates.push(sql`lower(${reportsFeedbacks.reporterEmail}) = ${normalizedReporterEmail}`);
  }

  if (dedupPredicates.length > 0) {
    const reporterMatch =
      dedupPredicates.length === 1 ? dedupPredicates[0]! : or(...dedupPredicates)!;

    const [existingOpen] = await db
      .select({ id: reportsFeedbacks.id })
      .from(reportsFeedbacks)
      .where(
        and(
          eq(reportsFeedbacks.targetType, "job"),
          eq(reportsFeedbacks.targetId, targetJob.id),
          inArray(reportsFeedbacks.status, ["open", "in_review"]),
          reporterMatch
        )
      )
      .limit(1);

    if (existingOpen) {
      return {
        ok: false,
        error:
          "Bạn đã gửi báo cáo đang chờ xử lý cho tin tuyển dụng này. Đội ngũ quản trị đang rà soát.",
      };
    }
  }

  const [inserted] = await db
    .insert(reportsFeedbacks)
    .values({
      reporterUserId,
      reporterEmail: effectiveReporterEmail,
      type: parsed.data.type,
      targetType: "job",
      targetId: targetJob.id,
      descriptionPlain: parsed.data.description,
      status: "open",
      createdAt: now,
    })
    .returning({ id: reportsFeedbacks.id });

  if (!inserted) {
    return {
      ok: false,
      error: "Không thể lưu báo cáo lúc này. Vui lòng thử lại.",
    };
  }

  let thresholdAlertTriggered = false;
  try {
    thresholdAlertTriggered = await maybeTriggerJobReportThresholdAlert({
      jobId: targetJob.id,
      jobTitle: targetJob.title,
      organizationId: targetJob.organizationId,
      now,
    });
  } catch (err) {
    logger.warn({ err, jobId: targetJob.id }, "Job report spike alert check failed");
  }

  return { ok: true, reportId: inserted.id, thresholdAlertTriggered };
}
