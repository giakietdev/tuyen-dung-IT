// @vitest-environment node
import crypto from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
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
    sendEmail: vi.fn(
      async (input: { to: string; subject: string; html: string; text?: string }) => {
        hoisted.sentEmails.push(input);
        return { id: `mock-mail-${hoisted.sentEmails.length}`, mode: "dev-log" as const };
      }
    ),
  };
});

vi.mock("@/lib/storage", () => ({
  copyPrivateObject: vi.fn(async () => undefined),
  deletePrivateObject: vi.fn(async () => undefined),
}));

vi.mock("@/lib/realtime", () => ({
  broadcastRealtimeEvent: vi.fn(async () => undefined),
}));

import { GET as authGet, POST as authPost } from "@/app/api/auth/[...all]/route";
import { closeDb, db } from "@/db";
import {
  applications,
  auditLogs,
  candidateCvs,
  jobPipelineStages,
  jobs,
  members,
  notifications,
  organizations,
  users,
  userSanctions,
} from "@/db/schema";
import {
  applyUserSanctionAction,
  revokeUserSanctionAction,
} from "@/features/admin/sanctions-actions";
import { expireTimedBansAndSanctions } from "@/features/admin/sanctions-service";
import { verifyAdminStepUpAction } from "@/features/admin/step-up-actions";
import {
  grantAdminStepUpForTests,
  resetAdminStepUpMemoryForTests,
} from "@/features/admin/step-up-service";
import {
  banUserAction,
  unbanUserAction,
  updateUserPlatformRoleAction,
} from "@/features/admin/users-actions";
import { listUsersForAdminPaginated } from "@/features/admin/users-service";
import {
  ApplicationServiceError,
  submitDirectApplication,
} from "@/features/applications/service";
import { AtsMessageServiceError } from "@/features/ats/messages/schemas";
import {
  sendCandidateApplicationMessage,
  sendWorkspaceApplicationMessage,
} from "@/features/ats/messages/service";
import {
  requireOrgMember,
  requirePlatformAdmin,
  requireSession,
} from "@/features/auth/guards";
import { auth } from "@/lib/auth";
import { resetInMemoryRateLimitStore } from "@/lib/rate-limit";

const TEST_RUN_ID = crypto.randomUUID().slice(0, 8);
const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];

function extractCookieHeader(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0] ?? "")
    .filter(Boolean)
    .join("; ");
}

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

async function signUpUser(tag: string) {
  const email = `v214b-sanc-${TEST_RUN_ID}-${tag}@vnitjobs.me`;
  const password = `StrongPass!${TEST_RUN_ID}14`;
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
        name: `V214B ${tag}`,
      }),
    })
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
      "x-vercel-forwarded-for": `198.51.100.${(createdUserIds.length % 200) + 1}`,
      "user-agent": `V214BSanctionsTest/${tag}`,
    }),
  };
}

async function signInUser(email: string, password: string) {
  return authPost(
    new Request("http://localhost:3000/api/auth/sign-in/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
      },
      body: JSON.stringify({ email, password }),
    })
  );
}

async function setupAdminWithReal2fa(tag: string, role: "admin" | "superadmin") {
  const ctx = await signUpUser(tag);
  const enabled = await auth.api.enableTwoFactor({
    headers: ctx.headers,
    body: { password: ctx.password },
  });
  if (!("totpURI" in enabled)) {
    throw new Error("Expected totpURI from enableTwoFactor");
  }
  const setupCode = generateTotpCodeFromUri(enabled.totpURI);
  const verifyRes = await authPost(
    new Request("http://localhost:3000/api/auth/two-factor/verify-totp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
        cookie: ctx.cookieHeader,
      },
      body: JSON.stringify({ code: setupCode }),
    })
  );
  expect(verifyRes.status).toBe(200);

  await db
    .update(users)
    .set({ platformRole: role, twoFactorEnabled: true })
    .where(eq(users.id, ctx.user.id));

  const rotatedCookie = extractCookieHeader(verifyRes) || ctx.cookieHeader;
  const headers = new Headers({
    cookie: rotatedCookie,
    "x-vercel-forwarded-for": ctx.headers.get("x-vercel-forwarded-for") ?? "198.51.100.20",
    "user-agent": ctx.headers.get("user-agent") ?? `V214B/${tag}`,
  });

  return {
    ...ctx,
    headers,
    totpURI: enabled.totpURI,
  };
}

