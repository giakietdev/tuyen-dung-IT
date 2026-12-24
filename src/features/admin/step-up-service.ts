import crypto from "node:crypto";
import type { Redis } from "@upstash/redis";
import { db } from "@/db";
import { auditLogs } from "@/db/schema";
import { AuthGuardError } from "@/features/auth/guards";
import { auth } from "@/lib/auth";
import {
  ADMIN_STEP_UP_TTL_SECONDS,
  ADMIN_STEP_UP_USED_CODE_TTL_SECONDS,
} from "@/lib/constants";
import { logger } from "@/lib/logger";
import { checkRateLimit, type RateLimitResult } from "@/lib/rate-limit";
import { getRedisClient, withRedisTimeout } from "@/lib/redis";

const STEP_UP_GRANT_PREFIX = "vnitjobs:admin:stepup";
const STEP_UP_USED_CODE_PREFIX = "vnitjobs:admin:stepup:used";
const MAX_STEP_UP_MEMORY_ENTRIES = 2_000;
const TOTP_CODE_RE = /^\d{6}$/;

export class AdminStepUpRequiredError extends AuthGuardError {
  constructor(
    message = "Cần xác thực lại mã 2FA (TOTP) trong 15 phút gần nhất để thực hiện thao tác rủi ro cao."
  ) {
    super(message, 403, "ADMIN_STEP_UP_REQUIRED");
  }
}

export interface AdminStepUpSessionLike {
  session: {
    id: string;
  };
  user: {
    id: string;
  };
}

export interface AdminStepUpStatus {
  verified: boolean;
  expiresAt: string | null;
  remainingSeconds: number;
}

export type VerifyAdminStepUpResult =
  | {
      ok: true;
      expiresAt: string;
      ttlSeconds: number;
    }
  | {
      ok: false;
      error: string;
      code: string;
      statusCode: number;
    };

export interface AdminStepUpStorageDeps {
  getRedisClientImpl?: () => Redis | null;
  now?: Date;
}

export interface VerifyAdminStepUpParams extends AdminStepUpStorageDeps {
  session: AdminStepUpSessionLike;
  code: string;
  headers?: Headers;
  ipHash?: string | null;
  userAgent?: string | null;
  verifyTotpImpl?: (args: { code: string; headers?: Headers }) => Promise<boolean>;
  checkRateLimitImpl?: (bucket: "admin_step_up", key: string) => Promise<RateLimitResult>;
  writeAuditLogImpl?: (entry: {
    actorUserId: string;
    sessionId: string;
    ipHash: string | null;
    userAgent: string | null;
    expiresAt: string;
  }) => Promise<void>;
}

interface MemoryGrantEntry {
  expiresAtMs: number;
  expiresAtIso: string;
}

interface StepUpMemoryStore {
  grants: Map<string, MemoryGrantEntry>;
  usedCodes: Map<string, number>;
}

const globalForStepUp = globalThis as typeof globalThis & {
  __vnitjobsAdminStepUpMemory?: StepUpMemoryStore;
};

function getStepUpMemoryStore(): StepUpMemoryStore {
  if (!globalForStepUp.__vnitjobsAdminStepUpMemory) {
    globalForStepUp.__vnitjobsAdminStepUpMemory = {
      grants: new Map<string, MemoryGrantEntry>(),
      usedCodes: new Map<string, number>(),
    };
  }
  return globalForStepUp.__vnitjobsAdminStepUpMemory;
}

function buildStepUpGrantKey(userId: string, sessionId: string): string {
  return `${STEP_UP_GRANT_PREFIX}:${userId}:${sessionId}`;
}

function buildStepUpUsedCodeKey(userId: string, code: string): string {
  const digest = crypto.createHash("sha256").update(code).digest("hex");
  return `${STEP_UP_USED_CODE_PREFIX}:${userId}:${digest}`;
}

