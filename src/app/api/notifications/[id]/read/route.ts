import { type NextRequest, NextResponse } from "next/server";
import { AuthGuardError, requireSession } from "@/features/auth/guards";
import { notificationIdSchema } from "@/features/notifications/schemas";
import { markNotificationRead } from "@/features/notifications/service";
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

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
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

    const { id } = await context.params;
    const idCheck = notificationIdSchema.safeParse(id);
    if (!idCheck.success) {
      return NextResponse.json(
        { error: "Mã thông báo không hợp lệ.", code: "INVALID_NOTIFICATION_ID" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const result = await markNotificationRead({
      userId: session.user.id,
      notificationId: idCheck.data,
    });

    if (!result.found) {
      return NextResponse.json(
        { error: "Không tìm thấy thông báo.", code: "NOTIFICATION_NOT_FOUND" },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        id: result.id,
        readAt: result.readAt,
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
    logger.error({ err: error }, "PATCH /api/notifications/[id]/read failed");
    return NextResponse.json(
      { error: "Không thể cập nhật trạng thái thông báo lúc này.", code: "INTERNAL_ERROR" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
