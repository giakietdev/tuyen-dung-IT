// @vitest-environment node
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  currentHeaders: new Headers(),
  broadcastSpy: vi.fn().mockResolvedValue({ delivered: true, mode: "local-noop" }),
}));

vi.mock("next/headers", () => ({ headers: vi.fn(async () => hoisted.currentHeaders) }));
vi.mock("@/lib/realtime", () => ({
  broadcastRealtimeEvent: (...args: unknown[]) => hoisted.broadcastSpy(...args),
}));

import { POST as authPost } from "@/app/api/auth/[...all]/route";
import { closeDb, db } from "@/db";
import {
  applicationEvents,
  applications,
  candidateCvs,
  candidateProfiles,
  interviewerAvailabilitySlots,
  interviewRounds,
  interviewSlotOptions,
  jobCollaborators,
  jobPipelineStages,
  jobs,
  notifications,
  offers,
  sessions,
  users,
} from "@/db/schema";
import { runSeed } from "@/db/seed";
import {
  SEED_DEFAULT_PASSWORD,
  SEED_ORG_IDS,
  SEED_USER_IDS,
} from "@/db/seed/users-orgs.seed";
import {
  bulkMoveApplicationStageAction,
  bulkRejectApplicationsAction,
  markApplicationViewedAction,
} from "@/features/ats/applicants/actions";
import { DEFAULT_JOB_PIPELINE_STAGES } from "@/features/workspace/jobs/schemas";
import { MAX_BULK_ATS_APPLICATIONS } from "@/lib/constants";
import { resetInMemoryRateLimitStore } from "@/lib/rate-limit";
import { putPrivateObject } from "@/lib/storage";

const TEST_RUN_ID = randomUUID().slice(0, 8);
const SAMPLE_PDF = Buffer.from(
  "%PDF-1.4\n1 0 obj <<>> endobj\n% v2.11 Bulk ATS & Read-Receipt Test CV\n%%EOF\n",
  "utf8"
);

const createdUserIds: string[] = [];
const createdJobIds: string[] = [];
const createdApplicationIds: string[] = [];
const createdSlotIds: string[] = [];
let tempStorageDir = "";
let previousLocalStorageDir: string | undefined;

function sha256(content: string | Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

function extractCookieHeader(response: Response): string {
  const setCookies = response.headers.getSetCookie();
  return setCookies.map((cookie) => cookie.split(";")[0] ?? "").join("; ");
}

async function signInSeedUser(email: string): Promise<Headers> {
  const response = await authPost(
    new Request("http://localhost:3000/api/auth/sign-in/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
      },
      body: JSON.stringify({
        email,
        password: SEED_DEFAULT_PASSWORD,
      }),
    })
  );
  expect(response.status).toBe(200);
  const cookieHeader = extractCookieHeader(response);
  expect(cookieHeader).toContain("better-auth.session_token=");
  return new Headers({ cookie: cookieHeader });
}

async function createTestCandidate(tag: string, name: string) {
  const email = `v211-ats-${TEST_RUN_ID}-${tag}@example.com`;
  const password = `StrongPass!${TEST_RUN_ID}88`;

  const response = await authPost(
    new Request("http://localhost:3000/api/auth/sign-up/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
      },
      body: JSON.stringify({ email, password, name }),
    })
  );
  expect(response.status).toBe(200);
  const payload = (await response.json()) as {
    user: { id: string; email: string; name: string };
  };
  createdUserIds.push(payload.user.id);

  await db.insert(candidateProfiles).values({
    userId: payload.user.id,
    headline: `Senior Engineer ${tag}`,
    level: "senior",
    yearsOfExperience: 5,
    profileCompletenessScore: 85,
  });

  const cvId = randomUUID();
  const storageKey = `candidates/${payload.user.id}/${cvId}.pdf`;
  await putPrivateObject(storageKey, SAMPLE_PDF, "application/pdf");

  await db.insert(candidateCvs).values({
    id: cvId,
    candidateUserId: payload.user.id,
    label: `CV ${tag}`,
    source: "uploaded_pdf",
    storageKey,
    originalFilename: `cv-${tag}.pdf`,
    fileSizeBytes: SAMPLE_PDF.byteLength,
    sha256Hash: sha256(`cv-${tag}-${TEST_RUN_ID}`),
    extractedText: "TypeScript Next.js PostgreSQL",
    isDefault: true,
  });

  return { user: payload.user, cvId };
}

