import { Ratelimit } from "@upstash/ratelimit";
import type { Redis } from "@upstash/redis";
import {
  APPLY_LIMIT_HIGH_24H,
  APPLY_LIMIT_HIGH_7D,
  APPLY_LIMIT_LOW_24H,
} from "@/lib/constants";
import { logger } from "@/lib/logger";
import { getRedisClient, withRedisTimeout } from "@/lib/redis";

export type RateLimitBucket =
  | "auth"
  | "api"
  | "apply_verified"
  | "apply_new"
  | "apply_high_24h"
  | "apply_high_7d"
  | "apply_low_24h"
  | "ai_fit"
  | "cv_upload"
  | "org_logo_upload"
  | "job_alert"
  | "ats_chat"
  | "ats_export"
  | "ai_screening"
  | "ai_jd"
  | "ai_copilot"
  | "ai_cv_autofill"
  | "ai_interview_prep"
  | "ai_hr_drafter"
  | "public_agent"
  | "contact_feedback"
  | "data_export"
  | "review_submit"
  | "review_edit"
  | "review_vote"
  | "review_reply"
  | "review_report"
  | "ai_admin_assist"
  | "job_report"
  | "admin_user_ops"
  | "notifications_api"
  | "github_sync"
  | "job_view_ping"
  | "vietqr_lookup"
  | "admin_step_up"
  | "token_verify";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
}

interface BucketPolicy {
  limit: number;
  windowMs: number;
  upstashWindow: `${number} s` | `${number} h`;
}

const BUCKET_POLICIES: Record<RateLimitBucket, BucketPolicy> = {
  auth: { limit: 10, windowMs: 60_000, upstashWindow: "60 s" },
  api: { limit: 120, windowMs: 60_000, upstashWindow: "60 s" },
  apply_verified: { limit: 20, windowMs: 3_600_000, upstashWindow: "3600 s" },
  apply_new: { limit: 5, windowMs: 3_600_000, upstashWindow: "3600 s" },
  apply_high_24h: { limit: APPLY_LIMIT_HIGH_24H, windowMs: 86_400_000, upstashWindow: "86400 s" },
  apply_high_7d: { limit: APPLY_LIMIT_HIGH_7D, windowMs: 604_800_000, upstashWindow: "604800 s" },
  apply_low_24h: { limit: APPLY_LIMIT_LOW_24H, windowMs: 86_400_000, upstashWindow: "86400 s" },
  ai_fit: { limit: 20, windowMs: 3_600_000, upstashWindow: "3600 s" },
  cv_upload: { limit: 15, windowMs: 3_600_000, upstashWindow: "3600 s" },
  org_logo_upload: { limit: 20, windowMs: 3_600_000, upstashWindow: "3600 s" },
  job_alert: { limit: 10, windowMs: 3_600_000, upstashWindow: "3600 s" },
  ats_chat: { limit: 30, windowMs: 60_000, upstashWindow: "60 s" },
  ats_export: { limit: 10, windowMs: 3_600_000, upstashWindow: "3600 s" },
  ai_screening: { limit: 30, windowMs: 3_600_000, upstashWindow: "3600 s" },
  ai_jd: { limit: 20, windowMs: 3_600_000, upstashWindow: "3600 s" },
  ai_copilot: { limit: 30, windowMs: 3_600_000, upstashWindow: "3600 s" },
  ai_cv_autofill: { limit: 10, windowMs: 3_600_000, upstashWindow: "3600 s" },
  ai_interview_prep: { limit: 15, windowMs: 3_600_000, upstashWindow: "3600 s" },
  ai_hr_drafter: { limit: 30, windowMs: 3_600_000, upstashWindow: "3600 s" },
  public_agent: { limit: 60, windowMs: 60_000, upstashWindow: "60 s" },
  contact_feedback: { limit: 5, windowMs: 3_600_000, upstashWindow: "3600 s" },
  data_export: { limit: 5, windowMs: 3_600_000, upstashWindow: "1 h" },
  review_submit: { limit: 3, windowMs: 86_400_000, upstashWindow: "86400 s" },
  review_edit: { limit: 6, windowMs: 86_400_000, upstashWindow: "86400 s" },
  review_vote: { limit: 30, windowMs: 3_600_000, upstashWindow: "3600 s" },
  review_reply: { limit: 10, windowMs: 3_600_000, upstashWindow: "3600 s" },
  review_report: { limit: 10, windowMs: 86_400_000, upstashWindow: "86400 s" },
  ai_admin_assist: { limit: 40, windowMs: 3_600_000, upstashWindow: "3600 s" },
  job_report: { limit: 5, windowMs: 3_600_000, upstashWindow: "3600 s" },
  admin_user_ops: { limit: 30, windowMs: 3_600_000, upstashWindow: "3600 s" },
  notifications_api: { limit: 120, windowMs: 60_000, upstashWindow: "60 s" },
  github_sync: { limit: 10, windowMs: 3_600_000, upstashWindow: "3600 s" },
  job_view_ping: { limit: 120, windowMs: 60_000, upstashWindow: "60 s" },
  vietqr_lookup: { limit: 20, windowMs: 3_600_000, upstashWindow: "3600 s" },
  admin_step_up: { limit: 5, windowMs: 900_000, upstashWindow: "900 s" },
  token_verify: { limit: 20, windowMs: 60_000, upstashWindow: "60 s" },
};

