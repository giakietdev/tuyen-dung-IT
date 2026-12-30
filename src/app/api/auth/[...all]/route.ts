import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { toNextJsHandler } from "better-auth/next-js";
import { db } from "@/db";
import { users } from "@/db/schema";
import {
  clearExpiredTimedBanIfDue,
  isUserActivelyBanned,
  isUserTimedBanExpired,
} from "@/features/auth/ban-expiry";
import {
  auth,
  getUserSessionRevocationStamp,
  revokeUserSecondarySessions,
} from "@/lib/auth";
import { verifyBotIdBasic } from "@/lib/botid";
import { isBotIdProtectedAuthPath } from "@/lib/botid-config";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
} as const;

const EXPIRED_SESSION_COOKIES = [
  "better-auth.session_token=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax",
  "better-auth.session_data=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax",
  "__Secure-better-auth.session_token=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax; Secure",
  "__Secure-better-auth.session_data=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax; Secure",
] as const;

const PUBLIC_AUTH_EXACT_PATHS = new Set([
  "/api/auth/ok",
  "/api/auth/error",
  "/api/auth/jwks",
  "/api/auth/forget-password",
  "/api/auth/request-password-reset",
  "/api/auth/reset-password",
  "/api/auth/verify-email",
  "/api/auth/send-verification-email",
  "/api/auth/sign-out",
  "/api/auth/two-factor/verify-totp",
  "/api/auth/two-factor/verify-backup-code",
  "/api/auth/two-factor/verify-otp",
]);

const PUBLIC_AUTH_PREFIXES = [
  "/api/auth/sign-in",
  "/api/auth/sign-up",
  "/api/auth/callback",
  "/api/auth/oauth2",
  "/api/auth/email-otp",
] as const;

const handlers = toNextJsHandler(auth);

function normalizeAuthPath(requestUrl: string): string {
  return new URL(requestUrl).pathname.replace(/\/+/g, "/").replace(/\/+$/, "").toLowerCase();
}

function isBlockedOrganizationEndpoint(normalizedPath: string): boolean {
  return (
    normalizedPath === "/api/auth/organization" ||
    normalizedPath.startsWith("/api/auth/organization/")
  );
}

function isPublicAuthEndpoint(normalizedPath: string): boolean {
  if (PUBLIC_AUTH_EXACT_PATHS.has(normalizedPath)) {
    return true;
  }
  return PUBLIC_AUTH_PREFIXES.some(
    (prefix) => normalizedPath === prefix || normalizedPath.startsWith(`${prefix}/`)
  );
}

function buildRevokedAuthHeaders(): Headers {
  const headers = new Headers(NO_STORE_HEADERS);
  for (const cookie of EXPIRED_SESSION_COOKIES) {
    headers.append("Set-Cookie", cookie);
  }
  return headers;
}

function isInactiveAccountAuthError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const errObj = error as {
    statusCode?: unknown;
    status?: unknown;
    body?: { code?: unknown };
  };
  const statusCode =
    typeof errObj.statusCode === "number"
      ? errObj.statusCode
      : typeof errObj.status === "number"
        ? errObj.status
        : null;
  const code = typeof errObj.body?.code === "string" ? errObj.body.code : null;
  return (
    statusCode === 403 ||
    code === "ACCOUNT_INACTIVE" ||
    code === "ACCOUNT_SUSPENDED"
  );
}

