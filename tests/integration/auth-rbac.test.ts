// @vitest-environment node
import crypto from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { GET as getJwksRoute } from "@/app/.well-known/jwks.json/route";
import { GET as authGet, POST as authPost } from "@/app/api/auth/[...all]/route";
import { GET as getRealtimeTokenRoute } from "@/app/api/realtime/token/route";
import { closeDb, db } from "@/db";
import { jobCollaborators, jobs, members, organizations, sessions, users } from "@/db/schema";
import {
  ForbiddenError,
  TwoFactorRequiredError,
  requireJobAccess,
  requireOrgMember,
  requirePlatformAdmin,
} from "@/features/auth/guards";
import { orgRoles } from "@/features/auth/permissions";
import { auth } from "@/lib/auth";
import {
  DEFAULT_MAINTENANCE_STATE,
  resetMaintenanceRamCacheForTests,
  setMaintenanceRamCache,
} from "@/lib/maintenance";
import { proxy } from "@/proxy";

const TEST_RUN_ID = crypto.randomUUID().slice(0, 8);
const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];

function extractCookieHeader(response: Response): string {
  const setCookies = response.headers.getSetCookie();
  return setCookies.map((cookie) => cookie.split(";")[0] ?? "").join("; ");
}

function decodeJwtSegment<T>(segment: string): T {
  const padded = segment.replace(/-/g, "+").replace(/_/g, "/");
  const json = Buffer.from(padded, "base64").toString("utf8");
  return JSON.parse(json) as T;
}

async function signUpAndGetSession(tag: string) {
  const email = `auth-test-${TEST_RUN_ID}-${tag}@vnitjobs.me`;
  const password = `StrongPass!${TEST_RUN_ID}99`;
  const request = new Request("http://localhost:3000/api/auth/sign-up/email", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://localhost:3000",
    },
    body: JSON.stringify({
      email,
      password,
      name: `Auth Test ${tag}`,
    }),
  });

  const response = await authPost(request);
  expect(response.status).toBe(200);

  const payload = (await response.json()) as {
    user: { id: string; email: string; name: string };
    token?: string;
  };
  createdUserIds.push(payload.user.id);

  const cookieHeader = extractCookieHeader(response);
  expect(cookieHeader).toContain("better-auth.session_token=");

  return {
    email,
    password,
    user: payload.user,
    headers: new Headers({ cookie: cookieHeader }),
  };
}

async function createOrg(tag: string) {
  const [org] = await db
    .insert(organizations)
    .values({
      name: `Auth Test Org ${tag}`,
      slug: `auth-test-org-${TEST_RUN_ID}-${tag}`,
      verificationStatus: "verified",
    })
    .returning();

  if (!org) {
    throw new Error(`Failed to create org ${tag}`);
  }
  createdOrgIds.push(org.id);
  return org;
}

async function createJob(organizationId: string, tag: string) {
  const [job] = await db
    .insert(jobs)
    .values({
      organizationId,
      title: `Senior TypeScript Engineer ${tag}`,
      slug: `auth-test-job-${TEST_RUN_ID}-${tag}`,
      level: "senior",
      workingForm: "hybrid",
      citySlug: "ho-chi-minh",
      descriptionHtml: "<p>TypeScript / Next.js role</p>",
      status: "published",
    })
    .returning();

  if (!job) {
    throw new Error(`Failed to create job ${tag}`);
  }
  return job;
}

