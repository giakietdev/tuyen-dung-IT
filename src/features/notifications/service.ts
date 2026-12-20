import { cache } from "react";
import { and, desc, eq, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { notifications } from "@/db/schema";
import { sanitizeNextPath } from "@/lib/safe-redirect";
import {
  DEFAULT_NOTIFICATIONS_LIMIT,
  MAX_NOTIFICATIONS_LIMIT,
  type NotificationFilter,
  decodeNotificationCursor,
  encodeNotificationCursor,
} from "./schemas";

const UNSAFE_ACTION_URL_SENTINEL = "/__unsafe_notification_action_url__";

export interface NotificationItemDto {
  id: string;
  type: string;
  title: string;
  bodyPlain: string;
  actionUrl: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface ListUserNotificationsParams {
  userId: string;
  filter?: NotificationFilter;
  limit?: number;
  cursor?: string;
}

export interface ListUserNotificationsResult {
  items: NotificationItemDto[];
  unreadCount: number;
  nextCursor: string | null;
}

export type MarkNotificationReadResult =
  | { found: false }
  | {
      found: true;
      id: string;
      readAt: string;
      unreadCount: number;
    };

export interface MarkAllNotificationsReadResult {
  updatedCount: number;
  unreadCount: 0;
}

export class InvalidNotificationCursorError extends Error {
  readonly code = "INVALID_CURSOR";

  constructor(message = "Con trỏ phân trang thông báo không hợp lệ.") {
    super(message);
    this.name = "InvalidNotificationCursorError";
  }
}

/**
 * Sanitizes notification action URLs via `sanitizeNextPath`.
 * Returns `null` when empty or unsafe (blocks `javascript:`, external origins, `//`, control chars).
 */
export function sanitizeNotificationActionUrl(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const sanitized = sanitizeNextPath(trimmed, UNSAFE_ACTION_URL_SENTINEL);
  if (sanitized === UNSAFE_ACTION_URL_SENTINEL) {
    return null;
  }
  return sanitized;
}

/**
 * Single indexed COUNT query hitting `idx_notifications_user_read_created (user_id, read_at, created_at)`.
 */
export async function getUnreadNotificationsCount(userId: string): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));

  return row?.count ?? 0;
}

export const getCachedUnreadNotificationsCount = cache(getUnreadNotificationsCount);

/**
 * Keyset-paginated notification list ordered by `(createdAt DESC, id DESC)`.
 */
export async function listUserNotifications(
  params: ListUserNotificationsParams
): Promise<ListUserNotificationsResult> {
  const filter: NotificationFilter = params.filter ?? "all";
  const clampedLimit = Math.min(
    Math.max(Math.trunc(params.limit ?? DEFAULT_NOTIFICATIONS_LIMIT), 1),
    MAX_NOTIFICATIONS_LIMIT
  );

  const conditions: SQL[] = [eq(notifications.userId, params.userId)];

  if (filter === "unread") {
    conditions.push(isNull(notifications.readAt));
  }

  if (params.cursor) {
    const decoded = decodeNotificationCursor(params.cursor);
    if (!decoded) {
      throw new InvalidNotificationCursorError();
    }
    const cursorDate = new Date(decoded.createdAt);
    const keysetCondition = or(
      lt(notifications.createdAt, cursorDate),
      and(eq(notifications.createdAt, cursorDate), lt(notifications.id, decoded.id))
    );
    if (keysetCondition) {
      conditions.push(keysetCondition);
    }
  }

  const [rows, unreadCount] = await Promise.all([
    db
      .select({
        id: notifications.id,
        type: notifications.type,
        title: notifications.title,
        bodyPlain: notifications.bodyPlain,
        actionUrl: notifications.actionUrl,
        readAt: notifications.readAt,
        createdAt: notifications.createdAt,
      })
      .from(notifications)
      .where(and(...conditions))
      .orderBy(desc(notifications.createdAt), desc(notifications.id))
      .limit(clampedLimit + 1),
    getUnreadNotificationsCount(params.userId),
  ]);

  const hasMore = rows.length > clampedLimit;
  const pageRows = hasMore ? rows.slice(0, clampedLimit) : rows;
  const lastRow = pageRows.at(-1);

  const nextCursor =
    hasMore && lastRow
      ? encodeNotificationCursor({
          createdAt: lastRow.createdAt.toISOString(),
          id: lastRow.id,
        })
      : null;

  const items: NotificationItemDto[] = pageRows.map((row) => ({
    id: row.id,
    type: row.type,
    title: row.title,
    bodyPlain: row.bodyPlain,
    actionUrl: sanitizeNotificationActionUrl(row.actionUrl),
    readAt: row.readAt ? row.readAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  }));

  return {
    items,
    unreadCount,
    nextCursor,
  };
}

/**
 * IDOR-locked single notification mark-read.
 * Uses COALESCE so already-read notifications keep their original read timestamp.
 */
export async function markNotificationRead(params: {
  userId: string;
  notificationId: string;
}): Promise<MarkNotificationReadResult> {
  const [updated] = await db
    .update(notifications)
    .set({
      readAt: sql`COALESCE(${notifications.readAt}, now())`,
    })
    .where(and(eq(notifications.id, params.notificationId), eq(notifications.userId, params.userId)))
    .returning({
      id: notifications.id,
      readAt: notifications.readAt,
    });

  if (!updated) {
    return { found: false };
  }

  const unreadCount = await getUnreadNotificationsCount(params.userId);
  return {
    found: true,
    id: updated.id,
    readAt: (updated.readAt ?? new Date()).toISOString(),
    unreadCount,
  };
}

/**
 * Marks all unread notifications for the authenticated user as read.
 */
export async function markAllNotificationsRead(
  userId: string
): Promise<MarkAllNotificationsReadResult> {
  const updatedRows = await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)))
    .returning({ id: notifications.id });

  return {
    updatedCount: updatedRows.length,
    unreadCount: 0,
  };
}
