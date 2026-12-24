import { timingSafeEqual } from "node:crypto";
import { and, isNotNull, lte } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { companyReviews } from "@/db/schema";
import { expireTimedBansAndSanctions } from "@/features/admin/sanctions-service";
import { dispatchDueJobAlerts } from "@/features/candidate/engagement/service";
import { dispatchRetentionReminders } from "@/features/notifications/retention-reminders";
import {
  purgeExpiredAiAnalysisCache,
  purgeExpiredRejectedCvs,
} from "@/features/pdpl/purge-service";
import {
  autoCloseExpiredJobs,
  recomputeCompanyTrustMetrics,
  refreshSkillJobCounts,
} from "@/features/trust-metrics/service";
import { getServerEnv } from "@/lib/env";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function isValidCronBearer(authHeader: string | null, expectedSecret: string): boolean {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return false;
  }

  const provided = authHeader.slice("Bearer ".length).trim();
  const expectedBuf = Buffer.from(expectedSecret, "utf8");
  const providedBuf = Buffer.from(provided, "utf8");

  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }

  return timingSafeEqual(expectedBuf, providedBuf);
}

async function handleDailyCron(request: Request): Promise<NextResponse> {
  const env = getServerEnv();
  const cronSecret = env.CRON_SECRET;

  if (!cronSecret) {
    if (env.NODE_ENV === "production") {
      logger.error("Daily cron invoked in production without CRON_SECRET configured");
      return NextResponse.json(
        { ok: false, error: "CRON_SECRET is not configured" },
        { status: 503 }
      );
    }
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const authHeader = request.headers.get("authorization");
  if (!isValidCronBearer(authHeader, cronSecret)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const now = new Date();

  try {
    // Run sequentially and await every DB side effect before responding on Vercel Serverless.
    // PDPL 30-day purge runs BEFORE job alert email dispatch so legal retention compliance
    // is never starved by email I/O or timeouts.
    const expiredJobs = await autoCloseExpiredJobs(now);
    const trustMetrics = await recomputeCompanyTrustMetrics({ now });
    const skillCounts = await refreshSkillJobCounts(now);
    const pdplPurge = await purgeExpiredRejectedCvs(now);
    const aiCachePurge = await purgeExpiredAiAnalysisCache(now);
    const clearedReviews = await db
      .update(companyReviews)
      .set({ editableUntil: null })
      .where(and(isNotNull(companyReviews.editableUntil), lte(companyReviews.editableUntil, now)))
      .returning({ id: companyReviews.id });
    const clearedReviewEditWindows = clearedReviews.length;
    const expiredSanctions = await expireTimedBansAndSanctions(now);
    const jobAlerts = await dispatchDueJobAlerts(now);
    const retentionReminders = await dispatchRetentionReminders(now);

    logger.info(
      {
        closedJobs: expiredJobs.closedCount,
        trustMetricsUpdated: trustMetrics.updatedCount,
        trustMetricsSkippedZeroApps: trustMetrics.skippedZeroAppsCount,
        skillCountsUpdated: skillCounts.updatedSkillsCount,
        expiredTimedBansCount: expiredSanctions.expiredBansCount,
        expiredSanctionsCount: expiredSanctions.expiredSanctionsCount,
        jobAlertsSent: jobAlerts.sentCount,
        jobAlertsChecked: jobAlerts.checkedCount,
        retentionExpiringJobsNotified: retentionReminders.expiringJobsNotified,
        retentionUnreviewedAppsNotified: retentionReminders.unreviewedAppsNotified,
        retentionSavedJobsNotified: retentionReminders.savedJobsNotified,
        pdplPurgeScanned: pdplPurge.scannedCount,
        pdplPurgePurged: pdplPurge.purgedCount,
        pdplPurgeStorageDeleted: pdplPurge.storageDeletedCount,
        pdplPurgeStorageFailed: pdplPurge.storageFailedCount,
        expiredAiCacheDeletedCount: aiCachePurge.deletedCount,
        clearedReviewEditWindows,
      },
      "Daily cron completed"
    );

    return NextResponse.json(
      {
        ok: true,
        ranAt: now.toISOString(),
        expiredJobs,
        trustMetrics,
        skillCounts,
        expiredSanctions,
        jobAlerts,
        retentionReminders,
        pdplPurge,
        expiredAiCacheDeletedCount: aiCachePurge.deletedCount,
        clearedReviewEditWindows,
      },
      { status: 200 }
    );
  } catch (error) {
    logger.error({ err: error }, "Daily cron failed");
    return NextResponse.json(
      { ok: false, error: "Daily cron execution failed" },
      { status: 500 }
    );
  }
}

export async function GET(request: Request): Promise<NextResponse> {
  return handleDailyCron(request);
}

export async function POST(request: Request): Promise<NextResponse> {
  return handleDailyCron(request);
}
