// @vitest-environment node
import crypto from "node:crypto";
import { and, eq, inArray, isNull, notInArray } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  currentHeaders: new Headers(),
  revalidatedPaths: [] as string[],
  sentEmails: [] as Array<{ to: string; subject: string; html: string; text?: string }>,
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => hoisted.currentHeaders),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn((path: string) => {
    hoisted.revalidatedPaths.push(path);
  }),
}));

vi.mock("@/lib/mail", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/mail")>();
  return {
    ...actual,
    sendEmail: vi.fn(async (input: { to: string; subject: string; html: string; text?: string }) => {
      hoisted.sentEmails.push(input);
      return { id: `mock-mail-${hoisted.sentEmails.length}`, mode: "dev-log" as const };
    }),
  };
});

import { GET as authGet, POST as authPost } from "@/app/api/auth/[...all]/route";
import { closeDb, db } from "@/db";
import { auditLogs, notifications, sessions, users } from "@/db/schema";
import {
  grantAdminStepUpForTests,
  resetAdminStepUpMemoryForTests,
} from "@/features/admin/step-up-service";
import {
  banUserAction,
  unbanUserAction,
  updateUserPlatformRoleAction,
} from "@/features/admin/users-actions";
import {
  banUser,
  listUsersForAdminPaginated,
  updateUserPlatformRole,
} from "@/features/admin/users-service";
import {
  AuthGuardError,
  requirePlatformAdmin,
  requireSuperAdmin,
} from "@/features/auth/guards";
import { revokeUserSecondarySessions } from "@/lib/auth";
import { resetInMemoryRateLimitStore } from "@/lib/rate-limit";

const TEST_RUN_ID = crypto.randomUUID().slice(0, 8);
const createdUserIds: string[] = [];

function extractCookieHeader(response: Response): string {
  const setCookies = response.headers.getSetCookie();
  return setCookies.map((cookie) => cookie.split(";")[0] ?? "").join("; ");
}

async function signUpUser(tag: string) {
  const email = `v29b-rbac-${TEST_RUN_ID}-${tag}@vnitjobs.me`;
  const password = `StrongPass!${TEST_RUN_ID}29`;
  const response = await authPost(
    new Request("http://localhost:3000/api/auth/sign-up/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
      },
      body: JSON.stringify({
        email,
        password,
        name: `V29B User ${tag}`,
      }),
    })
  );
  expect(response.status).toBe(200);
  const payload = (await response.json()) as {
    user: { id: string; email: string; name: string };
  };
  createdUserIds.push(payload.user.id);
  const cookieHeader = extractCookieHeader(response);
  expect(cookieHeader).toContain("better-auth.session_token=");
  return {
    email,
    password,
    user: payload.user,
    cookieHeader,
    headers: new Headers({
      cookie: cookieHeader,
      "x-vercel-forwarded-for": `198.51.100.${(createdUserIds.length % 200) + 1}`,
      "user-agent": `V29BRbacTest/${tag}`,
    }),
  };
}

/**
 * Temporarily demotes pre-existing active superadmins outside `activeTestSuperadminIds`
 * so Last Active Superadmin tests are 100% deterministic regardless of seeded DB state,
 * and always restores them in `finally`.
 */
async function withIsolatedSuperadmins<T>(
  activeTestSuperadminIds: string[],
  fn: () => Promise<T>
): Promise<T> {
  const preExisting = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(users.platformRole, "superadmin"),
        isNull(users.bannedAt),
        isNull(users.deletedAt),
        notInArray(users.id, activeTestSuperadminIds)
      )
    );
  const stashedIds = preExisting.map((row) => row.id);
  if (stashedIds.length > 0) {
    await db
      .update(users)
      .set({ platformRole: "admin" })
      .where(inArray(users.id, stashedIds));
  }
  try {
    return await fn();
  } finally {
    if (stashedIds.length > 0) {
      await db
        .update(users)
        .set({ platformRole: "superadmin" })
        .where(inArray(users.id, stashedIds));
    }
  }
}

