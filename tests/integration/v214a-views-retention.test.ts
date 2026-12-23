// @vitest-environment node
import crypto from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { POST as postJobView } from "@/app/api/jobs/[slug]/view/route";
import { closeDb, db } from "@/db";
import {
  applications,
  companyFollows,
  jobDailyStats,
  jobPipelineStages,
  jobs,
  members,
  notifications,
  organizations,
  savedJobs,
  users,
} from "@/db/schema";
import { approveJobModeration } from "@/features/admin/moderation";
import {
  getVnDateBucket,
  isAutomatedBotUserAgent,
  recordPublicJobView,
  resetInMemoryJobViewDedupeStore,
} from "@/features/jobs/views-service";
import { notifyCompanyFollowersOfNewJob } from "@/features/notifications/job-events";
import {
  dispatchRetentionReminders,
  RETENTION_NOTIFICATION_TYPES,
} from "@/features/notifications/retention-reminders";
import { resetInMemoryRateLimitStore } from "@/lib/rate-limit";

const RUN_ID = crypto.randomUUID().slice(0, 8);
const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];

async function createTestUser(tag: string, overrides: Partial<typeof users.$inferInsert> = {}) {
  const [user] = await db
    .insert(users)
    .values({
      email: `v214a-vr-${RUN_ID}-${tag}@vnitjobs.me`,
      name: `Test User ${tag}`,
      emailVerified: true,
      ...overrides,
    })
    .returning();
  if (!user) {
    throw new Error("Failed to create test user");
  }
  createdUserIds.push(user.id);
  return user;
}

async function createTestOrg(tag: string, ownerUserId: string) {
  const [org] = await db
    .insert(organizations)
    .values({
      name: `V214A Org ${tag}`,
      slug: `v214a-vr-org-${RUN_ID}-${tag}`,
      verificationStatus: "verified",
      verifiedAt: new Date(),
    })
    .returning();
  if (!org) {
    throw new Error("Failed to create test org");
  }
  createdOrgIds.push(org.id);

  await db.insert(members).values({
    organizationId: org.id,
    userId: ownerUserId,
    role: "owner",
  });

  return org;
}

