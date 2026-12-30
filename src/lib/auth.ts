import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { emailOTP } from "better-auth/plugins/email-otp";
import { jwt } from "better-auth/plugins/jwt";
import { organization } from "better-auth/plugins/organization";
import { twoFactor } from "better-auth/plugins/two-factor";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { auditLogs, notifications, users } from "@/db/schema";
import {
  clearExpiredTimedBanIfDue,
  isUserActivelyBanned,
  isUserTimedBanExpired,
} from "@/features/auth/ban-expiry";
import { handleNewDeviceLoginAlert } from "@/features/auth/new-device-alert";
import { ac, orgRoles } from "@/features/auth/permissions";
import { extractRequestConsentMeta } from "@/lib/consent-context";
import {
  renderChangeEmailConfirmationEmail,
  renderChangeEmailVerificationEmail,
  renderOrgInviteEmail,
  renderOtpEmail,
} from "@/lib/email-templates";
import { getServerEnv, type ServerEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { sendEmail } from "@/lib/mail";
import {
  createBetterAuthSecondaryStorage,
  getRedisClient,
  normalizeSecondaryStorageValue,
  withRedisTimeout,
} from "@/lib/redis";

const env = getServerEnv();
const appOrigin = env.APP_URL.replace(/\/+$/, "");
const REVOKED_SESSIONS_TTL_SECONDS = 7 * 24 * 60 * 60;
const MAX_LOCAL_COUNTERS = 10_000;

interface MemoryCounter {
  count: number;
  expiresAt: number | null;
}

function pruneExpiredCounters(store: Map<string, MemoryCounter>, now: number): void {
  for (const [entryKey, entry] of store.entries()) {
    if (entry.expiresAt !== null && entry.expiresAt <= now) {
      store.delete(entryKey);
    }
  }
}

function evictLocalCountersIfFull(store: Map<string, MemoryCounter>, now: number): void {
  if (store.size < MAX_LOCAL_COUNTERS) {
    return;
  }
  pruneExpiredCounters(store, now);
  while (store.size >= MAX_LOCAL_COUNTERS) {
    const oldestKey = store.keys().next().value;
    if (oldestKey === undefined) {
      break;
    }
    store.delete(oldestKey);
  }
}

/**
 * Adapts src/lib/redis.ts SecondaryStorage to Better Auth 1.7's full contract
 * (adding getAndDelete and fixed-window increment for distributed rate limiting)
 * with bounded Upstash timeouts and fail-open local fallbacks.
 */
function buildAuthSecondaryStorage() {
  const base = createBetterAuthSecondaryStorage({ sharedMemory: true });
  const localCounters = new Map<string, MemoryCounter>();

  return {
    get: (key: string) => base.get(key),
    set: (key: string, value: string, ttl?: number) => base.set(key, value, ttl),
    delete: (key: string) => base.delete(key),
    async getAndDelete(key: string): Promise<string | null> {
      const redis = getRedisClient();
      if (redis) {
        try {
          const value = await withRedisTimeout(
            redis.getdel<unknown>(key),
            "authSecondaryStorage.getAndDelete"
          );
          return normalizeSecondaryStorageValue(value);
        } catch (err) {
          logger.warn(
            { err },
            "Upstash Redis authSecondaryStorage.getAndDelete failed; failing open to null"
          );
          return null;
        }
      }
      const value = await base.get(key);
      if (value !== null) {
        await base.delete(key);
      }
      return value;
    },
    async increment(key: string, ttl: number): Promise<number> {
      const redis = getRedisClient();
      if (redis) {
        try {
          const count = await withRedisTimeout(
            redis.incr(key),
            "authSecondaryStorage.increment.incr"
          );
          if (count === 1 && ttl > 0) {
            await withRedisTimeout(
              redis.expire(key, Math.ceil(ttl)),
              "authSecondaryStorage.increment.expire"
            );
          }
          return count;
        } catch (err) {
          logger.warn(
            { err },
            "Upstash Redis authSecondaryStorage.increment failed; falling back to bounded localCounters"
          );
        }
      }

      const now = Date.now();
      const existing = localCounters.get(key);
      if (!existing || (existing.expiresAt !== null && existing.expiresAt <= now)) {
        if (!existing) {
          evictLocalCountersIfFull(localCounters, now);
        } else {
          localCounters.delete(key);
        }
        const expiresAt = ttl > 0 ? now + ttl * 1000 : null;
        localCounters.set(key, { count: 1, expiresAt });
        return 1;
      }

      existing.count += 1;
      return existing.count;
    },
  };
}

const authSecondaryStorage = buildAuthSecondaryStorage();

function parseActiveSessionTokens(raw: unknown): string[] {
  let parsed: unknown = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) {
    return [];
  }
  const tokens = new Set<string>();
  for (const entry of parsed) {
    if (entry && typeof entry === "object" && "token" in entry) {
      const token = (entry as { token?: unknown }).token;
      if (typeof token === "string" && token.length > 0) {
        tokens.add(token);
      }
    }
  }
  return Array.from(tokens);
}

