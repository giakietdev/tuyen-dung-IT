import { type NextRequest, NextResponse } from "next/server";
import { AuthGuardError, requireSession } from "@/features/auth/guards";
import {
  decodeNotificationCursor,
  listNotificationsQuerySchema,
} from "@/features/notifications/schemas";
import {
  InvalidNotificationCursorError,
  getUnreadNotificationsCount,
  listUserNotifications,
} from "@/features/notifications/service";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
} as const;

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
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

    const searchParams = request.nextUrl.searchParams;
    const parsedQuery = listNotificationsQuerySchema.safeParse({
      summaryOnly: searchParams.get("summaryOnly") ?? undefined,
      filter: searchParams.get("filter") ?? undefined,
      limit: searchParams.get("limit") ?? undefined,
      cursor: searchParams.get("cursor") ?? undefined,
    });

    if (!parsedQuery.success) {
      return NextResponse.json(
        {
          error: "Tham số truy vấn thông báo không hợp lệ.",
          code: "INVALID_QUERY",
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (parsedQuery.data.summaryOnly) {
      const unreadCount = await getUnreadNotificationsCount(session.user.id);
      return NextResponse.json(
        { ok: true, unreadCount },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    if (parsedQuery.data.cursor && !decodeNotificationCursor(parsedQuery.data.cursor)) {
      return NextResponse.json(
        {
          error: "Con trỏ phân trang thông báo không hợp lệ.",
          code: "INVALID_CURSOR",
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const result = await listUserNotifications({
      userId: session.user.id,
      filter: parsedQuery.data.filter,
      limit: parsedQuery.data.limit,
      cursor: parsedQuery.data.cursor,
    });

    return NextResponse.json(
      {
        ok: true,
        items: result.items,
        unreadCount: result.unreadCount,
        nextCursor: result.nextCursor,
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
    if (error instanceof InvalidNotificationCursorError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    logger.error({ err: error }, "GET /api/notifications failed");
    return NextResponse.json(
      { error: "Không thể tải danh sách thông báo lúc này.", code: "INTERNAL_ERROR" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
