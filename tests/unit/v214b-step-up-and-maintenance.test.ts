// @vitest-environment node
import type { Redis } from "@upstash/redis";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AdminStepUpRequiredError,
  getAdminStepUpStatus,
  grantAdminStepUpForTests,
  requireAdminStepUp,
  resetAdminStepUpMemoryForTests,
  verifyAdminStepUpTotp,
} from "@/features/admin/step-up-service";
import {
  MAINTENANCE_DEFAULT_RETRY_AFTER_SECONDS,
  MAINTENANCE_RAM_CACHE_TTL_MS,
} from "@/lib/constants";
import {
  getMaintenanceStateEdgeSafe,
  parseMaintenanceSettingValue,
  resetMaintenanceRamCacheForTests,
  setMaintenanceRamCache,
} from "@/lib/maintenance";
import { resetInMemoryRateLimitStore } from "@/lib/rate-limit";

function makeSession(userId: string, sessionId: string) {
  return {
    user: { id: userId },
    session: { id: sessionId },
  };
}

function createFailingRedisStub(): Redis {
  return {
    get: vi.fn(async () => {
      throw new Error("Upstash Redis ECONNREFUSED");
    }),
    set: vi.fn(async () => {
      throw new Error("Upstash Redis ECONNREFUSED");
    }),
  } as unknown as Redis;
}

function createInMemoryRedisStub() {
  const kv = new Map<string, string>();
  const stub = {
    get: vi.fn(async (key: string) => kv.get(key) ?? null),
    set: vi.fn(async (key: string, value: string, opts?: { nx?: boolean; ex?: number }) => {
      if (opts?.nx && kv.has(key)) {
        return null;
      }
      kv.set(key, value);
      return "OK";
    }),
  } as unknown as Redis;
  return { kv, stub };
}

beforeEach(() => {
  resetAdminStepUpMemoryForTests();
  resetInMemoryRateLimitStore();
  resetMaintenanceRamCacheForTests();
});

afterEach(() => {
  resetAdminStepUpMemoryForTests();
  resetInMemoryRateLimitStore();
  resetMaintenanceRamCacheForTests();
  vi.restoreAllMocks();
});