/**
 * Purges all cached Better Auth secondaryStorage session entries for a user
 * (both individual session token keys and `active-sessions-${userId}`) and stamps
 * `revoked-sessions-before-${userId}` so deleted/banned accounts cannot reuse Redis sessions.
 */
export async function revokeUserSecondarySessions(userId: string): Promise<number> {
  const listKey = `active-sessions-${userId}`;
  const rawList = await authSecondaryStorage.get(listKey);
  const tokens = parseActiveSessionTokens(rawList);

  await Promise.all([
    ...tokens.map((token) => authSecondaryStorage.delete(token)),
    authSecondaryStorage.delete(listKey),
    authSecondaryStorage.set(
      `revoked-sessions-before-${userId}`,
      String(Date.now()),
      REVOKED_SESSIONS_TTL_SECONDS,
    ),
  ]);

  return tokens.length;
}

/**
 * Reads `revoked-sessions-before-${userId}` from secondaryStorage safely (fail-open).
 * Returns the epoch-ms timestamp before which sessions were revoked, or null if absent/unavailable.
 */
export async function getUserSessionRevocationStamp(userId: string): Promise<number | null> {
  try {
    const raw = await authSecondaryStorage.get(`revoked-sessions-before-${userId}`);
    if (raw === null || raw === undefined) {
      return null;
    }
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch (err) {
    logger.warn({ err }, "Failed to read user session revocation stamp; failing open");
    return null;
  }
}

const OTP_PURPOSE_LABELS: Record<string, string> = {
  "sign-in": "Đăng nhập tài khoản VN.ITJobs",
  "email-verification": "Xác thực địa chỉ email",
  "forget-password": "Đặt lại mật khẩu",
  "change-email": "Xác nhận đổi địa chỉ email",
};

const ROLE_LABELS: Record<string, string> = {
  owner: "Chủ sở hữu (Owner)",
  company_admin: "Quản trị công ty (Company Admin)",
  recruiter: "HR Recruiter",
  hiring_manager: "Hiring Manager / Interviewer",
};

export interface AuthSocialProvidersConfig {
  google?: {
    clientId: string;
    clientSecret: string;
  };
  github?: {
    clientId: string;
    clientSecret: string;
    scope: string[];
  };
}

export interface AuthAccountLinkingConfig {
  enabled: true;
  trustedProviders: string[];
  requireLocalEmailVerified: true;
  allowDifferentEmails: false;
}

/**
 * Dynamically builds Better Auth `socialProviders` for Google and/or GitHub
 * whenever each provider's client ID and client secret are both present.
 */
export function buildSocialProviders(
  envConfig: Pick<
    ServerEnv,
    "GOOGLE_CLIENT_ID" | "GOOGLE_CLIENT_SECRET" | "GITHUB_CLIENT_ID" | "GITHUB_CLIENT_SECRET"
  >
): AuthSocialProvidersConfig | undefined {
  const providers: AuthSocialProvidersConfig = {};

  if (envConfig.GOOGLE_CLIENT_ID && envConfig.GOOGLE_CLIENT_SECRET) {
    providers.google = {
      clientId: envConfig.GOOGLE_CLIENT_ID,
      clientSecret: envConfig.GOOGLE_CLIENT_SECRET,
    };
  }

  if (envConfig.GITHUB_CLIENT_ID && envConfig.GITHUB_CLIENT_SECRET) {
    providers.github = {
      clientId: envConfig.GITHUB_CLIENT_ID,
      clientSecret: envConfig.GITHUB_CLIENT_SECRET,
      scope: ["read:user", "user:email"],
    };
  }

  return Object.keys(providers).length > 0 ? providers : undefined;
}

/**
 * PM-003 OAuth Pre-Hijacking guard:
 * - `trustedProviders: []` prevents silent implicit linking for untrusted IdPs.
 * - `requireLocalEmailVerified: true` prevents pre-registered unverified local accounts
 *   from absorbing a victim's OAuth identity on first sign-in.
 * - `allowDifferentEmails: false` enforces identical email on explicit account linking.
 */
export function buildAuthAccountLinkingConfig(): AuthAccountLinkingConfig {
  return {
    enabled: true,
    trustedProviders: [],
    requireLocalEmailVerified: true,
    allowDifferentEmails: false,
  };
}

const socialProviders = buildSocialProviders(env);

const trustedOrigins =
  process.env.NODE_ENV !== "production"
    ? Array.from(
        new Set([
          appOrigin,
          env.BETTER_AUTH_URL.replace(/\/+$/, ""),
          "http://localhost:3000",
          "http://127.0.0.1:3000",
        ]),
      )
    : [appOrigin];

function rewriteEmailChangeCompletedCallback(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const cb = parsed.searchParams.get("callbackURL");
    if (cb && cb.includes("emailChange=step")) {
      parsed.searchParams.set("callbackURL", cb.replace("emailChange=step", "emailChange=completed"));
      return parsed.toString();
    }
  } catch {
    // Keep original URL if parsing fails
  }
  return rawUrl;
}

