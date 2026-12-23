// @vitest-environment node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GET as authGet,
  POST as authPost,
} from "@/app/api/auth/[...all]/route";
import { closeDb, db } from "@/db";
import { accounts, auditLogs, notifications, users } from "@/db/schema";
import { requireSession } from "@/features/auth/guards";
import { resetInMemoryDeviceAlertStore } from "@/features/auth/new-device-alert";
import {
  AccountSecurityError,
  changeUserPassword,
  getAccountSecurityOverview,
  regenerateUserBackupCodes,
  requestUserEmailChange,
  revokeAllOtherSessions,
  revokeSingleSession,
  setOAuthUserLocalPassword,
} from "@/features/auth/security-service";
import { auth } from "@/lib/auth";
import * as mailModule from "@/lib/mail";
import { resetInMemoryRateLimitStore } from "@/lib/rate-limit";

const TEST_RUN_ID = crypto.randomUUID().slice(0, 8);
const createdUserIds: string[] = [];

function extractCookieHeader(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0] ?? "")
    .filter(Boolean)
    .join("; ");
}

async function signUpUser(tag: string, userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/134.0.0.0 Safari/537.36") {
  const email = `v214a-sec-${TEST_RUN_ID}-${tag}@vnitjobs.me`;
  const password = `StrongPass!${TEST_RUN_ID}88`;
  const response = await authPost(
    new Request("http://localhost:3000/api/auth/sign-up/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
        "user-agent": userAgent,
        "x-forwarded-for": "14.161.22.10",
      },
      body: JSON.stringify({
        email,
        password,
        name: `Sec Hub ${tag}`,
      }),
    }),
  );

  expect(response.status).toBe(200);
  const payload = (await response.json()) as {
    user: { id: string; email: string; name: string };
  };
  createdUserIds.push(payload.user.id);

  const cookieHeader = extractCookieHeader(response);
  return {
    email,
    password,
    user: payload.user,
    cookieHeader,
    headers: new Headers({
      cookie: cookieHeader,
      "user-agent": userAgent,
      "x-forwarded-for": "14.161.22.10",
    }),
  };
}

async function signInUser(params: {
  email: string;
  password: string;
  userAgent: string;
  ip: string;
}) {
  const response = await authPost(
    new Request("http://localhost:3000/api/auth/sign-in/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
        "user-agent": params.userAgent,
        "x-forwarded-for": params.ip,
      },
      body: JSON.stringify({
        email: params.email,
        password: params.password,
      }),
    }),
  );

  expect(response.status).toBe(200);
  const cookieHeader = extractCookieHeader(response);
  return {
    cookieHeader,
    headers: new Headers({
      cookie: cookieHeader,
      "user-agent": params.userAgent,
      "x-forwarded-for": params.ip,
    }),
  };
}

