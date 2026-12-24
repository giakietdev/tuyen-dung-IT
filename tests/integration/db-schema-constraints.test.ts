// @vitest-environment node
import crypto from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { closeDb, db } from "@/db";
import { activeJobWhere } from "@/db/queries/active-job-where";
import { publicVisibleReviewWhere } from "@/db/queries/public-visible-review-where";
import {
  applications,
  candidateCvs,
  companyReviews,
  interviewerAvailabilitySlots,
  jobDailyStats,
  jobs,
  moderationFilterRules,
  offers,
  organizations,
  platformSettings,
  talentInvites,
  userSanctions,
  users,
} from "@/db/schema";

const TEST_RUN_ID = crypto.randomUUID().slice(0, 8);
const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];
const createdFilterRuleIds: string[] = [];
const createdSettingKeys: string[] = [];

function getPgErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }
  const err = error as { code?: unknown; cause?: { code?: unknown } };
  if (typeof err.code === "string") {
    return err.code;
  }
  if (err.cause && typeof err.cause.code === "string") {
    return err.cause.code;
  }
  return undefined;
}

async function expectPgErrorCode(promise: Promise<unknown>, expectedCode: string): Promise<void> {
  try {
    await promise;
    expect.fail(`Expected PostgreSQL error code ${expectedCode}, but query succeeded`);
  } catch (error) {
    expect(getPgErrorCode(error)).toBe(expectedCode);
  }
}

async function createTestUser(tag: string) {
  const [user] = await db
    .insert(users)
    .values({
      email: `db-test-${TEST_RUN_ID}-${tag}@vnitjobs.me`,
      name: `Test User ${tag}`,
      emailVerified: true,
    })
    .returning();

  if (!user) {
    throw new Error("Failed to create test user");
  }
  createdUserIds.push(user.id);
  return user;
}

async function createTestOrg(
  tag: string,
  overrides: Partial<typeof organizations.$inferInsert> = {}
) {
  const [org] = await db
    .insert(organizations)
    .values({
      name: `Test Org ${tag}`,
      slug: `db-test-org-${TEST_RUN_ID}-${tag}`,
      verificationStatus: "verified",
      ...overrides,
    })
    .returning();

  if (!org) {
    throw new Error("Failed to create test organization");
  }
  createdOrgIds.push(org.id);
  return org;
}

async function createTestJob(
  organizationId: string,
  tag: string,
  overrides: Partial<typeof jobs.$inferInsert> = {}
) {
  const [job] = await db
    .insert(jobs)
    .values({
      organizationId,
      title: `Lập trình viên Đắk Lắk ${tag}`,
      slug: `db-test-job-${TEST_RUN_ID}-${tag}`,
      level: "senior",
      workingForm: "hybrid",
      citySlug: "ho-chi-minh",
      descriptionHtml: "<p>Senior TypeScript engineer</p>",
      status: "published",
      headcount: 2,
      hiredCount: 0,
      ...overrides,
    })
    .returning();

  if (!job) {
    throw new Error("Failed to create test job");
  }
  return job;
}

afterAll(async () => {
  if (createdFilterRuleIds.length > 0) {
    await db
      .delete(moderationFilterRules)
      .where(inArray(moderationFilterRules.id, createdFilterRuleIds));
  }
  if (createdSettingKeys.length > 0) {
    await db
      .delete(platformSettings)
      .where(inArray(platformSettings.key, createdSettingKeys));
  }
  if (createdOrgIds.length > 0) {
    await db.delete(organizations).where(inArray(organizations.id, createdOrgIds));
  }
  if (createdUserIds.length > 0) {
    await db.delete(users).where(inArray(users.id, createdUserIds));
  }
  await closeDb();
});

