// @vitest-environment node
import crypto from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  currentHeaders: new Headers(),
  revalidatedPaths: [] as string[],
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => hoisted.currentHeaders),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn((path: string) => {
    hoisted.revalidatedPaths.push(path);
  }),
}));

import { POST as authPost } from "@/app/api/auth/[...all]/route";
import { closeDb, db } from "@/db";
import { auditLogs, platformSettings, users } from "@/db/schema";
import { updateMaintenanceModeAction } from "@/features/admin/maintenance-actions";
import {
  getMaintenanceStateFromDb,
  MAINTENANCE_SETTINGS_KEY,
} from "@/features/admin/maintenance-service";
import {
  resetAdminStepUpMemoryForTests,
  verifyAdminStepUpTotp,
} from "@/features/admin/step-up-service";
import { auth } from "@/lib/auth";
import { MAINTENANCE_REDIS_KEY } from "@/lib/constants";
import {
  DEFAULT_MAINTENANCE_STATE,
  resetMaintenanceRamCacheForTests,
  setMaintenanceRamCache,
} from "@/lib/maintenance";
import { resetInMemoryRateLimitStore } from "@/lib/rate-limit";
import { getRedisClient, withRedisTimeout } from "@/lib/redis";
import { proxy } from "@/proxy";

const TEST_RUN_ID = crypto.randomUUID().slice(0, 8);
const createdUserIds: string[] = [];

function extractCookieHeader(response: Response): string {
  const setCookies = response.headers.getSetCookie();
  return setCookies.map((cookie) => cookie.split(";")[0] ?? "").join("; ");
}

async function signUpUserWithRole(
  tag: string,
  platformRole: "user" | "admin" | "superadmin",
  twoFactorEnabled: boolean
) {
  const email = `v214b-maint-${TEST_RUN_ID}-${tag}@vnitjobs.me`;
  const password = `StrongPass!${TEST_RUN_ID}88`;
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
        name: `Maint Test ${tag}`,
      }),
    })
  );
  expect(response.status).toBe(200);
  const payload = (await response.json()) as {
    user: { id: string; email: string; name: string };
  };
  createdUserIds.push(payload.user.id);

  await db
    .update(users)
    .set({ platformRole, twoFactorEnabled })
    .where(eq(users.id, payload.user.id));

  const cookieHeader = extractCookieHeader(response);
  const reqHeaders = new Headers({
    cookie: cookieHeader,
    "user-agent": "Vitest/v214b-maintenance",
  });

  const activeSession = await auth.api.getSession({ headers: reqHeaders });
  if (!activeSession?.session?.id) {
    throw new Error(`Missing active session for ${email}`);
  }

  return {
    userId: payload.user.id,
    sessionId: activeSession.session.id,
    headers: reqHeaders,
  };
}

