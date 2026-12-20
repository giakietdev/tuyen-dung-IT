// @vitest-environment node
import crypto from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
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

vi.mock("@/lib/mail", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/mail")>();
  return {
    ...actual,
    sendEmail: vi.fn(async () => ({ delivered: true, mode: "dev-log" as const })),
  };
});

import { POST as authPost } from "@/app/api/auth/[...all]/route";
import { closeDb, db } from "@/db";
import {
  aiAnalysisCache,
  auditLogs,
  companyReviews,
  jobs,
  members,
  organizations,
  reportsFeedbacks,
  users,
} from "@/db/schema";
import { resetAdminAiMemoryCacheForTests } from "@/features/admin/ai-cache";
import { analyzeOrgKybAction, rescanJobScamAction } from "@/features/admin/ai-moderation-actions";
import { draftAdminModerationReasonAction } from "@/features/admin/ai-reason-actions";
import { analyzeReportTriageAction } from "@/features/admin/ai-report-actions";
import { computeOrgKybTier0ForSingleOrg } from "@/features/admin/kyb-signals";
import {
  adminHideJob,
  reactivateEligibleOrgJobs,
  rejectJobModeration,
  suspendOrganization,
} from "@/features/admin/moderation";
import { bulkUpdateReportsByTargetAction } from "@/features/admin/ops-actions";
import { bulkUpdateReportsByTarget } from "@/features/admin/ops-service";
import { rescanReviewAiAction } from "@/features/admin/reviews-actions";
import { listReviewsForAdmin, rescanReviewWithAdminAi } from "@/features/admin/reviews-service";
import { evaluateJobForScam } from "@/features/ai/scam-moderation";
import { reportJobAction } from "@/features/jobs/actions";
import { floorToUtcDay } from "@/features/reviews/crypto";
import {
  confirmDomainVerificationOtpAction,
  requestDomainVerificationOtpAction,
} from "@/features/workspace/verification/actions";
import * as rateLimitModule from "@/lib/rate-limit";

const TEST_RUN_ID = crypto.randomUUID().slice(0, 8);
const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];
const createdReportIds: string[] = [];
const createdCacheIds: string[] = [];

type UntypedServerAction = (...args: unknown[]) => Promise<unknown>;

function extractCookieHeader(response: Response): string {
  const setCookies = response.headers.getSetCookie();
  return setCookies.map((cookie) => cookie.split(";")[0] ?? "").join("; ");
}

async function signUpUser(
  tag: string,
  options: { platformRole?: "user" | "admin"; twoFactorEnabled?: boolean } = {}
) {
  const email = `v29a-${TEST_RUN_ID}-${tag}@vnitjobs.me`;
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
        name: `V29A User ${tag}`,
      }),
    })
  );
  expect(response.status).toBe(200);
  const payload = (await response.json()) as {
    user: { id: string; email: string; name: string };
  };
  createdUserIds.push(payload.user.id);

  if (options.platformRole || options.twoFactorEnabled !== undefined) {
    await db
      .update(users)
      .set({
        platformRole: options.platformRole ?? "user",
        twoFactorEnabled: options.twoFactorEnabled ?? false,
      })
      .where(eq(users.id, payload.user.id));
  }

  const cookieHeader = extractCookieHeader(response);
  return {
    user: payload.user,
    headers: new Headers({
      cookie: cookieHeader,
      "x-vercel-forwarded-for": `198.51.100.${(createdUserIds.length % 200) + 10}`,
      "user-agent": "V29AIntegrationTest/1.0",
    }),
  };
}

async function createOrg(params: {
  ownerUserId: string;
  tag: string;
  name?: string;
  verificationStatus?: "pending" | "verified" | "rejected" | "suspended";
  taxCode?: string | null;
  bannedAt?: Date | null;
  websiteUrl?: string | null;
  verifiedEmailDomains?: string[];
}) {
  const [org] = await db
    .insert(organizations)
    .values({
      name: params.name ?? `V29A Org ${TEST_RUN_ID} ${params.tag}`,
      slug: `v29a-org-${TEST_RUN_ID}-${params.tag}`,
      citySlug: "ho-chi-minh",
      verificationStatus: params.verificationStatus ?? "verified",
      taxCode: params.taxCode ?? null,
      bannedAt: params.bannedAt ?? null,
      websiteUrl: params.websiteUrl ?? null,
      verifiedEmailDomains: params.verifiedEmailDomains ?? [],
    })
    .returning();

  if (!org) {
    throw new Error("Failed to create test organization");
  }
  createdOrgIds.push(org.id);

  await db.insert(members).values({
    organizationId: org.id,
    userId: params.ownerUserId,
    role: "owner",
  });

  return org;
}