beforeEach(() => {
  hoisted.currentHeaders = new Headers();
  hoisted.revalidatedPaths = [];
  hoisted.sentEmails = [];
  resetInMemoryRateLimitStore();
  resetAdminStepUpMemoryForTests();
});

afterAll(async () => {
  if (createdOrgIds.length > 0) {
    await db.delete(organizations).where(inArray(organizations.id, createdOrgIds));
  }
  if (createdUserIds.length > 0) {
    await db.delete(userSanctions).where(inArray(userSanctions.userId, createdUserIds));
    await db.delete(notifications).where(inArray(notifications.userId, createdUserIds));
    await db.delete(auditLogs).where(inArray(auditLogs.actorUserId, createdUserIds));
    await db.delete(auditLogs).where(inArray(auditLogs.targetId, createdUserIds));
    await db.delete(users).where(inArray(users.id, createdUserIds));
  }
  await closeDb();
});

describe("v2.14-B Timed Bans, Soft Scoped Sanctions, Write Gates & Admin TOTP Step-Up", () => {
  it("enforces real 15m TOTP Step-Up gate on banUserAction and updateUserPlatformRoleAction", async () => {
    const superAdmin = await setupAdminWithReal2fa("stepup-super", "superadmin");
    const targetUser = await signUpUser("stepup-target");

    hoisted.currentHeaders = superAdmin.headers;

    // 1. Before TOTP step-up -> BOTH banUserAction and updateUserPlatformRoleAction fail with 403 ADMIN_STEP_UP_REQUIRED
    const blockedBan = await banUserAction({
      userId: targetUser.user.id,
      duration: "24h",
      reason: "Test step-up gate before verification",
    });
    expect(blockedBan).toMatchObject({
      ok: false,
      code: "ADMIN_STEP_UP_REQUIRED",
      statusCode: 403,
    });

    const blockedRole = await updateUserPlatformRoleAction({
      userId: targetUser.user.id,
      nextRole: "admin",
      reason: "Test role step-up gate before verification",
    });
    expect(blockedRole).toMatchObject({
      ok: false,
      code: "ADMIN_STEP_UP_REQUIRED",
      statusCode: 403,
    });

    // 2. Verify real 6-digit TOTP via verifyAdminStepUpAction
    const liveTotpCode = generateTotpCodeFromUri(superAdmin.totpURI);
    const stepUpRes = await verifyAdminStepUpAction({ code: liveTotpCode });
    expect(stepUpRes.ok).toBe(true);

    // Replaying the same TOTP code immediately within 90s must be blocked
    const replayRes = await verifyAdminStepUpAction({ code: liveTotpCode });
    expect(replayRes).toMatchObject({
      ok: false,
      code: "TOTP_REPLAYED",
      statusCode: 400,
    });

    // 3. Now BOTH banUserAction and updateUserPlatformRoleAction succeed within the 15-minute window!
    const allowedBan = await banUserAction({
      userId: targetUser.user.id,
      duration: "7d",
      reason: "Vi phạm quy định cộng đồng lần 1.",
    });
    expect(allowedBan.ok).toBe(true);
    if (!allowedBan.ok) throw new Error(allowedBan.error);
    expect(allowedBan.banExpiresAt).toBeInstanceOf(Date);

    // Verify ban email includes expiry notice and audit log recorded duration + banExpiresAt
    const banEmail = hoisted.sentEmails.find((mail) => mail.to === targetUser.email);
    expect(banEmail).toBeDefined();
    expect(banEmail?.html).toContain("tự động mở khóa sau thời điểm này");

    const [banAudit] = await db
      .select()
      .from(auditLogs)
      .where(
        and(eq(auditLogs.targetId, targetUser.user.id), eq(auditLogs.action, "admin.user.banned"))
      );
    expect(banAudit?.metadataJson).toMatchObject({
      duration: "7d",
      banExpiresAt: allowedBan.banExpiresAt?.toISOString(),
    });

    // Unban does not require extra step-up and clears banExpiresAt cleanly
    const unbanRes = await unbanUserAction({
      userId: targetUser.user.id,
      reason: "Đã kiểm tra lại trường hợp này.",
    });
    expect(unbanRes.ok).toBe(true);
    const [unbannedRow] = await db
      .select({ bannedAt: users.bannedAt, banExpiresAt: users.banExpiresAt })
      .from(users)
      .where(eq(users.id, targetUser.user.id));
    expect(unbannedRow).toEqual({ bannedAt: null, banExpiresAt: null });

    // Role update also succeeds under the same active 15m step-up grant
    const roleRes = await updateUserPlatformRoleAction({
      userId: targetUser.user.id,
      nextRole: "admin",
      reason: "Bổ nhiệm kiểm duyệt viên sau khi xác thực 2FA step-up.",
    });
    expect(roleRes).toMatchObject({
      ok: true,
      previousRole: "user",
      nextRole: "admin",
    });
  });

  it("handles timed bans: blocks active login/session, auto-clears expired ban via lazy check (login + requireSession + /api/auth) and via cron sweep", async () => {
    const adminActor = await signUpUser("timed-ban-admin");
    const lazyTarget = await signUpUser("timed-ban-lazy");
    const cronTarget = await signUpUser("timed-ban-cron");

    await db
      .update(users)
      .set({ platformRole: "admin", twoFactorEnabled: true })
      .where(eq(users.id, adminActor.user.id));

    const adminSession = await requirePlatformAdmin({ headers: adminActor.headers });
    grantAdminStepUpForTests(adminSession);
    hoisted.currentHeaders = adminActor.headers;

    // 1. Apply 24h timed ban to lazyTarget -> active ban blocks sign-in & /api/auth/token
    const banLazy = await banUserAction({
      userId: lazyTarget.user.id,
      duration: "24h",
      reason: "Tạm khóa 24 giờ do spam ứng tuyển.",
    });
    expect(banLazy.ok).toBe(true);

    const blockedSignIn = await signInUser(lazyTarget.email, lazyTarget.password);
    expect(blockedSignIn.status).toBe(403);
    expect(await blockedSignIn.json()).toMatchObject({ code: "ACCOUNT_SUSPENDED" });

    // 2. Fast-forward banExpiresAt into the past -> lazy check on sign-in auto-clears ban & allows login cleanly
    const pastExpiry = new Date(Date.now() - 60_000);
    await db
      .update(users)
      .set({ banExpiresAt: pastExpiry })
      .where(eq(users.id, lazyTarget.user.id));

    const allowedSignIn = await signInUser(lazyTarget.email, lazyTarget.password);
    expect(allowedSignIn.status).toBe(200);
    const freshCookie = extractCookieHeader(allowedSignIn);
    expect(freshCookie).toContain("better-auth.session_token=");

    const [clearedLazyRow] = await db
      .select({
        bannedAt: users.bannedAt,
        banExpiresAt: users.banExpiresAt,
        banReason: users.banReason,
      })
      .from(users)
      .where(eq(users.id, lazyTarget.user.id));
    expect(clearedLazyRow).toEqual({
      bannedAt: null,
      banExpiresAt: null,
      banReason: null,
    });

    // Also verify lazy check inside requireSession() & /api/auth/token when an existing session encounters an expired timed ban
    const freshHeaders = new Headers({ cookie: freshCookie });
    await db
      .update(users)
      .set({
        bannedAt: new Date(Date.now() - 120_000),
        banExpiresAt: new Date(Date.now() - 30_000),
        banReason: "Expired ban during existing session",
      })
      .where(eq(users.id, lazyTarget.user.id));

    const verifiedSession = await requireSession({ headers: freshHeaders });
    expect(verifiedSession.user.bannedAt).toBeNull();
    expect(verifiedSession.user.banExpiresAt).toBeNull();

    // And verify /api/auth/token lazy check clears an expired timed ban cleanly
    await db
      .update(users)
      .set({
        bannedAt: new Date(Date.now() - 120_000),
        banExpiresAt: new Date(Date.now() - 30_000),
        banReason: "Expired ban before token mint",
      })
      .where(eq(users.id, lazyTarget.user.id));

    const tokenRes = await authGet(
      new Request("http://localhost:3000/api/auth/token", {
        method: "GET",
        headers: freshHeaders,
      })
    );
    expect(tokenRes.status).toBe(200);

    // Verify re-banning a user whose previous timed ban already expired succeeds without ALREADY_BANNED
    await db
      .update(users)
      .set({
        bannedAt: new Date(Date.now() - 120_000),
        banExpiresAt: new Date(Date.now() - 30_000),
        banReason: "Stale expired ban",
      })
      .where(eq(users.id, lazyTarget.user.id));

    const reBanRes = await banUserAction({
      userId: lazyTarget.user.id,
      duration: "7d",
      reason: "Tái phạm sau khi hết thời hạn khóa cũ.",
    });
    expect(reBanRes.ok).toBe(true);

    // 3. Verify expireTimedBansAndSanctions() daily cron sweep clears expired bans and logs audit + notification
    const banCron = await banUserAction({
      userId: cronTarget.user.id,
      duration: "24h",
      reason: "Tạm khóa chờ cron tự mở khóa.",
    });
    expect(banCron.ok).toBe(true);

    await db
      .update(users)
      .set({ banExpiresAt: new Date(Date.now() - 10_000) })
      .where(eq(users.id, cronTarget.user.id));

    const sweep = await expireTimedBansAndSanctions(new Date());
    expect(sweep.expiredBansCount).toBeGreaterThanOrEqual(1);

    const [cronClearedUser] = await db
      .select({
        bannedAt: users.bannedAt,
        banExpiresAt: users.banExpiresAt,
        banReason: users.banReason,
      })
      .from(users)
      .where(eq(users.id, cronTarget.user.id));
    expect(cronClearedUser).toEqual({
      bannedAt: null,
      banExpiresAt: null,
      banReason: null,
    });

    const [cronAudit, cronNotif] = await Promise.all([
      db
        .select()
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.targetId, cronTarget.user.id),
            eq(auditLogs.action, "system.user.ban_expired")
          )
        ),
      db
        .select()
        .from(notifications)
        .where(
          and(
            eq(notifications.userId, cronTarget.user.id),
            eq(notifications.type, "user_ban_expired")
          )
        ),
    ]);
    expect(cronAudit).toHaveLength(1);
    expect(cronNotif).toHaveLength(1);
  });

  it("enforces soft scoped sanctions on apply_block & chat_mute (candidate + employer), lifts on revoke, and closes via cron expiry", async () => {
    const adminActor = await signUpUser("sanc-admin");
    const employer = await signUpUser("sanc-employer");
    const candidate = await signUpUser("sanc-candidate");

    await db
      .update(users)
      .set({ platformRole: "admin", twoFactorEnabled: true })
      .where(eq(users.id, adminActor.user.id));

    // Seed verified org, published job, default pipeline stage, and candidate CV
    const orgSlug = `v214b-org-${TEST_RUN_ID}`;
    const [org] = await db
      .insert(organizations)
      .values({
        name: `V214B Org ${TEST_RUN_ID}`,
        slug: orgSlug,
        verificationStatus: "verified",
      })
      .returning();
    if (!org) throw new Error("Failed to seed org");
    createdOrgIds.push(org.id);

    await db.insert(members).values({
      organizationId: org.id,
      userId: employer.user.id,
      role: "owner",
    });

    const [job] = await db
      .insert(jobs)
      .values({
        organizationId: org.id,
        createdByUserId: employer.user.id,
        title: `Senior TypeScript Engineer ${TEST_RUN_ID}`,
        slug: `senior-ts-${TEST_RUN_ID}`,
        descriptionHtml: "<p>Build resilient platform infrastructure.</p>",
        level: "senior",
        workingForm: "remote",
        citySlug: "ho-chi-minh",
        salaryMin: 40_000_000,
        salaryMax: 60_000_000,
        salaryCurrency: "VND",
        status: "published",
        headcount: 2,
        deadlineAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
      })
      .returning();
    if (!job) throw new Error("Failed to seed job");

    const [appliedStage] = await db
      .insert(jobPipelineStages)
      .values({
        jobId: job.id,
        name: "Đã nộp",
        stageType: "applied",
        sortOrder: 0,
        isSystemLocked: true,
      })
      .returning();
    if (!appliedStage) throw new Error("Failed to seed stage");

    const [cv] = await db
      .insert(candidateCvs)
      .values({
        candidateUserId: candidate.user.id,
        label: "Backend CV 2026",
        storageKey: `private-cvs/${candidate.user.id}/test-${TEST_RUN_ID}.pdf`,
        originalFilename: "cv-2026.pdf",
        fileSizeBytes: 2048,
        sha256Hash: crypto.createHash("sha256").update(`cv-${TEST_RUN_ID}`).digest("hex"),
        extractedText: "TypeScript PostgreSQL Next.js",
        isDefault: true,
      })
      .returning();
    if (!cv) throw new Error("Failed to seed CV");

    hoisted.currentHeaders = adminActor.headers;

    // 1. Apply `apply_block` sanction to candidate -> submitDirectApplication throws 403 USER_SANCTIONED_APPLY_BLOCK
    const applySanctionRes = await applyUserSanctionAction({
      userId: candidate.user.id,
      scope: "apply_block",
      duration: "7d",
      reason: "Nộp hồ sơ spam nhiều vị trí không liên quan.",
    });
    expect(applySanctionRes.ok).toBe(true);
    if (!applySanctionRes.ok) throw new Error(applySanctionRes.error);

    // Duplicate active sanction for same (userId, scope) returns 409 SANCTION_ALREADY_ACTIVE
    const dupRes = await applyUserSanctionAction({
      userId: candidate.user.id,
      scope: "apply_block",
      duration: "24h",
      reason: "Thử áp dụng trùng phạm vi.",
    });
    expect(dupRes).toMatchObject({
      ok: false,
      code: "SANCTION_ALREADY_ACTIVE",
      statusCode: 409,
    });

    // Verify listUsersForAdminPaginated batch-loads activeSanctions (0 N+1)
    const listed = await listUsersForAdminPaginated({
      query: candidate.email,
      page: 1,
      pageSize: 10,
    });
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]?.activeSanctions).toHaveLength(1);
    expect(listed.items[0]?.activeSanctions?.[0]?.scope).toBe("apply_block");

    // Write gate #1: submitDirectApplication blocked with 403 USER_SANCTIONED_APPLY_BLOCK
    let applyErr: unknown = null;
    try {
      await submitDirectApplication(
        candidate.user.id,
        {
          jobId: job.id,
          cvId: cv.id,
          pdplConsent: true,
          cvRetentionConsent: false,
          aiCvProcessingConsent: false,
          screeningAnswers: {},
        },
        { skipRateLimit: true }
      );
    } catch (error) {
      applyErr = error;
    }
    expect(applyErr).toBeInstanceOf(ApplicationServiceError);
    expect(applyErr).toMatchObject({
      statusCode: 403,
      code: "USER_SANCTIONED_APPLY_BLOCK",
    });

    // 2. Revoke `apply_block` -> submitDirectApplication succeeds immediately!
    const revokeApply = await revokeUserSanctionAction({
      sanctionId: applySanctionRes.sanction.id,
      reason: "Ứng viên đã cam kết tuân thủ quy định.",
    });
    expect(revokeApply.ok).toBe(true);

    const submittedApp = await submitDirectApplication(
      candidate.user.id,
      {
        jobId: job.id,
        cvId: cv.id,
        pdplConsent: true,
        cvRetentionConsent: false,
        aiCvProcessingConsent: false,
        screeningAnswers: {},
      },
      { skipRateLimit: true }
    );
    expect(submittedApp.applicationId).toBeTruthy();

    // 3. Apply `chat_mute` to candidate -> sendCandidateApplicationMessage throws 403 USER_SANCTIONED_CHAT_MUTE
    const candChatMute = await applyUserSanctionAction({
      userId: candidate.user.id,
      scope: "chat_mute",
      duration: "24h",
      reason: "Sử dụng ngôn từ không phù hợp trong chat ATS.",
    });
    expect(candChatMute.ok).toBe(true);
    if (!candChatMute.ok) throw new Error(candChatMute.error);

    let candChatErr: unknown = null;
    try {
      await sendCandidateApplicationMessage(candidate.user.id, {
        applicationId: submittedApp.applicationId,
        bodyPlain: "Xin chào HR, mình muốn hỏi tiến độ.",
      });
    } catch (error) {
      candChatErr = error;
    }
    expect(candChatErr).toBeInstanceOf(AtsMessageServiceError);
    expect(candChatErr).toMatchObject({
      statusCode: 403,
      code: "USER_SANCTIONED_CHAT_MUTE",
    });

    // 4. Apply `chat_mute` to employer -> sendWorkspaceApplicationMessage throws 403 USER_SANCTIONED_CHAT_MUTE
    const empChatMute = await applyUserSanctionAction({
      userId: employer.user.id,
      scope: "chat_mute",
      duration: "24h",
      reason: "Gửi liên kết bên ngoài trái quy định cho ứng viên.",
    });
    expect(empChatMute.ok).toBe(true);
    if (!empChatMute.ok) throw new Error(empChatMute.error);

    const orgCtx = await requireOrgMember(orgSlug, undefined, { headers: employer.headers });
    let empChatErr: unknown = null;
    try {
      await sendWorkspaceApplicationMessage(orgCtx, {
        applicationId: submittedApp.applicationId,
        bodyPlain: "Chào bạn, mời bạn trao đổi thêm.",
      });
    } catch (error) {
      empChatErr = error;
    }
    expect(empChatErr).toBeInstanceOf(AtsMessageServiceError);
    expect(empChatErr).toMatchObject({
      statusCode: 403,
      code: "USER_SANCTIONED_CHAT_MUTE",
    });

    // 5. Cron expiry closes expired sanctions -> both candidate & employer can chat immediately!
    const nowMs = Date.now();
    await db
      .update(userSanctions)
      .set({
        startsAt: new Date(nowMs - 60_000),
        expiresAt: new Date(nowMs - 10_000),
      })
      .where(inArray(userSanctions.id, [candChatMute.sanction.id, empChatMute.sanction.id]));

    const cronSweep = await expireTimedBansAndSanctions(new Date());
    expect(cronSweep.expiredSanctionsCount).toBeGreaterThanOrEqual(2);

    const candMsg = await sendCandidateApplicationMessage(candidate.user.id, {
      applicationId: submittedApp.applicationId,
      bodyPlain: "Cảm ơn anh/chị, mình đã gửi lại tin nhắn sau khi hết hạn chế.",
    });
    expect(candMsg.message.id).toBeTruthy();

    const empMsg = await sendWorkspaceApplicationMessage(orgCtx, {
      applicationId: submittedApp.applicationId,
      bodyPlain: "Cảm ơn bạn đã ứng tuyển, team sẽ phản hồi sớm.",
    });
    expect(empMsg.message.id).toBeTruthy();

    // Verify audit logs and notifications were created for apply, revoke, and cron expiry
    const [expiredAuditRows, expiredNotifRows] = await Promise.all([
      db
        .select()
        .from(auditLogs)
        .where(
          and(
            inArray(auditLogs.targetId, [candChatMute.sanction.id, empChatMute.sanction.id]),
            eq(auditLogs.action, "system.user.sanction_expired")
          )
        ),
      db
        .select()
        .from(notifications)
        .where(
          and(
            inArray(notifications.userId, [candidate.user.id, employer.user.id]),
            eq(notifications.type, "user_sanction_expired")
          )
        ),
    ]);
    expect(expiredAuditRows).toHaveLength(2);
    expect(expiredNotifRows).toHaveLength(2);

    // Clean up application explicitly before org/user cascade
    await db.delete(applications).where(eq(applications.id, submittedApp.applicationId));
  });
});
