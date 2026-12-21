// @vitest-environment node
import crypto from "node:crypto";
import { and, eq, inArray, isNull, notInArray } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ currentHeaders: new Headers() }));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => hoisted.currentHeaders),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import { POST as authPost } from "@/app/api/auth/[...all]/route";
import { closeDb, db } from "@/db";
import {
  applications,
  auditLogs,
  interviewerAvailabilitySlots,
  interviewSlotOptions,
  jobAlerts,
  jobPipelineStages,
  jobs,
  members,
  notifications,
  organizations,
  reportsFeedbacks,
  users,
} from "@/db/schema";
import { getAdminModerationSummary } from "@/features/admin/queries";
import { withdrawApplication } from "@/features/applications/service";
import { rejectApplication } from "@/features/ats/applicants/service";
import {
  cancelInterviewRound,
  createAvailabilitySlot,
  createInterviewRound,
  selectInterviewSlotOption,
} from "@/features/ats/scheduling/service";
import { releaseBookedSlotsOrdered } from "@/features/ats/scheduling/slot-release";
import { requireOrgMember } from "@/features/auth/guards";
import {
  dispatchDueJobAlerts,
  hashJobAlertUnsubscribeToken,
} from "@/features/candidate/engagement/service";
import {
  CandidateAccountOpsError,
  DELETE_ACCOUNT_CONFIRMATION_PHRASE,
  deleteCandidateAccount,
} from "@/features/candidate/privacy/account-ops";
import { purgeExpiredRejectedCvs } from "@/features/pdpl/purge-service";
import * as mailModule from "@/lib/mail";
import * as realtimeModule from "@/lib/realtime";

const TEST_RUN_ID = crypto.randomUUID().slice(0, 8);
const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];
const createdAlertIds: string[] = [];
const createdReportIds: string[] = [];

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function extractCookieHeader(response: Response): string {
  const setCookies = response.headers.getSetCookie();
  return setCookies.map((cookie) => cookie.split(";")[0] ?? "").join("; ");
}

function getPgErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }
  const err = error as { code?: unknown; cause?: unknown };
  if (typeof err.code === "string") {
    return err.code;
  }
  if (err.cause && err.cause !== error) {
    return getPgErrorCode(err.cause);
  }
  return undefined;
}

async function signUpTestUser(tag: string, name?: string) {
  const email = `v210-cc-${TEST_RUN_ID}-${tag}@vnitjobs.me`;
  const password = `StrongPass!${TEST_RUN_ID}88`;
  const fullName = name ?? `V210 Concurrency ${tag} ${TEST_RUN_ID}`;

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
        name: fullName,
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
    headers: new Headers({
      cookie: cookieHeader,
      "user-agent": "Vitest-V210-Concurrency/1.0",
    }),
  };
}

/**
 * Temporarily demotes pre-existing active superadmins outside `activeTestSuperadminIds`
 * so Last Active Superadmin tests are deterministic regardless of seeded DB state.
 */
async function withIsolatedSuperadmins<T>(
  activeTestSuperadminIds: string[],
  fn: () => Promise<T>
): Promise<T> {
  const preExisting = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(users.platformRole, "superadmin"),
        isNull(users.bannedAt),
        isNull(users.deletedAt),
        notInArray(users.id, activeTestSuperadminIds)
      )
    );
  const stashedIds = preExisting.map((row) => row.id);
  if (stashedIds.length > 0) {
    await db
      .update(users)
      .set({ platformRole: "admin" })
      .where(inArray(users.id, stashedIds));
  }
  try {
    return await fn();
  } finally {
    if (stashedIds.length > 0) {
      await db
        .update(users)
        .set({ platformRole: "superadmin" })
        .where(inArray(users.id, stashedIds));
    }
  }
}

async function createTestOrg(tag: string) {
  const [org] = await db
    .insert(organizations)
    .values({
      name: `V210 CC Org ${tag} ${TEST_RUN_ID}`,
      slug: `v210-cc-org-${TEST_RUN_ID}-${tag}`,
      verificationStatus: "verified",
      verifiedEmailDomains: [],
    })
    .returning();

  if (!org) {
    throw new Error(`Failed to create test org ${tag}`);
  }
  createdOrgIds.push(org.id);
  return org;
}

