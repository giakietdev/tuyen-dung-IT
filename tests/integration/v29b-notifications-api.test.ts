// @vitest-environment node
import crypto from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { POST as authPost } from "@/app/api/auth/[...all]/route";
import { GET as notificationsGet } from "@/app/api/notifications/route";
import { PATCH as notificationMarkReadPatch } from "@/app/api/notifications/[id]/read/route";
import { POST as notificationsReadAllPost } from "@/app/api/notifications/read-all/route";
import { closeDb, db } from "@/db";
import { notifications, users } from "@/db/schema";
import { resetInMemoryRateLimitStore } from "@/lib/rate-limit";

const TEST_RUN_ID = crypto.randomUUID().slice(0, 8);
const createdUserIds: string[] = [];

function extractCookieHeader(response: Response): string {
  const setCookies = response.headers.getSetCookie();
  return setCookies.map((cookie) => cookie.split(";")[0] ?? "").join("; ");
}

async function signUpUser(tag: string) {
  const email = `v29b-notif-${TEST_RUN_ID}-${tag}@vnitjobs.me`;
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
        name: `V29B Notif ${tag}`,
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
    user: payload.user,
    cookieHeader,
  };
}

beforeEach(() => {
  resetInMemoryRateLimitStore();
});

afterAll(async () => {
  if (createdUserIds.length > 0) {
    await db.delete(notifications).where(inArray(notifications.userId, createdUserIds));
    await db.delete(users).where(inArray(users.id, createdUserIds));
  }
  await closeDb();
});