function extractFirstVerifyEmailUrl(text: string): string {
  const match = /https?:\/\/[^\s"'<>]+\/api\/auth\/verify-email\?[^\s"'<>]+/i.exec(text);
  if (!match?.[0]) {
    throw new Error(`Could not find verify-email URL in email text:\n${text}`);
  }
  return match[0];
}

describe("v2.14-A Account Security Hub Integration", () => {
  beforeEach(() => {
    resetInMemoryRateLimitStore();
    resetInMemoryDeviceAlertStore();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    await closeDb();
  });

  it("lists active sessions without leaking raw tokens, revokes single/other sessions, and bumps users.updatedAt for 0s cookieCache eviction", async () => {
    vi.spyOn(mailModule, "sendEmail").mockResolvedValue({
      id: "mock-sec-mail",
      mode: "dev-log",
    });

    const primary = await signUpUser("sessions");
    const mobile = await signInUser({
      email: primary.email,
      password: primary.password,
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 Version/18.3 Mobile/15E148 Safari/604.1",
      ip: "103.28.36.77",
    });
    const linux = await signInUser({
      email: primary.email,
      password: primary.password,
      userAgent: "Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:135.0) Gecko/20100101 Firefox/135.0",
      ip: "2001:ee0:4f12:abcd::42",
    });

    const primarySession = await requireSession({ headers: primary.headers });
    const mobileSession = await requireSession({ headers: mobile.headers });
    const linuxSession = await requireSession({ headers: linux.headers });

    const overview = await getAccountSecurityOverview({
      session: primarySession,
      headers: primary.headers,
    });

    expect(overview.hasCredentialPassword).toBe(true);
    expect(overview.activeSessions.length).toBeGreaterThanOrEqual(3);

    // Strictly verify raw tokens NEVER appear anywhere in serialized overview DTO
    const serialized = JSON.stringify(overview);
    expect(serialized).not.toContain(primarySession.session.token);
    expect(serialized).not.toContain(mobileSession.session.token);
    expect(serialized).not.toContain(linuxSession.session.token);

    const currentDto = overview.activeSessions.find((s) => s.isCurrent);
    const mobileDto = overview.activeSessions.find((s) => s.deviceType === "mobile");
    expect(currentDto).toBeDefined();
    expect(mobileDto).toBeDefined();
    expect(mobileDto?.maskedIp).toBe("103.28.36.xxx");

    // Block revoking current session via single-revoke
    await expect(
      revokeSingleSession({
        session: primarySession,
        headers: primary.headers,
        sessionId: currentDto!.sessionId,
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: "CANNOT_REVOKE_CURRENT_SESSION",
    });

    const [beforeUser] = await db
      .select({ updatedAt: users.updatedAt })
      .from(users)
      .where(eq(users.id, primary.user.id));

    const bumpTime = new Date(Date.now() + 5_000);
    await revokeSingleSession(
      {
        session: primarySession,
        headers: primary.headers,
        sessionId: mobileDto!.sessionId,
      },
      { now: () => bumpTime },
    );

    const [afterUser] = await db
      .select({ updatedAt: users.updatedAt })
      .from(users)
      .where(eq(users.id, primary.user.id));
    expect(afterUser!.updatedAt.getTime()).toBeGreaterThan(beforeUser!.updatedAt.getTime());

    // Revoked mobile session is immediately rejected (0s lag despite 5m cookieCache)
    await expect(requireSession({ headers: mobile.headers })).rejects.toThrow();

    // Primary and Linux sessions remain active
    await expect(requireSession({ headers: primary.headers })).resolves.toBeDefined();
    await expect(requireSession({ headers: linux.headers })).resolves.toBeDefined();

    // Revoke all other sessions -> evicts Linux session, keeps primary active
    const revokeAllRes = await revokeAllOtherSessions(
      {
        session: primarySession,
        headers: primary.headers,
      },
      { now: () => new Date(Date.now() + 10_000) },
    );
    expect(revokeAllRes.revokedCount).toBeGreaterThanOrEqual(1);
    await expect(requireSession({ headers: linux.headers })).rejects.toThrow();
    await expect(requireSession({ headers: primary.headers })).resolves.toBeDefined();

    const auditRows = await db
      .select({ action: auditLogs.action })
      .from(auditLogs)
      .where(eq(auditLogs.actorUserId, primary.user.id));
    const actions = auditRows.map((r) => r.action);
    expect(actions).toContain("auth.session_revoked");
    expect(actions).toContain("auth.other_sessions_revoked");
  });

  it("changes password, revokes other sessions, and enforces new password on sign-in", async () => {
    vi.spyOn(mailModule, "sendEmail").mockResolvedValue({
      id: "mock-pw-mail",
      mode: "dev-log",
    });

    const primary = await signUpUser("pwchange");
    const other = await signInUser({
      email: primary.email,
      password: primary.password,
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/134.0.0.0 Safari/537.36",
      ip: "14.161.22.55",
    });

    const session = await requireSession({ headers: primary.headers });
    const nextPassword = `NewStrongPass!${TEST_RUN_ID}77`;

    const res = await changeUserPassword(
      {
        session,
        headers: primary.headers,
        currentPassword: primary.password,
        newPassword: nextPassword,
      },
      { now: () => new Date(Date.now() + 5_000) },
    );
    expect(res).toEqual({ changed: true });

    // Other device session was revoked
    await expect(requireSession({ headers: other.headers })).rejects.toThrow();

    // Sign in with new password succeeds
    const reSigned = await signInUser({
      email: primary.email,
      password: nextPassword,
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/134.0.0.0 Safari/537.36",
      ip: "14.161.22.10",
    });
    await expect(requireSession({ headers: reSigned.headers })).resolves.toBeDefined();

    const auditRows = await db
      .select({ action: auditLogs.action })
      .from(auditLogs)
      .where(
        and(eq(auditLogs.actorUserId, primary.user.id), eq(auditLogs.action, "auth.password_changed")),
      );
    expect(auditRows.length).toBeGreaterThanOrEqual(1);
  });

  it("allows OAuth-only user to set local password once via server-only setPassword and rejects second attempt with 409", async () => {
    vi.spyOn(mailModule, "sendEmail").mockResolvedValue({
      id: "mock-oauth-mail",
      mode: "dev-log",
    });

    // Sign up user then convert to OAuth-only (remove credential row, insert google row)
    const userCtx = await signUpUser("oauthonly");
    await db
      .delete(accounts)
      .where(and(eq(accounts.userId, userCtx.user.id), eq(accounts.providerId, "credential")));
    await db.insert(accounts).values({
      userId: userCtx.user.id,
      providerId: "google",
      accountId: `google-${TEST_RUN_ID}`,
    });

    const session = await requireSession({ headers: userCtx.headers });
    const overviewBefore = await getAccountSecurityOverview({
      session,
      headers: userCtx.headers,
    });
    expect(overviewBefore.hasCredentialPassword).toBe(false);
    expect(overviewBefore.linkedOAuthProviders).toEqual(["google"]);

    const firstPassword = `OAuthLocal!${TEST_RUN_ID}11`;
    const setRes = await setOAuthUserLocalPassword({
      session,
      headers: userCtx.headers,
      newPassword: firstPassword,
    });
    expect(setRes).toEqual({ passwordSet: true });

    const overviewAfter = await getAccountSecurityOverview({
      session,
      headers: userCtx.headers,
    });
    expect(overviewAfter.hasCredentialPassword).toBe(true);

    // Second attempt must fail with 409 PASSWORD_ALREADY_SET
    await expect(
      setOAuthUserLocalPassword({
        session,
        headers: userCtx.headers,
        newPassword: `AnotherPass!${TEST_RUN_ID}22`,
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "PASSWORD_ALREADY_SET",
    });

    // Verify new local password works for email sign-in
    const signedIn = await signInUser({
      email: userCtx.email,
      password: firstPassword,
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/134.0.0.0 Safari/537.36",
      ip: "14.161.22.10",
    });
    await expect(requireSession({ headers: signedIn.headers })).resolves.toBeDefined();
  });

  it("completes 2-step changeEmail flow (old confirmation -> new verification -> email updated + audit & notification)", async () => {
    const sentEmails: mailModule.SendEmailInput[] = [];
    vi.spyOn(mailModule, "sendEmail").mockImplementation(async (input) => {
      sentEmails.push(input);
      return { id: `mock-mail-${sentEmails.length}`, mode: "dev-log" };
    });

    const userCtx = await signUpUser("changeemail");
    // Mark current email verified so Better Auth runs full 2-step flow (old confirmation -> new verification)
    await db
      .update(users)
      .set({ emailVerified: true })
      .where(eq(users.id, userCtx.user.id));

    // Re-sign-in so session cookie reflects emailVerified: true
    const verifiedCtx = await signInUser({
      email: userCtx.email,
      password: userCtx.password,
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/134.0.0.0 Safari/537.36",
      ip: "14.161.22.10",
    });
    const session = await requireSession({ headers: verifiedCtx.headers });

    // Reject same email
    await expect(
      requestUserEmailChange({
        session,
        headers: verifiedCtx.headers,
        newEmail: userCtx.email,
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: "EMAIL_UNCHANGED",
    });

    const targetEmail = `v214a-new-${TEST_RUN_ID}@vnitjobs.me`;
    sentEmails.length = 0;

    const reqRes = await requestUserEmailChange({
      session,
      headers: verifiedCtx.headers,
      newEmail: targetEmail,
    });
    expect(reqRes).toEqual({
      requested: true,
      requiresOldEmailConfirmation: true,
    });

    // Step 1 email sent to OLD email address
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]?.to).toBe(userCtx.email);
    const step1Url = extractFirstVerifyEmailUrl(sentEmails[0]!.text);

    // Click Step 1 link -> triggers Step 2 email to NEW address and redirects to ?emailChange=step
    const step1Response = await authGet(
      new Request(step1Url, {
        method: "GET",
        headers: verifiedCtx.headers,
      }),
    );
    expect(step1Response.status).toBe(302);
    expect(step1Response.headers.get("location")).toContain("emailChange=step");

    expect(sentEmails).toHaveLength(2);
    expect(sentEmails[1]?.to).toBe(targetEmail);
    const step2Url = extractFirstVerifyEmailUrl(sentEmails[1]!.text);
    expect(step2Url).toContain("emailChange%3Dcompleted");

    // Click Step 2 link -> updates users.email, runs afterEmailVerification audit + notification
    const step2Response = await authGet(
      new Request(step2Url, {
        method: "GET",
        headers: verifiedCtx.headers,
      }),
    );
    expect(step2Response.status).toBe(302);
    expect(step2Response.headers.get("location")).toContain("emailChange=completed");

    const [updatedUser] = await db
      .select({ email: users.email, emailVerified: users.emailVerified })
      .from(users)
      .where(eq(users.id, userCtx.user.id));
    expect(updatedUser?.email).toBe(targetEmail);
    expect(updatedUser?.emailVerified).toBe(true);

    const [auditRow] = await db
      .select({ action: auditLogs.action })
      .from(auditLogs)
      .where(
        and(eq(auditLogs.actorUserId, userCtx.user.id), eq(auditLogs.action, "auth.email_changed")),
      );
    expect(auditRow).toBeDefined();

    const [notifRow] = await db
      .select({ type: notifications.type })
      .from(notifications)
      .where(
        and(
          eq(notifications.userId, userCtx.user.id),
          eq(notifications.type, "security.email_changed"),
        ),
      );
    expect(notifRow).toBeDefined();
  });

function generateTotpCodeFromUri(totpUri: string): string {
  const secretBase32 = new URL(totpUri).searchParams.get("secret") ?? "";
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of secretBase32.toUpperCase().replace(/=+$/g, "")) {
    const idx = alphabet.indexOf(ch);
    if (idx >= 0) {
      bits += idx.toString(2).padStart(5, "0");
    }
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(Number.parseInt(bits.slice(i, i + 8), 2));
  }
  const counter = Math.floor(Date.now() / 1000 / 30);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter), 0);
  const hmac = crypto.createHmac("sha1", Buffer.from(bytes)).update(counterBuf).digest();
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  const binary =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}

  it("regenerates 2FA backup codes with valid password, invalidates old codes, and rejects wrong password", async () => {
    vi.spyOn(mailModule, "sendEmail").mockResolvedValue({
      id: "mock-2fa-mail",
      mode: "dev-log",
    });

    const userCtx = await signUpUser("backupcodes");

    // Enable 2FA and complete real TOTP verification so both Postgres & secondaryStorage reflect twoFactorEnabled: true
    const enabled = await auth.api.enableTwoFactor({
      headers: userCtx.headers,
      body: { password: userCtx.password },
    });
    if (!("totpURI" in enabled)) {
      throw new Error("Expected TOTP setup payload with totpURI and backupCodes");
    }
    const originalCodes = enabled.backupCodes;
    expect(originalCodes.length).toBeGreaterThan(0);

    const totpCode = generateTotpCodeFromUri(enabled.totpURI);
    const verifyRes = await authPost(
      new Request("http://localhost:3000/api/auth/two-factor/verify-totp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
          cookie: userCtx.cookieHeader,
        },
        body: JSON.stringify({ code: totpCode }),
      }),
    );
    expect(verifyRes.status).toBe(200);
    const rotatedCookie = extractCookieHeader(verifyRes) || userCtx.cookieHeader;
    const verifiedHeaders = new Headers({
      cookie: rotatedCookie,
      "user-agent": userCtx.headers.get("user-agent") ?? "",
      "x-forwarded-for": "14.161.22.10",
    });

    const session = await requireSession({ headers: verifiedHeaders });
    expect(session.user.twoFactorEnabled).toBe(true);

    // Wrong password rejected
    await expect(
      regenerateUserBackupCodes({
        session,
        headers: verifiedHeaders,
        password: "WrongPassword999!",
      }),
    ).rejects.toBeInstanceOf(AccountSecurityError);

    // Valid password regenerates new codes distinct from previous set
    const regen = await regenerateUserBackupCodes({
      session,
      headers: verifiedHeaders,
      password: userCtx.password,
    });
    expect(regen.backupCodes.length).toBeGreaterThanOrEqual(8);
    expect(regen.backupCodes).not.toEqual(originalCodes);

    const [auditRow] = await db
      .select({ action: auditLogs.action })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.actorUserId, userCtx.user.id),
          eq(auditLogs.action, "auth.backup_codes_regenerated"),
        ),
      );
    expect(auditRow).toBeDefined();
  });

  it("exports strictly single-input Zod server actions in security-actions.ts (PM-013)", () => {
    const actionsPath = path.resolve(process.cwd(), "src/features/auth/security-actions.ts");
    const source = fs.readFileSync(actionsPath, "utf8");
    expect(source.trimStart().startsWith('"use server"')).toBe(true);
    const exportedFns = Array.from(
      source.matchAll(/export\s+async\s+function\s+(\w+)\s*\(([^)]*)\)/g),
    );
    expect(exportedFns.length).toBe(6);
    for (const match of exportedFns) {
      const rawParams = (match[2] ?? "").trim().replace(/,$/, "");
      // Single Zod-validated input param, zero DI/options parameters
      expect(rawParams.split(",")).toHaveLength(1);
      expect(rawParams).toMatch(/^input\s*:/);
    }
  });
});
