import { NextResponse } from "next/server";
import { unsubscribeJobAlertByToken } from "@/features/candidate/engagement/service";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";
import { extractTrustedClientIp } from "@/lib/request-ip";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
} as const;

/**
 * Hashes the raw unsubscribe token with SHA-256, deactivates the matching `job_alerts` row,
 * and redirects to `/alerts/unsubscribed?status=ok|invalid`.
 */
export async function GET(request: Request): Promise<NextResponse> {
  try {
    const clientIp = extractTrustedClientIp(request.headers) ?? "anonymous";
    const rate = await checkRateLimit("token_verify", `alert-unsub:${clientIp}`);
    if (!rate.allowed) {
      return NextResponse.json(
        { ok: false, error: "Too many requests" },
        {
          status: 429,
          headers: {
            ...NO_STORE_HEADERS,
            "Retry-After": String(Math.max(1, Math.ceil((rate.resetAt - Date.now()) / 1000))),
          },
        }
      );
    }

    const url = new URL(request.url);
    const rawToken = url.searchParams.get("token") ?? "";
    const result = await unsubscribeJobAlertByToken(rawToken);
    const status = result.ok ? "ok" : "invalid";

    return NextResponse.redirect(
      new URL(`/alerts/unsubscribed?status=${status}`, request.url),
      { status: 302, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    logger.error({ err: error }, "Failed to process job alert unsubscribe");
    return NextResponse.redirect(
      new URL("/alerts/unsubscribed?status=invalid", request.url),
      { status: 302, headers: NO_STORE_HEADERS }
    );
  }
}
