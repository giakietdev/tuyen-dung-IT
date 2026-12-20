import { type NextRequest, NextResponse } from "next/server";
import { AuthGuardError, requireSession } from "@/features/auth/guards";
import { markAllNotificationsRead } from "@/features/notifications/service";
import { getServerEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
} as const;

function isOriginAllowed(request: NextRequest): boolean {
  const allowedOrigins = new Set<string>([request.nextUrl.origin]);
  try {
    allowedOrigins.add(new URL(getServerEnv().APP_URL).origin);
  } catch {
    // Fallback to request origin only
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

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    if (!isOriginAllowed(request)) {
      return NextResponse.json(
        { error: "Nguồn yêu cầu (Origin) không hợp lệ.", code: "INVALID_ORIGIN" },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const session = await requireSession({ headers: request.headers });

    const rateLimit = await checkRateLimit("notifications_api", session.user.id);
    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          error: "Bạn gửi yêu cầu thông báo quá nhanh. Vui lòng thử lại sau ít phút.",
          code: "RATE_LIMIT_EXCEEDED",
        },
        { status: 429, headers: NO_STORE_HEADERS }
      );
    }

    const result = await markAllNotificationsRead(session.user.id);

    return NextResponse.json(
      {
        ok: true,
        updatedCount: result.updatedCount,
        unreadCount: result.unreadCount,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    if (error instanceof AuthGuardError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.statusCode, headers: NO_STORE_HEADERS }
      );
    }
    logger.error({ err: error }, "POST /api/notifications/read-all failed");
    return NextResponse.json(
      { error: "Không thể đánh dấu tất cả thông báo lúc này.", code: "INTERNAL_ERROR" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