async function createJob(params: {
  organizationId: string;
  createdByUserId: string;
  tag: string;
  status?: "published" | "pending_moderation" | "paused" | "rejected_moderation";
  pausedByEmployer?: boolean;
  contentHash?: string | null;
}) {
  const now = new Date();
  const [job] = await db
    .insert(jobs)
    .values({
      organizationId: params.organizationId,
      createdByUserId: params.createdByUserId,
      title: `V29A Senior TypeScript Engineer ${TEST_RUN_ID} ${params.tag}`,
      slug: `v29a-job-${TEST_RUN_ID}-${params.tag}`,
      level: "senior",
      workingForm: "hybrid",
      citySlug: "ho-chi-minh",
      descriptionHtml: "<p>Xây dựng hệ thống backend TypeScript/PostgreSQL quy mô lớn.</p>",
      benefits: ["Thưởng tháng 13", "Bảo hiểm sức khỏe"],
      headcount: 2,
      hiredCount: 0,
      status: params.status ?? "published",
      pausedByEmployer: params.pausedByEmployer ?? false,
      contentHash: params.contentHash ?? null,
      publishedAt: now,
      firstPublishedAt: now,
      deadlineAt: new Date("2029-12-31T00:00:00Z"),
    })
    .returning();

  if (!job) {
    throw new Error("Failed to create test job");
  }
  return job;
}

beforeEach(() => {
  vi.restoreAllMocks();
  hoisted.currentHeaders = new Headers();
  hoisted.revalidatedPaths = [];
  rateLimitModule.resetInMemoryRateLimitStore();
  resetAdminAiMemoryCacheForTests();
});

afterAll(async () => {
  if (createdReportIds.length > 0) {
    await db.delete(reportsFeedbacks).where(inArray(reportsFeedbacks.id, createdReportIds));
  }
  if (createdCacheIds.length > 0) {
    await db.delete(aiAnalysisCache).where(inArray(aiAnalysisCache.id, createdCacheIds));
  }
  if (createdUserIds.length > 0) {
    await db.delete(auditLogs).where(inArray(auditLogs.actorUserId, createdUserIds));
  }
  if (createdOrgIds.length > 0) {
    await db.delete(auditLogs).where(inArray(auditLogs.organizationId, createdOrgIds));
    await db.delete(organizations).where(inArray(organizations.id, createdOrgIds));
  }
  if (createdUserIds.length > 0) {
    await db.delete(users).where(inArray(users.id, createdUserIds));
  }
  await closeDb();
});

