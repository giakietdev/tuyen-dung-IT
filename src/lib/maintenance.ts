import {
  MAINTENANCE_DEFAULT_RETRY_AFTER_SECONDS,
  MAINTENANCE_FETCH_TIMEOUT_MS,
  MAINTENANCE_RAM_CACHE_TTL_MS,
  MAINTENANCE_REDIS_KEY,
} from "@/lib/constants";

export interface MaintenanceModeState {
  enabled: boolean;
  messageVi: string | null;
  messageEn: string | null;
  estimatedEndAt: string | null;
  retryAfterSeconds: number;
}

export const DEFAULT_MAINTENANCE_STATE: Readonly<MaintenanceModeState> = Object.freeze({
  enabled: false,
  messageVi: null,
  messageEn: null,
  estimatedEndAt: null,
  retryAfterSeconds: MAINTENANCE_DEFAULT_RETRY_AFTER_SECONDS,
});

interface MaintenanceRamCacheEntry {
  state: MaintenanceModeState;
  expiresAt: number;
}

const globalForMaintenance = globalThis as typeof globalThis & {
  __vnitjobsMaintenanceCache?: MaintenanceRamCacheEntry;
};

const MAX_MESSAGE_CHARS = 500;
const MIN_RETRY_AFTER_SECONDS = 30;
const MAX_RETRY_AFTER_SECONDS = 86_400;

function cloneDefaultState(): MaintenanceModeState {
  return {
    enabled: DEFAULT_MAINTENANCE_STATE.enabled,
    messageVi: DEFAULT_MAINTENANCE_STATE.messageVi,
    messageEn: DEFAULT_MAINTENANCE_STATE.messageEn,
    estimatedEndAt: DEFAULT_MAINTENANCE_STATE.estimatedEndAt,
    retryAfterSeconds: DEFAULT_MAINTENANCE_STATE.retryAfterSeconds,
  };
}

function normalizeOptionalMessage(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  return trimmed.slice(0, MAX_MESSAGE_CHARS);
}

function normalizeOptionalIsoDate(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString();
}

function normalizeRetryAfterSeconds(value: unknown): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) {
    return MAINTENANCE_DEFAULT_RETRY_AFTER_SECONDS;
  }
  const rounded = Math.round(numeric);
  if (rounded < MIN_RETRY_AFTER_SECONDS) {
    return MIN_RETRY_AFTER_SECONDS;
  }
  if (rounded > MAX_RETRY_AFTER_SECONDS) {
    return MAX_RETRY_AFTER_SECONDS;
  }
  return rounded;
}

/**
 * Parses a raw `platform_settings` value or Redis JSON payload into a safe `MaintenanceModeState`.
 * Always fails open (`enabled: false`) on null, invalid JSON, or malformed payloads.
 */
export function parseMaintenanceSettingValue(raw: unknown): MaintenanceModeState {
  let candidate: unknown = raw;
  if (typeof candidate === "string") {
    const trimmed = candidate.trim();
    if (!trimmed) {
      return cloneDefaultState();
    }
    try {
      candidate = JSON.parse(trimmed) as unknown;
    } catch {
      return cloneDefaultState();
    }
  }

  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    return cloneDefaultState();
  }

  const record = candidate as Record<string, unknown>;
  return {
    enabled: record.enabled === true,
    messageVi: normalizeOptionalMessage(record.messageVi),
    messageEn: normalizeOptionalMessage(record.messageEn),
    estimatedEndAt: normalizeOptionalIsoDate(record.estimatedEndAt),
    retryAfterSeconds: normalizeRetryAfterSeconds(record.retryAfterSeconds),
  };
}

/**
 * Updates the per-isolate RAM cache immediately (e.g., right after Superadmin toggles maintenance mode).
 */
export function setMaintenanceRamCache(
  state: MaintenanceModeState,
  nowMs: number = Date.now()
): void {
  globalForMaintenance.__vnitjobsMaintenanceCache = {
    state: parseMaintenanceSettingValue(state),
    expiresAt: nowMs + MAINTENANCE_RAM_CACHE_TTL_MS,
  };
}

/**
 * Clears the per-isolate RAM cache (for deterministic unit/integration tests).
 */
export function resetMaintenanceRamCacheForTests(): void {
  delete globalForMaintenance.__vnitjobsMaintenanceCache;
}

export interface GetMaintenanceStateOptions {
  fetchImpl?: typeof fetch;
  nowMs?: number;
  timeoutMs?: number;
  redisUrl?: string;
  redisToken?: string;
}

/**
 * Zero-DB, proxy/Edge-safe reader for Maintenance Mode.
 * Lookup chain:
 *   1. `globalThis.__vnitjobsMaintenanceCache` (10s TTL)
 *   2. Upstash Redis REST `GET /get/vnitjobs:maintenance` (`AbortSignal.timeout(800)`, `cache: "no-store"`)
 *   3. 100% FAIL-OPEN to `{ enabled: false, ... }` (cached for 10s to prevent retry storms during Redis outages).
 */
export async function getMaintenanceStateEdgeSafe(
  options?: GetMaintenanceStateOptions
): Promise<MaintenanceModeState> {
  const nowMs = options?.nowMs ?? Date.now();
  const cached = globalForMaintenance.__vnitjobsMaintenanceCache;
  if (cached && cached.expiresAt > nowMs) {
    return { ...cached.state };
  }

  const redisUrl = (options?.redisUrl ?? process.env.UPSTASH_REDIS_REST_URL ?? "").trim();
  const redisToken = (options?.redisToken ?? process.env.UPSTASH_REDIS_REST_TOKEN ?? "").trim();

  if (!redisUrl || !redisToken) {
    const fallback = cloneDefaultState();
    setMaintenanceRamCache(fallback, nowMs);
    return fallback;
  }

  const fetchFn = options?.fetchImpl ?? fetch;
  const timeoutMs = options?.timeoutMs ?? MAINTENANCE_FETCH_TIMEOUT_MS;
  const endpoint = `${redisUrl.replace(/\/+$/, "")}/get/${encodeURIComponent(MAINTENANCE_REDIS_KEY)}`;

  try {
    const response = await fetchFn(endpoint, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${redisToken}`,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      const fallback = cloneDefaultState();
      setMaintenanceRamCache(fallback, nowMs);
      return fallback;
    }

    const payload = (await response.json()) as { result?: unknown } | null;
    const state =
      payload && payload.result !== undefined && payload.result !== null
        ? parseMaintenanceSettingValue(payload.result)
        : cloneDefaultState();

    setMaintenanceRamCache(state, nowMs);
    return { ...state };
  } catch {
    // 100% FAIL-OPEN: Redis outages, timeouts, or malformed responses must never take the site down.
    const fallback = cloneDefaultState();
    setMaintenanceRamCache(fallback, nowMs);
    return fallback;
  }
}
