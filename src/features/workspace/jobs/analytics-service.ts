import { and, count, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { applications, jobDailyStats, jobs } from "@/db/schema";
import { WorkspaceJobServiceError } from "@/features/workspace/jobs/service";

const VN_UTC_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export type JobAnalyticsDaysRange = 7 | 30;

export interface JobAnalyticsDailyPoint {
  date: string;
  views: number;
  applications: number;
}

export interface WorkspaceJobAnalyticsResult {
  jobId: string;
  title: string;
  days: JobAnalyticsDaysRange;
  series: JobAnalyticsDailyPoint[];
  totalViewsInRange: number;
  totalApplicationsInRange: number;
  conversionRatePct: number | null;
  lifetimeViews: number;
  lifetimeApplications: number;
  lifetimeConversionRatePct: number | null;
}

export interface GetWorkspaceJobAnalyticsParams {
  orgId: string;
  jobId: string;
  days: JobAnalyticsDaysRange;
  now?: Date;
}

function formatVnDate(date: Date): string {
  return new Date(date.getTime() + VN_UTC_OFFSET_MS).toISOString().slice(0, 10);
}

function buildVnDateRange(days: JobAnalyticsDaysRange, now: Date): string[] {
  const todayVnStr = formatVnDate(now);
  const todayMidnightUtcMs = Date.parse(`${todayVnStr}T00:00:00Z`);
  const dates: string[] = [];

  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const d = new Date(todayMidnightUtcMs - offset * DAY_MS);
    dates.push(d.toISOString().slice(0, 10));
  }

  return dates;
}

function computeConversionRatePct(views: number, apps: number): number | null {
  if (views <= 0) {
    return null;
  }
  return Math.round((apps / views) * 1000) / 10;
}

/**
 * Loads 7-day or 30-day daily views and applications series for a workspace job
 * in Asia/Ho_Chi_Minh calendar days, filling missing days with 0.
 */
export async function getWorkspaceJobAnalytics(
  params: GetWorkspaceJobAnalyticsParams
): Promise<WorkspaceJobAnalyticsResult> {
  const now = params.now ?? new Date();
  const [job] = await db
    .select({
      id: jobs.id,
      title: jobs.title,
      viewsCount: jobs.viewsCount,
    })
    .from(jobs)
    .where(
      and(
        eq(jobs.id, params.jobId),
        eq(jobs.organizationId, params.orgId),
        isNull(jobs.deletedAt)
      )
    )
    .limit(1);

  if (!job) {
    throw new WorkspaceJobServiceError(
      "Không tìm thấy tin tuyển dụng trong workspace này.",
      404,
      "JOB_NOT_FOUND"
    );
  }

  const dates = buildVnDateRange(params.days, now);
  const startDate = dates[0]!;
  const endDate = dates[dates.length - 1]!;
  const windowStartUtc = new Date(`${startDate}T00:00:00+07:00`);
  const windowEndUtc = new Date(`${endDate}T23:59:59.999+07:00`);

  const [lifetimeAppRow] = await db
    .select({ total: count() })
    .from(applications)
    .where(eq(applications.jobId, job.id));

  // Query 1: daily view counts from job_daily_stats
  const dailyViewsRows = await db
    .select({
      statDate: jobDailyStats.statDate,
      views: jobDailyStats.views,
    })
    .from(jobDailyStats)
    .where(
      and(
        eq(jobDailyStats.jobId, job.id),
        gte(jobDailyStats.statDate, startDate),
        lte(jobDailyStats.statDate, endDate)
      )
    );

  // Query 2: daily application counts grouped by Vietnam calendar day
  const vnDateExpr = sql<string>`to_char(${applications.createdAt} AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD')`;
  const dailyAppsRows = await db
    .select({
      statDate: vnDateExpr,
      total: count(),
    })
    .from(applications)
    .where(
      and(
        eq(applications.jobId, job.id),
        gte(applications.createdAt, windowStartUtc),
        lte(applications.createdAt, windowEndUtc)
      )
    )
    .groupBy(vnDateExpr);

  const viewsByDate = new Map(dailyViewsRows.map((row) => [row.statDate, row.views]));
  const appsByDate = new Map(dailyAppsRows.map((row) => [row.statDate, Number(row.total)]));

  let totalViewsInRange = 0;
  let totalApplicationsInRange = 0;

  const series: JobAnalyticsDailyPoint[] = dates.map((date) => {
    const views = viewsByDate.get(date) ?? 0;
    const apps = appsByDate.get(date) ?? 0;
    totalViewsInRange += views;
    totalApplicationsInRange += apps;
    return {
      date,
      views,
      applications: apps,
    };
  });

  const lifetimeViews = job.viewsCount;
  const lifetimeApplications = Number(lifetimeAppRow?.total ?? 0);

  return {
    jobId: job.id,
    title: job.title,
    days: params.days,
    series,
    totalViewsInRange,
    totalApplicationsInRange,
    conversionRatePct: computeConversionRatePct(totalViewsInRange, totalApplicationsInRange),
    lifetimeViews,
    lifetimeApplications,
    lifetimeConversionRatePct: computeConversionRatePct(lifetimeViews, lifetimeApplications),
  };
}