describe("v2.14-B Admin Step-Up Re-Auth (TOTP 15m, Replay Lock, Fail-Closed)", () => {
  it("rejects non-6-digit TOTP codes before hitting verifier or rate limiter", async () => {
    const verifyTotpImpl = vi.fn(async () => true);
    const checkRateLimitImpl = vi.fn(async () => ({
      allowed: true,
      remaining: 4,
      resetAt: Date.now() + 900_000,
    }));

    const result = await verifyAdminStepUpTotp({
      session: makeSession("admin-1", "sess-a"),
      code: "12ab56",
      verifyTotpImpl,
      checkRateLimitImpl,
      getRedisClientImpl: () => null,
      writeAuditLogImpl: vi.fn(async () => {}),
    });

    expect(result).toMatchObject({
      ok: false,
      code: "INVALID_TOTP_FORMAT",
      statusCode: 400,
    });
    expect(verifyTotpImpl).not.toHaveBeenCalled();
    expect(checkRateLimitImpl).not.toHaveBeenCalled();
  });

  it("enforces admin_step_up rate limit of 5 attempts per 15 minutes per user", async () => {
    const session = makeSession("admin-rl", "sess-rl");
    const writeAuditLogImpl = vi.fn(async () => {});

    for (let i = 1; i <= 5; i += 1) {
      const res = await verifyAdminStepUpTotp({
        session,
        code: String(100000 + i),
        verifyTotpImpl: async () => false,
        getRedisClientImpl: () => null,
        writeAuditLogImpl,
      });
      expect(res).toMatchObject({ ok: false, code: "INVALID_TOTP_CODE", statusCode: 400 });
    }

    const sixth = await verifyAdminStepUpTotp({
      session,
      code: "654321",
      verifyTotpImpl: async () => true,
      getRedisClientImpl: () => null,
      writeAuditLogImpl,
    });

    expect(sixth).toMatchObject({ ok: false, code: "RATE_LIMITED", statusCode: 429 });
    expect(writeAuditLogImpl).not.toHaveBeenCalled();
  });

  it("blocks TOTP code replay within 90s and binds grant strictly to (userId, sessionId)", async () => {
    const now = new Date("2026-06-20T10:00:00Z");
    const sessionA = makeSession("admin-iso", "sess-A");
    const sessionB = makeSession("admin-iso", "sess-B");
    const auditEntries: Array<{ actorUserId: string; sessionId: string }> = [];

    const first = await verifyAdminStepUpTotp({
      session: sessionA,
      code: "482910",
      now,
      verifyTotpImpl: async () => true,
      getRedisClientImpl: () => null,
      writeAuditLogImpl: async (entry) => {
        auditEntries.push({ actorUserId: entry.actorUserId, sessionId: entry.sessionId });
      },
    });

    expect(first).toMatchObject({ ok: true, ttlSeconds: 900 });
    expect(auditEntries).toEqual([{ actorUserId: "admin-iso", sessionId: "sess-A" }]);

    // Session A passes requireAdminStepUp & reports verified status
    await expect(
      requireAdminStepUp(sessionA, { getRedisClientImpl: () => null, now })
    ).resolves.toBeUndefined();
    const statusA = await getAdminStepUpStatus(sessionA, { getRedisClientImpl: () => null, now });
    expect(statusA.verified).toBe(true);
    expect(statusA.remainingSeconds).toBe(900);

    // Session B (different session for same admin user) MUST fail closed
    await expect(
      requireAdminStepUp(sessionB, { getRedisClientImpl: () => null, now })
    ).rejects.toBeInstanceOf(AdminStepUpRequiredError);
    const statusB = await getAdminStepUpStatus(sessionB, { getRedisClientImpl: () => null, now });
    expect(statusB.verified).toBe(false);

    // Replaying the same TOTP code within 90s is blocked
    const replayAttempt = await verifyAdminStepUpTotp({
      session: sessionB,
      code: "482910",
      now: new Date(now.getTime() + 45_000),
      verifyTotpImpl: async () => true,
      getRedisClientImpl: () => null,
      writeAuditLogImpl: vi.fn(async () => {}),
    });
    expect(replayAttempt).toMatchObject({
      ok: false,
      code: "TOTP_REPLAYED",
      statusCode: 400,
    });

    // After 91s replay window expires, the code can be accepted again
    const afterWindow = await verifyAdminStepUpTotp({
      session: sessionB,
      code: "482910",
      now: new Date(now.getTime() + 91_000),
      verifyTotpImpl: async () => true,
      getRedisClientImpl: () => null,
      writeAuditLogImpl: vi.fn(async () => {}),
    });
    expect(afterWindow).toMatchObject({ ok: true });
  });

  it("is strictly FAIL-CLOSED when Redis is configured and errors (never falls back to memory)", async () => {
    const session = makeSession("admin-redis", "sess-redis");
    const failingRedis = createFailingRedisStub();

    // Even if local RAM has a test grant, configured Redis failure MUST fail closed
    grantAdminStepUpForTests(session);

    await expect(
      requireAdminStepUp(session, { getRedisClientImpl: () => failingRedis })
    ).rejects.toBeInstanceOf(AdminStepUpRequiredError);

    const status = await getAdminStepUpStatus(session, {
      getRedisClientImpl: () => failingRedis,
    });
    expect(status).toEqual({ verified: false, expiresAt: null, remainingSeconds: 0 });

    const verifyRes = await verifyAdminStepUpTotp({
      session,
      code: "123456",
      verifyTotpImpl: async () => true,
      getRedisClientImpl: () => failingRedis,
      writeAuditLogImpl: vi.fn(async () => {}),
    });
    expect(verifyRes).toMatchObject({
      ok: false,
      code: "STEP_UP_UNAVAILABLE",
      statusCode: 503,
    });
  });

  it("persists grant & replay keys in Redis when available and blocks replay across calls", async () => {
    const { stub } = createInMemoryRedisStub();
    const session = makeSession("admin-upstash", "sess-upstash");
    const now = new Date("2026-06-20T12:00:00Z");

    const ok = await verifyAdminStepUpTotp({
      session,
      code: "777888",
      now,
      verifyTotpImpl: async () => true,
      getRedisClientImpl: () => stub,
      writeAuditLogImpl: vi.fn(async () => {}),
    });
    expect(ok).toMatchObject({ ok: true });

    await expect(
      requireAdminStepUp(session, { getRedisClientImpl: () => stub, now })
    ).resolves.toBeUndefined();

    const replay = await verifyAdminStepUpTotp({
      session,
      code: "777888",
      now,
      verifyTotpImpl: async () => true,
      getRedisClientImpl: () => stub,
      writeAuditLogImpl: vi.fn(async () => {}),
    });
    expect(replay).toMatchObject({ ok: false, code: "TOTP_REPLAYED", statusCode: 400 });
  });
});

