import type { NextRequest } from "next/server";
import { getServerEnv } from "@/lib/env";

/**
 * Validates request origin for cookie-authenticated mutation routes.
 * Allows both `request.nextUrl.origin` (supporting Vercel Preview deployments)
 * and the configured `APP_URL` origin, while rejecting mismatched `Origin` headers
 * and `Sec-Fetch-Site: cross-site` requests.
 */
export function isOriginAllowed(request: Request | NextRequest): boolean {
  const requestOrigin =
    "nextUrl" in request && request.nextUrl
      ? request.nextUrl.origin
      : new URL(request.url).origin;
  const allowedOrigins = new Set<string>([requestOrigin]);
  try {
    allowedOrigins.add(new URL(getServerEnv().APP_URL).origin);
  } catch {
    // Fallback to request origin only if APP_URL cannot be parsed
  }

  const originHeader = request.headers.get("origin")?.trim();
  if (originHeader) {
    try {
      return allowedOrigins.has(new URL(originHeader).origin);
    } catch {
      return false;
    }
  }

  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite === "cross-site") {
    return false;
  }

  return true;
}
