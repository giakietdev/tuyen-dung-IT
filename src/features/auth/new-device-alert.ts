import { eq } from "drizzle-orm";
import { db } from "@/db";
import { notifications, users } from "@/db/schema";
import {
  NEW_DEVICE_ALERT_DEDUPE_SECONDS,
  NEW_DEVICE_SEEN_TTL_SECONDS,
  NEW_DEVICE_SIGNUP_GRACE_MS,
} from "@/lib/constants";
import { formatVnDateTime } from "@/lib/datetime";
import { renderNewDeviceLoginEmail } from "@/lib/email-templates";
import { getServerEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { sendEmail, type SendEmailInput } from "@/lib/mail";
import { getRedisClient, MAX_MEMORY_ENTRIES, withRedisTimeout } from "@/lib/redis";
import {
  computeDeviceFingerprint,
  maskIpAddress,
  parseUserAgentSummary,
} from "@/lib/user-agent";

export interface NewDeviceSessionPayload {
  userId: string;
  userAgent?: string | null;
  ipAddress?: string | null;
  createdAt?: Date | string;
}

export interface NewDeviceAlertUserRecord {
  id: string;
  email: string;
  name: string;
  createdAt: Date;
}

export interface NewDeviceNotificationPayload {
  userId: string;
  type: "security.new_device_login";
  title: string;
  bodyPlain: string;
  actionUrl: string;
  payloadJson: Record<string, unknown>;
}

export interface NewDeviceAlertDeps {
  now?: () => Date;
  appOrigin?: string;
  findUser?: (userId: string) => Promise<NewDeviceAlertUserRecord | null>;
  claimSetNx?: (key: string, ttlSeconds: number) => Promise<boolean>;
  insertNotification?: (input: NewDeviceNotificationPayload) => Promise<void>;
  sendMail?: (input: SendEmailInput) => Promise<unknown>;
}

export type NewDeviceAlertResult =
  | { status: "user_not_found" }
  | { status: "skipped_signup_grace"; fingerprint: string }
  | { status: "already_seen"; fingerprint: string }
  | { status: "alert_deduped"; fingerprint: string }
  | { status: "alerted"; fingerprint: string; notificationSent: boolean; emailSent: boolean }
  | { status: "error" };

const localDeviceKeys = new Map<string, number>();

function pruneLocalDeviceKeys(nowMs: number): void {
  for (const [key, expiresAt] of localDeviceKeys.entries()) {
    if (expiresAt <= nowMs) {
      localDeviceKeys.delete(key);
    }
  }
}

function claimLocalSetNx(key: string, ttlSeconds: number, nowMs: number): boolean {
  const existingExpiry = localDeviceKeys.get(key);
  if (existingExpiry !== undefined && existingExpiry > nowMs) {
    return false;
  }

  if (existingExpiry !== undefined) {
    localDeviceKeys.delete(key);
  } else if (localDeviceKeys.size >= MAX_MEMORY_ENTRIES) {
    pruneLocalDeviceKeys(nowMs);
    while (localDeviceKeys.size >= MAX_MEMORY_ENTRIES) {
      const oldestKey = localDeviceKeys.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      localDeviceKeys.delete(oldestKey);
    }
  }

  localDeviceKeys.set(key, nowMs + Math.max(1, Math.ceil(ttlSeconds)) * 1000);
  return true;
}

/**
 * Atomically claims a Redis key via `SET ... NX EX <ttlSeconds>`.
 * Returns `true` if newly claimed, `false` if already present.
 * Falls back to a bounded 10,000-entry in-memory Map when Redis is unconfigured or fails.
 */
export async function claimDeviceAlertSetNx(
  key: string,
  ttlSeconds: number,
  nowMs: number = Date.now(),
): Promise<boolean> {
  const redis = getRedisClient();
  if (redis) {
    try {
      const result = await withRedisTimeout(
        redis.set(key, "1", { nx: true, ex: Math.max(1, Math.ceil(ttlSeconds)) }),
        "newDeviceAlert.setNx",
      );
      return result === "OK";
    } catch (err) {
      logger.warn(
        { err, key },
        "Upstash Redis new-device SETNX failed; falling back to bounded in-memory Map",
      );
    }
  }

  return claimLocalSetNx(key, ttlSeconds, nowMs);
}

/**
 * Clears the local in-memory device alert dedupe Map (for unit tests).
 */
export function resetInMemoryDeviceAlertStore(): void {
  localDeviceKeys.clear();
}

export function getInMemoryDeviceAlertStoreSize(): number {
  return localDeviceKeys.size;
}

async function defaultFindUser(userId: string): Promise<NewDeviceAlertUserRecord | null> {
  const [row] = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  return row ?? null;
}

async function defaultInsertNotification(input: NewDeviceNotificationPayload): Promise<void> {
  await db.insert(notifications).values({
    userId: input.userId,
    type: input.type,
    title: input.title,
    bodyPlain: input.bodyPlain,
    actionUrl: input.actionUrl,
    payloadJson: input.payloadJson,
  });
}

/**
 * Fail-open hybrid new-device login alert invoked from `databaseHooks.session.create.after`.
 * - Skips alerting during the initial 2-minute signup grace window (still seeds `seen_device`).
 * - Tracks seen devices for 30 days and dedupes alerts per fingerprint for 24 hours.
 * - Always awaits both in-app notification and Resend email (Serverless-safe) and never throws.
 */
export async function handleNewDeviceLoginAlert(
  session: NewDeviceSessionPayload,
  deps: NewDeviceAlertDeps = {},
): Promise<NewDeviceAlertResult> {
  try {
    const now = deps.now ? deps.now() : new Date();
    const nowMs = now.getTime();
    const findUser = deps.findUser ?? defaultFindUser;
    const claimSetNx =
      deps.claimSetNx ?? ((key, ttl) => claimDeviceAlertSetNx(key, ttl, nowMs));
    const insertNotification = deps.insertNotification ?? defaultInsertNotification;
    const sendMail = deps.sendMail ?? sendEmail;

    const user = await findUser(session.userId);
    if (!user) {
      return { status: "user_not_found" };
    }

    const summary = parseUserAgentSummary(session.userAgent);
    const maskedIp = maskIpAddress(session.ipAddress);
    const fingerprint = computeDeviceFingerprint(session.userAgent, session.ipAddress);

    const seenKey = `vnitjobs:seen_device:${user.id}:${fingerprint}`;
    const alertKey = `vnitjobs:new_device_alert:${user.id}:${fingerprint}`;

    if (nowMs - user.createdAt.getTime() < NEW_DEVICE_SIGNUP_GRACE_MS) {
      await claimSetNx(seenKey, NEW_DEVICE_SEEN_TTL_SECONDS);
      return { status: "skipped_signup_grace", fingerprint };
    }

    const isNewDevice = await claimSetNx(seenKey, NEW_DEVICE_SEEN_TTL_SECONDS);
    if (!isNewDevice) {
      return { status: "already_seen", fingerprint };
    }

    const shouldAlert = await claimSetNx(alertKey, NEW_DEVICE_ALERT_DEDUPE_SECONDS);
    if (!shouldAlert) {
      return { status: "alert_deduped", fingerprint };
    }

    const deviceLabel =
      summary.label === "Unknown" ? "Thiết bị không xác định" : summary.label;
    const maskedIpDisplay = maskedIp ?? "IP không xác định";
    const loginTimeVi = formatVnDateTime(now);
    const appOrigin = (deps.appOrigin ?? getServerEnv().APP_URL).replace(/\/+$/, "");
    const securityUrl = `${appOrigin}/candidate/settings/security`;

    let notificationSent = false;
    try {
      await insertNotification({
        userId: user.id,
        type: "security.new_device_login",
        title: "Phát hiện đăng nhập từ thiết bị mới",
        bodyPlain: `Tài khoản của bạn vừa đăng nhập từ ${deviceLabel} (${maskedIpDisplay}) lúc ${loginTimeVi}. Nếu không phải bạn, hãy thu hồi phiên đăng nhập ngay.`,
        actionUrl: "/candidate/settings/security",
        payloadJson: {
          deviceLabel,
          deviceType: summary.deviceType,
          maskedIp,
          fingerprint,
        },
      });
      notificationSent = true;
    } catch (err) {
      logger.warn({ err, userId: user.id }, "Failed to insert new-device in-app notification");
    }

    let emailSent = false;
    try {
      const rendered = renderNewDeviceLoginEmail({
        userName: user.name,
        deviceLabel,
        maskedIp: maskedIpDisplay,
        loginTimeVi,
        securityUrl,
      });
      await sendMail({
        to: user.email,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      });
      emailSent = true;
    } catch (err) {
      logger.warn({ err, userId: user.id }, "Failed to send new-device login alert email");
    }

    return {
      status: "alerted",
      fingerprint,
      notificationSent,
      emailSent,
    };
  } catch (err) {
    logger.warn({ err, userId: session.userId }, "New-device login alert hook failed open");
    return { status: "error" };
  }
}
