// @vitest-environment node
import crypto from "node:crypto";
import { and, eq, inArray, like } from "drizzle-orm";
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
  aiAnalysisCache,
  applications,
  auditLogs,
  jobCollaborators,
  jobPipelineStages,
  jobs,
  jobScreeningQuestions,
  jobSkills,
  members,
  organizations,
  skills,
  users,
  verifications,
} from "@/db/schema";
import { listJobsForAdmin } from "@/features/admin/queries";
import {
  evaluateJobForScam,
  normalizeForScamScan,
  runDeterministicScamScan,
  type GeminiScamClient,
} from "@/features/ai/scam-moderation";
import { requireOrgMember } from "@/features/auth/guards";
import {
  closeWorkspaceJobAction,
  createWorkspaceJobAction,
  pauseWorkspaceJobAction,
  publishWorkspaceJobAction,
  resumeWorkspaceJobAction,
  updateWorkspaceJobAction,
} from "@/features/workspace/jobs/actions";
import {
  getWorkspaceQuotaUsage,
  listWorkspaceJobs,
} from "@/features/workspace/jobs/service";
import {
  confirmDomainVerificationOtpAction,
  requestDomainVerificationOtpAction,
  submitOrgForVerificationAction,
  updateCompanyProfileAction,
} from "@/features/workspace/verification/actions";
import * as mailModule from "@/lib/mail";
import { resetInMemoryRateLimitStore } from "@/lib/rate-limit";

const TEST_RUN_ID = crypto.randomUUID().slice(0, 8);
const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];
const createdCacheKeys: string[] = [];

function extractCookieHeader(response: Response): string {
  const setCookies = response.headers.getSetCookie();
  return setCookies.map((cookie) => cookie.split(";")[0] ?? "").join("; ");
}

function setActiveRequestHeaders(headers: Headers): void {
  requestHeaderState.headers = headers;
}