function pruneMapIfFull<V>(
  map: Map<string, V>,
  isExpired: (value: V) => boolean
): void {
  if (map.size < MAX_STEP_UP_MEMORY_ENTRIES) {
    return;
  }
  for (const [k, v] of map.entries()) {
    if (isExpired(v)) {
      map.delete(k);
    }
  }
  while (map.size >= MAX_STEP_UP_MEMORY_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) {
      break;
    }
    map.delete(oldestKey);
  }
}

function parseGrantExpiresAtMs(raw: unknown): { expiresAtMs: number; expiresAtIso: string } | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  let candidate: unknown = raw;
  if (typeof candidate === "string") {
    const trimmed = candidate.trim();
    if (!trimmed) {
      return null;
    }
    try {
      candidate = JSON.parse(trimmed) as unknown;
    } catch {
      const directDate = new Date(trimmed);
      if (!Number.isNaN(directDate.getTime())) {
        return { expiresAtMs: directDate.getTime(), expiresAtIso: directDate.toISOString() };
      }
      return null;
    }
  }
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    return null;
  }
  const expiresAtRaw = (candidate as { expiresAt?: unknown }).expiresAt;
  if (typeof expiresAtRaw !== "string") {
    return null;
  }
  const parsed = new Date(expiresAtRaw);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return { expiresAtMs: parsed.getTime(), expiresAtIso: parsed.toISOString() };
}

async function defaultVerifyTotp(args: { code: string; headers?: Headers }): Promise<boolean> {
  const response = await auth.api.verifyTOTP({
    body: {
      code: args.code,
      trustDevice: false,
    },
    headers: args.headers,
  });
  return Boolean(response);
}

async function defaultWriteStepUpAuditLog(entry: {
  actorUserId: string;
  sessionId: string;
  ipHash: string | null;
  userAgent: string | null;
  expiresAt: string;
}): Promise<void> {
  await db.insert(auditLogs).values({
    actorUserId: entry.actorUserId,
    action: "admin.security.step_up_verified",
    targetType: "admin_security",
    targetId: entry.actorUserId,
    ipHash: entry.ipHash,
    userAgent: entry.userAgent,
    metadataJson: {
      sessionId: entry.sessionId,
      expiresAt: entry.expiresAt,
      ttlSeconds: ADMIN_STEP_UP_TTL_SECONDS,
    },
  });
}

/**
 * Checks whether the current admin `(userId, sessionId)` holds a valid 15-minute step-up grant.
 * Strictly FAIL-CLOSED if Redis is configured and returns an error/timeout.
 */
export async function getAdminStepUpStatus(
  session: AdminStepUpSessionLike,
  deps?: AdminStepUpStorageDeps
): Promise<AdminStepUpStatus> {
  const nowMs = (deps?.now ?? new Date()).getTime();
  const grantKey = buildStepUpGrantKey(session.user.id, session.session.id);
  const redis = (deps?.getRedisClientImpl ?? getRedisClient)();

  if (redis !== null) {
    try {
      const raw = await withRedisTimeout(redis.get<unknown>(grantKey), "adminStepUp.status");
      const parsed = parseGrantExpiresAtMs(raw);
      if (!parsed || parsed.expiresAtMs <= nowMs) {
        return { verified: false, expiresAt: null, remainingSeconds: 0 };
      }
      return {
        verified: true,
        expiresAt: parsed.expiresAtIso,
        remainingSeconds: Math.max(1, Math.ceil((parsed.expiresAtMs - nowMs) / 1000)),
      };
    } catch (err) {
      logger.warn(
        { err, userId: session.user.id },
        "Admin step-up Redis lookup failed; failing closed"
      );
      return { verified: false, expiresAt: null, remainingSeconds: 0 };
    }
  }

  const store = getStepUpMemoryStore();
  const entry = store.grants.get(grantKey);
  if (!entry || entry.expiresAtMs <= nowMs) {
    store.grants.delete(grantKey);
    return { verified: false, expiresAt: null, remainingSeconds: 0 };
  }

  return {
    verified: true,
    expiresAt: entry.expiresAtIso,
    remainingSeconds: Math.max(1, Math.ceil((entry.expiresAtMs - nowMs) / 1000)),
  };
}