async function guardAuthenticatedAuthRoute(
  request: Request,
  normalizedPath: string
): Promise<Response | null> {
  if (isPublicAuthEndpoint(normalizedPath)) {
    return null;
  }

  const isGetSessionPath = normalizedPath === "/api/auth/get-session";

  let sessionResult: Awaited<ReturnType<typeof auth.api.getSession>> = null;
  try {
    sessionResult = await auth.api.getSession({ headers: request.headers });
  } catch (error) {
    if (isInactiveAccountAuthError(error)) {
      const headers = buildRevokedAuthHeaders();
      if (isGetSessionPath) {
        return NextResponse.json(null, { status: 200, headers });
      }
      return NextResponse.json(
        {
          error: "Account is no longer active or has been suspended",
          code: "ACCOUNT_INACTIVE",
        },
        { status: 403, headers }
      );
    }
    return null;
  }

  const userId = sessionResult?.user?.id;
  if (!userId || !sessionResult?.session) {
    return null;
  }

  const [dbUser] = await db
    .select({
      id: users.id,
      deletedAt: users.deletedAt,
      bannedAt: users.bannedAt,
      banExpiresAt: users.banExpiresAt,
      platformRole: users.platformRole,
      updatedAt: users.updatedAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  const now = new Date();
  if (dbUser && dbUser.deletedAt === null && isUserTimedBanExpired(dbUser, now)) {
    const cleared = await clearExpiredTimedBanIfDue(userId, now);
    if (cleared) {
      dbUser.bannedAt = null;
      dbUser.banExpiresAt = null;
    }
  }

  if (!dbUser || dbUser.deletedAt !== null || isUserActivelyBanned(dbUser, now)) {
    // Always await secondaryStorage session revocation before responding (Serverless-safe)
    await revokeUserSecondarySessions(userId);
    const headers = buildRevokedAuthHeaders();

    if (isGetSessionPath) {
      return NextResponse.json(null, { status: 200, headers });
    }

    return NextResponse.json(
      {
        error: "Account is no longer active or has been suspended",
        code: "ACCOUNT_INACTIVE",
      },
      { status: 403, headers }
    );
  }

  // Zero-migration stale cookieCache defense across ALL authenticated /api/auth/* routes
  const cookieRole =
    typeof (sessionResult.user as Record<string, unknown>).platformRole === "string"
      ? ((sessionResult.user as Record<string, unknown>).platformRole as string)
      : null;
  const sessionCreatedAtMs = sessionResult.session.createdAt
    ? new Date(sessionResult.session.createdAt).getTime()
    : Number.NaN;

  let needsAuthoritativeCheck =
    cookieRole !== dbUser.platformRole ||
    !Number.isFinite(sessionCreatedAtMs) ||
    dbUser.updatedAt.getTime() >= sessionCreatedAtMs - 1_000;

  if (!needsAuthoritativeCheck) {
    const revokedBefore = await getUserSessionRevocationStamp(dbUser.id);
    if (revokedBefore !== null && sessionCreatedAtMs <= revokedBefore) {
      needsAuthoritativeCheck = true;
    }
  }

  if (needsAuthoritativeCheck) {
    const authoritative = await auth.api.getSession({
      headers: request.headers,
      query: { disableCookieCache: true },
    });
    if (!authoritative?.session) {
      const headers = buildRevokedAuthHeaders();
      if (isGetSessionPath) {
        return NextResponse.json(null, { status: 200, headers });
      }
      return NextResponse.json(
        {
          error: "Session has been revoked",
          code: "UNAUTHORIZED",
        },
        { status: 401, headers }
      );
    }
  }

  return null;
}

function wrapAuthHandler(handler: (request: Request) => Promise<Response>) {
  return async (request: Request): Promise<Response> => {
    const normalizedPath = normalizeAuthPath(request.url);
    if (isBlockedOrganizationEndpoint(normalizedPath)) {
      return NextResponse.json(
        { error: "Not found", code: "ENDPOINT_DISABLED" },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    if (request.method === "POST" && isBotIdProtectedAuthPath(normalizedPath)) {
      const botCheck = await verifyBotIdBasic(`auth:${normalizedPath}`);
      if (!botCheck.allowed) {
        return NextResponse.json(
          { error: "Automated request blocked", code: "BOT_DETECTED" },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
    }

    const blockedResponse = await guardAuthenticatedAuthRoute(request, normalizedPath);
    if (blockedResponse) {
      return blockedResponse;
    }

    return handler(request);
  };
}

export const GET = wrapAuthHandler(handlers.GET);
export const POST = wrapAuthHandler(handlers.POST);
export const PATCH = wrapAuthHandler(handlers.PATCH);
export const PUT = wrapAuthHandler(handlers.PUT);
export const DELETE = wrapAuthHandler(handlers.DELETE);
