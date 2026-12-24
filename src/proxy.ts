import { getSessionCookie } from "better-auth/cookies";
import { type NextRequest, NextResponse } from "next/server";
import { getMaintenanceStateEdgeSafe } from "@/lib/maintenance";
import { sanitizeNextPath } from "@/lib/safe-redirect";
import {
  WELCOME_COOKIE_NAME,
  WELCOME_HEADER_NAME,
  WELCOME_QUERY_PARAM,
} from "@/lib/welcome-splash";

const AUTH_REQUIRED_PREFIXES = ["/candidate", "/workspace", "/admin"] as const;
const NOINDEX_PREFIXES = ["/admin", "/workspace", "/candidate", "/auth"] as const;
const MAINTENANCE_BYPASS_PREFIXES = [
  "/admin",
  "/auth",
  "/api/auth",
  "/api/health",
  "/api/healthz",
  "/api/cron",
  "/maintenance",
] as const;
const AGENT_LINK_EXCLUDED_PREFIXES = [
  "/admin",
  "/workspace",
  "/candidate",
  "/auth",
  "/api",
] as const;
const NOINDEX_HEADER_VALUE = "noindex, nofollow";
const DEFAULT_MAINTENANCE_API_ERROR =
  "Hệ thống đang bảo trì định kỳ. Vui lòng thử lại sau.";

export const AGENT_DISCOVERY_LINK_HEADER = [
  '</.well-known/api-catalog>; rel="api-catalog"; type="application/linkset+json"',
  '</openapi.json>; rel="service-desc"; type="application/openapi+json"',
  '</docs>; rel="service-doc"; type="text/html"',
  '</.well-known/mcp/server-card.json>; rel="describedby"; type="application/json"',
  '</.well-known/ai-catalog.json>; rel="ai-catalog"; type="application/json"',
  '</.well-known/agent-skills/index.json>; rel="agent-skills"; type="application/json"',
].join(", ");

function matchesRoutePrefix(pathname: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

/**
 * Next.js 16 Edge/Node proxy gate.
 * Performs a 100% fail-open Maintenance Mode check (10s RAM cache -> <=800ms Upstash REST)
 * and a synchronous session-cookie presence check (zero DB queries).
 * Authoritative RBAC, tenant isolation, and 2FA enforcement live in src/features/auth/guards.ts.
 */
export async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl;
  const isApiRoute = pathname === "/api" || pathname.startsWith("/api/");

  if (!matchesRoutePrefix(pathname, MAINTENANCE_BYPASS_PREFIXES)) {
    const maintenance = await getMaintenanceStateEdgeSafe();
    if (maintenance.enabled) {
      const retryAfter = String(maintenance.retryAfterSeconds);
      if (isApiRoute) {
        return NextResponse.json(
          {
            ok: false,
            code: "MAINTENANCE_MODE",
            error: maintenance.messageVi || DEFAULT_MAINTENANCE_API_ERROR,
            retryAfterSeconds: maintenance.retryAfterSeconds,
            estimatedEndAt: maintenance.estimatedEndAt,
          },
          {
            status: 503,
            headers: {
              "Retry-After": retryAfter,
              "Cache-Control": "no-store",
            },
          }
        );
      }

      return NextResponse.rewrite(new URL("/maintenance", request.url), {
        status: 503,
        headers: {
          "Retry-After": retryAfter,
          "Cache-Control": "no-store",
          "X-Robots-Tag": NOINDEX_HEADER_VALUE,
        },
      });
    }
  }

  // When maintenance is OFF (or bypassed), preserve 100% of existing /api/* behavior
  if (isApiRoute) {
    return NextResponse.next();
  }

  const requiresAuth = matchesRoutePrefix(pathname, AUTH_REQUIRED_PREFIXES);
  const requiresNoIndex = matchesRoutePrefix(pathname, NOINDEX_PREFIXES);

  if (requiresAuth && !getSessionCookie(request)) {
    const nextPath = sanitizeNextPath(`${pathname}${search}`, "/");
    const signInUrl = new URL("/auth/sign-in", request.url);
    signInUrl.searchParams.set("next", nextPath);

    const redirectResponse = NextResponse.redirect(signInUrl, 307);
    if (requiresNoIndex) {
      redirectResponse.headers.set("X-Robots-Tag", NOINDEX_HEADER_VALUE);
    }
    return redirectResponse;
  }

  const isReadMethod = request.method === "GET" || request.method === "HEAD";
  const isPostLoginHop = pathname === "/auth/post-login";
  const hasWelcomeCookie = request.cookies.get(WELCOME_COOKIE_NAME)?.value === "1";
  const hasWelcomeQuery = request.nextUrl.searchParams.get(WELCOME_QUERY_PARAM) === "1";
  const shouldOpenWelcome =
    request.method === "GET" && !isPostLoginHop && (hasWelcomeCookie || hasWelcomeQuery);

  // Strip any externally supplied internal header before conditionally enabling Frame-0 SSR splash
  const requestHeaders = new Headers(request.headers);
  requestHeaders.delete(WELCOME_HEADER_NAME);
  if (shouldOpenWelcome) {
    requestHeaders.set(WELCOME_HEADER_NAME, "1");
  }

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
  // Keep the one-shot cookie intact across the `/auth/post-login` role-redirect hop
  if (hasWelcomeCookie && !isPostLoginHop) {
    response.cookies.set(WELCOME_COOKIE_NAME, "", {
      path: "/",
      maxAge: 0,
      sameSite: "lax",
    });
  }
  if (requiresNoIndex) {
    response.headers.set("X-Robots-Tag", NOINDEX_HEADER_VALUE);
  }
  if (isReadMethod && !matchesRoutePrefix(pathname, AGENT_LINK_EXCLUDED_PREFIXES)) {
    response.headers.set("Link", AGENT_DISCOVERY_LINK_HEADER);
  }
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