describe("v2.9-A Admin AI Suite & Hardening Integration (Real PostgreSQL)", () => {
  it("enforces 2FA Platform Admin gate (rejects regular user & admin without 2FA) and ai_admin_assist rate limit", async () => {
    const regularUser = await signUpUser("regular", { platformRole: "user", twoFactorEnabled: true });
    const adminNo2fa = await signUpUser("admin-no2fa", {
      platformRole: "admin",
      twoFactorEnabled: false,
    });
    const admin2fa = await signUpUser("admin-2fa", {
      platformRole: "admin",
      twoFactorEnabled: true,
    });

    const dummyId = crypto.randomUUID();

    // 1. Regular user rejected on all v2.9-A admin actions
    hoisted.currentHeaders = regularUser.headers;
    const regTriage = await analyzeReportTriageAction({ reportId: dummyId });
    const regKyb = await analyzeOrgKybAction({ organizationId: dummyId });
    const regJobRescan = await rescanJobScamAction({ jobId: dummyId });
    const regReason = await draftAdminModerationReasonAction({
      targetType: "job",
      targetId: dummyId,
      decision: "reject",
    });
    const regReviewRescan = await rescanReviewAiAction({ reviewId: dummyId });
    const regBulk = await bulkUpdateReportsByTargetAction({
      targetType: "job",
      targetId: dummyId,
      status: "resolved",
    });

    for (const res of [regTriage, regKyb, regJobRescan, regReason, regReviewRescan, regBulk]) {
      expect(res.ok).toBe(false);
    }

    // 2. Admin WITHOUT 2FA rejected with TWO_FACTOR_REQUIRED
    hoisted.currentHeaders = adminNo2fa.headers;
    const no2faTriage = await analyzeReportTriageAction({ reportId: dummyId });
    const no2faKyb = await analyzeOrgKybAction({ organizationId: dummyId });
    const no2faJobRescan = await rescanJobScamAction({ jobId: dummyId });
    const no2faReason = await draftAdminModerationReasonAction({
      targetType: "organization",
      targetId: dummyId,
      decision: "suspend",
    });
    const no2faReviewRescan = await rescanReviewAiAction({ reviewId: dummyId });

    for (const res of [no2faTriage, no2faKyb, no2faJobRescan, no2faReason, no2faReviewRescan]) {
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe("TWO_FACTOR_REQUIRED");
      }
    }

    // 3. Admin WITH 2FA reaches ai_admin_assist rate-limit bucket (and fails cleanly when limited)
    hoisted.currentHeaders = admin2fa.headers;
    const rateLimitSpy = vi.spyOn(rateLimitModule, "checkRateLimit").mockResolvedValue({
      allowed: false,
      remaining: 0,
      resetAt: Date.now() + 60_000,
    });

    const rlTriage = await analyzeReportTriageAction({ reportId: dummyId });
    const rlKyb = await analyzeOrgKybAction({ organizationId: dummyId });
    const rlJobRescan = await rescanJobScamAction({ jobId: dummyId });
    const rlReason = await draftAdminModerationReasonAction({
      targetType: "job",
      targetId: dummyId,
      decision: "reject",
    });
    const rlReviewRescan = await rescanReviewAiAction({ reviewId: dummyId });

    expect(rateLimitSpy).toHaveBeenCalledWith("ai_admin_assist", `admin:${admin2fa.user.id}`);
    expect(rateLimitSpy).toHaveBeenCalledTimes(5);
    for (const res of [rlTriage, rlKyb, rlJobRescan, rlReason, rlReviewRescan]) {
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe("RATE_LIMITED");
      }
    }
  });

  it("enforces Hardening #1-#4 on real DB (disposable OTP block, forceRefresh cache sync + reactivation, reportJobAction dedup/lock/bucket, SQL targetId review deep-link)", async () => {
    const owner = await signUpUser("h14-owner");
    const reporter = await signUpUser("h14-reporter");
    const org = await createOrg({
      ownerUserId: owner.user.id,
      tag: "h14-org",
      verificationStatus: "verified",
    });

    // --- Hardening #1: Disposable email blocked in Domain OTP (request + confirm) ---
    hoisted.currentHeaders = owner.headers;
    const reqDisposable = await requestDomainVerificationOtpAction(org.slug, {
      workEmail: `hr-${TEST_RUN_ID}@mailinator.com`,
    });
    expect(reqDisposable).toMatchObject({
      ok: false,
      code: "FREE_WEBMAIL_BLOCKED",
      statusCode: 400,
    });

    const confirmDisposable = await confirmDomainVerificationOtpAction(org.slug, {
      workEmail: `hr-${TEST_RUN_ID}@yopmail.com`,
      otp: "123456",
    });
    expect(confirmDisposable).toMatchObject({
      ok: false,
      code: "FREE_WEBMAIL_BLOCKED",
      statusCode: 400,
    });

    // --- Hardening #2: evaluateJobForScam({ forceRefresh: true }) overwrites cache matching job.contentHash so reactivateEligibleOrgJobs succeeds ---
    const jobContentHash = crypto
      .createHash("sha256")
      .update(`v29a-clean-job-${TEST_RUN_ID}`)
      .digest("hex");
    const pausedJob = await createJob({
      organizationId: org.id,
      createdByUserId: owner.user.id,
      tag: "h2-rescan",
      status: "paused",
      pausedByEmployer: false,
      contentHash: jobContentHash,
    });

    // Seed a stale/failed moderation cache entry that would normally block reactivation
    const staleTimestamp = new Date(Date.now() - 60_000);
    await db.insert(aiAnalysisCache).values({
      analysisType: "scam_moderation",
      cacheKey: `scam_moderation:job:${pausedJob.id}:${jobContentHash}`,
      jobId: pausedJob.id,
      jobContentHash: "stale-hash-mismatch",
      modelName: "deterministic-scam-rules",
      resultJson: {
        riskLevel: "medium",
        decision: "require_moderation",
        deterministicOverride: false,
        matchedRules: [],
        reasons: ["AI unavailable during initial scan"],
      },
      createdAt: staleTimestamp,
    });

    const freshEval = await evaluateJobForScam(
      {
        title: pausedJob.title,
        descriptionPlain: "Xây dựng hệ thống backend TypeScript/PostgreSQL quy mô lớn.",
        benefits: ["Thưởng tháng 13"],
      },
      {
        jobId: pausedJob.id,
        contentHash: jobContentHash,
        forceRefresh: true,
        geminiClient: {
          evaluate: async () => ({
            riskLevel: "low",
            reasons: ["JD minh bạch, không có dấu hiệu lừa đảo."],
          }),
        },
      }
    );
    expect(freshEval.source).toBe("gemini");
    expect(freshEval.decision).toBe("allow");

    // Verify DB cache now matches job.contentHash with decision: "allow"
    const [latestCache] = await db
      .select()
      .from(aiAnalysisCache)
      .where(
        and(
          eq(aiAnalysisCache.analysisType, "scam_moderation"),
          eq(aiAnalysisCache.jobId, pausedJob.id)
        )
      )
      .orderBy(desc(aiAnalysisCache.createdAt))
      .limit(1);
    expect(latestCache?.jobContentHash).toBe(jobContentHash);
    expect(latestCache?.resultJson?.decision).toBe("allow");

    // reactivateEligibleOrgJobs must reactivate cleanly (not route to pending_moderation)
    const reactivationResult = await db.transaction(async (tx) => {
      await tx
        .select({ id: organizations.id })
        .from(organizations)
        .where(eq(organizations.id, org.id))
        .for("update");
      return reactivateEligibleOrgJobs(tx, org.id, org.freeActiveJobLimit);
    });
    expect(reactivationResult.reactivatedJobIds).toContain(pausedJob.id);
    expect(reactivationResult.routedToModerationJobIds).toEqual([]);

    // --- Hardening #3: reportJobAction dedup + JOB_REPORT_TYPES lock + job_report bucket ---
    const rlSpy = vi.spyOn(rateLimitModule, "checkRateLimit");
    hoisted.currentHeaders = reporter.headers;

    const firstReport = await reportJobAction({
      jobId: pausedJob.id,
      type: "scam_job",
      description: "Phát hiện nghi vấn yêu cầu nộp phí trước khi phỏng vấn kỹ thuật.",
    });
    expect(firstReport.ok).toBe(true);
    if (firstReport.ok) {
      createdReportIds.push(firstReport.reportId);
    }
    expect(rlSpy).toHaveBeenCalledWith("job_report", `report-job:user:${reporter.user.id}`);

    // Duplicate open report from same signed-in user must be rejected
    const duplicateReport = await reportJobAction({
      jobId: pausedJob.id,
      type: "spam_company",
      description: "Báo cáo trùng lần hai khi báo cáo trước vẫn đang chờ xử lý.",
    });
    expect(duplicateReport.ok).toBe(false);

    // Non-job report types must be rejected by JOB_REPORT_TYPES lock
    const forbiddenReport = (await (reportJobAction as UntypedServerAction)({
      jobId: pausedJob.id,
      type: "review_violation",
      description: "Thử gửi loại review_violation vào endpoint reportJobAction.",
    })) as { ok: boolean; error?: string };
    expect(forbiddenReport.ok).toBe(false);

    // --- Hardening #4: listReviewsForAdmin({ targetId }) finds review via SQL regardless of status/pagination ---
    const [hiddenReview] = await db
      .insert(companyReviews)
      .values({
        organizationId: org.id,
        proofTier: "verified_employee",
        reviewTrack: "workplace",
        status: "hidden",
        overallRating: 4,
        isRecommended: true,
        ratingSalary: 4,
        ratingTraining: 4,
        ratingManagement: 4,
        ratingCulture: 4,
        ratingWorkspace: 4,
        titlePlain: `Hidden Review DeepLink ${TEST_RUN_ID}`,
        prosPlain: "Môi trường kỹ thuật cởi mở, đồng nghiệp hỗ trợ tốt.",
        consPlain: "Cần cải thiện tài liệu onboarding cho nhân sự mới.",
        userNullifierHash: crypto.randomBytes(32).toString("hex"),
        emailNullifierHash: crypto.randomBytes(32).toString("hex"),
        riskFlags: [],
      })
      .returning();
    expect(hiddenReview).toBeDefined();

    // Query with mismatched status ("pending_moderation") and high page number (page: 50)
    const found = await listReviewsForAdmin({
      status: "pending_moderation",
      page: 50,
      pageSize: 10,
      targetId: hiddenReview!.id,
    });
    expect(found.total).toBe(1);
    expect(found.items).toHaveLength(1);
    expect(found.items[0]?.id).toBe(hiddenReview!.id);
    expect(found.items[0]?.status).toBe("hidden");
  });

  it("enforces Q2 Auto-Close on rejectJobModeration, adminHideJob, suspendOrganization and atomic bulkUpdateReportsByTarget", async () => {
    const admin = await signUpUser("q2-admin", { platformRole: "admin", twoFactorEnabled: true });
    const owner = await signUpUser("q2-owner");
    const org = await createOrg({
      ownerUserId: owner.user.id,
      tag: "q2-org",
      verificationStatus: "verified",
    });

    const jobPending = await createJob({
      organizationId: org.id,
      createdByUserId: owner.user.id,
      tag: "q2-reject",
      status: "pending_moderation",
    });
    const jobPublished = await createJob({
      organizationId: org.id,
      createdByUserId: owner.user.id,
      tag: "q2-hide",
      status: "published",
    });
    const jobForOrgSuspend = await createJob({
      organizationId: org.id,
      createdByUserId: owner.user.id,
      tag: "q2-suspend",
      status: "published",
    });

    const insertReport = async (values: {
      type:
        | "scam_job"
        | "spam_company"
        | "bug_report"
        | "wrong_company_location"
        | "review_violation";
      targetType: "job" | "organization" | "review";
      targetId: string;
      status?: "open" | "in_review" | "resolved";
    }) => {
      const [row] = await db
        .insert(reportsFeedbacks)
        .values({
          type: values.type,
          targetType: values.targetType,
          targetId: values.targetId,
          status: values.status ?? "open",
          descriptionPlain: `Q2 report ${values.type} (${TEST_RUN_ID})`,
          reporterEmail: `q2-${crypto.randomUUID().slice(0, 6)}@example.com`,
        })
        .returning({ id: reportsFeedbacks.id });
      createdReportIds.push(row!.id);
      return row!.id;
    };

    // 1. rejectJobModeration auto-resolves scam_job & spam_company, leaves bug_report open
    const rRejectScam = await insertReport({
      type: "scam_job",
      targetType: "job",
      targetId: jobPending.id,
    });
    const rRejectSpam = await insertReport({
      type: "spam_company",
      targetType: "job",
      targetId: jobPending.id,
      status: "in_review",
    });
    const rRejectBug = await insertReport({
      type: "bug_report",
      targetType: "job",
      targetId: jobPending.id,
    });

    const rejectRes = await rejectJobModeration({
      actorUserId: admin.user.id,
      jobId: jobPending.id,
      reason: "Tin vi phạm quy định thu phí ứng viên.",
    });
    expect(rejectRes.ok).toBe(true);

    const rejectRows = await db
      .select({ id: reportsFeedbacks.id, status: reportsFeedbacks.status })
      .from(reportsFeedbacks)
      .where(inArray(reportsFeedbacks.id, [rRejectScam, rRejectSpam, rRejectBug]));
    const rejectStatusById = new Map(rejectRows.map((r) => [r.id, r.status]));
    expect(rejectStatusById.get(rRejectScam)).toBe("resolved");
    expect(rejectStatusById.get(rRejectSpam)).toBe("resolved");
    expect(rejectStatusById.get(rRejectBug)).toBe("open");

    // 2. adminHideJob auto-resolves scam_job, leaves bug_report open
    const rHideScam = await insertReport({
      type: "scam_job",
      targetType: "job",
      targetId: jobPublished.id,
    });
    const rHideBug = await insertReport({
      type: "bug_report",
      targetType: "job",
      targetId: jobPublished.id,
    });

    const hideRes = await adminHideJob({
      actorUserId: admin.user.id,
      jobId: jobPublished.id,
      reason: "Tạm ẩn tin để kiểm tra phản ánh lừa đảo.",
    });
    expect(hideRes.ok).toBe(true);

    const hideRows = await db
      .select({ id: reportsFeedbacks.id, status: reportsFeedbacks.status })
      .from(reportsFeedbacks)
      .where(inArray(reportsFeedbacks.id, [rHideScam, rHideBug]));
    const hideStatusById = new Map(hideRows.map((r) => [r.id, r.status]));
    expect(hideStatusById.get(rHideScam)).toBe("resolved");
    expect(hideStatusById.get(rHideBug)).toBe("open");

    // 3. suspendOrganization auto-resolves scam_job/spam_company on org + org's jobs, leaves wrong_company_location/bug_report/review_violation open
    const rOrgSpam = await insertReport({
      type: "spam_company",
      targetType: "organization",
      targetId: org.id,
    });
    const rOrgJobScam = await insertReport({
      type: "scam_job",
      targetType: "job",
      targetId: jobForOrgSuspend.id,
    });
    const rOrgWrongMap = await insertReport({
      type: "wrong_company_location",
      targetType: "organization",
      targetId: org.id,
    });
    const rOrgBug = await insertReport({
      type: "bug_report",
      targetType: "organization",
      targetId: org.id,
    });
    const fakeReviewId = crypto.randomUUID();
    const rReviewViolation = await insertReport({
      type: "review_violation",
      targetType: "review",
      targetId: fakeReviewId,
    });

    const suspendRes = await suspendOrganization({
      actorUserId: admin.user.id,
      organizationId: org.id,
      reason: "Tạm khóa tổ chức do dấu hiệu tuyển dụng không minh bạch.",
    });
    expect(suspendRes.ok).toBe(true);

    const suspendRows = await db
      .select({ id: reportsFeedbacks.id, status: reportsFeedbacks.status })
      .from(reportsFeedbacks)
      .where(
        inArray(reportsFeedbacks.id, [
          rOrgSpam,
          rOrgJobScam,
          rOrgWrongMap,
          rOrgBug,
          rReviewViolation,
        ])
      );
    const suspendStatusById = new Map(suspendRows.map((r) => [r.id, r.status]));
    expect(suspendStatusById.get(rOrgSpam)).toBe("resolved");
    expect(suspendStatusById.get(rOrgJobScam)).toBe("resolved");
    expect(suspendStatusById.get(rOrgWrongMap)).toBe("open");
    expect(suspendStatusById.get(rOrgBug)).toBe("open");
    expect(suspendStatusById.get(rReviewViolation)).toBe("open");

    // 4. bulkUpdateReportsByTarget atomically closes cluster and writes audit_logs("report.bulk_status_updated")
    const clusterTargetId = crypto.randomUUID();
    const c1 = await insertReport({
      type: "review_violation",
      targetType: "review",
      targetId: clusterTargetId,
      status: "open",
    });
    const c2 = await insertReport({
      type: "review_violation",
      targetType: "review",
      targetId: clusterTargetId,
      status: "in_review",
    });
    const c3 = await insertReport({
      type: "review_violation",
      targetType: "review",
      targetId: clusterTargetId,
      status: "open",
    });

    const bulkRes = await bulkUpdateReportsByTarget({
      targetType: "review",
      targetId: clusterTargetId,
      status: "dismissed",
      resolutionNotePlain: "Đã xác minh hàng loạt: bài đánh giá không vi phạm.",
      actorUserId: admin.user.id,
    });
    expect(bulkRes.ok).toBe(true);
    if (bulkRes.ok) {
      expect(bulkRes.count).toBe(3);
      expect(bulkRes.updatedReportIds.sort()).toEqual([c1, c2, c3].sort());
    }

    const clusterRows = await db
      .select({ id: reportsFeedbacks.id, status: reportsFeedbacks.status })
      .from(reportsFeedbacks)
      .where(inArray(reportsFeedbacks.id, [c1, c2, c3]));
    expect(clusterRows.every((r) => r.status === "dismissed")).toBe(true);

    const [bulkAudit] = await db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.action, "report.bulk_status_updated"),
          eq(auditLogs.targetId, clusterTargetId)
        )
      )
      .limit(1);
    expect(bulkAudit).toBeDefined();
    expect(bulkAudit?.metadataJson).toMatchObject({
      count: 3,
      nextStatus: "dismissed",
    });
  });

  it("detects Shell Farm, duplicate banned MST, and pg_trgm impersonation in Hybrid KYB + monotonically rescans Blind Vault review", async () => {
    const admin = await signUpUser("kyb-admin", { platformRole: "admin", twoFactorEnabled: true });
    const brandOwner = await signUpUser("kyb-brand-owner");
    const shellOwner = await signUpUser("kyb-shell-owner");

    // 1. Hybrid KYB Tier-0 on real DB
    // Unique brand name so pg_trgm similarity >= 0.55 hits deterministically without colliding with seed orgs
    const uniqueBrandBase = `ZirconQuantum CloudTech ${TEST_RUN_ID}`;
    const sharedMst = `03${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;

    const verifiedBrandOrg = await createOrg({
      ownerUserId: brandOwner.user.id,
      tag: "kyb-brand",
      name: uniqueBrandBase,
      verificationStatus: "verified",
      websiteUrl: "https://zirconquantum.vn",
      verifiedEmailDomains: ["zirconquantum.vn"],
    });

    await createOrg({
      ownerUserId: shellOwner.user.id,
      tag: "kyb-banned",
      name: `Shell Banned Entity ${TEST_RUN_ID}`,
      verificationStatus: "suspended",
      bannedAt: new Date(),
      taxCode: sharedMst,
    });

    const targetPendingOrg = await createOrg({
      ownerUserId: shellOwner.user.id,
      tag: "kyb-target",
      name: `${uniqueBrandBase} VN`,
      verificationStatus: "pending",
      taxCode: sharedMst,
      websiteUrl: "https://fake-careers.xyz",
    });

    const kybSummary = await computeOrgKybTier0ForSingleOrg(targetPendingOrg.id);
    expect(kybSummary).not.toBeNull();
    expect(kybSummary!.shellFarmLinkedBannedOrgCount).toBeGreaterThanOrEqual(1);
    expect(kybSummary!.taxCodeStatus).toBe("duplicate_banned_org");
    expect(kybSummary!.duplicateTaxCodeBannedOrgCount).toBeGreaterThanOrEqual(1);
    expect(kybSummary!.impersonationMatches.some((m) => m.organizationId === verifiedBrandOrg.id)).toBe(
      true
    );
    expect(kybSummary!.deterministicFloor).toBe("critical");

    const flagCodes = kybSummary!.flags.map((f) => f.code);
    expect(flagCodes).toContain("linked_to_suspended_org");
    expect(flagCodes).toContain("duplicate_tax_code_with_banned_org");
    expect(flagCodes).toContain("suspected_brand_impersonation");

    // 2. Blind Vault Safe Review Re-Scan on real DB
    const initialFlags = [
      "ai_unavailable_quarantine",
      "trigram_duplicate",
      "burst_quarantine",
      "competitor_hr_ip_overlap",
    ];
    const [review] = await db
      .insert(companyReviews)
      .values({
        organizationId: verifiedBrandOrg.id,
        proofTier: "community_declared",
        reviewTrack: "workplace",
        status: "pending_moderation",
        overallRating: 3,
        isRecommended: false,
        ratingSalary: 3,
        ratingTraining: 3,
        ratingManagement: 3,
        ratingCulture: 3,
        ratingWorkspace: 3,
        titlePlain: `Blind Vault Rescan Test ${TEST_RUN_ID}`,
        prosPlain: "Đội ngũ kỹ sư giỏi, sản phẩm cloud thực tế.",
        consPlain: "Quy trình đánh giá hiệu suất cần minh bạch hơn giữa các nhóm.",
        userNullifierHash: crypto.randomBytes(32).toString("hex"),
        emailNullifierHash: crypto.randomBytes(32).toString("hex"),
        riskFlags: initialFlags,
      })
      .returning();
    expect(review).toBeDefined();

    // 2a. When AI fails, returns 503 AI_UNAVAILABLE and preserves ai_unavailable_quarantine
    const failedRescan = await rescanReviewWithAdminAi({
      reviewId: review!.id,
      actorUserId: admin.user.id,
      geminiClient: {
        evaluate: async () => {
          throw new Error("Gemini 503 overloaded");
        },
      },
    });
    expect(failedRescan).toMatchObject({
      ok: false,
      code: "AI_UNAVAILABLE",
      statusCode: 503,
    });

    const [afterFailRow] = await db
      .select({
        status: companyReviews.status,
        riskFlags: companyReviews.riskFlags,
      })
      .from(companyReviews)
      .where(eq(companyReviews.id, review!.id));
    expect(afterFailRow?.riskFlags).toContain("ai_unavailable_quarantine");
    expect(afterFailRow?.status).toBe("pending_moderation");

    // 2b. When AI succeeds, removes ONLY ai_unavailable_quarantine, preserves 100% of
    //     trigram_duplicate/burst_quarantine/competitor_hr_ip_overlap, keeps status='pending_moderation',
    //     quantizes updatedAt to floorToUtcDay(now), and writes audit_logs("admin.review.ai_rescanned")
    const fixedNow = new Date("2026-07-20T15:42:19.876Z");
    const expectedDayFloor = floorToUtcDay(fixedNow);

    const okRescan = await rescanReviewWithAdminAi({
      reviewId: review!.id,
      actorUserId: admin.user.id,
      now: fixedNow,
      geminiClient: {
        evaluate: async () => ({
          decision: "allow",
          category: "constructive_criticism",
          reasons: ["Góp ý xây dựng, không lộ thông tin cá nhân."],
        }),
      },
    });
    expect(okRescan.ok).toBe(true);

    const [afterOkRow] = await db
      .select({
        status: companyReviews.status,
        riskFlags: companyReviews.riskFlags,
        updatedAt: companyReviews.updatedAt,
        moderationSummaryJson: companyReviews.moderationSummaryJson,
      })
      .from(companyReviews)
      .where(eq(companyReviews.id, review!.id));

    expect(afterOkRow?.status).toBe("pending_moderation");
    expect(afterOkRow?.riskFlags).not.toContain("ai_unavailable_quarantine");
    expect(afterOkRow?.riskFlags).toContain("trigram_duplicate");
    expect(afterOkRow?.riskFlags).toContain("burst_quarantine");
    expect(afterOkRow?.riskFlags).toContain("competitor_hr_ip_overlap");
    expect(afterOkRow?.updatedAt.getTime()).toBe(expectedDayFloor.getTime());
    expect(afterOkRow?.moderationSummaryJson).toMatchObject({
      decision: "allow",
      category: "constructive_criticism",
    });

    const [rescanAudit] = await db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.action, "admin.review.ai_rescanned"),
          eq(auditLogs.targetId, review!.id)
        )
      )
      .limit(1);
    expect(rescanAudit).toBeDefined();

    // Verify review_moderation cache row also uses floorToUtcDay(now) (Blind Vault) & register for cleanup
    const reviewCacheRows = await db
      .select({ id: aiAnalysisCache.id, createdAt: aiAnalysisCache.createdAt })
      .from(aiAnalysisCache)
      .where(
        and(
          eq(aiAnalysisCache.analysisType, "review_moderation"),
          eq(aiAnalysisCache.createdAt, expectedDayFloor)
        )
      );
    expect(reviewCacheRows.length).toBeGreaterThanOrEqual(1);
    for (const row of reviewCacheRows) {
      createdCacheIds.push(row.id);
    }
  });
});
