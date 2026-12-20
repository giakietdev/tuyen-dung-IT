// @vitest-environment node
import crypto from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ currentHeaders: new Headers() }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => hoisted.currentHeaders) }));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import { POST as authPost } from "@/app/api/auth/[...all]/route";
import { closeDb, db } from "@/db";
import {
  applications,
  auditLogs,
  jobPipelineStages,
  jobs,
  members,
  organizations,
  reportsFeedbacks,
  users,
} from "@/db/schema";
import {
  createSkillAction,
  submitContactFeedbackAction,
} from "@/features/admin/ops-actions";
import { submitDirectApplicationAction } from "@/features/applications/actions";
import { listWorkspaceAtsJobsAction } from "@/features/ats/applicants/actions";
import { sendWorkspaceApplicationMessageAction } from "@/features/ats/messages/actions";
import { sendOfferAction } from "@/features/ats/offers/actions";
import { createCustomPipelineStageAction } from "@/features/ats/pipeline/actions";
import { createAvailabilitySlotAction } from "@/features/ats/scheduling/actions";
import { deleteCandidateAccountAction } from "@/features/candidate/privacy/account-actions";
import { DELETE_ACCOUNT_CONFIRMATION_PHRASE } from "@/features/candidate/privacy/account-ops";
import { reportJobAction } from "@/features/jobs/actions";
import { auth } from "@/lib/auth";
import * as rateLimitModule from "@/lib/rate-limit";

const TEST_RUN_ID = crypto.randomUUID().slice(0, 8);
const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];
const createdReportIds: string[] = [];

type UntypedServerAction = (...args: unknown[]) => Promise<unknown>;

function extractCookieHeader(response: Response): string {
  const setCookies = response.headers.getSetCookie();
  return setCookies.map((cookie) => cookie.split(";")[0] ?? "").join("; ");
}

async function signUpUser(tag: string) {
  const email = `rt-hard-${TEST_RUN_ID}-${tag}@vnitjobs.me`;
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
        name: `RT Hardening ${tag}`,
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
    headers: new Headers({
      cookie: cookieHeader,
      "x-vercel-forwarded-for": `198.51.100.${(createdUserIds.length % 200) + 1}`,
      "user-agent": "RTHardeningTest/1.0",
    }),
  };
}

async function createTestOrgAndJob(recruiterUserId: string, tag: string) {
  const [org] = await db
    .insert(organizations)
    .values({
      name: `RT Org ${TEST_RUN_ID} ${tag}`,
      slug: `rt-org-${TEST_RUN_ID}-${tag}`,
      citySlug: "ho-chi-minh",
      verificationStatus: "verified",
    })
    .returning();

  if (!org) {
    throw new Error("Failed to create test org");
  }
  createdOrgIds.push(org.id);

  await db.insert(members).values({
    organizationId: org.id,
    userId: recruiterUserId,
    role: "recruiter",
  });

  const [job] = await db
    .insert(jobs)
    .values({
      organizationId: org.id,
      createdByUserId: recruiterUserId,
      title: `RT Security Engineer ${TEST_RUN_ID}`,
      slug: `rt-job-${TEST_RUN_ID}-${tag}`,
      level: "senior",
      workingForm: "remote",
      citySlug: "ho-chi-minh",
      descriptionHtml: "<p>Hardening Server Actions</p>",
      headcount: 2,
      hiredCount: 0,
      status: "published",
      publishedAt: new Date(),
      firstPublishedAt: new Date(),
      deadlineAt: new Date("2029-12-31T00:00:00Z"),
    })
    .returning();

  if (!job) {
    throw new Error("Failed to create test job");
  }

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

  return { org, job, appliedStage: appliedStage! };
}

beforeEach(() => {
  vi.restoreAllMocks();
  hoisted.currentHeaders = new Headers();
  rateLimitModule.resetInMemoryRateLimitStore();
});