async function createIsolatedTestJob(organizationId: string, suffix: string) {
  const jobId = randomUUID();
  const slug = `v211-bulk-${suffix}-${TEST_RUN_ID}`;
  await db.insert(jobs).values({
    id: jobId,
    organizationId,
    createdByUserId: SEED_USER_IDS.hrLead,
    title: `v2.11 Bulk ATS Job ${suffix}`,
    slug,
    level: "senior",
    workingForm: "hybrid",
    citySlug: "ho-chi-minh",
    salaryCurrency: "VND",
    salaryType: "gross",
    salaryMin: 40_000_000,
    salaryMax: 60_000_000,
    salaryMinVndGrossEquiv: 40_000_000,
    salaryMaxVndGrossEquiv: 60_000_000,
    descriptionHtml: "<p>v2.11 ATS integration test role</p>",
    headcount: 2,
    hiredCount: 0,
    status: "published",
    publishedAt: new Date("2026-03-01T00:00:00Z"),
    firstPublishedAt: new Date("2026-03-01T00:00:00Z"),
    deadlineAt: new Date("2028-12-31T00:00:00Z"),
    contentHash: sha256(`job-${jobId}`),
  });
  createdJobIds.push(jobId);

  const stageRows = DEFAULT_JOB_PIPELINE_STAGES.map((stage) => ({
    id: randomUUID(),
    jobId,
    name: stage.name,
    stageType: stage.stageType,
    sortOrder: stage.sortOrder,
    isSystemLocked: stage.isSystemLocked,
  }));
  await db.insert(jobPipelineStages).values(stageRows);

  return { id: jobId, slug, stages: stageRows };
}

async function createTestApplication(params: {
  jobId: string;
  organizationId: string;
  candidateUserId: string;
  cvId: string;
  stageId: string;
  lifecycleState?: "active" | "rejected" | "hired";
}) {
  const appId = randomUUID();
  const snapshotKey = `applications/${appId}/v1-${TEST_RUN_ID}.pdf`;
  await putPrivateObject(snapshotKey, SAMPLE_PDF, "application/pdf");

  await db.insert(applications).values({
    id: appId,
    jobId: params.jobId,
    organizationId: params.organizationId,
    candidateUserId: params.candidateUserId,
    source: "direct_apply",
    currentStageId: params.stageId,
    lifecycleState: params.lifecycleState ?? "active",
    cvSourceId: params.cvId,
    cvVersionNo: 1,
    cvSnapshotStorageKey: snapshotKey,
    cvSnapshotFilename: "candidate-cv.pdf",
    cvSnapshotSha256: sha256(snapshotKey),
    coverLetter: null,
    knockoutFailed: false,
    cvRetentionConsent: true,
    closedAt: params.lifecycleState && params.lifecycleState !== "active" ? new Date() : null,
  });
  createdApplicationIds.push(appId);
  return appId;
}