export const MAX_RATE_LIMIT_ENTRIES = 10_000;

interface InMemoryWindowEntry {
  timestamps: number[];
  windowMs: number;
}

const inMemoryWindows = new Map<string, InMemoryWindowEntry>();
const upstashLimiters = new WeakMap<Redis, Map<RateLimitBucket, Ratelimit>>();

function getUpstashLimiter(redis: Redis, bucket: RateLimitBucket): Ratelimit {
  let byBucket = upstashLimiters.get(redis);
  if (!byBucket) {
    byBucket = new Map();
    upstashLimiters.set(redis, byBucket);
  }

  let limiter = byBucket.get(bucket);
  if (!limiter) {
    const policy = BUCKET_POLICIES[bucket];
    limiter = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(policy.limit, policy.upstashWindow),
      prefix: `vnitjobs:rl:${bucket}`,
    });
    byBucket.set(bucket, limiter);
  }

  return limiter;
}

function evictInMemoryWindowsIfFull(now: number): void {
  if (inMemoryWindows.size < MAX_RATE_LIMIT_ENTRIES) {
    return;
  }

  for (const [entryKey, entry] of inMemoryWindows.entries()) {
    const latestTs = entry.timestamps[entry.timestamps.length - 1];
    if (latestTs === undefined || latestTs <= now - entry.windowMs) {
      inMemoryWindows.delete(entryKey);
    }
  }

  while (inMemoryWindows.size >= MAX_RATE_LIMIT_ENTRIES) {
    const oldestKey = inMemoryWindows.keys().next().value;
    if (oldestKey === undefined) {
      break;
    }
    inMemoryWindows.delete(oldestKey);
  }
}

function checkInMemorySlidingWindow(
  bucket: RateLimitBucket,
  key: string
): RateLimitResult {
  const policy = BUCKET_POLICIES[bucket];
  const now = Date.now();
  const cutoff = now - policy.windowMs;
  const storeKey = `${bucket}:${key}`;

  const existing = inMemoryWindows.get(storeKey);
  const activeTimestamps = (existing?.timestamps ?? []).filter((ts) => ts > cutoff);

  if (activeTimestamps.length >= policy.limit) {
    if (existing) {
      inMemoryWindows.delete(storeKey);
    } else {
      evictInMemoryWindowsIfFull(now);
    }
    inMemoryWindows.set(storeKey, {
      timestamps: activeTimestamps,
      windowMs: policy.windowMs,
    });
    const oldest = activeTimestamps[0] ?? now;
    return {
      allowed: false,
      remaining: 0,
      resetAt: oldest + policy.windowMs,
    };
  }

  activeTimestamps.push(now);
  if (existing) {
    inMemoryWindows.delete(storeKey);
  } else {
    evictInMemoryWindowsIfFull(now);
  }
  inMemoryWindows.set(storeKey, {
    timestamps: activeTimestamps,
    windowMs: policy.windowMs,
  });

  const oldest = activeTimestamps[0] ?? now;
  return {
    allowed: true,
    remaining: Math.max(0, policy.limit - activeTimestamps.length),
    resetAt: oldest + policy.windowMs,
  };
}

/**
 * Checks and consumes 1 token from the sliding-window rate limiter.
 * Uses Upstash Ratelimit when Redis is configured with bounded timeout + fail-open
 * fallback to the bounded in-memory sliding window when Redis errors or lags.
 */
export async function checkRateLimit(
  bucket: RateLimitBucket,
  key: string
): Promise<RateLimitResult> {
  const redis = getRedisClient();
  if (!redis) {
    return checkInMemorySlidingWindow(bucket, key);
  }

  try {
    const limiter = getUpstashLimiter(redis, bucket);
    const result = await withRedisTimeout(limiter.limit(key), `rateLimit.${bucket}`);
    return {
      allowed: result.success,
      remaining: result.remaining,
      resetAt: result.reset,
    };
  } catch (err) {
    logger.warn(
      { err, bucket },
      "Upstash Ratelimit failed; failing open to bounded in-memory sliding window"
    );
    return checkInMemorySlidingWindow(bucket, key);
  }
}

/**
 * Clears the local in-memory rate limit state (for unit tests).
 */
export function resetInMemoryRateLimitStore(): void {
  inMemoryWindows.clear();
}

/**
 * Returns current in-memory rate limit map entry count (for unit tests).
 */
export function getInMemoryRateLimitStoreSize(): number {
  return inMemoryWindows.size;
}
