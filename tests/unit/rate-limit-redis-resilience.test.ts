// @vitest-environment node
import type { Redis } from "@upstash/redis";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isOriginAllowed } from "@/lib/csrf";
import { readBodyWithByteLimit } from "@/lib/http-body";
import {
  checkRateLimit,
  getInMemoryRateLimitStoreSize,
  MAX_RATE_LIMIT_ENTRIES,
  resetInMemoryRateLimitStore,
} from "@/lib/rate-limit";
import * as redisModule from "@/lib/redis";
import {
  createBetterAuthSecondaryStorage,
  MAX_MEMORY_ENTRIES,
  REDIS_OP_TIMEOUT_MS,
  withRedisTimeout,
} from "@/lib/redis";

describe("P2-06: Redis timeout, fail-open fallback, and bounded memory caps", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    resetInMemoryRateLimitStore();
  });

  it("withRedisTimeout resolves fast ops and rejects slow ops at the timeout threshold", async () => {
    vi.useFakeTimers();

    await expect(withRedisTimeout(Promise.resolve("ok"), "fast-op", 100)).resolves.toBe("ok");

    const neverResolves = new Promise<string>(() => {
      // intentionally pending
    });
    const timedOut = withRedisTimeout(neverResolves, "slow-op", REDIS_OP_TIMEOUT_MS);
    const expectation = expect(timedOut).rejects.toThrow(/Upstash Redis timeout after 2500ms/);

    await vi.advanceTimersByTimeAsync(REDIS_OP_TIMEOUT_MS + 5);
    await expectation;
  });

  it("createBetterAuthSecondaryStorage fails open to bounded memoryStore on Upstash errors and timeouts", async () => {
    vi.useFakeTimers();

    const failingRedis = {
      get: vi.fn(async () => {
        throw new Error("Upstash quota exceeded");
      }),
      set: vi.fn(async () => {
        throw new Error("Upstash quota exceeded");
      }),
      del: vi.fn(async () => {
        throw new Error("Upstash quota exceeded");
      }),
    } as unknown as Redis;

    vi.spyOn(redisModule, "getRedisClient").mockReturnValue(failingRedis);

    const storage = createBetterAuthSecondaryStorage();

    await expect(storage.set("k:1", "val-1", 60)).resolves.toBeUndefined();
    await expect(storage.get("k:1")).resolves.toBe("val-1");
    await expect(storage.delete("k:1")).resolves.toBeUndefined();
    await expect(storage.get("k:1")).resolves.toBeNull();

    // Timeout simulation on Redis get
    const hangingRedis = {
      get: vi.fn(
        () =>
          new Promise<string | null>(() => {
            // never resolves
          })
      ),
      set: vi.fn(async () => {
        throw new Error("network down");
      }),
      del: vi.fn(async () => 1),
    } as unknown as Redis;
    vi.spyOn(redisModule, "getRedisClient").mockReturnValue(hangingRedis);

    await storage.set("k:timeout", "fallback-val", 60);
    const getPromise = storage.get("k:timeout");
    await vi.advanceTimersByTimeAsync(REDIS_OP_TIMEOUT_MS + 10);
    await expect(getPromise).resolves.toBe("fallback-val");
  });

  it("createBetterAuthSecondaryStorage evicts oldest entries once memoryStore hits MAX_MEMORY_ENTRIES", async () => {
    vi.spyOn(redisModule, "getRedisClient").mockReturnValue(null);
    const storage = createBetterAuthSecondaryStorage();

    const totalInserts = MAX_MEMORY_ENTRIES + 25;
    for (let i = 0; i < totalInserts; i += 1) {
      await storage.set(`mem:${i}`, `v:${i}`, 3600);
    }

    // Oldest entries must have been evicted while newest entries remain
    expect(await storage.get("mem:0")).toBeNull();
    expect(await storage.get("mem:24")).toBeNull();
    expect(await storage.get(`mem:${totalInserts - 1}`)).toBe(`v:${totalInserts - 1}`);
  });

  it("createBetterAuthSecondaryStorage normalizes Upstash auto-deserialized JSON back to string and supports sharedMemory", async () => {
    const autoParsedList = [{ token: "sess-tok-1", expiresAt: 1999999999999 }];
    const deserializingRedis = {
      get: vi.fn(async () => autoParsedList),
      set: vi.fn(async () => "OK"),
      del: vi.fn(async () => 1),
    } as unknown as Redis;

    const storage = createBetterAuthSecondaryStorage({ getClient: () => deserializingRedis });
    const raw = await storage.get("active-sessions-user-1");
    expect(deserializingRedis.get).toHaveBeenCalledWith("active-sessions-user-1");
    expect(typeof raw).toBe("string");
    expect(JSON.parse(raw ?? "[]")).toEqual(autoParsedList);

    // sharedMemory option shares fallback Map across instances (Next.js dev chunks)
    const writer = createBetterAuthSecondaryStorage({ sharedMemory: true, getClient: () => null });
    const reader = createBetterAuthSecondaryStorage({ sharedMemory: true, getClient: () => null });
    await writer.set("shared:session:1", JSON.stringify({ ok: true }), 60);
    expect(await reader.get("shared:session:1")).toBe(JSON.stringify({ ok: true }));
    await writer.delete("shared:session:1");
  });

  it("checkRateLimit fails open to in-memory sliding window when Upstash throws or times out", async () => {
    vi.useFakeTimers();

    // 1. Upstash Redis eval/evalsha throws -> fail-open to in-memory without throwing 500
    const throwingEval = vi.fn(async () => {
      throw new Error("Upstash 429 daily limit exceeded");
    });
    const failingRedis = {
      evalsha: throwingEval,
      eval: throwingEval,
    } as unknown as Redis;
    const getRedisSpy = vi.spyOn(redisModule, "getRedisClient").mockReturnValue(failingRedis);

    const resOnError = await checkRateLimit("auth", "fail-open-ip");
    expect(throwingEval).toHaveBeenCalled();
    expect(resOnError.allowed).toBe(true);
    expect(resOnError.remaining).toBe(9);

    // 2. Upstash Redis eval/evalsha hangs past 2500ms -> timeout + fail-open to in-memory
    const hangingEval = vi.fn(
      () =>
        new Promise(() => {
          // intentionally stalled
        })
    );
    const hangingRedis = {
      evalsha: hangingEval,
      eval: hangingEval,
    } as unknown as Redis;
    getRedisSpy.mockReturnValue(hangingRedis);

    const pendingRate = checkRateLimit("auth", "fail-open-ip");
    await vi.advanceTimersByTimeAsync(REDIS_OP_TIMEOUT_MS + 10);
    const resOnTimeout = await pendingRate;
    expect(hangingEval).toHaveBeenCalled();
    expect(resOnTimeout.allowed).toBe(true);
    expect(resOnTimeout.remaining).toBe(8);
  });

  it("caps inMemoryWindows at MAX_RATE_LIMIT_ENTRIES (10,000) by pruning expired and evicting oldest keys", async () => {
    vi.spyOn(redisModule, "getRedisClient").mockReturnValue(null);
    resetInMemoryRateLimitStore();

    const totalKeys = MAX_RATE_LIMIT_ENTRIES + 50;
    for (let i = 0; i < totalKeys; i += 1) {
      const result = await checkRateLimit("api", `ip-${i}`);
      expect(result.allowed).toBe(true);
    }

    expect(getInMemoryRateLimitStoreSize()).toBe(MAX_RATE_LIMIT_ENTRIES);
  });
});

