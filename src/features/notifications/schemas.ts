import { z } from "zod";

export const NOTIFICATION_FILTERS = ["all", "unread"] as const;
export type NotificationFilter = (typeof NOTIFICATION_FILTERS)[number];

export const DEFAULT_NOTIFICATIONS_LIMIT = 20;
export const MAX_NOTIFICATIONS_LIMIT = 50;

export const notificationFilterSchema = z.enum(NOTIFICATION_FILTERS);
export const notificationIdSchema = z.string().uuid();

export const notificationCursorSchema = z.object({
  createdAt: z.string().datetime({ offset: true }),
  id: z.string().uuid(),
});

export type NotificationCursorPayload = z.infer<typeof notificationCursorSchema>;

export const listNotificationsQuerySchema = z.object({
  summaryOnly: z
    .enum(["1", "true", "0", "false"])
    .optional()
    .transform((value) => value === "1" || value === "true"),
  filter: notificationFilterSchema.default("all"),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_NOTIFICATIONS_LIMIT)
    .default(DEFAULT_NOTIFICATIONS_LIMIT),
  cursor: z.string().trim().min(1).max(512).optional(),
});

export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>;

export function encodeNotificationCursor(payload: NotificationCursorPayload): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeNotificationCursor(raw: string): NotificationCursorPayload | null {
  try {
    const decoded = Buffer.from(raw, "base64url").toString("utf8");
    const parsedJson: unknown = JSON.parse(decoded);
    const result = notificationCursorSchema.safeParse(parsedJson);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
