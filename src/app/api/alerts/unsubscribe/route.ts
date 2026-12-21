import { NextResponse } from "next/server";
import { unsubscribeJobAlertByToken } from "@/features/candidate/engagement/service";
import { logger } from "@/lib/logger";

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
