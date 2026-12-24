// @vitest-environment node
import crypto from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const requestHeaderState = {
  headers: new Headers(),
};

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => requestHeaderState.headers),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import { POST as authPost } from "@/app/api/auth/[...all]/route";
import { closeDb, db } from "@/db";
import {
  auditLogs,
  jobs,
  members,
  moderationFilterRules,
  notifications,
  organizations,
  reportsFeedbacks,
  users,
  userSanctions,
} from "@/db/schema";
import { suspendOrganizationAction } from "@/features/admin/actions";
import { approveJobModeration } from "@/features/admin/moderation";
import {
  grantAdminStepUpForTests,
  resetAdminStepUpMemoryForTests,
} from "@/features/admin/step-up-service";
import {
  compareOrgCityWithVietQr,
  compareOrgNameWithVietQr,
  lookupAdminOrgVietQr,
} from "@/features/admin/vietqr-admin-service";
import { evaluateJobForScam, type GeminiScamClient } from "@/features/ai/scam-moderation";
import { requireOrgMember, requirePlatformAdmin } from "@/features/auth/guards";
import { submitJobReport } from "@/features/jobs/report-service";
import {
  createModerationFilterRule,
  deleteModerationFilterRule,
  resetModerationFilterRulesCacheForTests,
  scanTextAgainstDynamicRules,
  shouldUseUnaccentedMatching,
  testModerationFilterSample,
  updateModerationFilterRule,
} from "@/features/moderation/filter-rules-service";
import {
  countOrgGraduatedJobs,
  getFirstNJobsRequireReview,
  resetTrustGraduationCacheForTests,
  updateFirstNJobsRequireReview,
} from "@/features/moderation/trust-graduation";
import {
  createWorkspaceJob,
  publishWorkspaceJob,
  WorkspaceJobServiceError,
} from "@/features/workspace/jobs/service";
import { resetVietQrCacheForTests } from "@/features/workspace/vietqr-lookup";
import { DEFAULT_FIRST_N_JOBS_REQUIRE_REVIEW } from "@/lib/constants";
import { resetInMemoryRateLimitStore } from "@/lib/rate-limit";

const TEST_RUN_ID = crypto.randomUUID().slice(0, 8);
const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];
const createdRuleIds: string[] = [];

function extractCookieHeader(response: Response): string {
  const setCookies = response.headers.getSetCookie();
  return setCookies.map((cookie) => cookie.split(";")[0] ?? "").join("; ");
}

function setActiveRequestHeaders(headers: Headers): void {
  requestHeaderState.headers = headers;
}

async function signUpTestUser(tag: string) {
  const email = `v214b-p1-${TEST_RUN_ID}-${tag}@vnitjobs.me`;
  const password = `StrongPass!${TEST_RUN_ID}77`;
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
        name: `V214B P1 ${tag}`,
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
    user: payload.user,
    headers: new Headers({ cookie: cookieHeader }),
  };
}

async function createVerifiedOrg(
  tag: string,
  overrides: Partial<typeof organizations.$inferInsert> = {}
) {
  const [org] = await db
    .insert(organizations)
    .values({
      name: `V214B Org ${tag} ${TEST_RUN_ID}`,
      slug: `v214b-org-${TEST_RUN_ID}-${tag}`,
      verificationStatus: "verified",
      verifiedEmailDomains: [`v214b-${tag}.example.vn`],
      freeActiveJobLimit: 10,
      freeMonthlyPublishCap: 20,
      ...overrides,
    })
    .returning();

  if (!org) {
    throw new Error(`Failed to create test org ${tag}`);
  }
  createdOrgIds.push(org.id);
  return org;
}

