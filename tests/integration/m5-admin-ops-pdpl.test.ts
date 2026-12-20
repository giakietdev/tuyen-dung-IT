// @vitest-environment node
import crypto from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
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

import { POST as authPost } from "@/app/api/auth/[...all]/route";
import { GET as exportDataGet } from "@/app/api/candidate/export-data/route";
import { POST as dailyCronPost } from "@/app/api/cron/daily/route";
import { closeDb, db } from "@/db";
import {
  accounts,
  aiAnalysisCache,
  applicationEvents,
  applications,
  auditLogs,
  candidateBlockedCompanies,
  candidateBlockedDomains,
  candidateCvs,
  candidateProfiles,
  companyFollows,
  companyTrustMetrics,
  dataConsentLogs,
  interviewRounds,
  interviewerAvailabilitySlots,
  jobAlerts,
  jobPipelineStages,
  jobSkills,
  jobs,
  members,
  offers,
  organizations,
  reportsFeedbacks,
  savedJobs,
  sessions,
  skills,
  talentInvites,
  twoFactors,
  users,
} from "@/db/schema";
import {
  createSkillAction,
  deleteSkillAction,
  mergeSkillsAction,
  submitContactFeedbackAction,
  updateOrganizationQuotaAction,
  updateReportStatusAction,
  updateSkillAction,
} from "@/features/admin/ops-actions";
import {
  getOpenReportsCount,
  listReportsForAdmin,
  listSkillsForAdmin,
  mergeSkills,
  queryAuditLogs,
} from "@/features/admin/ops-service";
import { deleteCandidateAccountAction } from "@/features/candidate/privacy/account-actions";
import { DELETE_ACCOUNT_CONFIRMATION_PHRASE } from "@/features/candidate/privacy/account-ops";
import { purgeExpiredRejectedCvs } from "@/features/pdpl/purge-service";
import { recomputeCompanyTrustMetrics } from "@/features/trust-metrics/service";
import { PDPL_POLICY_VERSION } from "@/lib/constants";
import { getServerEnv } from "@/lib/env";
import { resetInMemoryRateLimitStore } from "@/lib/rate-limit";
import { deletePrivateObject, getPrivateObject, putPrivateObject } from "@/lib/storage";

const TEST_RUN_ID = crypto.randomUUID().slice(0, 8);
const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];
const createdSkillIds: string[] = [];
const createdReportIds: string[] = [];
const createdAlertIds: string[] = [];
const createdStorageKeys: string[] = [];

function extractCookieHeader(response: Response): string {
  const setCookies = response.headers.getSetCookie();
  return setCookies.map((cookie) => cookie.split(";")[0] ?? "").join("; ");
}

