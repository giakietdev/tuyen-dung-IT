import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { accounts, auditLogs, users } from "@/db/schema";
import type { VerifiedSession } from "@/features/auth/guards";
import { auth } from "@/lib/auth";
import { extractRequestConsentMeta } from "@/lib/consent-context";
import { checkRateLimit, type RateLimitBucket, type RateLimitResult } from "@/lib/rate-limit";
import {
  type DeviceType,
  maskIpAddress,
  parseUserAgentSummary,
} from "@/lib/user-agent";

export class AccountSecurityError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode: number, code: string) {
    super(message);
    this.name = "AccountSecurityError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface ActiveSessionDto {
  sessionId: string;
  isCurrent: boolean;
  deviceLabel: string;
  deviceType: DeviceType;
  browser: string;
  os: string;
  maskedIp: string | null;
  createdAt: string;
  expiresAt: string;
}

export interface AccountSecurityOverview {
  userId: string;
  email: string;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  hasCredentialPassword: boolean;
  linkedOAuthProviders: string[];
  activeSessions: ActiveSessionDto[];
}

export interface RawAuthSessionRecord {
  id?: string | null;
  token: string;
  userId: string;
  userAgent?: string | null;
  ipAddress?: string | null;
  createdAt: Date | string;
  expiresAt: Date | string;
}

export interface AccountSecurityServiceDeps {
  now?: () => Date;
  rateLimit?: (bucket: RateLimitBucket, key: string) => Promise<RateLimitResult>;
  listSessions?: (headers: Headers) => Promise<RawAuthSessionRecord[]>;
  revokeSession?: (headers: Headers, token: string) => Promise<void>;
  revokeOtherSessions?: (headers: Headers) => Promise<void>;
  changePassword?: (
    headers: Headers,
    body: { currentPassword: string; newPassword: string; revokeOtherSessions: boolean },
  ) => Promise<void>;
  setPassword?: (headers: Headers, body: { newPassword: string }) => Promise<void>;
  changeEmail?: (
    headers: Headers,
    body: { newEmail: string; callbackURL: string },
  ) => Promise<void>;
  generateBackupCodes?: (
    headers: Headers,
    body: { password: string },
  ) => Promise<{ backupCodes: string[] }>;
}

const EMAIL_CHANGE_CALLBACK_URL = "/candidate/settings/security?emailChange=step";

function computeSessionRef(session: RawAuthSessionRecord): string {
  if (session.id && session.id.trim().length > 0) {
    return session.id;
  }
  return crypto.createHash("sha256").update(session.token).digest("hex").slice(0, 24);
}

function toIsoStringSafe(value: Date | string, fallback: Date): string {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? fallback.toISOString() : date.toISOString();
}

function getAuthErrorInfo(err: unknown): { statusCode: number; code: string; message: string } {
  if (err instanceof AccountSecurityError) {
    return { statusCode: err.statusCode, code: err.code, message: err.message };
  }
  if (err && typeof err === "object") {
    const obj = err as {
      statusCode?: unknown;
      status?: unknown;
      message?: unknown;
      body?: { code?: unknown; message?: unknown };
    };
    const statusCode =
      typeof obj.statusCode === "number"
        ? obj.statusCode
        : typeof obj.status === "number"
          ? obj.status
          : 400;
    const code =
      typeof obj.body?.code === "string"
        ? obj.body.code
        : "AUTH_OPERATION_FAILED";
    const message =
      typeof obj.body?.message === "string"
        ? obj.body.message
        : typeof obj.message === "string" && obj.message.length > 0
          ? obj.message
          : "Không thể hoàn tất thao tác bảo mật.";
    return { statusCode, code, message };
  }
  return {
    statusCode: 500,
    code: "INTERNAL_ERROR",
    message: "Không thể hoàn tất thao tác bảo mật.",
  };
}

async function defaultListSessions(headers: Headers): Promise<RawAuthSessionRecord[]> {
  const result = await auth.api.listSessions({ headers });
  return Array.isArray(result) ? (result as RawAuthSessionRecord[]) : [];
}

async function defaultRevokeSession(headers: Headers, token: string): Promise<void> {
  await auth.api.revokeSession({
    headers,
    body: { token },
  });
}

async function defaultRevokeOtherSessions(headers: Headers): Promise<void> {
  await auth.api.revokeOtherSessions({ headers });
}

async function defaultChangePassword(
  headers: Headers,
  body: { currentPassword: string; newPassword: string; revokeOtherSessions: boolean },
): Promise<void> {
  await auth.api.changePassword({
    headers,
    body,
  });
}

