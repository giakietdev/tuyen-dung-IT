// @vitest-environment node
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { and, eq, inArray } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as authPost } from "@/app/api/auth/[...all]/route";
import { GET as getCandidateAppCv } from "@/app/api/candidate/applications/[applicationId]/cv/route";
import { GET as getCandidateCvFile } from "@/app/api/candidate/cvs/[cvId]/file/route";
import { POST as uploadCandidateCvRoute } from "@/app/api/candidate/cvs/route";
import { GET as getSignedStorageFile } from "@/app/api/storage/signed/route";
import { GET as getWorkspaceAppCv } from "@/app/api/workspace/[orgSlug]/applications/[applicationId]/cv/route";
import { closeDb, db } from "@/db";
import {
  aiAnalysisCache,
  applicationEvents,
  applications,
  auditLogs,
  candidateCvs,
  candidateProfiles,
  dataConsentLogs,
  jobCollaborators,
  jobPipelineStages,
  jobs,
  members,
  organizations,
  users,
} from "@/db/schema";
import { shouldStoreCopilotInteractions } from "@/features/ai/copilot";
import type { GeminiScamClient } from "@/features/ai/scam-moderation";
import {
  generateInterviewKit,
  generateScreeningSummary,
  getCachedScreeningAndKit,
  type GeminiInterviewKitClient,
  type GeminiScreeningSummaryClient,
} from "@/features/ai/screening-kit";
import { getWorkspaceApplicationDetail } from "@/features/ats/applicants/queries";
import {
  createAvailabilitySlot,
  createInterviewRound,
  selectInterviewSlotOption,
} from "@/features/ats/scheduling/service";
import { submitInterviewScorecard } from "@/features/ats/scorecards/service";
import { requireOrgMember } from "@/features/auth/guards";
import {
  createWorkspaceJob,
  pauseWorkspaceJob,
  publishWorkspaceJob,
  resumeWorkspaceJob,
  updateWorkspaceJob,
} from "@/features/workspace/jobs/service";
import {
  PDF_INLINE_CSP_HEADER,
  PDPL_POLICY_VERSION,
} from "@/lib/constants";
import { getServerEnv } from "@/lib/env";
import * as geminiModule from "@/lib/gemini";
import { resetInMemoryRateLimitStore } from "@/lib/rate-limit";
import * as storageModule from "@/lib/storage";

const TEST_RUN_ID = crypto.randomUUID().slice(0, 8);
const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];

let tempStorageDir = "";
let previousLocalStorageDir: string | undefined;
let previousGeminiKey: string | undefined;
let previousCopilotStore: string | undefined;

const SCANNED_EMPTY_PDF = Buffer.from(
  "%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n",
  "latin1"
);

function extractCookieHeader(response: Response): string {
  const setCookies = response.headers.getSetCookie();
  return setCookies.map((cookie) => cookie.split(";")[0] ?? "").join("; ");
}

async function signUpTestUser(tag: string, name?: string) {
  const email = `rt4-${TEST_RUN_ID}-${tag}@vnitjobs.me`;
  const password = `StrongPass!${TEST_RUN_ID}88`;
  const fullName = name ?? `RT4 User ${tag}`;

  const response = await authPost(
    new Request("http://localhost:3000/api/auth/sign-up/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
      },
      body: JSON.stringify({ email, password, name: fullName }),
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
    cookieHeader,
    headers: new Headers({
      cookie: cookieHeader,
      "x-forwarded-for": "198.51.100.42",
      "user-agent": "Vitest-RT4-Integrity/1.0",
    }),
  };
}

async function createTestOrg(
  tag: string,
  overrides: Partial<typeof organizations.$inferInsert> = {}
) {
  const [org] = await db
    .insert(organizations)
    .values({
      name: `RT4 Org ${tag} ${TEST_RUN_ID}`,
      slug: `rt4-org-${TEST_RUN_ID}-${tag}`,
      verificationStatus: "verified",
      verifiedEmailDomains: [`rt4-${TEST_RUN_ID}-${tag}.vn`],
      ...overrides,
    })
    .returning();

  if (!org) throw new Error(`Failed to create org ${tag}`);
  createdOrgIds.push(org.id);
  return org;
}