describe("P2-08 & P2-13: SSOT CSRF isOriginAllowed and readBodyWithByteLimit", () => {
  it("isOriginAllowed allows same-origin preview URLs and APP_URL while blocking cross-site requests", () => {
    const previewReq = new NextRequest("https://vnitjobs-git-v2-preview.vercel.app/api/candidate/cvs", {
      method: "POST",
      headers: {
        origin: "https://vnitjobs-git-v2-preview.vercel.app",
        "sec-fetch-site": "same-origin",
      },
    });
    expect(isOriginAllowed(previewReq)).toBe(true);

    const mismatchedOriginReq = new NextRequest("https://vnitjobs.me/api/candidate/cvs", {
      method: "POST",
      headers: {
        origin: "https://evil-attacker.example",
      },
    });
    expect(isOriginAllowed(mismatchedOriginReq)).toBe(false);

    const crossSiteFetchReq = new NextRequest("https://vnitjobs.me/api/candidate/cvs", {
      method: "POST",
      headers: {
        "sec-fetch-site": "cross-site",
      },
    });
    expect(isOriginAllowed(crossSiteFetchReq)).toBe(false);
  });

  it("readBodyWithByteLimit enforces hard limit on both Content-Length and chunked streams", async () => {
    const smallReq = new Request("http://localhost:3000/api/ai/copilot", {
      method: "POST",
      body: JSON.stringify({ message: "hello" }),
    });
    const okRes = await readBodyWithByteLimit(smallReq, 128);
    expect(okRes).toEqual({ ok: true, text: JSON.stringify({ message: "hello" }) });

    // Oversized by Content-Length
    const declaredOversizeReq = new Request("http://localhost:3000/api/ai/copilot", {
      method: "POST",
      headers: { "content-length": "999999" },
      body: "{}",
    });
    expect(await readBodyWithByteLimit(declaredOversizeReq, 1024)).toEqual({ ok: false });

    // Oversized chunked stream without Content-Length
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(600).fill(97));
        controller.enqueue(new Uint8Array(600).fill(98));
        controller.close();
      },
    });
    const streamedOversizeReq = new Request("http://localhost:3000/api/ai/copilot", {
      method: "POST",
      body: stream,
      duplex: "half",
    } as RequestInit);
    expect(await readBodyWithByteLimit(streamedOversizeReq, 1024)).toEqual({ ok: false });
  });
});
