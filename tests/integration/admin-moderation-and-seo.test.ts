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
import { GET as getRobotsTxt } from "@/app/robots.txt/route";
import { GET as getSitemapIndex } from "@/app/sitemap.xml/route";
import { GET as getChildSitemap } from "@/app/sitemaps/[file]/route";
import { closeDb, db } from "@/db";
import {
  aiAnalysisCache,
  auditLogs,
  jobs,
  members,
  notifications,
  organizations,
  users,
} from "@/db/schema";
import {
  adminHideJobAction,
  adminRestoreJobAction,
  approveJobModerationAction,
  approveOrganizationAction,
  rejectJobModerationAction,
  rejectOrganizationAction,
  suspendOrganizationAction,
  unbanOrganizationAction,
} from "@/features/admin/actions";
import {
  adminHideJob,
  adminRestoreJob,
  approveJobModeration,
  approveOrganization,
  rejectJobModeration,
  rejectOrganization,
  suspendOrganization,
  unbanOrganization,
} from "@/features/admin/moderation";
import {
  getAdminModerationSummary,
  listJobsForAdmin,
  listOrganizationsForAdmin,
  listRecentAuditLogs,
} from "@/features/admin/queries";
import {
  grantAdminStepUpForTests,
  resetAdminStepUpMemoryForTests,
} from "@/features/admin/step-up-service";
import { requirePlatformAdmin } from "@/features/auth/guards";
import { buildJobPostingJsonLd, serializeJsonLdSafe } from "@/features/seo/json-ld";
import { buildSitemapIndexXml } from "@/features/seo/sitemaps";

const TEST_RUN_ID = crypto.randomUUID().slice(0, 8);
const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];

function extractCookieHeader(response: Response): string {
  const setCookies = response.headers.getSetCookie();
  return setCookies.map((cookie) => cookie.split(";")[0] ?? "").join("; ");
}

async function signUpUser(tag: string) {
  const email = `adm-seo-${TEST_RUN_ID}-${tag}@vnitjobs.me`;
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
        name: `Admin SEO Test ${tag}`,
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
    headers: new Headers({ cookie: cookieHeader }),
  };
}

async function createTestOrg(
  tag: string,
  overrides: Partial<typeof organizations.$inferInsert> = {}
) {
  const [org] = await db
    .insert(organizations)
    .values({
      name: `Test Org ${TEST_RUN_ID} ${tag}`,
      slug: `test-org-${TEST_RUN_ID}-${tag}`,
      citySlug: "ho-chi-minh",
      verificationStatus: "pending",
      ...overrides,
    })
    .returning();

  if (!org) {
    throw new Error(`Failed to create test org ${tag}`);
  }
  createdOrgIds.push(org.id);
  return org;
}

async function createTestJob(
  organizationId: string,
  tag: string,
  overrides: Partial<typeof jobs.$inferInsert> = {}
) {
  const [job] = await db
    .insert(jobs)
    .values({
      organizationId,
      title: `Test Engineer ${TEST_RUN_ID} ${tag}`,
      slug: `test-job-${TEST_RUN_ID}-${tag}`,
      level: "senior",
      workingForm: "hybrid",
      citySlug: "ho-chi-minh",
      address: "Quận 1, TP. Hồ Chí Minh",
      salaryCurrency: "VND",
      salaryType: "gross",
      salaryMin: 40_000_000,
      salaryMax: 60_000_000,
      descriptionHtml: "<p>Build reliable backend services.</p>",
      headcount: 2,
      hiredCount: 0,
      status: "pending_moderation",
      pausedByEmployer: false,
      deadlineAt: new Date("2028-12-31T00:00:00Z"),
      ...overrides,
    })
    .returning();

  if (!job) {
    throw new Error(`Failed to create test job ${tag}`);
  }
  return job;
}

afterAll(async () => {
  if (createdOrgIds.length > 0) {
    await db.delete(auditLogs).where(inArray(auditLogs.organizationId, createdOrgIds));
    await db.delete(organizations).where(inArray(organizations.id, createdOrgIds));
  }
  if (createdUserIds.length > 0) {
    await db.delete(auditLogs).where(inArray(auditLogs.actorUserId, createdUserIds));
    await db.delete(notifications).where(inArray(notifications.userId, createdUserIds));
    await db.delete(users).where(inArray(users.id, createdUserIds));
  }
  await closeDb();
});

