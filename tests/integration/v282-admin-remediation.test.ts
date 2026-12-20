// @vitest-environment node
import crypto from "node:crypto";
import { eq, inArray } from "drizzle-orm";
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
    sendEmail: vi.fn(async (input: { to: string; subject: string; html: string; text?: string }) => {
      hoisted.sentEmails.push(input);
      return { delivered: true, mode: "dev-log" as const };
    }),
  };
});

import { POST as authPost } from "@/app/api/auth/[...all]/route";
import { GET as getInterviewIcs } from "@/app/api/interviews/[roundId]/ics/route";
import { closeDb, db } from "@/db";
import {
  applications,
  auditLogs,
  candidateCvs,
  candidateProfiles,
  companyReviews,
  interviewRounds,
  interviewSlotOptions,
  jobPipelineStages,
  jobs,
  jobSkills,
  members,
  offers,
  organizations,
  reportsFeedbacks,
  skills,
  talentInvites,
  users,
} from "@/db/schema";
import {
  adminHideJob,
  adminRestoreJob,
  approveJobModeration,
  rejectOrganization,
  suspendOrganization,
  unbanOrganization,
} from "@/features/admin/moderation";
import { submitContactFeedbackAction } from "@/features/admin/ops-actions";
import { mergeSkills, queryAuditLogs, updateSkill } from "@/features/admin/ops-service";
import { moderateReview } from "@/features/admin/reviews-service";
import { handleMcpJsonRpcPayload } from "@/features/agent-readiness/mcp-service";
import { executeGetJobDetailsTool } from "@/features/ai/copilot";
import { generateCandidateInterviewPrep } from "@/features/ai/interview-prep";
import { swapApplicationCv, withdrawApplication } from "@/features/applications/service";
import { sendCandidateApplicationMessage } from "@/features/ats/messages/service";
import { respondToOffer } from "@/features/ats/offers/service";
import {
  processInterviewRemindersAndExpiries,
  requestRescheduleInterviewRound,
  selectInterviewSlotOption,
} from "@/features/ats/scheduling/service";
import { requireOrgMember } from "@/features/auth/guards";
import { reportWrongCompanyLocationAction } from "@/features/companies/actions";
import { getPublicJobBySlug, getSkillBySlug, searchPublicJobs } from "@/features/jobs/queries";
import { searchAnonymizedTalentPool } from "@/features/talent-pool/queries";
import { acceptTalentInvite } from "@/features/talent-pool/service";
import { publishWorkspaceJob, updateWorkspaceJob } from "@/features/workspace/jobs/service";
import { resetInMemoryRateLimitStore } from "@/lib/rate-limit";

const TEST_RUN_ID = crypto.randomUUID().slice(0, 8);
const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];
const createdSkillIds: string[] = [];
const createdReportIds: string[] = [];

function extractCookieHeader(response: Response): string {
  const setCookies = response.headers.getSetCookie();
  return setCookies.map((cookie) => cookie.split(";")[0] ?? "").join("; ");
}

async function signUpUser(tag: string) {
  const email = `v282-${TEST_RUN_ID}-${tag}@vnitjobs.me`;
  const password = `StrongPass!${TEST_RUN_ID}82`;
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
        name: `V282 User ${tag}`,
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
      "x-vercel-forwarded-for": `203.0.113.${(createdUserIds.length % 200) + 1}`,
      "user-agent": `V282IntegrationTest/${tag}`,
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
      name: `V282 Org ${TEST_RUN_ID} ${tag}`,
      slug: `v282-org-${TEST_RUN_ID}-${tag}`,
      citySlug: "ho-chi-minh",
      verificationStatus: "verified",
      verifiedAt: new Date("2026-01-10T00:00:00Z"),
      ...overrides,
    })
    .returning();
  if (!org) {
    throw new Error(`Failed to create org ${tag}`);
  }
  createdOrgIds.push(org.id);
  return org;
}

async function createTestJobWithStages(
  organizationId: string,
  tag: string,
  overrides: Partial<typeof jobs.$inferInsert> = {}
) {
  const [job] = await db
    .insert(jobs)
    .values({
      organizationId,
      title: `Senior TypeScript Engineer ${TEST_RUN_ID} ${tag}`,
      slug: `v282-job-${TEST_RUN_ID}-${tag}`,
      level: "senior",
      workingForm: "hybrid",
      citySlug: "ho-chi-minh",
      address: "Quận 1, TP. Hồ Chí Minh",
      salaryCurrency: "VND",
      salaryType: "gross",
      salaryMin: 45_000_000,
      salaryMax: 65_000_000,
      descriptionHtml: "<p>Xây dựng hệ thống backend chịu tải cao với TypeScript và PostgreSQL.</p>",
      benefits: ["Thưởng tháng 13", "Bảo hiểm sức khỏe"],
      headcount: 2,
      hiredCount: 0,
      status: "published",
      pausedByEmployer: false,
      publishedAt: new Date("2026-06-01T08:00:00Z"),
      firstPublishedAt: new Date("2026-06-01T08:00:00Z"),
      deadlineAt: new Date("2029-12-31T00:00:00Z"),
      ...overrides,
    })
    .returning();

  if (!job) {
    throw new Error(`Failed to create job ${tag}`);
  }

  const stageRows = await db
    .insert(jobPipelineStages)
    .values([
      { jobId: job.id, name: "Đã nộp", stageType: "applied", sortOrder: 0, isSystemLocked: true },
      {
        jobId: job.id,
        name: "Phỏng vấn",
        stageType: "interview",
        sortOrder: 1,
        isSystemLocked: false,
      },
      { jobId: job.id, name: "Offer", stageType: "offer", sortOrder: 2, isSystemLocked: false },
      { jobId: job.id, name: "Đã tuyển", stageType: "hired", sortOrder: 3, isSystemLocked: true },
      {
        jobId: job.id,
        name: "Đã rút",
        stageType: "withdrawn",
        sortOrder: 4,
        isSystemLocked: true,
      },
    ])
    .returning();

  const stagesByType = new Map(stageRows.map((row) => [row.stageType, row]));
  return { job, stagesByType };
}