/**
 * Enforces an active 15-minute TOTP step-up grant bound to `(userId, sessionId)`.
 * Strictly FAIL-CLOSED when Redis is configured and errors/times out.
 */
export async function requireAdminStepUp(
  session: AdminStepUpSessionLike,
  deps?: AdminStepUpStorageDeps
): Promise<void> {
  const status = await getAdminStepUpStatus(session, deps);
  if (!status.verified) {
    throw new AdminStepUpRequiredError();
  }
}

/**
 * Verifies a 6-digit TOTP code for Admin Step-Up Re-Auth:
 * 1. Enforces `admin_step_up` rate limit (5 attempts / 15 min / userId).
 * 2. Blocks 90-second TOTP code replay per user (`vnitjobs:admin:stepup:used:<userId>:<sha256>`).
 * 3. Calls Better Auth `auth.api.verifyTOTP({ body: { code, trustDevice: false }, headers })`.
 * 4. Issues a session-bound 15-minute grant (`vnitjobs:admin:stepup:<userId>:<sessionId>`).
 *    Strictly FAIL-CLOSED if Upstash Redis is configured and errors (never falls back to RAM).
 * 5. Writes `audit_logs` (`admin.security.step_up_verified`).
 */
export async function verifyAdminStepUpTotp(
  params: VerifyAdminStepUpParams
): Promise<VerifyAdminStepUpResult> {
  const normalizedCode = params.code.trim();
  if (!TOTP_CODE_RE.test(normalizedCode)) {
    return {
      ok: false,
      error: "Mã xác thực 2FA phải gồm đúng 6 chữ số.",
      code: "INVALID_TOTP_FORMAT",
      statusCode: 400,
    };
  }

  const now = params.now ?? new Date();
  const nowMs = now.getTime();
  const checkRl = params.checkRateLimitImpl ?? checkRateLimit;
  const rl = await checkRl("admin_step_up", params.session.user.id);
  if (!rl.allowed) {
    return {
      ok: false,
      error: "Bạn đã nhập sai hoặc xác thực quá nhiều lần. Vui lòng thử lại sau 15 phút.",
      code: "RATE_LIMITED",
      statusCode: 429,
    };
  }

  const redis = (params.getRedisClientImpl ?? getRedisClient)();
  const usedKey = buildStepUpUsedCodeKey(params.session.user.id, normalizedCode);
  const grantKey = buildStepUpGrantKey(params.session.user.id, params.session.session.id);

  // Pre-check 90s replay lock before calling Better Auth verifyTOTP
  if (redis !== null) {
    try {
      const existingUsed = await withRedisTimeout(
        redis.get<unknown>(usedKey),
        "adminStepUp.replayPreCheck"
      );
      if (existingUsed !== null && existingUsed !== undefined) {
        return {
          ok: false,
          error: "Mã TOTP này vừa được sử dụng. Vui lòng đợi mã 6 số mới từ ứng dụng Authenticator.",
          code: "TOTP_REPLAYED",
          statusCode: 400,
        };
      }
    } catch (err) {
      logger.warn(
        { err, userId: params.session.user.id },
        "Admin step-up Redis replay pre-check failed; failing closed"
      );
      return {
        ok: false,
        error: "Dịch vụ xác thực bảo mật tạm thời không khả dụng. Vui lòng thử lại sau.",
        code: "STEP_UP_UNAVAILABLE",
        statusCode: 503,
      };
    }
  } else {
    const store = getStepUpMemoryStore();
    const usedUntil = store.usedCodes.get(usedKey);
    if (usedUntil !== undefined) {
      if (usedUntil > nowMs) {
        return {
          ok: false,
          error: "Mã TOTP này vừa được sử dụng. Vui lòng đợi mã 6 số mới từ ứng dụng Authenticator.",
          code: "TOTP_REPLAYED",
          statusCode: 400,
        };
      }
      store.usedCodes.delete(usedKey);
    }
  }

  // Verify TOTP with Better Auth (or injected verifier in unit tests)
  const verifyFn = params.verifyTotpImpl ?? defaultVerifyTotp;
  let verified = false;
  try {
    verified = await verifyFn({ code: normalizedCode, headers: params.headers });
  } catch (err) {
    logger.warn(
      { err, userId: params.session.user.id },
      "Admin step-up TOTP verification rejected"
    );
    verified = false;
  }

  if (!verified) {
    return {
      ok: false,
      error: "Mã xác thực 2FA không chính xác hoặc đã hết hạn. Vui lòng kiểm tra lại.",
      code: "INVALID_TOTP_CODE",
      statusCode: 400,
    };
  }

  const expiresAtMs = nowMs + ADMIN_STEP_UP_TTL_SECONDS * 1000;
  const expiresAtIso = new Date(expiresAtMs).toISOString();
  const grantPayload = JSON.stringify({
    verifiedAt: now.toISOString(),
    expiresAt: expiresAtIso,
  });

  if (redis !== null) {
    try {
      const replayClaim = await withRedisTimeout(
        redis.set(usedKey, "1", {
          nx: true,
          ex: ADMIN_STEP_UP_USED_CODE_TTL_SECONDS,
        }),
        "adminStepUp.claimReplay"
      );
      if (replayClaim !== "OK") {
        return {
          ok: false,
          error: "Mã TOTP này vừa được sử dụng. Vui lòng đợi mã 6 số mới từ ứng dụng Authenticator.",
          code: "TOTP_REPLAYED",
          statusCode: 400,
        };
      }

      await withRedisTimeout(
        redis.set(grantKey, grantPayload, { ex: ADMIN_STEP_UP_TTL_SECONDS }),
        "adminStepUp.setGrant"
      );
    } catch (err) {
      logger.warn(
        { err, userId: params.session.user.id },
        "Admin step-up Redis grant persistence failed; failing closed"
      );
      return {
        ok: false,
        error: "Không thể lưu trạng thái xác thực bảo mật lúc này. Vui lòng thử lại sau.",
        code: "STEP_UP_UNAVAILABLE",
        statusCode: 503,
      };
    }
  } else {
    const store = getStepUpMemoryStore();
    pruneMapIfFull(store.usedCodes, (exp) => exp <= nowMs);
    pruneMapIfFull(store.grants, (entry) => entry.expiresAtMs <= nowMs);
    store.usedCodes.set(usedKey, nowMs + ADMIN_STEP_UP_USED_CODE_TTL_SECONDS * 1000);
    store.grants.set(grantKey, { expiresAtMs, expiresAtIso });
  }

  const writeAudit = params.writeAuditLogImpl ?? defaultWriteStepUpAuditLog;
  await writeAudit({
    actorUserId: params.session.user.id,
    sessionId: params.session.session.id,
    ipHash: params.ipHash ?? null,
    userAgent: params.userAgent ?? null,
    expiresAt: expiresAtIso,
  });

  return {
    ok: true,
    expiresAt: expiresAtIso,
    ttlSeconds: ADMIN_STEP_UP_TTL_SECONDS,
  };
}

/**
 * Grants an in-memory step-up window for a test session (when Redis is not configured).
 */
export function grantAdminStepUpForTests(
  session: AdminStepUpSessionLike,
  ttlSeconds: number = ADMIN_STEP_UP_TTL_SECONDS,
  nowMs: number = Date.now()
): void {
  const store = getStepUpMemoryStore();
  const expiresAtMs = nowMs + ttlSeconds * 1000;
  store.grants.set(buildStepUpGrantKey(session.user.id, session.session.id), {
    expiresAtMs,
    expiresAtIso: new Date(expiresAtMs).toISOString(),
  });
}

/**
 * Clears in-memory step-up grants and replay locks between tests.
 */
export function resetAdminStepUpMemoryForTests(): void {
  const store = getStepUpMemoryStore();
  store.grants.clear();
  store.usedCodes.clear();
}
