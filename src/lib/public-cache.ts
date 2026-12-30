import { revalidateTag, unstable_cache } from "next/cache";
import {
  PUBLIC_JOBS_META_CACHE_TAG,
  PUBLIC_SALARY_CACHE_TTL_SECONDS,
  PUBLIC_STATS_CACHE_TTL_SECONDS,
} from "@/lib/constants";

export {
  PUBLIC_JOBS_META_CACHE_TAG,
  PUBLIC_SALARY_CACHE_TTL_SECONDS,
  PUBLIC_STATS_CACHE_TTL_SECONDS,
};

/**
 * Wraps read-heavy public data loaders in Next.js Data Cache on Vercel while
 * executing directly outside Vercel (keeping Vitest & local Playwright E2E live).
 */
export async function runWithPublicDataCache<T>(
  keyParts: string[],
  ttlSeconds: number,
  loader: () => Promise<T>,
  tags: string[] = [PUBLIC_JOBS_META_CACHE_TAG]
): Promise<T> {
  if (process.env.VERCEL !== "1") {
    return loader();
  }

  try {
    const cachedLoader = unstable_cache(loader, keyParts, {
      revalidate: ttlSeconds,
      tags,
    });
    return await cachedLoader();
  } catch {
    return loader();
  }
}

/**
 * Best-effort invalidation of the shared public jobs metadata cache tag.
 * Safe to call inside Server Actions, Route Handlers, or non-Next test/CLI contexts.
 */
export function safeInvalidatePublicJobsMetaCache(): void {
  try {
    revalidateTag(PUBLIC_JOBS_META_CACHE_TAG, { expire: 0 });
  } catch {
    // Ignore when invoked outside a Next.js incremental cache lifecycle (e.g. unit tests / scripts)
  }
}