async function defaultSetPassword(
  headers: Headers,
  body: { newPassword: string },
): Promise<void> {
  await auth.api.setPassword({
    headers,
    body,
  });
}

async function defaultChangeEmail(
  headers: Headers,
  body: { newEmail: string; callbackURL: string },
): Promise<void> {
  await auth.api.changeEmail({
    headers,
    body,
  });
}

async function defaultGenerateBackupCodes(
  headers: Headers,
  body: { password: string },
): Promise<{ backupCodes: string[] }> {
  const result = await auth.api.generateBackupCodes({
    headers,
    body,
  });
  return {
    backupCodes: Array.isArray(result?.backupCodes) ? result.backupCodes : [],
  };
}

/**
 * Bumps `users.updatedAt` so `requireSession()` and `/api/auth/[...all]` bypass Better Auth's
 * 5-minute `cookieCache` immediately (`disableCookieCache: true`), evicting revoked devices in 0s.
 */
async function bumpUserUpdatedAt(userId: string, now: Date): Promise<void> {
  await db
    .update(users)
    .set({ updatedAt: now })
    .where(eq(users.id, userId));
}

async function writeSecurityAuditLog(params: {
  userId: string;
  action: string;
  targetType: "user" | "session";
  targetId?: string | null;
  headers: Headers;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const meta = extractRequestConsentMeta(params.headers);
  await db.insert(auditLogs).values({
    actorUserId: params.userId,
    action: params.action,
    targetType: params.targetType,
    targetId: params.targetId ?? null,
    ipHash: meta.ipHash,
    userAgent: meta.userAgent,
    metadataJson: params.metadata ?? null,
  });
}

/**
 * Loads the authenticated user's security overview: credential/OAuth status and active sessions.
 * Never exposes raw `session.token` values in returned DTOs.
 */
export async function getAccountSecurityOverview(
  params: { session: VerifiedSession; headers: Headers },
  deps: AccountSecurityServiceDeps = {},
): Promise<AccountSecurityOverview> {
  const now = deps.now ? deps.now() : new Date();
  const listSessions = deps.listSessions ?? defaultListSessions;

  const [rawSessions, userAccounts] = await Promise.all([
    listSessions(params.headers),
    db
      .select({
        providerId: accounts.providerId,
        password: accounts.password,
      })
      .from(accounts)
      .where(eq(accounts.userId, params.session.user.id)),
  ]);

  const hasCredentialPassword = userAccounts.some(
    (acc) => acc.providerId === "credential" && Boolean(acc.password),
  );
  const linkedOAuthProviders = Array.from(
    new Set(
      userAccounts
        .map((acc) => acc.providerId)
        .filter((providerId) => providerId !== "credential" && providerId.length > 0),
    ),
  );

  const currentToken = params.session.session.token;
  const currentId = params.session.session.id;

  const activeSessions: ActiveSessionDto[] = rawSessions
    .filter((item) => item.userId === params.session.user.id)
    .map((item) => {
      const ua = parseUserAgentSummary(item.userAgent);
      const isCurrent =
        item.token === currentToken || (Boolean(item.id) && item.id === currentId);
      return {
        sessionId: computeSessionRef(item),
        isCurrent,
        deviceLabel: ua.label,
        deviceType: ua.deviceType,
        browser: ua.browser,
        os: ua.os,
        maskedIp: maskIpAddress(item.ipAddress),
        createdAt: toIsoStringSafe(item.createdAt, now),
        expiresAt: toIsoStringSafe(item.expiresAt, now),
      };
    })
    .sort((a, b) => {
      if (a.isCurrent !== b.isCurrent) {
        return a.isCurrent ? -1 : 1;
      }
      return b.createdAt.localeCompare(a.createdAt);
    });

  return {
    userId: params.session.user.id,
    email: params.session.user.email,
    emailVerified: params.session.user.emailVerified,
    twoFactorEnabled: params.session.user.twoFactorEnabled,
    hasCredentialPassword,
    linkedOAuthProviders,
    activeSessions,
  };
}

/**
 * Revokes a single non-current session belonging to the authenticated user by its safe `sessionId`.
 * Bumps `users.updatedAt` for instant cookie-cache invalidation and writes an audit log entry.
 */
export async function revokeSingleSession(
  params: { session: VerifiedSession; headers: Headers; sessionId: string },
  deps: AccountSecurityServiceDeps = {},
): Promise<{ revokedSessionId: string }> {
  const now = deps.now ? deps.now() : new Date();
  const listSessions = deps.listSessions ?? defaultListSessions;
  const revokeSession = deps.revokeSession ?? defaultRevokeSession;

  const rawSessions = await listSessions(params.headers);
  const ownedSessions = rawSessions.filter((item) => item.userId === params.session.user.id);
  const target = ownedSessions.find((item) => computeSessionRef(item) === params.sessionId);

  if (!target) {
    throw new AccountSecurityError(
      "Không tìm thấy phiên đăng nhập cần thu hồi.",
      404,
      "SESSION_NOT_FOUND",
    );
  }

  const isCurrent =
    target.token === params.session.session.token ||
    (Boolean(target.id) && target.id === params.session.session.id);

  if (isCurrent) {
    throw new AccountSecurityError(
      "Không thể thu hồi phiên hiện tại bằng thao tác này.",
      400,
      "CANNOT_REVOKE_CURRENT_SESSION",
    );
  }

  try {
    await revokeSession(params.headers, target.token);
  } catch (err) {
    const info = getAuthErrorInfo(err);
    throw new AccountSecurityError(info.message, info.statusCode, info.code);
  }

  await bumpUserUpdatedAt(params.session.user.id, now);
  await writeSecurityAuditLog({
    userId: params.session.user.id,
    action: "auth.session_revoked",
    targetType: "session",
    targetId: null,
    headers: params.headers,
    metadata: {
      revokedSessionId: params.sessionId,
      deviceLabel: parseUserAgentSummary(target.userAgent).label,
      maskedIp: maskIpAddress(target.ipAddress),
    },
  });

  return { revokedSessionId: params.sessionId };
}

/**
 * Revokes all sessions for the authenticated user except the current session.
 */
export async function revokeAllOtherSessions(
  params: { session: VerifiedSession; headers: Headers },
  deps: AccountSecurityServiceDeps = {},
): Promise<{ revokedCount: number }> {
  const now = deps.now ? deps.now() : new Date();
  const listSessions = deps.listSessions ?? defaultListSessions;
  const revokeOtherSessions = deps.revokeOtherSessions ?? defaultRevokeOtherSessions;

  const rawSessions = await listSessions(params.headers);
  const otherSessionsCount = rawSessions.filter(
    (item) =>
      item.userId === params.session.user.id &&
      item.token !== params.session.session.token &&
      item.id !== params.session.session.id,
  ).length;

  try {
    await revokeOtherSessions(params.headers);
  } catch (err) {
    const info = getAuthErrorInfo(err);
    throw new AccountSecurityError(info.message, info.statusCode, info.code);
  }

  await bumpUserUpdatedAt(params.session.user.id, now);
  await writeSecurityAuditLog({
    userId: params.session.user.id,
    action: "auth.other_sessions_revoked",
    targetType: "user",
    targetId: params.session.user.id,
    headers: params.headers,
    metadata: { revokedCount: otherSessionsCount },
  });

  return { revokedCount: otherSessionsCount };
}

/**
 * Changes the authenticated credential user's password and revokes all other active sessions.
 */
export async function changeUserPassword(
  params: {
    session: VerifiedSession;
    headers: Headers;
    currentPassword: string;
    newPassword: string;
  },
  deps: AccountSecurityServiceDeps = {},
): Promise<{ changed: true }> {
  const now = deps.now ? deps.now() : new Date();
  const changePassword = deps.changePassword ?? defaultChangePassword;

  try {
    await changePassword(params.headers, {
      currentPassword: params.currentPassword,
      newPassword: params.newPassword,
      revokeOtherSessions: true,
    });
  } catch (err) {
    const info = getAuthErrorInfo(err);
    throw new AccountSecurityError(info.message, info.statusCode, info.code);
  }

  await bumpUserUpdatedAt(params.session.user.id, now);
  await writeSecurityAuditLog({
    userId: params.session.user.id,
    action: "auth.password_changed",
    targetType: "user",
    targetId: params.session.user.id,
    headers: params.headers,
    metadata: { revokedOtherSessions: true },
  });

  return { changed: true };
}

/**
 * Sets a local credential password for an OAuth-only user via Better Auth's server-only `setPassword`.
 * Rejects with `409 PASSWORD_ALREADY_SET` if the user already has a credential password.
 */
export async function setOAuthUserLocalPassword(
  params: {
    session: VerifiedSession;
    headers: Headers;
    newPassword: string;
  },
  deps: AccountSecurityServiceDeps = {},
): Promise<{ passwordSet: true }> {
  const now = deps.now ? deps.now() : new Date();
  const setPassword = deps.setPassword ?? defaultSetPassword;

  const userAccounts = await db
    .select({
      providerId: accounts.providerId,
      password: accounts.password,
    })
    .from(accounts)
    .where(eq(accounts.userId, params.session.user.id));

  const alreadyHasPassword = userAccounts.some(
    (acc) => acc.providerId === "credential" && Boolean(acc.password),
  );
  if (alreadyHasPassword) {
    throw new AccountSecurityError(
      "Tài khoản đã có mật khẩu cục bộ. Hãy sử dụng chức năng đổi mật khẩu.",
      409,
      "PASSWORD_ALREADY_SET",
    );
  }

  try {
    await setPassword(params.headers, { newPassword: params.newPassword });
  } catch (err) {
    const info = getAuthErrorInfo(err);
    const statusCode = info.code === "PASSWORD_ALREADY_SET" ? 409 : info.statusCode;
    throw new AccountSecurityError(info.message, statusCode, info.code);
  }

  await bumpUserUpdatedAt(params.session.user.id, now);
  await writeSecurityAuditLog({
    userId: params.session.user.id,
    action: "auth.password_set",
    targetType: "user",
    targetId: params.session.user.id,
    headers: params.headers,
  });

  return { passwordSet: true };
}

/**
 * Initiates Better Auth's native 2-step email change flow (rate-limited under bucket `auth`).
 */
export async function requestUserEmailChange(
  params: {
    session: VerifiedSession;
    headers: Headers;
    newEmail: string;
  },
  deps: AccountSecurityServiceDeps = {},
): Promise<{ requested: true; requiresOldEmailConfirmation: boolean }> {
  const rateLimit = deps.rateLimit ?? checkRateLimit;
  const changeEmail = deps.changeEmail ?? defaultChangeEmail;

  const limitResult = await rateLimit("auth", `email_change:${params.session.user.id}`);
  if (!limitResult.allowed) {
    throw new AccountSecurityError(
      "Bạn đã gửi quá nhiều yêu cầu đổi email. Vui lòng thử lại sau ít phút.",
      429,
      "RATE_LIMITED",
    );
  }

  const normalizedNew = params.newEmail.trim().toLowerCase();
  const normalizedCurrent = params.session.user.email.trim().toLowerCase();
  if (normalizedNew === normalizedCurrent) {
    throw new AccountSecurityError(
      "Email mới phải khác với địa chỉ email hiện tại.",
      400,
      "EMAIL_UNCHANGED",
    );
  }

  try {
    await changeEmail(params.headers, {
      newEmail: normalizedNew,
      callbackURL: EMAIL_CHANGE_CALLBACK_URL,
    });
  } catch (err) {
    const info = getAuthErrorInfo(err);
    throw new AccountSecurityError(info.message, info.statusCode, info.code);
  }

  await writeSecurityAuditLog({
    userId: params.session.user.id,
    action: "auth.email_change_requested",
    targetType: "user",
    targetId: params.session.user.id,
    headers: params.headers,
    metadata: {
      fromEmail: normalizedCurrent,
      toEmail: normalizedNew,
    },
  });

  return {
    requested: true,
    requiresOldEmailConfirmation: params.session.user.emailVerified,
  };
}

/**
 * Regenerates 2FA backup codes (invalidating all previous codes) after verifying account password.
 */
export async function regenerateUserBackupCodes(
  params: {
    session: VerifiedSession;
    headers: Headers;
    password: string;
  },
  deps: AccountSecurityServiceDeps = {},
): Promise<{ backupCodes: string[] }> {
  const generateBackupCodes = deps.generateBackupCodes ?? defaultGenerateBackupCodes;

  if (!params.session.user.twoFactorEnabled) {
    throw new AccountSecurityError(
      "Xác thực hai lớp (2FA) chưa được bật trên tài khoản này.",
      400,
      "TWO_FACTOR_NOT_ENABLED",
    );
  }

  let backupCodes: string[];
  try {
    const result = await generateBackupCodes(params.headers, { password: params.password });
    backupCodes = result.backupCodes;
  } catch (err) {
    const info = getAuthErrorInfo(err);
    throw new AccountSecurityError(info.message, info.statusCode, info.code);
  }

  await writeSecurityAuditLog({
    userId: params.session.user.id,
    action: "auth.backup_codes_regenerated",
    targetType: "user",
    targetId: params.session.user.id,
    headers: params.headers,
    metadata: { codeCount: backupCodes.length },
  });

  return { backupCodes };
}