export const auth = betterAuth({
  appName: "VN.ITJobs",
  baseURL: env.BETTER_AUTH_URL,
  trustedOrigins,
  secret: env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, {
    provider: "pg",
    usePlural: true,
    // Better Auth's usePlural: true appends "s" to "jwks" -> "jwkss"; alias it back to schema.jwks
    schema: {
      ...schema,
      jwkss: schema.jwks,
    },
  }),
  advanced: {
    database: {
      // Mandatory for Supabase Realtime auth.uid() UUID compatibility
      generateId: "uuid",
    },
    ipAddress: {
      // Prioritize Vercel Edge's unspoofable single-IP header so spoofed X-Forwarded-For chains
      // never collapse Better Auth's rate-limiter into the shared "no-trusted-ip" bucket.
      ipAddressHeaders: [
        "x-vercel-forwarded-for",
        "cf-connecting-ip",
        "x-real-ip",
        "x-forwarded-for",
      ],
    },
  },
  user: {
    fields: {
      // Drizzle adapter indexes table columns by JS property name (avatarUrl -> avatar_url)
      image: "avatarUrl",
    },
    changeEmail: {
      enabled: true,
      updateEmailWithoutVerification: false,
      sendChangeEmailConfirmation: async ({ user, newEmail, url }) => {
        const rendered = renderChangeEmailConfirmationEmail({
          userName: user.name,
          currentEmail: user.email,
          newEmail,
          confirmUrl: url,
        });
        // Always await email delivery on Vercel Serverless (no fire-and-forget)
        await sendEmail({
          to: user.email,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
        });
      },
    },
    additionalFields: {
      phone: {
        type: "string",
        required: false,
      },
      platformRole: {
        type: "string",
        required: false,
        defaultValue: "user",
        input: false,
      },
      bannedAt: {
        type: "date",
        required: false,
        input: false,
      },
      banExpiresAt: {
        type: "date",
        required: false,
        input: false,
      },
      banReason: {
        type: "string",
        required: false,
        input: false,
      },
      deletedAt: {
        type: "date",
        required: false,
        input: false,
      },
    },
  },
  session: {
    cookieCache: {
      enabled: true,
      maxAge: 5 * 60,
    },
  },
  databaseHooks: {
    session: {
      create: {
        before: async (session) => {
          const [dbUser] = await db
            .select({
              bannedAt: users.bannedAt,
              banExpiresAt: users.banExpiresAt,
              deletedAt: users.deletedAt,
            })
            .from(users)
            .where(eq(users.id, session.userId))
            .limit(1);

          if (!dbUser || dbUser.deletedAt !== null) {
            throw new APIError("FORBIDDEN", {
              code: "ACCOUNT_INACTIVE",
              message: "Tài khoản không còn hoạt động trên hệ thống.",
            });
          }

          const now = new Date();
          if (isUserTimedBanExpired(dbUser, now)) {
            const cleared = await clearExpiredTimedBanIfDue(session.userId, now);
            if (cleared) {
              dbUser.bannedAt = null;
              dbUser.banExpiresAt = null;
            }
          }

          if (isUserActivelyBanned(dbUser, now)) {
            throw new APIError("FORBIDDEN", {
              code: "ACCOUNT_SUSPENDED",
              message:
                "Tài khoản của bạn đã bị tạm khóa. Vui lòng kiểm tra email hoặc liên hệ bộ phận hỗ trợ.",
            });
          }

          return { data: session };
        },
        after: async (session) => {
          // Fail-open hybrid alert (Redis/Resend outages never block sign-in)
          await handleNewDeviceLoginAlert(session);
        },
      },
    },
  },
  emailVerification: {
    sendVerificationEmail: async ({ user, url }) => {
      const verifyUrl = rewriteEmailChangeCompletedCallback(url);
      const rendered = renderChangeEmailVerificationEmail({
        userName: user.name,
        newEmail: user.email,
        verifyUrl,
      });
      // Always await email delivery on Vercel Serverless (no fire-and-forget)
      await sendEmail({
        to: user.email,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      });
    },
    afterEmailVerification: async (user, request) => {
      try {
        const meta = extractRequestConsentMeta(request?.headers);
        await db.insert(auditLogs).values({
          actorUserId: user.id,
          action: "auth.email_changed",
          targetType: "user",
          targetId: user.id,
          ipHash: meta.ipHash,
          userAgent: meta.userAgent,
          metadataJson: { email: user.email },
        });
        await db.insert(notifications).values({
          userId: user.id,
          type: "security.email_changed",
          title: "Địa chỉ email tài khoản đã được cập nhật",
          bodyPlain: `Email tài khoản của bạn đã được cập nhật và xác minh thành công sang ${user.email}.`,
          actionUrl: "/candidate/settings/security?emailChange=completed",
          payloadJson: { email: user.email },
        });
      } catch (err) {
        logger.warn({ err, userId: user.id }, "afterEmailVerification side-effect failed");
      }
    },
  },
  secondaryStorage: authSecondaryStorage,
  rateLimit: {
    storage: "secondary-storage",
  },
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: false,
  },
  account: {
    accountLinking: buildAuthAccountLinkingConfig(),
  },
  socialProviders,
  plugins: [
    emailOTP({
      async sendVerificationOTP({ email, otp, type }) {
        const rendered = renderOtpEmail({
          otp,
          purpose: OTP_PURPOSE_LABELS[type] ?? "Xác thực tài khoản VN.ITJobs",
          expiresMinutes: 5,
        });
        // Always await email delivery on Vercel Serverless (no fire-and-forget)
        await sendEmail({
          to: email,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
        });
      },
    }),
    twoFactor({
      issuer: "VN.ITJobs",
    }),
    organization({
      ac,
      roles: orgRoles,
      disableOrganizationDeletion: true,
      schema: {
        organization: {
          fields: {
            logo: "logoUrl",
          },
        },
        invitation: {
          fields: {
            inviterId: "invitedBy",
          },
        },
      },
      async sendInvitationEmail(data) {
        const acceptUrl = `${appOrigin}/workspace/invitations/${data.id}`;
        const rendered = renderOrgInviteEmail({
          orgName: data.organization.name,
          inviterName: data.inviter.user.name,
          roleLabel: ROLE_LABELS[data.role] ?? data.role,
          acceptUrl,
        });
        await sendEmail({
          to: data.email,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
        });
      },
    }),
    jwt({
      // Only mint ES256 JWTs on explicit /api/auth/token & /api/realtime/token calls;
      // prevents Better Auth's /get-session after-hook from invoking async definePayload on every session read.
      disableSettingJwtHeader: true,
      jwks: {
        keyPairConfig: {
          alg: "ES256",
        },
      },
      jwt: {
        issuer: appOrigin,
        audience: appOrigin,
        expirationTime: "15m",
        definePayload: async ({ user }) => {
          const [dbUser] = await db
            .select({
              platformRole: users.platformRole,
              bannedAt: users.bannedAt,
              banExpiresAt: users.banExpiresAt,
              deletedAt: users.deletedAt,
            })
            .from(users)
            .where(eq(users.id, user.id))
            .limit(1);

          const now = new Date();
          if (dbUser && dbUser.deletedAt === null && isUserTimedBanExpired(dbUser, now)) {
            const cleared = await clearExpiredTimedBanIfDue(user.id, now);
            if (cleared) {
              dbUser.bannedAt = null;
              dbUser.banExpiresAt = null;
            }
          }

          if (!dbUser || dbUser.deletedAt !== null || isUserActivelyBanned(dbUser, now)) {
            throw new APIError("FORBIDDEN", {
              code: "ACCOUNT_INACTIVE",
              message: "Account is inactive",
            });
          }

          return {
            sub: user.id,
            role: "authenticated",
            platform_role: dbUser.platformRole,
          };
        },
      },
      schema: {
        jwks: {
          modelName: "jwks",
        },
      },
    }),
    // nextCookies() MUST remain the final plugin so Set-Cookie headers propagate in Next.js Server Actions
    nextCookies(),
  ],
});

export type AuthInstance = typeof auth;
export type AuthSession = typeof auth.$Infer.Session;