describe("Red Team Track 4 — PDF Security, AI Consent, Job Scam, Blind Scorecard & PDF CSP Integrity", () => {
  beforeAll(async () => {
    previousLocalStorageDir = process.env.LOCAL_CV_STORAGE_DIR;
    previousGeminiKey = process.env.GEMINI_API_KEY;
    previousCopilotStore = process.env.COPILOT_STORE_INTERACTIONS;

    tempStorageDir = await fs.mkdtemp(path.join(os.tmpdir(), "vnitjobs-rt4-"));
    process.env.LOCAL_CV_STORAGE_DIR = tempStorageDir;
    delete process.env.GEMINI_API_KEY;
    delete process.env.COPILOT_STORE_INTERACTIONS;
  });

  beforeEach(() => {
    resetInMemoryRateLimitStore();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    if (createdOrgIds.length > 0) {
      await db.delete(auditLogs).where(inArray(auditLogs.organizationId, createdOrgIds));
      await db.delete(organizations).where(inArray(organizations.id, createdOrgIds));
    }
    if (createdUserIds.length > 0) {
      await db.delete(dataConsentLogs).where(inArray(dataConsentLogs.userId, createdUserIds));
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }

    if (previousLocalStorageDir === undefined) delete process.env.LOCAL_CV_STORAGE_DIR;
    else process.env.LOCAL_CV_STORAGE_DIR = previousLocalStorageDir;

    if (previousGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousGeminiKey;

    if (previousCopilotStore === undefined) delete process.env.COPILOT_STORE_INTERACTIONS;
    else process.env.COPILOT_STORE_INTERACTIONS = previousCopilotStore;

    if (tempStorageDir) {
      await fs.rm(tempStorageDir, { recursive: true, force: true });
    }
    await closeDb();
  });

  describe("1. AI Screening Kit Consent Gate & Copilot Store Default", () => {
    it("defaults shouldStoreCopilotInteractions() to false and enables only when COPILOT_STORE_INTERACTIONS=true", () => {
      delete process.env.COPILOT_STORE_INTERACTIONS;
      expect(shouldStoreCopilotInteractions()).toBe(false);

      process.env.COPILOT_STORE_INTERACTIONS = "1";
      expect(shouldStoreCopilotInteractions()).toBe(false);

      process.env.COPILOT_STORE_INTERACTIONS = "true";
      expect(shouldStoreCopilotInteractions()).toBe(true);

      delete process.env.COPILOT_STORE_INTERACTIONS;
    });

    it("makes ZERO Gemini calls for screening summary & interview kit without candidate ai_cv_processing consent, then allows Gemini after consent", async () => {
      const org = await createTestOrg("ai-consent");
      const recruiter = await signUpTestUser("ai-hr", "Consent HR");
      const candidate = await signUpTestUser("ai-cand", "Trần Quốc Bảo");

      await db.insert(members).values({
        organizationId: org.id,
        userId: recruiter.user.id,
        role: "recruiter",
      });

      const recruiterCtx = await requireOrgMember(org.slug, undefined, {
        headers: recruiter.headers,
      });

      const createdJob = await createWorkspaceJob(recruiterCtx, {
        title: "Senior Backend Go Engineer",
        level: "senior",
        workingForm: "hybrid",
        citySlug: "ho-chi-minh",
        salaryCurrency: "VND",
        salaryType: "gross",
        salaryMin: 45_000_000,
        salaryMax: 65_000_000,
        isNegotiable: false,
        benefits: ["Lương tháng 13"],
        descriptionHtml:
          "<p>Xây dựng dịch vụ Go và PostgreSQL quy mô lớn với độ tin cậy cao.</p>",
        headcount: 2,
        deadlineAt: new Date(Date.now() + 30 * 86_400_000),
      });

      const [appliedStage] = await db
        .select({ id: jobPipelineStages.id })
        .from(jobPipelineStages)
        .where(
          and(
            eq(jobPipelineStages.jobId, createdJob.id),
            eq(jobPipelineStages.stageType, "applied")
          )
        )
        .limit(1);

      const [app] = await db
        .insert(applications)
        .values({
          jobId: createdJob.id,
          organizationId: org.id,
          candidateUserId: candidate.user.id,
          source: "direct_apply",
          currentStageId: appliedStage!.id,
          lifecycleState: "active",
          cvVersionNo: 1,
          cvSnapshotSha256: crypto.randomBytes(32).toString("hex"),
          cvExtractedTextSnapshot:
            "Kinh nghiệm 5 năm phát triển backend với Go, PostgreSQL, Redis và Docker.",
          cvRetentionConsent: false,
        })
        .returning();

      const summarySpy = vi.fn(async () => ({
        executiveSummary: "Ứng viên phù hợp vị trí Go.",
        estimatedYears: 5,
        matchedHighlights: ["Go & PostgreSQL"],
        redFlags: [],
        verdict: "strong_fit" as const,
      }));
      const kitSpy = vi.fn(async () => ({
        questions: [
          {
            question: "Bạn tối ưu goroutine pool như thế nào?",
            targetCvProjectOrGap: "Go backend",
            whatGoodLooksLike: "Context cancellation và bounded concurrency.",
            followUpProbe: "Làm sao phát hiện goroutine leak?",
          },
        ],
      }));

      const summaryClient: GeminiScreeningSummaryClient = { summarize: summarySpy };
      const kitClient: GeminiInterviewKitClient = { generateKit: kitSpy };

      // Before HR clicks generate: getCachedScreeningAndKit reports consentRestricted: true
      const preConsentCache = await getCachedScreeningAndKit(org.slug, app!.id, {
        headers: recruiter.headers,
      });
      expect(preConsentCache.consentRestricted).toBe(true);
      expect(preConsentCache.summary).toBeNull();
      expect(preConsentCache.interviewKit).toBeNull();

      // Without consent -> 0 Gemini calls, deterministic fallback, consentRestricted: true
      const noConsentSummary = await generateScreeningSummary(org.slug, app!.id, {
        headers: recruiter.headers,
        geminiClient: summaryClient,
        skipRateLimit: true,
      });
      expect(summarySpy).not.toHaveBeenCalled();
      expect(noConsentSummary.source).toBe("deterministic_fallback");
      expect(noConsentSummary.consentRestricted).toBe(true);

      const noConsentKit = await generateInterviewKit(org.slug, app!.id, {
        headers: recruiter.headers,
        geminiClient: kitClient,
        skipRateLimit: true,
      });
      expect(kitSpy).not.toHaveBeenCalled();
      expect(noConsentKit.source).toBe("deterministic_fallback");
      expect(noConsentKit.consentRestricted).toBe(true);
      expect(noConsentKit.questions).toHaveLength(5);

      // Grant ai_cv_processing consent -> getCachedScreeningAndKit flips consentRestricted: false
      await db.insert(dataConsentLogs).values({
        userId: candidate.user.id,
        consentType: "ai_cv_processing",
        policyVersion: PDPL_POLICY_VERSION,
        granted: true,
      });

      const postConsentCache = await getCachedScreeningAndKit(org.slug, app!.id, {
        headers: recruiter.headers,
      });
      expect(postConsentCache.consentRestricted).toBe(false);

      // Failing Gemini client MUST NOT poison-cache deterministic_fallback
      const failingSummaryClient: GeminiScreeningSummaryClient = {
        summarize: vi.fn(async () => {
          throw new Error("Simulated Gemini timeout");
        }),
      };
      const failingKitClient: GeminiInterviewKitClient = {
        generateKit: vi.fn(async () => {
          throw new Error("Simulated Gemini timeout");
        }),
      };

      const fallbackSummary = await generateScreeningSummary(org.slug, app!.id, {
        headers: recruiter.headers,
        geminiClient: failingSummaryClient,
        skipRateLimit: true,
      });
      expect(fallbackSummary.source).toBe("deterministic_fallback");
      expect(fallbackSummary.consentRestricted).toBe(false);

      const fallbackKit = await generateInterviewKit(org.slug, app!.id, {
        headers: recruiter.headers,
        geminiClient: failingKitClient,
        skipRateLimit: true,
      });
      expect(fallbackKit.source).toBe("deterministic_fallback");
      expect(fallbackKit.consentRestricted).toBe(false);

      // Confirm zero fallback rows written to ai_analysis_cache
      const cacheAfterFallback = await db
        .select({ id: aiAnalysisCache.id })
        .from(aiAnalysisCache)
        .where(eq(aiAnalysisCache.applicationId, app!.id));
      expect(cacheAfterFallback).toHaveLength(0);

      // Retry with working Gemini client (including long Vietnamese text > 500 chars) succeeds & caches
      const longHighlight = "Kinh nghiệm thực tế xây dựng hệ thống Go chịu tải cao ".repeat(10);
      const longSummaryClient: GeminiScreeningSummaryClient = {
        summarize: vi.fn(async () => ({
          executiveSummary: "Ứng viên phù hợp vị trí Go.",
          estimatedYears: 5,
          matchedHighlights: [longHighlight],
          redFlags: [],
          verdict: "strong_fit" as const,
        })),
      };

      const consentedSummary = await generateScreeningSummary(org.slug, app!.id, {
        headers: recruiter.headers,
        geminiClient: longSummaryClient,
        skipRateLimit: true,
      });
      expect(consentedSummary.source).toBe("gemini");
      expect(consentedSummary.consentRestricted).toBe(false);
      expect(consentedSummary.matchedHighlights[0]!.length).toBeLessThanOrEqual(300);

      const consentedKit = await generateInterviewKit(org.slug, app!.id, {
        headers: recruiter.headers,
        geminiClient: kitClient,
        skipRateLimit: true,
      });
      expect(kitSpy).toHaveBeenCalledTimes(1);
      expect(consentedKit.source).toBe("gemini");
      expect(consentedKit.consentRestricted).toBe(false);

      // Subsequent call hits cache without calling Gemini or burning rate limit
      const cachedSummary = await generateScreeningSummary(org.slug, app!.id, {
        headers: recruiter.headers,
        geminiClient: summaryClient,
      });
      expect(cachedSummary.source).toBe("cache");
      expect(summarySpy).not.toHaveBeenCalled();

      await db.delete(aiAnalysisCache).where(eq(aiAnalysisCache.applicationId, app!.id));
    });
  });

  describe("2. Job Scam Downgrade, Headcount Guard & Concurrent Content Hash TOCTOU", () => {
    it("blocks headcount < hiredCount, downgrades scam edits/resumes to pending_moderation, and guards concurrent contentHash changes", async () => {
      const org = await createTestOrg("job-scam");
      const owner = await signUpTestUser("job-owner", "Job Owner");
      await db.insert(members).values({
        organizationId: org.id,
        userId: owner.user.id,
        role: "owner",
      });

      // Seed 2 past closed_manual graduated jobs (45d ago) so this org is Trust-Graduated
      const graduatedAt = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000);
      await db.insert(jobs).values([
        {
          organizationId: org.id,
          createdByUserId: owner.user.id,
          title: "Past Graduated Job #1",
          slug: `rt-grad-${TEST_RUN_ID}-1`,
          level: "senior",
          workingForm: "remote",
          citySlug: "ho-chi-minh",
          salaryCurrency: "VND",
          salaryType: "gross",
          isNegotiable: true,
          benefits: [],
          descriptionHtml: "<p>Past graduated job 1 for RT test org.</p>",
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
          slug: `rt-grad-${TEST_RUN_ID}-2`,
          level: "senior",
          workingForm: "remote",
          citySlug: "ho-chi-minh",
          salaryCurrency: "VND",
          salaryType: "gross",
          isNegotiable: true,
          benefits: [],
          descriptionHtml: "<p>Past graduated job 2 for RT test org.</p>",
          headcount: 1,
          hiredCount: 0,
          status: "closed_manual",
          pausedByEmployer: false,
          publishedAt: graduatedAt,
          firstPublishedAt: graduatedAt,
        },
      ]);

      const ownerCtx = await requireOrgMember(org.slug, undefined, {
        headers: owner.headers,
      });

      const created = await createWorkspaceJob(ownerCtx, {
        title: "Senior Platform Engineer",
        level: "senior",
        workingForm: "remote",
        citySlug: "ho-chi-minh",
        salaryCurrency: "VND",
        salaryType: "gross",
        salaryMin: 50_000_000,
        salaryMax: 70_000_000,
        isNegotiable: false,
        benefits: ["Lương tháng 13", "MacBook Pro"],
        descriptionHtml:
          "<p>Thiết kế nền tảng cloud native với Kubernetes, Terraform và PostgreSQL.</p>",
        headcount: 3,
        deadlineAt: new Date(Date.now() + 30 * 86_400_000),
      });

      const published = await publishWorkspaceJob(ownerCtx, created.id);
      expect(published.status).toBe("published");

      // Simulate 2 hired candidates -> lowering headcount below 2 MUST throw 409 HEADCOUNT_BELOW_HIRED
      await db.update(jobs).set({ hiredCount: 2 }).where(eq(jobs.id, created.id));
      await expect(
        updateWorkspaceJob(ownerCtx, created.id, { headcount: 1 })
      ).rejects.toMatchObject({
        statusCode: 409,
        code: "HEADCOUNT_BELOW_HIRED",
      });

      // Editing a published job with scam signals downgrades status -> pending_moderation + logs audit_logs
      const downgraded = await updateWorkspaceJob(ownerCtx, created.id, {
        descriptionHtml:
          "<p>Việc nhẹ lương cao, yêu cầu đặt cọc 500k và chuyển khoản trước khi nhận việc.</p>",
      });
      expect(downgraded.status).toBe("pending_moderation");

      const downgradeAudits = await db
        .select()
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.targetId, created.id),
            eq(auditLogs.action, "job.moderation_downgrade")
          )
        );
      expect(downgradeAudits).toHaveLength(1);

      // Pause the scam job and try to resume -> MUST transition to pending_moderation (NOT published)
      await pauseWorkspaceJob(ownerCtx, created.id);
      const resumedScam = await resumeWorkspaceJob(ownerCtx, created.id);
      expect(resumedScam.status).toBe("pending_moderation");

      // Clean job resumed when org loses verifiedEmailDomains -> pending_moderation
      const cleanJob = await createWorkspaceJob(ownerCtx, {
        title: "Staff Database Engineer",
        level: "senior",
        workingForm: "hybrid",
        citySlug: "ha-noi",
        salaryCurrency: "VND",
        salaryType: "gross",
        salaryMin: 55_000_000,
        salaryMax: 75_000_000,
        isNegotiable: false,
        benefits: ["Bảo hiểm cao cấp"],
        descriptionHtml:
          "<p>Tối ưu cụm PostgreSQL high-availability và replication cho hệ thống thanh toán.</p>",
        headcount: 2,
        deadlineAt: new Date(Date.now() + 30 * 86_400_000),
      });
      const cleanPub = await publishWorkspaceJob(ownerCtx, cleanJob.id);
      expect(cleanPub.status).toBe("published");
      await pauseWorkspaceJob(ownerCtx, cleanJob.id);

      await db
        .update(organizations)
        .set({ verifiedEmailDomains: [] })
        .where(eq(organizations.id, org.id));

      const resumedUnverified = await resumeWorkspaceJob(ownerCtx, cleanJob.id);
      expect(resumedUnverified.status).toBe("pending_moderation");

      // Restore verified domain and test TOCTOU contentHash mismatch inside publishWorkspaceJob
      await db
        .update(organizations)
        .set({ verifiedEmailDomains: [`rt4-${TEST_RUN_ID}-job-scam.vn`] })
        .where(eq(organizations.id, org.id));

      const raceDraft = await createWorkspaceJob(ownerCtx, {
        title: "Draft Race Test Engineer",
        level: "middle",
        workingForm: "remote",
        citySlug: "ho-chi-minh",
        salaryCurrency: "VND",
        salaryType: "gross",
        salaryMin: 35_000_000,
        salaryMax: 45_000_000,
        isNegotiable: false,
        benefits: ["Remote"],
        descriptionHtml: "<p>Phát triển API TypeScript và hệ thống kiểm thử tự động.</p>",
        headcount: 1,
        deadlineAt: new Date(Date.now() + 30 * 86_400_000),
      });

      const mutatingScamClient: GeminiScamClient = {
        async evaluate() {
          // Simulate concurrent content edit while Gemini scan runs outside lock
          await db
            .update(jobs)
            .set({ contentHash: "mutated-concurrently-hash" })
            .where(eq(jobs.id, raceDraft.id));
          return { riskLevel: "low", reasons: [] };
        },
      };

      await expect(
        publishWorkspaceJob(ownerCtx, raceDraft.id, {
          geminiClient: mutatingScamClient,
          skipScamCache: true,
        })
      ).rejects.toMatchObject({
        statusCode: 409,
        code: "JOB_CONTENT_CHANGED_CONCURRENTLY",
      });
    });
  });

  describe("3. Blind Scorecard Timeline Leak Scrubbing, Round Status, Panelist RBAC & Scheduling Lock", () => {
    it("blocks non-scorable rounds (409) & non-panelist HMs (403), strips recommendation from events & legacy timeline rows, and books slot cleanly", async () => {
      const org = await createTestOrg("blind-ats");
      const recruiter = await signUpTestUser("ats-hr", "ATS HR");
      const panelHm1 = await signUpTestUser("ats-hm1", "Panel HM 1");
      const panelHm2 = await signUpTestUser("ats-hm2", "Panel HM 2");
      const nonPanelHm = await signUpTestUser("ats-hm3", "Non-Panel Collab HM");
      const candidate = await signUpTestUser("ats-cand", "ATS Candidate");

      await db.insert(members).values([
        { organizationId: org.id, userId: recruiter.user.id, role: "recruiter" },
        { organizationId: org.id, userId: panelHm1.user.id, role: "hiring_manager" },
        { organizationId: org.id, userId: panelHm2.user.id, role: "hiring_manager" },
        { organizationId: org.id, userId: nonPanelHm.user.id, role: "hiring_manager" },
      ]);

      const recruiterCtx = await requireOrgMember(org.slug, undefined, {
        headers: recruiter.headers,
      });
      const hm1Ctx = await requireOrgMember(org.slug, undefined, {
        headers: panelHm1.headers,
      });
      const hm2Ctx = await requireOrgMember(org.slug, undefined, {
        headers: panelHm2.headers,
      });
      const nonPanelHmCtx = await requireOrgMember(org.slug, undefined, {
        headers: nonPanelHm.headers,
      });

      const createdJob = await createWorkspaceJob(recruiterCtx, {
        title: "Senior Distributed Systems Engineer",
        level: "senior",
        workingForm: "hybrid",
        citySlug: "ho-chi-minh",
        salaryCurrency: "VND",
        salaryType: "gross",
        salaryMin: 50_000_000,
        salaryMax: 75_000_000,
        isNegotiable: false,
        benefits: ["MacBook Pro"],
        descriptionHtml: "<p>Xây dựng hệ thống ATS có tính nhất quán cao bằng PostgreSQL.</p>",
        headcount: 2,
        deadlineAt: new Date(Date.now() + 30 * 86_400_000),
      });

      await db.insert(jobCollaborators).values([
        { jobId: createdJob.id, userId: panelHm1.user.id, role: "hiring_manager" },
        { jobId: createdJob.id, userId: panelHm2.user.id, role: "hiring_manager" },
        { jobId: createdJob.id, userId: nonPanelHm.user.id, role: "hiring_manager" },
      ]);

      const [interviewStage] = await db
        .select({ id: jobPipelineStages.id })
        .from(jobPipelineStages)
        .where(
          and(
            eq(jobPipelineStages.jobId, createdJob.id),
            eq(jobPipelineStages.stageType, "interview")
          )
        )
        .limit(1);

      const [app] = await db
        .insert(applications)
        .values({
          jobId: createdJob.id,
          organizationId: org.id,
          candidateUserId: candidate.user.id,
          source: "direct_apply",
          currentStageId: interviewStage!.id,
          lifecycleState: "active",
          cvVersionNo: 1,
          cvRetentionConsent: false,
        })
        .returning();

      const now = new Date("2026-11-01T08:00:00.000Z");
      const slotStart = new Date("2026-11-02T09:00:00.000Z");
      const slotEnd = new Date("2026-11-02T10:00:00.000Z");

      const slot1 = await createAvailabilitySlot(hm1Ctx, {
        startAt: slotStart,
        endAt: slotEnd,
      });
      const slot2 = await createAvailabilitySlot(hm2Ctx, {
        startAt: slotStart,
        endAt: slotEnd,
      });

      const round = await createInterviewRound(
        recruiterCtx,
        {
          applicationId: app!.id,
          stageId: interviewStage!.id,
          title: "Architecture Deep Dive",
          locationType: "online",
          meetingLink: "https://meet.google.com/abc-defg-hij",
          interviewerUserIds: [panelHm1.user.id, panelHm2.user.id],
          minNoticeHours: 4,
          slotOptions: [
            {
              startAt: slotStart,
              endAt: slotEnd,
              availabilitySlotIds: [slot1.id, slot2.id],
            },
          ],
        },
        { now }
      );

      // (a) Before slot selection (status = awaiting_slot_pick) -> 409 ROUND_NOT_SCORABLE
      await expect(
        submitInterviewScorecard(hm1Ctx, {
          roundId: round.roundId,
          technicalScore: 5,
          problemSolvingScore: 5,
          communicationScore: 5,
          cultureFitScore: 5,
          recommendation: "strong_hire",
        })
      ).rejects.toMatchObject({
        statusCode: 409,
        code: "ROUND_NOT_SCORABLE",
      });

      // (b) Candidate selects slot using new applications -> interview_rounds -> slots lock ordering
      const booked = await selectInterviewSlotOption(
        candidate.user.id,
        {
          roundId: round.roundId,
          optionId: round.slotOptions[0]!.id,
        },
        { now }
      );
      expect(booked.status).toBe("scheduled");

      // (c) Non-panelist hiring_manager (in job_collaborators, NOT in interview_round_interviewers) -> 403 NOT_ASSIGNED_INTERVIEWER
      await expect(
        submitInterviewScorecard(nonPanelHmCtx, {
          roundId: round.roundId,
          technicalScore: 4,
          problemSolvingScore: 4,
          communicationScore: 4,
          cultureFitScore: 4,
          recommendation: "hire",
        })
      ).rejects.toMatchObject({
        statusCode: 403,
        code: "NOT_ASSIGNED_INTERVIEWER",
      });

      // (d) Panel HM 1 submits scorecard -> event stores ZERO recommendation
      await submitInterviewScorecard(hm1Ctx, {
        roundId: round.roundId,
        technicalScore: 5,
        problemSolvingScore: 4,
        communicationScore: 5,
        cultureFitScore: 5,
        recommendation: "strong_hire",
      });

      const storedEvents = await db
        .select()
        .from(applicationEvents)
        .where(
          and(
            eq(applicationEvents.applicationId, app!.id),
            eq(applicationEvents.eventType, "scorecard_submitted")
          )
        );
      expect(storedEvents).toHaveLength(1);
      expect(storedEvents[0]?.payloadJson).not.toHaveProperty("recommendation");

      // Simulate a legacy row that still has `recommendation` in payloadJson
      await db.insert(applicationEvents).values({
        applicationId: app!.id,
        eventType: "scorecard_submitted",
        visibility: "internal_only",
        actorUserId: panelHm1.user.id,
        payloadJson: {
          interviewRoundId: round.roundId,
          roundNumber: 1,
          roundTitle: "Architecture Deep Dive",
          scorecardId: crypto.randomUUID(),
          recommendation: "strong_hire",
        },
      });

      // Blind-locked viewer (panelHm2 has NOT submitted yet) -> timeline MUST scrub legacy recommendation
      const lockedDetail = await getWorkspaceApplicationDetail(hm2Ctx, app!.id);
      const lockedScEvents = lockedDetail?.timeline.filter(
        (ev) => ev.eventType === "scorecard_submitted"
      );
      expect(lockedScEvents).toHaveLength(2);
      for (const ev of lockedScEvents ?? []) {
        expect(ev.payloadJson).not.toHaveProperty("recommendation");
      }

      // Non-interviewer HR (not blind-locked) still gets clean timeline without crashing
      const hrDetail = await getWorkspaceApplicationDetail(recruiterCtx, app!.id);
      expect(hrDetail?.timeline.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe("4. PDF Routes Inline CSP, ?download=1 Handling & POST /api/candidate/cvs Origin + OCR Consent", () => {
    it("verifies vercel.json rules, inline PDF CSP + X-Frame-Options across all 4 routes, and ?download=1 on local + Supabase redirect", async () => {
      // (a) vercel.json contains all 4 specific CSP header rules after /(.*)
      const vercelRaw = await fs.readFile(path.join(process.cwd(), "vercel.json"), "utf8");
      const vercelCfg = JSON.parse(vercelRaw) as {
        headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
      };
      const expectedSources = [
        "/api/workspace/:orgSlug/applications/:applicationId/cv",
        "/api/candidate/applications/:applicationId/cv",
        "/api/candidate/cvs/:cvId/file",
        "/api/storage/signed",
      ];
      for (const src of expectedSources) {
        const idx = vercelCfg.headers.findIndex((h) => h.source === src);
        expect(idx).toBeGreaterThan(0);
        const csp = vercelCfg.headers[idx]?.headers.find(
          (hdr) => hdr.key === "Content-Security-Policy"
        );
        expect(csp?.value).toBe(PDF_INLINE_CSP_HEADER);
      }

      // (b) Setup candidate + org + job + CV + application snapshot
      const org = await createTestOrg("pdf-csp");
      const recruiter = await signUpTestUser("pdf-hr", "PDF HR");
      const candidate = await signUpTestUser("pdf-cand", "PDF Candidate");
      await db.insert(members).values({
        organizationId: org.id,
        userId: recruiter.user.id,
        role: "recruiter",
      });
      await db.insert(candidateProfiles).values({ userId: candidate.user.id });

      const cvId = crypto.randomUUID();
      const cvKey = `candidates/${candidate.user.id}/cvs/${cvId}.pdf`;
      const snapKey = `snapshots/rt4-${TEST_RUN_ID}/snap.pdf`;
      await storageModule.putPrivateObject(cvKey, SCANNED_EMPTY_PDF, "application/pdf");
      await storageModule.putPrivateObject(snapKey, SCANNED_EMPTY_PDF, "application/pdf");

      await db.insert(candidateCvs).values({
        id: cvId,
        candidateUserId: candidate.user.id,
        label: "CV Test CSP",
        source: "uploaded_pdf",
        storageKey: cvKey,
        originalFilename: "nguyen-cv.pdf",
        fileSizeBytes: SCANNED_EMPTY_PDF.byteLength,
        sha256Hash: crypto.createHash("sha256").update(SCANNED_EMPTY_PDF).digest("hex"),
        isDefault: true,
      });

      const recruiterCtx = await requireOrgMember(org.slug, undefined, {
        headers: recruiter.headers,
      });
      const job = await createWorkspaceJob(recruiterCtx, {
        title: "Frontend Engineer",
        level: "middle",
        workingForm: "hybrid",
        citySlug: "ho-chi-minh",
        salaryCurrency: "VND",
        salaryType: "gross",
        salaryMin: 30_000_000,
        salaryMax: 45_000_000,
        isNegotiable: false,
        benefits: ["Thưởng quý"],
        descriptionHtml: "<p>Phát triển ứng dụng Next.js và TypeScript chuẩn bảo mật.</p>",
        headcount: 1,
        deadlineAt: new Date(Date.now() + 30 * 86_400_000),
      });

      const [app] = await db
        .insert(applications)
        .values({
          jobId: job.id,
          organizationId: org.id,
          candidateUserId: candidate.user.id,
          source: "direct_apply",
          lifecycleState: "active",
          cvVersionNo: 1,
          cvSnapshotStorageKey: snapKey,
          cvSnapshotFilename: "nguyen-cv.pdf",
          cvRetentionConsent: false,
        })
        .returning();

      // Route 1: /api/workspace/[orgSlug]/applications/[applicationId]/cv
      const wsRes = await getWorkspaceAppCv(
        new Request(`http://localhost:3000/api/workspace/${org.slug}/applications/${app!.id}/cv`, {
          headers: recruiter.headers,
        }),
        { params: Promise.resolve({ orgSlug: org.slug, applicationId: app!.id }) }
      );
      expect(wsRes.status).toBe(200);
      expect(wsRes.headers.get("content-security-policy")).toBe(PDF_INLINE_CSP_HEADER);
      expect(wsRes.headers.get("x-frame-options")).toBe("SAMEORIGIN");

      // Route 2: /api/candidate/applications/[applicationId]/cv
      const candAppRes = await getCandidateAppCv(
        new Request(`http://localhost:3000/api/candidate/applications/${app!.id}/cv`, {
          headers: candidate.headers,
        }),
        { params: Promise.resolve({ applicationId: app!.id }) }
      );
      expect(candAppRes.status).toBe(200);
      expect(candAppRes.headers.get("content-security-policy")).toBe(PDF_INLINE_CSP_HEADER);
      expect(candAppRes.headers.get("x-frame-options")).toBe("SAMEORIGIN");

      // Route 3: /api/candidate/cvs/[cvId]/file (local ?download=1 + Supabase redirect ?download=1)
      const localDownloadRes = await getCandidateCvFile(
        new NextRequest(`http://localhost:3000/api/candidate/cvs/${cvId}/file?download=1`, {
          headers: candidate.headers,
        }),
        { params: Promise.resolve({ cvId }) }
      );
      expect(localDownloadRes.status).toBe(200);
      expect(localDownloadRes.headers.get("content-security-policy")).toBe(PDF_INLINE_CSP_HEADER);
      expect(localDownloadRes.headers.get("x-frame-options")).toBe("SAMEORIGIN");
      expect(localDownloadRes.headers.get("content-disposition")).toContain("attachment;");

      vi.spyOn(storageModule, "createSignedPrivateUrl").mockResolvedValueOnce({
        mode: "supabase",
        url: "https://example.supabase.co/storage/v1/object/sign/private-cvs/test.pdf?token=abc",
      });
      const supaDownloadRes = await getCandidateCvFile(
        new NextRequest(`http://localhost:3000/api/candidate/cvs/${cvId}/file?download=1`, {
          headers: candidate.headers,
        }),
        { params: Promise.resolve({ cvId }) }
      );
      expect(supaDownloadRes.status).toBe(307);
      expect(supaDownloadRes.headers.get("content-security-policy")).toBe(PDF_INLINE_CSP_HEADER);
      expect(supaDownloadRes.headers.get("x-frame-options")).toBe("SAMEORIGIN");
      const redirectLocation = supaDownloadRes.headers.get("location") ?? "";
      expect(new URL(redirectLocation).searchParams.get("download")).toBe("nguyen-cv.pdf");

      // Route 4: /api/storage/signed
      const signed = await storageModule.createSignedPrivateUrl(cvKey, 120);
      const signedRes = await getSignedStorageFile(
        new NextRequest(new URL(signed.url, "http://localhost:3000"))
      );
      expect(signedRes.status).toBe(200);
      expect(signedRes.headers.get("content-security-policy")).toBe(PDF_INLINE_CSP_HEADER);
      expect(signedRes.headers.get("x-frame-options")).toBe("SAMEORIGIN");
    });

    it("enforces Origin / sec-fetch-site guard and opt-in allowAiOcr PDPL consent on POST /api/candidate/cvs", async () => {
      const candidate = await signUpTestUser("cvs-origin", "Origin Guard Candidate");
      const allowedOrigin = new URL(getServerEnv().APP_URL).origin;

      // 1. Mismatched Origin -> 403 INVALID_ORIGIN
      const badOriginForm = new FormData();
      badOriginForm.append(
        "file",
        new File([new Uint8Array(SCANNED_EMPTY_PDF)], "scan.pdf", { type: "application/pdf" })
      );
      const badOriginRes = await uploadCandidateCvRoute(
        new NextRequest("http://localhost:3000/api/candidate/cvs", {
          method: "POST",
          headers: {
            cookie: candidate.cookieHeader,
            origin: "https://evil.attacker.example",
          },
          body: badOriginForm,
        })
      );
      expect(badOriginRes.status).toBe(403);
      expect(((await badOriginRes.json()) as { code: string }).code).toBe("INVALID_ORIGIN");

      // 2. Missing Origin + sec-fetch-site: cross-site -> 403 INVALID_ORIGIN
      const crossSiteForm = new FormData();
      crossSiteForm.append(
        "file",
        new File([new Uint8Array(SCANNED_EMPTY_PDF)], "scan.pdf", { type: "application/pdf" })
      );
      const crossSiteRes = await uploadCandidateCvRoute(
        new NextRequest("http://localhost:3000/api/candidate/cvs", {
          method: "POST",
          headers: {
            cookie: candidate.cookieHeader,
            "sec-fetch-site": "cross-site",
          },
          body: crossSiteForm,
        })
      );
      expect(crossSiteRes.status).toBe(403);
      expect(((await crossSiteRes.json()) as { code: string }).code).toBe("INVALID_ORIGIN");

      // 3. Matching Origin, allowAiOcr omitted (default false) -> ocrSkippedRequiresConsent: true, 0 consent rows
      const noOcrForm = new FormData();
      noOcrForm.append(
        "file",
        new File([new Uint8Array(SCANNED_EMPTY_PDF)], "scan-no-ocr.pdf", {
          type: "application/pdf",
        })
      );
      const noOcrRes = await uploadCandidateCvRoute(
        new NextRequest("http://localhost:3000/api/candidate/cvs", {
          method: "POST",
          headers: {
            cookie: candidate.cookieHeader,
            origin: allowedOrigin,
          },
          body: noOcrForm,
        })
      );
      expect(noOcrRes.status).toBe(201);
      const noOcrJson = (await noOcrRes.json()) as {
        ocrSkippedRequiresConsent: boolean;
      };
      expect(noOcrJson.ocrSkippedRequiresConsent).toBe(true);

      const consentsBefore = await db
        .select()
        .from(dataConsentLogs)
        .where(
          and(
            eq(dataConsentLogs.userId, candidate.user.id),
            eq(dataConsentLogs.consentType, "ai_cv_processing")
          )
        );
      expect(consentsBefore).toHaveLength(0);

      // 4a. Matching Origin, allowAiOcr=true WITHOUT Gemini OCR actually running (no key) -> 0 consent rows (no spurious global consent)
      const optInNoKeyForm = new FormData();
      optInNoKeyForm.append(
        "file",
        new File([new Uint8Array(SCANNED_EMPTY_PDF)], "scan-no-key.pdf", {
          type: "application/pdf",
        })
      );
      optInNoKeyForm.append("allowAiOcr", "true");
      const optInNoKeyRes = await uploadCandidateCvRoute(
        new NextRequest("http://localhost:3000/api/candidate/cvs", {
          method: "POST",
          headers: {
            cookie: candidate.cookieHeader,
            origin: allowedOrigin,
            "x-forwarded-for": "203.0.113.55",
            "user-agent": "Vitest-OCR-NoKey/1.0",
          },
          body: optInNoKeyForm,
        })
      );
      expect(optInNoKeyRes.status).toBe(201);
      const optInNoKeyJson = (await optInNoKeyRes.json()) as {
        cv: { usedOcr: boolean };
        ocrSkippedRequiresConsent: boolean;
      };
      expect(optInNoKeyJson.cv.usedOcr).toBe(false);
      expect(optInNoKeyJson.ocrSkippedRequiresConsent).toBe(false);

      const consentsWithoutOcr = await db
        .select()
        .from(dataConsentLogs)
        .where(
          and(
            eq(dataConsentLogs.userId, candidate.user.id),
            eq(dataConsentLogs.consentType, "ai_cv_processing")
          )
        );
      expect(consentsWithoutOcr).toHaveLength(0);

      // 4b. Matching Origin, allowAiOcr=true WITH Gemini Vision OCR actually executing -> logs ai_cv_processing consent
      process.env.GEMINI_API_KEY = "test-ocr-key-for-rt4";
      const ocrCreateMock = vi.fn().mockResolvedValue({
        output_text:
          "Nguyễn Minh Anh — Senior Fullstack Engineer — TypeScript, Next.js, PostgreSQL, Docker (5 năm kinh nghiệm).",
      });
      vi.spyOn(geminiModule, "createBoundedGeminiClient").mockReturnValue({
        interactions: { create: ocrCreateMock },
      } as unknown as ReturnType<typeof geminiModule.createBoundedGeminiClient>);

      try {
        const optInForm = new FormData();
        optInForm.append(
          "file",
          new File([new Uint8Array(SCANNED_EMPTY_PDF)], "scan-with-ocr.pdf", {
            type: "application/pdf",
          })
        );
        optInForm.append("allowAiOcr", "true");
        const optInRes = await uploadCandidateCvRoute(
          new NextRequest("http://localhost:3000/api/candidate/cvs", {
            method: "POST",
            headers: {
              cookie: candidate.cookieHeader,
              origin: allowedOrigin,
              "x-forwarded-for": "203.0.113.55",
              "user-agent": "Vitest-OCR-OptIn/1.0",
            },
            body: optInForm,
          })
        );
        expect(optInRes.status).toBe(201);
        const optInJson = (await optInRes.json()) as {
          cv: { usedOcr: boolean };
          ocrSkippedRequiresConsent: boolean;
        };
        expect(optInJson.cv.usedOcr).toBe(true);
        expect(optInJson.ocrSkippedRequiresConsent).toBe(false);
        expect(ocrCreateMock).toHaveBeenCalledTimes(1);

        const consentsAfter = await db
          .select()
          .from(dataConsentLogs)
          .where(
            and(
              eq(dataConsentLogs.userId, candidate.user.id),
              eq(dataConsentLogs.consentType, "ai_cv_processing")
            )
          );
        expect(consentsAfter).toHaveLength(1);
        expect(consentsAfter[0]?.granted).toBe(true);
        expect(consentsAfter[0]?.policyVersion).toBe(PDPL_POLICY_VERSION);
        expect(consentsAfter[0]?.ipHash).toMatch(/^[a-f0-9]{64}$/);
        expect(consentsAfter[0]?.userAgent).toBe("Vitest-OCR-OptIn/1.0");
      } finally {
        delete process.env.GEMINI_API_KEY;
      }
    });
  });
});