describe("v2.9-B Notifications API (Summary, Keyset Pagination, ActionUrl Sanitization, IDOR, CSRF, Ban Guard)", () => {
  it("serves accurate summaryOnly, keyset pagination without duplicates, and sanitizes malicious actionUrl values", async () => {
    const userA = await signUpUser("user-a");

    const baseTime = new Date("2026-08-01T10:00:00.000Z").getTime();
    const inserted = await db
      .insert(notifications)
      .values([
        {
          userId: userA.user.id,
          type: "application_submitted",
          title: "Thông báo 1 — Valid URL",
          bodyPlain: "Hồ sơ của bạn đã được chuyển sang vòng phỏng vấn.",
          actionUrl: "/candidate/applications/123",
          readAt: null,
          createdAt: new Date(baseTime + 4000),
        },
        {
          userId: userA.user.id,
          type: "interview_scheduled",
          title: "Thông báo 2 — JS XSS URL",
          bodyPlain: "Lịch phỏng vấn vòng kỹ thuật.",
          actionUrl: "javascript:alert(1)",
          readAt: null,
          createdAt: new Date(baseTime + 3000),
        },
        {
          userId: userA.user.id,
          type: "offer_sent",
          title: "Thông báo 3 — External Evil URL",
          bodyPlain: "Bạn nhận được thư mời nhận việc mới.",
          actionUrl: "https://evil.com/phishing",
          readAt: new Date(baseTime + 3500), // already read
          createdAt: new Date(baseTime + 2000),
        },
        {
          userId: userA.user.id,
          type: "talent_invite_received",
          title: "Thông báo 4 — Protocol-Relative Evil URL",
          bodyPlain: "Nhà tuyển dụng mời bạn ứng tuyển vị trí Senior.",
          actionUrl: "//evil.com/redirect",
          readAt: null,
          createdAt: new Date(baseTime + 1000),
        },
      ])
      .returning();

    expect(inserted).toHaveLength(4);

    // 1. summaryOnly=1 returns exact unreadCount (3) + Cache-Control: private, no-store
    const summaryRes = await notificationsGet(
      new NextRequest("http://localhost:3000/api/notifications?summaryOnly=1", {
        method: "GET",
        headers: { cookie: userA.cookieHeader },
      })
    );
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.headers.get("Cache-Control")).toBe("private, no-store");
    const summaryBody = (await summaryRes.json()) as {
      ok: boolean;
      unreadCount: number;
      items?: unknown;
    };
    expect(summaryBody).toEqual({ ok: true, unreadCount: 3 });

    // 2. filter=all&limit=2 keyset pagination across 2 pages without duplicates
    const page1Res = await notificationsGet(
      new NextRequest("http://localhost:3000/api/notifications?filter=all&limit=2", {
        method: "GET",
        headers: { cookie: userA.cookieHeader },
      })
    );
    expect(page1Res.status).toBe(200);
    expect(page1Res.headers.get("Cache-Control")).toBe("private, no-store");
    const page1 = (await page1Res.json()) as {
      ok: boolean;
      items: Array<{ id: string; title: string; actionUrl: string | null; readAt: string | null }>;
      unreadCount: number;
      nextCursor: string | null;
    };
    expect(page1.ok).toBe(true);
    expect(page1.unreadCount).toBe(3);
    expect(page1.items).toHaveLength(2);
    expect(page1.nextCursor).toBeTruthy();

    const page2Res = await notificationsGet(
      new NextRequest(
        `http://localhost:3000/api/notifications?filter=all&limit=2&cursor=${encodeURIComponent(page1.nextCursor!)}`,
        {
          method: "GET",
          headers: { cookie: userA.cookieHeader },
        }
      )
    );
    expect(page2Res.status).toBe(200);
    const page2 = (await page2Res.json()) as {
      ok: boolean;
      items: Array<{ id: string; title: string; actionUrl: string | null; readAt: string | null }>;
      unreadCount: number;
      nextCursor: string | null;
    };
    expect(page2.ok).toBe(true);
    expect(page2.items).toHaveLength(2);
    expect(page2.nextCursor).toBeNull();

    const allFetched = [...page1.items, ...page2.items];
    const uniqueIds = new Set(allFetched.map((item) => item.id));
    expect(uniqueIds.size).toBe(4);

    // 3. Verify actionUrl sanitization: safe internal path preserved, malicious URLs -> null
    const byTitle = new Map(allFetched.map((item) => [item.title, item]));
    expect(byTitle.get("Thông báo 1 — Valid URL")?.actionUrl).toBe("/candidate/applications/123");
    expect(byTitle.get("Thông báo 2 — JS XSS URL")?.actionUrl).toBeNull();
    expect(byTitle.get("Thông báo 3 — External Evil URL")?.actionUrl).toBeNull();
    expect(byTitle.get("Thông báo 4 — Protocol-Relative Evil URL")?.actionUrl).toBeNull();

    // 4. filter=unread&limit=2 returns only unread rows (3 total -> 2 + 1)
    const unreadPage1Res = await notificationsGet(
      new NextRequest("http://localhost:3000/api/notifications?filter=unread&limit=2", {
        method: "GET",
        headers: { cookie: userA.cookieHeader },
      })
    );
    expect(unreadPage1Res.status).toBe(200);
    const unreadPage1 = (await unreadPage1Res.json()) as {
      items: Array<{ id: string; readAt: string | null }>;
      nextCursor: string | null;
    };
    expect(unreadPage1.items).toHaveLength(2);
    expect(unreadPage1.items.every((item) => item.readAt === null)).toBe(true);
    expect(unreadPage1.nextCursor).toBeTruthy();

    const unreadPage2Res = await notificationsGet(
      new NextRequest(
        `http://localhost:3000/api/notifications?filter=unread&limit=2&cursor=${encodeURIComponent(unreadPage1.nextCursor!)}`,
        {
          method: "GET",
          headers: { cookie: userA.cookieHeader },
        }
      )
    );
    const unreadPage2 = (await unreadPage2Res.json()) as {
      items: Array<{ id: string; readAt: string | null }>;
      nextCursor: string | null;
    };
    expect(unreadPage2.items).toHaveLength(1);
    expect(unreadPage2.nextCursor).toBeNull();
    const unreadIds = new Set([
      ...unreadPage1.items.map((i) => i.id),
      ...unreadPage2.items.map((i) => i.id),
    ]);
    expect(unreadIds.size).toBe(3);
  });

  it("enforces IDOR lock on PATCH /[id]/read, CSRF Origin guard on PATCH/POST, isolated read-all, and blocks banned users with 403", async () => {
    const userA = await signUpUser("idor-a");
    const userB = await signUpUser("idor-b");
    const bannedUser = await signUpUser("banned-reader");

    const [notifA1, notifA2] = await db
      .insert(notifications)
      .values([
        {
          userId: userA.user.id,
          type: "application_message",
          title: "Tin nhắn mới từ HR A1",
          bodyPlain: "Xin mời bạn kiểm tra tin nhắn trong hệ thống.",
          actionUrl: "/candidate/applications",
        },
        {
          userId: userA.user.id,
          type: "offer_sent",
          title: "Offer mới cho A2",
          bodyPlain: "Bạn nhận được Offer mới.",
          actionUrl: "/candidate/applications",
        },
      ])
      .returning();

    const [notifB1] = await db
      .insert(notifications)
      .values([
        {
          userId: userB.user.id,
          type: "user_role_updated",
          title: "Thông báo riêng của User B",
          bodyPlain: "Cập nhật hệ thống cho User B.",
          actionUrl: "/candidate",
        },
      ])
      .returning();

    // 1. CSRF guard: cross-origin PATCH returns 403 INVALID_ORIGIN
    const csrfPatchRes = await notificationMarkReadPatch(
      new NextRequest(`http://localhost:3000/api/notifications/${notifA1!.id}/read`, {
        method: "PATCH",
        headers: {
          cookie: userA.cookieHeader,
          origin: "https://evil.example",
        },
      }),
      { params: Promise.resolve({ id: notifA1!.id }) }
    );
    expect(csrfPatchRes.status).toBe(403);
    expect(await csrfPatchRes.json()).toMatchObject({ code: "INVALID_ORIGIN" });

    // 2. CSRF guard: cross-origin POST /read-all returns 403 INVALID_ORIGIN
    const csrfPostRes = await notificationsReadAllPost(
      new NextRequest("http://localhost:3000/api/notifications/read-all", {
        method: "POST",
        headers: {
          cookie: userA.cookieHeader,
          origin: "https://evil.example",
        },
      })
    );
    expect(csrfPostRes.status).toBe(403);
    expect(await csrfPostRes.json()).toMatchObject({ code: "INVALID_ORIGIN" });

    // 3. IDOR guard: User B calling PATCH /api/notifications/<userA-id>/read returns 404 & leaves readAt NULL
    const idorRes = await notificationMarkReadPatch(
      new NextRequest(`http://localhost:3000/api/notifications/${notifA1!.id}/read`, {
        method: "PATCH",
        headers: {
          cookie: userB.cookieHeader,
          origin: "http://localhost:3000",
        },
      }),
      { params: Promise.resolve({ id: notifA1!.id }) }
    );
    expect(idorRes.status).toBe(404);
    expect(await idorRes.json()).toMatchObject({ code: "NOTIFICATION_NOT_FOUND" });

    const [notifAAfterIdor] = await db
      .select({ readAt: notifications.readAt })
      .from(notifications)
      .where(eq(notifications.id, notifA1!.id));
    expect(notifAAfterIdor?.readAt).toBeNull();

    // 4. User A marks own notification read -> 200 & unreadCount drops 2 -> 1
    const markOwnRes = await notificationMarkReadPatch(
      new NextRequest(`http://localhost:3000/api/notifications/${notifA1!.id}/read`, {
        method: "PATCH",
        headers: {
          cookie: userA.cookieHeader,
          origin: "http://localhost:3000",
        },
      }),
      { params: Promise.resolve({ id: notifA1!.id }) }
    );
    expect(markOwnRes.status).toBe(200);
    expect(markOwnRes.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await markOwnRes.json()).toMatchObject({
      ok: true,
      id: notifA1!.id,
      unreadCount: 1,
    });

    // 5. User A POST /api/notifications/read-all marks only User A's remaining unread row (unreadCount: 0)
    // and MUST NOT touch User B's unread notification!
    const readAllRes = await notificationsReadAllPost(
      new NextRequest("http://localhost:3000/api/notifications/read-all", {
        method: "POST",
        headers: {
          cookie: userA.cookieHeader,
          origin: "http://localhost:3000",
        },
      })
    );
    expect(readAllRes.status).toBe(200);
    expect(readAllRes.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await readAllRes.json()).toMatchObject({
      ok: true,
      updatedCount: 1,
      unreadCount: 0,
    });

    const [notifA2Row, notifB1Row] = await Promise.all([
      db
        .select({ readAt: notifications.readAt })
        .from(notifications)
        .where(eq(notifications.id, notifA2!.id)),
      db
        .select({ readAt: notifications.readAt })
        .from(notifications)
        .where(eq(notifications.id, notifB1!.id)),
    ]);
    expect(notifA2Row[0]?.readAt).not.toBeNull();
    expect(notifB1Row[0]?.readAt).toBeNull();

    // 6. Banned user calling GET /api/notifications returns 403
    await db
      .update(users)
      .set({ bannedAt: new Date(), banReason: "Suspended during notification API test" })
      .where(eq(users.id, bannedUser.user.id));

    const bannedRes = await notificationsGet(
      new NextRequest("http://localhost:3000/api/notifications", {
        method: "GET",
        headers: { cookie: bannedUser.cookieHeader },
      })
    );
    expect(bannedRes.status).toBe(403);
    expect(bannedRes.headers.get("Cache-Control")).toBe("private, no-store");
  });
});
