import type { OrgRole } from "@/db/schema/workspace";
import { REVIEW_HR_IP_TTL_SECONDS } from "@/lib/constants";
import { logger } from "@/lib/logger";
import { getRedisClient } from "@/lib/redis";

const HR_OFFICE_IP_KEY_PREFIX = "vnitjobs:hr_office_ip:";
const DEBOUNCE_WINDOW_MS = 5 * 60 * 1000;
const MAX_MEMORY_IP_BUCKETS = 5_000;
const MAX_DEBOUNCE_ENTRIES = 10_000;

const HR_OFFICE_TRACKED_ROLES: ReadonlySet<string> = new Set<OrgRole>([
  "owner",
  "company_admin",
  "recruiter",
]);

/**
 * In-process debounce map (`${ipHash}:${organizationId}` -> last write epoch ms)
 * to keep Upstash Redis write volume minimal across workspace page navigations.
 */
const recentRecordDebounce = new Map<string, number>();

/**
 * Bounded in-memory fallback store used when Upstash Redis is not configured (local dev/CI).
 * Structure: ipHash -> Map<organizationId, expiresAtMs>
 */
const inMemoryHrOfficeIps = new Map<string, Map<string, number>>();

export function isHrOfficeTrackedRole(role: string | null | undefined): boolean {
  if (!role) {
    return false;
  }
  return HR_OFFICE_TRACKED_ROLES.has(role);
}

function pruneDebounceMap(nowMs: number): void {
  const cutoff = nowMs - DEBOUNCE_WINDOW_MS;
  for (const [key, recordedAt] of recentRecordDebounce.entries()) {
    if (recordedAt <= cutoff) {
      recentRecordDebounce.delete(key);
    }
  }
}

function pruneMemoryIpMap(nowMs: number): void {
  for (const [ipHash, orgMap] of inMemoryHrOfficeIps.entries()) {
    for (const [orgId, expiresAt] of orgMap.entries()) {
      if (expiresAt <= nowMs) {
        orgMap.delete(orgId);
      }
    }
    if (orgMap.size === 0) {
      inMemoryHrOfficeIps.delete(ipHash);
    }
  }
}

function writeInMemoryHrIp(ipHash: string, organizationId: string, nowMs: number): void {
  if (inMemoryHrOfficeIps.size >= MAX_MEMORY_IP_BUCKETS && !inMemoryHrOfficeIps.has(ipHash)) {
    pruneMemoryIpMap(nowMs);
  }
  let orgMap = inMemoryHrOfficeIps.get(ipHash);
  if (!orgMap) {
    orgMap = new Map<string, number>();
    inMemoryHrOfficeIps.set(ipHash, orgMap);
  }
  orgMap.set(organizationId, nowMs + REVIEW_HR_IP_TTL_SECONDS * 1000);
}

export interface RecordWorkspaceHrIpOptions {
  now?: Date;
  skipDebounce?: boolean;
}

/**
 * Records an HR member's (`owner | company_admin | recruiter`) hashed client IP
 * against their workspace organization under `vnitjobs:hr_office_ip:<ipHash>` (TTL 14 days).
 *
 * Serverless invariant: ALWAYS awaited by callers (never fire-and-forget); uses a 5-minute
 * in-process debounce to protect Upstash Free quota and falls back cleanly in-memory locally.
 */
export async function recordWorkspaceHrIpHash(
  ipHash: string | null | undefined,
  organizationId: string,
  options?: RecordWorkspaceHrIpOptions
): Promise<boolean> {
  if (!ipHash || !organizationId) {
    return false;
  }

  const nowMs = (options?.now ?? new Date()).getTime();
  const debounceKey = `${ipHash}:${organizationId}`;
  const lastRecorded = recentRecordDebounce.get(debounceKey);

  if (!options?.skipDebounce && lastRecorded !== undefined && nowMs - lastRecorded < DEBOUNCE_WINDOW_MS) {
    return false;
  }

  if (recentRecordDebounce.size >= MAX_DEBOUNCE_ENTRIES) {
    pruneDebounceMap(nowMs);
  }

  const redis = getRedisClient();
  if (!redis) {
    writeInMemoryHrIp(ipHash, organizationId, nowMs);
    recentRecordDebounce.set(debounceKey, nowMs);
    return true;
  }

  const redisKey = `${HR_OFFICE_IP_KEY_PREFIX}${ipHash}`;
  try {
    await redis.sadd(redisKey, organizationId);
    await redis.expire(redisKey, REVIEW_HR_IP_TTL_SECONDS);
    recentRecordDebounce.set(debounceKey, nowMs);
    return true;
  } catch (error) {
    logger.warn(
      { err: error, organizationId },
      "Failed to record workspace HR office IP hash in Redis; falling back to in-memory store"
    );
    writeInMemoryHrIp(ipHash, organizationId, nowMs);
    return false;
  }
}

export interface CheckHrIpOverlapOptions {
  now?: Date;
}

/**
 * Returns `true` if `ipHash` has recently been used by HR (`owner | company_admin | recruiter`)
 * belonging to ANY organization other than `targetOrgId`.
 *
 * Used strictly as a soft quarantine signal (`competitor_hr_ip_overlap` -> `pending_moderation`),
 * never as a hard ban, to avoid false positives on shared CGNAT/coffee-shop networks.
 */
export async function hasCompetitorHrIpOverlap(
  ipHash: string | null | undefined,
  targetOrgId: string,
  options?: CheckHrIpOverlapOptions
): Promise<boolean> {
  if (!ipHash || !targetOrgId) {
    return false;
  }

  const nowMs = (options?.now ?? new Date()).getTime();
  const redis = getRedisClient();
  if (redis) {
    const redisKey = `${HR_OFFICE_IP_KEY_PREFIX}${ipHash}`;
    try {
      const associatedOrgIds = await redis.smembers<string[]>(redisKey);
      if (Array.isArray(associatedOrgIds) && associatedOrgIds.some((id) => id !== targetOrgId)) {
        return true;
      }
    } catch (error) {
      logger.warn(
        { err: error, targetOrgId },
        "Failed to inspect HR office IP overlap in Redis; checking in-memory fallback"
      );
    }
  }

  const orgMap = inMemoryHrOfficeIps.get(ipHash);
  if (!orgMap) {
    return false;
  }

  let hasOtherOrg = false;
  for (const [orgId, expiresAt] of orgMap.entries()) {
    if (expiresAt <= nowMs) {
      orgMap.delete(orgId);
      continue;
    }
    if (orgId !== targetOrgId) {
      hasOtherOrg = true;
    }
  }

  if (orgMap.size === 0) {
    inMemoryHrOfficeIps.delete(ipHash);
  }

  return hasOtherOrg;
}

/**
 * Clears in-memory HR office IP tracking and debounce caches (for automated tests).
 */
export function resetInMemoryHrOfficeIpStore(): void {
  inMemoryHrOfficeIps.clear();
  recentRecordDebounce.clear();
}