async function addOrgMember(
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

async function createTestJobWithStages(
  orgId: string,
  createdByUserId: string,
  tag: string,
  overrides: Partial<typeof jobs.$inferInsert> = {}
) {
  const [job] = await db
    .insert(jobs)
    .values({
      organizationId: orgId,
      createdByUserId,
      title: `V210 Engineer ${tag} ${TEST_RUN_ID}`,
      slug: `v210-job-${TEST_RUN_ID}-${tag}-${crypto.randomUUID().slice(0, 6)}`,
      level: "senior",
      workingForm: "hybrid",
      citySlug: "ho-chi-minh",
      salaryCurrency: "VND",
      salaryType: "gross",
      salaryMin: 45_000_000,
      salaryMax: 65_000_000,
      isNegotiable: false,
      salaryMinVndGrossEquiv: 45_000_000,
      salaryMaxVndGrossEquiv: 65_000_000,
      benefits: ["Lương tháng 13"],
      descriptionHtml: "<p>PostgreSQL concurrency and cron reliability engineering.</p>",
      headcount: 3,
      hiredCount: 0,
      status: "published",
      publishedAt: new Date(),
      firstPublishedAt: new Date(),
      deadlineAt: new Date(Date.now() + 30 * DAY_MS),
      ...overrides,
    })
    .returning();

  if (!job) {
    throw new Error(`Failed to create test job ${tag}`);
  }

  const stages = await db
    .insert(jobPipelineStages)
    .values([
      { jobId: job.id, name: "Ứng tuyển", stageType: "applied", sortOrder: 0, isSystemLocked: true },
      {
        jobId: job.id,
        name: "Phỏng vấn kỹ thuật",
        stageType: "interview",
        sortOrder: 1,
        isSystemLocked: false,
      },
      {
        jobId: job.id,
        name: "Từ chối",
        stageType: "rejected",
        sortOrder: 98,
        isSystemLocked: true,
      },
      {
        jobId: job.id,
        name: "Đã rút",
        stageType: "withdrawn",
        sortOrder: 99,
        isSystemLocked: true,
      },
    ])
    .returning({ id: jobPipelineStages.id, stageType: jobPipelineStages.stageType });

  return {
    job,
    appliedStageId: stages.find((s) => s.stageType === "applied")?.id ?? null,
    interviewStageId: stages.find((s) => s.stageType === "interview")?.id ?? null,
    rejectedStageId: stages.find((s) => s.stageType === "rejected")?.id ?? null,
    withdrawnStageId: stages.find((s) => s.stageType === "withdrawn")?.id ?? null,
  };
}

async function createTestApplication(params: {
  jobId: string;
  organizationId: string;
  candidateUserId: string;
  stageId: string | null;
  overrides?: Partial<typeof applications.$inferInsert>;
}) {
  const [app] = await db
    .insert(applications)
    .values({
      jobId: params.jobId,
      organizationId: params.organizationId,
      candidateUserId: params.candidateUserId,
      source: "direct_apply",
      currentStageId: params.stageId,
      lifecycleState: "active",
      ...params.overrides,
    })
    .returning();

  if (!app) {
    throw new Error("Failed to create test application");
  }
  return app;
}

describe("v2.10 Concurrency, Ordered Slot Release, Cron Claim & Admin Reports Hardening", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    hoisted.currentHeaders = new Headers();
  });

  afterAll(async () => {
    try {
      if (createdReportIds.length > 0) {
        await db.delete(reportsFeedbacks).where(inArray(reportsFeedbacks.id, createdReportIds));
      }
      if (createdAlertIds.length > 0) {
        await db.delete(jobAlerts).where(inArray(jobAlerts.id, createdAlertIds));
      }
      if (createdOrgIds.length > 0) {
        await db.delete(auditLogs).where(inArray(auditLogs.organizationId, createdOrgIds));
        await db.delete(organizations).where(inArray(organizations.id, createdOrgIds));
      }
      if (createdUserIds.length > 0) {
        await db.delete(notifications).where(inArray(notifications.userId, createdUserIds));
        await db.delete(auditLogs).where(inArray(auditLogs.actorUserId, createdUserIds));
        await db.delete(users).where(inArray(users.id, createdUserIds));
      }
    } finally {
      await closeDb();
    }
  });

  it("P1-01 & P3-09: blocks last active superadmin self-delete (409 LAST_SUPERADMIN_PROTECTED), allows with >= 2 superadmins, and purges notifications", async () => {
    vi.spyOn(mailModule, "sendEmail").mockResolvedValue({ id: "mock-email", mode: "dev-log" });

    const superA = await signUpTestUser("super-a");
    const superB = await signUpTestUser("super-b");
    const superC = await signUpTestUser("super-c");
    const superD = await signUpTestUser("super-d");

    await db
      .update(users)
      .set({ platformRole: "superadmin", twoFactorEnabled: true })
      .where(
        inArray(users.id, [
          superA.user.id,
          superB.user.id,
          superC.user.id,
          superD.user.id,
        ])
      );

    // Seed notifications owned by superA to verify P3-09 cleanup on account deletion
    await db.insert(notifications).values([
      {
        userId: superA.user.id,
        type: "system_test",
        title: "Test notification 1",
        bodyPlain: "Notification body 1",
      },
      {
        userId: superA.user.id,
        type: "system_test",
        title: "Test notification 2",
        bodyPlain: "Notification body 2",
      },
    ]);

    // 1. Sole active superadmin MUST be blocked with 409 LAST_SUPERADMIN_PROTECTED
    await withIsolatedSuperadmins([superA.user.id], async () => {
      let caughtError: unknown = null;
      try {
        await deleteCandidateAccount({
          userId: superA.user.id,
          confirmationPhrase: DELETE_ACCOUNT_CONFIRMATION_PHRASE,
        });
      } catch (err) {
        caughtError = err;
      }
      expect(caughtError).toBeInstanceOf(CandidateAccountOpsError);
      expect(caughtError).toMatchObject({
        statusCode: 409,
        code: "LAST_SUPERADMIN_PROTECTED",
      });

      const [stillActive] = await db
        .select({ deletedAt: users.deletedAt })
        .from(users)
        .where(eq(users.id, superA.user.id))
        .limit(1);
      expect(stillActive?.deletedAt).toBeNull();

      const remainingNotifs = await db
        .select({ id: notifications.id })
        .from(notifications)
        .where(eq(notifications.userId, superA.user.id));
      expect(remainingNotifs).toHaveLength(2);
    });

    // 2. With 2 active superadmins, superA self-delete succeeds & purges notifications (P3-09)
    await withIsolatedSuperadmins([superA.user.id, superB.user.id], async () => {
      const result = await deleteCandidateAccount({
        userId: superA.user.id,
        confirmationPhrase: DELETE_ACCOUNT_CONFIRMATION_PHRASE,
      });
      expect(result.userId).toBe(superA.user.id);

      const [deletedRow] = await db
        .select({ deletedAt: users.deletedAt, name: users.name })
        .from(users)
        .where(eq(users.id, superA.user.id))
        .limit(1);
      expect(deletedRow?.deletedAt).not.toBeNull();
      expect(deletedRow?.name).toBe("Tài khoản đã xóa");

      const remainingNotifs = await db
        .select({ id: notifications.id })
        .from(notifications)
        .where(eq(notifications.userId, superA.user.id));
      expect(remainingNotifs).toHaveLength(0);
    });

    // 3. True concurrent self-delete race between superC & superD: 1 succeeds, 1 blocked 409 (0 deadlocks)
    await withIsolatedSuperadmins([superC.user.id, superD.user.id], async () => {
      const results = await Promise.allSettled([
        deleteCandidateAccount({
          userId: superC.user.id,
          confirmationPhrase: DELETE_ACCOUNT_CONFIRMATION_PHRASE,
        }),
        deleteCandidateAccount({
          userId: superD.user.id,
          confirmationPhrase: DELETE_ACCOUNT_CONFIRMATION_PHRASE,
        }),
      ]);

      const fulfilled = results.filter((r) => r.status === "fulfilled");
      const rejected = results.filter((r) => r.status === "rejected");
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);

      const reason = rejected[0]?.status === "rejected" ? rejected[0].reason : null;
      expect(getPgErrorCode(reason)).not.toBe("40P01");
      expect(reason).toBeInstanceOf(CandidateAccountOpsError);
      expect(reason).toMatchObject({
        statusCode: 409,
        code: "LAST_SUPERADMIN_PROTECTED",
      });
    });
  });

  it("P2-02: releaseBookedSlotsOrdered prevents 40P01 deadlocks under simultaneous Panel booking vs Cancel/Reject/Withdraw", async () => {
    vi.spyOn(mailModule, "sendEmail").mockResolvedValue({ id: "mock-email", mode: "dev-log" });
    vi.spyOn(realtimeModule, "broadcastRealtimeEvent").mockResolvedValue({
      delivered: true,
      mode: "local-noop",
    });

    // Empty roundIds fast-path returns [] cleanly
    const emptyReleased = await db.transaction(async (tx) => releaseBookedSlotsOrdered(tx, []));
    expect(emptyReleased).toEqual([]);

    const org = await createTestOrg("p202-slots");
    const recruiter = await signUpTestUser("p202-hr");
    const intA = await signUpTestUser("p202-inta");
    const intB = await signUpTestUser("p202-intb");
    const candCancel1 = await signUpTestUser("p202-c1");
    const candCancel2 = await signUpTestUser("p202-c2");
    const candReject1 = await signUpTestUser("p202-r1");
    const candReject2 = await signUpTestUser("p202-r2");
    const candWithdraw1 = await signUpTestUser("p202-w1");
    const candWithdraw2 = await signUpTestUser("p202-w2");

    await addOrgMember(org.id, recruiter.user.id, "recruiter");
    await addOrgMember(org.id, intA.user.id, "hiring_manager");
    await addOrgMember(org.id, intB.user.id, "hiring_manager");

    const { job, interviewStageId } = await createTestJobWithStages(
      org.id,
      recruiter.user.id,
      "p202-panel"
    );

    hoisted.currentHeaders = recruiter.headers;
    const recruiterCtx = await requireOrgMember(org.slug, ["recruiter"]);
    hoisted.currentHeaders = intA.headers;
    const intACtx = await requireOrgMember(org.slug, ["hiring_manager"]);
    hoisted.currentHeaders = intB.headers;
    const intBCtx = await requireOrgMember(org.slug, ["hiring_manager"]);

    const now = new Date();

    const setupBookedPanelPair = async (
      offsetDays: number,
      holderUserId: string,
      contenderUserId: string
    ) => {
      const startAt = new Date(now.getTime() + offsetDays * DAY_MS);
      const endAt = new Date(startAt.getTime() + HOUR_MS);

      const slotA = await createAvailabilitySlot(intACtx, {
        startAt: startAt.toISOString(),
        endAt: endAt.toISOString(),
      });
      const slotB = await createAvailabilitySlot(intBCtx, {
        startAt: startAt.toISOString(),
        endAt: endAt.toISOString(),
      });

      const appHolder = await createTestApplication({
        jobId: job.id,
        organizationId: org.id,
        candidateUserId: holderUserId,
        stageId: interviewStageId,
      });
      const appContender = await createTestApplication({
        jobId: job.id,
        organizationId: org.id,
        candidateUserId: contenderUserId,
        stageId: interviewStageId,
      });

      const roundHolder = await createInterviewRound(
        recruiterCtx,
        {
          applicationId: appHolder.id,
          stageId: interviewStageId,
          title: `Panel Holder ${offsetDays}`,
          locationType: "online",
          meetingLink: "https://meet.google.com/v210-holder",
          minNoticeHours: 2,
          interviewerUserIds: [intA.user.id, intB.user.id],
          slotOptions: [{ availabilitySlotIds: [slotA.id, slotB.id] }],
        },
        { now }
      );

      const roundContender = await createInterviewRound(
        recruiterCtx,
        {
          applicationId: appContender.id,
          stageId: interviewStageId,
          title: `Panel Contender ${offsetDays}`,
          locationType: "online",
          meetingLink: "https://meet.google.com/v210-contender",
          minNoticeHours: 2,
          interviewerUserIds: [intB.user.id, intA.user.id],
          slotOptions: [{ availabilitySlotIds: [slotB.id, slotA.id] }],
        },
        { now }
      );

      // Book both slots on roundHolder first, then re-open contender option to race booking vs release
      await selectInterviewSlotOption(
        holderUserId,
        { roundId: roundHolder.roundId, optionId: roundHolder.slotOptions[0]!.id },
        { now }
      );
      await db
        .update(interviewSlotOptions)
        .set({ status: "available" })
        .where(eq(interviewSlotOptions.id, roundContender.slotOptions[0]!.id));

      return { slotA, slotB, appHolder, roundHolder, roundContender };
    };

    const assertZeroDeadlockAndSlotInvariant = async (
      slotIds: [string, string],
      releaseResult: PromiseSettledResult<unknown>,
      bookResult: PromiseSettledResult<unknown>,
      contenderRoundId: string
    ) => {
      expect(releaseResult.status).toBe("fulfilled");
      if (bookResult.status === "rejected") {
        expect(getPgErrorCode(bookResult.reason)).not.toBe("40P01");
      }

      const dbSlots = await db
        .select({
          id: interviewerAvailabilitySlots.id,
          status: interviewerAvailabilitySlots.status,
          bookedByRoundId: interviewerAvailabilitySlots.bookedByRoundId,
        })
        .from(interviewerAvailabilitySlots)
        .where(inArray(interviewerAvailabilitySlots.id, slotIds));

      expect(dbSlots).toHaveLength(2);
      if (bookResult.status === "fulfilled") {
        for (const slot of dbSlots) {
          expect(slot.status).toBe("booked");
          expect(slot.bookedByRoundId).toBe(contenderRoundId);
        }
      } else {
        for (const slot of dbSlots) {
          expect(slot.status).toBe("open");
          expect(slot.bookedByRoundId).toBeNull();
        }
      }
    };

    // 1. Cancel round vs Panel booking race
    const pairCancel = await setupBookedPanelPair(5, candCancel1.user.id, candCancel2.user.id);
    const [cancelRes, bookCancelRes] = await Promise.allSettled([
      cancelInterviewRound(
        recruiterCtx,
        pairCancel.roundHolder.roundId,
        "Concurrent cancel race",
        { now }
      ),
      selectInterviewSlotOption(
        candCancel2.user.id,
        {
          roundId: pairCancel.roundContender.roundId,
          optionId: pairCancel.roundContender.slotOptions[0]!.id,
        },
        { now }
      ),
    ]);
    await assertZeroDeadlockAndSlotInvariant(
      [pairCancel.slotA.id, pairCancel.slotB.id],
      cancelRes,
      bookCancelRes,
      pairCancel.roundContender.roundId
    );

    // 2. ATS Reject application vs Panel booking race
    const pairReject = await setupBookedPanelPair(6, candReject1.user.id, candReject2.user.id);
    const [rejectRes, bookRejectRes] = await Promise.allSettled([
      rejectApplication(
        recruiterCtx,
        {
          applicationId: pairReject.appHolder.id,
          rejectionReasonCode: "position_filled",
          rejectionNotePlain: "Concurrent reject race",
        },
        { now }
      ),
      selectInterviewSlotOption(
        candReject2.user.id,
        {
          roundId: pairReject.roundContender.roundId,
          optionId: pairReject.roundContender.slotOptions[0]!.id,
        },
        { now }
      ),
    ]);
    await assertZeroDeadlockAndSlotInvariant(
      [pairReject.slotA.id, pairReject.slotB.id],
      rejectRes,
      bookRejectRes,
      pairReject.roundContender.roundId
    );

    // 3. Candidate Withdraw application vs Panel booking race
    const pairWithdraw = await setupBookedPanelPair(7, candWithdraw1.user.id, candWithdraw2.user.id);
    const [withdrawRes, bookWithdrawRes] = await Promise.allSettled([
      withdrawApplication(
        candWithdraw1.user.id,
        { applicationId: pairWithdraw.appHolder.id, reason: "Concurrent withdraw race" },
        { now }
      ),
      selectInterviewSlotOption(
        candWithdraw2.user.id,
        {
          roundId: pairWithdraw.roundContender.roundId,
          optionId: pairWithdraw.roundContender.slotOptions[0]!.id,
        },
        { now }
      ),
    ]);
    await assertZeroDeadlockAndSlotInvariant(
      [pairWithdraw.slotA.id, pairWithdraw.slotB.id],
      withdrawRes,
      bookWithdrawRes,
      pairWithdraw.roundContender.roundId
    );
  });

  it("P2-03: dispatchDueJobAlerts claims atomically under Promise.all (1 email) & rolls back on sendEmail error; purgeExpiredRejectedCvs avoids starvation & handles 404 idempotently", async () => {
    const org = await createTestOrg("p203-cron");
    const owner = await signUpTestUser("p203-owner");
    const cand = await signUpTestUser("p203-cand");
    await addOrgMember(org.id, owner.user.id, "owner");

    const now = new Date();
    const uniqueToken = `v210cron${TEST_RUN_ID}`;
    const { job, rejectedStageId } = await createTestJobWithStages(
      org.id,
      owner.user.id,
      "p203-alert-job",
      {
        title: `Staff Rust Engineer ${uniqueToken}`,
        publishedAt: new Date(now.getTime() - HOUR_MS),
        firstPublishedAt: new Date(now.getTime() - HOUR_MS),
      }
    );

    // --- Part A: Concurrent dispatchDueJobAlerts atomic claim ---
    const alertEmail1 = `v210-alert-1-${TEST_RUN_ID}@vnitjobs.me`;
    const [alert1] = await db
      .insert(jobAlerts)
      .values({
        email: alertEmail1,
        filtersJson: { q: uniqueToken },
        frequency: "daily",
        unsubscribeTokenHash: hashJobAlertUnsubscribeToken(`unsub-1-${TEST_RUN_ID}`),
        isActive: true,
        lastSentAt: null,
        // Old createdAt ensures deterministic ORDER BY COALESCE(last_sent_at, created_at) puts test alert first
        createdAt: new Date("2020-01-01T00:00:00Z"),
      })
      .returning();
    expect(alert1).toBeDefined();
    createdAlertIds.push(alert1!.id);

    const deliveredTo: string[] = [];
    const sendSpy = vi.spyOn(mailModule, "sendEmail").mockImplementation(async (input) => {
      await new Promise((resolve) => setTimeout(resolve, 25));
      deliveredTo.push(input.to);
      return { id: `mock-${deliveredTo.length}`, mode: "dev-log" };
    });

    const [runA, runB] = await Promise.all([
      dispatchDueJobAlerts(now, { maxChecked: 100 }),
      dispatchDueJobAlerts(now, { maxChecked: 100 }),
    ]);

    const testAlertDeliveries = deliveredTo.filter((to) => to === alertEmail1);
    expect(testAlertDeliveries).toHaveLength(1);
    expect(runA.sentCount + runB.sentCount).toBeGreaterThanOrEqual(1);

    const [alert1After] = await db
      .select({ lastSentAt: jobAlerts.lastSentAt })
      .from(jobAlerts)
      .where(eq(jobAlerts.id, alert1!.id))
      .limit(1);
    expect(alert1After?.lastSentAt?.getTime()).toBe(now.getTime());

    // --- Part B: sendEmail failure rolls back lastSentAt ---
    const alertEmailFail = `v210-alert-fail-${TEST_RUN_ID}@vnitjobs.me`;
    const previousSentAt = new Date("2020-01-02T00:00:00Z");
    const [alertFail] = await db
      .insert(jobAlerts)
      .values({
        email: alertEmailFail,
        filtersJson: { q: uniqueToken },
        frequency: "daily",
        unsubscribeTokenHash: hashJobAlertUnsubscribeToken(`unsub-fail-${TEST_RUN_ID}`),
        isActive: true,
        lastSentAt: previousSentAt,
        createdAt: new Date("2020-01-01T00:00:00Z"),
      })
      .returning();
    expect(alertFail).toBeDefined();
    createdAlertIds.push(alertFail!.id);

    sendSpy.mockImplementation(async (input) => {
      if (input.to === alertEmailFail) {
        throw new Error("Simulated Resend 503 outage");
      }
      return { id: "mock-ok", mode: "dev-log" };
    });

    const failRun = await dispatchDueJobAlerts(now, { maxChecked: 100 });
    expect(failRun.failedCount).toBeGreaterThanOrEqual(1);

    const [alertFailAfter] = await db
      .select({ lastSentAt: jobAlerts.lastSentAt })
      .from(jobAlerts)
      .where(eq(jobAlerts.id, alertFail!.id))
      .limit(1);
    expect(alertFailAfter?.lastSentAt?.getTime()).toBe(previousSentAt.getTime());

    // --- Part C: PDPL purge anti-starvation with keyset cursor + 404 idempotency ---
    const makeExpiredRejectedApp = async (idx: number, storageKey: string) =>
      createTestApplication({
        jobId: job.id,
        organizationId: org.id,
        candidateUserId: cand.user.id,
        stageId: rejectedStageId,
        overrides: {
          lifecycleState: "rejected",
          cvRetentionConsent: false,
          cvPurgedAt: null,
          // Place strictly ahead of any seeded rows so keyset order starts with our 5 test rows
          closedAt: new Date(`2019-01-01T00:00:0${idx}.123456Z`),
          cvSnapshotStorageKey: storageKey,
          cvSnapshotFilename: `cv-${idx}.pdf`,
          cvExtractedTextSnapshot: `Extracted CV text ${idx}`,
        },
      });

    const keyFail1 = `test-pdpl/${TEST_RUN_ID}/fail-500-1.pdf`;
    const keyFail2 = `test-pdpl/${TEST_RUN_ID}/fail-net-2.pdf`;
    const keyMissing404 = `test-pdpl/${TEST_RUN_ID}/missing-404-3.pdf`;
    const keyOk1 = `test-pdpl/${TEST_RUN_ID}/ok-4.pdf`;
    const keyOk2 = `test-pdpl/${TEST_RUN_ID}/ok-5.pdf`;

    const appFail1 = await makeExpiredRejectedApp(1, keyFail1);
    const appFail2 = await makeExpiredRejectedApp(2, keyFail2);
    const appMissing404 = await makeExpiredRejectedApp(3, keyMissing404);
    const appOk1 = await makeExpiredRejectedApp(4, keyOk1);
    const appOk2 = await makeExpiredRejectedApp(5, keyOk2);

    const purgeResult = await purgeExpiredRejectedCvs(now, {
      batchSize: 2,
      deleteObject: async (key) => {
        if (key === keyFail1) {
          throw new Error("Supabase storage delete failed (500): Internal server error");
        }
        if (key === keyFail2) {
          throw new Error("ECONNRESET storage network error");
        }
        if (key === keyMissing404) {
          throw Object.assign(
            new Error("Supabase storage delete failed (404): Object not found"),
            { status: 404 }
          );
        }
      },
    });

    expect(purgeResult.scannedCount).toBe(4);
    expect(purgeResult.purgedCount).toBe(2);
    expect(purgeResult.storageFailedCount).toBe(2);
    expect(purgeResult.storageDeletedCount).toBe(1);
    expect(purgeResult.failedApplicationIds).toEqual([appFail1.id, appFail2.id]);
    expect(purgeResult.purgedApplicationIds).toEqual([appMissing404.id, appOk1.id]);

    const verifyRows = await db
      .select({
        id: applications.id,
        cvPurgedAt: applications.cvPurgedAt,
        cvSnapshotStorageKey: applications.cvSnapshotStorageKey,
      })
      .from(applications)
      .where(
        inArray(applications.id, [
          appFail1.id,
          appFail2.id,
          appMissing404.id,
          appOk1.id,
          appOk2.id,
        ])
      );
    const byId = new Map(verifyRows.map((row) => [row.id, row]));

    expect(byId.get(appFail1.id)?.cvPurgedAt).toBeNull();
    expect(byId.get(appFail2.id)?.cvPurgedAt).toBeNull();
    expect(byId.get(appMissing404.id)?.cvPurgedAt).not.toBeNull();
    expect(byId.get(appMissing404.id)?.cvSnapshotStorageKey).toBeNull();
    expect(byId.get(appOk1.id)?.cvPurgedAt).not.toBeNull();
    expect(byId.get(appOk1.id)?.cvSnapshotStorageKey).toBeNull();
    expect(byId.get(appOk2.id)?.cvPurgedAt).toBeNull();
  });

  it("P2-12: getAdminModerationSummary().openReportsCount counts both open and in_review reports", async () => {
    const before = await getAdminModerationSummary(new Date());

    const inserted = await db
      .insert(reportsFeedbacks)
      .values([
        {
          type: "bug_report",
          descriptionPlain: `V210 open report ${TEST_RUN_ID}`,
          status: "open",
        },
        {
          type: "scam_job",
          descriptionPlain: `V210 in_review report ${TEST_RUN_ID}`,
          status: "in_review",
        },
        {
          type: "feature_feedback",
          descriptionPlain: `V210 resolved report ${TEST_RUN_ID}`,
          status: "resolved",
        },
      ])
      .returning({ id: reportsFeedbacks.id });

    for (const row of inserted) {
      createdReportIds.push(row.id);
    }

    const after = await getAdminModerationSummary(new Date());
    expect(after.openReportsCount).toBe(before.openReportsCount + 2);
  });
});