beforeEach(() => {
  hoisted.currentHeaders = new Headers();
  hoisted.revalidatedPaths = [];
  hoisted.sentEmails = [];
  resetInMemoryRateLimitStore();
  resetAdminStepUpMemoryForTests();
});

async function grantStepUpForHeaders(reqHeaders: Headers): Promise<void> {
  const session = await requirePlatformAdmin({ headers: reqHeaders });
  grantAdminStepUpForTests(session);
}

afterAll(async () => {
  if (createdUserIds.length > 0) {
    await db.delete(notifications).where(inArray(notifications.userId, createdUserIds));
    await db.delete(auditLogs).where(inArray(auditLogs.actorUserId, createdUserIds));
    await db.delete(auditLogs).where(inArray(auditLogs.targetId, createdUserIds));
    await db.delete(users).where(inArray(users.id, createdUserIds));
  }
  await closeDb();
});

describe("v2.9-B Admin Users RBAC, Session Ban Enforcement & Concurrency Safety", () => {
  it("requireSuperAdmin blocks user (403 FORBIDDEN), admin (403 FORBIDDEN), superadmin without 2FA (403 TWO_FACTOR_REQUIRED), and allows superadmin + 2FA", async () => {
    const regularUser = await signUpUser("guard-user");
    const regularAdmin = await signUpUser("guard-admin");
    const superNo2fa = await signUpUser("guard-super-no2fa");
    const superWith2fa = await signUpUser("guard-super-2fa");

    await db
      .update(users)
      .set({ platformRole: "admin", twoFactorEnabled: true })
      .where(eq(users.id, regularAdmin.user.id));
    await db
      .update(users)
      .set({ platformRole: "superadmin", twoFactorEnabled: false })
      .where(eq(users.id, superNo2fa.user.id));
    await db
      .update(users)
      .set({ platformRole: "superadmin", twoFactorEnabled: true })
      .where(eq(users.id, superWith2fa.user.id));

    await expect(requireSuperAdmin({ headers: regularUser.headers })).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN",
    });

    await expect(requireSuperAdmin({ headers: regularAdmin.headers })).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN",
    });

    await expect(requireSuperAdmin({ headers: superNo2fa.headers })).rejects.toMatchObject({
      statusCode: 403,
      code: "TWO_FACTOR_REQUIRED",
    });

    const verified = await requireSuperAdmin({ headers: superWith2fa.headers });
    expect(verified.user.id).toBe(superWith2fa.user.id);
    expect(verified.user.platformRole).toBe("superadmin");
    expect(verified.user.twoFactorEnabled).toBe(true);

    // Server action wrapper propagates 403 FORBIDDEN for regular admin calling updateUserPlatformRoleAction
    hoisted.currentHeaders = regularAdmin.headers;
    const blockedAction = await updateUserPlatformRoleAction({
      userId: regularUser.user.id,
      nextRole: "admin",
      reason: "Unauthorized role escalation attempt",
    });
    expect(blockedAction).toMatchObject({
      ok: false,
      code: "FORBIDDEN",
      statusCode: 403,
    });
  });

  it("regular admin can ban/unban a regular user, but receives 403 SUPERADMIN_REQUIRED for admin/superadmin targets, and blocks self-actions (400 SELF_ACTION_FORBIDDEN)", async () => {
    const adminActor = await signUpUser("mod-admin");
    const otherAdmin = await signUpUser("mod-other-admin");
    const superTarget = await signUpUser("mod-super");
    const normalUser = await signUpUser("mod-target-user");

    await db
      .update(users)
      .set({ platformRole: "admin", twoFactorEnabled: true })
      .where(inArray(users.id, [adminActor.user.id, otherAdmin.user.id]));
    await db
      .update(users)
      .set({ platformRole: "superadmin", twoFactorEnabled: true })
      .where(eq(users.id, superTarget.user.id));

    await grantStepUpForHeaders(adminActor.headers);
    await grantStepUpForHeaders(superTarget.headers);
    hoisted.currentHeaders = adminActor.headers;

    // Self-protection: ban, unban, role update
    const selfBan = await banUserAction({
      userId: adminActor.user.id,
      reason: "Trying to ban myself",
    });
    expect(selfBan).toMatchObject({
      ok: false,
      code: "SELF_ACTION_FORBIDDEN",
      statusCode: 400,
    });

    const selfUnban = await unbanUserAction({
      userId: adminActor.user.id,
      reason: "Trying to unban myself",
    });
    expect(selfUnban).toMatchObject({
      ok: false,
      code: "SELF_ACTION_FORBIDDEN",
      statusCode: 400,
    });

    hoisted.currentHeaders = superTarget.headers;
    const selfRole = await updateUserPlatformRoleAction({
      userId: superTarget.user.id,
      nextRole: "admin",
      reason: "Trying to demote myself",
    });
    expect(selfRole).toMatchObject({
      ok: false,
      code: "SELF_ACTION_FORBIDDEN",
      statusCode: 400,
    });

    // Regular admin cannot ban another admin or superadmin -> 403 SUPERADMIN_REQUIRED
    hoisted.currentHeaders = adminActor.headers;
    const banOtherAdmin = await banUserAction({
      userId: otherAdmin.user.id,
      reason: "Regular admin targeting admin",
    });
    expect(banOtherAdmin).toMatchObject({
      ok: false,
      code: "SUPERADMIN_REQUIRED",
      statusCode: 403,
    });

    const banSuper = await banUserAction({
      userId: superTarget.user.id,
      reason: "Regular admin targeting superadmin",
    });
    expect(banSuper).toMatchObject({
      ok: false,
      code: "SUPERADMIN_REQUIRED",
      statusCode: 403,
    });

    // Even if another admin is already banned, regular admin cannot unban them -> 403 SUPERADMIN_REQUIRED
    await db
      .update(users)
      .set({ bannedAt: new Date(), banReason: "Pre-banned admin" })
      .where(eq(users.id, otherAdmin.user.id));
    const unbanOtherAdmin = await unbanUserAction({
      userId: otherAdmin.user.id,
      reason: "Regular admin attempting unban",
    });
    expect(unbanOtherAdmin).toMatchObject({
      ok: false,
      code: "SUPERADMIN_REQUIRED",
      statusCode: 403,
    });

    // Regular admin CAN ban & unban a regular user
    const banNormalRes = await banUserAction({
      userId: normalUser.user.id,
      reason: "Vi phạm chính sách spam tin nhắn ứng tuyển.",
    });
    expect(banNormalRes.ok).toBe(true);

    const unbanNormalRes = await unbanUserAction({
      userId: normalUser.user.id,
      reason: "Đã xác minh khiếu nại hợp lệ.",
    });
    expect(unbanNormalRes.ok).toBe(true);

    // Verify listUsersForAdminPaginated query returns expected metadata
    const listed = await listUsersForAdminPaginated({
      query: normalUser.email,
      page: 1,
      pageSize: 10,
    });
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]?.id).toBe(normalUser.user.id);
    expect(listed.items[0]?.bannedAt).toBeNull();
  });

  it("enforces Last Active Superadmin protection (409 LAST_SUPERADMIN_PROTECTED) sequentially and under real Promise.all race", async () => {
    const superA = await signUpUser("last-super-a");
    const superB = await signUpUser("last-super-b");
    const superC = await signUpUser("last-super-c");
    const superD = await signUpUser("last-super-d");

    await db
      .update(users)
      .set({ platformRole: "superadmin", twoFactorEnabled: true })
      .where(inArray(users.id, [superA.user.id, superB.user.id, superC.user.id, superD.user.id]));

    // 1. Sequential LAST_SUPERADMIN_PROTECTED check on banUser & updateUserPlatformRole:
    // Isolate so superA is the ONLY active superadmin (superB is superadmin but banned)
    await db
      .update(users)
      .set({ bannedAt: new Date(), banReason: "Suspended peer" })
      .where(eq(users.id, superB.user.id));

    await withIsolatedSuperadmins([superA.user.id], async () => {
      const seqBan = await banUser({
        actorUserId: superB.user.id,
        userId: superA.user.id,
        reason: "Attempt to ban sole active superadmin",
      });
      expect(seqBan).toMatchObject({
        ok: false,
        code: "LAST_SUPERADMIN_PROTECTED",
        statusCode: 409,
      });

      const seqDowngrade = await updateUserPlatformRole({
        actorUserId: superB.user.id,
        userId: superA.user.id,
        nextRole: "admin",
        reason: "Attempt to downgrade sole active superadmin",
      });
      expect(seqDowngrade).toMatchObject({
        ok: false,
        code: "LAST_SUPERADMIN_PROTECTED",
        statusCode: 409,
      });
    });

    // Restore superB to active superadmin for concurrency race 1 (mutual ban race)
    await db
      .update(users)
      .set({ bannedAt: null, banReason: null })
      .where(eq(users.id, superB.user.id));

    await withIsolatedSuperadmins([superA.user.id, superB.user.id], async () => {
      const [resAB, resBA] = await Promise.all([
        banUser({
          actorUserId: superA.user.id,
          userId: superB.user.id,
          reason: "Concurrent ban A -> B",
        }),
        banUser({
          actorUserId: superB.user.id,
          userId: superA.user.id,
          reason: "Concurrent ban B -> A",
        }),
      ]);

      const succeeded = [resAB, resBA].filter((r) => r.ok);
      const failed = [resAB, resBA].filter((r) => !r.ok);
      expect(succeeded).toHaveLength(1);
      expect(failed).toHaveLength(1);
      expect(failed[0]).toMatchObject({
        ok: false,
        code: "LAST_SUPERADMIN_PROTECTED",
        statusCode: 409,
      });

      const surviving = await db
        .select({ id: users.id })
        .from(users)
        .where(
          and(
            inArray(users.id, [superA.user.id, superB.user.id]),
            eq(users.platformRole, "superadmin"),
            isNull(users.bannedAt),
            isNull(users.deletedAt)
          )
        );
      expect(surviving).toHaveLength(1);
    });

    // Concurrency race 2: superC and superD race to downgrade each other to "admin"
    await withIsolatedSuperadmins([superC.user.id, superD.user.id], async () => {
      const [resCD, resDC] = await Promise.all([
        updateUserPlatformRole({
          actorUserId: superC.user.id,
          userId: superD.user.id,
          nextRole: "admin",
          reason: "Concurrent downgrade C -> D",
        }),
        updateUserPlatformRole({
          actorUserId: superD.user.id,
          userId: superC.user.id,
          nextRole: "admin",
          reason: "Concurrent downgrade D -> C",
        }),
      ]);

      const succeeded = [resCD, resDC].filter((r) => r.ok);
      const failed = [resCD, resDC].filter((r) => !r.ok);
      expect(succeeded).toHaveLength(1);
      expect(failed).toHaveLength(1);
      expect(["SUPERADMIN_REQUIRED", "LAST_SUPERADMIN_PROTECTED"]).toContain(
        failed[0] && !failed[0].ok ? failed[0].code : ""
      );

      const surviving = await db
        .select({ id: users.id })
        .from(users)
        .where(
          and(
            inArray(users.id, [superC.user.id, superD.user.id]),
            eq(users.platformRole, "superadmin"),
            isNull(users.bannedAt),
            isNull(users.deletedAt)
          )
        );
      expect(surviving).toHaveLength(1);
    });
  });

  it("PM-009 E2E: banUser purges Redis session, blocks /token, /get-session, and POST /sign-in/email (403 ACCOUNT_SUSPENDED); unbanUser restores sign-in (200) and logs audit/email/notifications", async () => {
    const superActor = await signUpUser("e2e-super");
    const targetUser = await signUpUser("e2e-target");

    await db
      .update(users)
      .set({ platformRole: "superadmin", twoFactorEnabled: true })
      .where(eq(users.id, superActor.user.id));

    // Pre-ban sanity: target user can mint JWT token
    const preBanTokenRes = await authGet(
      new Request("http://localhost:3000/api/auth/token", {
        method: "GET",
        headers: targetUser.headers,
      })
    );
    expect(preBanTokenRes.status).toBe(200);

    // Execute banUserAction
    await grantStepUpForHeaders(superActor.headers);
    hoisted.currentHeaders = superActor.headers;
    const banReason = "Phát hiện hành vi mạo danh nhà tuyển dụng trên hệ thống.";
    const banRes = await banUserAction({
      userId: targetUser.user.id,
      reason: banReason,
    });
    expect(banRes.ok).toBe(true);

    // 1. Redis secondaryStorage sessions were already purged (subsequent revoke returns 0)
    const remainingTokens = await revokeUserSecondarySessions(targetUser.user.id);
    expect(remainingTokens).toBe(0);

    // 2. DB sessions purged
    const dbSessionsAfterBan = await db
      .select({ id: sessions.id })
      .from(sessions)
      .where(eq(sessions.userId, targetUser.user.id));
    expect(dbSessionsAfterBan).toHaveLength(0);

    // 3. /api/auth/token returns 401 or 403
    const postBanTokenRes = await authGet(
      new Request("http://localhost:3000/api/auth/token", {
        method: "GET",
        headers: targetUser.headers,
      })
    );
    expect([401, 403]).toContain(postBanTokenRes.status);

    // 4. /api/auth/get-session returns null
    const postBanSessionRes = await authGet(
      new Request("http://localhost:3000/api/auth/get-session", {
        method: "GET",
        headers: targetUser.headers,
      })
    );
    expect(postBanSessionRes.status).toBe(200);
    expect(await postBanSessionRes.json()).toBeNull();

    // 5. Re-login via POST /api/auth/sign-in/email is blocked with 403 ACCOUNT_SUSPENDED & creates 0 session
    const blockedSignInRes = await authPost(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({
          email: targetUser.email,
          password: targetUser.password,
        }),
      })
    );
    expect(blockedSignInRes.status).toBe(403);
    const blockedBody = (await blockedSignInRes.json()) as { code?: string; message?: string };
    expect(blockedBody.code).toBe("ACCOUNT_SUSPENDED");
    expect(extractCookieHeader(blockedSignInRes)).not.toContain("better-auth.session_token=");
    expect(await revokeUserSecondarySessions(targetUser.user.id)).toBe(0);

    // 6. Verify audit log & mocked Resend email for ban
    const banAudits = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.targetId, targetUser.user.id), eq(auditLogs.action, "admin.user.banned")));
    expect(banAudits).toHaveLength(1);
    expect(banAudits[0]?.actorUserId).toBe(superActor.user.id);
    expect(banAudits[0]?.metadataJson?.reason).toBe(banReason);

    const banEmails = hoisted.sentEmails.filter((mail) => mail.to === targetUser.email);
    expect(banEmails).toHaveLength(1);
    expect(banEmails[0]?.html).toContain(banReason);

    // 7. Unban user -> clears revocation stamp, creates notification + audit + email, restores sign-in (200)
    const unbanRes = await unbanUserAction({
      userId: targetUser.user.id,
      reason: "Đã xác minh thông tin doanh nghiệp chính chủ.",
    });
    expect(unbanRes.ok).toBe(true);

    const reSignInRes = await authPost(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({
          email: targetUser.email,
          password: targetUser.password,
        }),
      })
    );
    expect(reSignInRes.status).toBe(200);
    expect(extractCookieHeader(reSignInRes)).toContain("better-auth.session_token=");

    const [unbanAudits, unbanNotifs] = await Promise.all([
      db
        .select()
        .from(auditLogs)
        .where(
          and(eq(auditLogs.targetId, targetUser.user.id), eq(auditLogs.action, "admin.user.unbanned"))
        ),
      db
        .select()
        .from(notifications)
        .where(and(eq(notifications.userId, targetUser.user.id), eq(notifications.type, "user_unbanned"))),
    ]);
    expect(unbanAudits).toHaveLength(1);
    expect(unbanNotifs).toHaveLength(1);
    expect(hoisted.sentEmails.filter((mail) => mail.to === targetUser.email)).toHaveLength(2);
  });

  it("role downgrade (admin -> user) revokes active session, records admin.user.role_updated audit, sends email, and creates notification", async () => {
    const superActor = await signUpUser("role-super");
    const targetAdmin = await signUpUser("role-admin-target");

    await db
      .update(users)
      .set({ platformRole: "superadmin", twoFactorEnabled: true })
      .where(eq(users.id, superActor.user.id));
    await db
      .update(users)
      .set({ platformRole: "admin", twoFactorEnabled: true })
      .where(eq(users.id, targetAdmin.user.id));

    // Verify targetAdmin currently passes requirePlatformAdmin
    const beforeDowngrade = await requirePlatformAdmin({ headers: targetAdmin.headers });
    expect(beforeDowngrade.user.platformRole).toBe("admin");

    await grantStepUpForHeaders(superActor.headers);
    hoisted.currentHeaders = superActor.headers;
    const downgradeReason = "Kết thúc nhiệm kỳ trực kiểm duyệt quý 2.";
    const downgradeRes = await updateUserPlatformRoleAction({
      userId: targetAdmin.user.id,
      nextRole: "user",
      reason: downgradeReason,
    });
    expect(downgradeRes.ok).toBe(true);
    if (!downgradeRes.ok) throw new Error(downgradeRes.error);
    expect(downgradeRes.previousRole).toBe("admin");
    expect(downgradeRes.nextRole).toBe("user");
    expect(downgradeRes.sessionsRevoked).toBe(true);

    // Secondary storage session was purged on downgrade
    expect(await revokeUserSecondarySessions(targetAdmin.user.id)).toBe(0);

    // DB sessions cleared
    const remainingDbSessions = await db
      .select({ id: sessions.id })
      .from(sessions)
      .where(eq(sessions.userId, targetAdmin.user.id));
    expect(remainingDbSessions).toHaveLength(0);

    // Even without ?disableCookieCache=true, real cookieCache revocation returns null immediately
    const sessionCheckRes = await authGet(
      new Request("http://localhost:3000/api/auth/get-session", {
        method: "GET",
        headers: targetAdmin.headers,
      })
    );
    expect(sessionCheckRes.status).toBe(200);
    expect(await sessionCheckRes.json()).toBeNull();

    // Even with stale cookie cache, requirePlatformAdmin immediately blocks (401 or 403)
    let guardError: unknown = null;
    try {
      await requirePlatformAdmin({ headers: targetAdmin.headers });
    } catch (error) {
      guardError = error;
    }
    expect(guardError).toBeInstanceOf(AuthGuardError);
    expect([401, 403]).toContain((guardError as AuthGuardError).statusCode);

    // Verify audit_logs, notifications, and mocked Resend email
    const [roleAudits, roleNotifs] = await Promise.all([
      db
        .select()
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.targetId, targetAdmin.user.id),
            eq(auditLogs.action, "admin.user.role_updated")
          )
        ),
      db
        .select()
        .from(notifications)
        .where(
          and(
            eq(notifications.userId, targetAdmin.user.id),
            eq(notifications.type, "user_role_updated")
          )
        ),
    ]);

    expect(roleAudits).toHaveLength(1);
    expect(roleAudits[0]?.metadataJson).toMatchObject({
      beforeRole: "admin",
      afterRole: "user",
      reason: downgradeReason,
      isDowngrade: true,
      sessionsRevoked: true,
    });

    expect(roleNotifs).toHaveLength(1);
    expect(roleNotifs[0]?.actionUrl).toBe("/candidate");
    expect(roleNotifs[0]?.bodyPlain).toContain(downgradeReason);

    const roleEmails = hoisted.sentEmails.filter((mail) => mail.to === targetAdmin.email);
    expect(roleEmails).toHaveLength(1);
    expect(roleEmails[0]?.html).toContain(downgradeReason);
  });
});
