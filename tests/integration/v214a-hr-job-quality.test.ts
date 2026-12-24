// @vitest-environment node
import crypto from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";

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
  applications,
  auditLogs,
  companyFollows,
  jobCollaborators,
  jobDailyStats,
  jobPipelineStages,
  jobs,
  members,
  notifications,
  organizations,
  users,
} from "@/db/schema";
import { requireOrgMember } from "@/features/auth/guards";
import {
  checkDuplicateJobAction,
  getWorkspaceJobPreviewAction,
} from "@/features/workspace/jobs/actions";
import { getWorkspaceJobAnalyticsAction } from "@/features/workspace/jobs/analytics-actions";
import { getWorkspaceJobAnalytics } from "@/features/workspace/jobs/analytics-service";
import {
  closeWorkspaceJob,
  createWorkspaceJob,
  findDuplicateActiveJobs,
  normalizeJobTitleForDuplicateCheck,
  pauseWorkspaceJob,
  publishWorkspaceJob,
  resumeWorkspaceJob,
  updateWorkspaceJob,
  WorkspaceJobServiceError,
} from "@/features/workspace/jobs/service";
import { MAX_PAUSE_DEADLINE_EXTENSION_DAYS } from "@/lib/constants";

const TEST_RUN_ID = crypto.randomUUID().slice(0, 8);
const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];

function extractCookieHeader(response: Response): string {
  const setCookies = response.headers.getSetCookie();
  return setCookies.map((cookie) => cookie.split(";")[0] ?? "").join("; ");
}

function setActiveRequestHeaders(headers: Headers): void {
  requestHeaderState.headers = headers;
}

async function signUpTestUser(tag: string) {
  const email = `v214a-2c-${TEST_RUN_ID}-${tag}@vnitjobs.me`;
  const password = `StrongPass!${TEST_RUN_ID}99`;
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
        name: `V214A 2C ${tag}`,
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

async function createVerifiedTestOrg(tag: string) {
  const [org] = await db
    .insert(organizations)
    .values({
      name: `V214A Org ${tag} ${TEST_RUN_ID}`,
      slug: `v214a-org-${TEST_RUN_ID}-${tag}`,
      verificationStatus: "verified",
      verifiedEmailDomains: [`v214a-${tag}.example.vn`],
      freeActiveJobLimit: 10,
      freeMonthlyPublishCap: 20,
    })
    .returning();

  if (!org) {
    throw new Error("Failed to create test organization");
  }
  createdOrgIds.push(org.id);

  // Seed 2 past closed_manual graduated jobs (45d ago) so test orgs are Trust-Graduated
  // without consuming active slots or 30-day publish quota
  const graduatedAt = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000);
  await db.insert(jobs).values([
    {
      organizationId: org.id,
      title: `Past Graduated Job ${tag} #1`,
      slug: `v214a-grad-${TEST_RUN_ID}-${tag}-1`,
      level: "senior",
      workingForm: "hybrid",
      citySlug: "ho-chi-minh",
      salaryCurrency: "VND",
      salaryType: "gross",
      isNegotiable: true,
      benefits: [],
      descriptionHtml: "<p>Past graduated job 1 for v214a test org.</p>",
      headcount: 1,
      hiredCount: 0,
      status: "closed_manual",
      pausedByEmployer: false,
      publishedAt: graduatedAt,
      firstPublishedAt: graduatedAt,
    },
    {
      organizationId: org.id,
      title: `Past Graduated Job ${tag} #2`,
      slug: `v214a-grad-${TEST_RUN_ID}-${tag}-2`,
      level: "senior",
      workingForm: "hybrid",
      citySlug: "ho-chi-minh",
      salaryCurrency: "VND",
      salaryType: "gross",
      isNegotiable: true,
      benefits: [],
      descriptionHtml: "<p>Past graduated job 2 for v214a test org.</p>",
      headcount: 1,
      hiredCount: 0,
      status: "closed_manual",
      pausedByEmployer: false,
      publishedAt: graduatedAt,
      firstPublishedAt: graduatedAt,
    },
  ]);

  return org;
}