function buildCleanJobPayload(titleSuffix: string) {
  return {
    title: `Senior TypeScript Backend Engineer ${titleSuffix}`,
    level: "senior" as const,
    workingForm: "hybrid" as const,
    citySlug: "ho-chi-minh",
    address: "Quận 1, TP. Hồ Chí Minh",
    salaryCurrency: "VND" as const,
    salaryType: "gross" as const,
    salaryMin: 40_000_000,
    salaryMax: 60_000_000,
    isNegotiable: false,
    benefits: ["Lương tháng 13", "Bảo hiểm sức khỏe"],
    descriptionHtml:
      "<p>Phát triển hệ thống microservices với Node.js, TypeScript và PostgreSQL cho sản phẩm công nghệ.</p>",
    headcount: 2,
    deadlineAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    mustHaveSkillIds: [] as string[],
    niceToHaveSkillIds: [] as string[],
    screeningQuestions: [],
  };
}

describe("v2.14-B Pillar 1: Trust Graduation, Dynamic Filter Rules, 3-Report Auto-Alert, VietQR KYB & Gates", () => {
  beforeEach(() => {
    resetInMemoryRateLimitStore();
    resetAdminStepUpMemoryForTests();
    resetModerationFilterRulesCacheForTests();
    resetTrustGraduationCacheForTests();
    resetVietQrCacheForTests();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    // Restore default trust graduation setting
    await updateFirstNJobsRequireReview({
      actorUserId: createdUserIds[0] ?? crypto.randomUUID(),
      firstNJobsRequireReview: DEFAULT_FIRST_N_JOBS_REQUIRE_REVIEW,
    }).catch(() => undefined);

    if (createdRuleIds.length > 0) {
      await db
        .delete(moderationFilterRules)
        .where(inArray(moderationFilterRules.id, createdRuleIds));
    }

    if (createdOrgIds.length > 0) {
      const orgJobs = await db
        .select({ id: jobs.id })
        .from(jobs)
        .where(inArray(jobs.organizationId, createdOrgIds));
      const jobIds = orgJobs.map((j) => j.id);
      if (jobIds.length > 0) {
        await db
          .delete(reportsFeedbacks)
          .where(
            and(
              eq(reportsFeedbacks.targetType, "job"),
              inArray(reportsFeedbacks.targetId, jobIds)
            )
          );
      }
      await db.delete(auditLogs).where(inArray(auditLogs.organizationId, createdOrgIds));
      await db.delete(organizations).where(inArray(organizations.id, createdOrgIds));
    }

    if (createdUserIds.length > 0) {
      await db.delete(userSanctions).where(inArray(userSanctions.userId, createdUserIds));
      await db.delete(notifications).where(inArray(notifications.userId, createdUserIds));
      await db.delete(auditLogs).where(inArray(auditLogs.actorUserId, createdUserIds));
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }

    resetModerationFilterRulesCacheForTests();
    resetTrustGraduationCacheForTests();
    await closeDb();
  });

  it("enforces Trust Graduation (first 2 jobs require admin review, 3rd auto-publishes) and configurable threshold", async () => {
    const admin = await signUpTestUser("tg-admin");
    await db
      .update(users)
      .set({ platformRole: "admin", twoFactorEnabled: true })
      .where(eq(users.id, admin.user.id));

    const hr = await signUpTestUser("tg-hr");
    const org = await createVerifiedOrg("tg");
    await db.insert(members).values({
      organizationId: org.id,
      userId: hr.user.id,
      role: "owner",
    });

    const ctx = await requireOrgMember(org.slug, ["owner"], { headers: hr.headers });
    const threshold = await getFirstNJobsRequireReview();
    expect(threshold).toBe(2);

    const noopGemini: GeminiScamClient = {
      evaluate: vi.fn(async () => ({ riskLevel: "low" as const, reasons: [] })),
    };

    // Job #1 -> pending_moderation (0/2)
    const draft1 = await createWorkspaceJob(ctx, buildCleanJobPayload("TG-1"));
    const pub1 = await publishWorkspaceJob(ctx, draft1.id, {
      geminiClient: noopGemini,
      skipScamCache: true,
    });
    expect(pub1.status).toBe("pending_moderation");
    expect(pub1.moderationReason).toContain("0/2");

    // Admin approves job #1
    const approve1 = await approveJobModeration({
      actorUserId: admin.user.id,
      jobId: draft1.id,
    });
    expect(approve1.ok).toBe(true);
    expect(await countOrgGraduatedJobs(db, org.id)).toBe(1);

    // Job #2 -> pending_moderation (1/2)
    const draft2 = await createWorkspaceJob(ctx, buildCleanJobPayload("TG-2"));
    const pub2 = await publishWorkspaceJob(ctx, draft2.id, {
      geminiClient: noopGemini,
      skipScamCache: true,
    });
    expect(pub2.status).toBe("pending_moderation");
    expect(pub2.moderationReason).toContain("1/2");

    // Admin approves job #2 -> org now has 2 graduated jobs
    const approve2 = await approveJobModeration({
      actorUserId: admin.user.id,
      jobId: draft2.id,
    });
    expect(approve2.ok).toBe(true);
    expect(await countOrgGraduatedJobs(db, org.id)).toBe(2);

    // Job #3 -> auto-published!
    const draft3 = await createWorkspaceJob(ctx, buildCleanJobPayload("TG-3"));
    const pub3 = await publishWorkspaceJob(ctx, draft3.id, {
      geminiClient: noopGemini,
      skipScamCache: true,
    });
    expect(pub3.status).toBe("published");
    expect(pub3.moderationReason).toBeNull();

    // Update threshold via settings helper and verify cache invalidation
    const updatedThreshold = await updateFirstNJobsRequireReview({
      actorUserId: admin.user.id,
      firstNJobsRequireReview: 4,
    });
    expect(updatedThreshold.ok).toBe(true);
    expect(await getFirstNJobsRequireReview()).toBe(4);

    // Restore to 2 for subsequent tests
    const restored = await updateFirstNJobsRequireReview({
      actorUserId: admin.user.id,
      firstNJobsRequireReview: 2,
    });
    expect(restored.ok).toBe(true);
    expect(await getFirstNJobsRequireReview()).toBe(2);
  });

  it("supports smart diacritic stripping, severe & mild dynamic rules with 0 LLM calls, CRUD & immediate cache invalidation", async () => {
    const admin = await signUpTestUser("fr-admin");
    await db
      .update(users)
      .set({ platformRole: "admin", twoFactorEnabled: true })
      .where(eq(users.id, admin.user.id));

    // Verify smart diacritic stripping heuristic
    expect(shouldUseUnaccentedMatching("nữ")).toBe(false);
    expect(shouldUseUnaccentedMatching("nam")).toBe(false);
    expect(shouldUseUnaccentedMatching("cọc")).toBe(false);
    expect(shouldUseUnaccentedMatching("chỉ tuyển nam")).toBe(true);
    expect(shouldUseUnaccentedMatching("deposit")).toBe(true);

    // Create a short accented rule "nữ" -> matchUnaccented automatically false
    const shortRuleRes = await createModerationFilterRule(
      {
        term: "nữ",
        category: "custom_blocked",
        severity: "mild",
        reasonTemplate: "Cảnh báo từ khóa ngắn phân biệt giới tính (nữ).",
      },
      { actorUserId: admin.user.id }
    );
    expect(shortRuleRes.ok).toBe(true);
    if (!shortRuleRes.ok) return;
    createdRuleIds.push(shortRuleRes.rule.id);
    expect(shortRuleRes.rule.matchUnaccented).toBe(false);

    // Must NOT false-positive on "menu" or "GNU"
    const cleanTechScan = await scanTextAgainstDynamicRules(
      "Build navigation menu and GNU/Linux CI scripts in TypeScript"
    );
    expect(cleanTechScan.matches.some((m) => m.ruleId === shortRuleRes.rule.id)).toBe(false);

    // MUST match exact Vietnamese token "nữ"
    const accentedMatch = await scanTextAgainstDynamicRules(
      "Tuyển nhân sự nữ cho đội ngũ Frontend"
    );
    expect(accentedMatch.matches.some((m) => m.ruleId === shortRuleRes.rule.id)).toBe(true);

    // Evaluate with Gemini spy: BOTH severe ("chi tuyen nam" unaccented) and mild ("nữ") short-circuit with 0 LLM calls
    const geminiEvaluateSpy = vi.fn(async () => ({
      riskLevel: "low" as const,
      reasons: [],
    }));
    const spyClient: GeminiScamClient = { evaluate: geminiEvaluateSpy };

    const severeEval = await evaluateJobForScam(
      {
        title: "Backend Engineer - chi tuyen nam",
        descriptionPlain: "Lam viec tai Ha Noi, luong canh tranh.",
      },
      { geminiClient: spyClient, skipCache: true }
    );
    expect(severeEval.decision).toBe("require_moderation");
    expect(severeEval.riskLevel).toBe("high");
    expect(severeEval.deterministicOverride).toBe(true);
    expect(severeEval.reasons.length).toBeGreaterThan(0);
    expect(geminiEvaluateSpy).not.toHaveBeenCalled();

    const mildEval = await evaluateJobForScam(
      {
        title: "Frontend Developer",
        descriptionPlain: "Chỉ nhận ứng viên nữ có kinh nghiệm React.",
      },
      { geminiClient: spyClient, skipCache: true }
    );
    expect(mildEval.decision).toBe("require_moderation");
    expect(mildEval.riskLevel).toBe("medium");
    expect(mildEval.deterministicOverride).toBe(true);
    expect(geminiEvaluateSpy).not.toHaveBeenCalled();

    // Sample tester combines baseline + dynamic rules
    const sampleRes = await testModerationFilterSample(
      "Tuyển lập trình viên - thu phí hồ sơ và chỉ tuyển nam"
    );
    expect(sampleRes.ok).toBe(true);
    if (sampleRes.ok) {
      expect(sampleRes.result.baselineMatches.length).toBeGreaterThan(0);
      expect(sampleRes.result.dynamicMatches.length).toBeGreaterThan(0);
      expect(sampleRes.result.decision).toBe("require_moderation");
      expect(sampleRes.result.riskLevel).toBe("high");
    }

    // Toggle rule inactive -> cache invalidates immediately -> no longer matches
    const toggled = await updateModerationFilterRule(
      { id: shortRuleRes.rule.id, isActive: false },
      { actorUserId: admin.user.id }
    );
    expect(toggled.ok).toBe(true);

    const afterDisable = await scanTextAgainstDynamicRules("Tuyển nhân sự nữ cho đội ngũ Frontend");
    expect(afterDisable.matches.some((m) => m.ruleId === shortRuleRes.rule.id)).toBe(false);

    // Delete rule -> audit log exists
    const deleted = await deleteModerationFilterRule(
      { id: shortRuleRes.rule.id },
      { actorUserId: admin.user.id }
    );
    expect(deleted.ok).toBe(true);

    const ruleAudits = await db
      .select({ action: auditLogs.action })
      .from(auditLogs)
      .where(eq(auditLogs.targetId, shortRuleRes.rule.id));
    const actions = ruleAudits.map((a) => a.action);
    expect(actions).toContain("admin.filter_rule.created");
    expect(actions).toContain("admin.filter_rule.updated");
    expect(actions).toContain("admin.filter_rule.deleted");
  });

  it("triggers 24h-deduped admin spike alert at 3 distinct reporters WITHOUT auto-hiding the job", async () => {
    const admin = await signUpTestUser("rep-admin");
    await db
      .update(users)
      .set({ platformRole: "admin", twoFactorEnabled: true })
      .where(eq(users.id, admin.user.id));

    const reporter1 = await signUpTestUser("rep-u1");
    const reporter2 = await signUpTestUser("rep-u2");
    const reporter4 = await signUpTestUser("rep-u4");

    const org = await createVerifiedOrg("rep");
    const now = new Date();
    const [publishedJob] = await db
      .insert(jobs)
      .values({
        organizationId: org.id,
        createdByUserId: admin.user.id,
        title: `Published Job For Report Spike ${TEST_RUN_ID}`,
        slug: `v214b-rep-job-${TEST_RUN_ID}`,
        level: "senior",
        workingForm: "remote",
        citySlug: "ho-chi-minh",
        salaryCurrency: "VND",
        salaryType: "gross",
        salaryMin: 35_000_000,
        salaryMax: 50_000_000,
        isNegotiable: false,
        benefits: [],
        descriptionHtml: "<p>Valid published job description for report spike testing.</p>",
        headcount: 1,
        hiredCount: 0,
        status: "published",
        pausedByEmployer: false,
        publishedAt: now,
        firstPublishedAt: now,
      })
      .returning();
    expect(publishedJob).toBeDefined();

    // Report #1 (user 1)
    const r1 = await submitJobReport(
      {
        jobId: publishedJob!.id,
        type: "scam_job",
        description: "Nghi ngờ tin tuyển dụng có dấu hiệu bất thường số 1.",
      },
      { reporterUserId: reporter1.user.id, sessionEmail: reporter1.user.email, skipRateLimit: true }
    );
    expect(r1.ok).toBe(true);
    if (r1.ok) expect(r1.thresholdAlertTriggered).toBe(false);

    // Report #2 (user 2)
    const r2 = await submitJobReport(
      {
        jobId: publishedJob!.id,
        type: "scam_job",
        description: "Nghi ngờ tin tuyển dụng có dấu hiệu bất thường số 2.",
      },
      { reporterUserId: reporter2.user.id, sessionEmail: reporter2.user.email, skipRateLimit: true }
    );
    expect(r2.ok).toBe(true);
    if (r2.ok) expect(r2.thresholdAlertTriggered).toBe(false);

    // Report #3 (guest email 3) -> reaches threshold 3
    const r3 = await submitJobReport(
      {
        jobId: publishedJob!.id,
        type: "scam_job",
        description: "Nghi ngờ tin tuyển dụng có dấu hiệu bất thường số 3.",
        reporterEmail: `guest3-${TEST_RUN_ID}@example.com`,
      },
      { skipRateLimit: true }
    );
    expect(r3.ok).toBe(true);
    if (r3.ok) expect(r3.thresholdAlertTriggered).toBe(true);

    // Job MUST remain published (NEVER auto-hidden!)
    const [jobAfter3] = await db
      .select({ status: jobs.status })
      .from(jobs)
      .where(eq(jobs.id, publishedJob!.id));
    expect(jobAfter3?.status).toBe("published");

    // Admin received exactly 1 spike notification for this job
    const actionUrl = `/admin/reports?targetId=${publishedJob!.id}`;
    const adminNotifsAfter3 = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.userId, admin.user.id),
          eq(notifications.type, "admin_job_report_spike"),
          eq(notifications.actionUrl, actionUrl)
        )
      );
    expect(adminNotifsAfter3).toHaveLength(1);

    // Audit log recorded
    const [spikeAudit] = await db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.action, "system.job.report_threshold_alerted"),
          eq(auditLogs.targetId, publishedJob!.id)
        )
      )
      .orderBy(desc(auditLogs.createdAt))
      .limit(1);
    expect(spikeAudit).toBeDefined();

    // Report #4 (user 4) within 24h -> deduped, NO duplicate notification
    const r4 = await submitJobReport(
      {
        jobId: publishedJob!.id,
        type: "scam_job",
        description: "Nghi ngờ tin tuyển dụng có dấu hiệu bất thường số 4.",
      },
      { reporterUserId: reporter4.user.id, sessionEmail: reporter4.user.email, skipRateLimit: true }
    );
    expect(r4.ok).toBe(true);
    if (r4.ok) expect(r4.thresholdAlertTriggered).toBe(false);

    const adminNotifsAfter4 = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.userId, admin.user.id),
          eq(notifications.type, "admin_job_report_spike"),
          eq(notifications.actionUrl, actionUrl)
        )
      );
    expect(adminNotifsAfter4).toHaveLength(1);
  });

  it("supports Admin VietQR KYB lookup with deterministic name/city match, mismatch & fail-open", async () => {
    const admin = await signUpTestUser("vqr-admin");
    const orgMatch = await createVerifiedOrg("vqr-match", {
      name: "CÔNG TY TNHH CÔNG NGHỆ ACME VIỆT NAM",
      taxCode: "0101248141",
      citySlug: "ha-noi",
    });
    const orgMismatch = await createVerifiedOrg("vqr-mismatch", {
      name: "Completely Different Brand",
      taxCode: "0309998887",
      citySlug: "da-nang",
    });
    const orgNoTax = await createVerifiedOrg("vqr-notax", {
      name: "No Tax Org",
      taxCode: null,
    });

    expect(
      compareOrgNameWithVietQr("ACME", {
        legalName: "CÔNG TY TNHH ACME VIỆT NAM",
        shortName: "ACME",
        internationalName: "ACME CO., LTD",
      })
    ).toBe("exact");
    expect(compareOrgCityWithVietQr("ha-noi", "ha-noi")).toBe("match");
    expect(compareOrgCityWithVietQr("da-nang", "ho-chi-minh")).toBe("mismatch");
    expect(compareOrgCityWithVietQr(null, "ho-chi-minh")).toBe("unknown");

    // 1. Exact match + city match
    const matchFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            code: "00",
            desc: "Success",
            data: {
              id: "0101248141",
              name: "CÔNG TY TNHH CÔNG NGHỆ ACME VIỆT NAM",
              shortName: "ACME TECH",
              address: "Số 10 Duy Tân, Quận Cầu Giấy, Thành phố Hà Nội",
              status: "Đang hoạt động",
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
    ) as unknown as typeof fetch;

    const resMatch = await lookupAdminOrgVietQr(
      { actorUserId: admin.user.id, organizationId: orgMatch.id },
      { lookupOptions: { fetchImpl: matchFetch } }
    );
    expect(resMatch.ok).toBe(true);
    if (resMatch.ok) {
      expect(resMatch.data.status).toBe("found");
      expect(resMatch.data.nameMatch).toBe("exact");
      expect(resMatch.data.cityMatch).toBe("match");
    }

    // 2. Mismatch name + mismatch city
    const mismatchFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            code: "00",
            desc: "Success",
            data: {
              id: "0309998887",
              name: "CÔNG TY CỔ PHẦN XÂY DỰNG MINH LONG",
              address: "Quận 1, TP. Hồ Chí Minh",
              status: "Đang hoạt động",
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
    ) as unknown as typeof fetch;

    const resMismatch = await lookupAdminOrgVietQr(
      { actorUserId: admin.user.id, organizationId: orgMismatch.id },
      { lookupOptions: { fetchImpl: mismatchFetch } }
    );
    expect(resMismatch.ok).toBe(true);
    if (resMismatch.ok) {
      expect(resMismatch.data.status).toBe("found");
      expect(resMismatch.data.nameMatch).toBe("mismatch");
      expect(resMismatch.data.cityMatch).toBe("mismatch");
    }

    // 3. Fail-open when VietQR returns 503
    resetVietQrCacheForTests();
    const failFetch = vi.fn(async () => new Response("Service Unavailable", { status: 503 })) as unknown as typeof fetch;
    const resUnavailable = await lookupAdminOrgVietQr(
      { actorUserId: admin.user.id, organizationId: orgMatch.id },
      { lookupOptions: { fetchImpl: failFetch } }
    );
    expect(resUnavailable.ok).toBe(true);
    if (resUnavailable.ok) {
      expect(resUnavailable.data.status).toBe("unavailable");
    }

    // 4. Missing tax code
    const resNoTax = await lookupAdminOrgVietQr({
      actorUserId: admin.user.id,
      organizationId: orgNoTax.id,
    });
    expect(resNoTax.ok).toBe(true);
    if (resNoTax.ok) {
      expect(resNoTax.data.status).toBe("missing_tax_code");
    }
  });

  it("enforces Admin Step-Up Re-Auth gate on suspendOrganizationAction", async () => {
    const admin = await signUpTestUser("su-admin");
    await db
      .update(users)
      .set({ platformRole: "admin", twoFactorEnabled: true })
      .where(eq(users.id, admin.user.id));

    const org = await createVerifiedOrg("su-target");
    setActiveRequestHeaders(admin.headers);

    // Without step-up grant -> blocked with ADMIN_STEP_UP_REQUIRED
    const blocked = await suspendOrganizationAction({
      organizationId: org.id,
      reason: "Vi phạm chính sách đăng tin lặp lại nhiều lần.",
    });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.code).toBe("ADMIN_STEP_UP_REQUIRED");
    }

    // Grant step-up for this admin session -> succeeds
    const adminSession = await requirePlatformAdmin({ headers: admin.headers });
    grantAdminStepUpForTests(adminSession);

    const allowed = await suspendOrganizationAction({
      organizationId: org.id,
      reason: "Vi phạm chính sách đăng tin lặp lại nhiều lần.",
    });
    expect(allowed.ok).toBe(true);

    const [updatedOrg] = await db
      .select({ verificationStatus: organizations.verificationStatus })
      .from(organizations)
      .where(eq(organizations.id, org.id));
    expect(updatedOrg?.verificationStatus).toBe("suspended");
  });

  it("enforces job_post_block soft sanction on createWorkspaceJob and publishWorkspaceJob", async () => {
    const admin = await signUpTestUser("sanc-admin");
    const hr = await signUpTestUser("sanc-hr");
    const org = await createVerifiedOrg("sanc");
    await db.insert(members).values({
      organizationId: org.id,
      userId: hr.user.id,
      role: "owner",
    });

    const ctx = await requireOrgMember(org.slug, ["owner"], { headers: hr.headers });

    // Create a draft before sanction so we can test publishWorkspaceJob block too
    const existingDraft = await createWorkspaceJob(ctx, buildCleanJobPayload("SANC-PRE"));

    // Apply active job_post_block sanction
    const [sanction] = await db
      .insert(userSanctions)
      .values({
        userId: hr.user.id,
        scope: "job_post_block",
        reasonPlain: "Đăng tin spam nhiều lần liên tiếp.",
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        createdByUserId: admin.user.id,
      })
      .returning();
    expect(sanction).toBeDefined();

    // createWorkspaceJob -> 403 USER_SANCTIONED_JOB_POST_BLOCK
    await expect(
      createWorkspaceJob(ctx, buildCleanJobPayload("SANC-BLOCKED"))
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof WorkspaceJobServiceError &&
        err.statusCode === 403 &&
        err.code === "USER_SANCTIONED_JOB_POST_BLOCK"
      );
    });

    // publishWorkspaceJob -> 403 USER_SANCTIONED_JOB_POST_BLOCK
    await expect(publishWorkspaceJob(ctx, existingDraft.id)).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof WorkspaceJobServiceError &&
        err.statusCode === 403 &&
        err.code === "USER_SANCTIONED_JOB_POST_BLOCK"
      );
    });

    // Revoke sanction -> createWorkspaceJob works again
    await db
      .update(userSanctions)
      .set({ revokedAt: new Date(), revokedByUserId: admin.user.id })
      .where(eq(userSanctions.id, sanction!.id));

    const createdAfterRevoke = await createWorkspaceJob(ctx, buildCleanJobPayload("SANC-OK"));
    expect(createdAfterRevoke.status).toBe("draft");
  });
});
