import {
  VIETQR_CACHE_TTL_SECONDS,
  VIETQR_NOT_FOUND_CACHE_TTL_SECONDS,
  VIETQR_TIMEOUT_MS,
} from "@/lib/constants";
import { isValidCitySlug } from "@/lib/locations";
import { logger } from "@/lib/logger";
import { getRedisClient, MAX_MEMORY_ENTRIES, withRedisTimeout } from "@/lib/redis";

const VN_TAX_CODE_RE = /^\d{10}(?:-\d{3})?$/;
const VIETQR_API_BASE = "https://api.vietqr.io/v2/business";

export interface VietQrBusinessInfo {
  taxCode: string;
  legalName: string;
  shortName: string | null;
  internationalName: string | null;
  address: string | null;
  statusText: string | null;
  inferredCitySlug: string | null;
}

export type VietQrLookupResult =
  | { status: "found"; business: VietQrBusinessInfo; cached: boolean }
  | { status: "not_found"; cached: boolean }
  | { status: "unavailable" };

export interface LookupBusinessByTaxCodeOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

interface CachedVietQrPayload {
  status: "found" | "not_found";
  business?: VietQrBusinessInfo;
}

interface MemoryCacheEntry {
  value: CachedVietQrPayload;
  expiresAt: number;
}

const inMemoryVietQrCache = new Map<string, MemoryCacheEntry>();

const CITY_ADDRESS_PATTERNS: ReadonlyArray<{ slug: string; patterns: readonly RegExp[] }> = [
  {
    slug: "ho-chi-minh",
    patterns: [/\bho chi minh\b/, /\btp\.?\s*hcm\b/, /\btphcm\b/, /\bsai gon\b/, /\bthu duc\b/],
  },
  {
    slug: "ha-noi",
    patterns: [/\bha noi\b/, /\bhanoi\b/],
  },
  {
    slug: "da-nang",
    patterns: [/\bda nang\b/, /\bdanang\b/],
  },
  {
    slug: "can-tho",
    patterns: [/\bcan tho\b/, /\bcantho\b/],
  },
  {
    slug: "hai-phong",
    patterns: [/\bhai phong\b/, /\bhaiphong\b/],
  },
  {
    slug: "binh-duong",
    patterns: [/\bbinh duong\b/, /\bthu dau mot\b/, /\bdi an\b/, /\bthuan an\b/],
  },
  {
    slug: "hue",
    patterns: [/\bthua thien\s*-?\s*hue\b/, /\bthanh pho hue\b/, /\btp\.?\s*hue\b/, /\btinh hue\b/],
  },
  {
    slug: "nha-trang",
    patterns: [/\bnha trang\b/, /\bkhanh hoa\b/],
  },
];

/**
 * Strips whitespace from a Vietnamese tax code (MST).
 */
export function normalizeTaxCode(raw: string): string {
  return raw.replace(/\s+/g, "").trim();
}

/**
 * Validates standard Vietnamese tax code format: 10 digits or 10 digits + `-` + 3 branch digits.
 */
export function isValidVnTaxCode(raw: string): boolean {
  return VN_TAX_CODE_RE.test(normalizeTaxCode(raw));
}