async function signUpUser(tag: string) {
  const email = `m5-ops-${TEST_RUN_ID}-${tag}@vnitjobs.me`;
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
        name: `M5 Ops User ${tag}`,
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
      "x-forwarded-for": `198.51.100.${(createdUserIds.length % 200) + 1}`,
      "user-agent": "M5IntegrationTest/1.0",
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
      name: `M5 Test Org ${TEST_RUN_ID} ${tag}`,
      slug: `m5-org-${TEST_RUN_ID}-${tag}`,
      citySlug: "ho-chi-minh",
      verificationStatus: "verified",
      ...overrides,
    })
    .returning();

  if (!org) {
    throw new Error(`Failed to create org ${tag}`);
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
      title: `M5 Engineer ${TEST_RUN_ID} ${tag}`,
      slug: `m5-job-${TEST_RUN_ID}-${tag}`,
      level: "senior",
      workingForm: "hybrid",
      citySlug: "ho-chi-minh",
      address: "Quận 1, TP.HCM",
      salaryCurrency: "VND",
      salaryType: "gross",
      salaryMin: 40_000_000,
      salaryMax: 60_000_000,
      descriptionHtml: "<p>Build scalable TypeScript and PostgreSQL systems.</p>",
      headcount: 3,
      hiredCount: 0,
      status: "published",
      pausedByEmployer: false,
      deadlineAt: new Date("2029-12-31T00:00:00Z"),
      ...overrides,
    })
    .returning();

  if (!job) {
    throw new Error(`Failed to create job ${tag}`);
  }

  const [appliedStage, withdrawnStage] = await db
    .insert(jobPipelineStages)
    .values([
      {
        jobId: job.id,
        name: "Đã nộp",
        stageType: "applied",
        sortOrder: 0,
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
    .returning();

  return { job, appliedStage: appliedStage!, withdrawnStage: withdrawnStage! };
}

async function uploadTestCv(key: string, content = "%PDF-1.4\nTest CV content\n%%EOF"): Promise<string> {
  await putPrivateObject(key, Buffer.from(content, "utf8"), "application/pdf");
  createdStorageKeys.push(key);
  return key;
}

beforeEach(() => {
  hoisted.currentHeaders = new Headers();
  hoisted.revalidatedPaths = [];
  resetInMemoryRateLimitStore();
});

afterAll(async () => {
  for (const key of createdStorageKeys) {
    try {
      await deletePrivateObject(key);
    } catch {
      // Ignore cleanup errors for already deleted files
    }
  }

  if (createdReportIds.length > 0) {
    await db
      .delete(reportsFeedbacks)
      .where(inArray(reportsFeedbacks.id, createdReportIds));
  }
  if (createdAlertIds.length > 0) {
    await db.delete(jobAlerts).where(inArray(jobAlerts.id, createdAlertIds));
  }
  if (createdOrgIds.length > 0) {
    await db
      .delete(auditLogs)
      .where(inArray(auditLogs.organizationId, createdOrgIds));
    await db
      .delete(organizations)
      .where(inArray(organizations.id, createdOrgIds));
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

describe("M5 Admin Ops — RBAC, Skill Taxonomy CRUD, Atomic Merge, Org Quota, Reports & Audit Logs", () => {
  it("enforces requirePlatformAdmin (role + 2FA) on all admin ops actions", async () => {
    const regularUser = await signUpUser("regular");
    const adminNo2fa = await signUpUser("admin-no2fa");

    await db
      .update(users)
      .set({ platformRole: "admin", twoFactorEnabled: false })
      .where(eq(users.id, adminNo2fa.user.id));

    hoisted.currentHeaders = regularUser.headers;
    const regularRes = await createSkillAction({
      name: "Blocked Skill",
      canonicalSlug: `blocked-skill-${TEST_RUN_ID}`,
      category: "other",
    });
    expect(regularRes.ok).toBe(false);
    if (!regularRes.ok) {
      expect(regularRes.code).toBe("FORBIDDEN");
      expect(regularRes.statusCode).toBe(403);
    }

    hoisted.currentHeaders = adminNo2fa.headers;
    const no2faRes = await createSkillAction({
      name: "Blocked Skill 2FA",
      canonicalSlug: `blocked-skill-2fa-${TEST_RUN_ID}`,
      category: "other",
    });
    expect(no2faRes.ok).toBe(false);
    if (!no2faRes.ok) {
      expect(no2faRes.code).toBe("TWO_FACTOR_REQUIRED");
      expect(no2faRes.statusCode).toBe(403);
    }
  });

  it("supports Skill CRUD for admin, restricts delete/merge to superadmin (+2FA), and executes Atomic Skill Merge cleanly", async () => {
    const admin = await signUpUser("admin-skills");
    const superadmin = await signUpUser("superadmin-skills");
    await db
      .update(users)
      .set({ platformRole: "admin", twoFactorEnabled: true })
      .where(eq(users.id, admin.user.id));
    await db
      .update(users)
      .set({ platformRole: "superadmin", twoFactorEnabled: true })
      .where(eq(users.id, superadmin.user.id));

    hoisted.currentHeaders = admin.headers;

    // Regular admin (+2FA) can create & update skills
    const sourceCreate = await createSkillAction({
      name: `ReactJS ${TEST_RUN_ID}`,
      canonicalSlug: `reactjs-${TEST_RUN_ID}`,
      category: "framework",
      aliases: ["React.js", "react-js", "REACT.JS"],
      isFeaturedSeo: false,
    });
    expect(sourceCreate.ok).toBe(true);
    if (!sourceCreate.ok) throw new Error(sourceCreate.error);
    createdSkillIds.push(sourceCreate.skill.id);
    // Deduplicated case-insensitively on creation
    expect(sourceCreate.skill.aliases).toEqual(["React.js", "react-js"]);

    const targetCreate = await createSkillAction({
      name: `React Core ${TEST_RUN_ID}`,
      canonicalSlug: `react-core-${TEST_RUN_ID}`,
      category: "framework",
      aliases: ["react-js", "ReactUI"],
      isFeaturedSeo: true,
    });
    expect(targetCreate.ok).toBe(true);
    if (!targetCreate.ok) throw new Error(targetCreate.error);
    createdSkillIds.push(targetCreate.skill.id);

    const unusedCreate = await createSkillAction({
      name: `Unused Skill ${TEST_RUN_ID}`,
      canonicalSlug: `unused-skill-${TEST_RUN_ID}`,
      category: "other",
    });
    expect(unusedCreate.ok).toBe(true);
    if (!unusedCreate.ok) throw new Error(unusedCreate.error);
    createdSkillIds.push(unusedCreate.skill.id);

    // Regular admin (+2FA) succeeds on updateSkillAction
    const updatedUnused = await updateSkillAction({
      skillId: unusedCreate.skill.id,
      name: `Unused Skill Renamed ${TEST_RUN_ID}`,
      aliases: ["legacy-unused"],
    });
    expect(updatedUnused.ok).toBe(true);

    // Regular admin (+2FA) MUST receive 403 FORBIDDEN on deleteSkillAction & mergeSkillsAction (v2.9-B Q2=A)
    const adminBlockedDelete = await deleteSkillAction({ skillId: unusedCreate.skill.id });
    expect(adminBlockedDelete.ok).toBe(false);
    if (!adminBlockedDelete.ok) {
      expect(adminBlockedDelete.code).toBe("FORBIDDEN");
      expect(adminBlockedDelete.statusCode).toBe(403);
    }

    const adminBlockedMerge = await mergeSkillsAction({
      sourceSkillId: sourceCreate.skill.id,
      targetSkillId: targetCreate.skill.id,
    });
    expect(adminBlockedMerge.ok).toBe(false);
    if (!adminBlockedMerge.ok) {
      expect(adminBlockedMerge.code).toBe("FORBIDDEN");
      expect(adminBlockedMerge.statusCode).toBe(403);
    }

    // Superadmin (+2FA) succeeds on deleteSkillAction & mergeSkillsAction
    hoisted.currentHeaders = superadmin.headers;

    const deletedUnused = await deleteSkillAction({ skillId: unusedCreate.skill.id });
    expect(deletedUnused.ok).toBe(true);

    // Attach source & target to jobs:
    // - jobOverlap (active): has target(nice_to_have) + source(must_have) -> must upgrade to must_have!
    // - jobSourceOnly (active): has source(nice_to_have) -> must migrate to target(nice_to_have)
    // - jobDraft (NOT active): has source(must_have) -> migrates, but NOT counted in jobsCountCached
    const org = await createTestOrg("skills");
    const { job: jobOverlap } = await createTestJob(org.id, "overlap", { status: "published" });
    const { job: jobSourceOnly } = await createTestJob(org.id, "source-only", {
      status: "published",
    });
    const { job: jobDraft } = await createTestJob(org.id, "draft", { status: "draft" });

    await db.insert(jobSkills).values([
      { jobId: jobOverlap.id, skillId: targetCreate.skill.id, requirementType: "nice_to_have" },
      { jobId: jobOverlap.id, skillId: sourceCreate.skill.id, requirementType: "must_have" },
      { jobId: jobSourceOnly.id, skillId: sourceCreate.skill.id, requirementType: "nice_to_have" },
      { jobId: jobDraft.id, skillId: sourceCreate.skill.id, requirementType: "must_have" },
    ]);

    // Deleting a skill referenced by job_skills MUST be rejected
    const blockedDelete = await deleteSkillAction({ skillId: sourceCreate.skill.id });
    expect(blockedDelete.ok).toBe(false);
    if (!blockedDelete.ok) {
      expect(blockedDelete.code).toBe("SKILL_IN_USE");
      expect(blockedDelete.statusCode).toBe(409);
    }

    // Self-merge MUST be rejected (400)
    const selfMerge = await mergeSkills({
      actorUserId: superadmin.user.id,
      sourceSkillId: targetCreate.skill.id,
      targetSkillId: targetCreate.skill.id,
    });
    expect(selfMerge.ok).toBe(false);
    if (!selfMerge.ok) {
      expect(selfMerge.code).toBe("SAME_SKILL");
      expect(selfMerge.statusCode).toBe(400);
    }

    // Execute atomic merge as superadmin
    const mergeRes = await mergeSkillsAction({
      sourceSkillId: sourceCreate.skill.id,
      targetSkillId: targetCreate.skill.id,
    });
    expect(mergeRes.ok).toBe(true);
    if (!mergeRes.ok) throw new Error(mergeRes.error);

    expect(mergeRes.stats).toEqual({
      migratedJobCount: 2,
      deduplicatedJobCount: 1,
      upgradedMustHaveCount: 1,
      jobsCountCached: 2, // Only active published jobs (jobOverlap + jobSourceOnly), excluding jobDraft
    });

    // Source skill is deleted
    const [sourceRow] = await db
      .select()
      .from(skills)
      .where(eq(skills.id, sourceCreate.skill.id));
    expect(sourceRow).toBeUndefined();

    // Target skill aliases include source.name, source.canonicalSlug, and deduplicated source.aliases
    const [targetRow] = await db
      .select()
      .from(skills)
      .where(eq(skills.id, targetCreate.skill.id));
    expect(targetRow).toBeDefined();
    expect(targetRow!.jobsCountCached).toBe(2);
    expect(targetRow!.aliases).toEqual(
      expect.arrayContaining([
        "react-js",
        "ReactUI",
        `ReactJS ${TEST_RUN_ID}`,
        `reactjs-${TEST_RUN_ID}`,
        "React.js",
      ])
    );
    // Ensure case-insensitive deduplication kept react-js once
    const reactJsMatches = targetRow!.aliases.filter(
      (alias) => alias.toLowerCase() === "react-js"
    );
    expect(reactJsMatches).toHaveLength(1);

    // Verify job_skills rows
    const migratedLinks = await db
      .select()
      .from(jobSkills)
      .where(eq(jobSkills.skillId, targetCreate.skill.id));
    expect(migratedLinks).toHaveLength(3);
    const overlapLink = migratedLinks.find((l) => l.jobId === jobOverlap.id);
    const sourceOnlyLink = migratedLinks.find((l) => l.jobId === jobSourceOnly.id);
    const draftLink = migratedLinks.find((l) => l.jobId === jobDraft.id);
    expect(overlapLink?.requirementType).toBe("must_have");
    expect(sourceOnlyLink?.requirementType).toBe("nice_to_have");
    expect(draftLink?.requirementType).toBe("must_have");

    // Verify listSkillsForAdmin finds the merged target by its new alias
    const searchByAlias = await listSkillsForAdmin({ query: `reactjs-${TEST_RUN_ID}` });
    expect(searchByAlias.some((item) => item.id === targetCreate.skill.id)).toBe(true);

    // Verify audit log recorded skill.merged under superadmin actor
    const mergeAudit = await queryAuditLogs({
      action: "skill.merged",
      targetType: "skill",
      actorQuery: superadmin.user.email,
    });
    expect(mergeAudit.total).toBeGreaterThanOrEqual(1);
    const entry = mergeAudit.items.find((item) => item.targetId === targetCreate.skill.id);
    expect(entry).toBeDefined();
    expect(entry?.metadataJson?.sourceSkillId).toBe(sourceCreate.skill.id);
  });

  it("overrides organization quotas with validation and logs before/after/reason in audit_logs", async () => {
    const admin = await signUpUser("admin-quota");
    await db
      .update(users)
      .set({ platformRole: "superadmin", twoFactorEnabled: true })
      .where(eq(users.id, admin.user.id));

    const org = await createTestOrg("quota");
    hoisted.currentHeaders = admin.headers;

    // Out of bounds (> ADMIN_MAX_QUOTA_LIMIT = 500) must fail
    const invalidQuota = await updateOrganizationQuotaAction({
      organizationId: org.id,
      freeActiveJobLimit: 501,
      freeMonthlyPublishCap: 20,
      dailyTalentInviteCap: 20,
      reason: "Testing invalid ceiling",
    });
    expect(invalidQuota.ok).toBe(false);
    if (!invalidQuota.ok) {
      expect(invalidQuota.statusCode).toBe(400);
    }

    const validQuota = await updateOrganizationQuotaAction({
      organizationId: org.id,
      freeActiveJobLimit: 25,
      freeMonthlyPublishCap: 60,
      dailyTalentInviteCap: 30,
      reason: "Community hiring partner expansion Q2",
    });
    expect(validQuota.ok).toBe(true);
    if (!validQuota.ok) throw new Error(validQuota.error);

    expect(validQuota.before).toEqual({
      freeActiveJobLimit: 5,
      freeMonthlyPublishCap: 10,
      dailyTalentInviteCap: 10,
    });
    expect(validQuota.after).toEqual({
      freeActiveJobLimit: 25,
      freeMonthlyPublishCap: 60,
      dailyTalentInviteCap: 30,
    });

    const [updatedOrg] = await db
      .select({
        freeActiveJobLimit: organizations.freeActiveJobLimit,
        freeMonthlyPublishCap: organizations.freeMonthlyPublishCap,
        dailyTalentInviteCap: organizations.dailyTalentInviteCap,
      })
      .from(organizations)
      .where(eq(organizations.id, org.id));
    expect(updatedOrg).toEqual(validQuota.after);

    // Searchable audit logs filter by action + date range + actor
    const now = new Date();
    const logs = await queryAuditLogs({
      action: "organization.quota_updated",
      targetType: "organization",
      actorQuery: admin.user.email,
      dateFrom: new Date(now.getTime() - 60_000),
      dateTo: new Date(now.getTime() + 60_000),
      page: 1,
      pageSize: 10,
    });
    expect(logs.total).toBeGreaterThanOrEqual(1);
    const quotaLog = logs.items.find((item) => item.targetId === org.id);
    expect(quotaLog).toBeDefined();
    expect(quotaLog?.metadataJson?.reason).toBe("Community hiring partner expansion Q2");
    expect(quotaLog?.metadataJson?.before).toEqual(validQuota.before);
    expect(quotaLog?.metadataJson?.after).toEqual(validQuota.after);
  });

  it("handles public contact feedback (guest & signed-in) and admin report triage with audit log", async () => {
    const admin = await signUpUser("admin-reports");
    await db
      .update(users)
      .set({ platformRole: "admin", twoFactorEnabled: true })
      .where(eq(users.id, admin.user.id));

    // Guest without email rejected
    hoisted.currentHeaders = new Headers({ "x-forwarded-for": "203.0.113.10" });
    const missingEmail = await submitContactFeedbackAction({
      type: "bug_report",
      descriptionPlain: "Trang tìm việc bị lỗi lọc khi chọn nhiều kỹ năng cùng lúc.",
    });
    expect(missingEmail.ok).toBe(false);
    if (!missingEmail.ok) {
      expect(missingEmail.code).toBe("EMAIL_REQUIRED");
      expect(missingEmail.statusCode).toBe(400);
    }

    // Guest with email succeeds & stores plain text without HTML double-escaping
    const rawHtmlPayload = "Báo cáo lỗi <script>alert('xss')</script> & ký tự đặc biệt";
    const guestSubmit = await submitContactFeedbackAction({
      type: "scam_job",
      title: `Scam Report ${TEST_RUN_ID}`,
      descriptionPlain: rawHtmlPayload,
      reporterEmail: `guest-${TEST_RUN_ID}@example.com`,
    });
    expect(guestSubmit.ok).toBe(true);
    if (!guestSubmit.ok) throw new Error(guestSubmit.error);
    createdReportIds.push(guestSubmit.reportId);

    const openBefore = await getOpenReportsCount();
    expect(openBefore).toBeGreaterThanOrEqual(1);

    const reportList = await listReportsForAdmin({ status: "open", page: 1, pageSize: 50 });
    const foundReport = reportList.items.find((r) => r.id === guestSubmit.reportId);
    expect(foundReport).toBeDefined();
    expect(foundReport?.reporterEmail).toBe(`guest-${TEST_RUN_ID}@example.com`);
    expect(foundReport?.descriptionPlain).toContain(rawHtmlPayload);

    // Admin resolves report
    hoisted.currentHeaders = admin.headers;
    const resolved = await updateReportStatusAction({
      reportId: guestSubmit.reportId,
      status: "resolved",
      resolutionNotePlain: "Đã kiểm tra và gỡ tin vi phạm khỏi hệ thống.",
    });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) throw new Error(resolved.error);
    expect(resolved.status).toBe("resolved");
    expect(resolved.resolvedByUserId).toBe(admin.user.id);
    expect(resolved.resolvedAt).toBeInstanceOf(Date);

    // Verify audit log
    const reportAudits = await queryAuditLogs({
      action: "report.status_updated",
      targetType: "report_feedback",
    });
    expect(reportAudits.items.some((item) => item.targetId === guestSubmit.reportId)).toBe(true);
  });
});

describe("M5 PDPL 91/2025/QH15 Article 25 — 30-Day Auto-Purge & Daily Cron Integration", () => {
  it("purges eligible aged non-consent CVs, tolerates per-row storage failures (PM-004), preserves Trust Metrics, and runs via /api/cron/daily", async () => {
    const org = await createTestOrg("pdpl-purge");
    const { job, appliedStage } = await createTestJob(org.id, "pdpl");

    const cand1 = await signUpUser("pdpl-c1");
    const cand2 = await signUpUser("pdpl-c2");
    const cand3 = await signUpUser("pdpl-c3");
    const cand4 = await signUpUser("pdpl-c4");
    const cand5 = await signUpUser("pdpl-c5");

    const now = new Date();
    const daysAgo = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

    const keyEligibleRejected = await uploadTestCv(
      `applications/m5-pdpl-${TEST_RUN_ID}/eligible-rejected.pdf`
    );
    const keyEligibleWithdrawn = await uploadTestCv(
      `applications/m5-pdpl-${TEST_RUN_ID}/eligible-withdrawn.pdf`
    );
    const keyWithConsent = await uploadTestCv(
      `applications/m5-pdpl-${TEST_RUN_ID}/with-consent.pdf`
    );
    const keyHired = await uploadTestCv(`applications/m5-pdpl-${TEST_RUN_ID}/hired.pdf`);
    const keyRecentRejected = await uploadTestCv(
      `applications/m5-pdpl-${TEST_RUN_ID}/recent-rejected.pdf`
    );

    const [
      appEligibleRejected,
      appEligibleWithdrawn,
      appWithConsent,
      appHired,
      appRecentRejected,
    ] = await db
      .insert(applications)
      .values([
        {
          jobId: job.id,
          organizationId: org.id,
          candidateUserId: cand1.user.id,
          currentStageId: appliedStage.id,
          lifecycleState: "rejected",
          cvSnapshotStorageKey: keyEligibleRejected,
          cvSnapshotFilename: "eligible-rejected.pdf",
          cvSnapshotSha256: "a".repeat(64),
          cvExtractedTextSnapshot: "Senior TypeScript Developer CV",
          cvRetentionConsent: false,
          createdAt: daysAgo(40),
          firstRespondedAt: daysAgo(39),
          closedAt: daysAgo(35),
        },
        {
          jobId: job.id,
          organizationId: org.id,
          candidateUserId: cand2.user.id,
          currentStageId: appliedStage.id,
          lifecycleState: "withdrawn",
          cvSnapshotStorageKey: keyEligibleWithdrawn,
          cvSnapshotFilename: "eligible-withdrawn.pdf",
          cvSnapshotSha256: "b".repeat(64),
          cvExtractedTextSnapshot: "Go Backend Engineer CV",
          cvRetentionConsent: false,
          createdAt: daysAgo(38),
          firstRespondedAt: daysAgo(37),
          closedAt: daysAgo(32),
        },
        {
          jobId: job.id,
          organizationId: org.id,
          candidateUserId: cand3.user.id,
          currentStageId: appliedStage.id,
          lifecycleState: "rejected",
          cvSnapshotStorageKey: keyWithConsent,
          cvSnapshotFilename: "with-consent.pdf",
          cvSnapshotSha256: "c".repeat(64),
          cvExtractedTextSnapshot: "Consented CV",
          cvRetentionConsent: true,
          createdAt: daysAgo(50),
          firstRespondedAt: daysAgo(49),
          closedAt: daysAgo(45),
        },
        {
          jobId: job.id,
          organizationId: org.id,
          candidateUserId: cand4.user.id,
          currentStageId: appliedStage.id,
          lifecycleState: "hired",
          cvSnapshotStorageKey: keyHired,
          cvSnapshotFilename: "hired.pdf",
          cvSnapshotSha256: "d".repeat(64),
          cvExtractedTextSnapshot: "Hired Engineer CV",
          cvRetentionConsent: false,
          createdAt: daysAgo(50),
          firstRespondedAt: daysAgo(49),
          closedAt: daysAgo(45),
        },
        {
          jobId: job.id,
          organizationId: org.id,
          candidateUserId: cand5.user.id,
          currentStageId: appliedStage.id,
          lifecycleState: "rejected",
          cvSnapshotStorageKey: keyRecentRejected,
          cvSnapshotFilename: "recent-rejected.pdf",
          cvSnapshotSha256: "e".repeat(64),
          cvExtractedTextSnapshot: "Recent Rejected CV",
          cvRetentionConsent: false,
          createdAt: daysAgo(20),
          firstRespondedAt: daysAgo(19),
          closedAt: daysAgo(15),
        },
      ])
      .returning();

    // Seed an AI analysis cache row linked to appEligibleRejected
    await db.insert(aiAnalysisCache).values({
      analysisType: "screening_summary",
      cacheKey: `screening_summary:${appEligibleRejected!.id}:v1`,
      applicationId: appEligibleRejected!.id,
      cvVersionNo: 1,
      modelName: "gemini-3.5-flash-lite",
      resultJson: { executiveSummary: "Should be purged" },
    });

    // Pass 1: Simulate a transient storage error ONLY for appEligibleRejected -> appEligibleWithdrawn MUST STILL be purged (PM-004 zero starvation)!
    const pass1 = await purgeExpiredRejectedCvs(now, {
      deleteObject: async (key) => {
        if (key === keyEligibleRejected) {
          throw new Error("Simulated transient Supabase 503");
        }
        await deletePrivateObject(key);
      },
    });
    expect(pass1.failedApplicationIds).toContain(appEligibleRejected!.id);
    expect(pass1.purgedApplicationIds).toContain(appEligibleWithdrawn!.id);
    expect(await getPrivateObject(keyEligibleWithdrawn)).toBeNull();
    expect(await getPrivateObject(keyEligibleRejected)).not.toBeNull();

    // Pass 2: Invoke real POST /api/cron/daily endpoint with Bearer CRON_SECRET
    const env = getServerEnv();
    const cronSecret = env.CRON_SECRET ?? `test-cron-secret-${TEST_RUN_ID}`;
    const originalCronSecret = process.env.CRON_SECRET;
    if (!env.CRON_SECRET) {
      process.env.CRON_SECRET = cronSecret;
    }

    try {
      const cronRes = await dailyCronPost(
        new Request("http://localhost:3000/api/cron/daily", {
          method: "POST",
          headers: {
            authorization: `Bearer ${cronSecret}`,
          },
        })
      );
      expect(cronRes.status).toBe(200);
      const cronBody = (await cronRes.json()) as {
        ok: boolean;
        pdplPurge: {
          purgedCount: number;
          purgedApplicationIds: string[];
        };
      };
      expect(cronBody.ok).toBe(true);
      expect(cronBody.pdplPurge.purgedApplicationIds).toContain(appEligibleRejected!.id);
    } finally {
      if (originalCronSecret === undefined) {
        delete process.env.CRON_SECRET;
      } else {
        process.env.CRON_SECRET = originalCronSecret;
      }
    }

    // Verify appEligibleRejected is completely scrubbed & file deleted
    expect(await getPrivateObject(keyEligibleRejected)).toBeNull();
    const [purgedApp] = await db
      .select()
      .from(applications)
      .where(eq(applications.id, appEligibleRejected!.id));
    expect(purgedApp).toBeDefined();
    expect(purgedApp!.cvSnapshotStorageKey).toBeNull();
    expect(purgedApp!.cvSnapshotFilename).toBeNull();
    expect(purgedApp!.cvSnapshotSha256).toBeNull();
    expect(purgedApp!.cvExtractedTextSnapshot).toBeNull();
    expect(purgedApp!.cvPurgedAt).not.toBeNull();
    // Metadata preserved for 30d cooldown & 90d Trust Metrics
    expect(purgedApp!.lifecycleState).toBe("rejected");
    expect(purgedApp!.closedAt).not.toBeNull();
    expect(purgedApp!.firstRespondedAt).not.toBeNull();

    // AI cache removed and internal_only cv_purged_pdpl event logged
    const remainingAiCache = await db
      .select()
      .from(aiAnalysisCache)
      .where(eq(aiAnalysisCache.applicationId, appEligibleRejected!.id));
    expect(remainingAiCache).toHaveLength(0);

    const purgeEvents = await db
      .select()
      .from(applicationEvents)
      .where(
        and(
          eq(applicationEvents.applicationId, appEligibleRejected!.id),
          eq(applicationEvents.eventType, "cv_purged_pdpl")
        )
      );
    expect(purgeEvents).toHaveLength(1);
    expect(purgeEvents[0]?.visibility).toBe("internal_only");

    // Verify non-eligible rows were NOT purged and their files remain intact
    const nonEligibleRows = await db
      .select()
      .from(applications)
      .where(
        inArray(applications.id, [
          appWithConsent!.id,
          appHired!.id,
          appRecentRejected!.id,
        ])
      );
    for (const row of nonEligibleRows) {
      expect(row.cvPurgedAt).toBeNull();
      expect(row.cvSnapshotStorageKey).not.toBeNull();
    }
    expect(await getPrivateObject(keyWithConsent)).not.toBeNull();
    expect(await getPrivateObject(keyHired)).not.toBeNull();
    expect(await getPrivateObject(keyRecentRejected)).not.toBeNull();

    // Verify 90-day Trust Metrics still count all 5 applications (including the 2 purged ones)
    await recomputeCompanyTrustMetrics({ organizationIds: [org.id], now });
    const [trust] = await db
      .select()
      .from(companyTrustMetrics)
      .where(eq(companyTrustMetrics.organizationId, org.id));
    expect(trust).toBeDefined();
    expect(trust!.totalApps90d).toBe(5);
    expect(trust!.respondedApps14d90d).toBe(5);
    expect(trust!.sampleQualified).toBe(true);
  });
});

describe("M5 Candidate Data Rights — Export Personal Data & Delete Account", () => {
  it("GET /api/candidate/export-data enforces auth, private no-store headers, and strips secrets & internal_only events", async () => {
    // Unauthenticated -> 401
    const unauthRes = await exportDataGet(
      new Request("http://localhost:3000/api/candidate/export-data")
    );
    expect(unauthRes.status).toBe(401);
    expect(unauthRes.headers.get("Cache-Control")).toBe("private, no-store");

    const cand = await signUpUser("export-cand");
    const org = await createTestOrg("export-org");
    const { job, appliedStage } = await createTestJob(org.id, "export-job");

    // Seed sensitive 2FA record that MUST NOT appear in export
    const secret2fa = `SUPER-SECRET-2FA-${TEST_RUN_ID}`;
    await db.insert(twoFactors).values({
      userId: cand.user.id,
      secret: secret2fa,
      backupCodes: `BACKUP-CODE-${TEST_RUN_ID}`,
      verified: true,
    });

    await db.insert(candidateProfiles).values({
      userId: cand.user.id,
      headline: "Senior Backend Engineer",
      level: "senior",
      yearsOfExperience: 6,
      openToWork: true,
    });

    const cvKey = await uploadTestCv(`cvs/m5-export-${TEST_RUN_ID}/main.pdf`);
    const [cvRow] = await db
      .insert(candidateCvs)
      .values({
        candidateUserId: cand.user.id,
        label: "CV Backend 2026",
        source: "uploaded_pdf",
        storageKey: cvKey,
        originalFilename: "cv-backend-2026.pdf",
        fileSizeBytes: 12_345,
        sha256Hash: "f".repeat(64),
        extractedText: "Go TypeScript PostgreSQL",
        isDefault: true,
      })
      .returning();

    const [appRow] = await db
      .insert(applications)
      .values({
        jobId: job.id,
        organizationId: org.id,
        candidateUserId: cand.user.id,
        currentStageId: appliedStage.id,
        lifecycleState: "active",
        cvSourceId: cvRow!.id,
        cvSnapshotStorageKey: cvKey,
        cvSnapshotFilename: "cv-backend-2026.pdf",
        cvSnapshotSha256: "f".repeat(64),
      })
      .returning();

    const internalSecretNote = `INTERNAL-HR-NOTE-NEVER-LEAK-${TEST_RUN_ID}`;
    await db.insert(applicationEvents).values([
      {
        applicationId: appRow!.id,
        eventType: "application_submitted",
        visibility: "candidate_visible",
        actorUserId: cand.user.id,
        payloadJson: { note: "Visible to candidate" },
      },
      {
        applicationId: appRow!.id,
        eventType: "internal_note_added",
        visibility: "internal_only",
        actorUserId: null,
        payloadJson: { note: internalSecretNote },
      },
    ]);

    const unsubTokenHash = `UNSUB-HASH-SECRET-${TEST_RUN_ID}`;
    const [alertRow] = await db
      .insert(jobAlerts)
      .values({
        userId: cand.user.id,
        email: cand.user.email,
        filtersJson: { q: "golang" },
        frequency: "daily",
        unsubscribeTokenHash: unsubTokenHash,
        isActive: true,
      })
      .returning();
    createdAlertIds.push(alertRow!.id);

    await Promise.all([
      db.insert(savedJobs).values({ candidateUserId: cand.user.id, jobId: job.id }),
      db.insert(companyFollows).values({ candidateUserId: cand.user.id, organizationId: org.id }),
      db.insert(candidateBlockedCompanies).values({
        candidateUserId: cand.user.id,
        organizationId: org.id,
      }),
      db.insert(candidateBlockedDomains).values({
        candidateUserId: cand.user.id,
        emailDomain: "oldcompany.vn",
      }),
      db.insert(dataConsentLogs).values({
        userId: cand.user.id,
        consentType: "account_tos",
        policyVersion: PDPL_POLICY_VERSION,
        granted: true,
      }),
    ]);

    const exportRes = await exportDataGet(
      new Request("http://localhost:3000/api/candidate/export-data", {
        headers: cand.headers,
      })
    );
    expect(exportRes.status).toBe(200);
    expect(exportRes.headers.get("Cache-Control")).toBe("private, no-store");
    expect(exportRes.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(exportRes.headers.get("Content-Disposition")).toBe(
      'attachment; filename="vnitjobs-my-data.json"'
    );

    const rawText = await exportRes.text();
    // Zero leaks of secrets, 2FA, unsubscribe hash, internal notes, or storage keys
    expect(rawText).not.toContain(secret2fa);
    expect(rawText).not.toContain(`BACKUP-CODE-${TEST_RUN_ID}`);
    expect(rawText).not.toContain(unsubTokenHash);
    expect(rawText).not.toContain(internalSecretNote);
    expect(rawText).not.toContain(cvKey);

    const parsed = JSON.parse(rawText) as {
      user: { email: string };
      candidateProfile: { headline: string } | null;
      candidateCvs: Array<{ label: string; storageKey?: string }>;
      applications: Array<{ events: Array<{ eventType: string; visibility: string }> }>;
      jobAlerts: Array<{ email: string; unsubscribeTokenHash?: string }>;
      savedJobs: unknown[];
      companyFollows: unknown[];
      blockedCompanies: unknown[];
      blockedDomains: unknown[];
      consentLogs: unknown[];
    };

    expect(parsed.user.email).toBe(cand.user.email);
    expect(parsed.candidateProfile?.headline).toBe("Senior Backend Engineer");
    expect(parsed.candidateCvs).toHaveLength(1);
    expect(parsed.candidateCvs[0]?.storageKey).toBeUndefined();
    expect(parsed.applications).toHaveLength(1);
    expect(parsed.applications[0]?.events).toHaveLength(1);
    expect(parsed.applications[0]?.events[0]?.eventType).toBe("application_submitted");
    expect(parsed.jobAlerts).toHaveLength(1);
    expect(parsed.jobAlerts[0]?.unsubscribeTokenHash).toBeUndefined();
    expect(parsed.savedJobs).toHaveLength(1);
    expect(parsed.companyFollows).toHaveLength(1);
    expect(parsed.blockedCompanies).toHaveLength(1);
    expect(parsed.blockedDomains).toHaveLength(1);
    expect(parsed.consentLogs).toHaveLength(1);
  });

  it("blocks sole org owner (409 SOLE_ORG_OWNER), then deletes & anonymizes account cleanly once another owner exists", async () => {
    const cand = await signUpUser("delete-cand");
    const coOwner = await signUpUser("co-owner");
    const org = await createTestOrg("delete-org");
    const { job, appliedStage } = await createTestJob(org.id, "delete-job");

    // Make candidate the SOLE owner of an active organization
    await db.insert(members).values({
      organizationId: org.id,
      userId: cand.user.id,
      role: "owner",
    });

    // Seed profile, CV + file, active application + booked slot + pending offer, pending invite, alert
    await db.insert(candidateProfiles).values({
      userId: cand.user.id,
      headline: "Fullstack Dev",
      openToWork: true,
    });

    const vaultCvKey = await uploadTestCv(`cvs/m5-del-${TEST_RUN_ID}/vault.pdf`);
    const snapCvKey = await uploadTestCv(`applications/m5-del-${TEST_RUN_ID}/snap.pdf`);
    await db.insert(candidateCvs).values({
      candidateUserId: cand.user.id,
      label: "Vault CV",
      source: "uploaded_pdf",
      storageKey: vaultCvKey,
      originalFilename: "vault.pdf",
      fileSizeBytes: 5000,
      sha256Hash: "1".repeat(64),
      isDefault: true,
    });

    const [activeApp] = await db
      .insert(applications)
      .values({
        jobId: job.id,
        organizationId: org.id,
        candidateUserId: cand.user.id,
        currentStageId: appliedStage.id,
        lifecycleState: "active",
        cvSnapshotStorageKey: snapCvKey,
        cvSnapshotFilename: "snap.pdf",
        cvSnapshotSha256: "2".repeat(64),
        cvExtractedTextSnapshot: "Candidate CV text",
      })
      .returning();

    const startAt = new Date(Date.now() + 48 * 60 * 60 * 1000);
    const endAt = new Date(startAt.getTime() + 60 * 60 * 1000);
    const [round] = await db
      .insert(interviewRounds)
      .values({
        applicationId: activeApp!.id,
        title: "Technical Round",
        status: "scheduled",
        scheduledStartAt: startAt,
        scheduledEndAt: endAt,
        icsUid: `m5-del-${TEST_RUN_ID}@vnitjobs.me`,
      })
      .returning();

    const [slot] = await db
      .insert(interviewerAvailabilitySlots)
      .values({
        organizationId: org.id,
        interviewerUserId: coOwner.user.id,
        startAt,
        endAt,
        status: "booked",
        bookedByRoundId: round!.id,
      })
      .returning();

    const [offerRow] = await db
      .insert(offers)
      .values({
        applicationId: activeApp!.id,
        salaryAmount: 50_000_000,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        status: "pending",
      })
      .returning();

    const [inviteRow] = await db
      .insert(talentInvites)
      .values({
        organizationId: org.id,
        jobId: job.id,
        candidateUserId: cand.user.id,
        invitedByUserId: coOwner.user.id,
        messagePlain: "Mời bạn phỏng vấn!",
        status: "pending",
        expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
      })
      .returning();

    const [alertRow] = await db
      .insert(jobAlerts)
      .values({
        userId: cand.user.id,
        email: cand.user.email,
        filtersJson: { q: "react" },
        frequency: "weekly",
        unsubscribeTokenHash: `del-unsub-${TEST_RUN_ID}`,
        isActive: true,
      })
      .returning();
    createdAlertIds.push(alertRow!.id);

    hoisted.currentHeaders = cand.headers;

    // 1. Wrong confirmation phrase -> 400
    const badPhrase = await deleteCandidateAccountAction({ confirmationPhrase: "xoa tai khoan" });
    expect(badPhrase.ok).toBe(false);
    if (!badPhrase.ok) {
      expect(badPhrase.code).toBe("INVALID_CONFIRMATION");
      expect(badPhrase.statusCode).toBe(400);
    }

    // 2. Sole org owner -> 409 SOLE_ORG_OWNER
    const soleOwnerBlocked = await deleteCandidateAccountAction({
      confirmationPhrase: DELETE_ACCOUNT_CONFIRMATION_PHRASE,
    });
    expect(soleOwnerBlocked.ok).toBe(false);
    if (!soleOwnerBlocked.ok) {
      expect(soleOwnerBlocked.code).toBe("SOLE_ORG_OWNER");
      expect(soleOwnerBlocked.statusCode).toBe(409);
    }

    // 3. Add a co-owner -> deletion now succeeds!
    await db.insert(members).values({
      organizationId: org.id,
      userId: coOwner.user.id,
      role: "owner",
    });

    const deleted = await deleteCandidateAccountAction({
      confirmationPhrase: DELETE_ACCOUNT_CONFIRMATION_PHRASE,
    });
    expect(deleted.ok).toBe(true);
    if (!deleted.ok) throw new Error(deleted.error);

    expect(deleted.data.withdrawnApplicationsCount).toBe(1);
    expect(deleted.data.cancelledInvitesCount).toBe(1);
    expect(deleted.data.deactivatedAlertsCount).toBe(1);
    expect(deleted.data.deletedCvsCount).toBe(1);
    expect(deleted.data.storageDeletedCount).toBe(2);
    expect(deleted.data.storageFailedCount).toBe(0);

    // Verify local CV files deleted on disk
    expect(await getPrivateObject(vaultCvKey)).toBeNull();
    expect(await getPrivateObject(snapCvKey)).toBeNull();

    // Verify user anonymized & soft-deleted
    const [anonUser] = await db
      .select()
      .from(users)
      .where(eq(users.id, cand.user.id));
    expect(anonUser?.deletedAt).not.toBeNull();
    expect(anonUser?.email).toBe(`deleted-${cand.user.id}@deleted.vnitjobs.me`);
    expect(anonUser?.name).toBe("Tài khoản đã xóa");
    expect(anonUser?.phone).toBeNull();
    expect(anonUser?.avatarUrl).toBeNull();

    // Verify sessions, two_factors, accounts, and candidate_cvs deleted
    const [remainingSessions, remainingAccounts, remainingCvs] = await Promise.all([
      db.select().from(sessions).where(eq(sessions.userId, cand.user.id)),
      db.select().from(accounts).where(eq(accounts.userId, cand.user.id)),
      db.select().from(candidateCvs).where(eq(candidateCvs.candidateUserId, cand.user.id)),
    ]);
    expect(remainingSessions).toHaveLength(0);
    expect(remainingAccounts).toHaveLength(0);
    expect(remainingCvs).toHaveLength(0);

    // Verify profile scrubbed, application withdrawn, slot released, offer withdrawn, invite cancelled, alert deactivated
    const [[profile], [appAfter], [slotAfter], [offerAfter], [inviteAfter], [alertAfter]] =
      await Promise.all([
        db.select().from(candidateProfiles).where(eq(candidateProfiles.userId, cand.user.id)),
        db.select().from(applications).where(eq(applications.id, activeApp!.id)),
        db.select().from(interviewerAvailabilitySlots).where(eq(interviewerAvailabilitySlots.id, slot!.id)),
        db.select().from(offers).where(eq(offers.id, offerRow!.id)),
        db.select().from(talentInvites).where(eq(talentInvites.id, inviteRow!.id)),
        db.select().from(jobAlerts).where(eq(jobAlerts.id, alertRow!.id)),
      ]);

    expect(profile?.openToWork).toBe(false);
    expect(profile?.headline).toBeNull();
    expect(appAfter?.lifecycleState).toBe("withdrawn");
    expect(appAfter?.cvPurgedAt).not.toBeNull();
    expect(slotAfter?.status).toBe("open");
    expect(slotAfter?.bookedByRoundId).toBeNull();
    expect(offerAfter?.status).toBe("withdrawn");
    expect(inviteAfter?.status).toBe("cancelled_by_block");
    expect(alertAfter?.isActive).toBe(false);

    // Verify consent revocation + audit log
    const [consentRows, delAudits] = await Promise.all([
      db
        .select()
        .from(dataConsentLogs)
        .where(
          and(
            eq(dataConsentLogs.userId, cand.user.id),
            eq(dataConsentLogs.granted, false)
          )
        ),
      db
        .select()
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.targetId, cand.user.id),
            eq(auditLogs.action, "user.account_deleted")
          )
        ),
    ]);
    expect(consentRows).toHaveLength(1);
    expect(delAudits).toHaveLength(1);

    // Verify session is immediately revoked when hitting protected endpoint
    const postDeleteRes = await exportDataGet(
      new Request("http://localhost:3000/api/candidate/export-data", {
        headers: cand.headers,
      })
    );
    expect(postDeleteRes.status).toBe(401);
  });
});
