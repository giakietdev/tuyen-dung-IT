import { cache } from "react";
import { headers } from "next/headers";
import { getSessionCookie } from "better-auth/cookies";
import { auth, type AuthSession } from "@/lib/auth";

/**
 * Per-request deduplicated optional session reader for public RSC trees.
 * Fast-path: anonymous visitors without a Better Auth session cookie return `null`
 * synchronously (0ms) without invoking `auth.api.getSession()`.
 */
export const getOptionalRequestSession = cache(async (): Promise<AuthSession | null> => {
  try {
    const reqHeaders = await headers();
    if (!getSessionCookie(reqHeaders)) {
      return null;
    }

    const result = await auth.api.getSession({ headers: reqHeaders });
    if (!result?.user) {
      return null;
    }

    return result;
  } catch {
    return null;
  }
});
