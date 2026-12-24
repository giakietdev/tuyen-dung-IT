import { and, count, eq, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { auditLogs, jobs, platformSettings } from "@/db/schema";
import { updateTrustGraduationSchema } from "@/features/moderation/filter-rules-schemas";
import {
  DEFAULT_FIRST_N_JOBS_REQUIRE_REVIEW,
  MAX_FIRST_N_JOBS_REQUIRE_REVIEW,
  MODERATION_FILTER_CACHE_TTL_SECONDS,
} from "@/lib/constants";
import { logger } from "@/lib/logger";
import { getRedisClient, withRedisTimeout } from "@/lib/redis";

export const TRUST_GRADUATION_SETTING_KEY = "trust_graduation" as const;
export const TRUST_GRADUATION_REDIS_KEY = "vnitjobs:settings:trust_graduation" as const;

export type TrustGraduationTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

interface TrustGraduationRamCache {
  value: number;
  expiresAtMs: number;
}

const globalForTrustGraduation = globalThis as typeof globalThis & {
  __vnitjobsTrustGraduationCache?: TrustGraduationRamCache | null;
};

function parseFirstNJobsValue(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isInteger(raw)) {
    if (raw >= 0 && raw <= MAX_FIRST_N_JOBS_REQUIRE_REVIEW) {
      return raw;
    }
    return null;
  }

  let candidate: unknown = raw;
  if (typeof candidate === "string") {
    try {
      candidate = JSON.parse(candidate) as unknown;
    } catch {
      const numeric = Number(candidate);
      if (
        Number.isInteger(numeric) &&
        numeric >= 0 &&
        numeric <= MAX_FIRST_N_JOBS_REQUIRE_REVIEW
      ) {
        return numeric;
      }
      return null;
    }
  }

  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    return null;
  }

  const val = (candidate as { firstNJobsRequireReview?: unknown }).firstNJobsRequireReview;
  if (
    typeof val === "number" &&
    Number.isInteger(val) &&
    val >= 0 &&
    val <= MAX_FIRST_N_JOBS_REQUIRE_REVIEW
  ) {
    return val;
  }
  return null;
}

export async function invalidateTrustGraduationCache(): Promise<void> {
  globalForTrustGraduation.__vnitjobsTrustGraduationCache = null;
  const redis = getRedisClient();
  if (redis) {
    try {
      await withRedisTimeout(
        redis.del(TRUST_GRADUATION_REDIS_KEY),
        "trustGraduation.invalidate"
      );
    } catch (err) {
      logger.warn({ err }, "Failed to invalidate trust graduation Redis cache");
    }
  }
}

export function resetTrustGraduationCacheForTests(): void {
  globalForTrustGraduation.__vnitjobsTrustGraduationCache = null;
}

/**
 * Reads `trust_graduation.firstNJobsRequireReview` from `platform_settings`
 * with 10-minute Redis + RAM cache and fail-open default (`2`).
 */
export async function getFirstNJobsRequireReview(
  options: { bypassCache?: boolean } = {}
): Promise<number> {
  const nowMs = Date.now();
  if (!options.bypassCache) {
    const ram = globalForTrustGraduation.__vnitjobsTrustGraduationCache;
    if (ram && ram.expiresAtMs > nowMs) {
      return ram.value;
    }

    const redis = getRedisClient();
    if (redis) {
      try {
        const raw = await withRedisTimeout(
          redis.get<unknown>(TRUST_GRADUATION_REDIS_KEY),
          "trustGraduation.get"
        );
        const parsed = parseFirstNJobsValue(raw);
        if (parsed !== null) {
          globalForTrustGraduation.__vnitjobsTrustGraduationCache = {
            value: parsed,
            expiresAtMs: nowMs + MODERATION_FILTER_CACHE_TTL_SECONDS * 1000,
          };
          return parsed;
        }
      } catch (err) {
        logger.warn({ err }, "Failed to read trust graduation setting from Redis; reading DB");
      }
    }
  }

  try {
    const [row] = await db
      .select({ valueJson: platformSettings.valueJson })
      .from(platformSettings)
      .where(eq(platformSettings.key, TRUST_GRADUATION_SETTING_KEY))
      .limit(1);

    const resolved =
      parseFirstNJobsValue(row?.valueJson) ?? DEFAULT_FIRST_N_JOBS_REQUIRE_REVIEW;

    globalForTrustGraduation.__vnitjobsTrustGraduationCache = {
      value: resolved,
      expiresAtMs: nowMs + MODERATION_FILTER_CACHE_TTL_SECONDS * 1000,
    };

    const redis = getRedisClient();
    if (redis) {
      try {
        await withRedisTimeout(
          redis.set(
            TRUST_GRADUATION_REDIS_KEY,
            JSON.stringify({ firstNJobsRequireReview: resolved }),
            { ex: MODERATION_FILTER_CACHE_TTL_SECONDS }
          ),
          "trustGraduation.set"
        );
      } catch (err) {
        logger.warn({ err }, "Failed to cache trust graduation setting in Redis");
      }
    }

    return resolved;
  } catch (err) {
    logger.warn({ err }, "Failed to load trust graduation setting from DB; failing open to default");
    return DEFAULT_FIRST_N_JOBS_REQUIRE_REVIEW;
  }
}