describe("Auth route liveness, RBAC permissions matrix, and proxy.ts (Review Focus #5)", () => {
  beforeEach(() => {
    resetMaintenanceRamCacheForTests();
    setMaintenanceRamCache({ ...DEFAULT_MAINTENANCE_STATE, enabled: false });
  });

  it("1. GET /api/auth/ok returns 200 ok and initializes Better Auth context cleanly", async () => {
    const response = await authGet(new Request("http://localhost:3000/api/auth/ok"));
    expect(response.status).toBe(200);
    const body = (await response.json()) as { ok: boolean };
    expect(body).toEqual({ ok: true });

    const ctx = await auth.$context;
    expect(ctx.tables.user).toBeDefined();
    expect(ctx.tables.jwks).toBeDefined();
    expect(ctx.tables.twoFactor).toBeDefined();
    expect(ctx.tables.organization).toBeDefined();
  });

  it("enforces SPEC Section 3 RBAC matrix for recruiter vs hiring_manager vs company_admin", () => {
    expect(orgRoles.recruiter.authorize({ job: ["create", "use_ai_jd"] }).success).toBe(true);
    expect(orgRoles.recruiter.authorize({ application: ["export_csv"] }).success).toBe(false);
    expect(orgRoles.hiring_manager.authorize({ job: ["create"] }).success).toBe(false);
    expect(orgRoles.hiring_manager.authorize({ interview: ["scorecard"] }).success).toBe(true);
    expect(orgRoles.company_admin.authorize({ company: ["verify_domain"] }).success).toBe(true);
  });

  it("7. proxy.ts keeps public routes indexable and gates private routes with 307 + noindex", async () => {
    const publicReq = new NextRequest("https://vnitjobs.me/");
    const publicRes = await proxy(publicReq);
    expect(publicRes.status).toBe(200);
    expect(publicRes.headers.get("X-Robots-Tag")).toBeNull();

    const unauthWorkspaceReq = new NextRequest("https://vnitjobs.me/workspace/demo");
    const unauthWorkspaceRes = await proxy(unauthWorkspaceReq);
    expect(unauthWorkspaceRes.status).toBe(307);
    expect(unauthWorkspaceRes.headers.get("location")).toBe(
      "https://vnitjobs.me/auth/sign-in?next=%2Fworkspace%2Fdemo"
    );
    expect(unauthWorkspaceRes.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");

    const authWorkspaceReq = new NextRequest("https://vnitjobs.me/workspace/demo", {
      headers: {
        cookie: "better-auth.session_token=mock-session-token",
      },
    });
    const authWorkspaceRes = await proxy(authWorkspaceReq);
    expect(authWorkspaceRes.status).toBe(200);
    expect(authWorkspaceRes.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");

    const authPageReq = new NextRequest("https://vnitjobs.me/auth/sign-in");
    const authPageRes = await proxy(authPageReq);
    expect(authPageRes.status).toBe(200);
    expect(authPageRes.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
  });
});

describe("Better Auth UUID, ES256 JWKS, Multi-Tab Tenant Isolation, and Admin 2FA (Postgres)", () => {
  afterAll(async () => {
    if (createdOrgIds.length > 0) {
      await db.delete(organizations).where(inArray(organizations.id, createdOrgIds));
    }
    if (createdUserIds.length > 0) {
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    await closeDb();
  });

  it("2. signs up with Email/Password generating UUID v4 users.id and signs in cleanly", async () => {
    const { email, password, user } = await signUpAndGetSession("signup");
    expect(user.id).toMatch(UUID_V4_RE);

    const signInResponse = await authPost(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ email, password }),
      })
    );
    expect(signInResponse.status).toBe(200);
    const signInPayload = (await signInResponse.json()) as { user: { id: string } };
    expect(signInPayload.user.id).toBe(user.id);
  });

  it("3. exposes ES256 JWKS at /.well-known/jwks.json and mints ES256 realtime JWTs", async () => {
    const unauthRes = await getRealtimeTokenRoute(
      new NextRequest("http://localhost:3000/api/realtime/token")
    );
    expect(unauthRes.status).toBe(401);

    const { user, headers } = await signUpAndGetSession("jwks");
    const tokenRes = await getRealtimeTokenRoute(
      new NextRequest("http://localhost:3000/api/realtime/token", { headers })
    );
    expect(tokenRes.status).toBe(200);

    const tokenBody = (await tokenRes.json()) as { token: string; expiresIn: number };
    expect(tokenBody.expiresIn).toBe(900);

    const segments = tokenBody.token.split(".");
    expect(segments).toHaveLength(3);

    const header = decodeJwtSegment<{ alg: string; kid?: string }>(segments[0] ?? "");
    const payload = decodeJwtSegment<{ sub: string; role: string; platform_role: string }>(
      segments[1] ?? ""
    );
    expect(header.alg).toBe("ES256");
    expect(payload.sub).toBe(user.id);
    expect(payload.sub).toMatch(UUID_V4_RE);
    expect(payload.role).toBe("authenticated");
    expect(payload.platform_role).toBe("user");

    const jwksRes = await getJwksRoute();
    expect(jwksRes.status).toBe(200);
    expect(jwksRes.headers.get("Cache-Control")).toBe(
      "public, s-maxage=300, stale-while-revalidate=600"
    );

    const jwks = (await jwksRes.json()) as { keys: Array<{ alg?: string; kty?: string }> };
    expect(jwks.keys.length).toBeGreaterThan(0);
    expect(jwks.keys.some((key) => key.alg === "ES256")).toBe(true);
  });

  it("4. Review Focus #1: enforces URL-scoped tenant isolation regardless of activeOrganizationId", async () => {
    const { user, headers } = await signUpAndGetSession("multitab");
    const orgA = await createOrg("alpha");
    const orgB = await createOrg("beta");

    await db.insert(members).values([
      {
        organizationId: orgA.id,
        userId: user.id,
        role: "company_admin",
      },
      {
        organizationId: orgB.id,
        userId: user.id,
        role: "hiring_manager",
      },
    ]);

    // Simulate Tab 1 setting activeOrganizationId = orgA on the shared session record
    await db
      .update(sessions)
      .set({ activeOrganizationId: orgA.id })
      .where(eq(sessions.userId, user.id));

    await expect(
      requireOrgMember(orgB.slug, ["owner", "company_admin"], { headers })
    ).rejects.toBeInstanceOf(ForbiddenError);

    const orgBContext = await requireOrgMember(orgB.slug, ["hiring_manager"], { headers });
    expect(orgBContext.organization.id).toBe(orgB.id);
    expect(orgBContext.member.role).toBe("hiring_manager");
  });

  it("5. Review Focus #2: blocks platform admin without 2FA and allows once twoFactorEnabled=true", async () => {
    const { user, headers } = await signUpAndGetSession("admin2fa");

    await db
      .update(users)
      .set({ platformRole: "admin", twoFactorEnabled: false })
      .where(eq(users.id, user.id));

    await expect(requirePlatformAdmin({ headers })).rejects.toBeInstanceOf(TwoFactorRequiredError);

    await db.update(users).set({ twoFactorEnabled: true }).where(eq(users.id, user.id));

    const adminSession = await requirePlatformAdmin({ headers });
    expect(adminSession.user.id).toBe(user.id);
    expect(adminSession.user.platformRole).toBe("admin");
    expect(adminSession.user.twoFactorEnabled).toBe(true);
  });

  it("6. scopes hiring_manager access strictly to jobs assigned in job_collaborators", async () => {
    const { user, headers } = await signUpAndGetSession("hm-scope");
    const org = await createOrg("hm");
    const assignedJob = await createJob(org.id, "assigned");
    const unassignedJob = await createJob(org.id, "unassigned");

    await db.insert(members).values({
      organizationId: org.id,
      userId: user.id,
      role: "hiring_manager",
    });

    await db.insert(jobCollaborators).values({
      jobId: assignedJob.id,
      userId: user.id,
      role: "hiring_manager",
    });

    const allowed = await requireJobAccess(org.slug, assignedJob.id, { headers });
    expect(allowed.job.id).toBe(assignedJob.id);
    expect(allowed.collaboratorRole).toBe("hiring_manager");

    await expect(
      requireJobAccess(org.slug, unassignedJob.id, { headers })
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});