describe("v2.14-B Maintenance Mode Edge-Safe Reader (10s RAM Cache, <=800ms Timeout, 100% Fail-Open)", () => {
  it("parses valid payloads safely and fails open on malformed JSON or invalid values", () => {
    expect(parseMaintenanceSettingValue(null)).toEqual({
      enabled: false,
      messageVi: null,
      messageEn: null,
      estimatedEndAt: null,
      retryAfterSeconds: MAINTENANCE_DEFAULT_RETRY_AFTER_SECONDS,
    });

    expect(parseMaintenanceSettingValue("{bad-json")).toEqual({
      enabled: false,
      messageVi: null,
      messageEn: null,
      estimatedEndAt: null,
      retryAfterSeconds: MAINTENANCE_DEFAULT_RETRY_AFTER_SECONDS,
    });

    expect(
      parseMaintenanceSettingValue(
        JSON.stringify({
          enabled: true,
          messageVi: "  Đang nâng cấp  ",
          messageEn: "Upgrading DB",
          estimatedEndAt: "2026-06-20T15:00:00.000Z",
          retryAfterSeconds: 600,
        })
      )
    ).toEqual({
      enabled: true,
      messageVi: "Đang nâng cấp",
      messageEn: "Upgrading DB",
      estimatedEndAt: "2026-06-20T15:00:00.000Z",
      retryAfterSeconds: 600,
    });

    // Clamps extreme retryAfterSeconds into [30, 86400]
    expect(parseMaintenanceSettingValue({ enabled: true, retryAfterSeconds: 5 }).retryAfterSeconds).toBe(
      30
    );
    expect(
      parseMaintenanceSettingValue({ enabled: true, retryAfterSeconds: 999_999 }).retryAfterSeconds
    ).toBe(86_400);
  });

  it("caches Upstash REST response in RAM for 10 seconds and refetches after TTL", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          result: JSON.stringify({
            enabled: true,
            messageVi: "Bảo trì định kỳ",
            messageEn: "Scheduled maintenance",
            estimatedEndAt: "2026-06-20T14:00:00.000Z",
            retryAfterSeconds: 420,
          }),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    const t0 = 1_700_000_000_000;
    const first = await getMaintenanceStateEdgeSafe({
      fetchImpl: fetchMock as unknown as typeof fetch,
      nowMs: t0,
      redisUrl: "https://example-redis.upstash.io",
      redisToken: "test-token",
    });
    expect(first.enabled).toBe(true);
    expect(first.retryAfterSeconds).toBe(420);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Within 10s TTL -> served from RAM cache with zero extra fetch calls
    const second = await getMaintenanceStateEdgeSafe({
      fetchImpl: fetchMock as unknown as typeof fetch,
      nowMs: t0 + MAINTENANCE_RAM_CACHE_TTL_MS - 1_000,
      redisUrl: "https://example-redis.upstash.io",
      redisToken: "test-token",
    });
    expect(second.enabled).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Past 10s TTL -> refetches from Upstash REST
    await getMaintenanceStateEdgeSafe({
      fetchImpl: fetchMock as unknown as typeof fetch,
      nowMs: t0 + MAINTENANCE_RAM_CACHE_TTL_MS + 1,
      redisUrl: "https://example-redis.upstash.io",
      redisToken: "test-token",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("aborts slow Upstash requests within <=800ms and 100% fails open", async () => {
    const start = Date.now();
    const hangingFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      return await new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        if (signal?.aborted) {
          reject(signal.reason ?? new Error("Aborted"));
          return;
        }
        signal?.addEventListener("abort", () => {
          reject(signal.reason ?? new Error("TimeoutError"));
        });
      });
    });

    const state = await getMaintenanceStateEdgeSafe({
      fetchImpl: hangingFetch as unknown as typeof fetch,
      redisUrl: "https://example-redis.upstash.io",
      redisToken: "test-token",
      timeoutMs: 120,
    });
    const elapsedMs = Date.now() - start;

    expect(state.enabled).toBe(false);
    expect(elapsedMs).toBeLessThan(800);
    expect(hangingFetch).toHaveBeenCalledTimes(1);
  });

  it("100% fails open on HTTP 500, network errors, and corrupted JSON payloads", async () => {
    const t0 = 1_700_000_050_000;

    // 1. HTTP 500
    const status500 = await getMaintenanceStateEdgeSafe({
      fetchImpl: (async () => new Response("Internal Server Error", { status: 500 })) as typeof fetch,
      nowMs: t0,
      redisUrl: "https://example-redis.upstash.io",
      redisToken: "test-token",
    });
    expect(status500.enabled).toBe(false);

    // 2. Network rejection
    resetMaintenanceRamCacheForTests();
    const networkErr = await getMaintenanceStateEdgeSafe({
      fetchImpl: (async () => {
        throw new Error("ECONNRESET");
      }) as typeof fetch,
      nowMs: t0,
      redisUrl: "https://example-redis.upstash.io",
      redisToken: "test-token",
    });
    expect(networkErr.enabled).toBe(false);

    // 3. Corrupted JSON body
    resetMaintenanceRamCacheForTests();
    const badJson = await getMaintenanceStateEdgeSafe({
      fetchImpl: (async () =>
        new Response("not-valid-json", { status: 200 })) as unknown as typeof fetch,
      nowMs: t0,
      redisUrl: "https://example-redis.upstash.io",
      redisToken: "test-token",
    });
    expect(badJson.enabled).toBe(false);
  });

  it("reflects immediate updates written via setMaintenanceRamCache", async () => {
    const t0 = 1_700_000_100_000;
    setMaintenanceRamCache(
      {
        enabled: true,
        messageVi: "Đang bảo trì khẩn cấp",
        messageEn: "Emergency maintenance",
        estimatedEndAt: null,
        retryAfterSeconds: 300,
      },
      t0
    );

    const fetchMock = vi.fn();
    const state = await getMaintenanceStateEdgeSafe({
      fetchImpl: fetchMock as unknown as typeof fetch,
      nowMs: t0 + 1_000,
      redisUrl: "https://example-redis.upstash.io",
      redisToken: "test-token",
    });
    expect(state.enabled).toBe(true);
    expect(state.messageVi).toBe("Đang bảo trì khẩn cấp");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