export type UpdateTrustGraduationResult =
  | { ok: true; firstNJobsRequireReview: number }
  | { ok: false; error: string; code: string; statusCode: number };

/**
 * Updates `trust_graduation.firstNJobsRequireReview` (0..20), writes `audit_logs`,
 * and immediately invalidates Redis + RAM caches.
 */
export async function updateFirstNJobsRequireReview(params: {
  actorUserId: string;
  firstNJobsRequireReview: number;
  ipHash?: string | null;
  userAgent?: string | null;
}): Promise<UpdateTrustGraduationResult> {
  const parsed = updateTrustGraduationSchema.safeParse({
    firstNJobsRequireReview: params.firstNJobsRequireReview,
  });
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Giá trị ngưỡng kiểm duyệt không hợp lệ.",
      code: "VALIDATION_ERROR",
      statusCode: 400,
    };
  }

  const nextValue = parsed.data.firstNJobsRequireReview;
  const now = new Date();

  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ valueJson: platformSettings.valueJson })
      .from(platformSettings)
      .where(eq(platformSettings.key, TRUST_GRADUATION_SETTING_KEY))
      .for("update");

    const previousValue =
      parseFirstNJobsValue(existing?.valueJson) ?? DEFAULT_FIRST_N_JOBS_REQUIRE_REVIEW;

    await tx
      .insert(platformSettings)
      .values({
        key: TRUST_GRADUATION_SETTING_KEY,
        valueJson: { firstNJobsRequireReview: nextValue },
        updatedByUserId: params.actorUserId,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: {
          valueJson: { firstNJobsRequireReview: nextValue },
          updatedByUserId: params.actorUserId,
          updatedAt: now,
        },
      });

    await tx.insert(auditLogs).values({
      actorUserId: params.actorUserId,
      action: "admin.settings.trust_graduation_updated",
      targetType: "platform_setting",
      ipHash: params.ipHash ?? null,
      userAgent: params.userAgent ?? null,
      metadataJson: {
        key: TRUST_GRADUATION_SETTING_KEY,
        before: previousValue,
        after: nextValue,
      },
    });
  });

  await invalidateTrustGraduationCache();
  return { ok: true, firstNJobsRequireReview: nextValue };
}

/**
 * Counts graduated jobs of an organization:
 * `organization_id = orgId AND first_published_at IS NOT NULL AND deleted_at IS NULL
 *  AND status <> 'rejected_moderation' AND NOT (status = 'paused' AND paused_by_employer = false)`.
 */
export async function countOrgGraduatedJobs(
  tx: TrustGraduationTx | typeof db,
  organizationId: string
): Promise<number> {
  const [row] = await tx
    .select({ value: count() })
    .from(jobs)
    .where(
      and(
        eq(jobs.organizationId, organizationId),
        isNotNull(jobs.firstPublishedAt),
        isNull(jobs.deletedAt),
        ne(jobs.status, "rejected_moderation"),
        sql`NOT (${jobs.status} = 'paused' AND ${jobs.pausedByEmployer} = false)`
      )
    );

  return Number(row?.value ?? 0);
}