beforeEach(() => {
  hoisted.currentHeaders = new Headers();
  hoisted.revalidatedPaths = [];
  hoisted.sentEmails = [];
  resetInMemoryRateLimitStore();
});

afterAll(async () => {
  if (createdReportIds.length > 0) {
    await db.delete(reportsFeedbacks).where(inArray(reportsFeedbacks.id, createdReportIds));
  }
  if (createdOrgIds.length > 0) {
    await db.delete(auditLogs).where(inArray(auditLogs.organizationId, createdOrgIds));
    await db.delete(organizations).where(inArray(organizations.id, createdOrgIds));
  }
  if (createdSkillIds.length > 0) {
    await db.delete(skills).where(inArray(skills.id, createdSkillIds));
  }
  if (createdUserIds.length > 0) {
    await db.delete(auditLogs).where(inArray(auditLogs.actorUserId, createdUserIds));
    await db.delete(users).where(inArray(users.id, createdUserIds));
  }
  await closeDb();
});

describe("v2.8.2 Admin Full Audit Remediation (Real PostgreSQL)", () => {
  it("P0-01: adminHideJob blocks getPublicJobBySlug, Copilot, and MCP get_job_details while employer-paused stays visible", async () => {
    const admin = await signUpUser("p001-admin");
    const org = await createTestOrg("p001");
    const { job: adminHiddenJob } = await createTestJobWithStages(org.id, "p001-hidden");
    const { job: employerPausedJob } = await createTestJobWithStages(org.id, "p001-emp-paused", {
      status: "paused",
      pausedByEmployer: true,
    });

    const hideRes = await adminHideJob({
      actorUserId: admin.user.id,
      jobId: adminHiddenJob.id,
      reason: "Nội dung tin vi phạm chính sách minh bạch mức lương",
    });
    expect(hideRes.ok).toBe(true);

    const now = new Date("2026-06-15T10:00:00Z");

    // Admin-hidden job must return null on public detail, Copilot, and MCP
    expect(await getPublicJobBySlug(adminHiddenJob.slug, now)).toBeNull();

    const copilotHidden = await executeGetJobDetailsTool({ slug: adminHiddenJob.slug }, now);
    expect(copilotHidden.found).toBe(false);
    expect(copilotHidden.job).toBeNull();

    const mcpHidden = await handleMcpJsonRpcPayload({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "get_job_details", arguments: { slug: adminHiddenJob.slug } },
    });
    expect(mcpHidden.status).toBe(200);
    const mcpHiddenBody = mcpHidden.body as {
      result?: { isError?: boolean; content?: Array<{ text?: string }> };
    };
    expect(mcpHiddenBody.result?.isError).toBe(true);

    // Employer-paused job STILL resolves detail (closed for apply, not hidden by admin)
    const empDetail = await getPublicJobBySlug(employerPausedJob.slug, now);
    expect(empDetail).not.toBeNull();
    expect(empDetail?.id).toBe(employerPausedJob.id);

    const copilotEmp = await executeGetJobDetailsTool({ slug: employerPausedJob.slug }, now);
    expect(copilotEmp.found).toBe(true);
    expect(copilotEmp.job?.slug).toBe(employerPausedJob.slug);
  });

  it("P0-02: unbanOrganization skips reactivation for pending orgs and caps reactivations by freeActiveJobLimit - activeCount for verified orgs", async () => {
    const admin = await signUpUser("p002-admin");

    // Case 1: Never-verified org suspended then unbanned -> restoredStatus = pending, reactivatedJobIds = []
    const unverifiedOrg = await createTestOrg("p002-unverified", {
      verificationStatus: "suspended",
      verifiedAt: null,
      verifiedByUserId: null,
      bannedAt: new Date("2026-06-01T00:00:00Z"),
      banReason: "Đang rà soát giấy phép",
    });
    const { job: unverifiedPausedJob } = await createTestJobWithStages(
      unverifiedOrg.id,
      "p002-unverified-paused",
      { status: "paused", pausedByEmployer: false }
    );

    const unbanPendingRes = await unbanOrganization({
      actorUserId: admin.user.id,
      organizationId: unverifiedOrg.id,
      note: "Mở khóa chờ xác thực",
    });
    expect(unbanPendingRes.ok).toBe(true);
    if (!unbanPendingRes.ok) throw new Error(unbanPendingRes.error);
    expect(unbanPendingRes.verificationStatus).toBe("pending");
    expect(unbanPendingRes.reactivatedJobIds).toEqual([]);

    const [unverifiedJobRow] = await db
      .select({ status: jobs.status })
      .from(jobs)
      .where(eq(jobs.id, unverifiedPausedJob.id));
    expect(unverifiedJobRow?.status).toBe("paused");

    // Case 2: Verified org with freeActiveJobLimit = 2, 1 already active (pending_moderation), 3 admin-paused jobs -> max 1 reactivated
    const cappedOrg = await createTestOrg("p002-capped", {
      verificationStatus: "suspended",
      verifiedAt: new Date("2026-01-01T00:00:00Z"),
      bannedAt: new Date("2026-06-01T00:00:00Z"),
      freeActiveJobLimit: 2,
    });
    await createTestJobWithStages(cappedOrg.id, "p002-active-slot", {
      status: "pending_moderation",
    });
    const { job: paused1 } = await createTestJobWithStages(cappedOrg.id, "p002-p1", {
      status: "paused",
      pausedByEmployer: false,
      publishedAt: new Date("2026-05-03T00:00:00Z"),
    });
    const { job: paused2 } = await createTestJobWithStages(cappedOrg.id, "p002-p2", {
      status: "paused",
      pausedByEmployer: false,
      publishedAt: new Date("2026-05-02T00:00:00Z"),
    });
    const { job: paused3 } = await createTestJobWithStages(cappedOrg.id, "p002-p3", {
      status: "paused",
      pausedByEmployer: false,
      publishedAt: new Date("2026-05-01T00:00:00Z"),
    });

    const unbanVerifiedRes = await unbanOrganization({
      actorUserId: admin.user.id,
      organizationId: cappedOrg.id,
      note: "Đã bổ sung giấy tờ hợp lệ",
    });
    expect(unbanVerifiedRes.ok).toBe(true);
    if (!unbanVerifiedRes.ok) throw new Error(unbanVerifiedRes.error);
    expect(unbanVerifiedRes.verificationStatus).toBe("verified");
    expect(unbanVerifiedRes.reactivatedJobIds).toHaveLength(1);
    expect(unbanVerifiedRes.reactivatedJobIds[0]).toBe(paused1.id);

    const remainingRows = await db
      .select({ id: jobs.id, status: jobs.status })
      .from(jobs)
      .where(inArray(jobs.id, [paused2.id, paused3.id]));
    expect(remainingRows.every((row) => row.status === "paused")).toBe(true);
  });

  it("P1-01: enforces strict state machines on approveJobModeration, rejectOrganization, and adminHideJob", async () => {
    const admin = await signUpUser("p101-admin");
    const verifiedOrg = await createTestOrg("p101-verified", { freeActiveJobLimit: 1 });
    const pendingOrg = await createTestOrg("p101-pending", {
      verificationStatus: "pending",
      verifiedAt: null,
    });
    const suspendedOrg = await createTestOrg("p101-suspended", {
      verificationStatus: "suspended",
      bannedAt: new Date("2026-06-01T00:00:00Z"),
    });

    const { job: draftJob } = await createTestJobWithStages(verifiedOrg.id, "p101-draft", {
      status: "draft",
    });
    const { job: closedJob } = await createTestJobWithStages(verifiedOrg.id, "p101-closed", {
      status: "closed_manual",
    });
    const { job: pendingOrgJob } = await createTestJobWithStages(pendingOrg.id, "p101-pendorg", {
      status: "pending_moderation",
    });
    const { job: validPending } = await createTestJobWithStages(verifiedOrg.id, "p101-valid", {
      status: "pending_moderation",
      moderationReason: "Cần rà soát lần 1",
    });
    const { job: overQuotaPending } = await createTestJobWithStages(
      verifiedOrg.id,
      "p101-overquota",
      { status: "pending_moderation" }
    );

    // approveJobModeration blocks draft, closed_*, unverified org, and over-quota
    const appDraft = await approveJobModeration({ actorUserId: admin.user.id, jobId: draftJob.id });
    expect(appDraft.ok).toBe(false);
    if (!appDraft.ok) expect(appDraft.code).toBe("INVALID_STATUS");

    const appClosed = await approveJobModeration({
      actorUserId: admin.user.id,
      jobId: closedJob.id,
    });
    expect(appClosed.ok).toBe(false);
    if (!appClosed.ok) expect(appClosed.code).toBe("INVALID_STATUS");

    const appUnverified = await approveJobModeration({
      actorUserId: admin.user.id,
      jobId: pendingOrgJob.id,
    });
    expect(appUnverified.ok).toBe(false);
    if (!appUnverified.ok) expect(appUnverified.code).toBe("ORG_NOT_VERIFIED");

    // Over-quota while 2 pending_moderation jobs exist (otherActiveCount = 1 >= freeActiveJobLimit = 1)
    const appOverQuota = await approveJobModeration({
      actorUserId: admin.user.id,
      jobId: overQuotaPending.id,
    });
    expect(appOverQuota.ok).toBe(false);
    if (!appOverQuota.ok) expect(appOverQuota.code).toBe("ACTIVE_JOB_LIMIT_EXCEEDED");

    // Free slot by closing overQuotaPending, then validPending approval succeeds and clears moderationReason
    await db
      .update(jobs)
      .set({ status: "closed_manual" })
      .where(eq(jobs.id, overQuotaPending.id));

    const appValid = await approveJobModeration({
      actorUserId: admin.user.id,
      jobId: validPending.id,
      note: "Ghi chú nội bộ Admin không được lộ ra moderationReason",
    });
    expect(appValid.ok).toBe(true);
    const [approvedJobRow] = await db
      .select({ status: jobs.status, moderationReason: jobs.moderationReason })
      .from(jobs)
      .where(eq(jobs.id, validPending.id));
    expect(approvedJobRow).toEqual({ status: "published", moderationReason: null });

    // adminHideJob blocks draft and closed_*
    const hideDraft = await adminHideJob({
      actorUserId: admin.user.id,
      jobId: draftJob.id,
      reason: "Test guard",
    });
    expect(hideDraft.ok).toBe(false);
    if (!hideDraft.ok) expect(hideDraft.code).toBe("INVALID_STATUS");

    const hideClosed = await adminHideJob({
      actorUserId: admin.user.id,
      jobId: closedJob.id,
      reason: "Test guard",
    });
    expect(hideClosed.ok).toBe(false);
    if (!hideClosed.ok) expect(hideClosed.code).toBe("INVALID_STATUS");

    // rejectOrganization blocks suspended org and auto-pauses published jobs when downgrading verified
    const rejSuspended = await rejectOrganization({
      actorUserId: admin.user.id,
      organizationId: suspendedOrg.id,
      reason: "Không thể từ chối công ty đang bị khóa",
    });
    expect(rejSuspended.ok).toBe(false);
    if (!rejSuspended.ok) expect(rejSuspended.code).toBe("ORG_SUSPENDED");

    const rejVerified = await rejectOrganization({
      actorUserId: admin.user.id,
      organizationId: verifiedOrg.id,
      reason: "Giấy phép kinh doanh hết hạn cần cập nhật",
    });
    expect(rejVerified.ok).toBe(true);

    const [pausedAfterDowngrade] = await db
      .select({ status: jobs.status, pausedByEmployer: jobs.pausedByEmployer })
      .from(jobs)
      .where(eq(jobs.id, validPending.id));
    expect(pausedAfterDowngrade).toEqual({ status: "paused", pausedByEmployer: false });
  });

  it("P1-02 & P2-06d: locks submitContactFeedbackAction schema and blocks banned users on reportWrongCompanyLocationAction", async () => {
    const org = await createTestOrg("p102-org");
    const bannedUser = await signUpUser("p102-banned");
    const healthyUser = await signUpUser("p102-ok");

    await db
      .update(users)
      .set({ bannedAt: new Date("2026-06-01T00:00:00Z") })
      .where(eq(users.id, bannedUser.user.id));

    // Public contact action rejects review_violation
    hoisted.currentHeaders = healthyUser.headers;
    const forgedType = await submitContactFeedbackAction({
      type: "review_violation" as unknown as "bug_report",
      descriptionPlain: "Trying to inject review_violation via public contact form.",
    });
    expect(forgedType.ok).toBe(false);
    if (!forgedType.ok) {
      expect(forgedType.statusCode).toBe(400);
    }

    // Even if runtime caller smuggles targetType/targetId on a valid public type, DB stores null/null
    const smuggledTarget = await submitContactFeedbackAction({
      type: "bug_report",
      descriptionPlain: "Testing that smuggled targetType and targetId are completely ignored.",
      targetType: "review",
      targetId: org.id,
    } as unknown as Parameters<typeof submitContactFeedbackAction>[0]);
    expect(smuggledTarget.ok).toBe(true);
    if (!smuggledTarget.ok) throw new Error(smuggledTarget.error);
    createdReportIds.push(smuggledTarget.reportId);

    const [storedContact] = await db
      .select({ targetType: reportsFeedbacks.targetType, targetId: reportsFeedbacks.targetId })
      .from(reportsFeedbacks)
      .where(eq(reportsFeedbacks.id, smuggledTarget.reportId));
    expect(storedContact).toEqual({ targetType: null, targetId: null });

    // reportWrongCompanyLocationAction rejects signed-in user with bannedAt !== null
    hoisted.currentHeaders = bannedUser.headers;
    const bannedReport = await reportWrongCompanyLocationAction({
      organizationId: org.id,
      description: "Bản đồ ghim sai tòa nhà ở quận 1 TP.HCM.",
    });
    expect(bannedReport.ok).toBe(false);

    // Healthy signed-in user succeeds
    hoisted.currentHeaders = healthyUser.headers;
    const validLocationReport = await reportWrongCompanyLocationAction({
      organizationId: org.id,
      description: "Vị trí trụ sở chính xác nằm ở đường Nguyễn Huệ, Quận 1.",
    });
    expect(validLocationReport.ok).toBe(true);
    if (validLocationReport.ok) {
      createdReportIds.push(validLocationReport.reportId);
    }
  });

  it("P1-03: Soft Freeze blocks all 8 in-flight ATS/Candidate mutations while preserving Offer decline and Application withdraw", async () => {
    const admin = await signUpUser("p103-admin");
    const hr = await signUpUser("p103-hr");
    const candOffer = await signUpUser("p103-cand-offer");
    const candMain = await signUpUser("p103-cand-main");
    const candInvite = await signUpUser("p103-cand-invite");

    const org = await createTestOrg("p103");
    await db.insert(members).values({
      organizationId: org.id,
      userId: hr.user.id,
      role: "owner",
    });

    const { job, stagesByType } = await createTestJobWithStages(org.id, "p103-job", {
      createdByUserId: hr.user.id,
    });

    const appliedStageId = stagesByType.get("applied")!.id;
    const offerStageId = stagesByType.get("offer")!.id;

    // Seed CVs for swapApplicationCv and acceptTalentInvite
    const [cvForSwap] = await db
      .insert(candidateCvs)
      .values({
        candidateUserId: candMain.user.id,
        label: "New CV v2",
        storageKey: `cvs/${candMain.user.id}/v282-swap.pdf`,
        originalFilename: "v282-swap.pdf",
        fileSizeBytes: 1024,
        sha256Hash: "a".repeat(64),
        isDefault: true,
      })
      .returning();

    const [cvForInvite] = await db
      .insert(candidateCvs)
      .values({
        candidateUserId: candInvite.user.id,
        label: "Invite CV",
        storageKey: `cvs/${candInvite.user.id}/v282-invite.pdf`,
        originalFilename: "v282-invite.pdf",
        fileSizeBytes: 1024,
        sha256Hash: "b".repeat(64),
        isDefault: true,
      })
      .returning();

    // Application 1: Offer candidate
    const [appOffer] = await db
      .insert(applications)
      .values({
        jobId: job.id,
        organizationId: org.id,
        candidateUserId: candOffer.user.id,
        currentStageId: offerStageId,
        lifecycleState: "active",
        cvSnapshotStorageKey: `snapshots/${org.id}/${job.id}/offer.pdf`,
        cvSnapshotFilename: "offer.pdf",
        cvSnapshotSha256: "c".repeat(64),
      })
      .returning();

    const now = new Date("2026-07-10T09:00:00.000Z");
    const [pendingOffer] = await db
      .insert(offers)
      .values({
        applicationId: appOffer!.id,
        createdByUserId: hr.user.id,
        salaryAmount: 55_000_000,
        salaryCurrency: "VND",
        salaryType: "gross",
        status: "pending",
        expiresAt: new Date(now.getTime() + 5 * 86_400_000),
      })
      .returning();

    // Application 2: Main candidate (in applied stage, has awaiting_slot_pick round + scheduled round)
    const [appMain] = await db
      .insert(applications)
      .values({
        jobId: job.id,
        organizationId: org.id,
        candidateUserId: candMain.user.id,
        currentStageId: appliedStageId,
        lifecycleState: "active",
        cvSnapshotStorageKey: `snapshots/${org.id}/${job.id}/main.pdf`,
        cvSnapshotFilename: "main.pdf",
        cvSnapshotSha256: "d".repeat(64),
        cvExtractedTextSnapshot: "Senior TypeScript Backend Engineer",
      })
      .returning();

    const [awaitingRound] = await db
      .insert(interviewRounds)
      .values({
        applicationId: appMain!.id,
        roundNumber: 1,
        title: "Technical Interview",
        locationType: "online",
        meetingLink: "https://meet.google.com/v282-test-one",
        status: "awaiting_slot_pick",
        icsUid: `v282-await-${TEST_RUN_ID}@vnitjobs.me`,
        invitationExpiresAt: new Date(now.getTime() + 3 * 86_400_000),
        createdByUserId: hr.user.id,
      })
      .returning();

    const [slotOption] = await db
      .insert(interviewSlotOptions)
      .values({
        interviewRoundId: awaitingRound!.id,
        startAt: new Date(now.getTime() + 48 * 3_600_000),
        endAt: new Date(now.getTime() + 49 * 3_600_000),
      })
      .returning();

    const [scheduledRound] = await db
      .insert(interviewRounds)
      .values({
        applicationId: appMain!.id,
        roundNumber: 2,
        title: "System Design Interview",
        locationType: "online",
        meetingLink: "https://meet.google.com/v282-test-two",
        status: "scheduled",
        scheduledStartAt: new Date(now.getTime() + 24 * 3_600_000),
        scheduledEndAt: new Date(now.getTime() + 25 * 3_600_000),
        icsUid: `v282-sched-${TEST_RUN_ID}@vnitjobs.me`,
        createdByUserId: hr.user.id,
      })
      .returning();

    // Pending Talent Invite for candInvite
    const [pendingInvite] = await db
      .insert(talentInvites)
      .values({
        organizationId: org.id,
        jobId: job.id,
        candidateUserId: candInvite.user.id,
        invitedByUserId: hr.user.id,
        status: "pending",
        messagePlain: "Mời bạn ứng tuyển vị trí Senior TypeScript.",
        expiresAt: new Date(now.getTime() + 10 * 86_400_000),
      })
      .returning();

    // Trigger Soft Freeze via suspendOrganization
    const suspendRes = await suspendOrganization({
      actorUserId: admin.user.id,
      organizationId: org.id,
      reason: "Tạm khóa xác minh phản ánh dấu hiệu gian lận",
      now,
    });
    expect(suspendRes.ok).toBe(true);

    // 1. Offer accept -> 403 OFFER_FROZEN_BY_MODERATION; Offer decline -> SUCCEEDS!
    await expect(
      respondToOffer(
        candOffer.user.id,
        { offerId: pendingOffer!.id, decision: "accept" },
        now
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "OFFER_FROZEN_BY_MODERATION" });

    const declinedOffer = await respondToOffer(
      candOffer.user.id,
      { offerId: pendingOffer!.id, decision: "decline", note: "Chủ động từ chối" },
      now
    );
    expect(declinedOffer.status).toBe("declined");
    expect(declinedOffer.lifecycleState).toBe("offer_declined");

    // 2. selectInterviewSlotOption -> 403 INTERVIEW_FROZEN_BY_MODERATION
    await expect(
      selectInterviewSlotOption(
        candMain.user.id,
        { roundId: awaitingRound!.id, optionId: slotOption!.id },
        { now }
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "INTERVIEW_FROZEN_BY_MODERATION" });

    // 3. requestRescheduleInterviewRound -> 403 INTERVIEW_FROZEN_BY_MODERATION
    await expect(
      requestRescheduleInterviewRound(
        candMain.user.id,
        { roundId: scheduledRound!.id, reason: "Xin dời sang tuần sau" },
        { now }
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "INTERVIEW_FROZEN_BY_MODERATION" });

    // 4. processInterviewRemindersAndExpiries skips frozen scheduledRound (reminder24hSentAt stays null)
    await processInterviewRemindersAndExpiries(now);
    const [roundAfterCron] = await db
      .select({ reminder24hSentAt: interviewRounds.reminder24hSentAt })
      .from(interviewRounds)
      .where(eq(interviewRounds.id, scheduledRound!.id));
    expect(roundAfterCron?.reminder24hSentAt).toBeNull();

    // 5. GET /api/interviews/[roundId]/ics -> 403 INTERVIEW_FROZEN_BY_MODERATION
    const icsRes = await getInterviewIcs(
      new Request(`http://localhost:3000/api/interviews/${scheduledRound!.id}/ics`, {
        headers: candMain.headers,
      }),
      { params: Promise.resolve({ roundId: scheduledRound!.id }) }
    );
    expect(icsRes.status).toBe(403);
    const icsBody = (await icsRes.json()) as { code: string };
    expect(icsBody.code).toBe("INTERVIEW_FROZEN_BY_MODERATION");

    // 6. sendCandidateApplicationMessage -> 403 CHAT_FROZEN_BY_MODERATION
    await expect(
      sendCandidateApplicationMessage(
        candMain.user.id,
        { applicationId: appMain!.id, bodyPlain: "Xin chào HR" },
        now
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "CHAT_FROZEN_BY_MODERATION" });

    // 7. swapApplicationCv -> 403 APPLICATION_FROZEN_BY_MODERATION
    await expect(
      swapApplicationCv(
        candMain.user.id,
        { applicationId: appMain!.id, cvId: cvForSwap!.id },
        { now }
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "APPLICATION_FROZEN_BY_MODERATION" });

    // 8. generateCandidateInterviewPrep -> 403 INTERVIEW_PREP_FROZEN
    await expect(
      generateCandidateInterviewPrep(candMain.user.id, appMain!.id, {}, { now })
    ).rejects.toMatchObject({ statusCode: 403, code: "INTERVIEW_PREP_FROZEN" });

    // 9. acceptTalentInvite -> 403 INVITE_FROZEN_BY_MODERATION
    await expect(
      acceptTalentInvite(
        candInvite.user.id,
        {
          inviteId: pendingInvite!.id,
          cvId: cvForInvite!.id,
          pdplConsent: true,
        },
        { now }
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "INVITE_FROZEN_BY_MODERATION" });

    // Escape Hatch: Candidate withdrawApplication SUCCEEDS even while frozen!
    const withdrawn = await withdrawApplication(
      candMain.user.id,
      { applicationId: appMain!.id, reason: "Không còn nhu cầu ứng tuyển" },
      { now }
    );
    expect(withdrawn.lifecycleState).toBe("withdrawn");
  });

  it("P1-04: suspendOrganization awaits transactional emails to both owner and recruiter", async () => {
    const admin = await signUpUser("p104-admin");
    const owner = await signUpUser("p104-owner");
    const recruiter = await signUpUser("p104-recruiter");
    const org = await createTestOrg("p104");

    await db.insert(members).values([
      { organizationId: org.id, userId: owner.user.id, role: "owner" },
      { organizationId: org.id, userId: recruiter.user.id, role: "recruiter" },
    ]);

    hoisted.sentEmails = [];
    const suspendRes = await suspendOrganization({
      actorUserId: admin.user.id,
      organizationId: org.id,
      reason: "Kiểm tra đồng bộ email cho cả Owner và Recruiter",
    });
    expect(suspendRes.ok).toBe(true);

    const recipients = hoisted.sentEmails.map((m) => m.to);
    expect(recipients).toContain(owner.user.email);
    expect(recipients).toContain(recruiter.user.email);
  });

  it("P1-05: mergeSkills and updateSkill (slug rename) keep searchPublicJobs, getSkillBySlug, and searchAnonymizedTalentPool working via aliases", async () => {
    const admin = await signUpUser("p105-admin");
    const hr = await signUpUser("p105-hr");
    const candidate = await signUpUser("p105-cand");
    const org = await createTestOrg("p105");
    await db.insert(members).values({
      organizationId: org.id,
      userId: hr.user.id,
      role: "owner",
    });

    const sourceSlug = `v282-legacy-k8s-${TEST_RUN_ID}`;
    const targetSlug = `v282-k8s-${TEST_RUN_ID}`;
    const renamedSlug = `v282-kubernetes-${TEST_RUN_ID}`;

    const [sourceSkill] = await db
      .insert(skills)
      .values({
        name: `Legacy K8s ${TEST_RUN_ID}`,
        canonicalSlug: sourceSlug,
        category: "cloud_devops",
        aliases: [`k8s-old-${TEST_RUN_ID}`],
      })
      .returning();
    createdSkillIds.push(sourceSkill!.id);

    const [targetSkill] = await db
      .insert(skills)
      .values({
        name: `K8s Core ${TEST_RUN_ID}`,
        canonicalSlug: targetSlug,
        category: "cloud_devops",
        aliases: [],
      })
      .returning();
    createdSkillIds.push(targetSkill!.id);

    const { job } = await createTestJobWithStages(org.id, "p105-k8s");
    await db.insert(jobSkills).values({
      jobId: job.id,
      skillId: sourceSkill!.id,
      requirementType: "must_have",
    });

    await db.insert(candidateProfiles).values({
      userId: candidate.user.id,
      headline: "Senior DevOps Engineer",
      preferredCitySlug: "ho-chi-minh",
      yearsOfExperience: 5,
      openToWork: true,
      skillsJson: [{ name: `Legacy K8s ${TEST_RUN_ID}`, level: "senior" }],
    });

    // Merge source -> target, then rename target slug -> renamedSlug
    const mergeRes = await mergeSkills({
      actorUserId: admin.user.id,
      sourceSkillId: sourceSkill!.id,
      targetSkillId: targetSkill!.id,
    });
    expect(mergeRes.ok).toBe(true);

    const renameRes = await updateSkill({
      actorUserId: admin.user.id,
      skillId: targetSkill!.id,
      canonicalSlug: renamedSlug,
      name: `Kubernetes Platform ${TEST_RUN_ID}`,
    });
    expect(renameRes.ok).toBe(true);

    // 1. getSkillBySlug resolves both old merged slug AND pre-rename slug to canonical renamedSlug
    const resolvedFromMerged = await getSkillBySlug(sourceSlug);
    expect(resolvedFromMerged?.canonicalSlug).toBe(renamedSlug);

    const resolvedFromOldCanonical = await getSkillBySlug(targetSlug);
    expect(resolvedFromOldCanonical?.canonicalSlug).toBe(renamedSlug);

    // 2. searchPublicJobs matches via old merged alias AND pre-rename slug
    const searchByMerged = await searchPublicJobs({ skills: [sourceSlug], page: 1, pageSize: 20 });
    expect(searchByMerged.items.some((item) => item.id === job.id)).toBe(true);

    const searchByOldTarget = await searchPublicJobs({
      skills: [targetSlug],
      page: 1,
      pageSize: 20,
    });
    expect(searchByOldTarget.items.some((item) => item.id === job.id)).toBe(true);

    // 3. searchAnonymizedTalentPool matches candidate whose profile has legacy skill name when searching by new canonicalSlug
    const hrCtx = await requireOrgMember(org.slug, undefined, { headers: hr.headers });
    const poolResult = await searchAnonymizedTalentPool(hrCtx, {
      skill: renamedSlug,
      page: 1,
      pageSize: 20,
    });
    expect(poolResult.items.some((item) => item.headline === "Senior DevOps Engineer")).toBe(true);
  });

  it("P1-06: blocks updateWorkspaceJob on closed_*, routes admin-hidden HR resubmit to pending_moderation, and re-scans scam on adminRestoreJob", async () => {
    const admin = await signUpUser("p106-admin");
    const hr = await signUpUser("p106-hr");
    const org = await createTestOrg("p106");
    await db.insert(members).values({
      organizationId: org.id,
      userId: hr.user.id,
      role: "owner",
    });
    const hrCtx = await requireOrgMember(org.slug, undefined, { headers: hr.headers });

    const { job: closedJob } = await createTestJobWithStages(org.id, "p106-closed", {
      status: "closed_manual",
    });

    // updateWorkspaceJob rejects closed_* with 409 JOB_CLOSED_READ_ONLY
    await expect(
      updateWorkspaceJob(hrCtx, closedJob.id, { benefits: ["Thưởng Tết"] })
    ).rejects.toMatchObject({ statusCode: 409, code: "JOB_CLOSED_READ_ONLY" });

    // Admin hides a published job -> HR edits & resubmits -> MUST route to pending_moderation
    const { job: hiddenJob } = await createTestJobWithStages(org.id, "p106-hidden", {
      createdByUserId: hr.user.id,
    });
    const hideRes = await adminHideJob({
      actorUserId: admin.user.id,
      jobId: hiddenJob.id,
      reason: "Cần làm rõ mô tả yêu cầu công việc",
    });
    expect(hideRes.ok).toBe(true);

    await updateWorkspaceJob(hrCtx, hiddenJob.id, {
      descriptionHtml:
        "<p>Mô tả công việc minh bạch đã cập nhật đầy đủ công nghệ TypeScript, PostgreSQL và quy trình phỏng vấn.</p>",
    });
    const resubmitRes = await publishWorkspaceJob(hrCtx, hiddenJob.id);
    expect(resubmitRes.status).toBe("pending_moderation");

    // adminRestoreJob re-scans scam if content drifted to deterministic scam trigger
    const { job: scamDriftJob } = await createTestJobWithStages(org.id, "p106-scamdrift", {
      createdByUserId: hr.user.id,
    });
    expect(
      (
        await adminHideJob({
          actorUserId: admin.user.id,
          jobId: scamDriftJob.id,
          reason: "Tạm ẩn kiểm tra",
        })
      ).ok
    ).toBe(true);

    // HR mutates description to contain deterministic scam trigger ("đặt cọc trước 500k")
    await updateWorkspaceJob(hrCtx, scamDriftJob.id, {
      descriptionHtml:
        "<p>Ứng viên cần đóng phí đặt cọc hồ sơ trước 500k để nhận tài liệu làm việc tại nhà.</p>",
    });

    const restoreRes = await adminRestoreJob({
      actorUserId: admin.user.id,
      jobId: scamDriftJob.id,
      skipScamCache: true,
    });
    expect(restoreRes.ok).toBe(false);
    if (!restoreRes.ok) {
      expect(restoreRes.code).toBe("SCAM_FLAGGED_REQUIRES_MODERATION");
    }

    const [routedJob] = await db
      .select({ status: jobs.status })
      .from(jobs)
      .where(eq(jobs.id, scamDriftJob.id));
    expect(routedJob?.status).toBe("pending_moderation");
  });

  it("P2-04 / P2-05 / P2-06c: stores audit ipHash/userAgent, filters by Vietnamese label, syncs skills.jobs_count_cached, and auto-resolves review reports without leaking approve note", async () => {
    const admin = await signUpUser("p204-admin");
    const org = await createTestOrg("p204");

    const [skill] = await db
      .insert(skills)
      .values({
        name: `V282 Rust ${TEST_RUN_ID}`,
        canonicalSlug: `v282-rust-${TEST_RUN_ID}`,
        category: "language",
        jobsCountCached: 0,
      })
      .returning();
    createdSkillIds.push(skill!.id);

    const { job } = await createTestJobWithStages(org.id, "p204-job", {
      status: "pending_moderation",
    });
    await db.insert(jobSkills).values({
      jobId: job.id,
      skillId: skill!.id,
      requirementType: "must_have",
    });

    const sampleIpHash = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";
    const sampleUa = "Mozilla/5.0 (V282-Forensics-Check)";

    // Approve job with forensics context -> skills.jobs_count_cached increments to 1
    const approveRes = await approveJobModeration({
      actorUserId: admin.user.id,
      jobId: job.id,
      note: "OK forensics",
      ipHash: sampleIpHash,
      userAgent: sampleUa,
    });
    expect(approveRes.ok).toBe(true);

    const [skillAfterApprove] = await db
      .select({ jobsCountCached: skills.jobsCountCached })
      .from(skills)
      .where(eq(skills.id, skill!.id));
    expect(skillAfterApprove?.jobsCountCached).toBe(1);

    // Query audit_logs using Vietnamese label filter ("phê duyệt tin") & assert ipHash + userAgent returned
    const vnAudit = await queryAuditLogs({
      action: "phê duyệt tin",
      targetType: "job",
      actorQuery: admin.user.email,
    });
    const matchedLog = vnAudit.items.find((item) => item.targetId === job.id);
    expect(matchedLog).toBeDefined();
    expect(matchedLog?.action).toBe("admin.job.approved");
    expect(matchedLog?.ipHash).toBe(sampleIpHash);
    expect(matchedLog?.userAgent).toBe(sampleUa);

    // adminHideJob decrements skills.jobs_count_cached back to 0
    const hideRes = await adminHideJob({
      actorUserId: admin.user.id,
      jobId: job.id,
      reason: "Kiểm tra giảm cache kỹ năng",
    });
    expect(hideRes.ok).toBe(true);

    const [skillAfterHide] = await db
      .select({ jobsCountCached: skills.jobsCountCached })
      .from(skills)
      .where(eq(skills.id, skill!.id));
    expect(skillAfterHide?.jobsCountCached).toBe(0);

    // P2-05 & P2-06c: Review moderation approve clears moderationNotePlain; reject/hide auto-resolves open review_violation reports
    const [reviewApprove] = await db
      .insert(companyReviews)
      .values({
        organizationId: org.id,
        proofTier: "community_declared",
        reviewTrack: "workplace",
        status: "pending_moderation",
        overallRating: 4,
        isRecommended: true,
        ratingSalary: 4,
        ratingTraining: 4,
        ratingManagement: 4,
        ratingCulture: 4,
        ratingWorkspace: 4,
        titlePlain: "Môi trường kỹ thuật tốt và đồng nghiệp hỗ trợ",
        prosPlain: "Code review kỹ, lương đúng hạn, sếp tôn trọng kỹ sư.",
        consPlain: "Đôi khi áp lực deadline vào cuối quý nhưng chấp nhận được.",
        userNullifierHash: crypto.randomBytes(32).toString("hex"),
        emailNullifierHash: crypto.randomBytes(32).toString("hex"),
        authorVaultHash: crypto.randomBytes(32).toString("hex"),
        moderationNotePlain: "Ghi chú cũ trước khi duyệt",
      })
      .returning();

    const approveRevRes = await moderateReview({
      actorUserId: admin.user.id,
      reviewId: reviewApprove!.id,
      decision: "approve",
      reason: "Ghi chú nội bộ chỉ lưu trong audit log",
      ipHash: sampleIpHash,
      userAgent: sampleUa,
    });
    expect(approveRevRes.ok).toBe(true);

    const [approvedRevRow] = await db
      .select({ status: companyReviews.status, moderationNotePlain: companyReviews.moderationNotePlain })
      .from(companyReviews)
      .where(eq(companyReviews.id, reviewApprove!.id));
    expect(approvedRevRow).toEqual({ status: "published", moderationNotePlain: null });

    // Create open review_violation report targeting the now-published review, then hide the review -> report auto-resolves!
    const [openReport] = await db
      .insert(reportsFeedbacks)
      .values({
        type: "review_violation",
        targetType: "review",
        targetId: reviewApprove!.id,
        descriptionPlain: "Báo cáo đánh giá có chứa thông tin nội bộ nhạy cảm.",
        status: "open",
      })
      .returning();
    createdReportIds.push(openReport!.id);

    const hideRevRes = await moderateReview({
      actorUserId: admin.user.id,
      reviewId: reviewApprove!.id,
      decision: "hide",
      reason: "Ẩn đánh giá theo yêu cầu kiểm duyệt vi phạm",
    });
    expect(hideRevRes.ok).toBe(true);

    const [resolvedReport] = await db
      .select({
        status: reportsFeedbacks.status,
        resolvedByUserId: reportsFeedbacks.resolvedByUserId,
        resolvedAt: reportsFeedbacks.resolvedAt,
      })
      .from(reportsFeedbacks)
      .where(eq(reportsFeedbacks.id, openReport!.id));
    expect(resolvedReport?.status).toBe("resolved");
    expect(resolvedReport?.resolvedByUserId).toBe(admin.user.id);
    expect(resolvedReport?.resolvedAt).not.toBeNull();
  });
});