describe("v2.14-A Public Job Views, Follower Notify & Retention Cron", () => {
  beforeEach(() => {
    resetInMemoryJobViewDedupeStore();
    resetInMemoryRateLimitStore();
  });

  afterAll(async () => {
    if (createdOrgIds.length > 0) {
      await db.delete(organizations).where(inArray(organizations.id, createdOrgIds));
    }
    if (createdUserIds.length > 0) {
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    await closeDb();
  });

  it("filters bots, enforces 30m anti-F5 dedupe, and upserts job_daily_stats", async () => {
    expect(isAutomatedBotUserAgent("Googlebot/2.1 (+http://www.google.com/bot.html)")).toBe(true);
    expect(isAutomatedBotUserAgent("HeadlessChrome/120.0")).toBe(true);
    expect(isAutomatedBotUserAgent("curl/8.4.0")).toBe(true);
    expect(
      isAutomatedBotUserAgent(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36"
      )
    ).toBe(false);

    const owner = await createTestUser("views-owner");
    const org = await createTestOrg("views", owner.id);
    const now = new Date("2026-12-20T17:30:00.000Z"); // 2026-12-21 00:30 in Asia/Ho_Chi_Minh
    expect(getVnDateBucket(now)).toBe("2026-12-21");

    const [job] = await db
      .insert(jobs)
      .values({
        organizationId: org.id,
        createdByUserId: owner.id,
        title: "Senior TypeScript Engineer",
        slug: `v214a-views-job-${RUN_ID}`,
        level: "senior",
        workingForm: "hybrid",
        citySlug: "ho-chi-minh",
        descriptionHtml: "<p>Build scalable systems</p>",
        status: "published",
        publishedAt: now,
        firstPublishedAt: now,
        deadlineAt: new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000),
      })
      .returning();
    if (!job) throw new Error("Failed to insert job");

    // 1. Bot UA is ignored without incrementing
    const botRes = await recordPublicJobView({
      slug: job.slug,
      ipHash: "ip-hash-bot",
      userAgent: "TelegramBot (like TwitterBot)",
      now,
    });
    expect(botRes).toEqual({ ok: true, counted: false, reason: "bot" });

    // 2. First human view counts
    const firstView = await recordPublicJobView({
      slug: job.slug,
      ipHash: "ip-hash-user-1",
      userAgent: "Mozilla/5.0 Chrome/126.0",
      now,
    });
    expect(firstView).toEqual({ ok: true, counted: true });

    // 3. Immediate F5 from same IP is deduped within 30 minutes
    const f5View = await recordPublicJobView({
      slug: job.slug,
      ipHash: "ip-hash-user-1",
      userAgent: "Mozilla/5.0 Chrome/126.0",
      now: new Date(now.getTime() + 5 * 60 * 1000),
    });
    expect(f5View).toEqual({ ok: true, counted: false, reason: "deduped" });

    // 4. Distinct IP counts and increments same VN date bucket
    const secondUserView = await recordPublicJobView({
      slug: job.slug,
      ipHash: "ip-hash-user-2",
      userAgent: "Mozilla/5.0 Firefox/128.0",
      now,
    });
    expect(secondUserView).toEqual({ ok: true, counted: true });

    // 5. Same IP after 31 minutes counts again
    const afterTtlView = await recordPublicJobView({
      slug: job.slug,
      ipHash: "ip-hash-user-1",
      userAgent: "Mozilla/5.0 Chrome/126.0",
      now: new Date(now.getTime() + 31 * 60 * 1000),
    });
    expect(afterTtlView).toEqual({ ok: true, counted: true });

    const [updatedJob] = await db
      .select({ viewsCount: jobs.viewsCount })
      .from(jobs)
      .where(eq(jobs.id, job.id));
    expect(updatedJob?.viewsCount).toBe(3);

    const [dailyStat] = await db
      .select({ views: jobDailyStats.views })
      .from(jobDailyStats)
      .where(and(eq(jobDailyStats.jobId, job.id), eq(jobDailyStats.statDate, "2026-12-21")));
    expect(dailyStat?.views).toBe(3);

    // 6. HTTP Route Handler enforces cross-origin 403 and counts valid same-origin POST
    const crossOriginReq = new NextRequest(`http://localhost:3000/api/jobs/${job.slug}/view`, {
      method: "POST",
      headers: {
        origin: "https://evil.example.com",
        "x-real-ip": "203.0.113.10",
        "user-agent": "Mozilla/5.0 Chrome/126.0",
      },
    });
    const crossRes = await postJobView(crossOriginReq, {
      params: Promise.resolve({ slug: job.slug }),
    });
    expect(crossRes.status).toBe(403);

    const validReq = new NextRequest(`http://localhost:3000/api/jobs/${job.slug}/view`, {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        "x-real-ip": "203.0.113.11",
        "user-agent": "Mozilla/5.0 Chrome/126.0",
      },
    });
    const validRes = await postJobView(validReq, {
      params: Promise.resolve({ slug: job.slug }),
    });
    expect(validRes.status).toBe(200);
    expect(validRes.headers.get("cache-control")).toBe("private, no-store");
    expect(await validRes.json()).toEqual({ ok: true, counted: true });
  });

  it("notifies company followers idempotently when admin approves first-time pending job", async () => {
    const admin = await createTestUser("mod-admin", {
      platformRole: "admin",
      twoFactorEnabled: true,
    });
    const owner = await createTestUser("mod-owner");
    const activeFollower = await createTestUser("mod-follower-active");
    const bannedFollower = await createTestUser("mod-follower-banned", {
      bannedAt: new Date(),
    });
    const org = await createTestOrg("mod", owner.id);

    await db.insert(companyFollows).values([
      { candidateUserId: activeFollower.id, organizationId: org.id },
      { candidateUserId: bannedFollower.id, organizationId: org.id },
    ]);

    const now = new Date();
    const [pendingJob] = await db
      .insert(jobs)
      .values({
        organizationId: org.id,
        createdByUserId: owner.id,
        title: "Staff Backend Engineer",
        slug: `v214a-mod-job-${RUN_ID}`,
        level: "senior",
        workingForm: "remote",
        citySlug: "ha-noi",
        descriptionHtml: "<p>Distributed systems</p>",
        status: "pending_moderation",
        firstPublishedAt: null,
        deadlineAt: new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000),
      })
      .returning();
    if (!pendingJob) throw new Error("Failed to create pending job");

    const approved = await approveJobModeration({
      actorUserId: admin.id,
      jobId: pendingJob.id,
      now,
    });
    expect(approved.ok).toBe(true);

    const followerNotifs = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.type, "company.new_job"),
          sql`${notifications.payloadJson}->>'jobId' = ${pendingJob.id}`
        )
      );
    expect(followerNotifs).toHaveLength(1);
    expect(followerNotifs[0]?.userId).toBe(activeFollower.id);

    // Re-running notifyCompanyFollowersOfNewJob is idempotent (0 duplicates)
    const secondRun = await notifyCompanyFollowersOfNewJob({
      organizationId: org.id,
      organizationName: org.name,
      jobId: pendingJob.id,
      jobSlug: pendingJob.slug,
      jobTitle: pendingJob.title,
      now,
    });
    expect(secondRun.notifiedCount).toBe(0);
  });

  it("dispatches all 3 retention cron rules with 7d dedupe and excludes already-applied candidates", async () => {
    const now = new Date("2026-12-20T09:00:00.000Z");
    const dayMs = 24 * 60 * 60 * 1000;

    const owner = await createTestUser("ret-owner");
    const recruiter = await createTestUser("ret-recruiter");
    const hiringManager = await createTestUser("ret-hm");
    const savedOnlyCandidate = await createTestUser("ret-cand-saved");
    const savedAndAppliedCandidate = await createTestUser("ret-cand-applied");
    const staleApplicant1 = await createTestUser("ret-cand-stale-1");
    const staleApplicant2 = await createTestUser("ret-cand-stale-2");
    const org = await createTestOrg("ret", owner.id);

    await db.insert(members).values([
      { organizationId: org.id, userId: recruiter.id, role: "recruiter" },
      { organizationId: org.id, userId: hiringManager.id, role: "hiring_manager" },
    ]);

    // Job A: expires in 1.5 days (triggers Rule 1 for owner + creator(recruiter), and Rule 3 for savedOnlyCandidate)
    const [expiringJob] = await db
      .insert(jobs)
      .values({
        organizationId: org.id,
        createdByUserId: recruiter.id,
        title: "Platform Engineer (Expiring Soon)",
        slug: `v214a-ret-expiring-${RUN_ID}`,
        level: "middle",
        workingForm: "hybrid",
        citySlug: "ho-chi-minh",
        descriptionHtml: "<p>Platform role</p>",
        status: "published",
        publishedAt: new Date(now.getTime() - 10 * dayMs),
        firstPublishedAt: new Date(now.getTime() - 10 * dayMs),
        deadlineAt: new Date(now.getTime() + 1.5 * dayMs),
      })
      .returning();
    if (!expiringJob) throw new Error("Failed to insert expiringJob");

    const [appliedStage] = await db
      .insert(jobPipelineStages)
      .values({
        jobId: expiringJob.id,
        name: "Mới nộp",
        stageType: "applied",
        sortOrder: 0,
        isSystemLocked: true,
      })
      .returning();
    if (!appliedStage) throw new Error("Failed to insert appliedStage");

    // Both candidates saved expiringJob, but savedAndAppliedCandidate already applied
    await db.insert(savedJobs).values([
      { candidateUserId: savedOnlyCandidate.id, jobId: expiringJob.id },
      { candidateUserId: savedAndAppliedCandidate.id, jobId: expiringJob.id },
    ]);

    await db.insert(applications).values([
      {
        jobId: expiringJob.id,
        organizationId: org.id,
        candidateUserId: savedAndAppliedCandidate.id,
        currentStageId: appliedStage.id,
        lifecycleState: "active",
        createdAt: new Date(now.getTime() - 1 * dayMs), // recent (< 7d)
      },
      {
        jobId: expiringJob.id,
        organizationId: org.id,
        candidateUserId: staleApplicant1.id,
        currentStageId: appliedStage.id,
        lifecycleState: "active",
        firstRespondedAt: null,
        createdAt: new Date(now.getTime() - 8 * dayMs), // stale (>= 7d)
      },
      {
        jobId: expiringJob.id,
        organizationId: org.id,
        candidateUserId: staleApplicant2.id,
        currentStageId: appliedStage.id,
        lifecycleState: "active",
        firstRespondedAt: null,
        createdAt: new Date(now.getTime() - 9 * dayMs), // stale (>= 7d)
      },
    ]);

    const firstRun = await dispatchRetentionReminders(now);
    expect(firstRun.expiringJobsNotified).toBeGreaterThanOrEqual(2);
    expect(firstRun.unreviewedAppsNotified).toBeGreaterThanOrEqual(2);
    expect(firstRun.savedJobsNotified).toBeGreaterThanOrEqual(1);

    // Verify Rule 1 recipients for expiringJob: owner + recruiter (creator), NOT hiringManager
    const rule1Rows = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.type, RETENTION_NOTIFICATION_TYPES.JOB_EXPIRING_3D),
          sql`${notifications.payloadJson}->>'jobId' = ${expiringJob.id}`
        )
      );
    expect(rule1Rows.map((r) => r.userId).sort()).toEqual([owner.id, recruiter.id].sort());

    // Verify Rule 2 recipients for expiringJob: 1 summary each for owner + recruiter (NOT hiringManager), count = 2
    const rule2Rows = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.type, RETENTION_NOTIFICATION_TYPES.UNREVIEWED_APPS_7D),
          sql`${notifications.payloadJson}->>'jobId' = ${expiringJob.id}`
        )
      );
    expect(rule2Rows.map((r) => r.userId).sort()).toEqual([owner.id, recruiter.id].sort());
    expect(rule2Rows[0]?.payloadJson?.unreviewedCount).toBe(2);

    // Verify Rule 3 recipients for expiringJob: ONLY savedOnlyCandidate (excludes savedAndAppliedCandidate)
    const rule3Rows = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.type, RETENTION_NOTIFICATION_TYPES.SAVED_JOB_CLOSING_2D),
          sql`${notifications.payloadJson}->>'jobId' = ${expiringJob.id}`
        )
      );
    expect(rule3Rows).toHaveLength(1);
    expect(rule3Rows[0]?.userId).toBe(savedOnlyCandidate.id);

    // Second run within 7 days must be 100% idempotent (0 new notifications for expiringJob)
    await dispatchRetentionReminders(new Date(now.getTime() + 1 * dayMs));

    const rule1After = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.type, RETENTION_NOTIFICATION_TYPES.JOB_EXPIRING_3D),
          sql`${notifications.payloadJson}->>'jobId' = ${expiringJob.id}`
        )
      );
    const rule2After = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.type, RETENTION_NOTIFICATION_TYPES.UNREVIEWED_APPS_7D),
          sql`${notifications.payloadJson}->>'jobId' = ${expiringJob.id}`
        )
      );
    const rule3After = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.type, RETENTION_NOTIFICATION_TYPES.SAVED_JOB_CLOSING_2D),
          sql`${notifications.payloadJson}->>'jobId' = ${expiringJob.id}`
        )
      );

    expect(rule1After).toHaveLength(2);
    expect(rule2After).toHaveLength(2);
    expect(rule3After).toHaveLength(1);
  });
});