describe("PostgreSQL 46-table schema, constraints, triggers, and RLS", () => {
  it("1. provisions exactly 46 physical tables in public with 100% RLS enabled", async () => {
    const result = await db.execute<{ tablename: string; relrowsecurity: boolean }>(sql`
      SELECT c.relname AS tablename, c.relrowsecurity
      FROM pg_class AS c
      JOIN pg_namespace AS n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relkind = 'r'
      ORDER BY c.relname ASC
    `);

    const rows = result.rows;
    expect(rows).toHaveLength(46);

    const tablesWithoutRls = rows.filter((row) => !row.relrowsecurity).map((row) => row.tablename);
    expect(tablesWithoutRls).toEqual([]);
  });

  it("2. normalizes Vietnamese đ/Đ and NULL strictly via public.f_unaccent_vn", async () => {
    const result = await db.execute<{ normalized: string | null; null_result: string | null }>(sql`
      SELECT
        public.f_unaccent_vn('Lập trình viên Đắk Lắk — C++ / Node.js') AS normalized,
        public.f_unaccent_vn(NULL) AS null_result
    `);

    const row = result.rows[0];
    // PostgreSQL 16 unaccent also folds em-dash (—) to ASCII hyphen (-)
    expect(row?.normalized).toBe("lap trinh vien dak lak - c++ / node.js");
    expect(row?.null_result).toBeNull();
  });

  it("3. blocks overlapping open/booked interviewer slots (23P01) but allows adjacent & cancelled", async () => {
    const interviewer = await createTestUser("interviewer");
    const org = await createTestOrg("slots");

    await db.insert(interviewerAvailabilitySlots).values({
      organizationId: org.id,
      interviewerUserId: interviewer.id,
      startAt: new Date("2026-06-01T10:00:00Z"),
      endAt: new Date("2026-06-01T11:00:00Z"),
      status: "open",
    });

    await expectPgErrorCode(
      db.insert(interviewerAvailabilitySlots).values({
        organizationId: org.id,
        interviewerUserId: interviewer.id,
        startAt: new Date("2026-06-01T10:30:00Z"),
        endAt: new Date("2026-06-01T11:30:00Z"),
        status: "open",
      }),
      "23P01"
    );

    const [adjacentSlot] = await db
      .insert(interviewerAvailabilitySlots)
      .values({
        organizationId: org.id,
        interviewerUserId: interviewer.id,
        startAt: new Date("2026-06-01T11:00:00Z"),
        endAt: new Date("2026-06-01T12:00:00Z"),
        status: "open",
      })
      .returning();
    expect(adjacentSlot?.id).toBeTruthy();

    const [cancelledOverlap] = await db
      .insert(interviewerAvailabilitySlots)
      .values({
        organizationId: org.id,
        interviewerUserId: interviewer.id,
        startAt: new Date("2026-06-01T10:15:00Z"),
        endAt: new Date("2026-06-01T10:45:00Z"),
        status: "cancelled",
      })
      .returning();
    expect(cancelledOverlap?.status).toBe("cancelled");
  });

  it("4. enforces all 4 partial unique indexes (applications, candidate_cvs, talent_invites, offers)", async () => {
    const candidate = await createTestUser("candidate-partial");
    const org = await createTestOrg("partial");
    const job = await createTestJob(org.id, "partial");

    // 4a. applications: 1 active per (job_id, candidate_user_id), but rejected + active allowed
    await db.insert(applications).values({
      jobId: job.id,
      organizationId: org.id,
      candidateUserId: candidate.id,
      lifecycleState: "rejected",
    });
    const [activeApp] = await db
      .insert(applications)
      .values({
        jobId: job.id,
        organizationId: org.id,
        candidateUserId: candidate.id,
        lifecycleState: "active",
      })
      .returning();
    expect(activeApp?.id).toBeTruthy();

    await expectPgErrorCode(
      db.insert(applications).values({
        jobId: job.id,
        organizationId: org.id,
        candidateUserId: candidate.id,
        lifecycleState: "active",
      }),
      "23505"
    );

    // 4b. candidate_cvs: max 1 default CV per user
    await db.insert(candidateCvs).values({
      candidateUserId: candidate.id,
      label: "CV Backend",
      storageKey: `cvs/${TEST_RUN_ID}/1.pdf`,
      originalFilename: "cv-1.pdf",
      fileSizeBytes: 1024,
      sha256Hash: "hash-1",
      isDefault: true,
    });
    await db.insert(candidateCvs).values({
      candidateUserId: candidate.id,
      label: "CV Fullstack",
      storageKey: `cvs/${TEST_RUN_ID}/2.pdf`,
      originalFilename: "cv-2.pdf",
      fileSizeBytes: 2048,
      sha256Hash: "hash-2",
      isDefault: false,
    });
    await expectPgErrorCode(
      db.insert(candidateCvs).values({
        candidateUserId: candidate.id,
        label: "CV Duplicate Default",
        storageKey: `cvs/${TEST_RUN_ID}/3.pdf`,
        originalFilename: "cv-3.pdf",
        fileSizeBytes: 2048,
        sha256Hash: "hash-3",
        isDefault: true,
      }),
      "23505"
    );

    // 4c. talent_invites: max 1 pending invite per (organization_id, candidate_user_id)
    const futureExpiry = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
    await db.insert(talentInvites).values({
      organizationId: org.id,
      jobId: job.id,
      candidateUserId: candidate.id,
      messagePlain: "First declined invite",
      status: "declined",
      expiresAt: futureExpiry,
    });
    await db.insert(talentInvites).values({
      organizationId: org.id,
      jobId: job.id,
      candidateUserId: candidate.id,
      messagePlain: "Active pending invite",
      status: "pending",
      expiresAt: futureExpiry,
    });
    await expectPgErrorCode(
      db.insert(talentInvites).values({
        organizationId: org.id,
        jobId: job.id,
        candidateUserId: candidate.id,
        messagePlain: "Duplicate pending invite",
        status: "pending",
        expiresAt: futureExpiry,
      }),
      "23505"
    );

    // 4d. offers: max 1 pending offer per application_id
    if (!activeApp) {
      throw new Error("Expected activeApp to exist");
    }
    await db.insert(offers).values({
      applicationId: activeApp.id,
      salaryAmount: 45_000_000,
      status: "declined",
      expiresAt: futureExpiry,
    });
    await db.insert(offers).values({
      applicationId: activeApp.id,
      salaryAmount: 50_000_000,
      status: "pending",
      expiresAt: futureExpiry,
    });
    await expectPgErrorCode(
      db.insert(offers).values({
        applicationId: activeApp.id,
        salaryAmount: 55_000_000,
        status: "pending",
        expiresAt: futureExpiry,
      }),
      "23505"
    );
  });

  it("5. prevents duplicate verified_email_domains across active orgs and allows reuse after soft delete", async () => {
    const domain = `fpt-${TEST_RUN_ID}.com`;
    const org1 = await createTestOrg("domain-1", {
      verifiedEmailDomains: [domain],
    });
    const org2 = await createTestOrg("domain-2");

    await expectPgErrorCode(
      db
        .update(organizations)
        .set({ verifiedEmailDomains: [domain.toUpperCase()] })
        .where(eq(organizations.id, org2.id)),
      "23505"
    );

    await db
      .update(organizations)
      .set({ deletedAt: new Date() })
      .where(eq(organizations.id, org1.id));

    const [updatedOrg2] = await db
      .update(organizations)
      .set({ verifiedEmailDomains: [domain] })
      .where(eq(organizations.id, org2.id))
      .returning();

    expect(updatedOrg2?.verifiedEmailDomains).toEqual([domain]);
  });

  it("6. filters publicly visible active jobs strictly via activeJobWhere(now)", async () => {
    const now = new Date("2026-06-15T12:00:00Z");
    const futureDeadline = new Date("2026-07-15T12:00:00Z");
    const pastDeadline = new Date("2026-06-01T12:00:00Z");

    const verifiedOrg = await createTestOrg("active-verified", {
      verificationStatus: "verified",
    });
    const pendingOrg = await createTestOrg("active-pending", {
      verificationStatus: "pending",
    });
    const bannedOrg = await createTestOrg("active-banned", {
      verificationStatus: "verified",
      bannedAt: new Date("2026-06-10T00:00:00Z"),
    });

    const visibleJobWithDeadline = await createTestJob(verifiedOrg.id, "visible-deadline", {
      status: "published",
      deadlineAt: futureDeadline,
      headcount: 2,
      hiredCount: 1,
    });
    const visibleJobNoDeadline = await createTestJob(verifiedOrg.id, "visible-open", {
      status: "published",
      deadlineAt: null,
      headcount: 1,
      hiredCount: 0,
    });
    const expiredJob = await createTestJob(verifiedOrg.id, "expired", {
      status: "published",
      deadlineAt: pastDeadline,
    });
    const filledJob = await createTestJob(verifiedOrg.id, "filled", {
      status: "published",
      deadlineAt: futureDeadline,
      headcount: 1,
      hiredCount: 1,
    });
    const draftJob = await createTestJob(verifiedOrg.id, "draft", {
      status: "draft",
      deadlineAt: futureDeadline,
    });
    const deletedJob = await createTestJob(verifiedOrg.id, "deleted", {
      status: "published",
      deletedAt: now,
    });
    const unverifiedOrgJob = await createTestJob(pendingOrg.id, "unverified-org", {
      status: "published",
      deadlineAt: futureDeadline,
    });
    const bannedOrgJob = await createTestJob(bannedOrg.id, "banned-org", {
      status: "published",
      deadlineAt: futureDeadline,
    });

    const candidateJobIds = [
      visibleJobWithDeadline.id,
      visibleJobNoDeadline.id,
      expiredJob.id,
      filledJob.id,
      draftJob.id,
      deletedJob.id,
      unverifiedOrgJob.id,
      bannedOrgJob.id,
    ];

    const rows = await db
      .select({ id: jobs.id })
      .from(jobs)
      .innerJoin(organizations, eq(jobs.organizationId, organizations.id))
      .where(and(inArray(jobs.id, candidateJobIds), activeJobWhere(now)));

    const returnedIds = rows.map((row) => row.id).sort();
    const expectedIds = [visibleJobWithDeadline.id, visibleJobNoDeadline.id].sort();
    expect(returnedIds).toEqual(expectedIds);
  });

  it("7. enforces company_reviews CHECK constraints, triple nullifier uniqueness, and publicVisibleReviewWhere(now)", async () => {
    const now = new Date("2026-06-15T12:00:00Z");
    const coarseDay = new Date("2026-06-15T00:00:00Z");
    const org = await createTestOrg("reviews-constraints");

    const baseWorkplace = {
      organizationId: org.id,
      proofTier: "verified_employee" as const,
      reviewTrack: "workplace" as const,
      status: "published" as const,
      overallRating: 4,
      isRecommended: true,
      ratingSalary: 4,
      ratingTraining: 4,
      ratingManagement: 4,
      ratingCulture: 4,
      ratingWorkspace: 4,
      titlePlain: "Môi trường làm việc ổn định và minh bạch",
      prosPlain: "Đồng nghiệp thân thiện, quy trình review code kỹ lưỡng, thiết bị làm việc tốt.",
      consPlain: "Đôi khi sprint cuối quý hơi căng nhưng quản lý hỗ trợ cân đối lịch nghỉ bù.",
      userNullifierHash: `u-${TEST_RUN_ID}-1`,
      emailNullifierHash: `e-${TEST_RUN_ID}-1`,
      proofNullifierHash: `p-${TEST_RUN_ID}-1`,
      visibleAt: new Date("2026-06-14T02:00:00Z"),
      createdAt: coarseDay,
      updatedAt: coarseDay,
    };

    // 7a. Rejects published review with non-null abuse_escrow_token_hash (23514)
    await expectPgErrorCode(
      db.insert(companyReviews).values({
        ...baseWorkplace,
        abuseEscrowTokenHash: "must-be-null-when-published",
      }),
      "23514"
    );

    // 7b. Rejects sub-day created_at timestamp (23514)
    await expectPgErrorCode(
      db.insert(companyReviews).values({
        ...baseWorkplace,
        createdAt: new Date("2026-06-15T08:30:00Z"),
      }),
      "23514"
    );

    // 7c. Rejects mixed workplace + interview sub-ratings or missing required sub-rating (23514)
    await expectPgErrorCode(
      db.insert(companyReviews).values({
        ...baseWorkplace,
        ratingJdAccuracy: 5,
      }),
      "23514"
    );
    await expectPgErrorCode(
      db.insert(companyReviews).values({
        ...baseWorkplace,
        ratingSalary: null,
      }),
      "23514"
    );

    // 7d. Valid published visible review + future-queued review
    const [visibleReview] = await db.insert(companyReviews).values(baseWorkplace).returning();
    expect(visibleReview?.id).toBeTruthy();

    // Duplicate user nullifier on non-withdrawn review rejected (23505)
    await expectPgErrorCode(
      db.insert(companyReviews).values({
        ...baseWorkplace,
        emailNullifierHash: `e-${TEST_RUN_ID}-2`,
        proofNullifierHash: `p-${TEST_RUN_ID}-2`,
      }),
      "23505"
    );

    const [queuedReview] = await db
      .insert(companyReviews)
      .values({
        ...baseWorkplace,
        proofTier: "verified_interviewee",
        reviewTrack: "interview",
        ratingSalary: null,
        ratingTraining: null,
        ratingManagement: null,
        ratingCulture: null,
        ratingWorkspace: null,
        ratingJdAccuracy: 5,
        ratingInterviewerRespect: 5,
        ratingProcessTransparency: 4,
        userNullifierHash: `u-${TEST_RUN_ID}-2`,
        emailNullifierHash: `e-${TEST_RUN_ID}-2`,
        proofNullifierHash: `p-${TEST_RUN_ID}-2`,
        visibleAt: new Date("2026-06-18T02:00:00Z"),
      })
      .returning();
    expect(queuedReview?.id).toBeTruthy();

    const visibleRows = await db
      .select({ id: companyReviews.id })
      .from(companyReviews)
      .innerJoin(organizations, eq(companyReviews.organizationId, organizations.id))
      .where(and(eq(companyReviews.organizationId, org.id), publicVisibleReviewWhere(now)));

    expect(visibleRows.map((row) => row.id)).toEqual([visibleReview?.id]);
  });

  it("8. enforces job_daily_stats constraints (CHECK views >= 0, composite PK, ON DELETE CASCADE) and jobs.paused_at", async () => {
    const org = await createTestOrg("daily-stats");
    const pausedAt = new Date("2026-06-20T09:30:00Z");
    const job = await createTestJob(org.id, "daily-stats", {
      status: "paused",
      pausedByEmployer: true,
      pausedAt,
    });

    expect(job.pausedAt?.toISOString()).toBe(pausedAt.toISOString());

    // 8a. Rejects negative views via chk_job_daily_stats_views_gte_0 (23514)
    await expectPgErrorCode(
      db.insert(jobDailyStats).values({
        jobId: job.id,
        statDate: "2026-06-20",
        views: -1,
      }),
      "23514"
    );

    // 8b. Inserts valid daily stat and enforces composite PK (job_id, stat_date) (23505)
    const [insertedStat] = await db
      .insert(jobDailyStats)
      .values({
        jobId: job.id,
        statDate: "2026-06-20",
        views: 15,
      })
      .returning();
    expect(insertedStat?.views).toBe(15);

    await expectPgErrorCode(
      db.insert(jobDailyStats).values({
        jobId: job.id,
        statDate: "2026-06-20",
        views: 20,
      }),
      "23505"
    );

    // 8c. Cascades deletion when parent job is removed
    await db.delete(jobs).where(eq(jobs.id, job.id));

    const remainingStats = await db
      .select({ jobId: jobDailyStats.jobId })
      .from(jobDailyStats)
      .where(eq(jobDailyStats.jobId, job.id));
    expect(remainingStats).toEqual([]);
  });

  it("9. enforces v2.14-B constraints (users.ban_expires_at, moderation_filter_rules, user_sanctions, platform_settings) and idempotent seeds", async () => {
    const sanctionedUser = await createTestUser("v214b-sanctions");
    const bannedAt = new Date("2026-06-20T10:00:00Z");
    const banExpiresAt = new Date("2026-06-27T10:00:00Z");

    // 9a. users.ban_expires_at requires banned_at IS NOT NULL (23514)
    await expectPgErrorCode(
      db
        .update(users)
        .set({ banExpiresAt })
        .where(eq(users.id, sanctionedUser.id)),
      "23514"
    );

    const [timedBannedUser] = await db
      .update(users)
      .set({ bannedAt, banExpiresAt, banReason: "Timed ban check" })
      .where(eq(users.id, sanctionedUser.id))
      .returning();
    expect(timedBannedUser?.banExpiresAt?.toISOString()).toBe(banExpiresAt.toISOString());

    // 9b. moderation_filter_rules: CHECK category/severity + unique (normalized_term, category) + 8 seeded discrimination rules
    const seededRules = await db
      .select({
        normalizedTerm: moderationFilterRules.normalizedTerm,
        severity: moderationFilterRules.severity,
        matchUnaccented: moderationFilterRules.matchUnaccented,
      })
      .from(moderationFilterRules)
      .where(eq(moderationFilterRules.category, "discrimination"));
    expect(seededRules.length).toBeGreaterThanOrEqual(8);
    expect(seededRules.some((r) => r.normalizedTerm === "chi tuyen nam" && r.severity === "severe")).toBe(true);
    expect(seededRules.some((r) => r.normalizedTerm === "uu tien nam gioi" && r.severity === "mild")).toBe(true);

    const uniqueTerm = `test-rule-${TEST_RUN_ID}`;
    const [insertedRule] = await db
      .insert(moderationFilterRules)
      .values({
        term: uniqueTerm,
        normalizedTerm: uniqueTerm,
        category: "custom_blocked",
        severity: "mild",
        matchUnaccented: true,
      })
      .returning();
    if (insertedRule) {
      createdFilterRuleIds.push(insertedRule.id);
    }

    await expectPgErrorCode(
      db.insert(moderationFilterRules).values({
        term: uniqueTerm,
        normalizedTerm: uniqueTerm,
        category: "custom_blocked",
        severity: "severe",
        matchUnaccented: true,
      }),
      "23505"
    );

    await expectPgErrorCode(
      db.insert(moderationFilterRules).values({
        term: `bad-cat-${TEST_RUN_ID}`,
        normalizedTerm: `bad-cat-${TEST_RUN_ID}`,
        category: "invalid_category" as never,
        severity: "severe",
      }),
      "23514"
    );

    await expectPgErrorCode(
      db.insert(moderationFilterRules).values({
        term: `bad-sev-${TEST_RUN_ID}`,
        normalizedTerm: `bad-sev-${TEST_RUN_ID}`,
        category: "custom_blocked",
        severity: "critical" as never,
      }),
      "23514"
    );

    // 9c. user_sanctions: CHECK scope, CHECK expires_at > starts_at, partial unique active (user_id, scope)
    const startsAt = new Date("2026-06-20T12:00:00Z");
    await expectPgErrorCode(
      db.insert(userSanctions).values({
        userId: sanctionedUser.id,
        scope: "invalid_scope" as never,
        reasonPlain: "Invalid scope",
        startsAt,
      }),
      "23514"
    );

    await expectPgErrorCode(
      db.insert(userSanctions).values({
        userId: sanctionedUser.id,
        scope: "apply_block",
        reasonPlain: "Expiry before startsAt",
        startsAt,
        expiresAt: new Date("2026-06-20T11:00:00Z"),
      }),
      "23514"
    );

    const [activeSanction] = await db
      .insert(userSanctions)
      .values({
        userId: sanctionedUser.id,
        scope: "apply_block",
        reasonPlain: "Spamming applications",
        startsAt,
        expiresAt: new Date("2026-06-27T12:00:00Z"),
      })
      .returning();
    expect(activeSanction?.id).toBeTruthy();

    // Duplicate unrevoked sanction for same (user_id, scope) rejected (23505)
    await expectPgErrorCode(
      db.insert(userSanctions).values({
        userId: sanctionedUser.id,
        scope: "apply_block",
        reasonPlain: "Duplicate active sanction",
        startsAt,
      }),
      "23505"
    );

    // Once revoked, a new active sanction for the same scope is allowed
    if (!activeSanction) {
      throw new Error("Expected activeSanction to exist");
    }
    await db
      .update(userSanctions)
      .set({ revokedAt: new Date("2026-06-21T00:00:00Z"), revokeReasonPlain: "Appeal accepted" })
      .where(eq(userSanctions.id, activeSanction.id));

    const [reappliedSanction] = await db
      .insert(userSanctions)
      .values({
        userId: sanctionedUser.id,
        scope: "apply_block",
        reasonPlain: "Repeat violation",
        startsAt: new Date("2026-06-22T00:00:00Z"),
      })
      .returning();
    expect(reappliedSanction?.id).toBeTruthy();

    // 9d. platform_settings: CHECK key regex + seeded default rows
    await expectPgErrorCode(
      db.insert(platformSettings).values({
        key: "Invalid-Key!",
        valueJson: { test: true },
      }),
      "23514"
    );

    const customSettingKey = `test_setting_${TEST_RUN_ID.replace(/-/g, "_")}`;
    const [insertedSetting] = await db
      .insert(platformSettings)
      .values({
        key: customSettingKey,
        valueJson: { ok: true },
      })
      .returning();
    if (insertedSetting) {
      createdSettingKeys.push(insertedSetting.key);
    }

    const seededSettings = await db
      .select({ key: platformSettings.key, valueJson: platformSettings.valueJson })
      .from(platformSettings)
      .where(inArray(platformSettings.key, ["maintenance_mode", "trust_graduation"]));

    const settingsByKey = new Map(seededSettings.map((row) => [row.key, row.valueJson]));
    expect(settingsByKey.get("maintenance_mode")).toMatchObject({
      enabled: false,
      retryAfterSeconds: 300,
    });
    expect(settingsByKey.get("trust_graduation")).toMatchObject({
      firstNJobsRequireReview: 2,
    });
  });
});
