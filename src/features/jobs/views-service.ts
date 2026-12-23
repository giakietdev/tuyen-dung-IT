import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { activeJobWhere } from "@/db/queries/active-job-where";
import { jobDailyStats, jobs, organizations } from "@/db/schema";
import { JOB_VIEW_DEDUPE_TTL_SECONDS } from "@/lib/constants";
import { logger } from "@/lib/logger";
import { getRedisClient, MAX_MEMORY_ENTRIES, withRedisTimeout } from "@/lib/redis";

const AUTOMATED_BOT_UA_RE =
  /(?:bot|crawler|spider|headless|lighthouse|bingpreview|slurp|facebookexternalhit|whatsapp|telegrambot|curl|wget)/i;

const VN_DATE_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Ho_Chi_Minh",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const inMemoryViewDedupe = new Map<string, number>();

export type RecordPublicJobViewResult =
  | { ok: true; counted: true }
  | { ok: true; counted: false; reason: "bot" | "deduped" }
  | { ok: false; reason: "not_found" };

export interface RecordPublicJobViewParams {
  slug: string;
  ipHash: string;
  userAgent?: string | null;
  now?: Date;
}

/**
 * Returns true when User-Agent matches known crawlers, scrapers, or automated preview agents.
 */
export function isAutomatedBotUserAgent(ua: string | null | undefined): boolean {
  if (!ua) {
    return false;
  }
  const trimmed = ua.trim();
  if (!trimmed) {
    return false;
  }
  return AUTOMATED_BOT_UA_RE.test(trimmed);
}

/**
 * Formats a Date into canonical `YYYY-MM-DD` bucket in Vietnam timezone (`Asia/Ho_Chi_Minh`).
 */
export function getVnDateBucket(now: Date): string {
  const parts = VN_DATE_FORMATTER.formatToParts(now);
  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  const day = parts.find((p) => p.type === "day")?.value;
  if (year && month && day) {
    return `${year}-${month}-${day}`;
  }
  return now.toISOString().slice(0, 10);
}

function pruneExpiredMemoryEntries(nowMs: number): void {
  for (const [key, expiresAt] of inMemoryViewDedupe.entries()) {
    if (expiresAt <= nowMs) {
      inMemoryViewDedupe.delete(key);
    }
  }
}

function acquireInMemoryDedupeLock(key: string, ttlSeconds: number, nowMs: number): boolean {
  const existing = inMemoryViewDedupe.get(key);
  if (existing !== undefined && existing > nowMs) {
    return false;
  }

  if (existing !== undefined) {
    inMemoryViewDedupe.delete(key);
  } else if (inMemoryViewDedupe.size >= MAX_MEMORY_ENTRIES) {
    pruneExpiredMemoryEntries(nowMs);
    while (inMemoryViewDedupe.size >= MAX_MEMORY_ENTRIES) {
      const oldestKey = inMemoryViewDedupe.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      inMemoryViewDedupe.delete(oldestKey);
    }
  }

  inMemoryViewDedupe.set(key, nowMs + ttlSeconds * 1000);
  return true;
}

async function acquireJobViewDedupeLock(
  key: string,
  ttlSeconds: number,
  nowMs: number
): Promise<boolean> {
  const redis = getRedisClient();
  if (redis) {
    try {
      const result = await withRedisTimeout(
        redis.set(key, "1", { nx: true, ex: ttlSeconds }),
        "jobView.setnx"
      );
      return result === "OK";
    } catch (err) {
      logger.warn(
        { err },
        "Upstash Redis job view SETNX failed; falling back to bounded in-memory Map"
      );
    }
  }

  return acquireInMemoryDedupeLock(key, ttlSeconds, nowMs);
}

/**
 * Records a deduplicated public view for an active published job.
 * Enforces anti-F5 30-minute SETNX dedupe and sequentially increments `jobs.views_count`
 * and `job_daily_stats.views` inside a single DB transaction (PM-011).
 */
export async function recordPublicJobView(
  params: RecordPublicJobViewParams
): Promise<RecordPublicJobViewResult> {
  if (isAutomatedBotUserAgent(params.userAgent)) {
    return { ok: true, counted: false, reason: "bot" };
  }

  const now = params.now ?? new Date();

  const [job] = await db
    .select({ id: jobs.id })
    .from(jobs)
    .innerJoin(organizations, eq(jobs.organizationId, organizations.id))
    .where(and(eq(jobs.slug, params.slug), activeJobWhere(now)))
    .limit(1);

  if (!job) {
    return { ok: false, reason: "not_found" };
  }

  const dedupeKey = `vnitjobs:job_view:${job.id}:${params.ipHash}`;
  const acquired = await acquireJobViewDedupeLock(
    dedupeKey,
    JOB_VIEW_DEDUPE_TTL_SECONDS,
    now.getTime()
  );

  if (!acquired) {
    return { ok: true, counted: false, reason: "deduped" };
  }

  const statDate = getVnDateBucket(now);

  // Strictly sequential on `tx` (PM-011: never Promise.all on a single transaction client).
  await db.transaction(async (tx) => {
    await tx
      .update(jobs)
      .set({
        viewsCount: sql`${jobs.viewsCount} + 1`,
      })
      .where(eq(jobs.id, job.id));

    await tx
      .insert(jobDailyStats)
      .values({
        jobId: job.id,
        statDate,
        views: 1,
      })
      .onConflictDoUpdate({
        target: [jobDailyStats.jobId, jobDailyStats.statDate],
        set: {
          views: sql`${jobDailyStats.views} + 1`,
        },
      });
  });

  return { ok: true, counted: true };
}

/**
 * Clears the local in-memory job view dedupe map (for unit/integration tests).
 */
export function resetInMemoryJobViewDedupeStore(): void {
  inMemoryViewDedupe.clear();
}
