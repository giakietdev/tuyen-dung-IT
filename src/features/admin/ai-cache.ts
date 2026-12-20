import type { z } from "zod";
import { logger } from "@/lib/logger";
import { getRedisClient } from "@/lib/redis";

export type AdminAiCacheFeature = "report_triage" | "org_kyb" | "reason_draft";

const DEFAULT_TTL_SECONDS = 86_400; // 24 hours
const MAX_MEMORY_CACHE_ENTRIES = 500;

interface MemoryCacheEntry {
  value: unknown;
  expiresAt: number;
}

const memoryCache = new Map<string, MemoryCacheEntry>();

function buildAdminAiCacheKey(feature: AdminAiCacheFeature, hash: string): string {
  return `vnitjobs:ai:admin:${feature}:${hash}`;
}

function pruneMemoryCache(now: number): void {
  for (const [key, entry] of memoryCache.entries()) {
    if (entry.expiresAt <= now) {
      memoryCache.delete(key);
    }
  }
  while (memoryCache.size >= MAX_MEMORY_CACHE_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey === undefined) {
      break;
    }
    memoryCache.delete(oldestKey);
  }
}

function isDeterministicFallbackPayload(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    "source" in value &&
    (value as { source?: unknown }).source === "deterministic_fallback"
  );
}

/**
 * Reads an Admin AI cached payload from Upstash Redis (or bounded local Map fallback).
 * Safely handles both raw JSON strings and `@upstash/redis` auto-parsed objects via Zod `safeParse`.
 * Fails open on Redis connectivity errors so Admin UI never crashes if Upstash is degraded.
 */
export async function getAdminAiCache<T>(
  feature: AdminAiCacheFeature,
  hash: string,
  schema: z.ZodType<T>
): Promise<T | null> {
  const key = buildAdminAiCacheKey(feature, hash);
  const redis = getRedisClient();

  if (redis) {
    try {
      const raw = await redis.get<unknown>(key);
      if (raw === null || raw === undefined) {
        return null;
      }

      let candidate: unknown = raw;
      if (typeof raw === "string") {
        try {
          candidate = JSON.parse(raw);
        } catch {
          return null;
        }
      }

      const parsed = schema.safeParse(candidate);
      return parsed.success ? parsed.data : null;
    } catch (error) {
      logger.warn({ err: error, feature, key }, "Admin AI Redis cache read failed (fail-open)");
      return null;
    }
  }

  const entry = memoryCache.get(key);
  if (!entry) {
    return null;
  }
  if (entry.expiresAt <= Date.now()) {
    memoryCache.delete(key);
    return null;
  }

  const parsed = schema.safeParse(entry.value);
  if (!parsed.success) {
    memoryCache.delete(key);
    return null;
  }
  return parsed.data;
}

/**
 * Persists a validated Admin AI result in Upstash Redis (or bounded local Map fallback).
 * Callers MUST `await` this function before responding on Vercel Serverless.
 * Refuses to cache `deterministic_fallback` payloads to prevent poison-caching outages.
 */
export async function setAdminAiCache<T>(
  feature: AdminAiCacheFeature,
  hash: string,
  value: T,
  ttlSeconds = DEFAULT_TTL_SECONDS
): Promise<void> {
  if (isDeterministicFallbackPayload(value)) {
    return;
  }

  const boundedTtl = Math.max(60, Math.ceil(ttlSeconds));
  const key = buildAdminAiCacheKey(feature, hash);
  const redis = getRedisClient();

  if (redis) {
    try {
      await redis.set(key, JSON.stringify(value), { ex: boundedTtl });
    } catch (error) {
      logger.warn({ err: error, feature, key }, "Admin AI Redis cache write failed (fail-open)");
    }
    return;
  }

  const now = Date.now();
  if (memoryCache.size >= MAX_MEMORY_CACHE_ENTRIES) {
    pruneMemoryCache(now);
  }
  memoryCache.set(key, {
    value,
    expiresAt: now + boundedTtl * 1000,
  });
}

/**
 * Clears the local bounded in-memory Admin AI cache (for unit/integration tests).
 */
export function resetAdminAiMemoryCacheForTests(): void {
  memoryCache.clear();
}