async function signUpTestUser(tag: string) {
  const email = `m2-t3-${TEST_RUN_ID}-${tag}@vnitjobs.me`;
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
        name: `M2 Task3 ${tag}`,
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

async function createTestOrg(params: {
  tag: string;
  verificationStatus?: "unverified" | "pending" | "verified" | "rejected" | "suspended";
  verifiedEmailDomains?: string[];
}) {
  const [org] = await db
    .insert(organizations)
    .values({
      name: `Task3 Org ${params.tag} ${TEST_RUN_ID}`,
      slug: `t3-org-${TEST_RUN_ID}-${params.tag}`,
      verificationStatus: params.verificationStatus ?? "verified",
      verifiedEmailDomains: params.verifiedEmailDomains ?? [],
    })
    .returning();

  if (!org) {
    throw new Error(`Failed to create test org ${params.tag}`);
  }
  createdOrgIds.push(org.id);
  return org;
}

function buildValidJobPayload(overrides: Partial<Parameters<typeof createWorkspaceJobAction>[1]> = {}) {
  return {
    title: "Senior Fullstack TypeScript Engineer",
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
      "<p>Phát triển nền tảng SaaS với Next.js, TypeScript và PostgreSQL cho thị trường Việt Nam.</p>",
    headcount: 2,
    deadlineAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    mustHaveSkillIds: [] as string[],
    niceToHaveSkillIds: [] as string[],
    screeningQuestions: [],
    ...overrides,
  };
}

describe("Task 3: Scam Moderation, Employer Job Posting, Free Quota, Role Lock & Verified Domain OTP", () => {
  beforeEach(() => {
    resetInMemoryRateLimitStore();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    for (const orgId of createdOrgIds) {
      await db
        .delete(verifications)
        .where(like(verifications.identifier, `org_domain_otp:${orgId}:%`));
    }
    if (createdCacheKeys.length > 0) {
      await db
        .delete(aiAnalysisCache)
        .where(inArray(aiAnalysisCache.cacheKey, createdCacheKeys));
    }
    if (createdOrgIds.length > 0) {
      await db.delete(auditLogs).where(inArray(auditLogs.organizationId, createdOrgIds));
      await db.delete(organizations).where(inArray(organizations.id, createdOrgIds));
    }
    if (createdUserIds.length > 0) {
      await db.delete(auditLogs).where(inArray(auditLogs.actorUserId, createdUserIds));
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    resetInMemoryRateLimitStore();
    await closeDb();
  });

  describe("1. Deterministic & AI Scam Moderation", () => {
    it("normalizes zero-width evasion + diacritics and overrides mocked LLM low risk", async () => {
      const obfuscatedTitle = "Tuyển gấp đ\u200Bặt c\u200Bọc 500k phí\u00AD hồ sơ";
      expect(normalizeForScamScan(obfuscatedTitle)).toBe("tuyen gap dat coc 500k phi ho so");

      const scan = runDeterministicScamScan({
        title: obfuscatedTitle,
        descriptionPlain: "Liên hệ ngay để nhận việc",
      });
      expect(scan.riskLevel).toBe("high");
      expect(scan.matchedRules).toContain("fee_deposit:dat_coc");
      expect(scan.matchedRules).toContain("fee_deposit:phi_ho_so");

      const gamblingScan = runDeterministicScamScan({
        title: "Frontend Developer",
        descriptionPlain: "Vận hành hệ thống nhà cái casino tài xỉu trực tuyến",
      });
      expect(gamblingScan.riskLevel).toBe("high");
      expect(gamblingScan.matchedRules).toEqual(
        expect.arrayContaining(["gambling:nha_cai", "gambling:casino", "gambling:tai_xiu"])
      );

      const mockGeminiEvaluate = vi.fn(async () => ({
        riskLevel: "low" as const,
        reasons: [],
      }));
      const mockClient: GeminiScamClient = { evaluate: mockGeminiEvaluate };

      const evaluated = await evaluateJobForScam(
        {
          title: obfuscatedTitle,
          descriptionPlain: "Chuyển khoản trước để mở tài khoản nhân sự",
        },
        { geminiClient: mockClient }
      );

      expect(evaluated.riskLevel).toBe("high");
      expect(evaluated.decision).toBe("require_moderation");
      expect(evaluated.deterministicOverride).toBe(true);
      expect(evaluated.source).toBe("deterministic_override");
      // Deterministic match short-circuits before LLM so prompt injection can never downgrade risk
      expect(mockGeminiEvaluate).not.toHaveBeenCalled();
    });

    it("caches Gemini evaluation in ai_analysis_cache and supports deterministic_only fallback", async () => {
      const prevKey = process.env.GEMINI_API_KEY;
      delete process.env.GEMINI_API_KEY;

      try {
        const cleanPayload = {
          title: `Backend Engineer Go ${TEST_RUN_ID}`,
          descriptionPlain: "Xây dựng microservice bằng Go và PostgreSQL trên Kubernetes.",
          benefits: ["Lương tháng 13", "MacBook Pro"],
        };

        const noKeyResult = await evaluateJobForScam(cleanPayload);
        expect(noKeyResult).toEqual({
          riskLevel: "low",
          decision: "allow",
          deterministicOverride: false,
          matchedRules: [],
          reasons: [],
          source: "deterministic_only",
        });

        const contentHash = `test-hash-${TEST_RUN_ID}`;
        createdCacheKeys.push(`scam_moderation:hash:${contentHash}`);

        const longVietnameseReason =
          "Mô tả công việc thiếu thông tin sản phẩm cụ thể, yêu cầu liên hệ kênh cá nhân không minh bạch và đưa mức thu nhập bất thường so với mặt bằng chung của thị trường lập trình viên Việt Nam hiện nay — cần quản trị viên kiểm tra kỹ hồ sơ doanh nghiệp trước khi duyệt xuất bản.";
        const mockGeminiEvaluate = vi.fn(async () => ({
          riskLevel: "medium" as const,
          reasons: [longVietnameseReason],
        }));

        const first = await evaluateJobForScam(cleanPayload, {
          contentHash,
          geminiClient: { evaluate: mockGeminiEvaluate },
        });
        expect(first.source).toBe("gemini");
        expect(first.riskLevel).toBe("medium");
        expect(first.decision).toBe("require_moderation");
        // llmBoundedString(1, 240) truncates valid long Vietnamese reason cleanly instead of throwing ZodError
        expect(first.reasons[0]!.length).toBeLessThanOrEqual(240);
        expect(mockGeminiEvaluate).toHaveBeenCalledTimes(1);

        const second = await evaluateJobForScam(cleanPayload, {
          contentHash,
          geminiClient: { evaluate: mockGeminiEvaluate },
        });
        expect(second.source).toBe("cache");
        expect(second.riskLevel).toBe("medium");
        expect(second.decision).toBe("require_moderation");
        expect(mockGeminiEvaluate).toHaveBeenCalledTimes(1);

        // Gemini error/timeout returns deterministic_fallback and does NOT poison-cache
        const failingHash = `test-fail-hash-${TEST_RUN_ID}`;
        createdCacheKeys.push(`scam_moderation:hash:${failingHash}`);
        const flakyGemini = vi
          .fn<GeminiScamClient["evaluate"]>()
          .mockRejectedValueOnce(new Error("Simulated Gemini timeout"))
          .mockResolvedValueOnce({ riskLevel: "low", reasons: [] });

        const failedEval = await evaluateJobForScam(cleanPayload, {
          contentHash: failingHash,
          geminiClient: { evaluate: flakyGemini },
        });
        expect(failedEval.source).toBe("deterministic_fallback");
        expect(failedEval.decision).toBe("require_moderation");
        expect(failedEval.riskLevel).toBe("medium");

        const retriedEval = await evaluateJobForScam(cleanPayload, {
          contentHash: failingHash,
          geminiClient: { evaluate: flakyGemini },
        });
        expect(retriedEval.source).toBe("gemini");
        expect(retriedEval.riskLevel).toBe("low");
        expect(flakyGemini).toHaveBeenCalledTimes(2);
      } finally {
        if (prevKey !== undefined) {
          process.env.GEMINI_API_KEY = prevKey;
        }
      }
    });

    it("persists full scamAssessment per jobId for deterministic overrides and deduplicated duplicate-hash spam so Admin UI reads both", async () => {
      const owner = await signUpTestUser("scam-admin-owner");
      const org = await createTestOrg({
        tag: "scam-admin",
        verificationStatus: "verified",
        verifiedEmailDomains: [`scamadmin-${TEST_RUN_ID}.vn`],
      });
      await db.insert(members).values({
        organizationId: org.id,
        userId: owner.user.id,
        role: "owner",
      });

      // Seed 2 past closed_manual graduated jobs (45d ago) so this org is Trust-Graduated
      // without consuming active slots or the 30-day monthly publish cap
      const graduatedAt = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000);
      await db.insert(jobs).values([
        {
          organizationId: org.id,
          createdByUserId: owner.user.id,
          title: "Past Graduated Job #1",
          slug: `t3-grad-${TEST_RUN_ID}-${crypto.randomUUID().slice(0, 6)}-1`,
          level: "senior",
          workingForm: "hybrid",
          citySlug: "ho-chi-minh",
          salaryCurrency: "VND",
          salaryType: "gross",
          isNegotiable: true,
          benefits: [],
          descriptionHtml: "<p>Past graduated job 1 for quota test org.</p>",
          headcount: 1,
          hiredCount: 0,
          status: "closed_manual",
          pausedByEmployer: false,
          publishedAt: graduatedAt,
          firstPublishedAt: graduatedAt,
        },
        {
          organizationId: org.id,
          createdByUserId: owner.user.id,
          title: "Past Graduated Job #2",
          slug: `t3-grad-${TEST_RUN_ID}-${crypto.randomUUID().slice(0, 6)}-2`,
          level: "senior",
          workingForm: "hybrid",
          citySlug: "ho-chi-minh",
          salaryCurrency: "VND",
          salaryType: "gross",
          isNegotiable: true,
          benefits: [],
          descriptionHtml: "<p>Past graduated job 2 for quota test org.</p>",
          headcount: 1,
          hiredCount: 0,
          status: "closed_manual",
          pausedByEmployer: false,
          publishedAt: graduatedAt,
          firstPublishedAt: graduatedAt,
        },
      ]);

      setActiveRequestHeaders(owner.headers);

      // 1. Deterministic scam job persisted per jobId on publish
      const detJob = await createWorkspaceJobAction(
        org.slug,
        buildValidJobPayload({
          title: `Tuyển gấp thu phí nhà cái ${TEST_RUN_ID}`,
          descriptionHtml: "<p>Liên hệ ngay để nạp tiền nhận việc nhà cái.</p>",
        })
      );
      expect(detJob.ok).toBe(true);
      if (!detJob.ok) return;
      createdCacheKeys.push(`scam_moderation:job:${detJob.job.id}`);

      const detPub = await publishWorkspaceJobAction(org.slug, detJob.job.id);
      expect(detPub.ok).toBe(true);
      if (!detPub.ok) return;
      expect(detPub.result.status).toBe("pending_moderation");

      // 2. Two duplicate jobs evaluated via Gemini share the same contentHash -> 1 LLM call, 2 per-jobId rows
      const dupJobA = await createWorkspaceJobAction(
        org.slug,
        buildValidJobPayload({
          title: `Duplicate Suspect Role ${TEST_RUN_ID}`,
          descriptionHtml: "<p>Mô tả công việc mơ hồ cần kiểm duyệt thủ công.</p>",
        })
      );
      const dupJobB = await createWorkspaceJobAction(
        org.slug,
        buildValidJobPayload({
          title: `Duplicate Suspect Role ${TEST_RUN_ID}`,
          descriptionHtml: "<p>Mô tả công việc mơ hồ cần kiểm duyệt thủ công.</p>",
        })
      );
      expect(dupJobA.ok && dupJobB.ok).toBe(true);
      if (!dupJobA.ok || !dupJobB.ok) return;
      createdCacheKeys.push(`scam_moderation:job:${dupJobA.job.id}`);
      createdCacheKeys.push(`scam_moderation:job:${dupJobB.job.id}`);

      const sharedHash = `dup-spam-hash-${TEST_RUN_ID}`;
      const dupGemini = vi.fn(async () => ({
        riskLevel: "medium" as const,
        reasons: ["Nội dung tin thiếu chi tiết kỹ thuật và có dấu hiệu spam lặp lại."],
      }));

      const evalA = await evaluateJobForScam(
        {
          title: `Duplicate Suspect Role ${TEST_RUN_ID}`,
          descriptionPlain: "Mô tả công việc mơ hồ cần kiểm duyệt thủ công.",
        },
        { jobId: dupJobA.job.id, contentHash: sharedHash, geminiClient: { evaluate: dupGemini } }
      );
      const evalB = await evaluateJobForScam(
        {
          title: `Duplicate Suspect Role ${TEST_RUN_ID}`,
          descriptionPlain: "Mô tả công việc mơ hồ cần kiểm duyệt thủ công.",
        },
        { jobId: dupJobB.job.id, contentHash: sharedHash, geminiClient: { evaluate: dupGemini } }
      );
      expect(evalA.source).toBe("gemini");
      expect(evalB.source).toBe("cache");
      expect(dupGemini).toHaveBeenCalledTimes(1);

      // Move dupJobA and dupJobB into pending_moderation so listJobsForAdmin surfaces them
      await db
        .update(jobs)
        .set({ status: "pending_moderation" })
        .where(inArray(jobs.id, [dupJobA.job.id, dupJobB.job.id]));

      // Admin Moderation list reads complete scamAssessment for deterministic override AND both duplicate jobs
      const adminList = await listJobsForAdmin("pending_moderation", 100);
      const adminDet = adminList.find((item) => item.id === detJob.job.id);
      const adminDupA = adminList.find((item) => item.id === dupJobA.job.id);
      const adminDupB = adminList.find((item) => item.id === dupJobB.job.id);

      expect(adminDet?.scamAssessment).not.toBeNull();
      expect(adminDet?.scamAssessment?.riskLevel).toBe("high");
      expect(adminDet?.scamAssessment?.decision).toBe("require_moderation");
      expect(adminDet?.scamAssessment?.deterministicOverride).toBe(true);
      expect(adminDet?.scamAssessment?.matchedRules).toEqual(
        expect.arrayContaining(["fee_deposit:thu_phi", "gambling:nha_cai"])
      );

      expect(adminDupA?.scamAssessment?.riskLevel).toBe("medium");
      expect(adminDupA?.scamAssessment?.decision).toBe("require_moderation");
      expect(adminDupB?.scamAssessment?.riskLevel).toBe("medium");
      expect(adminDupB?.scamAssessment?.decision).toBe("require_moderation");
    });
  });

  describe("2. Job Creation, 7 Pipeline Stages, Salary Normalization, HTML Sanitize & RBAC", () => {
    it("creates job with 7 pipeline stages, disjoint skills, knockout screening, USD Net conversion, and XSS sanitization", async () => {
      const recruiter = await signUpTestUser("creator-recruiter");
      const hiringManager = await signUpTestUser("creator-hm");
      const org = await createTestOrg({
        tag: "creator",
        verificationStatus: "verified",
        verifiedEmailDomains: [`creator-${TEST_RUN_ID}.vn`],
      });

      await db.insert(members).values([
        { organizationId: org.id, userId: recruiter.user.id, role: "recruiter" },
        { organizationId: org.id, userId: hiringManager.user.id, role: "hiring_manager" },
      ]);

      const seedSkills = await db
        .select({ id: skills.id, canonicalSlug: skills.canonicalSlug })
        .from(skills)
        .limit(3);
      expect(seedSkills.length).toBeGreaterThanOrEqual(3);
      const [skillA, skillB, skillC] = seedSkills;

      // Recruiter creates a job with USD Net salary + XSS payload + knockout question
      setActiveRequestHeaders(recruiter.headers);
      const createRes = await createWorkspaceJobAction(
        org.slug,
        buildValidJobPayload({
          title: "Senior Cloud Engineer (USD Net)",
          salaryCurrency: "USD",
          salaryType: "net",
          salaryMin: 2_000,
          salaryMax: 3_000,
          descriptionHtml:
            '<p>Thiết kế hệ thống phân tán &amp; cloud.</p><script>alert("xss")</script><img src=x onerror=alert(1)><ul><li><strong>TypeScript</strong></li></ul>',
          mustHaveSkillIds: [skillA!.id, skillB!.id],
          niceToHaveSkillIds: [skillC!.id],
          screeningQuestions: [
            {
              questionText: "Bạn có trên 3 năm kinh nghiệm production với PostgreSQL không?",
              answerType: "yes_no",
              isRequired: true,
              isKnockout: true,
              knockoutExpectedAnswer: "yes",
            },
          ],
        })
      );

      expect(createRes.ok).toBe(true);
      if (!createRes.ok) {
        return;
      }

      // USD Net 2000..3000 converts to VND Gross strictly higher than raw USD * 25,500
      expect(createRes.job.salaryMinVndGrossEquiv).toBeGreaterThan(2_000 * 25_500);
      expect(createRes.job.salaryMaxVndGrossEquiv).toBeGreaterThan(3_000 * 25_500);

      // Verify sanitized descriptionHtml in DB
      const [storedJob] = await db
        .select()
        .from(jobs)
        .where(eq(jobs.id, createRes.job.id))
        .limit(1);
      expect(storedJob?.descriptionHtml).not.toContain("<script>");
      expect(storedJob?.descriptionHtml).not.toContain("onerror");
      expect(storedJob?.descriptionHtml).toContain("<strong>TypeScript</strong>");
      expect(storedJob?.descriptionHtml).toContain("&amp;");
      expect(storedJob?.descriptionHtml).not.toContain("&amp;amp;");

      // Verify 7 default pipeline stages with exact lock flags
      const stages = await db
        .select()
        .from(jobPipelineStages)
        .where(eq(jobPipelineStages.jobId, createRes.job.id))
        .orderBy(jobPipelineStages.sortOrder);

      expect(stages).toHaveLength(7);
      expect(stages.map((s) => [s.stageType, s.isSystemLocked])).toEqual([
        ["applied", true],
        ["screening", false],
        ["interview", false],
        ["offer", false],
        ["hired", true],
        ["rejected", true],
        ["withdrawn", true],
      ]);

      // Verify disjoint job_skills and screening questions
      const storedSkills = await db
        .select()
        .from(jobSkills)
        .where(eq(jobSkills.jobId, createRes.job.id));
      expect(storedSkills).toHaveLength(3);
      expect(storedSkills.filter((s) => s.requirementType === "must_have")).toHaveLength(2);
      expect(storedSkills.filter((s) => s.requirementType === "nice_to_have")).toHaveLength(1);

      const storedQuestions = await db
        .select()
        .from(jobScreeningQuestions)
        .where(eq(jobScreeningQuestions.jobId, createRes.job.id));
      expect(storedQuestions).toHaveLength(1);
      expect(storedQuestions[0]?.isKnockout).toBe(true);
      expect(storedQuestions[0]?.knockoutExpectedAnswer).toBe("yes");

      // Create a second unassigned job to test hiring_manager collaborator filtering
      const secondCreate = await createWorkspaceJobAction(
        org.slug,
        buildValidJobPayload({ title: "Unassigned Backend Role" })
      );
      expect(secondCreate.ok).toBe(true);
      if (!secondCreate.ok) {
        return;
      }

      await db.insert(jobCollaborators).values({
        jobId: createRes.job.id,
        userId: hiringManager.user.id,
        role: "hiring_manager",
      });

      // Hiring manager MUST be blocked 403 on write actions
      setActiveRequestHeaders(hiringManager.headers);
      const hmCreate = await createWorkspaceJobAction(org.slug, buildValidJobPayload());
      expect(hmCreate.ok).toBe(false);
      if (!hmCreate.ok) {
        expect(hmCreate.statusCode).toBe(403);
      }

      const hmUpdate = await updateWorkspaceJobAction(org.slug, createRes.job.id, {
        benefits: ["Thử sửa trái phép"],
      });
      expect(hmUpdate.ok).toBe(false);
      if (!hmUpdate.ok) {
        expect(hmUpdate.statusCode).toBe(403);
      }

      // Hiring manager listWorkspaceJobs strictly returns only assigned job
      const hmCtx = await requireOrgMember(org.slug, undefined, {
        headers: hiringManager.headers,
      });
      const hmVisibleJobs = await listWorkspaceJobs(hmCtx);
      expect(hmVisibleJobs.map((j) => j.id)).toEqual([createRes.job.id]);

      // Recruiter sees both jobs
      const recruiterCtx = await requireOrgMember(org.slug, undefined, {
        headers: recruiter.headers,
      });
      const recruiterVisibleJobs = await listWorkspaceJobs(recruiterCtx);
      expect(recruiterVisibleJobs.map((j) => j.id)).toEqual(
        expect.arrayContaining([createRes.job.id, secondCreate.job.id])
      );
    });
  });

  describe("3. Free Quota Concurrency (5/5), Anti-Pause-Swap (10/30d vs Resume) & Scam Routing", () => {
    it("serializes concurrent Promise.all publish at 4/5 active limit and enforces 10/30d cap without penalizing resume", async () => {
      const owner = await signUpTestUser("quota-owner");
      const org = await createTestOrg({
        tag: "quota",
        verificationStatus: "verified",
        verifiedEmailDomains: [`quota-${TEST_RUN_ID}.vn`],
      });

      await db.insert(members).values({
        organizationId: org.id,
        userId: owner.user.id,
        role: "owner",
      });

      // Seed 2 past closed_manual graduated jobs (45d ago) so this org is Trust-Graduated
      // without consuming active slots or the 30-day monthly publish cap
      const graduatedAt = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000);
      await db.insert(jobs).values([
        {
          organizationId: org.id,
          createdByUserId: owner.user.id,
          title: "Past Graduated Job #1",
          slug: `t3-grad-${TEST_RUN_ID}-${crypto.randomUUID().slice(0, 6)}-1`,
          level: "senior",
          workingForm: "hybrid",
          citySlug: "ho-chi-minh",
          salaryCurrency: "VND",
          salaryType: "gross",
          isNegotiable: true,
          benefits: [],
          descriptionHtml: "<p>Past graduated job 1 for quota test org.</p>",
          headcount: 1,
          hiredCount: 0,
          status: "closed_manual",
          pausedByEmployer: false,
          publishedAt: graduatedAt,
          firstPublishedAt: graduatedAt,
        },
        {
          organizationId: org.id,
          createdByUserId: owner.user.id,
          title: "Past Graduated Job #2",
          slug: `t3-grad-${TEST_RUN_ID}-${crypto.randomUUID().slice(0, 6)}-2`,
          level: "senior",
          workingForm: "hybrid",
          citySlug: "ho-chi-minh",
          salaryCurrency: "VND",
          salaryType: "gross",
          isNegotiable: true,
          benefits: [],
          descriptionHtml: "<p>Past graduated job 2 for quota test org.</p>",
          headcount: 1,
          hiredCount: 0,
          status: "closed_manual",
          pausedByEmployer: false,
          publishedAt: graduatedAt,
          firstPublishedAt: graduatedAt,
        },
      ]);

      setActiveRequestHeaders(owner.headers);

      // Publish 4 initial jobs -> active = 4/5, monthly = 4/10
      const publishedIds: string[] = [];
      for (let i = 1; i <= 4; i += 1) {
        const created = await createWorkspaceJobAction(
          org.slug,
          buildValidJobPayload({ title: `Quota Base Job #${i}` })
        );
        expect(created.ok).toBe(true);
        if (!created.ok) return;

        const published = await publishWorkspaceJobAction(org.slug, created.job.id);
        expect(published.ok).toBe(true);
        if (!published.ok) return;
        expect(published.result.status).toBe("published");
        publishedIds.push(created.job.id);
      }

      // Create job 5 and job 6 and fire Promise.all concurrently -> exactly 1 succeeds, 1 fails!
      const job5 = await createWorkspaceJobAction(
        org.slug,
        buildValidJobPayload({ title: "Concurrent Quota Job #5" })
      );
      const job6 = await createWorkspaceJobAction(
        org.slug,
        buildValidJobPayload({ title: "Concurrent Quota Job #6" })
      );
      expect(job5.ok && job6.ok).toBe(true);
      if (!job5.ok || !job6.ok) return;

      const [res5, res6] = await Promise.all([
        publishWorkspaceJobAction(org.slug, job5.job.id),
        publishWorkspaceJobAction(org.slug, job6.job.id),
      ]);

      const successes = [res5, res6].filter((r) => r.ok);
      const failures = [res5, res6].filter((r) => !r.ok);
      expect(successes).toHaveLength(1);
      expect(failures).toHaveLength(1);
      if (failures[0] && !failures[0].ok) {
        expect(failures[0].code).toBe("ACTIVE_JOB_QUOTA_EXCEEDED");
      }

      const winnerId = res5.ok ? job5.job.id : job6.job.id;
      const loserId = res5.ok ? job6.job.id : job5.job.id;
      publishedIds.push(winnerId);

      // Pause 1 active job and publish 5 more distinct jobs (total 10 in 30 days)
      // Start by pausing publishedIds[0] and publishing loserId (monthly #6), then 4 more (monthly #7..#10)
      const pause1 = await pauseWorkspaceJobAction(org.slug, publishedIds[0]!);
      expect(pause1.ok).toBe(true);
      if (pause1.ok) {
        expect(pause1.result.status).toBe("paused");
        expect(pause1.result.pausedByEmployer).toBe(true);
      }

      const pub6 = await publishWorkspaceJobAction(org.slug, loserId);
      expect(pub6.ok).toBe(true);
      publishedIds.push(loserId);

      // Publish jobs #7, #8, #9, #10 by pausing previous ones so active stays <= 4 before each publish
      for (let idx = 7; idx <= 10; idx += 1) {
        const toPause = publishedIds[idx - 6]!;
        const paused = await pauseWorkspaceJobAction(org.slug, toPause);
        expect(paused.ok).toBe(true);

        const created = await createWorkspaceJobAction(
          org.slug,
          buildValidJobPayload({ title: `Anti-Swap Monthly Job #${idx}` })
        );
        expect(created.ok).toBe(true);
        if (!created.ok) return;

        const published = await publishWorkspaceJobAction(org.slug, created.job.id);
        expect(published.ok).toBe(true);
        publishedIds.push(created.job.id);
      }

      // Pause one more active job so active = 4/5, but monthly = 10/10
      const activeToPause = publishedIds[publishedIds.length - 1]!;
      expect((await pauseWorkspaceJobAction(org.slug, activeToPause)).ok).toBe(true);

      const usageAtCap = await getWorkspaceQuotaUsage(org.id);
      expect(usageAtCap.activeJobsUsed).toBe(4);
      expect(usageAtCap.monthlyPublishesUsed).toBe(10);
      expect(usageAtCap.canPublishNew).toBe(false);
      expect(usageAtCap.canResumeExisting).toBe(true);

      // Attempting to publish an 11th NEW job MUST fail due to MONTHLY_PUBLISH_CAP_EXCEEDED
      const job11 = await createWorkspaceJobAction(
        org.slug,
        buildValidJobPayload({ title: "11th New Job Over Monthly Cap" })
      );
      expect(job11.ok).toBe(true);
      if (!job11.ok) return;

      const pub11 = await publishWorkspaceJobAction(org.slug, job11.job.id);
      expect(pub11.ok).toBe(false);
      if (!pub11.ok) {
        expect(pub11.code).toBe("MONTHLY_PUBLISH_CAP_EXCEEDED");
      }

      // Resuming the previously paused job DOES succeed and does NOT burn a new firstPublishedAt slot
      const [beforeResume] = await db
        .select({ firstPublishedAt: jobs.firstPublishedAt })
        .from(jobs)
        .where(eq(jobs.id, activeToPause))
        .limit(1);

      const resumed = await resumeWorkspaceJobAction(org.slug, activeToPause);
      expect(resumed.ok).toBe(true);
      if (resumed.ok) {
        expect(resumed.result.status).toBe("published");
        expect(resumed.result.pausedByEmployer).toBe(false);
      }

      const [afterResume] = await db
        .select({ firstPublishedAt: jobs.firstPublishedAt })
        .from(jobs)
        .where(eq(jobs.id, activeToPause))
        .limit(1);
      expect(afterResume?.firstPublishedAt?.getTime()).toBe(
        beforeResume?.firstPublishedAt?.getTime()
      );

      // Closing a job sets closed_manual + pausedByEmployer = false
      const closed = await closeWorkspaceJobAction(org.slug, activeToPause);
      expect(closed.ok).toBe(true);
      if (closed.ok) {
        expect(closed.result.status).toBe("closed_manual");
        expect(closed.result.pausedByEmployer).toBe(false);
      }
    });

    it("routes scam-flagged jobs to pending_moderation even for verified orgs with verified domain", async () => {
      const owner = await signUpTestUser("scam-route-owner");
      const org = await createTestOrg({
        tag: "scam-route",
        verificationStatus: "verified",
        verifiedEmailDomains: [`scamroute-${TEST_RUN_ID}.vn`],
      });
      await db.insert(members).values({
        organizationId: org.id,
        userId: owner.user.id,
        role: "owner",
      });

      // Seed 2 past closed_manual graduated jobs (45d ago) so this org is Trust-Graduated
      // without consuming active slots or the 30-day monthly publish cap
      const graduatedAt = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000);
      await db.insert(jobs).values([
        {
          organizationId: org.id,
          createdByUserId: owner.user.id,
          title: "Past Graduated Job #1",
          slug: `t3-grad-${TEST_RUN_ID}-${crypto.randomUUID().slice(0, 6)}-1`,
          level: "senior",
          workingForm: "hybrid",
          citySlug: "ho-chi-minh",
          salaryCurrency: "VND",
          salaryType: "gross",
          isNegotiable: true,
          benefits: [],
          descriptionHtml: "<p>Past graduated job 1 for quota test org.</p>",
          headcount: 1,
          hiredCount: 0,
          status: "closed_manual",
          pausedByEmployer: false,
          publishedAt: graduatedAt,
          firstPublishedAt: graduatedAt,
        },
        {
          organizationId: org.id,
          createdByUserId: owner.user.id,
          title: "Past Graduated Job #2",
          slug: `t3-grad-${TEST_RUN_ID}-${crypto.randomUUID().slice(0, 6)}-2`,
          level: "senior",
          workingForm: "hybrid",
          citySlug: "ho-chi-minh",
          salaryCurrency: "VND",
          salaryType: "gross",
          isNegotiable: true,
          benefits: [],
          descriptionHtml: "<p>Past graduated job 2 for quota test org.</p>",
          headcount: 1,
          hiredCount: 0,
          status: "closed_manual",
          pausedByEmployer: false,
          publishedAt: graduatedAt,
          firstPublishedAt: graduatedAt,
        },
      ]);

      setActiveRequestHeaders(owner.headers);
      const scamDraft = await createWorkspaceJobAction(
        org.slug,
        buildValidJobPayload({
          title: "Việc nhẹ lương cao chốt đơn nhận hoa hồng",
          descriptionHtml: "<p>Inbox Telegram để nhận việc ngay, đặt cọc 500k.</p>",
        })
      );
      expect(scamDraft.ok).toBe(true);
      if (!scamDraft.ok) return;

      const pub = await publishWorkspaceJobAction(org.slug, scamDraft.job.id);
      expect(pub.ok).toBe(true);
      if (!pub.ok) return;

      expect(pub.result.status).toBe("pending_moderation");
      expect(pub.result.scamEvaluation.deterministicOverride).toBe(true);
      expect(pub.result.moderationReason).toBeTruthy();
    });
  });

  describe("4. 48h & First-Applicant Title/Level Lock", () => {
    it("blocks title/level edits after 48h or after 1st application while still allowing benefits/deadline edits", async () => {
      const owner = await signUpTestUser("lock-owner");
      const candidate = await signUpTestUser("lock-candidate");
      const org = await createTestOrg({
        tag: "role-lock",
        verificationStatus: "verified",
        verifiedEmailDomains: [`rolelock-${TEST_RUN_ID}.vn`],
      });
      await db.insert(members).values({
        organizationId: org.id,
        userId: owner.user.id,
        role: "owner",
      });

      // Seed 2 past closed_manual graduated jobs (45d ago) so this org is Trust-Graduated
      // without consuming active slots or the 30-day monthly publish cap
      const graduatedAt = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000);
      await db.insert(jobs).values([
        {
          organizationId: org.id,
          createdByUserId: owner.user.id,
          title: "Past Graduated Job #1",
          slug: `t3-grad-${TEST_RUN_ID}-${crypto.randomUUID().slice(0, 6)}-1`,
          level: "senior",
          workingForm: "hybrid",
          citySlug: "ho-chi-minh",
          salaryCurrency: "VND",
          salaryType: "gross",
          isNegotiable: true,
          benefits: [],
          descriptionHtml: "<p>Past graduated job 1 for quota test org.</p>",
          headcount: 1,
          hiredCount: 0,
          status: "closed_manual",
          pausedByEmployer: false,
          publishedAt: graduatedAt,
          firstPublishedAt: graduatedAt,
        },
        {
          organizationId: org.id,
          createdByUserId: owner.user.id,
          title: "Past Graduated Job #2",
          slug: `t3-grad-${TEST_RUN_ID}-${crypto.randomUUID().slice(0, 6)}-2`,
          level: "senior",
          workingForm: "hybrid",
          citySlug: "ho-chi-minh",
          salaryCurrency: "VND",
          salaryType: "gross",
          isNegotiable: true,
          benefits: [],
          descriptionHtml: "<p>Past graduated job 2 for quota test org.</p>",
          headcount: 1,
          hiredCount: 0,
          status: "closed_manual",
          pausedByEmployer: false,
          publishedAt: graduatedAt,
          firstPublishedAt: graduatedAt,
        },
      ]);

      setActiveRequestHeaders(owner.headers);

      // Case A: 49 hours after firstPublishedAt
      const job49h = await createWorkspaceJobAction(
        org.slug,
        buildValidJobPayload({ title: "Backend Engineer 49h Lock Test" })
      );
      expect(job49h.ok).toBe(true);
      if (!job49h.ok) return;
      expect((await publishWorkspaceJobAction(org.slug, job49h.job.id)).ok).toBe(true);

      const fortyNineHoursAgo = new Date(Date.now() - 49 * 60 * 60 * 1000);
      await db
        .update(jobs)
        .set({ firstPublishedAt: fortyNineHoursAgo, publishedAt: fortyNineHoursAgo })
        .where(eq(jobs.id, job49h.job.id));

      const blockedTitle49h = await updateWorkspaceJobAction(org.slug, job49h.job.id, {
        title: "Bait And Switch Title",
      });
      expect(blockedTitle49h.ok).toBe(false);
      if (!blockedTitle49h.ok) {
        expect(blockedTitle49h.code).toBe("JOB_ROLE_EDIT_LOCKED");
      }

      const blockedLevel49h = await updateWorkspaceJobAction(org.slug, job49h.job.id, {
        level: "intern",
      });
      expect(blockedLevel49h.ok).toBe(false);
      if (!blockedLevel49h.ok) {
        expect(blockedLevel49h.code).toBe("JOB_ROLE_EDIT_LOCKED");
      }

      const allowedBenefits49h = await updateWorkspaceJobAction(org.slug, job49h.job.id, {
        benefits: ["Lương tháng 13", "Phụ cấp ăn trưa"],
        deadlineAt: new Date(Date.now() + 45 * 24 * 60 * 60 * 1000),
      });
      expect(allowedBenefits49h.ok).toBe(true);

      // Case B: Only 1 hour after firstPublishedAt, but 1 application exists
      const jobWithApp = await createWorkspaceJobAction(
        org.slug,
        buildValidJobPayload({ title: "Frontend Engineer Applicant Lock Test" })
      );
      expect(jobWithApp.ok).toBe(true);
      if (!jobWithApp.ok) return;
      expect((await publishWorkspaceJobAction(org.slug, jobWithApp.job.id)).ok).toBe(true);

      const oneHourAgo = new Date(Date.now() - 1 * 60 * 60 * 1000);
      await db
        .update(jobs)
        .set({ firstPublishedAt: oneHourAgo, publishedAt: oneHourAgo })
        .where(eq(jobs.id, jobWithApp.job.id));

      const [appliedStage] = await db
        .select({ id: jobPipelineStages.id })
        .from(jobPipelineStages)
        .where(
          and(
            eq(jobPipelineStages.jobId, jobWithApp.job.id),
            eq(jobPipelineStages.stageType, "applied")
          )
        )
        .limit(1);

      await db.insert(applications).values({
        jobId: jobWithApp.job.id,
        organizationId: org.id,
        candidateUserId: candidate.user.id,
        currentStageId: appliedStage?.id ?? null,
        lifecycleState: "active",
      });

      const blockedTitleApp = await updateWorkspaceJobAction(org.slug, jobWithApp.job.id, {
        title: "Changed After Applicant Applied",
      });
      expect(blockedTitleApp.ok).toBe(false);
      if (!blockedTitleApp.ok) {
        expect(blockedTitleApp.code).toBe("JOB_ROLE_EDIT_LOCKED");
      }

      const allowedDeadlineApp = await updateWorkspaceJobAction(org.slug, jobWithApp.job.id, {
        deadlineAt: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000),
      });
      expect(allowedDeadlineApp.ok).toBe(true);
    });
  });

  describe("5. Company Profile, Free Webmail Block, Domain Anti-Squatting & OTP Verification", () => {
    it("blocks free webmail & claimed domains (pre-check + PG 23505 trigger), and completes OTP flow cleanly", async () => {
      const adminUser = await signUpTestUser("domain-admin");
      const recruiterUser = await signUpTestUser("domain-recruiter");
      const org = await createTestOrg({
        tag: "domain-otp",
        verificationStatus: "unverified",
        verifiedEmailDomains: [],
      });

      await db.insert(members).values([
        { organizationId: org.id, userId: adminUser.user.id, role: "company_admin" },
        { organizationId: org.id, userId: recruiterUser.user.id, role: "recruiter" },
      ]);

      // Recruiter cannot verify domain or update company profile (403)
      setActiveRequestHeaders(recruiterUser.headers);
      const recruiterReq = await requestDomainVerificationOtpAction({
        orgSlug: org.slug,
        workEmail: `hr@newcorp-${TEST_RUN_ID}.vn`,
      });
      expect(recruiterReq.ok).toBe(false);
      if (!recruiterReq.ok) {
        expect(recruiterReq.statusCode).toBe(403);
      }

      setActiveRequestHeaders(adminUser.headers);

      // Update company profile sanitizes rich HTML & submit transitions unverified -> pending
      const profileUpdate = await updateCompanyProfileAction(org.slug, {
        name: `NewCorp Engineering ${TEST_RUN_ID}`,
        websiteUrl: `https://newcorp-${TEST_RUN_ID}.vn`,
        citySlug: "ha-noi",
        companyModel: "product",
        companySize: "50_149",
        descriptionHtml: '<p>Xây dựng phần mềm AI.</p><script>alert(1)</script>',
      });
      expect(profileUpdate.ok).toBe(true);

      const [updatedOrg] = await db
        .select({ descriptionHtml: organizations.descriptionHtml })
        .from(organizations)
        .where(eq(organizations.id, org.id))
        .limit(1);
      expect(updatedOrg?.descriptionHtml).not.toContain("<script>");

      const submitRes = await submitOrgForVerificationAction(org.slug);
      expect(submitRes.ok).toBe(true);
      if (submitRes.ok) {
        expect(submitRes.verificationStatus).toBe("pending");
      }

      // Free webmail blocked
      const gmailRes = await requestDomainVerificationOtpAction({
        orgSlug: org.slug,
        workEmail: "hr@gmail.com",
      });
      expect(gmailRes.ok).toBe(false);
      if (!gmailRes.ok) {
        expect(gmailRes.code).toBe("FREE_WEBMAIL_BLOCKED");
      }

      const outlookVnRes = await requestDomainVerificationOtpAction({
        orgSlug: org.slug,
        workEmail: "hr@outlook.com.vn",
      });
      expect(outlookVnRes.ok).toBe(false);
      if (!outlookVnRes.ok) {
        expect(outlookVnRes.code).toBe("FREE_WEBMAIL_BLOCKED");
      }

      // Anti-squatting pre-check blocks claiming seeded techviet.vn without leaking orgId/email
      const claimedRes = await requestDomainVerificationOtpAction({
        orgSlug: org.slug,
        workEmail: "intruder@techviet.vn",
      });
      expect(claimedRes.ok).toBe(false);
      if (!claimedRes.ok) {
        expect(claimedRes.code).toBe("DOMAIN_ALREADY_CLAIMED");
        expect(claimedRes.error).not.toContain("00000000-0000-4000-8000-000000300001");
        expect(claimedRes.error).not.toContain("hr-lead@techviet.vn");
      }

      // Atomic PG trigger 23505 defense during confirm race condition
      const raceOtp = "654321";
      const raceEmail = "race@techviet.vn";
      await db.insert(verifications).values({
        identifier: `org_domain_otp:${org.id}:${raceEmail}`,
        value: crypto.createHash("sha256").update(raceOtp).digest("hex"),
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      });
      const triggerConflictRes = await confirmDomainVerificationOtpAction({
        orgSlug: org.slug,
        workEmail: raceEmail,
        otp: raceOtp,
      });
      expect(triggerConflictRes.ok).toBe(false);
      if (!triggerConflictRes.ok) {
        expect(triggerConflictRes.code).toBe("DOMAIN_ALREADY_CLAIMED");
      }

      // Happy-path OTP verification for a new domain
      const freshDomain = `newcorp-${TEST_RUN_ID}.vn`;
      const freshEmail = `hr@${freshDomain}`;
      let capturedOtp = "";

      const sendEmailSpy = vi
        .spyOn(mailModule, "sendEmail")
        .mockImplementation(async (input) => {
          const match = input.text.match(/Mã OTP của bạn:\s*(\d{6})/);
          if (match?.[1]) {
            capturedOtp = match[1];
          }
          return { id: "mock-email-id", mode: "dev-log" };
        });

      const reqOtpRes = await requestDomainVerificationOtpAction(org.slug, {
        workEmail: freshEmail,
      });
      expect(reqOtpRes.ok).toBe(true);
      expect(sendEmailSpy).toHaveBeenCalledTimes(1);
      expect(capturedOtp).toMatch(/^\d{6}$/);

      // Verify OTP is stored hashed (SHA-256), never plaintext
      const otpIdentifier = `org_domain_otp:${org.id}:${freshEmail}`;
      const [storedVerification] = await db
        .select()
        .from(verifications)
        .where(eq(verifications.identifier, otpIdentifier))
        .limit(1);
      expect(storedVerification).toBeDefined();
      expect(storedVerification?.value).not.toBe(capturedOtp);
      expect(storedVerification?.value).toBe(
        crypto.createHash("sha256").update(capturedOtp).digest("hex")
      );

      // Wrong OTP fails cleanly
      const wrongOtp = capturedOtp === "000000" ? "999999" : "000000";
      const wrongRes = await confirmDomainVerificationOtpAction(org.slug, {
        workEmail: freshEmail,
        otp: wrongOtp,
      });
      expect(wrongRes.ok).toBe(false);
      if (!wrongRes.ok) {
        expect(wrongRes.code).toBe("OTP_INVALID");
      }

      // Correct OTP succeeds, updates org + member, deletes OTP, writes audit_logs
      const confirmRes = await confirmDomainVerificationOtpAction(org.slug, {
        workEmail: freshEmail,
        otp: capturedOtp,
      });
      expect(confirmRes.ok).toBe(true);
      if (!confirmRes.ok) return;
      expect(confirmRes.domain).toBe(freshDomain);
      expect(confirmRes.verifiedEmailDomains).toContain(freshDomain);

      const [verifiedOrg] = await db
        .select({ verifiedEmailDomains: organizations.verifiedEmailDomains })
        .from(organizations)
        .where(eq(organizations.id, org.id))
        .limit(1);
      expect(verifiedOrg?.verifiedEmailDomains).toContain(freshDomain);

      const [verifiedMember] = await db
        .select({
          workEmail: members.workEmail,
          workEmailDomain: members.workEmailDomain,
          workEmailVerifiedAt: members.workEmailVerifiedAt,
        })
        .from(members)
        .where(and(eq(members.organizationId, org.id), eq(members.userId, adminUser.user.id)))
        .limit(1);
      expect(verifiedMember?.workEmail).toBe(freshEmail);
      expect(verifiedMember?.workEmailDomain).toBe(freshDomain);
      expect(verifiedMember?.workEmailVerifiedAt).toBeInstanceOf(Date);

      const remainingOtps = await db
        .select()
        .from(verifications)
        .where(eq(verifications.identifier, otpIdentifier));
      expect(remainingOtps).toHaveLength(0);

      const verifyAudits = await db
        .select()
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.organizationId, org.id),
            eq(auditLogs.action, "organization.verify_domain")
          )
        );
      expect(verifyAudits.length).toBeGreaterThanOrEqual(1);
    });
  });
});