describe("Dynamic Sitemaps & robots.txt (Seed Parity + activeJobWhere + >=3 SEO threshold)", () => {
  it("GET /sitemap.xml returns valid XML index with all child sitemaps and vnitjobs.me domain", async () => {
    const response = await getSitemapIndex();
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/xml; charset=utf-8");
    expect(response.headers.get("Cache-Control")).toBe(
      "public, s-maxage=300, stale-while-revalidate=600"
    );

    const xml = await response.text();
    expect(xml).toContain("<sitemapindex");
    expect(xml).toContain("/sitemaps/static.xml");
    expect(xml).toContain("/sitemaps/companies.xml");
    expect(xml).toContain("/sitemaps/seo-landings.xml");
    expect(xml).toContain("/sitemaps/jobs-1.xml");
    expect(xml).not.toContain("vn-itjobs.com");

    const prodIndex = await buildSitemapIndexXml("https://vnitjobs.me");
    expect(prodIndex).toContain("https://vnitjobs.me/sitemaps/jobs-1.xml");
    expect(prodIndex).not.toContain("vn-itjobs.com");
  });

  it("GET /sitemaps/jobs-1.xml includes only active verified jobs and excludes pending org / draft", async () => {
    const response = await getChildSitemap(
      new NextRequest("https://vnitjobs.me/sitemaps/jobs-1.xml"),
      { params: Promise.resolve({ file: "jobs-1.xml" }) }
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/xml; charset=utf-8");
    expect(response.headers.get("Cache-Control")).toBe(
      "public, s-maxage=300, stale-while-revalidate=600"
    );

    const xml = await response.text();
    const expectedActiveSlugs = [
      "techviet-senior-fullstack-nextjs-typescript",
      "techviet-middle-backend-go-postgresql",
      "techviet-tech-lead-platform-kubernetes",
      "techviet-frontend-intern-react-typescript",
      "techviet-junior-qa-automation-playwright",
      "saigoncloud-senior-java-spring-boot",
      "saigoncloud-middle-devops-aws-terraform",
      "saigoncloud-fresher-mobile-flutter",
    ];
    for (const slug of expectedActiveSlugs) {
      expect(xml).toContain(`/jobs/${slug}</loc>`);
    }

    // Pending org job and draft job MUST be excluded by activeJobWhere
    expect(xml).not.toContain("hanoi-ai-labs-middle-ai-llm-python");
    expect(xml).not.toContain("techviet-draft-staff-systems-rust");
  });

  it("GET /sitemaps/companies.xml and /sitemaps/static.xml expose only verified public entities", async () => {
    const companiesRes = await getChildSitemap(
      new NextRequest("https://vnitjobs.me/sitemaps/companies.xml"),
      { params: Promise.resolve({ file: "companies.xml" }) }
    );
    expect(companiesRes.status).toBe(200);
    const companiesXml = await companiesRes.text();
    expect(companiesXml).toContain("/companies/techviet-labs</loc>");
    expect(companiesXml).toContain("/companies/saigoncloud</loc>");
    expect(companiesXml).not.toContain("/companies/hanoi-ai-labs</loc>");

    const staticRes = await getChildSitemap(
      new NextRequest("https://vnitjobs.me/sitemaps/static.xml"),
      { params: Promise.resolve({ file: "static.xml" }) }
    );
    expect(staticRes.status).toBe(200);
    const staticXml = await staticRes.text();
    expect(staticXml).toContain("/search</loc>");
    expect(staticXml).toContain("/companies</loc>");
  });

  it("GET /sitemaps/seo-landings.xml strictly enforces SEO_INDEX_MIN_JOBS >= 3 threshold", async () => {
    const response = await getChildSitemap(
      new NextRequest("https://vnitjobs.me/sitemaps/seo-landings.xml"),
      { params: Promise.resolve({ file: "seo-landings.xml" }) }
    );
    expect(response.status).toBe(200);
    const xml = await response.text();

    // Seed has >= 3 active jobs for typescript (4), postgresql (4), ho-chi-minh (6)
    expect(xml).toContain("/viec-lam-it/typescript</loc>");
    expect(xml).toContain("/viec-lam-it/postgresql</loc>");
    expect(xml).toContain("/viec-lam-it/tai-ho-chi-minh</loc>");
    expect(xml).toContain("/viec-lam-it/typescript/ho-chi-minh</loc>");
    expect(xml).toContain("/viec-lam-it/postgresql/ho-chi-minh</loc>");

    // Seed has < 3 active jobs for da-nang (2), rust (0), remote (2)
    expect(xml).not.toContain("/viec-lam-it/tai-da-nang</loc>");
    expect(xml).not.toContain("/viec-lam-it/rust</loc>");
    expect(xml).not.toContain("/viec-lam-it/remote</loc>");
  });

  it("GET /sitemaps/[file] returns 404 for invalid filenames or out-of-range job pages", async () => {
    const invalidFiles = ["invalid.xml", "jobs-0.xml", "jobs-abc.xml", "jobs-99.xml", "../etc"];
    for (const file of invalidFiles) {
      const res = await getChildSitemap(
        new NextRequest(`https://vnitjobs.me/sitemaps/${encodeURIComponent(file)}`),
        { params: Promise.resolve({ file }) }
      );
      expect(res.status).toBe(404);
    }
  });

  it("GET /robots.txt preserves Content-Signal, disallows private areas, and points to sitemap.xml", async () => {
    const response = getRobotsTxt();
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/plain; charset=utf-8");

    const text = await response.text();
    expect(text).toContain("Content-Signal: ai-train=no, search=yes, ai-input=yes");
    expect(text).toContain("Disallow: /admin");
    expect(text).toContain("Disallow: /workspace");
    expect(text).toContain("Disallow: /candidate");
    expect(text).toContain("Disallow: /auth");
    expect(text).toContain("Disallow: /api/");
    expect(text).toMatch(/Sitemap:\s+https?:\/\/[^\s]+\/sitemap\.xml/);
    expect(text).not.toContain("vn-itjobs.com");
  });
});

describe("Google Jobs JSON-LD Builder & XSS-Safe Serialization", () => {
  it("builds valid JobPosting JSON-LD for VND Hybrid role without hardcoded Keangnam or legacy domain", () => {
    const jsonLd = buildJobPostingJsonLd(
      {
        id: "00000000-0000-4000-8000-000000999001",
        slug: "senior-fullstack-vnd-hybrid",
        title: "Senior Fullstack Engineer (Next.js & PostgreSQL)",
        descriptionHtml:
          '<p>Xây dựng hệ thống <strong>SaaS</strong> &amp; Fintech.</p><script>alert("xss")</script>',
        level: "senior",
        workingForm: "hybrid",
        citySlug: "ho-chi-minh",
        address: "Tầng 12, Lim Tower 3, Quận 1",
        salaryCurrency: "VND",
        salaryType: "gross",
        salaryMin: 45_000_000,
        salaryMax: 65_000_000,
        isNegotiable: false,
        publishedAt: new Date("2026-03-01T08:00:00Z"),
        deadlineAt: new Date("2026-06-01T08:00:00Z"),
        organization: {
          name: "TechViet Labs",
          slug: "techviet-labs",
          websiteUrl: "https://techviet.vn",
          logoUrl: "https://techviet.vn/logo.png",
        },
      },
      "https://vnitjobs.me"
    );

    expect(jsonLd["@context"]).toBe("https://schema.org");
    expect(jsonLd["@type"]).toBe("JobPosting");
    expect(jsonLd.employmentType).toBe("FULL_TIME");
    expect(jsonLd.directApply).toBe(true);
    expect(jsonLd.jobLocationType).toBeUndefined();
    expect(jsonLd.applicantLocationRequirements).toBeUndefined();
    expect(jsonLd.description).toContain("<p>Xây dựng hệ thống <strong>SaaS</strong>");
    expect(String(jsonLd.description)).not.toContain("<script>");

    const baseSalary = jsonLd.baseSalary as {
      currency: string;
      value: { minValue: number; maxValue: number; unitText: string };
    };
    expect(baseSalary.currency).toBe("VND");
    expect(baseSalary.value.minValue).toBe(45_000_000);
    expect(baseSalary.value.maxValue).toBe(65_000_000);
    expect(baseSalary.value.unitText).toBe("MONTH");

    const jobLocation = jsonLd.jobLocation as {
      address: { streetAddress: string; addressLocality: string; addressCountry: string };
    };
    expect(jobLocation.address.streetAddress).toBe("Tầng 12, Lim Tower 3, Quận 1");
    expect(jobLocation.address.addressLocality).toBe("Thành phố Hồ Chí Minh");
    expect(jobLocation.address.addressCountry).toBe("VN");

    const serialized = serializeJsonLdSafe(jsonLd);
    expect(serialized).not.toContain("Keangnam");
    expect(serialized).not.toContain("vn-itjobs.com");
  });

  it("builds USD Remote JSON-LD with TELECOMMUTE and VN applicantLocationRequirements", () => {
    const jsonLd = buildJobPostingJsonLd({
      id: "00000000-0000-4000-8000-000000999002",
      slug: "remote-java-usd",
      title: "Senior Java Engineer (Remote)",
      descriptionHtml: "<p>Core banking microservices.</p>",
      level: "senior",
      workingForm: "remote",
      citySlug: "da-nang",
      address: null,
      salaryCurrency: "USD",
      salaryType: "net",
      salaryMin: 2_200,
      salaryMax: 3_200,
      isNegotiable: false,
      publishedAt: new Date("2026-03-01T08:00:00Z"),
      deadlineAt: new Date("2026-06-01T08:00:00Z"),
      organization: {
        name: "SaigonCloud",
        slug: "saigoncloud",
        websiteUrl: null,
        logoUrl: null,
      },
    });

    const baseSalary = jsonLd.baseSalary as { currency: string };
    expect(baseSalary.currency).toBe("USD");
    expect(jsonLd.jobLocationType).toBe("TELECOMMUTE");
    expect(jsonLd.applicantLocationRequirements).toEqual({
      "@type": "Country",
      name: "VN",
    });
  });

  it("omits baseSalary when negotiable with null min/max and escapes </script> XSS payloads", () => {
    const xssTitle = 'Backend Lead </script><img src=x onerror="alert(1)">';
    const jsonLd = buildJobPostingJsonLd({
      id: "00000000-0000-4000-8000-000000999003",
      slug: "intern-negotiable",
      title: xssTitle,
      descriptionHtml: "<p>Thực tập sinh backend</p>",
      level: "intern",
      workingForm: "onsite",
      citySlug: "ha-noi",
      address: "Cầu Giấy, Hà Nội",
      salaryCurrency: "VND",
      salaryType: "gross",
      salaryMin: null,
      salaryMax: null,
      isNegotiable: true,
      publishedAt: new Date("2026-03-01T08:00:00Z"),
      deadlineAt: null,
      organization: {
        name: "Safe Corp",
        slug: "safe-corp",
        websiteUrl: "https://safecorp.vn",
        logoUrl: null,
      },
    });

    expect(jsonLd.employmentType).toBe("INTERN");
    expect(jsonLd.baseSalary).toBeUndefined();
    expect(jsonLd.validThrough).toBeUndefined();

    const safeJson = serializeJsonLdSafe(jsonLd);
    expect(safeJson).not.toContain("<");
    expect(safeJson).not.toContain("</script>");
    expect(safeJson).toContain("\\u003c/script>");

    const reparsed = JSON.parse(safeJson) as { title: string };
    expect(reparsed.title).toBe(xssTitle);
  });
});

describe("Admin 2FA Moderation Actions, Employer Reactivation Safety & Audit Logs (Postgres)", () => {
  beforeEach(() => {
    hoisted.currentHeaders = new Headers();
    hoisted.revalidatedPaths = [];
  });

  it("rejects non-admin and admin-without-2FA on Server Actions, then allows 2FA admin with audit_logs", async () => {
    const regularUser = await signUpUser("regular");
    const adminUser = await signUpUser("admin2fa");
    const orgOwner = await signUpUser("org-owner");
    const pendingOrg = await createTestOrg("pending-2fa", {
      verificationStatus: "pending",
    });

    await db.insert(members).values({
      organizationId: pendingOrg.id,
      userId: orgOwner.user.id,
      role: "owner",
    });

    // 1. Regular user must be rejected
    hoisted.currentHeaders = regularUser.headers;
    const regularRes = await approveOrganizationAction({ organizationId: pendingOrg.id });
    expect(regularRes.ok).toBe(false);
    if (!regularRes.ok) {
      expect(regularRes.code).toBe("FORBIDDEN");
    }

    // 2. Admin without 2FA must be rejected
    await db
      .update(users)
      .set({ platformRole: "admin", twoFactorEnabled: false })
      .where(eq(users.id, adminUser.user.id));

    hoisted.currentHeaders = adminUser.headers;
    const no2faRes = await approveOrganizationAction({ organizationId: pendingOrg.id });
    expect(no2faRes.ok).toBe(false);
    if (!no2faRes.ok) {
      expect(no2faRes.code).toBe("TWO_FACTOR_REQUIRED");
    }

    // Verify org is still pending
    const [stillPending] = await db
      .select({ verificationStatus: organizations.verificationStatus })
      .from(organizations)
      .where(eq(organizations.id, pendingOrg.id));
    expect(stillPending?.verificationStatus).toBe("pending");

    // 3. Admin with 2FA enabled succeeds, writes audit_logs + notifications, and revalidates paths
    await db.update(users).set({ twoFactorEnabled: true }).where(eq(users.id, adminUser.user.id));

    const approvedRes = await approveOrganizationAction({
      organizationId: pendingOrg.id,
      note: "Đã kiểm tra MST và domain doanh nghiệp",
    });
    expect(approvedRes).toEqual({ ok: true });
    expect(hoisted.revalidatedPaths).toContain("/admin");
    expect(hoisted.revalidatedPaths).toContain("/admin/organizations");
    expect(hoisted.revalidatedPaths).toContain(`/companies/${pendingOrg.slug}`);

    const [verifiedOrg] = await db
      .select({
        verificationStatus: organizations.verificationStatus,
        verifiedByUserId: organizations.verifiedByUserId,
        verifiedAt: organizations.verifiedAt,
      })
      .from(organizations)
      .where(eq(organizations.id, pendingOrg.id));
    expect(verifiedOrg?.verificationStatus).toBe("verified");
    expect(verifiedOrg?.verifiedByUserId).toBe(adminUser.user.id);
    expect(verifiedOrg?.verifiedAt).not.toBeNull();

    const [audit] = await db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.organizationId, pendingOrg.id),
          eq(auditLogs.action, "admin.organization.approved")
        )
      )
      .orderBy(desc(auditLogs.createdAt))
      .limit(1);
    expect(audit?.actorUserId).toBe(adminUser.user.id);
    expect(audit?.targetType).toBe("organization");
    expect(audit?.targetId).toBe(pendingOrg.id);

    const [ownerNotif] = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.userId, orgOwner.user.id),
          eq(notifications.type, "organization_verified")
        )
      )
      .limit(1);
    expect(ownerNotif).toBeDefined();

    // Exercise remaining server action wrappers briefly to verify 2FA path & validation
    const badReject = await rejectOrganizationAction({
      organizationId: pendingOrg.id,
      reason: "a",
    });
    expect(badReject.ok).toBe(false);

    const adminSession = await requirePlatformAdmin({ headers: adminUser.headers });
    grantAdminStepUpForTests(adminSession);

    const suspendRes = await suspendOrganizationAction({
      organizationId: pendingOrg.id,
      reason: "Tạm khóa kiểm tra vi phạm",
    });
    expect(suspendRes).toEqual({ ok: true });
    resetAdminStepUpMemoryForTests();

    const unbanRes = await unbanOrganizationAction({
      organizationId: pendingOrg.id,
      note: "Đã xác minh lại",
    });
    expect(unbanRes).toEqual({ ok: true });
  });

  it("Review Focus #5: strictly enforces Employer Reactivation Safety across all 3 forbidden cases", async () => {
    const adminUser = await signUpUser("reactivation-admin");
    await db
      .update(users)
      .set({ platformRole: "superadmin", twoFactorEnabled: true })
      .where(eq(users.id, adminUser.user.id));

    const now = new Date("2026-06-15T10:00:00Z");
    const futureDeadline = new Date("2026-12-31T00:00:00Z");
    const pastDeadline = new Date("2026-05-01T00:00:00Z");

    const org = await createTestOrg("reactivation-safety", {
      verificationStatus: "verified",
      verifiedAt: new Date("2026-01-10T00:00:00Z"),
      verifiedByUserId: adminUser.user.id,
    });

    // (a) Employer-paused job (valid headcount + future deadline) -> MUST NEVER be reopened
    const jobEmployerPaused = await createTestJob(org.id, "case-a-employer-paused", {
      status: "paused",
      pausedByEmployer: true,
      headcount: 2,
      hiredCount: 0,
      deadlineAt: futureDeadline,
    });

    // (b) Admin-paused job with hiredCount === headcount -> MUST NEVER be reopened
    const jobFilled = await createTestJob(org.id, "case-b-filled", {
      status: "paused",
      pausedByEmployer: false,
      headcount: 1,
      hiredCount: 1,
      deadlineAt: futureDeadline,
    });

    // (c) Admin-paused job with expired deadline -> MUST NEVER be reopened
    const jobExpired = await createTestJob(org.id, "case-c-expired", {
      status: "paused",
      pausedByEmployer: false,
      headcount: 2,
      hiredCount: 0,
      deadlineAt: pastDeadline,
    });

    // (d) Admin-paused job that is eligible (not employer paused, hired < headcount, future deadline)
    const jobEligible = await createTestJob(org.id, "case-d-eligible", {
      status: "paused",
      pausedByEmployer: false,
      headcount: 2,
      hiredCount: 0,
      deadlineAt: futureDeadline,
    });

    // Suspend the org first and verify employer-paused flag is preserved
    const suspended = await suspendOrganization({
      actorUserId: adminUser.user.id,
      organizationId: org.id,
      reason: "Kiểm tra an toàn hệ thống",
      now,
    });
    expect(suspended.ok).toBe(true);

    // Unban org: ONLY (d) must be reactivated to published; (a), (b), (c) MUST stay paused
    const unbanned = await unbanOrganization({
      actorUserId: adminUser.user.id,
      organizationId: org.id,
      note: "Hoàn tất kiểm tra",
      now,
    });
    expect(unbanned.ok).toBe(true);
    if (unbanned.ok) {
      expect(unbanned.verificationStatus).toBe("verified");
      expect(unbanned.reactivatedJobIds).toEqual([jobEligible.id]);
    }

    const statesAfterUnban = await db
      .select({
        id: jobs.id,
        status: jobs.status,
        pausedByEmployer: jobs.pausedByEmployer,
      })
      .from(jobs)
      .where(inArray(jobs.id, [jobEmployerPaused.id, jobFilled.id, jobExpired.id, jobEligible.id]));

    const byId = new Map(statesAfterUnban.map((row) => [row.id, row]));
    expect(byId.get(jobEmployerPaused.id)?.status).toBe("paused");
    expect(byId.get(jobEmployerPaused.id)?.pausedByEmployer).toBe(true);
    expect(byId.get(jobFilled.id)?.status).toBe("paused");
    expect(byId.get(jobExpired.id)?.status).toBe("paused");
    expect(byId.get(jobEligible.id)?.status).toBe("published");

    // Test adminRestoreJob directly against each forbidden case (a), (b), (c)
    const restoreA = await adminRestoreJob({
      actorUserId: adminUser.user.id,
      jobId: jobEmployerPaused.id,
      now,
    });
    expect(restoreA.ok).toBe(false);
    if (!restoreA.ok) {
      expect(restoreA.code).toBe("PAUSED_BY_EMPLOYER");
    }

    const restoreB = await adminRestoreJob({
      actorUserId: adminUser.user.id,
      jobId: jobFilled.id,
      now,
    });
    expect(restoreB.ok).toBe(false);
    if (!restoreB.ok) {
      expect(restoreB.code).toBe("HEADCOUNT_FILLED");
    }

    const restoreC = await adminRestoreJob({
      actorUserId: adminUser.user.id,
      jobId: jobExpired.id,
      now,
    });
    expect(restoreC.ok).toBe(false);
    if (!restoreC.ok) {
      expect(restoreC.code).toBe("DEADLINE_EXPIRED");
    }

    // Hide eligible job via adminHideJob -> pausedByEmployer = false, then restore succeeds
    const hiddenD = await adminHideJob({
      actorUserId: adminUser.user.id,
      jobId: jobEligible.id,
      reason: "Tạm ẩn để xác minh nội dung lương",
      now,
    });
    expect(hiddenD.ok).toBe(true);

    const [afterHideD] = await db
      .select({
        status: jobs.status,
        pausedByEmployer: jobs.pausedByEmployer,
        moderationReason: jobs.moderationReason,
      })
      .from(jobs)
      .where(eq(jobs.id, jobEligible.id));
    expect(afterHideD?.status).toBe("paused");
    expect(afterHideD?.pausedByEmployer).toBe(false);
    expect(afterHideD?.moderationReason).toBe("Tạm ẩn để xác minh nội dung lương");

    const restoredD = await adminRestoreJob({
      actorUserId: adminUser.user.id,
      jobId: jobEligible.id,
      note: "Nội dung hợp lệ",
      now,
    });
    expect(restoredD.ok).toBe(true);

    const [afterRestoreD] = await db
      .select({ status: jobs.status, moderationReason: jobs.moderationReason })
      .from(jobs)
      .where(eq(jobs.id, jobEligible.id));
    expect(afterRestoreD?.status).toBe("published");
    expect(afterRestoreD?.moderationReason).toBeNull();
  });

  it("handles job moderation approve/reject, adminHideJobAction/adminRestoreJobAction, and admin queries", async () => {
    const adminUser = await signUpUser("jobs-mod-admin");
    await db
      .update(users)
      .set({ platformRole: "admin", twoFactorEnabled: true })
      .where(eq(users.id, adminUser.user.id));

    const org = await createTestOrg("jobs-mod-org", {
      verificationStatus: "verified",
      verifiedAt: new Date("2026-02-01T00:00:00Z"),
      verifiedByUserId: adminUser.user.id,
    });

    const pendingJob = await createTestJob(org.id, "pending-approve", {
      status: "pending_moderation",
    });
    const scamJob = await createTestJob(org.id, "pending-scam", {
      status: "pending_moderation",
    });

    await db.insert(aiAnalysisCache).values({
      analysisType: "scam_moderation",
      cacheKey: `scam-test-${TEST_RUN_ID}-${scamJob.id}`,
      jobId: scamJob.id,
      modelName: "deterministic-only",
      resultJson: {
        riskLevel: "high",
        decision: "require_moderation",
        deterministicOverride: true,
        matchedRules: ["deposit_fee"],
        reasons: ["Phát hiện từ khóa yêu cầu đặt cọc"],
      },
    });

    const summary = await getAdminModerationSummary();
    expect(summary.pendingJobsCount).toBeGreaterThanOrEqual(2);
    expect(summary.activeJobsCount).toBeGreaterThanOrEqual(8);
    expect(summary.totalJobsCount).toBeGreaterThanOrEqual(
      summary.pendingJobsCount + summary.activeJobsCount + summary.pausedJobsCount
    );
    expect(summary.verifiedOrgsCount).toBeGreaterThanOrEqual(2);
    expect(summary.totalOrgsCount).toBeGreaterThanOrEqual(
      summary.pendingOrgsCount + summary.verifiedOrgsCount
    );
    expect(summary.totalUsersCount).toBeGreaterThanOrEqual(1);
    for (const value of Object.values(summary)) {
      expect(typeof value).toBe("number");
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
    }

    const pendingJobsList = await listJobsForAdmin("pending_moderation");
    const foundScam = pendingJobsList.find((item) => item.id === scamJob.id);
    expect(foundScam?.scamAssessment?.riskLevel).toBe("high");
    expect(foundScam?.scamAssessment?.deterministicOverride).toBe(true);
    expect(foundScam?.scamAssessment?.matchedRules).toEqual(["deposit_fee"]);

    const orgsList = await listOrganizationsForAdmin("verified");
    expect(orgsList.some((item) => item.id === org.id)).toBe(true);

    // Approve pendingJob via pure moderation and reject scamJob
    const approved = await approveJobModeration({
      actorUserId: adminUser.user.id,
      jobId: pendingJob.id,
      note: "Nội dung minh bạch",
    });
    expect(approved.ok).toBe(true);

    const rejected = await rejectJobModeration({
      actorUserId: adminUser.user.id,
      jobId: scamJob.id,
      reason: "Tin có dấu hiệu thu phí hồ sơ trái phép",
    });
    expect(rejected.ok).toBe(true);

    // Also verify org reject + job action wrappers with 2FA session
    hoisted.currentHeaders = adminUser.headers;
    const hideActionRes = await adminHideJobAction({
      jobId: pendingJob.id,
      reason: "Kiểm tra bổ sung từ Admin Action",
    });
    expect(hideActionRes).toEqual({ ok: true });

    const restoreActionRes = await adminRestoreJobAction({
      jobId: pendingJob.id,
      note: "Khôi phục sau kiểm tra",
    });
    expect(restoreActionRes).toEqual({ ok: true });

    // v2.8.2 P1-01: rejectJobModerationAction only accepts `pending_moderation` (rejects published/draft/closed_*)
    const rejectPublishedRes = await rejectJobModerationAction({
      jobId: pendingJob.id,
      reason: "Không thể từ chối kiểm duyệt tin đang xuất bản",
    });
    expect(rejectPublishedRes.ok).toBe(false);
    if (!rejectPublishedRes.ok) {
      expect(rejectPublishedRes.code).toBe("INVALID_STATUS");
    }

    const draftJob = await createTestJob(org.id, "reject-draft-guard", { status: "draft" });
    const rejectDraftRes = await rejectJobModerationAction({
      jobId: draftJob.id,
      reason: "Không thể từ chối tin nháp",
    });
    expect(rejectDraftRes.ok).toBe(false);
    if (!rejectDraftRes.ok) {
      expect(rejectDraftRes.code).toBe("INVALID_STATUS");
    }

    const closedJob = await createTestJob(org.id, "reject-closed-guard", {
      status: "closed_manual",
    });
    const rejectClosedRes = await rejectJobModerationAction({
      jobId: closedJob.id,
      reason: "Không thể từ chối tin đã đóng",
    });
    expect(rejectClosedRes.ok).toBe(false);
    if (!rejectClosedRes.ok) {
      expect(rejectClosedRes.code).toBe("INVALID_STATUS");
    }

    const pendingRejectTarget = await createTestJob(org.id, "pending-action-reject", {
      status: "pending_moderation",
    });
    const rejectActionRes = await rejectJobModerationAction({
      jobId: pendingRejectTarget.id,
      reason: "Cần bổ sung mô tả công việc rõ ràng hơn",
    });
    expect(rejectActionRes).toEqual({ ok: true });

    const reApproveActionRes = await approveJobModerationAction({
      jobId: pendingRejectTarget.id,
      note: "Duyệt lại tin",
    });
    expect(reApproveActionRes).toEqual({ ok: true });

    const rejectOrgRes = await rejectOrganization({
      actorUserId: adminUser.user.id,
      organizationId: org.id,
      reason: "Cần bổ sung giấy phép kinh doanh",
    });
    expect(rejectOrgRes.ok).toBe(true);

    const approveOrgAgain = await approveOrganization({
      actorUserId: adminUser.user.id,
      organizationId: org.id,
    });
    expect(approveOrgAgain.ok).toBe(true);

    const recentAudits = await listRecentAuditLogs(20);
    expect(
      recentAudits.some((log) => log.targetId === scamJob.id && log.action === "admin.job.rejected")
    ).toBe(true);
    expect(
      recentAudits.some(
        (log) => log.targetId === pendingJob.id && log.action === "admin.job.approved"
      )
    ).toBe(true);
  });
});