async function addMember(
  orgId: string,
  userId: string,
  role: "owner" | "company_admin" | "recruiter" | "hiring_manager"
) {
  await db.insert(members).values({
    organizationId: orgId,
    userId,
    role,
  });
}

async function insertApplicationAtStage(params: {
  organizationId: string;
  jobId: string;
  candidateUserId: string;
  stageType: "applied" | "screening" | "rejected" | "withdrawn" | "hired";
  createdAt?: Date;
}) {
  const [stage] = await db
    .select({ id: jobPipelineStages.id })
    .from(jobPipelineStages)
    .where(
      and(
        eq(jobPipelineStages.jobId, params.jobId),
        eq(jobPipelineStages.stageType, params.stageType)
      )
    )
    .limit(1);

  if (!stage) {
    throw new Error(`Stage ${params.stageType} not found for job ${params.jobId}`);
  }

  const lifecycleState =
    params.stageType === "rejected"
      ? "rejected"
      : params.stageType === "withdrawn"
        ? "withdrawn"
        : params.stageType === "hired"
          ? "hired"
          : "active";

  const [app] = await db
    .insert(applications)
    .values({
      organizationId: params.organizationId,
      jobId: params.jobId,
      candidateUserId: params.candidateUserId,
      currentStageId: stage.id,
      lifecycleState,
      createdAt: params.createdAt ?? new Date(),
      updatedAt: params.createdAt ?? new Date(),
    })
    .returning();

  return app!;
}

const VALID_JOB_BASE = {
  level: "senior" as const,
  workingForm: "hybrid" as const,
  citySlug: "ho-chi-minh",
  salaryCurrency: "VND" as const,
  salaryType: "gross" as const,
  salaryMin: 35_000_000,
  salaryMax: 55_000_000,
  isNegotiable: false,
  benefits: ["MacBook Pro", "13th month salary"],
  descriptionHtml:
    "<p>Thiết kế và vận hành hệ thống microservices hiệu năng cao bằng TypeScript và PostgreSQL.</p>",
  headcount: 2,
};

afterAll(async () => {
  if (createdUserIds.length > 0) {
    await db.delete(notifications).where(inArray(notifications.userId, createdUserIds));
    await db.delete(companyFollows).where(inArray(companyFollows.candidateUserId, createdUserIds));
    await db.delete(auditLogs).where(inArray(auditLogs.actorUserId, createdUserIds));
  }
  if (createdOrgIds.length > 0) {
    await db.delete(organizations).where(inArray(organizations.id, createdOrgIds));
  }
  if (createdUserIds.length > 0) {
    await db.delete(users).where(inArray(users.id, createdUserIds));
  }
  await closeDb();
});