describe("v2.14-B Maintenance Mode — Proxy 503 Gate, Bypasses & Superadmin Step-Up Action", () => {
  beforeEach(() => {
    hoisted.currentHeaders = new Headers();
    hoisted.revalidatedPaths = [];
    resetMaintenanceRamCacheForTests();
    resetAdminStepUpMemoryForTests();
  });

  afterAll(async () => {
    // Restore maintenance_mode in DB to default OFF so local DB stays healthy
    await db
      .insert(platformSettings)
      .values({
        key: MAINTENANCE_SETTINGS_KEY,
        valueJson: {
          enabled: false,
          messageVi: null,
          messageEn: null,
          estimatedEndAt: null,
          retryAfterSeconds: 300,
        },
      })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: {
          valueJson: {
            enabled: false,
            messageVi: null,
            messageEn: null,
            estimatedEndAt: null,
            retryAfterSeconds: 300,
          },
          updatedAt: new Date(),
        },
      });

    if (createdUserIds.length > 0) {
      await db.delete(auditLogs).where(inArray(auditLogs.actorUserId, createdUserIds));
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    const redis = getRedisClient();
    if (redis !== null) {
      try {
        await withRedisTimeout(
          redis.set(
            MAINTENANCE_REDIS_KEY,
            JSON.stringify({
              enabled: false,
              messageVi: null,
              messageEn: null,
              estimatedEndAt: null,
              retryAfterSeconds: 300,
            })
          ),
          "maintenance.testCleanup"
        );
      } catch {
        // Ignore cleanup Redis errors
      }
    }
    resetInMemoryRateLimitStore();
    resetMaintenanceRamCacheForTests();
    resetAdminStepUpMemoryForTests();
    await closeDb();
  });

  it("returns 503 rewrite /maintenance for Web, 503 JSON for /api/*, and bypasses all 6 prefixes when maintenance is ON", async () => {
    setMaintenanceRamCache({
      enabled: true,
      messageVi: "Đang nâng cấp cụm cơ sở dữ liệu.",
      messageEn: "Upgrading database cluster.",
      estimatedEndAt: "2026-12-25T10:00:00.000Z",
      retryAfterSeconds: 420,
    });

    // 1. Web page -> 503 rewrite to /maintenance + Retry-After + noindex
    const webRes = await proxy(new NextRequest("https://vnitjobs.me/search?q=react"));
    expect(webRes.status).toBe(503);
    expect(webRes.headers.get("Retry-After")).toBe("420");
    expect(webRes.headers.get("Cache-Control")).toBe("no-store");
    expect(webRes.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    expect(webRes.headers.get("x-middleware-rewrite")).toBe("https://vnitjobs.me/maintenance");

    // 2. Public/User API -> 503 JSON + Retry-After
    const apiRes = await proxy(new NextRequest("https://vnitjobs.me/api/jobs"));
    expect(apiRes.status).toBe(503);
    expect(apiRes.headers.get("Retry-After")).toBe("420");
    expect(apiRes.headers.get("Cache-Control")).toBe("no-store");
    const apiBody = (await apiRes.json()) as {
      ok: boolean;
      code: string;
      error: string;
      retryAfterSeconds: number;
      estimatedEndAt: string | null;
    };
    expect(apiBody).toEqual({
      ok: false,
      code: "MAINTENANCE_MODE",
      error: "Đang nâng cấp cụm cơ sở dữ liệu.",
      retryAfterSeconds: 420,
      estimatedEndAt: "2026-12-25T10:00:00.000Z",
    });

    // 3. Bypass ALL 6 prefixes (+ /api/healthz)
    const bypassCases: Array<{ url: string; headers?: Record<string, string>; expectedStatus: number }> = [
      {
        url: "https://vnitjobs.me/admin/settings",
        headers: { cookie: "better-auth.session_token=mock-admin-cookie" },
        expectedStatus: 200,
      },
      { url: "https://vnitjobs.me/auth/sign-in", expectedStatus: 200 },
      { url: "https://vnitjobs.me/api/auth/get-session", expectedStatus: 200 },
      { url: "https://vnitjobs.me/api/health", expectedStatus: 200 },
      { url: "https://vnitjobs.me/api/healthz", expectedStatus: 200 },
      { url: "https://vnitjobs.me/api/cron/daily", expectedStatus: 200 },
      { url: "https://vnitjobs.me/maintenance", expectedStatus: 200 },
    ];

    for (const tc of bypassCases) {
      const res = await proxy(new NextRequest(tc.url, { headers: tc.headers }));
      expect(res.status, `Bypass failed for ${tc.url}`).toBe(tc.expectedStatus);
      expect(res.headers.get("x-middleware-rewrite")).toBeNull();
    }
  });

  it("passes /api/* straight through with 200/next when maintenance is OFF", async () => {
    setMaintenanceRamCache({ ...DEFAULT_MAINTENANCE_STATE, enabled: false });

    const apiRes = await proxy(new NextRequest("https://vnitjobs.me/api/jobs"));
    expect(apiRes.status).toBe(200);
    expect(apiRes.headers.get("Link")).toBeNull();
    expect(apiRes.headers.get("X-Robots-Tag")).toBeNull();
    expect(apiRes.headers.get("Retry-After")).toBeNull();
  });

  it("enforces superadmin RBAC + 15m TOTP Step-Up on updateMaintenanceModeAction and syncs DB + audit_logs + RAM cache", async () => {
    const regularAdmin = await signUpUserWithRole("admin", "admin", true);
    const superAdmin = await signUpUserWithRole("super", "superadmin", true);

    // 1. Regular admin (non-superadmin) is rejected with 403 FORBIDDEN
    hoisted.currentHeaders = regularAdmin.headers;
    const forbiddenRes = await updateMaintenanceModeAction({
      enabled: true,
      messageVi: "Thử bật bảo trì",
      retryAfterSeconds: 300,
    });
    expect(forbiddenRes).toMatchObject({
      ok: false,
      statusCode: 403,
      code: "FORBIDDEN",
    });

    // 2. Superadmin without Step-Up grant is rejected with ADMIN_STEP_UP_REQUIRED
    hoisted.currentHeaders = superAdmin.headers;
    const stepUpRes = await updateMaintenanceModeAction({
      enabled: true,
      messageVi: "Bảo trì bởi superadmin",
      retryAfterSeconds: 300,
    });
    expect(stepUpRes).toMatchObject({
      ok: false,
      statusCode: 403,
      code: "ADMIN_STEP_UP_REQUIRED",
    });

    // 3. Superadmin WITH Step-Up grant succeeds, updates DB + audit_logs + RAM cache + revalidates paths
    const stepUpGrant = await verifyAdminStepUpTotp({
      session: {
        user: { id: superAdmin.userId },
        session: { id: superAdmin.sessionId },
      },
      code: String(100000 + Math.floor(Math.random() * 899999)),
      verifyTotpImpl: async () => true,
      writeAuditLogImpl: async () => {},
    });
    expect(stepUpGrant.ok).toBe(true);

    const enableRes = await updateMaintenanceModeAction({
      enabled: true,
      messageVi: "Bảo trì nâng cấp hệ thống định kỳ",
      messageEn: "Scheduled system upgrade",
      estimatedEndAt: "2026-12-26T08:00:00.000Z",
      retryAfterSeconds: 600,
    });
    expect(enableRes.ok).toBe(true);
    if (enableRes.ok) {
      expect(enableRes.state).toEqual({
        enabled: true,
        messageVi: "Bảo trì nâng cấp hệ thống định kỳ",
        messageEn: "Scheduled system upgrade",
        estimatedEndAt: "2026-12-26T08:00:00.000Z",
        retryAfterSeconds: 600,
      });
    }

    // Verify revalidated paths
    expect(hoisted.revalidatedPaths).toEqual(
      expect.arrayContaining(["/admin", "/admin/settings", "/maintenance", "/"])
    );

    // Verify authoritative DB state
    const dbState = await getMaintenanceStateFromDb();
    expect(dbState.enabled).toBe(true);
    expect(dbState.messageVi).toBe("Bảo trì nâng cấp hệ thống định kỳ");
    expect(dbState.retryAfterSeconds).toBe(600);

    // Verify audit_logs entry
    const [auditRow] = await db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.actorUserId, superAdmin.userId),
          eq(auditLogs.action, "admin.system.maintenance_updated")
        )
      )
      .orderBy(desc(auditLogs.createdAt))
      .limit(1);

    expect(auditRow).toBeDefined();
    expect(auditRow?.targetType).toBe("platform_setting");
    expect(auditRow?.targetId).toBeNull();
    expect(auditRow?.metadataJson).toMatchObject({
      settingKey: "maintenance_mode",
      enabled: true,
      retryAfterSeconds: 600,
    });

    // Verify RAM cache was updated in 0ms -> proxy immediately returns 503
    const liveProxyOn = await proxy(new NextRequest("https://vnitjobs.me/"));
    expect(liveProxyOn.status).toBe(503);
    expect(liveProxyOn.headers.get("Retry-After")).toBe("600");

    // 4. Toggle OFF -> DB & RAM cache immediately return to normal
    const disableRes = await updateMaintenanceModeAction({
      enabled: false,
      retryAfterSeconds: 300,
    });
    expect(disableRes.ok).toBe(true);
    const dbOff = await getMaintenanceStateFromDb();
    expect(dbOff.enabled).toBe(false);

    const liveProxyOff = await proxy(new NextRequest("https://vnitjobs.me/"));
    expect(liveProxyOff.status).toBe(200);
  });
});