afterAll(async () => {
  try {
    if (createdReportIds.length > 0) {
      await db
        .delete(reportsFeedbacks)
        .where(inArray(reportsFeedbacks.id, createdReportIds));
    }
    if (createdOrgIds.length > 0) {
      await db.delete(auditLogs).where(inArray(auditLogs.organizationId, createdOrgIds));
      await db.delete(organizations).where(inArray(organizations.id, createdOrgIds));
    }
    if (createdUserIds.length > 0) {
      await db.delete(auditLogs).where(inArray(auditLogs.actorUserId, createdUserIds));
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
  } finally {
    await closeDb();
  }
});

describe("Red Team Remediation — Server Actions Hardening (P1-01 & P1-06)", () => {
  it("ignores spoofed { headers, skipRateLimit, clientKey } extra args across auth-protected Server Actions", async () => {
    const admin = await signUpUser("admin");
    await db
      .update(users)
      .set({ platformRole: "admin", twoFactorEnabled: true })
      .where(eq(users.id, admin.user.id));

    const recruiter = await signUpUser("recruiter");
    const regular = await signUpUser("regular");
    const { org, job, appliedStage } = await createTestOrgAndJob(recruiter.user.id, "auth");

    const [app] = await db
      .insert(applications)
      .values({
        jobId: job.id,
        organizationId: org.id,
        candidateUserId: regular.user.id,
        currentStageId: appliedStage.id,
        lifecycleState: "active",
      })
      .returning();

    // 1. Unauthenticated caller trying to inject forged admin/recruiter/user headers via extra arg
    hoisted.currentHeaders = new Headers();

    const adminRes = (await (createSkillAction as UntypedServerAction)(
      {
        name: `Spoofed Skill ${TEST_RUN_ID}`,
        canonicalSlug: `spoofed-skill-${TEST_RUN_ID}`,
        category: "other",
      },
      { headers: admin.headers, skipRateLimit: true, clientKey: "spoof" }
    )) as { ok: boolean; statusCode?: number; code?: string };
    expect(adminRes).toMatchObject({ ok: false, statusCode: 401, code: "UNAUTHORIZED" });

    const atsJobsRes = (await (listWorkspaceAtsJobsAction as UntypedServerAction)(org.slug, {
      headers: recruiter.headers,
    })) as { ok: boolean; statusCode?: number; code?: string };
    expect(atsJobsRes).toMatchObject({ ok: false, statusCode: 401, code: "UNAUTHORIZED" });

    const pipelineRes = (await (createCustomPipelineStageAction as UntypedServerAction)(
      org.slug,
      { jobId: job.id, name: "Spoof Stage", stageType: "interview" },
      { headers: recruiter.headers }
    )) as { ok: boolean; statusCode?: number; code?: string };
    expect(pipelineRes).toMatchObject({ ok: false, statusCode: 401, code: "UNAUTHORIZED" });

    const msgRes = (await (sendWorkspaceApplicationMessageAction as UntypedServerAction)(
      org.slug,
      { applicationId: app!.id, contentPlain: "Spoofed message" },
      { headers: recruiter.headers }
    )) as { ok: boolean; statusCode?: number; code?: string };
    expect(msgRes).toMatchObject({ ok: false, statusCode: 401, code: "UNAUTHORIZED" });

    const offerRes = (await (sendOfferAction as UntypedServerAction)(
      org.slug,
      {
        applicationId: app!.id,
        salaryAmount: 50_000_000,
        salaryCurrency: "VND",
        salaryType: "gross",
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      },
      { headers: recruiter.headers }
    )) as { ok: boolean; statusCode?: number; code?: string };
    expect(offerRes).toMatchObject({ ok: false, statusCode: 401, code: "UNAUTHORIZED" });

    const startAt = new Date(Date.now() + 48 * 60 * 60 * 1000);
    const endAt = new Date(startAt.getTime() + 60 * 60 * 1000);
    const slotRes = (await (createAvailabilitySlotAction as UntypedServerAction)(
      org.slug,
      { startAt: startAt.toISOString(), endAt: endAt.toISOString() },
      { headers: recruiter.headers }
    )) as { ok: boolean; statusCode?: number; code?: string };
    expect(slotRes).toMatchObject({ ok: false, statusCode: 401, code: "UNAUTHORIZED" });

    const applyRes = (await (submitDirectApplicationAction as UntypedServerAction)(
      {
        jobId: job.id,
        cvId: crypto.randomUUID(),
        pdplConsent: true,
        cvRetentionConsent: false,
        screeningAnswers: {},
      },
      { headers: regular.headers, skipRateLimit: true }
    )) as { ok: boolean; statusCode?: number; code?: string };
    expect(applyRes).toMatchObject({ ok: false, statusCode: 401, code: "UNAUTHORIZED" });

    const deleteRes = (await (deleteCandidateAccountAction as UntypedServerAction)(
      { confirmationPhrase: DELETE_ACCOUNT_CONFIRMATION_PHRASE },
      { headers: regular.headers }
    )) as { ok: boolean; statusCode?: number; code?: string };
    expect(deleteRes).toMatchObject({ ok: false, statusCode: 401, code: "UNAUTHORIZED" });

    // 2. Authenticated regular user trying to escalate to admin by passing admin.headers as extra arg
    hoisted.currentHeaders = regular.headers;
    const escalatedRes = (await (createSkillAction as UntypedServerAction)(
      {
        name: `Escalated Skill ${TEST_RUN_ID}`,
        canonicalSlug: `escalated-skill-${TEST_RUN_ID}`,
        category: "other",
      },
      { headers: admin.headers }
    )) as { ok: boolean; statusCode?: number; code?: string };
    expect(escalatedRes).toMatchObject({ ok: false, statusCode: 403, code: "FORBIDDEN" });
  });

  it("enforces real IP rate-limiting on submitContactFeedbackAction and prefers x-vercel-forwarded-for while ignoring spoofed clientKey/headers args", async () => {
    const fixedVercelIp = `198.51.100.210`;
    hoisted.currentHeaders = new Headers({
      "x-vercel-forwarded-for": `${fixedVercelIp}, 10.0.0.1`,
      "x-forwarded-for": "203.0.113.10",
    });

    // contact_feedback bucket allows 5 requests per hour per IP
    for (let i = 0; i < 5; i += 1) {
      const res = (await (submitContactFeedbackAction as UntypedServerAction)(
        {
          type: "bug_report",
          descriptionPlain: `Kiểm tra giới hạn tần suất phản hồi lần thứ ${i + 1} (${TEST_RUN_ID}).`,
          reporterEmail: `guest-rl-${i}-${TEST_RUN_ID}@example.com`,
        },
        {
          clientKey: `spoof-key-${i}`,
          skipRateLimit: true,
          headers: new Headers({
            "x-vercel-forwarded-for": `192.0.2.${i + 1}`,
          }),
        }
      )) as { ok: true; reportId: string } | { ok: false; code: string; statusCode: number };

      expect(res.ok).toBe(true);
      if (res.ok) {
        createdReportIds.push(res.reportId);
      }
    }

    // 6th call from same x-vercel-forwarded-for MUST be rate-limited even with rotated spoofed clientKey & forged headers
    const sixthRes = (await (submitContactFeedbackAction as UntypedServerAction)(
      {
        type: "bug_report",
        descriptionPlain: `Phản hồi vượt ngưỡng lần thứ 6 (${TEST_RUN_ID}).`,
        reporterEmail: `guest-rl-6-${TEST_RUN_ID}@example.com`,
      },
      {
        clientKey: "spoof-bypass-6",
        skipRateLimit: true,
        headers: new Headers({ "x-vercel-forwarded-for": "192.0.2.99" }),
      }
    )) as { ok: boolean; code?: string; statusCode?: number };
    expect(sixthRes).toMatchObject({ ok: false, code: "RATE_LIMITED", statusCode: 429 });

    // Rotating x-forwarded-for while keeping x-vercel-forwarded-for MUST STILL hit the same rate-limit bucket
    hoisted.currentHeaders = new Headers({
      "x-vercel-forwarded-for": fixedVercelIp,
      "x-forwarded-for": "203.0.113.99",
    });
    const spoofedXffRes = await submitContactFeedbackAction({
      type: "bug_report",
      descriptionPlain: `Thử vượt qua bằng x-forwarded-for (${TEST_RUN_ID}).`,
      reporterEmail: `guest-rl-7-${TEST_RUN_ID}@example.com`,
    });
    expect(spoofedXffRes).toMatchObject({ ok: false, code: "RATE_LIMITED", statusCode: 429 });

    // A genuinely different x-vercel-forwarded-for gets a fresh bucket
    hoisted.currentHeaders = new Headers({
      "x-vercel-forwarded-for": "198.51.100.211",
    });
    const otherIpRes = await submitContactFeedbackAction({
      type: "bug_report",
      descriptionPlain: `Phản hồi hợp lệ từ IP thực khác (${TEST_RUN_ID}).`,
      reporterEmail: `guest-rl-8-${TEST_RUN_ID}@example.com`,
    });
    expect(otherIpRes.ok).toBe(true);
    if (otherIpRes.ok) {
      createdReportIds.push(otherIpRes.reportId);
    }
  });

  it("derives reportJobAction rate-limit key strictly from real headers (x-vercel-forwarded-for priority) and ignores spoofed args", async () => {
    const recruiter = await signUpUser("report-owner");
    const { job } = await createTestOrgAndJob(recruiter.user.id, "report");

    const checkRateLimitSpy = vi.spyOn(rateLimitModule, "checkRateLimit");

    hoisted.currentHeaders = new Headers({
      "x-vercel-forwarded-for": "198.51.100.88, 10.1.1.1",
      "x-forwarded-for": "203.0.113.2",
      "x-real-ip": "203.0.113.3",
    });

    const allowedRes = (await (reportJobAction as UntypedServerAction)(
      {
        jobId: job.id,
        type: "scam_job",
        description: "Tin tuyển dụng có dấu hiệu thu phí bất thường khi phỏng vấn.",
        reporterEmail: `reporter-${TEST_RUN_ID}@example.com`,
      },
      {
        clientKey: "spoofed-client-key",
        skipRateLimit: true,
        headers: new Headers({ "x-vercel-forwarded-for": "192.0.2.50" }),
      }
    )) as { ok: true; reportId: string } | { ok: false; error: string };

    expect(allowedRes.ok).toBe(true);
    if (allowedRes.ok) {
      createdReportIds.push(allowedRes.reportId);
    }
    expect(checkRateLimitSpy).toHaveBeenCalledWith("job_report", "report-job:guest:198.51.100.88");

    // Duplicate open report for the same job + reporterEmail MUST be rejected (Hardening #3)
    const duplicateRes = (await (reportJobAction as UntypedServerAction)({
      jobId: job.id,
      type: "scam_job",
      description: "Gửi lại báo cáo trùng lặp trong khi báo cáo trước vẫn đang mở.",
      reporterEmail: `REPORTER-${TEST_RUN_ID}@EXAMPLE.COM`,
    })) as { ok: boolean; error?: string };
    expect(duplicateRes.ok).toBe(false);

    // Non-job report types MUST be rejected by JOB_REPORT_TYPES enum lock (Hardening #3)
    for (const forbiddenType of ["review_violation", "wrong_company_location", "abuse_message"]) {
      const invalidTypeRes = (await (reportJobAction as UntypedServerAction)({
        jobId: job.id,
        type: forbiddenType,
        description: "Thử tiêm phân loại báo cáo không thuộc JOB_REPORT_TYPES.",
        reporterEmail: `enum-lock-${forbiddenType}-${TEST_RUN_ID}@example.com`,
      })) as { ok: boolean; error?: string };
      expect(invalidTypeRes.ok).toBe(false);
    }

    // When rate limiter denies, spoofed skipRateLimit/clientKey args MUST NOT bypass it
    checkRateLimitSpy.mockResolvedValueOnce({
      allowed: false,
      remaining: 0,
      resetAt: Date.now() + 60_000,
    });

    const deniedRes = (await (reportJobAction as UntypedServerAction)(
      {
        jobId: job.id,
        type: "scam_job",
        description: "Thử gửi báo cáo khi đã vượt giới hạn tốc độ của hệ thống.",
        reporterEmail: `reporter2-${TEST_RUN_ID}@example.com`,
      },
      {
        clientKey: "spoofed-bypass",
        skipRateLimit: true,
        headers: new Headers({ "x-vercel-forwarded-for": "192.0.2.51" }),
      }
    )) as { ok: boolean; error?: string };
    expect(deniedRes.ok).toBe(false);
  });

  it("calls auth.api.signOut after deleteCandidateAccountAction succeeds and tolerates signOut errors cleanly (P1-06)", async () => {
    const userA = await signUpUser("del-signout-ok");
    const signOutSpy = vi
      .spyOn(auth.api, "signOut")
      .mockResolvedValueOnce({ success: true } as never);

    hoisted.currentHeaders = userA.headers;
    const resA = await deleteCandidateAccountAction({
      confirmationPhrase: DELETE_ACCOUNT_CONFIRMATION_PHRASE,
    });
    expect(resA.ok).toBe(true);
    expect(signOutSpy).toHaveBeenCalledTimes(1);
    expect(signOutSpy).toHaveBeenCalledWith({ headers: userA.headers });

    // Even if auth.api.signOut throws (e.g. non-cookie runtime), deletion response still succeeds cleanly
    const userB = await signUpUser("del-signout-throw");
    signOutSpy.mockRejectedValueOnce(new Error("Cookies store unavailable"));

    hoisted.currentHeaders = userB.headers;
    const resB = await deleteCandidateAccountAction({
      confirmationPhrase: DELETE_ACCOUNT_CONFIRMATION_PHRASE,
    });
    expect(resB.ok).toBe(true);
    expect(signOutSpy).toHaveBeenCalledTimes(2);
    expect(signOutSpy).toHaveBeenLastCalledWith({ headers: userB.headers });
  });
});