describe("v2.11 Track 2 Integration — Bulk ATS Mutations & CV Read-Receipt Realtime", () => {
  let hrHeaders: Headers;
  let hmHeaders: Headers;

  beforeAll(async () => {
    previousLocalStorageDir = process.env.LOCAL_STORAGE_DIR;
    tempStorageDir = await fs.mkdtemp(path.join(os.tmpdir(), "vnitjobs-v211-ats-"));
    process.env.LOCAL_STORAGE_DIR = tempStorageDir;

    await runSeed();
    hrHeaders = await signInSeedUser("hr-lead@techviet.vn");
    hmHeaders = await signInSeedUser("techlead@techviet.vn");
  });

  beforeEach(() => {
    resetInMemoryRateLimitStore();
    hoisted.broadcastSpy.mockClear();
  });

  afterAll(async () => {
    if (createdSlotIds.length > 0) {
      await db
        .delete(interviewerAvailabilitySlots)
        .where(inArray(interviewerAvailabilitySlots.id, createdSlotIds));
    }
    if (createdApplicationIds.length > 0) {
      await db
        .delete(applications)
        .where(inArray(applications.id, createdApplicationIds));
    }
    if (createdJobIds.length > 0) {
      await db.delete(jobs).where(inArray(jobs.id, createdJobIds));
    }
    if (createdUserIds.length > 0) {
      await db.delete(sessions).where(inArray(sessions.userId, createdUserIds));
      await db.delete(notifications).where(inArray(notifications.userId, createdUserIds));
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    if (tempStorageDir) {
      await fs.rm(tempStorageDir, { recursive: true, force: true });
    }
    if (previousLocalStorageDir === undefined) {
      delete process.env.LOCAL_STORAGE_DIR;
    } else {
      process.env.LOCAL_STORAGE_DIR = previousLocalStorageDir;
    }
    await closeDb();
  });

  it("bulkMoveApplicationStageAction enforces HR RBAC, cross-org/cross-job IDOR, deduplication, and skips non-active or same-stage apps", async () => {
    const jobA = await createIsolatedTestJob(SEED_ORG_IDS.techvietLabs, "move-a");
    const jobB = await createIsolatedTestJob(SEED_ORG_IDS.techvietLabs, "move-b");
    const jobOtherOrg = await createIsolatedTestJob(SEED_ORG_IDS.saigonCloud, "move-other");

    const appliedStageA = jobA.stages.find((s) => s.stageType === "applied")!;
    const screeningStageA = jobA.stages.find((s) => s.stageType === "screening")!;
    const appliedStageB = jobB.stages.find((s) => s.stageType === "applied")!;
    const appliedStageOther = jobOtherOrg.stages.find((s) => s.stageType === "applied")!;

    await db.insert(jobCollaborators).values({
      jobId: jobA.id,
      userId: SEED_USER_IDS.techLead,
      role: "hiring_manager",
    });

    const cand1 = await createTestCandidate("bm-1", "Bulk Move 1");
    const cand2 = await createTestCandidate("bm-2", "Bulk Move 2");
    const cand3 = await createTestCandidate("bm-3", "Bulk Move 3");
    const candB = await createTestCandidate("bm-b", "Bulk Move JobB");
    const candOther = await createTestCandidate("bm-o", "Bulk Move OtherOrg");

    const appActive1 = await createTestApplication({
      jobId: jobA.id,
      organizationId: SEED_ORG_IDS.techvietLabs,
      candidateUserId: cand1.user.id,
      cvId: cand1.cvId,
      stageId: appliedStageA.id,
    });
    const appAlreadyInTarget = await createTestApplication({
      jobId: jobA.id,
      organizationId: SEED_ORG_IDS.techvietLabs,
      candidateUserId: cand2.user.id,
      cvId: cand2.cvId,
      stageId: screeningStageA.id,
    });
    const appClosed = await createTestApplication({
      jobId: jobA.id,
      organizationId: SEED_ORG_IDS.techvietLabs,
      candidateUserId: cand3.user.id,
      cvId: cand3.cvId,
      stageId: appliedStageA.id,
      lifecycleState: "rejected",
    });
    const appInJobB = await createTestApplication({
      jobId: jobB.id,
      organizationId: SEED_ORG_IDS.techvietLabs,
      candidateUserId: candB.user.id,
      cvId: candB.cvId,
      stageId: appliedStageB.id,
    });
    const appInOtherOrg = await createTestApplication({
      jobId: jobOtherOrg.id,
      organizationId: SEED_ORG_IDS.saigonCloud,
      candidateUserId: candOther.user.id,
      cvId: candOther.cvId,
      stageId: appliedStageOther.id,
    });

    // 1. Hiring manager -> 403 Forbidden
    hoisted.currentHeaders = hmHeaders;
    const hmResult = await bulkMoveApplicationStageAction("techviet-labs", {
      jobId: jobA.id,
      applicationIds: [appActive1],
      targetStageId: screeningStageA.id,
    });
    expect(hmResult.ok).toBe(false);
    if (!hmResult.ok) {
      expect(hmResult.statusCode).toBe(403);
    }

    // 2. Cross-job IDOR -> 403 and appActive1 remains untouched
    hoisted.currentHeaders = hrHeaders;
    const crossJobRes = await bulkMoveApplicationStageAction("techviet-labs", {
      jobId: jobA.id,
      applicationIds: [appActive1, appInJobB],
      targetStageId: screeningStageA.id,
    });
    expect(crossJobRes.ok).toBe(false);
    if (!crossJobRes.ok) {
      expect(crossJobRes.statusCode).toBe(403);
    }

    // 3. Cross-org IDOR -> 403
    const crossOrgRes = await bulkMoveApplicationStageAction("techviet-labs", {
      jobId: jobA.id,
      applicationIds: [appActive1, appInOtherOrg],
      targetStageId: screeningStageA.id,
    });
    expect(crossOrgRes.ok).toBe(false);
    if (!crossOrgRes.ok) {
      expect(crossOrgRes.statusCode).toBe(403);
    }

    // 4. Exceeding MAX_BULK_ATS_APPLICATIONS -> 400 validation error
    const tooManyRes = await bulkMoveApplicationStageAction("techviet-labs", {
      jobId: jobA.id,
      applicationIds: Array.from(
        { length: MAX_BULK_ATS_APPLICATIONS + 1 },
        () => randomUUID()
      ),
      targetStageId: screeningStageA.id,
    });
    expect(tooManyRes.ok).toBe(false);
    if (!tooManyRes.ok) {
      expect(tooManyRes.statusCode).toBe(400);
    }

    // 5. Valid bulk move with duplicate ID + already-in-stage + closed app
    const moveRes = await bulkMoveApplicationStageAction("techviet-labs", {
      jobId: jobA.id,
      applicationIds: [appActive1, appActive1, appAlreadyInTarget, appClosed],
      targetStageId: screeningStageA.id,
    });
    expect(moveRes.ok).toBe(true);
    if (moveRes.ok) {
      expect(moveRes.data.requestedCount).toBe(3);
      expect(moveRes.data.succeededIds).toEqual([appActive1]);
      expect(moveRes.data.skipped).toHaveLength(2);
      expect(moveRes.data.skipped.map((s) => s.code).sort()).toEqual([
        "ALREADY_IN_STAGE",
        "APPLICATION_NOT_ACTIVE",
      ]);
    }

    const [updatedApp1] = await db
      .select({
        currentStageId: applications.currentStageId,
        firstRespondedAt: applications.firstRespondedAt,
      })
      .from(applications)
      .where(eq(applications.id, appActive1));
    expect(updatedApp1?.currentStageId).toBe(screeningStageA.id);
    expect(updatedApp1?.firstRespondedAt).not.toBeNull();
  });

  it("bulkRejectApplicationsAction cancels interviews, releases booked slots, withdraws offers, logs events & notifications", async () => {
    const job = await createIsolatedTestJob(SEED_ORG_IDS.techvietLabs, "bulk-reject");
    const interviewStage = job.stages.find((s) => s.stageType === "interview")!;

    const cand1 = await createTestCandidate("br-1", "Bulk Reject 1");
    const cand2 = await createTestCandidate("br-2", "Bulk Reject 2");

    const app1 = await createTestApplication({
      jobId: job.id,
      organizationId: SEED_ORG_IDS.techvietLabs,
      candidateUserId: cand1.user.id,
      cvId: cand1.cvId,
      stageId: interviewStage.id,
    });
    const app2 = await createTestApplication({
      jobId: job.id,
      organizationId: SEED_ORG_IDS.techvietLabs,
      candidateUserId: cand2.user.id,
      cvId: cand2.cvId,
      stageId: interviewStage.id,
    });

    // Attach an active scheduled interview round + booked availability slot + pending offer to app1
    const roundId = randomUUID();
    await db.insert(interviewRounds).values({
      id: roundId,
      applicationId: app1,
      stageId: interviewStage.id,
      roundNumber: 1,
      title: "Technical Panel",
      locationType: "online",
      meetingLink: "https://meet.google.com/vnit-bulk-reject",
      status: "scheduled",
      scheduledStartAt: new Date("2027-06-15T02:00:00Z"),
      scheduledEndAt: new Date("2027-06-15T03:00:00Z"),
      icsUid: `${roundId}@vnitjobs.me`,
      icsSequence: 1,
      createdByUserId: SEED_USER_IDS.hrLead,
    });

    const slotId = randomUUID();
    await db.insert(interviewerAvailabilitySlots).values({
      id: slotId,
      organizationId: SEED_ORG_IDS.techvietLabs,
      interviewerUserId: SEED_USER_IDS.techLead,
      startAt: new Date("2027-06-15T02:00:00Z"),
      endAt: new Date("2027-06-15T03:00:00Z"),
      status: "booked",
      bookedByRoundId: roundId,
    });
    createdSlotIds.push(slotId);

    await db.insert(interviewSlotOptions).values({
      interviewRoundId: roundId,
      startAt: new Date("2027-06-15T02:00:00Z"),
      endAt: new Date("2027-06-15T03:00:00Z"),
      status: "selected",
    });

    const offerId = randomUUID();
    await db.insert(offers).values({
      id: offerId,
      applicationId: app1,
      createdByUserId: SEED_USER_IDS.hrLead,
      salaryAmount: 50_000_000,
      salaryCurrency: "VND",
      salaryType: "gross",
      status: "pending",
      expiresAt: new Date("2027-07-01T00:00:00Z"),
    });

    hoisted.currentHeaders = hrHeaders;
    const res = await bulkRejectApplicationsAction("techviet-labs", {
      jobId: job.id,
      applicationIds: [app2, app1],
      rejectionReasonCode: "position_filled",
      rejectionNotePlain: "Cảm ơn bạn đã dành thời gian ứng tuyển.",
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.succeededIds).toHaveLength(2);
      expect(res.data.skipped).toHaveLength(0);
      expect(res.data.totalCancelledInterviewRounds).toBe(1);
      expect(res.data.totalReleasedAvailabilitySlots).toBe(1);
      expect(res.data.totalWithdrawnOffers).toBe(1);
    }

    const [roundRow] = await db
      .select({ status: interviewRounds.status, icsSequence: interviewRounds.icsSequence })
      .from(interviewRounds)
      .where(eq(interviewRounds.id, roundId));
    expect(roundRow?.status).toBe("cancelled");
    expect(roundRow?.icsSequence).toBe(2);

    const [slotRow] = await db
      .select({
        status: interviewerAvailabilitySlots.status,
        bookedByRoundId: interviewerAvailabilitySlots.bookedByRoundId,
      })
      .from(interviewerAvailabilitySlots)
      .where(eq(interviewerAvailabilitySlots.id, slotId));
    expect(slotRow?.status).toBe("open");
    expect(slotRow?.bookedByRoundId).toBeNull();

    const [offerRow] = await db
      .select({ status: offers.status })
      .from(offers)
      .where(eq(offers.id, offerId));
    expect(offerRow?.status).toBe("withdrawn");

    const rejectedEvents = await db
      .select({ id: applicationEvents.id, visibility: applicationEvents.visibility })
      .from(applicationEvents)
      .where(
        and(
          inArray(applicationEvents.applicationId, [app1, app2]),
          eq(applicationEvents.eventType, "application_rejected")
        )
      );
    expect(rejectedEvents).toHaveLength(2);
    expect(rejectedEvents.every((ev) => ev.visibility === "candidate_visible")).toBe(true);

    const candidateNotifs = await db
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(
          inArray(notifications.userId, [cand1.user.id, cand2.user.id]),
          eq(notifications.type, "application_rejected")
        )
      );
    expect(candidateNotifs).toHaveLength(2);
  });

  it("markApplicationViewedAction broadcasts application_viewed post-commit exactly once on first view", async () => {
    const job = await createIsolatedTestJob(SEED_ORG_IDS.techvietLabs, "read-receipt");
    const appliedStage = job.stages.find((s) => s.stageType === "applied")!;
    const cand = await createTestCandidate("rr-1", "Read Receipt Candidate");
    const appId = await createTestApplication({
      jobId: job.id,
      organizationId: SEED_ORG_IDS.techvietLabs,
      candidateUserId: cand.user.id,
      cvId: cand.cvId,
      stageId: appliedStage.id,
    });

    hoisted.currentHeaders = hrHeaders;
    const firstView = await markApplicationViewedAction("techviet-labs", appId);
    expect(firstView.ok).toBe(true);
    if (firstView.ok) {
      expect(firstView.data.newlyViewed).toBe(true);
      expect(firstView.data.firstViewedAt).not.toBeNull();
    }

    expect(hoisted.broadcastSpy).toHaveBeenCalledTimes(1);
    expect(hoisted.broadcastSpy).toHaveBeenCalledWith({
      topic: `app:${appId}`,
      event: "application_viewed",
      payload: expect.objectContaining({
        applicationId: appId,
        firstViewedAt: expect.any(String),
      }),
    });

    // Second view is idempotent and does NOT broadcast a duplicate event
    hoisted.broadcastSpy.mockClear();
    const secondView = await markApplicationViewedAction("techviet-labs", appId);
    expect(secondView.ok).toBe(true);
    if (secondView.ok) {
      expect(secondView.data.newlyViewed).toBe(false);
    }
    expect(hoisted.broadcastSpy).not.toHaveBeenCalled();
  });
});