function normalizeVietnameseForMatch(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Infers a canonical `VN_LOCATIONS` city slug from a VietQR business registration address.
 */
export function inferCitySlugFromVietQrAddress(address: string | null | undefined): string | null {
  if (!address) {
    return null;
  }
  const normalized = normalizeVietnameseForMatch(address);
  if (!normalized) {
    return null;
  }

  for (const entry of CITY_ADDRESS_PATTERNS) {
    if (entry.patterns.some((pattern) => pattern.test(normalized)) && isValidCitySlug(entry.slug)) {
      return entry.slug;
    }
  }

  return null;
}

function getFromMemoryCache(key: string): CachedVietQrPayload | null {
  const entry = inMemoryVietQrCache.get(key);
  if (!entry) {
    return null;
  }
  if (entry.expiresAt <= Date.now()) {
    inMemoryVietQrCache.delete(key);
    return null;
  }
  return entry.value;
}

function setInMemoryCache(key: string, value: CachedVietQrPayload, ttlSeconds: number): void {
  const now = Date.now();
  if (!inMemoryVietQrCache.has(key) && inMemoryVietQrCache.size >= MAX_MEMORY_ENTRIES) {
    for (const [entryKey, entry] of inMemoryVietQrCache.entries()) {
      if (entry.expiresAt <= now) {
        inMemoryVietQrCache.delete(entryKey);
      }
    }
    while (inMemoryVietQrCache.size >= MAX_MEMORY_ENTRIES) {
      const oldestKey = inMemoryVietQrCache.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      inMemoryVietQrCache.delete(oldestKey);
    }
  }

  if (inMemoryVietQrCache.has(key)) {
    inMemoryVietQrCache.delete(key);
  }
  inMemoryVietQrCache.set(key, {
    value,
    expiresAt: now + ttlSeconds * 1000,
  });
}

async function readCachedLookup(key: string): Promise<CachedVietQrPayload | null> {
  const redis = getRedisClient();
  if (redis) {
    try {
      const raw = await withRedisTimeout(redis.get<string | CachedVietQrPayload>(key), "vietqr.get");
      if (raw) {
        if (typeof raw === "string") {
          return JSON.parse(raw) as CachedVietQrPayload;
        }
        return raw;
      }
    } catch (err) {
      logger.warn({ err }, "VietQR Redis cache read failed; falling back to memory cache");
    }
  }

  return getFromMemoryCache(key);
}

async function writeCachedLookup(
  key: string,
  payload: CachedVietQrPayload,
  ttlSeconds: number
): Promise<void> {
  const redis = getRedisClient();
  if (redis) {
    try {
      await withRedisTimeout(
        redis.set(key, JSON.stringify(payload), { ex: ttlSeconds }),
        "vietqr.set"
      );
      return;
    } catch (err) {
      logger.warn({ err }, "VietQR Redis cache write failed; falling back to memory cache");
    }
  }

  setInMemoryCache(key, payload, ttlSeconds);
}

function cleanOptionalField(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

interface VietQrApiResponse {
  code?: unknown;
  desc?: unknown;
  data?: {
    id?: unknown;
    name?: unknown;
    internationalName?: unknown;
    shortName?: unknown;
    address?: unknown;
    status?: unknown;
  } | null;
}

/**
 * Looks up Vietnamese business metadata via free VietQR API (`api.vietqr.io/v2/business/{mst}`).
 * Strictly fail-open with 5s timeout and 7d Redis cache (1h negative cache for not_found).
 */
export async function lookupBusinessByTaxCode(
  rawTaxCode: string,
  options: LookupBusinessByTaxCodeOptions = {}
): Promise<VietQrLookupResult> {
  const normalized = normalizeTaxCode(rawTaxCode);
  if (!isValidVnTaxCode(normalized)) {
    return { status: "not_found", cached: false };
  }

  const cacheKey = `vnitjobs:vietqr:mst:${normalized}`;
  const cached = await readCachedLookup(cacheKey);
  if (cached) {
    if (cached.status === "found" && cached.business) {
      return { status: "found", business: cached.business, cached: true };
    }
    return { status: "not_found", cached: true };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? VIETQR_TIMEOUT_MS;

  try {
    const response = await fetchImpl(`${VIETQR_API_BASE}/${encodeURIComponent(normalized)}`, {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });

    if (response.status === 404) {
      await writeCachedLookup(
        cacheKey,
        { status: "not_found" },
        VIETQR_NOT_FOUND_CACHE_TTL_SECONDS
      );
      return { status: "not_found", cached: false };
    }

    if (response.status === 429 || response.status >= 500 || !response.ok) {
      return { status: "unavailable" };
    }

    const payload = (await response.json()) as VietQrApiResponse;
    const code = typeof payload.code === "string" ? payload.code : "";
    const legalName = cleanOptionalField(payload.data?.name);

    if (code !== "00" || !legalName) {
      await writeCachedLookup(
        cacheKey,
        { status: "not_found" },
        VIETQR_NOT_FOUND_CACHE_TTL_SECONDS
      );
      return { status: "not_found", cached: false };
    }

    const address = cleanOptionalField(payload.data?.address);
    const business: VietQrBusinessInfo = {
      taxCode: cleanOptionalField(payload.data?.id) ?? normalized,
      legalName,
      shortName: cleanOptionalField(payload.data?.shortName),
      internationalName: cleanOptionalField(payload.data?.internationalName),
      address,
      statusText: cleanOptionalField(payload.data?.status),
      inferredCitySlug: inferCitySlugFromVietQrAddress(address),
    };

    await writeCachedLookup(
      cacheKey,
      { status: "found", business },
      VIETQR_CACHE_TTL_SECONDS
    );

    return { status: "found", business, cached: false };
  } catch (err) {
    logger.warn({ err, taxCode: normalized }, "VietQR business lookup unavailable (fail-open)");
    return { status: "unavailable" };
  }
}

/**
 * Clears the local in-memory VietQR cache (for unit tests).
 */
export function resetVietQrCacheForTests(): void {
  inMemoryVietQrCache.clear();
}
