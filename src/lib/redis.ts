import { Redis } from "@upstash/redis";
import { getServerEnv } from "@/lib/env";
import { logger } from "@/lib/logger";

export interface SecondaryStorage {
  get: (key: string) => Promise<string | null>;
  set: (key: string, value: string, ttl?: number) => Promise<void>;
  delete: (key: string) => Promise<void>;
}

interface MemoryEntry {
  value: string;
  expiresAt: number | null;
}

export const REDIS_OP_TIMEOUT_MS = 2_500;
export const MAX_MEMORY_ENTRIES = 10_000;

let cachedRedis: { url: string; token: string; client: Redis } | null = null;

/**
 * Races an Upstash Redis promise against a bounded timer (default 2,500ms)
 * and always clears the timer so serverless functions never hang or leak handles.
 */
export async function withRedisTimeout<T>(
  op: Promise<T>,
  label: string,
  timeoutMs: number = REDIS_OP_TIMEOUT_MS
): Promise<T> {
  // Prevent unhandledRejection if `op` rejects after timeout already settled the race
  void op.catch(() => undefined);

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Upstash Redis timeout after ${timeoutMs}ms (${label})`));
    }, timeoutMs);
  });

  try {
    return await Promise.race([op, timeoutPromise]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

/**
 * Returns a shared Upstash REST Redis client when configured, or null locally/in CI.
 */
export function getRedisClient(): Redis | null {
  const env = getServerEnv();
  const url = env.UPSTASH_REDIS_REST_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN;

  if (!url || !token) {
    return null;
  }

  if (cachedRedis && cachedRedis.url === url && cachedRedis.token === token) {
    return cachedRedis.client;
  }

  const client = new Redis({ url, token });
  cachedRedis = { url, token, client };
  return client;
}

export function getRedisMode(): "upstash" | "memory-fallback" {
  return getRedisClient() ? "upstash" : "memory-fallback";
}

function pruneExpiredEntries(store: Map<string, MemoryEntry>, now: number): void {
  for (const [entryKey, entry] of store.entries()) {
    if (entry.expiresAt !== null && entry.expiresAt <= now) {
      store.delete(entryKey);
    }
  }
}

function getMemoryEntry(store: Map<string, MemoryEntry>, key: string): string | null {
  const entry = store.get(key);
  if (!entry) {
    return null;
  }
  if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
    store.delete(key);
    return null;
  }
  return entry.value;
}

function setBoundedMemoryEntry(
  store: Map<string, MemoryEntry>,
  key: string,
  value: string,
  ttl?: number
): void {
  const now = Date.now();
  if (!store.has(key) && store.size >= MAX_MEMORY_ENTRIES) {
    pruneExpiredEntries(store, now);
    while (store.size >= MAX_MEMORY_ENTRIES) {
      const oldestKey = store.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      store.delete(oldestKey);
    }
  }
  const expiresAt = ttl !== undefined && ttl > 0 ? now + ttl * 1000 : null;
  if (store.has(key)) {
    store.delete(key);
  }
  store.set(key, { value, expiresAt });
}

const globalForSecondaryStorage = globalThis as typeof globalThis & {
  __vnitjobsBetterAuthSecondaryMemory?: Map<string, MemoryEntry>;
};

export function normalizeSecondaryStorageValue(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return typeof value === "string" ? value : JSON.stringify(value);
}

export interface SecondaryStorageOptions {
  /**
   * When true, shares the local fallback Map across module instances via `globalThis`
   * so Next.js dev Route Handlers and RSC chunks read the same in-memory sessions.
   */
  sharedMemory?: boolean;
  /** Optional dependency override for deterministic unit testing. */
  getClient?: () => Redis | null;
}

/**
 * Better Auth secondaryStorage adapter using Upstash Redis in production
 * with bounded timeout + fail-open fallback to a bounded in-memory TTL Map.
 */
export function createBetterAuthSecondaryStorage(
  options?: SecondaryStorageOptions
): SecondaryStorage {
  const resolveClient = options?.getClient ?? getRedisClient;
  const memoryStore = options?.sharedMemory
    ? (globalForSecondaryStorage.__vnitjobsBetterAuthSecondaryMemory ??
      (globalForSecondaryStorage.__vnitjobsBetterAuthSecondaryMemory = new Map<
        string,
        MemoryEntry
      >()))
    : new Map<string, MemoryEntry>();

  return {
    async get(key: string): Promise<string | null> {
      const redis = resolveClient();
      if (redis) {
        try {
          const value = await withRedisTimeout(
            redis.get<unknown>(key),
            "secondaryStorage.get"
          );
          return normalizeSecondaryStorageValue(value);
        } catch (err) {
          logger.warn(
            { err },
            "Upstash Redis secondaryStorage.get failed; falling back to bounded memoryStore"
          );
        }
      }

      return getMemoryEntry(memoryStore, key);
    },

    async set(key: string, value: string, ttl?: number): Promise<void> {
      const redis = resolveClient();
      if (redis) {
        try {
          const op =
            ttl !== undefined && ttl > 0
              ? redis.set(key, value, { ex: Math.ceil(ttl) })
              : redis.set(key, value);
          await withRedisTimeout(op, "secondaryStorage.set");
          return;
        } catch (err) {
          logger.warn(
            { err },
            "Upstash Redis secondaryStorage.set failed; falling back to bounded memoryStore"
          );
        }
      }

      setBoundedMemoryEntry(memoryStore, key, value, ttl);
    },

    async delete(key: string): Promise<void> {
      const redis = resolveClient();
      if (redis) {
        try {
          await withRedisTimeout(redis.del(key), "secondaryStorage.delete");
          memoryStore.delete(key);
          return;
        } catch (err) {
          logger.warn(
            { err },
            "Upstash Redis secondaryStorage.delete failed; falling back to bounded memoryStore"
          );
        }
      }
      memoryStore.delete(key);
    },
  };
}