describe("v2.14-A Track 2C — HR Job Quality Rules & Views Analytics", () => {
  it("detects duplicate active jobs with Vietnamese diacritic/whitespace normalization and same citySlug", async () => {
    const owner = await signUpTestUser("dup-owner");
    const org = await createVerifiedTestOrg("dup");
    await addMember(org.id, owner.user.id, "owner");

    const ctx = await requireOrgMember(org.slug, undefined, { headers: owner.headers });
    const now = new Date("2026-06-10T09:00:00Z");

    expect(normalizeJobTitleForDuplicateCheck("  Kỹ   Sư   Đảm   Bảo   Chất   Lượng  ")).toBe(
      "ky su dam bao chat luong"
    );

    const created = await createWorkspaceJob(
      ctx,
      {
        ...VALID_JOB_BASE,
        title: "Kỹ Sư Đảm Bảo Chất Lượng (QA Automation)",
        citySlug: "ho-chi-minh",
      },
      { now }
    );
    await publishWorkspaceJob(ctx, created.id, { now, skipScamCache: true });

    // Same normalized title (no diacritics, lowercase, extra spaces) + same city -> MATCH
    const matches = await findDuplicateActiveJobs(org.id, {
      title: "  ky su   dam bao chat luong (qa automation) ",
      citySlug: "ho-chi-minh",
      now,
    });
    expect(matches).toHaveLength(1);
    expect(matches[0]?.id).toBe(created.id);

    // Excluded by excludeJobId -> NO MATCH
    const excluded = await findDuplicateActiveJobs(org.id, {
      title: "Ky su dam bao chat luong (QA Automation)",
      citySlug: "ho-chi-minh",
      excludeJobId: created.id,
      now,
    });
    expect(excluded).toHaveLength(0);

    // Different citySlug -> NO MATCH
    const diffCity = await findDuplicateActiveJobs(org.id, {
      title: "Ky su dam bao chat luong (QA Automation)",
      citySlug: "ha-noi",
      now,
    });
    expect(diffCity).toHaveLength(0);

    // Via 1-arg server action
    setActiveRequestHeaders(owner.headers);
    const actionRes = await checkDuplicateJobAction({
      orgSlug: org.slug,
      title: "KY SU DAM BAO CHAT LUONG (QA AUTOMATION)",
      citySlug: "ho-chi-minh",
    });
    expect(actionRes.ok).toBe(true);
    if (actionRes.ok) {
      expect(actionRes.duplicates).toHaveLength(1);
      expect(actionRes.duplicates[0]?.id).toBe(created.id);
    }
  });

  it("hard-locks screening questions (409) when applicationsCount > 0 while allowing non-screening updates", async () => {
    const owner = await signUpTestUser("lock-owner");
    const candidate = await signUpTestUser("lock-cand");
    const org = await createVerifiedTestOrg("lock");
    await addMember(org.id, owner.user.id, "owner");

    const ctx = await requireOrgMember(org.slug, undefined, { headers: owner.headers });
    const now = new Date("2026-06-11T09:00:00Z");

    const initialQuestions = [
      {
        questionText: "Bạn có ít nhất 3 năm kinh nghiệm TypeScript không?",
        answerType: "yes_no" as const,
        options: null,
        isRequired: true,
        isKnockout: true,
        knockoutExpectedAnswer: "yes",
      },
    ];

    const created = await createWorkspaceJob(
      ctx,
      {
        ...VALID_JOB_BASE,
        title: "Senior Backend Engineer (Node.js)",
        screeningQuestions: initialQuestions,
      },
      { now }
    );
    await publishWorkspaceJob(ctx, created.id, { now, skipScamCache: true });

    await insertApplicationAtStage({
      organizationId: org.id,
      jobId: created.id,
      candidateUserId: candidate.user.id,
      stageType: "applied",
      createdAt: now,
    });

    // Mutating screening questions -> 409 SCREENING_QUESTIONS_LOCKED
    await expect(
      updateWorkspaceJob(
        ctx,
        created.id,
        {
          screeningQuestions: [
            ...initialQuestions,
            {
              questionText: "Bạn sẵn sàng đi làm ngay trong tháng này không?",
              answerType: "yes_no",
              options: null,
              isRequired: true,
              isKnockout: false,
              knockoutExpectedAnswer: null,
            },
          ],
        },
        { now, skipScamCache: true }
      )
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "SCREENING_QUESTIONS_LOCKED",
    } satisfies Partial<WorkspaceJobServiceError>);

    // Sending identical screening questions + updating benefits -> ALLOWED
    const updated = await updateWorkspaceJob(
      ctx,
      created.id,
      {
        benefits: ["MacBook Pro", "13th month salary", "PVI Health Insurance"],
        screeningQuestions: initialQuestions,
      },
      { now, skipScamCache: true }
    );
    expect(updated.id).toBe(created.id);
  });

  it("extends deadline on resume by pause duration (resurrecting expired deadline) and caps at 30 days", async () => {
    const owner = await signUpTestUser("pause-owner");
    const org = await createVerifiedTestOrg("pause");
    await addMember(org.id, owner.user.id, "owner");

    const ctx = await requireOrgMember(org.slug, undefined, { headers: owner.headers });
    const dayMs = 24 * 60 * 60 * 1000;
    const t0 = new Date("2026-06-01T00:00:00Z");

    // Case 1: Job expires at t0 + 5d, paused at t0 + 1d, resumed at t0 + 11d (paused 10d).
    // Without extension it would be expired (t0+5d <= t0+11d). With 10d extension -> t0 + 15d > t0 + 11d!
    const job1 = await createWorkspaceJob(
      ctx,
      {
        ...VALID_JOB_BASE,
        title: "Staff Platform Engineer",
        deadlineAt: new Date(t0.getTime() + 5 * dayMs),
      },
      { now: t0 }
    );
    await publishWorkspaceJob(ctx, job1.id, { now: t0, skipScamCache: true });

    const pauseTime1 = new Date(t0.getTime() + 1 * dayMs);
    await pauseWorkspaceJob(ctx, job1.id, { now: pauseTime1 });

    const [pausedRow] = await db
      .select({ pausedAt: jobs.pausedAt })
      .from(jobs)
      .where(eq(jobs.id, job1.id));
    expect(pausedRow?.pausedAt?.toISOString()).toBe(pauseTime1.toISOString());

    const resumeTime1 = new Date(t0.getTime() + 11 * dayMs);
    const resumed1 = await resumeWorkspaceJob(ctx, job1.id, {
      now: resumeTime1,
      skipScamCache: true,
    });
    expect(resumed1.status).toBe("published");
    expect(resumed1.deadlineExtendedDays).toBe(10);
    expect(resumed1.deadlineAt?.toISOString()).toBe(new Date(t0.getTime() + 15 * dayMs).toISOString());

    const [afterResume1] = await db
      .select({ pausedAt: jobs.pausedAt, deadlineAt: jobs.deadlineAt })
      .from(jobs)
      .where(eq(jobs.id, job1.id));
    expect(afterResume1?.pausedAt).toBeNull();
    expect(afterResume1?.deadlineAt?.toISOString()).toBe(
      new Date(t0.getTime() + 15 * dayMs).toISOString()
    );

    const [resumeAudit] = await db
      .select({ metadataJson: auditLogs.metadataJson })
      .from(auditLogs)
      .where(and(eq(auditLogs.targetId, job1.id), eq(auditLogs.action, "job.resume")))
      .orderBy(desc(auditLogs.createdAt))
      .limit(1);
    expect(resumeAudit?.metadataJson).toMatchObject({
      pausedExtensionDays: 10,
      previousDeadlineAt: new Date(t0.getTime() + 5 * dayMs).toISOString(),
      extendedDeadlineAt: new Date(t0.getTime() + 15 * dayMs).toISOString(),
    });

    // Case 2: Paused for 45 days -> capped at MAX_PAUSE_DEADLINE_EXTENSION_DAYS (30 days)
    const job2 = await createWorkspaceJob(
      ctx,
      {
        ...VALID_JOB_BASE,
        title: "Principal SRE Engineer",
        deadlineAt: new Date(t0.getTime() + 30 * dayMs),
      },
      { now: t0 }
    );
    await publishWorkspaceJob(ctx, job2.id, { now: t0, skipScamCache: true });
    await pauseWorkspaceJob(ctx, job2.id, { now: new Date(t0.getTime() + 2 * dayMs) });

    const resumeTime2 = new Date(t0.getTime() + 47 * dayMs); // 45 days paused
    const resumed2 = await resumeWorkspaceJob(ctx, job2.id, {
      now: resumeTime2,
      skipScamCache: true,
    });
    expect(resumed2.deadlineExtendedDays).toBe(MAX_PAUSE_DEADLINE_EXTENSION_DAYS);
    expect(resumed2.deadlineAt?.toISOString()).toBe(
      new Date(t0.getTime() + 60 * dayMs).toISOString()
    );

    // Closing clears pausedAt cleanly
    await pauseWorkspaceJob(ctx, job2.id, { now: resumeTime2 });
    await closeWorkspaceJob(ctx, job2.id, { now: resumeTime2 });
    const [closedRow] = await db
      .select({ pausedAt: jobs.pausedAt })
      .from(jobs)
      .where(eq(jobs.id, job2.id));
    expect(closedRow?.pausedAt).toBeNull();
  });

  it("notifies company followers on first publish only and notifies active applicants on material edits", async () => {
    const owner = await signUpTestUser("notif-owner");
    const follower = await signUpTestUser("notif-follower");
    const activeApplicant = await signUpTestUser("notif-active-app");
    const rejectedApplicant = await signUpTestUser("notif-rejected-app");
    const withdrawnApplicant = await signUpTestUser("notif-withdrawn-app");

    const org = await createVerifiedTestOrg("notif");
    await addMember(org.id, owner.user.id, "owner");

    await db.insert(companyFollows).values({
      candidateUserId: follower.user.id,
      organizationId: org.id,
    });

    const ctx = await requireOrgMember(org.slug, undefined, { headers: owner.headers });
    const now = new Date("2026-06-15T09:00:00Z");

    const created = await createWorkspaceJob(
      ctx,
      {
        ...VALID_JOB_BASE,
        title: "Senior Frontend Engineer (Next.js)",
      },
      { now }
    );

    // First publish -> notifies follower
    await publishWorkspaceJob(ctx, created.id, { now, skipScamCache: true });

    const followerNotifsAfterFirst = await db
      .select()
      .from(notifications)
      .where(
        and(eq(notifications.userId, follower.user.id), eq(notifications.type, "company.new_job"))
      );
    expect(followerNotifsAfterFirst).toHaveLength(1);

    // Pause and resume -> does NOT duplicate company.new_job notification
    await pauseWorkspaceJob(ctx, created.id, { now });
    await resumeWorkspaceJob(ctx, created.id, { now, skipScamCache: true });
    const followerNotifsAfterResume = await db
      .select()
      .from(notifications)
      .where(
        and(eq(notifications.userId, follower.user.id), eq(notifications.type, "company.new_job"))
      );
    expect(followerNotifsAfterResume).toHaveLength(1);

    // Add 1 active, 1 rejected, 1 withdrawn applicant
    await insertApplicationAtStage({
      organizationId: org.id,
      jobId: created.id,
      candidateUserId: activeApplicant.user.id,
      stageType: "applied",
      createdAt: now,
    });
    await insertApplicationAtStage({
      organizationId: org.id,
      jobId: created.id,
      candidateUserId: rejectedApplicant.user.id,
      stageType: "rejected",
      createdAt: now,
    });
    await insertApplicationAtStage({
      organizationId: org.id,
      jobId: created.id,
      candidateUserId: withdrawnApplicant.user.id,
      stageType: "withdrawn",
      createdAt: now,
    });

    // Non-material edit (benefits only) -> 0 material update notifications
    await updateWorkspaceJob(
      ctx,
      created.id,
      { benefits: ["MacBook Pro", "Free lunch"] },
      { now, skipScamCache: true }
    );
    const notifsAfterNonMaterial = await db
      .select()
      .from(notifications)
      .where(
        and(
          inArray(notifications.userId, [
            activeApplicant.user.id,
            rejectedApplicant.user.id,
            withdrawnApplicant.user.id,
          ]),
          eq(notifications.type, "job.material_updated")
        )
      );
    expect(notifsAfterNonMaterial).toHaveLength(0);

    // Material edit (salary + workingForm) -> notifies ONLY activeApplicant
    await updateWorkspaceJob(
      ctx,
      created.id,
      { salaryMax: 65_000_000, workingForm: "remote" },
      { now, skipScamCache: true }
    );

    const notifsAfterMaterial = await db
      .select()
      .from(notifications)
      .where(
        and(
          inArray(notifications.userId, [
            activeApplicant.user.id,
            rejectedApplicant.user.id,
            withdrawnApplicant.user.id,
          ]),
          eq(notifications.type, "job.material_updated")
        )
      );
    expect(notifsAfterMaterial).toHaveLength(1);
    expect(notifsAfterMaterial[0]?.userId).toBe(activeApplicant.user.id);
    expect(notifsAfterMaterial[0]?.payloadJson).toMatchObject({
      jobId: created.id,
      changedFields: ["salary", "working_form"],
    });
  });

  it("computes 7d/30d job analytics series, enforces hiring_manager RBAC, and returns draft preview", async () => {
    const owner = await signUpTestUser("an-owner");
    const hm = await signUpTestUser("an-hm");
    const cand1 = await signUpTestUser("an-cand1");
    const cand2 = await signUpTestUser("an-cand2");

    const org = await createVerifiedTestOrg("an");
    await addMember(org.id, owner.user.id, "owner");
    await addMember(org.id, hm.user.id, "hiring_manager");

    const ctx = await requireOrgMember(org.slug, undefined, { headers: owner.headers });
    const now = new Date("2026-06-20T10:00:00+07:00");

    const jobAssigned = await createWorkspaceJob(
      ctx,
      { ...VALID_JOB_BASE, title: "AI Systems Engineer" },
      { now }
    );
    const jobUnassigned = await createWorkspaceJob(
      ctx,
      { ...VALID_JOB_BASE, title: "Data Platform Lead" },
      { now }
    );

    await db.insert(jobCollaborators).values({
      jobId: jobAssigned.id,
      userId: hm.user.id,
      role: "hiring_manager",
    });

    // Seed lifetime viewsCount = 40 and 2 daily view rows inside the 7-day window (2026-06-14..2026-06-20)
    await db
      .update(jobs)
      .set({ viewsCount: 40 })
      .where(eq(jobs.id, jobAssigned.id));

    await db.insert(jobDailyStats).values([
      { jobId: jobAssigned.id, statDate: "2026-06-18", views: 12 },
      { jobId: jobAssigned.id, statDate: "2026-06-20", views: 8 },
      { jobId: jobAssigned.id, statDate: "2026-06-05", views: 20 }, // inside 30d, outside 7d
    ]);

    await insertApplicationAtStage({
      organizationId: org.id,
      jobId: jobAssigned.id,
      candidateUserId: cand1.user.id,
      stageType: "applied",
      createdAt: new Date("2026-06-18T15:00:00+07:00"),
    });
    await insertApplicationAtStage({
      organizationId: org.id,
      jobId: jobAssigned.id,
      candidateUserId: cand2.user.id,
      stageType: "applied",
      createdAt: new Date("2026-06-20T08:00:00+07:00"),
    });

    const stats7 = await getWorkspaceJobAnalytics({
      orgId: org.id,
      jobId: jobAssigned.id,
      days: 7,
      now,
    });
    expect(stats7.series).toHaveLength(7);
    expect(stats7.series[0]?.date).toBe("2026-06-14");
    expect(stats7.series[6]?.date).toBe("2026-06-20");
    expect(stats7.totalViewsInRange).toBe(20);
    expect(stats7.totalApplicationsInRange).toBe(2);
    expect(stats7.conversionRatePct).toBe(10);
    expect(stats7.lifetimeViews).toBe(40);
    expect(stats7.lifetimeApplications).toBe(2);
    expect(stats7.lifetimeConversionRatePct).toBe(5);

    const stats30 = await getWorkspaceJobAnalytics({
      orgId: org.id,
      jobId: jobAssigned.id,
      days: 30,
      now,
    });
    expect(stats30.series).toHaveLength(30);
    expect(stats30.totalViewsInRange).toBe(40);
    expect(stats30.totalApplicationsInRange).toBe(2);
    expect(stats30.conversionRatePct).toBe(5);

    // Hiring manager CAN view analytics on assigned job, CANNOT on unassigned job
    setActiveRequestHeaders(hm.headers);
    const hmAllowed = await getWorkspaceJobAnalyticsAction({
      orgSlug: org.slug,
      jobId: jobAssigned.id,
      days: 7,
    });
    expect(hmAllowed.ok).toBe(true);

    const hmDenied = await getWorkspaceJobAnalyticsAction({
      orgSlug: org.slug,
      jobId: jobUnassigned.id,
      days: 7,
    });
    expect(hmDenied.ok).toBe(false);
    if (!hmDenied.ok) {
      expect(hmDenied.statusCode).toBe(403);
    }

    // Draft preview action works for owner on draft job
    setActiveRequestHeaders(owner.headers);
    const previewRes = await getWorkspaceJobPreviewAction({
      orgSlug: org.slug,
      jobId: jobAssigned.id,
    });
    expect(previewRes.ok).toBe(true);
    if (previewRes.ok) {
      expect(previewRes.preview.job.title).toBe("AI Systems Engineer");
      expect(previewRes.preview.organization.name).toBe(org.name);
      expect(previewRes.preview.organization.hasVerifiedDomain).toBe(true);
    }
  });
});
