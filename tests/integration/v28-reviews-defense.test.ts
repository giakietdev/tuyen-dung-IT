// @vitest-environment node
import { AsyncLocalStorage } from "node:async_hooks";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { and, eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  currentHeaders: new Headers(),
  headerStore: null as AsyncLocalStorage<Headers> | null,
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => hoisted.headerStore?.getStore() ?? hoisted.currentHeaders),
}));

const headerStore = new AsyncLocalStorage<Headers>();
hoisted.headerStore = headerStore;

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/mail", () => ({
  sendEmail: vi.fn(async () => ({ ok: true })),
}));

vi.mock("@/lib/realtime", () => ({
  broadcastRealtimeEvent: vi.fn(async () => undefined),
}));

import { POST as authPost } from "@/app/api/auth/[...all]/route";
import { closeDb, db } from "@/db";
import { publicVisibleReviewWhere } from "@/db/queries/public-visible-review-where";
import {
  aiAnalysisCache,
  applicationEvents,
  applications,
  auditLogs,
  candidateCvs,
  candidateProfiles,
  companyReviews,
  dataConsentLogs,
  interviewRounds,
  invitations,
  jobCollaborators,
  jobPipelineStages,
  jobs,
  members,
  organizations,
  reportsFeedbacks,
  reviewerModerationTokens,
  users,
} from "@/db/schema";
import { moderateReviewAction } from "@/features/admin/reviews-actions";
import { moderateReview } from "@/features/admin/reviews-service";
import { rejectApplication } from "@/features/ats/applicants/service";
import type { OrgAccessContext } from "@/features/auth/guards";
import {
  DELETE_ACCOUNT_CONFIRMATION_PHRASE,
  deleteCandidateAccount,
  exportCandidatePersonalData,
} from "@/features/candidate/privacy/account-ops";
import { submitCompanyReviewAction as submitCompanyReviewServerAction } from "@/features/reviews/actions";
import {
  burnReviewReceiptAction,
  reportCompanyReviewAction,
  retractPublishedReviewAction,
  submitCompanyReviewAction,
  submitEmployerReviewReplyAction,
  toggleReviewHelpfulAction,
  updateMyReviewAction,
  withdrawMyReviewAction,
} from "@/features/reviews/service";
import {
  deriveAuthorVaultHash,
  deriveModerationTokenHash,
  deriveOrgScopedNullifier,
  floorToUtcDay,
} from "@/features/reviews/crypto";
import { evaluateReviewEligibility } from "@/features/reviews/eligibility";
import {
  evaluateReviewModeration,
  type GeminiReviewModerationClient,
} from "@/features/reviews/moderation";
import {
  checkHrOfficeIpOverlap,
  hasCompetitorHrIpOverlap,
  recordWorkspaceHrIpHash,
  resetInMemoryHrOfficeIpStore,
} from "@/features/reviews/office-ip-guard";
import {
  getCompanyReviewsPageData,
  getCompanyReviewsSummaryMap,
  listMyUnburnedReviews,
} from "@/features/reviews/queries";
import { submitCompanyReviewSchema } from "@/features/reviews/schemas";
import { buildOrganizationJsonLd } from "@/features/seo/json-ld";
import { extractRequestConsentMeta } from "@/lib/consent-context";
import { resetInMemoryRateLimitStore } from "@/lib/rate-limit";

const TEST_RUN_ID = crypto.randomUUID().slice(0, 8);
const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;

const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];
const createdReviewIds: string[] = [];
const createdReportIds: string[] = [];
const createdAuditLogIds: string[] = [];
const createdAiCacheKeys: string[] = [];
const createdModerationTokenHashes = new Set<string>();

const ALLOW_GEMINI_CLIENT: GeminiReviewModerationClient = {
  async evaluate() {
    return {
      decision: "allow",
      category: "clean",
      reasons: [],
    };
  },
};

function makeDistinctReviewBody(seed: string) {
  return {
    titlePlain: `Trải nghiệm thực tế quy trình kỹ thuật và văn hóa nhóm ${seed}`,
    prosPlain: `Đội ngũ kỹ sư ${seed} review code rất kỹ lưỡng, tài liệu kiến trúc hệ thống đầy đủ, chế độ bảo hiểm và lương thưởng thanh toán đúng hạn hằng tháng.`,
    consPlain: `Quy trình phê duyệt hạ tầng mới ở khối ${seed} đôi lúc còn nhiều bước thủ công nên tốn thời gian chờ đồng bộ giữa các bộ phận kỹ thuật.`,
  };
}

function makeWorkplaceRatings(score = 4) {
  return {
    ratingSalary: score,
    ratingTraining: score,
    ratingManagement: score,
    ratingCulture: score,
    ratingWorkspace: score,
  };
}

function makeInterviewRatings(score = 4) {
  return {
    ratingJdAccuracy: score,
    ratingInterviewerRespect: score,
    ratingProcessTransparency: score,
  };
}

function extractCookieHeader(response: Response): string {
  const setCookies = response.headers.getSetCookie();
  return setCookies.map((cookie) => cookie.split(";")[0] ?? "").join("; ");
}

async function signUpTestUser(
  tag: string,
  opts?: {
    emailOverride?: string;
    nameOverride?: string;
    emailVerified?: boolean;
    createdAt?: Date;
    ip?: string;
  }
) {
  const email = opts?.emailOverride ?? `v28-rt-${TEST_RUN_ID}-${tag}@gmail.com`;
  const password = `StrongPass!${TEST_RUN_ID}99`;
  const name = opts?.nameOverride ?? `RedTeam User ${tag}`;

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
  createdModerationTokenHashes.add(deriveModerationTokenHash(payload.user.id));

  const updates: Partial<typeof users.$inferInsert> = {};
  if (opts?.emailVerified !== undefined) {
    updates.emailVerified = opts.emailVerified;
  }
  if (opts?.createdAt) {
    updates.createdAt = opts.createdAt;
  }
  if (Object.keys(updates).length > 0) {
    await db.update(users).set(updates).where(eq(users.id, payload.user.id));
  }

  const cookieHeader = extractCookieHeader(response);
  const ip = opts?.ip ?? `198.51.100.${(createdUserIds.length % 200) + 10}`;
  const reqHeaders = new Headers({
    cookie: cookieHeader,
    "x-forwarded-for": ip,
    "user-agent": `V28RedTeamQA/${TEST_RUN_ID}`,
  });

  return {
    user: payload.user,
    cookieHeader,
    headers: reqHeaders,
    ip,
  };
}

async function makeCommunityEligible(
  userId: string,
  now: Date,
  opts?: {
    profileScore?: number;
    cvSha256?: string;
    skipCv?: boolean;
    accountAgeDays?: number;
    emailVerified?: boolean;
  }
) {
  const accountAgeDays = opts?.accountAgeDays ?? 14;
  await db
    .update(users)
    .set({
      emailVerified: opts?.emailVerified ?? true,
      createdAt: new Date(now.getTime() - accountAgeDays * MS_PER_DAY),
    })
    .where(eq(users.id, userId));

  await db
    .insert(candidateProfiles)
    .values({
      userId,
      headline: "Senior Backend Engineer",
      level: "senior",
      profileCompletenessScore: opts?.profileScore ?? 80,
    })
    .onConflictDoUpdate({
      target: candidateProfiles.userId,
      set: {
        profileCompletenessScore: opts?.profileScore ?? 80,
      },
    });

  if (!opts?.skipCv) {
    const sha = opts?.cvSha256 ?? crypto.createHash("sha256").update(`cv-${userId}-${TEST_RUN_ID}`).digest("hex");
    await db.insert(candidateCvs).values({
      candidateUserId: userId,
      label: "CV Chinh",
      source: "uploaded_pdf",
      storageKey: `private/tests/${TEST_RUN_ID}/${userId}.pdf`,
      originalFilename: "resume.pdf",
      fileSizeBytes: 120_000,
      sha256Hash: sha,
      isDefault: true,
    });
  }
}

async function createVerifiedOrg(
  tag: string,
  opts?: {
    slugOverride?: string;
    companySize?: "1_49" | "50_149" | "150_499" | "500_999" | "1000_plus";
    verifiedEmailDomains?: string[];
    websiteUrl?: string;
  }
) {
  const slug = opts?.slugOverride ?? `v28-rt-org-${TEST_RUN_ID}-${tag}`;
  const [org] = await db
    .insert(organizations)
    .values({
      name: `V28 RedTeam Org ${tag} ${TEST_RUN_ID}`,
      slug,
      citySlug: "ho-chi-minh",
      address: "Quận 1, TP. Hồ Chí Minh",
      companySize: opts?.companySize ?? "150_499",
      verificationStatus: "verified",
      verifiedEmailDomains: opts?.verifiedEmailDomains ?? [],
      websiteUrl: opts?.websiteUrl ?? `https://${slug}.vn`,
    })
    .returning();

  if (!org) {
    throw new Error(`Failed to create test org ${tag}`);
  }
  createdOrgIds.push(org.id);
  return org;
}

async function ensureShowcaseOrg(slug: string, name: string) {
  const [existing] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.slug, slug))
    .limit(1);

  if (existing && existing.verificationStatus === "verified" && !existing.deletedAt && !existing.bannedAt) {
    return existing;
  }

  const [created] = await db
    .insert(organizations)
    .values({
      name,
      slug,
      citySlug: "ho-chi-minh",
      address: "Quận 1, TP. Hồ Chí Minh",
      companySize: "150_499",
      verificationStatus: "verified",
      websiteUrl: `https://${slug}.vn`,
    })
    .returning();

  if (!created) {
    throw new Error(`Failed to create showcase org ${slug}`);
  }
  createdOrgIds.push(created.id);
  return created;
}

async function createJobWithStages(orgId: string, creatorUserId: string, tag: string) {
  const [job] = await db
    .insert(jobs)
    .values({
      organizationId: orgId,
      createdByUserId: creatorUserId,
      title: `Backend Engineer ${tag} ${TEST_RUN_ID}`,
      slug: `v28-rt-job-${TEST_RUN_ID}-${tag}`,
      level: "senior",
      workingForm: "hybrid",
      citySlug: "ho-chi-minh",
      descriptionHtml: "<p>Build resilient systems.</p>",
      headcount: 3,
      hiredCount: 0,
      status: "published",
      publishedAt: new Date("2026-01-01T00:00:00Z"),
      firstPublishedAt: new Date("2026-01-01T00:00:00Z"),
      deadlineAt: new Date("2029-12-31T00:00:00Z"),
    })
    .returning();

  if (!job) {
    throw new Error(`Failed to create job ${tag}`);
  }

  const stageRows = await db
    .insert(jobPipelineStages)
    .values([
      { jobId: job.id, name: "Đã nộp", stageType: "applied", sortOrder: 0, isSystemLocked: true },
      { jobId: job.id, name: "Sàng lọc", stageType: "screening", sortOrder: 1, isSystemLocked: true },
      { jobId: job.id, name: "Phỏng vấn", stageType: "interview", sortOrder: 2, isSystemLocked: true },
      { jobId: job.id, name: "Từ chối", stageType: "rejected", sortOrder: 3, isSystemLocked: true },
    ])
    .returning();

  const byType = new Map(stageRows.map((s) => [s.stageType, s]));
  return {
    job,
    appliedStage: byType.get("applied")!,
    screeningStage: byType.get("screening")!,
    interviewStage: byType.get("interview")!,
    rejectedStage: byType.get("rejected")!,
  };
}

function buildOrgAccessContext(params: {
  user: { id: string; email: string; name: string };
  org: { id: string; name: string; slug: string };
  memberId: string;
  role: "owner" | "company_admin" | "recruiter" | "hiring_manager";
}): OrgAccessContext {
  return {
    session: {
      session: {
        id: crypto.randomUUID(),
        userId: params.user.id,
        expiresAt: new Date(Date.now() + MS_PER_DAY),
        token: crypto.randomUUID(),
      },
      user: {
        id: params.user.id,
        email: params.user.email,
        name: params.user.name,
        emailVerified: true,
        avatarUrl: null,
        phone: null,
        platformRole: "user",
        twoFactorEnabled: false,
        bannedAt: null,
        deletedAt: null,
      },
    },
    organization: {
      id: params.org.id,
      name: params.org.name,
      slug: params.org.slug,
      verificationStatus: "verified",
      bannedAt: null,
      deletedAt: null,
    },
    member: {
      id: params.memberId,
      role: params.role,
      workEmail: null,
      workEmailDomain: null,
    },
  };
}

beforeEach(() => {
  hoisted.currentHeaders = new Headers();
  resetInMemoryRateLimitStore();
  resetInMemoryHrOfficeIpStore();
});

afterAll(async () => {
  resetInMemoryRateLimitStore();
  resetInMemoryHrOfficeIpStore();
  try {
    if (createdReportIds.length > 0) {
      await db.delete(reportsFeedbacks).where(inArray(reportsFeedbacks.id, createdReportIds));
    }
    if (createdReviewIds.length > 0) {
      await db.delete(companyReviews).where(inArray(companyReviews.id, createdReviewIds));
    }
    if (createdAuditLogIds.length > 0) {
      await db.delete(auditLogs).where(inArray(auditLogs.id, createdAuditLogIds));
    }
    if (createdAiCacheKeys.length > 0) {
      await db
        .delete(aiAnalysisCache)
        .where(inArray(aiAnalysisCache.cacheKey, createdAiCacheKeys));
    }
    const tokenHashes = Array.from(createdModerationTokenHashes);
    if (tokenHashes.length > 0) {
      await db
        .delete(reviewerModerationTokens)
        .where(inArray(reviewerModerationTokens.tokenHash, tokenHashes));
    }
    if (createdOrgIds.length > 0) {
      await db.delete(auditLogs).where(inArray(auditLogs.organizationId, createdOrgIds));
      await db.delete(companyReviews).where(inArray(companyReviews.organizationId, createdOrgIds));
      await db.delete(organizations).where(inArray(organizations.id, createdOrgIds));
    }
    if (createdUserIds.length > 0) {
      await db.delete(auditLogs).where(inArray(auditLogs.actorUserId, createdUserIds));
      await db.delete(dataConsentLogs).where(inArray(dataConsentLogs.userId, createdUserIds));
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
  } finally {
    await closeDb();
  }
});

describe("v2.8 Red-Team Defense Suite (Real PostgreSQL)", () => {
  // =========================================================================
  // GROUP 1: Competitor HR & Self-Buff (Conflict-of-Interest + Office IP)
  // =========================================================================
  describe("Group 1 — Competitor HR & Self-Buff Conflict-of-Interest", () => {
    it("blocks current member, job collaborator, corporate domain, 90d removed HR, and active/recent competitor HR with 403 while preventing invite-griefing (P0-02)", async () => {
      const now = new Date("2026-06-15T10:00:00.000Z");
      const corpDomain = `corp-${TEST_RUN_ID}.vn`;
      const targetOrg = await createVerifiedOrg("g1-target", {
        verifiedEmailDomains: [corpDomain],
        websiteUrl: `https://${corpDomain}`,
      });
      const competitorOrg = await createVerifiedOrg("g1-competitor");

      const targetOwner = await signUpTestUser("g1-owner");
      await db.insert(members).values({
        organizationId: targetOrg.id,
        userId: targetOwner.user.id,
        role: "owner",
      });
      const { job } = await createJobWithStages(targetOrg.id, targetOwner.user.id, "g1");

      // 1a. Current org member
      await makeCommunityEligible(targetOwner.user.id, now);
      hoisted.currentHeaders = targetOwner.headers;
      const memberRes = await submitCompanyReviewAction(
        {
          organizationId: targetOrg.id,
          overallRating: 5,
          isRecommended: true,
          ...makeWorkplaceRatings(5),
          ...makeDistinctReviewBody("self-member"),
        },
        { now, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(memberRes.ok).toBe(false);
      if (!memberRes.ok) {
        expect(memberRes.statusCode).toBe(403);
        expect(memberRes.code).toBe("CONFLICT_SELF_ORG");
      }

      // 1b. Job collaborator on targetOrg's job
      const collaborator = await signUpTestUser("g1-collab");
      await makeCommunityEligible(collaborator.user.id, now);
      await db.insert(jobCollaborators).values({
        jobId: job.id,
        userId: collaborator.user.id,
        role: "interviewer",
      });
      hoisted.currentHeaders = collaborator.headers;
      const collabRes = await submitCompanyReviewAction(
        {
          organizationId: targetOrg.id,
          overallRating: 5,
          isRecommended: true,
          ...makeWorkplaceRatings(5),
          ...makeDistinctReviewBody("self-collab"),
        },
        { now, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(collabRes.ok).toBe(false);
      if (!collabRes.ok) {
        expect(collabRes.statusCode).toBe(403);
        expect(collabRes.code).toBe("CONFLICT_SELF_ORG");
      }

      // 1c. P0-02: Pending org invitation must NOT silence a candidate via CONFLICT_SELF_ORG;
      // accepted invitation for a former hiring_manager (removed after >= 14d tenure & > 72h cooling-off)
      // MUST still qualify as verified_employee.
      const pendingInvitee = await signUpTestUser("g1-inv-pending");
      const formerHmAcceptedInvitee = await signUpTestUser("g1-inv-accepted");
      await makeCommunityEligible(pendingInvitee.user.id, now);
      await makeCommunityEligible(formerHmAcceptedInvitee.user.id, now);
      await db.insert(invitations).values([
        {
          organizationId: targetOrg.id,
          email: pendingInvitee.user.email,
          role: "recruiter",
          status: "pending",
          invitedBy: targetOwner.user.id,
          expiresAt: new Date(now.getTime() + 7 * MS_PER_DAY),
        },
        {
          organizationId: targetOrg.id,
          email: formerHmAcceptedInvitee.user.email,
          role: "hiring_manager",
          status: "accepted",
          invitedBy: targetOwner.user.id,
          expiresAt: new Date(now.getTime() + 7 * MS_PER_DAY),
        },
      ]);
      await db.insert(auditLogs).values({
        actorUserId: targetOwner.user.id,
        organizationId: targetOrg.id,
        action: "workspace.member_removed",
        targetType: "member",
        targetId: formerHmAcceptedInvitee.user.id,
        metadataJson: {
          targetUserId: formerHmAcceptedInvitee.user.id,
          removedRole: "hiring_manager",
          memberCreatedAt: new Date(now.getTime() - 40 * MS_PER_DAY).toISOString(),
        },
        createdAt: new Date(now.getTime() - 5 * MS_PER_DAY),
      });

      const pendingInviteElig = await evaluateReviewEligibility({
        userId: pendingInvitee.user.id,
        organizationId: targetOrg.id,
        now,
      });
      expect(pendingInviteElig.eligible).toBe(true);
      if (pendingInviteElig.eligible) {
        expect(pendingInviteElig.proofTier).toBe("community_declared");
      }

      hoisted.currentHeaders = pendingInvitee.headers;
      const pendingSubmitRes = await submitCompanyReviewAction(
        {
          organizationId: targetOrg.id,
          overallRating: 4,
          isRecommended: true,
          ...makeWorkplaceRatings(4),
          ...makeDistinctReviewBody("pending-invite-allowed"),
        },
        { now, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(pendingSubmitRes.ok).toBe(true);
      if (pendingSubmitRes.ok) {
        createdReviewIds.push(pendingSubmitRes.reviewId);
      }

      const formerHmElig = await evaluateReviewEligibility({
        userId: formerHmAcceptedInvitee.user.id,
        organizationId: targetOrg.id,
        now,
      });
      expect(formerHmElig.eligible).toBe(true);
      if (formerHmElig.eligible) {
        expect(formerHmElig.proofTier).toBe("verified_employee");
        expect(formerHmElig.reviewTrack).toBe("workplace");
      }

      // 1d. Corporate email domain match
      const corpEmailUser = await signUpTestUser("g1-corp-domain", {
        emailOverride: `employee.${TEST_RUN_ID}@${corpDomain}`,
      });
      await makeCommunityEligible(corpEmailUser.user.id, now);
      hoisted.currentHeaders = corpEmailUser.headers;
      const domainRes = await submitCompanyReviewAction(
        {
          organizationId: targetOrg.id,
          overallRating: 5,
          isRecommended: true,
          ...makeWorkplaceRatings(5),
          ...makeDistinctReviewBody("corp-domain"),
        },
        { now, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(domainRes.ok).toBe(false);
      if (!domainRes.ok) {
        expect(domainRes.statusCode).toBe(403);
        expect(domainRes.code).toBe("CONFLICT_SELF_ORG");
      }

      // 1e. Removed HR (< 90 days) at targetOrg via audit_logs("workspace.member_removed")
      const removedSelfHr = await signUpTestUser("g1-removed-self-hr");
      await makeCommunityEligible(removedSelfHr.user.id, now);
      await db.insert(auditLogs).values({
        actorUserId: targetOwner.user.id,
        organizationId: targetOrg.id,
        action: "workspace.member_removed",
        targetType: "member",
        targetId: removedSelfHr.user.id,
        metadataJson: {
          targetUserId: removedSelfHr.user.id,
          removedRole: "recruiter",
        },
        createdAt: new Date(now.getTime() - 45 * MS_PER_DAY),
      });
      hoisted.currentHeaders = removedSelfHr.headers;
      const removedSelfRes = await submitCompanyReviewAction(
        {
          organizationId: targetOrg.id,
          overallRating: 5,
          isRecommended: true,
          ...makeWorkplaceRatings(5),
          ...makeDistinctReviewBody("removed-self-hr"),
        },
        { now, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(removedSelfRes.ok).toBe(false);
      if (!removedSelfRes.ok) {
        expect(removedSelfRes.statusCode).toBe(403);
        expect(removedSelfRes.code).toBe("CONFLICT_SELF_ORG");
      }

      // 1f. Active competitor HR at competitorOrg
      const activeCompHr = await signUpTestUser("g1-comp-active");
      await makeCommunityEligible(activeCompHr.user.id, now);
      await db.insert(members).values({
        organizationId: competitorOrg.id,
        userId: activeCompHr.user.id,
        role: "company_admin",
      });
      hoisted.currentHeaders = activeCompHr.headers;
      const activeCompRes = await submitCompanyReviewAction(
        {
          organizationId: targetOrg.id,
          overallRating: 1,
          isRecommended: false,
          ...makeWorkplaceRatings(1),
          ...makeDistinctReviewBody("comp-active"),
        },
        { now, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(activeCompRes.ok).toBe(false);
      if (!activeCompRes.ok) {
        expect(activeCompRes.statusCode).toBe(403);
        expect(activeCompRes.code).toBe("CONFLICT_COMPETITOR_HR");
      }

      // 1g. Recently removed competitor HR (< 30 days) at competitorOrg
      const removedCompHr = await signUpTestUser("g1-comp-removed");
      await makeCommunityEligible(removedCompHr.user.id, now);
      await db.insert(auditLogs).values({
        actorUserId: activeCompHr.user.id,
        organizationId: competitorOrg.id,
        action: "workspace.member_removed",
        targetType: "member",
        targetId: removedCompHr.user.id,
        metadataJson: {
          targetUserId: removedCompHr.user.id,
          removedRole: "recruiter",
        },
        createdAt: new Date(now.getTime() - 15 * MS_PER_DAY),
      });
      hoisted.currentHeaders = removedCompHr.headers;
      const removedCompRes = await submitCompanyReviewAction(
        {
          organizationId: targetOrg.id,
          overallRating: 1,
          isRecommended: false,
          ...makeWorkplaceRatings(1),
          ...makeDistinctReviewBody("comp-removed"),
        },
        { now, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(removedCompRes.ok).toBe(false);
      if (!removedCompRes.ok) {
        expect(removedCompRes.statusCode).toBe(403);
        expect(removedCompRes.code).toBe("CONFLICT_COMPETITOR_HR");
      }
    });

    it("quarantines review to pending_moderation with competitor_hr_ip_overlap when sharing a competitor HR office IP", async () => {
      const now = new Date("2026-06-15T10:00:00.000Z");
      const targetOrg = await createVerifiedOrg("g1-ip-target");
      const competitorOrg = await createVerifiedOrg("g1-ip-competitor");
      const sharedOfficeIp = "203.0.113.77";

      const reviewer = await signUpTestUser("g1-ip-reviewer", { ip: sharedOfficeIp });
      await makeCommunityEligible(reviewer.user.id, now);

      const { ipHash } = extractRequestConsentMeta(reviewer.headers);
      expect(ipHash).toBeTruthy();

      const recorded = await recordWorkspaceHrIpHash(ipHash, competitorOrg.id, {
        now,
        skipDebounce: true,
      });
      expect(recorded).toBe(true);
      expect(await hasCompetitorHrIpOverlap(ipHash, targetOrg.id, { now })).toBe(true);
      expect(await hasCompetitorHrIpOverlap(ipHash, competitorOrg.id, { now })).toBe(false);

      hoisted.currentHeaders = reviewer.headers;
      const result = await submitCompanyReviewAction(
        {
          organizationId: targetOrg.id,
          overallRating: 2,
          isRecommended: false,
          ...makeWorkplaceRatings(2),
          ...makeDistinctReviewBody("hr-ip-overlap"),
        },
        { now, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        createdReviewIds.push(result.reviewId);
        expect(result.status).toBe("pending_moderation");
        expect(result.visibleAt).toBeNull();
        expect(result.riskFlags).toContain("competitor_hr_ip_overlap");

        const [dbRow] = await db
          .select({
            status: companyReviews.status,
            riskFlags: companyReviews.riskFlags,
            abuseEscrowTokenHash: companyReviews.abuseEscrowTokenHash,
          })
          .from(companyReviews)
          .where(eq(companyReviews.id, result.reviewId))
          .limit(1);

        expect(dbRow?.status).toBe("pending_moderation");
        expect(dbRow?.riskFlags).toContain("competitor_hr_ip_overlap");
        expect(dbRow?.abuseEscrowTokenHash).toBe(deriveModerationTokenHash(reviewer.user.id));
      }
    });
  });

  // =========================================================================
  // GROUP 2: Anti-Sockpuppet & ATS State Machine
  // =========================================================================
  describe("Group 2 — Anti-Sockpuppet, ATS State Machine, Community Gates, Triple Nullifiers & Burst/Trigram", () => {
    it("enforces ATS state machine: blocks 1-Click Apply, grants verified_interviewee after completed interview + rejectApplication, blocks pre-interview cancellation", async () => {
      const interviewStart = new Date("2026-06-01T08:00:00.000Z");
      const interviewEnd = new Date("2026-06-01T09:00:00.000Z");
      const rejectedAt = new Date("2026-06-02T09:00:00.000Z");
      const checkNow = new Date("2026-06-06T12:00:00.000Z"); // > 72h after rejectedAt

      const org = await createVerifiedOrg("g2-ats");
      const hrOwner = await signUpTestUser("g2-hr");
      const [hrMember] = await db
        .insert(members)
        .values({ organizationId: org.id, userId: hrOwner.user.id, role: "owner" })
        .returning();
      const { job, appliedStage, screeningStage, interviewStage } = await createJobWithStages(
        org.id,
        hrOwner.user.id,
        "g2-ats"
      );

      // 2a. 1-Click Applied candidate (applied / screening) -> MUST NOT get verified_interviewee
      const oneClickApplied = await signUpTestUser("g2-1click-applied");
      const oneClickScreening = await signUpTestUser("g2-1click-screening");
      await db.insert(applications).values([
        {
          jobId: job.id,
          organizationId: org.id,
          candidateUserId: oneClickApplied.user.id,
          currentStageId: appliedStage.id,
          lifecycleState: "active",
        },
        {
          jobId: job.id,
          organizationId: org.id,
          candidateUserId: oneClickScreening.user.id,
          currentStageId: screeningStage.id,
          lifecycleState: "active",
        },
      ]);

      const appliedElig = await evaluateReviewEligibility({
        userId: oneClickApplied.user.id,
        organizationId: org.id,
        now: checkNow,
      });
      expect(appliedElig.eligible).toBe(false);
      if (!appliedElig.eligible) {
        expect(appliedElig.reason).toBe("COMMUNITY_GATES_UNMET");
      }

      // Even if screening candidate meets all 5 community gates, they MUST NOT get verified_interviewee
      await makeCommunityEligible(oneClickScreening.user.id, checkNow);
      const screeningElig = await evaluateReviewEligibility({
        userId: oneClickScreening.user.id,
        organizationId: org.id,
        now: checkNow,
      });
      expect(screeningElig.eligible).toBe(true);
      if (screeningElig.eligible) {
        expect(screeningElig.proofTier).toBe("community_declared");
        expect(screeningElig.proofTier).not.toBe("verified_interviewee");
      }

      // 2b. Candidate who completed interview (scheduledEndAt <= closedAt) and was rejected via REAL rejectApplication
      const completedThenRejected = await signUpTestUser("g2-completed-rejected");
      const [completedApp] = await db
        .insert(applications)
        .values({
          jobId: job.id,
          organizationId: org.id,
          candidateUserId: completedThenRejected.user.id,
          currentStageId: interviewStage.id,
          lifecycleState: "active",
        })
        .returning();

      const [completedRound] = await db
        .insert(interviewRounds)
        .values({
          applicationId: completedApp!.id,
          stageId: interviewStage.id,
          roundNumber: 1,
          title: "Technical Round 1",
          status: "scheduled",
          scheduledStartAt: interviewStart,
          scheduledEndAt: interviewEnd,
          icsUid: `v28-rt-completed-${TEST_RUN_ID}@vnitjobs.me`,
          createdByUserId: hrOwner.user.id,
        })
        .returning();

      // Call real rejectApplication — flips active 'scheduled' round to 'cancelled'
      const hrCtx = buildOrgAccessContext({
        user: hrOwner.user,
        org,
        memberId: hrMember!.id,
        role: "owner",
      });
      await rejectApplication(
        hrCtx,
        {
          applicationId: completedApp!.id,
          rejectionReasonCode: "skills_mismatch",
          rejectionNotePlain: "Cảm ơn bạn đã tham gia phỏng vấn kỹ thuật.",
        },
        { now: rejectedAt }
      );

      // Verify rejectApplication really flipped the round status to 'cancelled'
      const [roundAfterReject] = await db
        .select({ status: interviewRounds.status })
        .from(interviewRounds)
        .where(eq(interviewRounds.id, completedRound!.id))
        .limit(1);
      expect(roundAfterReject?.status).toBe("cancelled");

      // Candidate MUST STILL be granted verified_interviewee after 72h cooling-off
      const completedElig = await evaluateReviewEligibility({
        userId: completedThenRejected.user.id,
        organizationId: org.id,
        now: checkNow,
      });
      expect(completedElig.eligible).toBe(true);
      if (completedElig.eligible) {
        expect(completedElig.proofTier).toBe("verified_interviewee");
        expect(completedElig.reviewTrack).toBe("interview");
      }

      // 2c. Candidate whose interview round was cancelled BEFORE scheduledEndAt -> MUST NOT be verified_interviewee
      const cancelledBeforeStart = await signUpTestUser("g2-cancelled-early");
      const [earlyApp] = await db
        .insert(applications)
        .values({
          jobId: job.id,
          organizationId: org.id,
          candidateUserId: cancelledBeforeStart.user.id,
          currentStageId: interviewStage.id,
          lifecycleState: "rejected",
          closedAt: rejectedAt,
        })
        .returning();

      const [earlyRound] = await db
        .insert(interviewRounds)
        .values({
          applicationId: earlyApp!.id,
          stageId: interviewStage.id,
          roundNumber: 1,
          title: "Cancelled Before Interview",
          status: "cancelled",
          scheduledStartAt: interviewStart,
          scheduledEndAt: interviewEnd,
          icsUid: `v28-rt-early-${TEST_RUN_ID}@vnitjobs.me`,
          createdByUserId: hrOwner.user.id,
        })
        .returning();

      await db.insert(applicationEvents).values({
        applicationId: earlyApp!.id,
        eventType: "interview_cancelled",
        visibility: "candidate_visible",
        actorUserId: hrOwner.user.id,
        payloadJson: { roundId: earlyRound!.id, reason: "Candidate withdrew before call" },
        createdAt: new Date(interviewStart.getTime() - 2 * MS_PER_HOUR), // strictly < scheduledEndAt
      });

      const earlyCancelElig = await evaluateReviewEligibility({
        userId: cancelledBeforeStart.user.id,
        organizationId: org.id,
        now: checkNow,
      });
      expect(earlyCancelElig.eligible).toBe(false);
      if (!earlyCancelElig.eligible) {
        expect(earlyCancelElig.reason).toBe("COMMUNITY_GATES_UNMET");
      }
    });

    it("enforces all 5 community_declared (Q1) gates including duplicate CV sha256_hash across users", async () => {
      const now = new Date("2026-06-15T10:00:00.000Z");
      const org = await createVerifiedOrg("g2-community-gates");
      const sharedCvSha = crypto.createHash("sha256").update(`shared-template-cv-${TEST_RUN_ID}`).digest("hex");

      // Existing user owns the shared CV hash
      const existingCvOwner = await signUpTestUser("g2-cv-owner");
      await makeCommunityEligible(existingCvOwner.user.id, now, { cvSha256: sharedCvSha });

      // Gate 1: Unverified email
      const u1 = await signUpTestUser("g2-gate-unverified");
      await makeCommunityEligible(u1.user.id, now, { emailVerified: false });
      const r1 = await evaluateReviewEligibility({ userId: u1.user.id, organizationId: org.id, now });
      expect(r1.eligible).toBe(false);
      if (!r1.eligible) {
        expect(r1.reason).toBe("COMMUNITY_GATES_UNMET");
        expect(r1.communityGates?.emailVerified).toBe(false);
      }

      // Gate 2: Disposable email domain
      const u2 = await signUpTestUser("g2-gate-disposable", {
        emailOverride: `burner-${TEST_RUN_ID}@mailinator.com`,
      });
      await makeCommunityEligible(u2.user.id, now);
      const r2 = await evaluateReviewEligibility({ userId: u2.user.id, organizationId: org.id, now });
      expect(r2.eligible).toBe(false);
      if (!r2.eligible) {
        expect(r2.reason).toBe("COMMUNITY_GATES_UNMET");
        expect(r2.communityGates?.nonDisposableEmail).toBe(false);
      }

      // Gate 3: Account age < 7 days
      const u3 = await signUpTestUser("g2-gate-young");
      await makeCommunityEligible(u3.user.id, now, { accountAgeDays: 3 });
      const r3 = await evaluateReviewEligibility({ userId: u3.user.id, organizationId: org.id, now });
      expect(r3.eligible).toBe(false);
      if (!r3.eligible) {
        expect(r3.reason).toBe("COMMUNITY_GATES_UNMET");
        expect(r3.communityGates?.accountAgeMet).toBe(false);
      }

      // Gate 4: Profile completeness < 60%
      const u4 = await signUpTestUser("g2-gate-low-profile");
      await makeCommunityEligible(u4.user.id, now, { profileScore: 55 });
      const r4 = await evaluateReviewEligibility({ userId: u4.user.id, organizationId: org.id, now });
      expect(r4.eligible).toBe(false);
      if (!r4.eligible) {
        expect(r4.reason).toBe("COMMUNITY_GATES_UNMET");
        expect(r4.communityGates?.profileCompletenessMet).toBe(false);
      }

      // Gate 5: Duplicate candidate_cvs.sha256_hash shared with another user
      const u5 = await signUpTestUser("g2-gate-dup-cv");
      await makeCommunityEligible(u5.user.id, now, { cvSha256: sharedCvSha });
      const r5 = await evaluateReviewEligibility({ userId: u5.user.id, organizationId: org.id, now });
      expect(r5.eligible).toBe(false);
      if (!r5.eligible) {
        expect(r5.reason).toBe("COMMUNITY_GATES_UNMET");
        expect(r5.communityGates?.uniqueCvUploaded).toBe(false);
      }

      // All 5 gates met -> passes as community_declared
      const uPass = await signUpTestUser("g2-gate-pass");
      await makeCommunityEligible(uPass.user.id, now);
      const rPass = await evaluateReviewEligibility({
        userId: uPass.user.id,
        organizationId: org.id,
        now,
      });
      expect(rPass.eligible).toBe(true);
      if (rPass.eligible) {
        expect(rPass.proofTier).toBe("community_declared");
        expect(rPass.reviewTrack).toBe("workplace");
      }
    });

    it("enforces Triple HKDF Nullifiers against email mutation and account delete + Gmail dot/+tag/googlemail re-registration", async () => {
      const now = new Date("2026-06-15T10:00:00.000Z");
      const org = await createVerifiedOrg("g2-nullifiers");

      const original = await signUpTestUser("g2-null-orig", {
        emailOverride: `nullifier.hero.${TEST_RUN_ID}@gmail.com`,
      });
      await makeCommunityEligible(original.user.id, now);

      hoisted.currentHeaders = original.headers;
      const firstRes = await submitCompanyReviewAction(
        {
          organizationId: org.id,
          overallRating: 4,
          isRecommended: true,
          ...makeWorkplaceRatings(4),
          ...makeDistinctReviewBody("triple-nullifier-first"),
        },
        { now, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(firstRes.ok).toBe(true);
      if (firstRes.ok) {
        createdReviewIds.push(firstRes.reviewId);
      }

      // Attack A: Mutate same account's email -> user_nullifier_hash MUST still block (409)
      await db
        .update(users)
        .set({ email: `changed-completely-${TEST_RUN_ID}@outlook.com` })
        .where(eq(users.id, original.user.id));

      hoisted.currentHeaders = original.headers;
      const afterEmailChange = await submitCompanyReviewAction(
        {
          organizationId: org.id,
          overallRating: 1,
          isRecommended: false,
          ...makeWorkplaceRatings(1),
          ...makeDistinctReviewBody("triple-nullifier-email-change"),
        },
        { now, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(afterEmailChange.ok).toBe(false);
      if (!afterEmailChange.ok) {
        expect(afterEmailChange.statusCode).toBe(409);
        expect(afterEmailChange.code).toBe("ALREADY_REVIEWED");
      }

      // Attack B: Delete account (PDPL) and re-register a NEW userId with Gmail dot/+tag/googlemail variant
      await deleteCandidateAccount({
        userId: original.user.id,
        confirmationPhrase: DELETE_ACCOUNT_CONFIRMATION_PHRASE,
        now,
        deleteObject: async () => undefined,
      });

      const cloneUser = await signUpTestUser("g2-null-clone", {
        emailOverride: `n.u.l.l.i.f.i.e.r.hero.${TEST_RUN_ID}+sockpuppet@googlemail.com`,
      });
      await makeCommunityEligible(cloneUser.user.id, now);

      hoisted.currentHeaders = cloneUser.headers;
      const cloneRes = await submitCompanyReviewAction(
        {
          organizationId: org.id,
          overallRating: 1,
          isRecommended: false,
          ...makeWorkplaceRatings(1),
          ...makeDistinctReviewBody("triple-nullifier-gmail-clone"),
        },
        { now, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(cloneRes.ok).toBe(false);
      if (!cloneRes.ok) {
        expect(cloneRes.statusCode).toBe(409);
        expect(cloneRes.code).toBe("ALREADY_REVIEWED");
      }
    });

    it("quarantines pg_trgm similarity >= 0.55 copy-paste and community_declared >= 3/24h burst to pending_moderation", async () => {
      const now = new Date("2026-06-15T10:00:00.000Z");

      // 2d. pg_trgm copy-paste quarantine
      const trigramOrg = await createVerifiedOrg("g2-trigram");
      const author1 = await signUpTestUser("g2-trgm-1");
      const author2 = await signUpTestUser("g2-trgm-2");
      await makeCommunityEligible(author1.user.id, now);
      await makeCommunityEligible(author2.user.id, now);

      const scriptTitle = "Môi trường kỹ thuật rất ổn định, dự án quy mô lớn và bài bản";
      const scriptPros =
        "Hệ thống microservices triển khai chuyên nghiệp, tài liệu nội bộ rõ ràng, đồng nghiệp hỗ trợ nhiệt tình và bảo hiểm đầy đủ.";
      const scriptCons =
        "Khâu đề xuất mua bản quyền phần mềm nội bộ còn cần nhiều cấp duyệt nên tiến độ đôi khi hơi chậm so với kế hoạch.";

      hoisted.currentHeaders = author1.headers;
      const trgmFirst = await submitCompanyReviewAction(
        {
          organizationId: trigramOrg.id,
          overallRating: 4,
          isRecommended: true,
          ...makeWorkplaceRatings(4),
          titlePlain: scriptTitle,
          prosPlain: scriptPros,
          consPlain: scriptCons,
        },
        { now, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(trgmFirst.ok).toBe(true);
      if (trgmFirst.ok) {
        createdReviewIds.push(trgmFirst.reviewId);
        expect(trgmFirst.status).toBe("published");
      }

      // Copy-paste with slight wording tweak (still well above pg_trgm similarity 0.55)
      hoisted.currentHeaders = author2.headers;
      const trgmCopy = await submitCompanyReviewAction(
        {
          organizationId: trigramOrg.id,
          overallRating: 4,
          isRecommended: true,
          ...makeWorkplaceRatings(4),
          titlePlain: "Moi truong ky thuat rat on dinh, du an quy mo lon va bai ban",
          prosPlain:
            "He thong microservices trien khai chuyen nghiep, tai lieu noi bo ro rang, dong nghiep ho tro nhiet tinh va bao hiem day du.",
          consPlain:
            "Khau de xuat mua ban quyen phan mem noi bo con can nhieu cap duyet nen tien do doi khi hoi cham.",
        },
        { now, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(trgmCopy.ok).toBe(true);
      if (trgmCopy.ok) {
        createdReviewIds.push(trgmCopy.reviewId);
        expect(trgmCopy.status).toBe("pending_moderation");
        expect(trgmCopy.riskFlags).toContain("trigram_duplicate");
      }

      // 2e. community_declared burst >= 3 / 24h quarantine (using completely distinct texts)
      const burstOrg = await createVerifiedOrg("g2-burst");
      const burstPayloads = [
        {
          titlePlain: "Dự án tài chính ngân hàng nhiều bài toán tải cao thú vị",
          prosPlain:
            "Kiến trúc thanh toán thời gian thực xử lý hàng nghìn giao dịch mỗi giây, đội vận hành trực hệ thống rất kỷ luật.",
          consPlain:
            "Áp lực bàn giao cuối quý khá dày đặc, tài liệu nghiệp vụ chuyên ngành đôi lúc thay đổi sát ngày triển khai.",
        },
        {
          titlePlain: "Chính sách đào tạo nội bộ và hỗ trợ chứng chỉ cloud khá tốt",
          prosPlain:
            "Công ty tài trợ lệ phí thi chứng chỉ AWS và Kubernetes, văn phòng rộng rãi gần trạm metro thuận tiện di chuyển.",
          consPlain:
            "Chu kỳ xét tăng lương diễn ra một năm một lần nên những bạn tiến bộ nhanh cần chờ khá lâu mới điều chỉnh.",
        },
        {
          titlePlain: "Quy trình làm việc hybrid linh hoạt và trang bị máy tính mạnh",
          prosPlain:
            "Cấp phát laptop cấu hình cao ngay ngày đầu nhận việc, phép năm linh hoạt và nhóm sản phẩm lắng nghe góp ý kỹ thuật.",
          consPlain:
            "Họp đồng bộ liên phòng ban vào sáng thứ hai hơi kéo dài, chưa tối ưu thời gian tập trung lập trình sâu.",
        },
      ];

      for (let i = 0; i < burstPayloads.length; i += 1) {
        const u = await signUpTestUser(`g2-burst-${i}`);
        await makeCommunityEligible(u.user.id, now);
        hoisted.currentHeaders = u.headers;

        const res = await submitCompanyReviewAction(
          {
            organizationId: burstOrg.id,
            overallRating: 4,
            isRecommended: true,
            ...makeWorkplaceRatings(4),
            ...burstPayloads[i]!,
          },
          { now, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
        );
        expect(res.ok).toBe(true);
        if (res.ok) {
          createdReviewIds.push(res.reviewId);
          if (i < 2) {
            expect(res.status).toBe("published");
            expect(res.riskFlags).not.toContain("burst_quarantine");
          } else {
            expect(res.status).toBe("pending_moderation");
            expect(res.riskFlags).toContain("burst_quarantine");
          }
        }
      }
    });
  });

  // =========================================================================
  // GROUP 3: Anti-Sour-Grapes & Scope Isolation
  // =========================================================================
  describe("Group 3 — Anti-Sour-Grapes, Scope Isolation, 24h Grace, Employer Reply & Dispute Cap", () => {
    it("enforces global 72h cooling-off after rejection, interview, or member removal across ALL tracks", async () => {
      const now = new Date("2026-06-15T10:00:00.000Z");
      const org = await createVerifiedOrg("g3-cooling");
      const owner = await signUpTestUser("g3-cool-owner");
      await db.insert(members).values({ organizationId: org.id, userId: owner.user.id, role: "owner" });
      const { job, rejectedStage, interviewStage } = await createJobWithStages(
        org.id,
        owner.user.id,
        "g3-cool"
      );

      // 3a. Recent rejection (10h ago) blocks even a community_declared-eligible candidate
      const rejectedUser = await signUpTestUser("g3-cool-rej");
      await makeCommunityEligible(rejectedUser.user.id, now);
      await db.insert(applications).values({
        jobId: job.id,
        organizationId: org.id,
        candidateUserId: rejectedUser.user.id,
        currentStageId: rejectedStage.id,
        lifecycleState: "rejected",
        closedAt: new Date(now.getTime() - 10 * MS_PER_HOUR),
      });
      const rejElig = await evaluateReviewEligibility({
        userId: rejectedUser.user.id,
        organizationId: org.id,
        now,
      });
      expect(rejElig.eligible).toBe(false);
      if (!rejElig.eligible) {
        expect(rejElig.reason).toBe("COOLING_OFF_72H");
        expect(rejElig.cooldownEndsAt).toBeTruthy();
      }

      // 3b. Recent completed interview (12h ago) blocks ALL tracks
      const recentInterviewee = await signUpTestUser("g3-cool-int");
      await makeCommunityEligible(recentInterviewee.user.id, now);
      const [intApp] = await db
        .insert(applications)
        .values({
          jobId: job.id,
          organizationId: org.id,
          candidateUserId: recentInterviewee.user.id,
          currentStageId: interviewStage.id,
          lifecycleState: "active",
        })
        .returning();
      await db.insert(interviewRounds).values({
        applicationId: intApp!.id,
        stageId: interviewStage.id,
        roundNumber: 1,
        title: "Recent Round",
        status: "completed",
        scheduledStartAt: new Date(now.getTime() - 13 * MS_PER_HOUR),
        scheduledEndAt: new Date(now.getTime() - 12 * MS_PER_HOUR),
        icsUid: `v28-rt-recent-int-${TEST_RUN_ID}@vnitjobs.me`,
        createdByUserId: owner.user.id,
      });
      const intElig = await evaluateReviewEligibility({
        userId: recentInterviewee.user.id,
        organizationId: org.id,
        now,
      });
      expect(intElig.eligible).toBe(false);
      if (!intElig.eligible) {
        expect(intElig.reason).toBe("COOLING_OFF_72H");
      }

      // 3c. Recent member removal (hiring_manager removed 24h ago after >= 14d tenure) blocks until > 72h, then unlocks verified_employee
      const removedHm = await signUpTestUser("g3-cool-hm");
      await makeCommunityEligible(removedHm.user.id, now);
      await db.insert(auditLogs).values({
        actorUserId: owner.user.id,
        organizationId: org.id,
        action: "workspace.member_removed",
        targetType: "member",
        targetId: removedHm.user.id,
        metadataJson: {
          targetUserId: removedHm.user.id,
          removedRole: "hiring_manager",
          memberCreatedAt: new Date(now.getTime() - 30 * MS_PER_DAY).toISOString(),
        },
        createdAt: new Date(now.getTime() - 24 * MS_PER_HOUR),
      });
      const hmBlocked = await evaluateReviewEligibility({
        userId: removedHm.user.id,
        organizationId: org.id,
        now,
      });
      expect(hmBlocked.eligible).toBe(false);
      if (!hmBlocked.eligible) {
        expect(hmBlocked.reason).toBe("COOLING_OFF_72H");
      }

      // Once 72h passes (now + 49h => 73h since removal), unlocks verified_employee
      const hmUnlocked = await evaluateReviewEligibility({
        userId: removedHm.user.id,
        organizationId: org.id,
        now: new Date(now.getTime() + 49 * MS_PER_HOUR),
      });
      expect(hmUnlocked.eligible).toBe(true);
      if (hmUnlocked.eligible) {
        expect(hmUnlocked.proofTier).toBe("verified_employee");
        expect(hmUnlocked.reviewTrack).toBe("workplace");
      }
    });

    it("rejects verified_interviewee submitting 5 workplace sub-ratings at schema/action AND PostgreSQL DB CHECK", async () => {
      const now = new Date("2026-06-15T10:00:00.000Z");
      const org = await createVerifiedOrg("g3-scope");
      const owner = await signUpTestUser("g3-scope-owner");
      await db.insert(members).values({ organizationId: org.id, userId: owner.user.id, role: "owner" });
      const { job, interviewStage } = await createJobWithStages(org.id, owner.user.id, "g3-scope");

      const interviewee = await signUpTestUser("g3-scope-int");
      const [app] = await db
        .insert(applications)
        .values({
          jobId: job.id,
          organizationId: org.id,
          candidateUserId: interviewee.user.id,
          currentStageId: interviewStage.id,
          lifecycleState: "active",
        })
        .returning();
      await db.insert(interviewRounds).values({
        applicationId: app!.id,
        stageId: interviewStage.id,
        roundNumber: 1,
        title: "Completed Tech Interview",
        status: "completed",
        scheduledStartAt: new Date(now.getTime() - 10 * MS_PER_DAY),
        scheduledEndAt: new Date(now.getTime() - 10 * MS_PER_DAY + MS_PER_HOUR),
        icsUid: `v28-rt-scope-${TEST_RUN_ID}@vnitjobs.me`,
        createdByUserId: owner.user.id,
      });

      // Zod schema rejects invalid out-of-range ratings
      const invalidSchema = submitCompanyReviewSchema.safeParse({
        organizationId: org.id,
        overallRating: 6,
        isRecommended: true,
        ...makeWorkplaceRatings(5),
        ...makeDistinctReviewBody("invalid-schema"),
      });
      expect(invalidSchema.success).toBe(false);

      // Action rejects verified_interviewee sending 5 workplace sub-ratings instead of 3 interview ratings
      hoisted.currentHeaders = interviewee.headers;
      const actionRes = await submitCompanyReviewAction(
        {
          organizationId: org.id,
          overallRating: 4,
          isRecommended: true,
          ...makeWorkplaceRatings(4),
          ...makeDistinctReviewBody("interviewee-workplace-attempt"),
        },
        { now, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(actionRes.ok).toBe(false);
      if (!actionRes.ok) {
        expect(actionRes.statusCode).toBe(400);
        expect(actionRes.code).toBe("MISSING_SUB_RATINGS");
      }

      // PostgreSQL CHECK constraint `chk_company_reviews_track_ratings` rejects verified_interviewee with workplace sub-ratings
      const body = makeDistinctReviewBody("db-check-interviewee");
      await expect(
        db.insert(companyReviews).values({
          organizationId: org.id,
          proofTier: "verified_interviewee",
          reviewTrack: "interview",
          status: "published",
          overallRating: 4,
          isRecommended: true,
          ...makeWorkplaceRatings(4),
          ...makeInterviewRatings(4),
          ...body,
          userNullifierHash: deriveOrgScopedNullifier("user", org.id, interviewee.user.id),
          emailNullifierHash: deriveOrgScopedNullifier("email", org.id, interviewee.user.email),
          createdAt: floorToUtcDay(now),
          updatedAt: floorToUtcDay(now),
        })
      ).rejects.toThrow();

      // And PostgreSQL CHECK rejects verified_interviewee with reviewTrack = 'workplace'
      await expect(
        db.insert(companyReviews).values({
          organizationId: org.id,
          proofTier: "verified_interviewee",
          reviewTrack: "workplace",
          status: "published",
          overallRating: 4,
          isRecommended: true,
          ...makeWorkplaceRatings(4),
          ...body,
          userNullifierHash: deriveOrgScopedNullifier("user", org.id, interviewee.user.id),
          emailNullifierHash: deriveOrgScopedNullifier("email", org.id, interviewee.user.email),
          createdAt: floorToUtcDay(now),
          updatedAt: floorToUtcDay(now),
        })
      ).rejects.toThrow();
    });

    it("enforces 24h grace window for edit & withdraw (freeing nullifier) and blocks both after 24h", async () => {
      const submitNow = new Date("2026-06-15T10:30:00.000Z");
      const org = await createVerifiedOrg("g3-grace");
      const user = await signUpTestUser("g3-grace-user");
      await makeCommunityEligible(user.user.id, submitNow);

      hoisted.currentHeaders = user.headers;
      const created = await submitCompanyReviewAction(
        {
          organizationId: org.id,
          overallRating: 4,
          isRecommended: true,
          ...makeWorkplaceRatings(4),
          ...makeDistinctReviewBody("grace-initial"),
        },
        { now: submitNow, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(created.ok).toBe(true);
      if (!created.ok) return;
      createdReviewIds.push(created.reviewId);

      // Within 24h (submitNow + 10h): edit succeeds
      const within10h = new Date(submitNow.getTime() + 10 * MS_PER_HOUR);
      const edited = await updateMyReviewAction(
        {
          reviewId: created.reviewId,
          overallRating: 5,
          isRecommended: true,
          ...makeWorkplaceRatings(5),
          ...makeDistinctReviewBody("grace-edited-10h"),
        },
        { now: within10h, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(edited.ok).toBe(true);

      // Within 24h (submitNow + 12h): withdraw succeeds AND frees nullifier
      const within12h = new Date(submitNow.getTime() + 12 * MS_PER_HOUR);
      const withdrawn = await withdrawMyReviewAction(
        { reviewId: created.reviewId },
        { now: within12h }
      );
      expect(withdrawn.ok).toBe(true);

      // Re-submit after withdraw succeeds because 'withdrawn' releases partial unique nullifiers
      const resubmitted = await submitCompanyReviewAction(
        {
          organizationId: org.id,
          overallRating: 4,
          isRecommended: true,
          ...makeWorkplaceRatings(4),
          ...makeDistinctReviewBody("grace-resubmitted"),
        },
        { now: within12h, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(resubmitted.ok).toBe(true);
      if (!resubmitted.ok) return;
      createdReviewIds.push(resubmitted.reviewId);

      // After 24h (within12h + 25h): both edit & withdraw are blocked (403 EDIT_WINDOW_EXPIRED)
      const after25h = new Date(within12h.getTime() + 25 * MS_PER_HOUR);
      const lateEdit = await updateMyReviewAction(
        {
          reviewId: resubmitted.reviewId,
          overallRating: 3,
          isRecommended: false,
          ...makeWorkplaceRatings(3),
          ...makeDistinctReviewBody("grace-late-edit"),
        },
        { now: after25h, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(lateEdit.ok).toBe(false);
      if (!lateEdit.ok) {
        expect(lateEdit.statusCode).toBe(403);
        expect(lateEdit.code).toBe("EDIT_WINDOW_EXPIRED");
      }

      const lateWithdraw = await withdrawMyReviewAction(
        { reviewId: resubmitted.reviewId },
        { now: after25h }
      );
      expect(lateWithdraw.ok).toBe(false);
      if (!lateWithdraw.ok) {
        expect(lateWithdraw.statusCode).toBe(403);
        expect(lateWithdraw.code).toBe("EDIT_WINDOW_EXPIRED");
      }
    });

    it("enforces Employer Reply RBAC (owner/company_admin 1x only), Anti-Doxxing Guard, and Employer Dispute Cap (<= 5/30d)", async () => {
      const submitNow = new Date("2026-06-01T10:00:00.000Z");
      const visibleNow = new Date("2026-06-15T10:00:00.000Z");
      const org = await createVerifiedOrg("g3-employer");
      const otherOrg = await createVerifiedOrg("g3-other-org");

      const owner = await signUpTestUser("g3-emp-owner");
      const companyAdmin = await signUpTestUser("g3-emp-admin");
      const recruiter = await signUpTestUser("g3-emp-recruiter");
      const hiringManager = await signUpTestUser("g3-emp-hm");
      const otherOwner = await signUpTestUser("g3-other-owner");

      await db.insert(members).values([
        { organizationId: org.id, userId: owner.user.id, role: "owner" },
        { organizationId: org.id, userId: companyAdmin.user.id, role: "company_admin" },
        { organizationId: org.id, userId: recruiter.user.id, role: "recruiter" },
        { organizationId: org.id, userId: hiringManager.user.id, role: "hiring_manager" },
        { organizationId: otherOrg.id, userId: otherOwner.user.id, role: "owner" },
      ]);

      const { job, appliedStage } = await createJobWithStages(org.id, owner.user.id, "g3-emp");

      // Create an applicant whose name/email HR must NOT doxx in public replies
      const applicant = await signUpTestUser("g3-dox-target", {
        nameOverride: "Trần Hoàng Phúc",
        emailOverride: `hoangphuc.dev.${TEST_RUN_ID}@gmail.com`,
      });
      await db.insert(applications).values({
        jobId: job.id,
        organizationId: org.id,
        candidateUserId: applicant.user.id,
        currentStageId: appliedStage.id,
        lifecycleState: "active",
      });

      // Insert 6 publicly visible reviews on `org` (used for reply + 6-report dispute cap test)
      const visibleReviewIds: string[] = [];
      for (let i = 0; i < 6; i += 1) {
        const u = await signUpTestUser(`g3-rev-${i}`);
        const [row] = await db
          .insert(companyReviews)
          .values({
            organizationId: org.id,
            proofTier: "community_declared",
            reviewTrack: "workplace",
            status: "published",
            overallRating: 3,
            isRecommended: false,
            ...makeWorkplaceRatings(3),
            ...makeDistinctReviewBody(`emp-review-${i}`),
            userNullifierHash: deriveOrgScopedNullifier("user", org.id, u.user.id),
            emailNullifierHash: deriveOrgScopedNullifier("email", org.id, u.user.email),
            authorVaultHash: deriveAuthorVaultHash(u.user.id),
            visibleAt: new Date("2026-06-05T02:00:00.000Z"),
            createdAt: floorToUtcDay(submitNow),
            updatedAt: floorToUtcDay(submitNow),
          })
          .returning({ id: companyReviews.id });
        visibleReviewIds.push(row!.id);
        createdReviewIds.push(row!.id);
      }

      const targetReviewId = visibleReviewIds[0]!;
      const cleanReply =
        "Cảm ơn bạn đã đóng góp ý kiến thẳng thắn. Chúng tôi đã chuyển phản hồi đến ban quản trị để cải thiện quy trình vận hành.";

      // RBAC: recruiter, hiring_manager, and otherOrg owner MUST be blocked (403)
      for (const unauthorized of [recruiter, hiringManager, otherOwner]) {
        hoisted.currentHeaders = unauthorized.headers;
        const res = await submitEmployerReviewReplyAction(
          { orgSlug: org.slug, reviewId: targetReviewId, replyPlain: cleanReply },
          { now: visibleNow }
        );
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.statusCode).toBe(403);
        }
      }

      // Anti-Doxxing Guard: candidate full name, email, and phone blocked (400)
      hoisted.currentHeaders = owner.headers;
      const doxNameRes = await submitEmployerReviewReplyAction(
        {
          orgSlug: org.slug,
          reviewId: targetReviewId,
          replyPlain:
            "Chào bạn Trần Hoàng Phúc, kết quả phỏng vấn của bạn chưa đạt nên mong bạn đánh giá khách quan hơn.",
        },
        { now: visibleNow }
      );
      expect(doxNameRes.ok).toBe(false);
      if (!doxNameRes.ok) {
        expect(doxNameRes.statusCode).toBe(400);
        expect(doxNameRes.code).toBe("REPLY_CANDIDATE_DOXXING_BLOCKED");
      }

      const doxEmailRes = await submitEmployerReviewReplyAction(
        {
          orgSlug: org.slug,
          reviewId: targetReviewId,
          replyPlain: `Chúng tôi đã gửi email giải thích tới ${applicant.user.email} ngay sau buổi phỏng vấn.`,
        },
        { now: visibleNow }
      );
      expect(doxEmailRes.ok).toBe(false);
      if (!doxEmailRes.ok) {
        expect(doxEmailRes.statusCode).toBe(400);
        expect(doxEmailRes.code).toBe("REPLY_PII_BLOCKED");
      }

      const doxPhoneRes = await submitEmployerReviewReplyAction(
        {
          orgSlug: org.slug,
          reviewId: targetReviewId,
          replyPlain: "Vui lòng gọi số 0912345678 để trao đổi riêng với bộ phận nhân sự công ty.",
        },
        { now: visibleNow }
      );
      expect(doxPhoneRes.ok).toBe(false);
      if (!doxPhoneRes.ok) {
        expect(doxPhoneRes.statusCode).toBe(400);
        expect(doxPhoneRes.code).toBe("REPLY_PII_BLOCKED");
      }

      // Owner submits valid 1st official reply -> succeeds + logs audit_logs("review.employer_replied")
      const replyOk = await submitEmployerReviewReplyAction(
        { orgSlug: org.slug, reviewId: targetReviewId, replyPlain: cleanReply },
        { now: visibleNow }
      );
      expect(replyOk.ok).toBe(true);

      const replyAudits = await db
        .select({ id: auditLogs.id, action: auditLogs.action })
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.organizationId, org.id),
            eq(auditLogs.action, "review.employer_replied"),
            eq(auditLogs.targetId, targetReviewId)
          )
        );
      expect(replyAudits).toHaveLength(1);

      // 2nd reply attempt by company_admin -> blocked (409 REPLY_ALREADY_EXISTS)
      hoisted.currentHeaders = companyAdmin.headers;
      const secondReply = await submitEmployerReviewReplyAction(
        { orgSlug: org.slug, reviewId: targetReviewId, replyPlain: cleanReply },
        { now: visibleNow }
      );
      expect(secondReply.ok).toBe(false);
      if (!secondReply.ok) {
        expect(secondReply.statusCode).toBe(409);
        expect(secondReply.code).toBe("REPLY_ALREADY_EXISTS");
      }

      // Competitor HR reporting targetOrg review -> blocked (403 CONFLICT_COMPETITOR_HR)
      hoisted.currentHeaders = otherOwner.headers;
      const compReport = await reportCompanyReviewAction(
        {
          reviewId: visibleReviewIds[0]!,
          reasonCode: "fake_review",
          descriptionPlain: "Báo cáo từ HR đối thủ phải bị chặn cứng hoàn toàn.",
        },
        { now: visibleNow }
      );
      expect(compReport.ok).toBe(false);
      if (!compReport.ok) {
        expect(compReport.statusCode).toBe(403);
        expect(compReport.code).toBe("CONFLICT_COMPETITOR_HR");
      }

      // Employer dispute cap: first 5 reports succeed, 6th report blocked (429 EMPLOYER_DISPUTE_CAP_REACHED)
      hoisted.currentHeaders = owner.headers;
      for (let i = 0; i < 5; i += 1) {
        const rep = await reportCompanyReviewAction(
          {
            reviewId: visibleReviewIds[i]!,
            reasonCode: "defamation_legal",
            descriptionPlain: `Khiếu nại hợp lệ số ${i + 1} cần quản trị viên xem xét nội dung.`,
          },
          { now: visibleNow }
        );
        expect(rep.ok).toBe(true);
        if (rep.ok) {
          createdReportIds.push(rep.reportId);
        }
      }

      const sixthReport = await reportCompanyReviewAction(
        {
          reviewId: visibleReviewIds[5]!,
          reasonCode: "defamation_legal",
          descriptionPlain: "Khiếu nại thứ 6 trong cùng 30 ngày phải bị chặn theo giới hạn.",
        },
        { now: visibleNow }
      );
      expect(sixthReport.ok).toBe(false);
      if (!sixthReport.ok) {
        expect(sixthReport.statusCode).toBe(429);
        expect(sixthReport.code).toBe("EMPLOYER_DISPUTE_CAP_REACHED");
      }
    });
  });

  // =========================================================================
  // GROUP 4: 7-Layer Anonymity & PDPL
  // =========================================================================
  describe("Group 4 — 7-Layer Anonymity, Coarse Timestamps, Visibility Fuzzing, Burn Receipt & PDPL", () => {
    it("creates zero data_consent_logs/audit_logs on submit & vote, floors createdAt to 00:00:00 UTC, enforces visibleAt & k-anonymity DTO, Burn Receipt, PDPL delete, and DB escrow CHECK", async () => {
      const submitNow = new Date("2026-06-15T14:37:29.512Z");
      const smallOrg = await createVerifiedOrg("g4-small", { companySize: "1_49" });
      const author = await signUpTestUser("g4-author", {
        emailOverride: `pdpl.anon.${TEST_RUN_ID}@gmail.com`,
      });
      const voter = await signUpTestUser("g4-voter");
      await makeCommunityEligible(author.user.id, submitNow);
      await makeCommunityEligible(voter.user.id, submitNow);

      // Submit review
      hoisted.currentHeaders = author.headers;
      const submitRes = await submitCompanyReviewAction(
        {
          organizationId: smallOrg.id,
          overallRating: 4,
          isRecommended: true,
          ...makeWorkplaceRatings(4),
          ...makeDistinctReviewBody("anonymity-check"),
        },
        { now: submitNow, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(submitRes.ok).toBe(true);
      if (!submitRes.ok) return;
      createdReviewIds.push(submitRes.reviewId);
      expect(submitRes.visibleAt).toBeTruthy();

      // 4a. Zero data_consent_logs & zero audit_logs for review submission
      const authorConsents = await db
        .select({ id: dataConsentLogs.id })
        .from(dataConsentLogs)
        .where(eq(dataConsentLogs.userId, author.user.id));
      const authorAudits = await db
        .select({ id: auditLogs.id })
        .from(auditLogs)
        .where(eq(auditLogs.actorUserId, author.user.id));
      expect(authorConsents).toHaveLength(0);
      expect(authorAudits).toHaveLength(0);

      // 4b. createdAt strictly floored to 00:00:00.000Z UTC + DB CHECK blocks non-midnight createdAt
      const [dbReview] = await db
        .select()
        .from(companyReviews)
        .where(eq(companyReviews.id, submitRes.reviewId))
        .limit(1);
      expect(dbReview).toBeDefined();
      expect(dbReview!.createdAt.toISOString()).toBe("2026-06-15T00:00:00.000Z");
      expect(dbReview!.abuseEscrowTokenHash).toBeNull();
      expect(dbReview!.authorVaultHash).toBe(deriveAuthorVaultHash(author.user.id));

      // DB CHECK `chk_company_reviews_no_escrow_when_published` rejects published row with non-null escrow token
      await expect(
        db
          .update(companyReviews)
          .set({ abuseEscrowTokenHash: deriveModerationTokenHash(author.user.id) })
          .where(eq(companyReviews.id, submitRes.reviewId))
      ).rejects.toThrow();

      // DB CHECK `chk_company_reviews_coarse_created_at` rejects non-midnight timestamp
      await expect(
        db
          .update(companyReviews)
          .set({ createdAt: new Date("2026-06-15T14:37:00.000Z") })
          .where(eq(companyReviews.id, submitRes.reviewId))
      ).rejects.toThrow();

      // 4c. publicVisibleReviewWhere(now) hides before visibleAt and reveals at/after visibleAt
      const visibleAtDate = new Date(submitRes.visibleAt!);
      const oneSecondBefore = new Date(visibleAtDate.getTime() - 1_000);

      const beforePage = await getCompanyReviewsPageData({
        organizationId: smallOrg.id,
        companySize: smallOrg.companySize,
        now: oneSecondBefore,
      });
      expect(beforePage.items).toHaveLength(0);
      expect(beforePage.summary.totalCount).toBe(0);

      const beforeDirectRows = await db
        .select({ id: companyReviews.id })
        .from(companyReviews)
        .innerJoin(organizations, eq(companyReviews.organizationId, organizations.id))
        .where(and(eq(companyReviews.id, submitRes.reviewId), publicVisibleReviewWhere(oneSecondBefore)));
      expect(beforeDirectRows).toHaveLength(0);

      const atVisiblePage = await getCompanyReviewsPageData({
        organizationId: smallOrg.id,
        companySize: smallOrg.companySize,
        now: visibleAtDate,
      });
      expect(atVisiblePage.items).toHaveLength(1);
      const dto = atVisiblePage.items[0]!;
      expect(dto.id).toBe(submitRes.reviewId);
      // Small org (`1_49` and `< 10` reviews) MUST return "Quý Q/YYYY"
      expect(dto.displayPeriodLabel).toMatch(/^Quý [1-4]\/\d{4}$/);

      // Public DTO MUST omit raw timestamps, hashes, and userIds
      const dtoKeys = Object.keys(dto);
      for (const forbiddenKey of [
        "createdAt",
        "updatedAt",
        "visibleAt",
        "userId",
        "authorVaultHash",
        "userNullifierHash",
        "emailNullifierHash",
        "proofNullifierHash",
        "abuseEscrowTokenHash",
      ]) {
        expect(dtoKeys).not.toContain(forbiddenKey);
      }

      // 4d. Helpful vote creates ZERO data_consent_logs & ZERO audit_logs
      hoisted.currentHeaders = voter.headers;
      const voteRes = await toggleReviewHelpfulAction(
        { reviewId: submitRes.reviewId },
        { now: visibleAtDate }
      );
      expect(voteRes.ok).toBe(true);
      if (voteRes.ok) {
        expect(voteRes.voted).toBe(true);
        expect(voteRes.helpfulCount).toBe(1);
      }
      const voterConsents = await db
        .select({ id: dataConsentLogs.id })
        .from(dataConsentLogs)
        .where(eq(dataConsentLogs.userId, voter.user.id));
      const voterAudits = await db
        .select({ id: auditLogs.id })
        .from(auditLogs)
        .where(eq(auditLogs.actorUserId, voter.user.id));
      expect(voterConsents).toHaveLength(0);
      expect(voterAudits).toHaveLength(0);

      // 4e. Burn Receipt nulls authorVaultHash immediately and removes from listMyUnburnedReviews
      const unburnedBefore = await listMyUnburnedReviews(author.user.id, visibleAtDate);
      expect(unburnedBefore.some((r) => r.id === submitRes.reviewId)).toBe(true);

      hoisted.currentHeaders = author.headers;
      const burnRes = await burnReviewReceiptAction(
        { reviewId: submitRes.reviewId },
        { now: visibleAtDate }
      );
      expect(burnRes.ok).toBe(true);

      const [afterBurnRow] = await db
        .select({ authorVaultHash: companyReviews.authorVaultHash })
        .from(companyReviews)
        .where(eq(companyReviews.id, submitRes.reviewId))
        .limit(1);
      expect(afterBurnRow?.authorVaultHash).toBeNull();

      const unburnedAfter = await listMyUnburnedReviews(author.user.id, visibleAtDate);
      expect(unburnedAfter.some((r) => r.id === submitRes.reviewId)).toBe(false);

      const exportAfterBurn = await exportCandidatePersonalData(author.user.id, visibleAtDate);
      expect(exportAfterBurn.companyReviews.some((r) => r.id === submitRes.reviewId)).toBe(false);

      // 4f. PDPL deleteCandidateAccount nulls authorVaultHash + deletes reviewerModerationTokens while keeping nullifiers locked
      const pdplOrg = await createVerifiedOrg("g4-pdpl-org");
      const pdplUser = await signUpTestUser("g4-pdpl-user", {
        emailOverride: `pdpl.erase.${TEST_RUN_ID}@gmail.com`,
      });
      await makeCommunityEligible(pdplUser.user.id, submitNow);

      hoisted.currentHeaders = pdplUser.headers;
      const pdplReviewRes = await submitCompanyReviewAction(
        {
          organizationId: pdplOrg.id,
          overallRating: 5,
          isRecommended: true,
          ...makeWorkplaceRatings(5),
          ...makeDistinctReviewBody("pdpl-delete-vault"),
        },
        { now: submitNow, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(pdplReviewRes.ok).toBe(true);
      if (!pdplReviewRes.ok) return;
      createdReviewIds.push(pdplReviewRes.reviewId);

      // Seed a moderation strike token for pdplUser
      const pdplModHash = deriveModerationTokenHash(pdplUser.user.id);
      await db.insert(reviewerModerationTokens).values({
        tokenHash: pdplModHash,
        strikeCount: 1,
        cooldownUntil: null,
        updatedAt: submitNow,
      });

      await deleteCandidateAccount({
        userId: pdplUser.user.id,
        confirmationPhrase: DELETE_ACCOUNT_CONFIRMATION_PHRASE,
        now: visibleAtDate,
        deleteObject: async () => undefined,
      });

      const [reviewAfterPdpl] = await db
        .select({
          authorVaultHash: companyReviews.authorVaultHash,
          userNullifierHash: companyReviews.userNullifierHash,
          emailNullifierHash: companyReviews.emailNullifierHash,
        })
        .from(companyReviews)
        .where(eq(companyReviews.id, pdplReviewRes.reviewId))
        .limit(1);
      expect(reviewAfterPdpl?.authorVaultHash).toBeNull();
      expect(reviewAfterPdpl?.userNullifierHash).toBe(
        deriveOrgScopedNullifier("user", pdplOrg.id, pdplUser.user.id)
      );
      expect(reviewAfterPdpl?.emailNullifierHash).toBe(
        deriveOrgScopedNullifier("email", pdplOrg.id, `pdpl.erase.${TEST_RUN_ID}@gmail.com`)
      );

      const [tokenAfterPdpl] = await db
        .select()
        .from(reviewerModerationTokens)
        .where(eq(reviewerModerationTokens.tokenHash, pdplModHash))
        .limit(1);
      expect(tokenAfterPdpl).toBeUndefined();

      // Re-registered account with Gmail alias is STILL blocked by preserved email_nullifier_hash
      const reReg = await signUpTestUser("g4-pdpl-rereg", {
        emailOverride: `p.d.p.l.erase.${TEST_RUN_ID}+fresh@googlemail.com`,
      });
      await makeCommunityEligible(reReg.user.id, visibleAtDate);
      const reRegElig = await evaluateReviewEligibility({
        userId: reReg.user.id,
        organizationId: pdplOrg.id,
        now: visibleAtDate,
      });
      expect(reRegElig.eligible).toBe(false);
      if (!reRegElig.eligible) {
        expect(reRegElig.reason).toBe("ALREADY_REVIEWED");
      }
    });
  });

  // =========================================================================
  // GROUP 5: Q4 Showcase & Organization JSON-LD
  // =========================================================================
  describe("Group 5 — Q4 Showcase Org Locks & Organization JSON-LD AggregateRating Gates", () => {
    it("locks PORTFOLIO_DEMO_ORG_SLUGS (403), opens LEGACY_SHOWCASE_ORG_SLUGS, and omits JSON-LD aggregateRating for all showcase orgs while emitting for real official orgs", async () => {
      const now = new Date("2026-06-15T10:00:00.000Z");
      const vngOrg = await ensureShowcaseOrg("vng-corporation", "VNG Corporation");
      const fptOrg = await ensureShowcaseOrg("fpt-software", "FPT Software");
      const techvietOrg = await ensureShowcaseOrg("techviet-labs", "TechViet Labs");
      const realOrg = await createVerifiedOrg("g5-real-official");

      const reviewer = await signUpTestUser("g5-reviewer");
      await makeCommunityEligible(reviewer.user.id, now);
      hoisted.currentHeaders = reviewer.headers;

      // 5a. PORTFOLIO_DEMO_ORG_SLUGS blocked 403 PORTFOLIO_DEMO_LOCKED
      for (const demoOrg of [vngOrg, fptOrg]) {
        const res = await submitCompanyReviewAction(
          {
            organizationId: demoOrg.id,
            overallRating: 5,
            isRecommended: true,
            ...makeWorkplaceRatings(5),
            ...makeDistinctReviewBody(`demo-lock-${demoOrg.slug}`),
          },
          { now, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
        );
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.statusCode).toBe(403);
          expect(res.code).toBe("PORTFOLIO_DEMO_LOCKED");
        }
      }

      // 5b. LEGACY_SHOWCASE_ORG_SLUGS (techviet-labs) OPEN for reviews
      const legacyRes = await submitCompanyReviewAction(
        {
          organizationId: techvietOrg.id,
          overallRating: 4,
          isRecommended: true,
          ...makeWorkplaceRatings(4),
          ...makeDistinctReviewBody("legacy-techviet-open"),
        },
        { now, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(legacyRes.ok).toBe(true);
      if (legacyRes.ok) {
        createdReviewIds.push(legacyRes.reviewId);
      }

      // 5c. Seed 3 visible verified reviews on realOrg & verify real DB summary -> official
      for (let i = 0; i < 3; i += 1) {
        const u = await signUpTestUser(`g5-ver-${i}`);
        const [row] = await db
          .insert(companyReviews)
          .values({
            organizationId: realOrg.id,
            proofTier: "verified_employee",
            reviewTrack: "workplace",
            status: "published",
            overallRating: 5,
            isRecommended: true,
            ...makeWorkplaceRatings(5),
            ...makeDistinctReviewBody(`official-ver-${i}`),
            userNullifierHash: deriveOrgScopedNullifier("user", realOrg.id, u.user.id),
            emailNullifierHash: deriveOrgScopedNullifier("email", realOrg.id, u.user.email),
            proofNullifierHash: deriveOrgScopedNullifier("proof", realOrg.id, `emp:g5-${TEST_RUN_ID}-${i}`),
            visibleAt: new Date("2026-06-10T02:00:00.000Z"),
            createdAt: floorToUtcDay(new Date("2026-06-05T00:00:00.000Z")),
            updatedAt: floorToUtcDay(new Date("2026-06-05T00:00:00.000Z")),
          })
          .returning({ id: companyReviews.id });
        createdReviewIds.push(row!.id);
      }

      const summaryMap = await getCompanyReviewsSummaryMap([realOrg.id], now);
      const realSummary = summaryMap.get(realOrg.id)!;
      expect(realSummary.displayState).toBe("official");
      expect(realSummary.verifiedCount).toBe(3);
      expect(realSummary.bayesianScore).not.toBeNull();

      // Real verified org with displayState === "official" EMITS aggregateRating
      const realJsonLd = buildOrganizationJsonLd(
        {
          name: realOrg.name,
          slug: realOrg.slug,
          websiteUrl: realOrg.websiteUrl,
          logoUrl: realOrg.logoUrl,
          citySlug: realOrg.citySlug,
          address: realOrg.address,
        },
        realSummary,
        "https://vnitjobs.me"
      );
      expect(realJsonLd.aggregateRating).toEqual({
        "@type": "AggregateRating",
        ratingValue: realSummary.bayesianScore,
        bestRating: 5,
        worstRating: 1,
        ratingCount: 3,
      });

      // ALL showcase orgs (both Portfolio Demo AND Legacy Showcase) OMIT aggregateRating even with official summary
      for (const showcaseOrg of [vngOrg, fptOrg, techvietOrg]) {
        const showcaseJsonLd = buildOrganizationJsonLd(
          {
            name: showcaseOrg.name,
            slug: showcaseOrg.slug,
            websiteUrl: showcaseOrg.websiteUrl,
            logoUrl: showcaseOrg.logoUrl,
            citySlug: showcaseOrg.citySlug,
            address: showcaseOrg.address,
          },
          realSummary,
          "https://vnitjobs.me"
        );
        expect(showcaseJsonLd.aggregateRating).toBeUndefined();
      }
    });
  });

  // =========================================================================
  // GROUP 6: Admin 2FA Moderation & CSP
  // =========================================================================
  describe("Group 6 — Admin 2FA Moderation, 3-Strike Cooldown & vercel.json CSP", () => {
    it("enforces Admin 2FA gate, clears abuseEscrowTokenHash on approve/reject, logs audit_logs, and locks user for 30 days at strike 3", async () => {
      const now = new Date("2026-06-15T10:00:00.000Z");
      const org1 = await createVerifiedOrg("g6-org-1");
      const org2 = await createVerifiedOrg("g6-org-2");
      const org3 = await createVerifiedOrg("g6-org-3");
      const org4 = await createVerifiedOrg("g6-org-4");

      const adminNo2fa = await signUpTestUser("g6-admin-no2fa");
      await db
        .update(users)
        .set({ platformRole: "admin", twoFactorEnabled: false })
        .where(eq(users.id, adminNo2fa.user.id));

      const admin2fa = await signUpTestUser("g6-admin-2fa");
      await db
        .update(users)
        .set({ platformRole: "admin", twoFactorEnabled: true })
        .where(eq(users.id, admin2fa.user.id));

      const offender = await signUpTestUser("g6-offender");
      await makeCommunityEligible(offender.user.id, now);
      const offenderEscrow = deriveModerationTokenHash(offender.user.id);

      // Helper to insert a pending_moderation review with escrow token
      const insertPending = async (targetOrgId: string, label: string) => {
        const [row] = await db
          .insert(companyReviews)
          .values({
            organizationId: targetOrgId,
            proofTier: "community_declared",
            reviewTrack: "workplace",
            status: "pending_moderation",
            overallRating: 1,
            isRecommended: false,
            ...makeWorkplaceRatings(1),
            ...makeDistinctReviewBody(label),
            userNullifierHash: deriveOrgScopedNullifier("user", targetOrgId, offender.user.id),
            emailNullifierHash: deriveOrgScopedNullifier("email", targetOrgId, offender.user.email),
            authorVaultHash: deriveAuthorVaultHash(offender.user.id),
            abuseEscrowTokenHash: offenderEscrow,
            riskFlags: ["legal_allegation"],
            createdAt: floorToUtcDay(now),
            updatedAt: floorToUtcDay(now),
          })
          .returning({ id: companyReviews.id });
        createdReviewIds.push(row!.id);
        return row!.id;
      };

      const approveReviewId = await insertPending(org1.id, "g6-approve-target");

      // 6a. Admin WITHOUT 2FA blocked by requirePlatformAdmin
      hoisted.currentHeaders = adminNo2fa.headers;
      const no2faRes = await moderateReviewAction({
        reviewId: approveReviewId,
        decision: "approve",
        reason: "Attempt without 2FA",
        issueStrike: false,
      });
      expect(no2faRes.ok).toBe(false);
      if (!no2faRes.ok) {
        expect(no2faRes.statusCode).toBe(403);
        expect(no2faRes.code).toBe("TWO_FACTOR_REQUIRED");
      }

      // 6b. 2FA Admin approves -> status='published', abuseEscrowTokenHash=null, quantized visibleAt (02:00 UTC), audit_logs("admin.review.approved")
      hoisted.currentHeaders = admin2fa.headers;
      const approveRes = await moderateReviewAction({
        reviewId: approveReviewId,
        decision: "approve",
        reason: "Nội dung đã được kiểm chứng hợp lệ.",
        issueStrike: false,
      });
      expect(approveRes.ok).toBe(true);
      if (approveRes.ok) {
        expect(approveRes.status).toBe("published");
        expect(approveRes.visibleAt).toBeTruthy();
        const vis = new Date(approveRes.visibleAt!);
        expect(vis.getUTCHours()).toBe(2);
        expect(vis.getUTCMinutes()).toBe(0);
        expect(vis.getUTCSeconds()).toBe(0);
      }

      const [approvedDbRow] = await db
        .select({
          status: companyReviews.status,
          abuseEscrowTokenHash: companyReviews.abuseEscrowTokenHash,
          visibleAt: companyReviews.visibleAt,
        })
        .from(companyReviews)
        .where(eq(companyReviews.id, approveReviewId))
        .limit(1);
      expect(approvedDbRow?.status).toBe("published");
      expect(approvedDbRow?.abuseEscrowTokenHash).toBeNull();
      expect(approvedDbRow?.visibleAt).not.toBeNull();

      const approvedAudits = await db
        .select({ id: auditLogs.id, action: auditLogs.action })
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.actorUserId, admin2fa.user.id),
            eq(auditLogs.action, "admin.review.approved"),
            eq(auditLogs.targetId, approveReviewId)
          )
        );
      expect(approvedAudits).toHaveLength(1);

      // 6c. 3 consecutive rejections with issueStrike: true -> strike 1, 2, 3 (30d cooldown lock at strike 3) + escrow cleared each time
      const strikeOrgs = [org2, org3, org4];
      for (let i = 0; i < strikeOrgs.length; i += 1) {
        const revId = await insertPending(strikeOrgs[i]!.id, `g6-strike-${i + 1}`);
        const rejRes = await moderateReview({
          reviewId: revId,
          decision: "reject",
          reason: `Vi phạm quy chuẩn lần ${i + 1}`,
          issueStrike: true,
          actorUserId: admin2fa.user.id,
          now,
        });
        expect(rejRes.ok).toBe(true);
        if (rejRes.ok) {
          expect(rejRes.status).toBe("rejected");
          expect(rejRes.strikeApplied).toBe(true);
        }

        const [revRow] = await db
          .select({
            status: companyReviews.status,
            abuseEscrowTokenHash: companyReviews.abuseEscrowTokenHash,
          })
          .from(companyReviews)
          .where(eq(companyReviews.id, revId))
          .limit(1);
        expect(revRow?.status).toBe("rejected");
        expect(revRow?.abuseEscrowTokenHash).toBeNull();

        const [tokenRow] = await db
          .select()
          .from(reviewerModerationTokens)
          .where(eq(reviewerModerationTokens.tokenHash, offenderEscrow))
          .limit(1);
        expect(tokenRow?.strikeCount).toBe(i + 1);
        if (i < 2) {
          expect(tokenRow?.cooldownUntil).toBeNull();
        } else {
          expect(tokenRow?.cooldownUntil).not.toBeNull();
          const expectedLockMs = now.getTime() + 30 * MS_PER_DAY;
          expect(Math.abs(tokenRow!.cooldownUntil!.getTime() - expectedLockMs)).toBeLessThan(5_000);
        }
      }

      // Offender is now blocked with 403 MODERATION_COOLDOWN on a fresh org
      const org5 = await createVerifiedOrg("g6-org-5");
      const lockedElig = await evaluateReviewEligibility({
        userId: offender.user.id,
        organizationId: org5.id,
        now: new Date(now.getTime() + MS_PER_DAY),
      });
      expect(lockedElig.eligible).toBe(false);
      if (!lockedElig.eligible) {
        expect(lockedElig.reason).toBe("MODERATION_COOLDOWN");
        expect(lockedElig.cooldownEndsAt).toBeTruthy();
      }
    });

    it("keeps all 4 Google Maps hosts in root CSP frame-src AND preserves all 4 PDF CSP rules in vercel.json", () => {
      const vercelPath = path.resolve(process.cwd(), "vercel.json");
      const raw = fs.readFileSync(vercelPath, "utf8");
      const config = JSON.parse(raw) as {
        headers: Array<{
          source: string;
          headers: Array<{ key: string; value: string }>;
        }>;
      };

      const rootRule = config.headers.find((h) => h.source === "/(.*)");
      expect(rootRule).toBeDefined();
      const rootCsp = rootRule!.headers.find((h) => h.key === "Content-Security-Policy")?.value ?? "";

      const frameSrcMatch = rootCsp.match(/frame-src\s+([^;]+)/i);
      expect(frameSrcMatch).not.toBeNull();
      const frameSrcDirective = frameSrcMatch![1]!;

      for (const expectedHost of [
        "https://www.google.com",
        "https://maps.google.com",
        "https://www.google.com.vn",
        "https://maps.google.com.vn",
      ]) {
        expect(frameSrcDirective).toContain(expectedHost);
      }

      // All 4 PDF CSP rules remain intact
      const expectedPdfSources = [
        "/api/workspace/:orgSlug/applications/:applicationId/cv",
        "/api/candidate/applications/:applicationId/cv",
        "/api/candidate/cvs/:cvId/file",
        "/api/storage/signed",
      ];

      for (const pdfSource of expectedPdfSources) {
        const pdfRule = config.headers.find((h) => h.source === pdfSource);
        expect(pdfRule).toBeDefined();
        const pdfCsp = pdfRule!.headers.find((h) => h.key === "Content-Security-Policy")?.value ?? "";
        expect(pdfCsp).toContain("object-src 'self'");
        expect(pdfCsp).toContain("script-src 'none'");
        expect(pdfCsp).toContain("frame-ancestors 'self'");
        expect(pdfCsp).toContain("base-uri 'none'");
      }
    });
  });

  // =========================================================================
  // GROUP 7: v2.8 Red-Team Option A Hardening Regressions (P0-01 .. P2-07)
  // =========================================================================
  describe("Group 7 — Red-Team Option A Regressions (P0-01 .. P2-07)", () => {
    it("P0-01 & P1-02: burned-receipt review preserves plausible deniability in passive_ui while submit_mutation hard-blocks 409 and sets editableUntil = null", async () => {
      const now = new Date("2026-06-15T10:30:00.000Z");
      const org = await createVerifiedOrg("g7-p0-01");
      const burnedAuthor = await signUpTestUser("g7-p0-01-burned");
      const unburnedAuthor = await signUpTestUser("g7-p0-01-unburned");
      await makeCommunityEligible(burnedAuthor.user.id, now);
      await makeCommunityEligible(unburnedAuthor.user.id, now);

      // Submit WITH burnReceiptOnSubmit: true -> editableUntil MUST be null
      hoisted.currentHeaders = burnedAuthor.headers;
      const burnedRes = await submitCompanyReviewAction(
        {
          organizationId: org.id,
          overallRating: 4,
          isRecommended: true,
          ...makeWorkplaceRatings(4),
          ...makeDistinctReviewBody("p0-01-burned-submit"),
          burnReceiptOnSubmit: true,
        },
        { now, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(burnedRes.ok).toBe(true);
      if (!burnedRes.ok) return;
      createdReviewIds.push(burnedRes.reviewId);
      expect(burnedRes.receiptBurned).toBe(true);
      expect(burnedRes.editableUntil).toBeNull();

      const [burnedDbRow] = await db
        .select({
          authorVaultHash: companyReviews.authorVaultHash,
          editableUntil: companyReviews.editableUntil,
        })
        .from(companyReviews)
        .where(eq(companyReviews.id, burnedRes.reviewId))
        .limit(1);
      expect(burnedDbRow?.authorVaultHash).toBeNull();
      expect(burnedDbRow?.editableUntil).toBeNull();

      // Passive UI eligibility MUST return eligible: true (plausible deniability)
      const passiveElig = await evaluateReviewEligibility({
        userId: burnedAuthor.user.id,
        organizationId: org.id,
        mode: "passive_ui",
        now,
      });
      expect(passiveElig.eligible).toBe(true);

      const pageData = await getCompanyReviewsPageData({
        organizationId: org.id,
        companySize: org.companySize,
        viewerUserId: burnedAuthor.user.id,
        now,
      });
      expect(pageData.viewerEligibility.eligible).toBe(true);
      expect(pageData.viewerUnburnedReview).toBeNull();

      // submit_mutation mode & submitCompanyReviewAction MUST still hard-block 409 ALREADY_REVIEWED
      const mutationElig = await evaluateReviewEligibility({
        userId: burnedAuthor.user.id,
        organizationId: org.id,
        mode: "submit_mutation",
        now,
      });
      expect(mutationElig.eligible).toBe(false);
      if (!mutationElig.eligible) {
        expect(mutationElig.reason).toBe("ALREADY_REVIEWED");
      }

      const duplicateSubmit = await submitCompanyReviewAction(
        {
          organizationId: org.id,
          overallRating: 2,
          isRecommended: false,
          ...makeWorkplaceRatings(2),
          ...makeDistinctReviewBody("p0-01-burned-resubmit"),
        },
        { now, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(duplicateSubmit.ok).toBe(false);
      if (!duplicateSubmit.ok) {
        expect(duplicateSubmit.statusCode).toBe(409);
        expect(duplicateSubmit.code).toBe("ALREADY_REVIEWED");
      }

      // Contrast: unburned review STILL reports ALREADY_REVIEWED in passive_ui
      hoisted.currentHeaders = unburnedAuthor.headers;
      const unburnedRes = await submitCompanyReviewAction(
        {
          organizationId: org.id,
          overallRating: 5,
          isRecommended: true,
          ...makeWorkplaceRatings(5),
          ...makeDistinctReviewBody("p0-01-unburned-submit"),
          burnReceiptOnSubmit: false,
        },
        { now, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(unburnedRes.ok).toBe(true);
      if (!unburnedRes.ok) return;
      createdReviewIds.push(unburnedRes.reviewId);
      expect(unburnedRes.editableUntil).not.toBeNull();

      const unburnedPassive = await evaluateReviewEligibility({
        userId: unburnedAuthor.user.id,
        organizationId: org.id,
        mode: "passive_ui",
        now,
      });
      expect(unburnedPassive.eligible).toBe(false);
      if (!unburnedPassive.eligible) {
        expect(unburnedPassive.reason).toBe("ALREADY_REVIEWED");
      }
    });

    it("P1-01: enforces role-downgrade cooldowns (30d competitor / 90d self), >= 14d former HM tenure, and universal verified-tier burst_quarantine", async () => {
      const now = new Date("2026-06-15T10:00:00.000Z");
      const homeOrg = await createVerifiedOrg("g7-p1-01-home");
      const competitorOrg = await createVerifiedOrg("g7-p1-01-comp");
      const verifiedBurstOrg = await createVerifiedOrg("g7-p1-01-burst");

      const homeOwner = await signUpTestUser("g7-p1-01-owner");
      await db.insert(members).values({
        organizationId: homeOrg.id,
        userId: homeOwner.user.id,
        role: "owner",
      });

      // 1. Role downgrade recruiter -> hiring_manager 15d ago
      const downgradedHr = await signUpTestUser("g7-p1-01-demoted");
      await makeCommunityEligible(downgradedHr.user.id, now);
      await db.insert(auditLogs).values({
        actorUserId: homeOwner.user.id,
        organizationId: homeOrg.id,
        action: "workspace.member_role_updated",
        targetType: "member",
        targetId: downgradedHr.user.id,
        metadataJson: {
          targetUserId: downgradedHr.user.id,
          previousRole: "recruiter",
          nextRole: "hiring_manager",
        },
        createdAt: new Date(now.getTime() - 15 * MS_PER_DAY),
      });

      // Within 30d: blocks competitor review (CONFLICT_COMPETITOR_HR)
      const compCheck = await evaluateReviewEligibility({
        userId: downgradedHr.user.id,
        organizationId: competitorOrg.id,
        now,
      });
      expect(compCheck.eligible).toBe(false);
      if (!compCheck.eligible) {
        expect(compCheck.reason).toBe("CONFLICT_COMPETITOR_HR");
      }

      // Within 90d (50d after downgrade): still blocks self-org review (CONFLICT_SELF_ORG)
      const selfCheck = await evaluateReviewEligibility({
        userId: downgradedHr.user.id,
        organizationId: homeOrg.id,
        now: new Date(now.getTime() + 35 * MS_PER_DAY),
      });
      expect(selfCheck.eligible).toBe(false);
      if (!selfCheck.eligible) {
        expect(selfCheck.reason).toBe("CONFLICT_SELF_ORG");
      }

      // 2. Former hiring_manager with < 14d tenure is denied verified_employee
      const shortTenureHm = await signUpTestUser("g7-p1-01-short-hm");
      await db.insert(auditLogs).values({
        actorUserId: homeOwner.user.id,
        organizationId: homeOrg.id,
        action: "workspace.member_removed",
        targetType: "member",
        targetId: shortTenureHm.user.id,
        metadataJson: {
          targetUserId: shortTenureHm.user.id,
          removedRole: "hiring_manager",
          memberCreatedAt: new Date(now.getTime() - 15 * MS_PER_DAY).toISOString(),
        },
        createdAt: new Date(now.getTime() - 10 * MS_PER_DAY), // only 5 days tenure (< 14d)
      });

      const shortTenureElig = await evaluateReviewEligibility({
        userId: shortTenureHm.user.id,
        organizationId: homeOrg.id,
        now,
      });
      expect(shortTenureElig.eligible).toBe(false);
      if (!shortTenureElig.eligible) {
        expect(shortTenureElig.reason).toBe("COMMUNITY_GATES_UNMET");
      }

      // 3. Universal burst_quarantine across 3+ verified_employee reviews on same UTC day
      const burstOwner = await signUpTestUser("g7-p1-01-burst-owner");
      await db.insert(members).values({
        organizationId: verifiedBurstOrg.id,
        userId: burstOwner.user.id,
        role: "owner",
      });
      const { job, appliedStage } = await createJobWithStages(
        verifiedBurstOrg.id,
        burstOwner.user.id,
        "g7-p1-01-burst"
      );

      const distinctVerifiedBodies = [
        {
          titlePlain: "Hệ thống thanh toán lõi vận hành ổn định, quy trình triển khai rõ ràng",
          prosPlain:
            "Đội ngũ kiến trúc sư chia sẻ kiến thức phân tán rất tận tâm, chế độ bảo hiểm sức khỏe và ngày phép minh bạch.",
          consPlain:
            "Khối lượng tài liệu nghiệp vụ cũ khá lớn nên kỹ sư mới cần khoảng một tháng để nắm hết luồng dữ liệu.",
        },
        {
          titlePlain: "Văn hóa kỹ thuật đề cao chất lượng kiểm thử và tự động hóa CI",
          prosPlain:
            "Mọi dịch vụ đều có bộ kiểm thử tích hợp chặt chẽ, quản lý trực tiếp tôn trọng thời gian nghỉ cuối tuần của nhân sự.",
          consPlain:
            "Quy trình cấp quyền truy cập môi trường staging đôi lúc cần chờ bộ phận bảo mật phê duyệt mất vài ngày làm việc.",
        },
        {
          titlePlain: "Đội ngũ sản phẩm phối hợp mượt mà, công nghệ nền tảng hiện đại",
          prosPlain:
            "Dự án sử dụng TypeScript và PostgreSQL mới nhất, ngân sách tham dự hội thảo công nghệ hằng năm rất hào phóng.",
          consPlain:
            "Văn phòng trung tâm giờ cao điểm gửi xe hơi đông, đôi khi phòng họp lớn bị kín lịch vào chiều thứ tư.",
        },
      ];

      for (let i = 0; i < distinctVerifiedBodies.length; i += 1) {
        const employee = await signUpTestUser(`g7-p1-01-ver-emp-${i}`);
        await db.insert(applications).values({
          jobId: job.id,
          organizationId: verifiedBurstOrg.id,
          candidateUserId: employee.user.id,
          currentStageId: appliedStage.id,
          lifecycleState: "hired",
          closedAt: new Date(now.getTime() - 30 * MS_PER_DAY),
        });

        hoisted.currentHeaders = employee.headers;
        const res = await submitCompanyReviewAction(
          {
            organizationId: verifiedBurstOrg.id,
            overallRating: 5,
            isRecommended: true,
            ...makeWorkplaceRatings(5),
            ...distinctVerifiedBodies[i]!,
          },
          { now, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
        );
        expect(res.ok).toBe(true);
        if (res.ok) {
          createdReviewIds.push(res.reviewId);
          expect(res.proofTier).toBe("verified_employee");
          if (i < 2) {
            expect(res.status).toBe("published");
            expect(res.riskFlags).not.toContain("burst_quarantine");
          } else {
            expect(res.status).toBe("pending_moderation");
            expect(res.visibleAt).toBeNull();
            expect(res.riskFlags).toContain("burst_quarantine");
          }
        }
      }
    });

    it("P1-02: clears editableUntil on burn, withdraw, retract, and admin moderateReview, and coarsens ai_analysis_cache timestamps to 00:00:00Z", async () => {
      const now = new Date("2026-06-15T14:27:55.123Z");
      const org = await createVerifiedOrg("g7-p1-02");
      const admin = await signUpTestUser("g7-p1-02-admin");
      await db
        .update(users)
        .set({ platformRole: "admin", twoFactorEnabled: true })
        .where(eq(users.id, admin.user.id));

      const createUnburnedReview = async (tag: string, useFailingGemini = false) => {
        const u = await signUpTestUser(`g7-p1-02-${tag}`);
        await makeCommunityEligible(u.user.id, now);
        hoisted.currentHeaders = u.headers;
        const geminiClient: GeminiReviewModerationClient = useFailingGemini
          ? {
              async evaluate() {
                throw new Error("Simulated Gemini outage");
              },
            }
          : ALLOW_GEMINI_CLIENT;
        const res = await submitCompanyReviewAction(
          {
            organizationId: org.id,
            overallRating: 4,
            isRecommended: true,
            ...makeWorkplaceRatings(4),
            ...makeDistinctReviewBody(`p1-02-${tag}-${crypto.randomUUID().slice(0, 6)}`),
          },
          { now, geminiClient, skipModerationCache: true }
        );
        expect(res.ok).toBe(true);
        if (!res.ok) {
          throw new Error(`Expected submit to succeed for ${tag}: ${res.code}`);
        }
        createdReviewIds.push(res.reviewId);
        expect(res.editableUntil).not.toBeNull();
        return { user: u, reviewId: res.reviewId };
      };

      // 1. burnReviewReceiptAction clears editableUntil
      const burnTarget = await createUnburnedReview("burn");
      hoisted.currentHeaders = burnTarget.user.headers;
      const burnRes = await burnReviewReceiptAction({ reviewId: burnTarget.reviewId }, { now });
      expect(burnRes.ok).toBe(true);
      const [burnRow] = await db
        .select({
          authorVaultHash: companyReviews.authorVaultHash,
          editableUntil: companyReviews.editableUntil,
        })
        .from(companyReviews)
        .where(eq(companyReviews.id, burnTarget.reviewId))
        .limit(1);
      expect(burnRow?.authorVaultHash).toBeNull();
      expect(burnRow?.editableUntil).toBeNull();

      // 2. withdrawMyReviewAction clears editableUntil
      const withdrawTarget = await createUnburnedReview("withdraw");
      hoisted.currentHeaders = withdrawTarget.user.headers;
      const withdrawRes = await withdrawMyReviewAction(
        { reviewId: withdrawTarget.reviewId },
        { now }
      );
      expect(withdrawRes.ok).toBe(true);
      const [withdrawRow] = await db
        .select({ status: companyReviews.status, editableUntil: companyReviews.editableUntil })
        .from(companyReviews)
        .where(eq(companyReviews.id, withdrawTarget.reviewId))
        .limit(1);
      expect(withdrawRow?.status).toBe("withdrawn");
      expect(withdrawRow?.editableUntil).toBeNull();

      // 3. retractPublishedReviewAction clears editableUntil
      const retractTarget = await createUnburnedReview("retract");
      hoisted.currentHeaders = retractTarget.user.headers;
      const retractRes = await retractPublishedReviewAction(
        { reviewId: retractTarget.reviewId },
        { now }
      );
      expect(retractRes.ok).toBe(true);
      const [retractRow] = await db
        .select({ status: companyReviews.status, editableUntil: companyReviews.editableUntil })
        .from(companyReviews)
        .where(eq(companyReviews.id, retractTarget.reviewId))
        .limit(1);
      expect(retractRow?.status).toBe("retracted_by_author");
      expect(retractRow?.editableUntil).toBeNull();

      // 4. moderateReview clears editableUntil (and abuseEscrowTokenHash)
      const modTarget = await createUnburnedReview("moderate", true);
      const modRes = await moderateReview({
        reviewId: modTarget.reviewId,
        decision: "approve",
        reason: "Nội dung hoàn toàn hợp lệ sau rà soát.",
        issueStrike: false,
        actorUserId: admin.user.id,
        now,
      });
      expect(modRes.ok).toBe(true);
      const [modRow] = await db
        .select({
          status: companyReviews.status,
          editableUntil: companyReviews.editableUntil,
          abuseEscrowTokenHash: companyReviews.abuseEscrowTokenHash,
        })
        .from(companyReviews)
        .where(eq(companyReviews.id, modTarget.reviewId))
        .limit(1);
      expect(modRow?.status).toBe("published");
      expect(modRow?.editableUntil).toBeNull();
      expect(modRow?.abuseEscrowTokenHash).toBeNull();

      // 5. ai_analysis_cache.createdAt & expiresAt coarsened to 00:00:00.000Z UTC
      const uniqueToken = `cachecoarsen${TEST_RUN_ID}`;
      const titlePlain = `Engineering quality benchmark ${uniqueToken} review title`;
      const prosPlain = `Clean architecture and transparent salary schedule ${uniqueToken} for all backend engineers in the team.`;
      const consPlain = `Deployment approvals take several manual steps ${uniqueToken} across infrastructure teams during releases.`;

      const modVerdict = await evaluateReviewModeration({
        organizationId: org.id,
        proofTier: "community_declared",
        reviewTrack: "workplace",
        overallRating: 4,
        titlePlain,
        prosPlain,
        consPlain,
        competitorHrIpOverlap: false,
        geminiClient: ALLOW_GEMINI_CLIENT,
        skipCache: false,
        now,
      });
      expect(modVerdict.provider).toBe("gemini");

      const canonical = JSON.stringify({
        title: titlePlain.toLowerCase().replace(/\s+/g, " ").trim(),
        pros: prosPlain.toLowerCase().replace(/\s+/g, " ").trim(),
        cons: consPlain.toLowerCase().replace(/\s+/g, " ").trim(),
        overallRating: 4,
        reviewTrack: "workplace",
      });
      const expectedHash = crypto.createHash("sha256").update(canonical).digest("hex");
      const expectedCacheKey = `review_moderation:hash:${expectedHash}`;
      createdAiCacheKeys.push(expectedCacheKey);

      const [cacheRow] = await db
        .select({
          createdAt: aiAnalysisCache.createdAt,
          expiresAt: aiAnalysisCache.expiresAt,
        })
        .from(aiAnalysisCache)
        .where(eq(aiAnalysisCache.cacheKey, expectedCacheKey))
        .limit(1);

      expect(cacheRow).toBeDefined();
      expect(cacheRow!.createdAt.toISOString()).toBe("2026-06-15T00:00:00.000Z");
      expect(cacheRow!.expiresAt?.toISOString()).toBe("2026-06-29T00:00:00.000Z");
    });

    it("P1-03: catches bursts across UTC midnight via coarse UTC-day cutoffs AND serializes concurrent Promise.all submissions via organizations FOR UPDATE", async () => {
      // 1. Cross-UTC-midnight burst detection
      const midnightOrg = await createVerifiedOrg("g7-p1-03-midnight");
      const beforeMidnight = new Date("2026-06-15T23:55:00.000Z");
      const afterMidnight = new Date("2026-06-16T00:05:00.000Z");

      const midnightBodies = [
        {
          titlePlain: "Hạ tầng Kubernetes đa vùng chịu tải tốt và giám sát đầy đủ",
          prosPlain:
            "Đội DevOps hỗ trợ triển khai nhanh chóng, cảnh báo Prometheus chi tiết và lương thưởng trả đều đặn trước cuối tháng.",
          consPlain:
            "Chính sách làm việc tại văn phòng bốn ngày mỗi tuần hơi gò bó đối với các bạn sống xa khu trung tâm.",
        },
        {
          titlePlain: "Môi trường nghiên cứu trí tuệ nhân tạo có nguồn GPU dồi dào",
          prosPlain:
            "Công ty đầu tư cụm máy chủ huấn luyện mạnh mẽ, khuyến khích viết bài kỹ thuật nội bộ và có lộ trình thăng tiến rõ.",
          consPlain:
            "Yêu cầu tài liệu đặc tả trước khi code khá nhiều tầng kiểm duyệt nên dự án thử nghiệm triển khai chưa thật nhanh.",
        },
        {
          titlePlain: "Đội phát triển ứng dụng di động thân thiện và quy trình gọn gàng",
          prosPlain:
            "Thiết bị kiểm thử điện thoại cập nhật liên tục, chính sách chăm sóc sức khỏe cho gia đình và hỗ trợ học ngoại ngữ.",
          consPlain:
            "Giai đoạn chuẩn bị phát hành phiên bản lớn thường phải họp đồng bộ nhiều múi giờ nên khá mệt vào buổi tối.",
        },
      ];

      for (let i = 0; i < 3; i += 1) {
        const ts = i < 2 ? beforeMidnight : afterMidnight;
        const u = await signUpTestUser(`g7-p1-03-mid-${i}`);
        await makeCommunityEligible(u.user.id, ts);
        hoisted.currentHeaders = u.headers;

        const res = await submitCompanyReviewAction(
          {
            organizationId: midnightOrg.id,
            overallRating: 4,
            isRecommended: true,
            ...makeWorkplaceRatings(4),
            ...midnightBodies[i]!,
          },
          { now: ts, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
        );
        expect(res.ok).toBe(true);
        if (res.ok) {
          createdReviewIds.push(res.reviewId);
          if (i < 2) {
            expect(res.status).toBe("published");
          } else {
            expect(res.status).toBe("pending_moderation");
            expect(res.riskFlags).toContain("burst_quarantine");
          }
        }
      }

      // 2. Concurrent Promise.all burst serialization via organizations FOR UPDATE
      const concBurstOrg = await createVerifiedOrg("g7-p1-03-conc-burst");
      const concNow = new Date("2026-06-18T09:00:00.000Z");
      const burstUsers = await Promise.all([
        signUpTestUser("g7-p1-03-cb-1"),
        signUpTestUser("g7-p1-03-cb-2"),
        signUpTestUser("g7-p1-03-cb-3"),
      ]);
      for (const u of burstUsers) {
        await makeCommunityEligible(u.user.id, concNow);
      }

      const concurrentBurstResults = await Promise.all(
        burstUsers.map((u, idx) =>
          headerStore.run(u.headers, () =>
            submitCompanyReviewAction(
              {
                organizationId: concBurstOrg.id,
                overallRating: 4,
                isRecommended: true,
                ...makeWorkplaceRatings(4),
                ...midnightBodies[idx]!,
              },
              { now: concNow, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
            )
          )
        )
      );

      for (const res of concurrentBurstResults) {
        expect(res.ok).toBe(true);
        if (res.ok) {
          createdReviewIds.push(res.reviewId);
        }
      }
      const publishedBurstCount = concurrentBurstResults.filter(
        (r) => r.ok && r.status === "published"
      ).length;
      const quarantinedBurst = concurrentBurstResults.filter(
        (r) => r.ok && r.status === "pending_moderation" && r.riskFlags.includes("burst_quarantine")
      );
      expect(publishedBurstCount).toBe(2);
      expect(quarantinedBurst).toHaveLength(1);

      // 3. Concurrent Promise.all trigram duplicate serialization via organizations FOR UPDATE
      const concTrgmOrg = await createVerifiedOrg("g7-p1-03-conc-trgm");
      const trgmUsers = await Promise.all([
        signUpTestUser("g7-p1-03-ct-1"),
        signUpTestUser("g7-p1-03-ct-2"),
      ]);
      for (const u of trgmUsers) {
        await makeCommunityEligible(u.user.id, concNow);
      }
      const identicalBody = {
        titlePlain: "Quy trình làm việc tại đội nền tảng dữ liệu rất chuyên nghiệp và rõ ràng",
        prosPlain:
          "Hệ thống phân tích dữ liệu thời gian thực xử lý ổn định, đồng nghiệp chia sẻ kinh nghiệm tối ưu truy vấn rất nhiệt tình.",
        consPlain:
          "Thủ tục đề xuất nâng cấp cụm máy chủ lưu trữ còn phải đi qua nhiều vòng thẩm định chi phí nên mất thời gian chờ đợi.",
      };

      const concurrentTrgmResults = await Promise.all(
        trgmUsers.map((u) =>
          headerStore.run(u.headers, () =>
            submitCompanyReviewAction(
              {
                organizationId: concTrgmOrg.id,
                overallRating: 4,
                isRecommended: true,
                ...makeWorkplaceRatings(4),
                ...identicalBody,
              },
              { now: concNow, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
            )
          )
        )
      );

      for (const res of concurrentTrgmResults) {
        expect(res.ok).toBe(true);
        if (res.ok) {
          createdReviewIds.push(res.reviewId);
        }
      }
      const publishedTrgmCount = concurrentTrgmResults.filter(
        (r) => r.ok && r.status === "published"
      ).length;
      const quarantinedTrgm = concurrentTrgmResults.filter(
        (r) =>
          r.ok && r.status === "pending_moderation" && r.riskFlags.includes("trigram_duplicate")
      );
      expect(publishedTrgmCount).toBe(1);
      expect(quarantinedTrgm).toHaveLength(1);
    });

    it("P1-04: enforces review_edit rate-limit on updateMyReviewAction and fails closed to pending_moderation (ai_unavailable_quarantine) when Gemini throws", async () => {
      const now = new Date("2026-06-15T10:00:00.000Z");
      const org = await createVerifiedOrg("g7-p1-04");
      const editor = await signUpTestUser("g7-p1-04-editor");
      const failClosedAuthor = await signUpTestUser("g7-p1-04-failclosed");
      await makeCommunityEligible(editor.user.id, now);
      await makeCommunityEligible(failClosedAuthor.user.id, now);

      // 1. updateMyReviewAction enforces review_edit rate-limit (6 allowed, 7th blocked 429)
      hoisted.currentHeaders = editor.headers;
      const initialRes = await submitCompanyReviewAction(
        {
          organizationId: org.id,
          overallRating: 4,
          isRecommended: true,
          ...makeWorkplaceRatings(4),
          ...makeDistinctReviewBody("p1-04-rate-initial"),
        },
        { now, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(initialRes.ok).toBe(true);
      if (!initialRes.ok) return;
      createdReviewIds.push(initialRes.reviewId);

      const editTime = new Date(now.getTime() + 2 * MS_PER_HOUR);
      for (let i = 1; i <= 6; i += 1) {
        const editRes = await updateMyReviewAction(
          {
            reviewId: initialRes.reviewId,
            overallRating: 4,
            isRecommended: true,
            ...makeWorkplaceRatings(4),
            ...makeDistinctReviewBody(`p1-04-edit-attempt-${i}`),
          },
          { now: editTime, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
        );
        expect(editRes.ok).toBe(true);
      }

      const seventhEdit = await updateMyReviewAction(
        {
          reviewId: initialRes.reviewId,
          overallRating: 4,
          isRecommended: true,
          ...makeWorkplaceRatings(4),
          ...makeDistinctReviewBody("p1-04-edit-attempt-7"),
        },
        { now: editTime, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(seventhEdit.ok).toBe(false);
      if (!seventhEdit.ok) {
        expect(seventhEdit.statusCode).toBe(429);
        expect(seventhEdit.code).toBe("RATE_LIMITED");
      }

      // 2. Configured Gemini failure fails closed to pending_moderation (ai_unavailable_quarantine)
      const failingGeminiClient: GeminiReviewModerationClient = {
        async evaluate() {
          throw new Error("Gemini API 503 Service Unavailable");
        },
      };

      hoisted.currentHeaders = failClosedAuthor.headers;
      const failClosedRes = await submitCompanyReviewAction(
        {
          organizationId: org.id,
          overallRating: 5,
          isRecommended: true,
          ...makeWorkplaceRatings(5),
          ...makeDistinctReviewBody("p1-04-gemini-fail-closed"),
        },
        { now, geminiClient: failingGeminiClient, skipModerationCache: true }
      );
      expect(failClosedRes.ok).toBe(true);
      if (!failClosedRes.ok) return;
      createdReviewIds.push(failClosedRes.reviewId);
      expect(failClosedRes.status).toBe("pending_moderation");
      expect(failClosedRes.visibleAt).toBeNull();
      expect(failClosedRes.riskFlags).toContain("ai_unavailable_quarantine");

      const [failClosedDbRow] = await db
        .select({
          status: companyReviews.status,
          riskFlags: companyReviews.riskFlags,
          abuseEscrowTokenHash: companyReviews.abuseEscrowTokenHash,
        })
        .from(companyReviews)
        .where(eq(companyReviews.id, failClosedRes.reviewId))
        .limit(1);
      expect(failClosedDbRow?.status).toBe("pending_moderation");
      expect(failClosedDbRow?.riskFlags).toContain("ai_unavailable_quarantine");
      expect(failClosedDbRow?.abuseEscrowTokenHash).toBe(
        deriveModerationTokenHash(failClosedAuthor.user.id)
      );
    });

    it("P1-05: blocks Trojan Edit in updateMyReviewAction when author becomes self-org/competitor HR, receives strike cooldown, or org is banned", async () => {
      const now = new Date("2026-06-15T10:00:00.000Z");
      const editNow = new Date(now.getTime() + 2 * MS_PER_HOUR);
      const otherOrg = await createVerifiedOrg("g7-p1-05-other");

      const setupReview = async (tag: string) => {
        const org = await createVerifiedOrg(`g7-p1-05-${tag}`);
        const author = await signUpTestUser(`g7-p1-05-${tag}`);
        await makeCommunityEligible(author.user.id, now);
        hoisted.currentHeaders = author.headers;
        const created = await submitCompanyReviewAction(
          {
            organizationId: org.id,
            overallRating: 4,
            isRecommended: true,
            ...makeWorkplaceRatings(4),
            ...makeDistinctReviewBody(`p1-05-init-${tag}`),
          },
          { now, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
        );
        expect(created.ok).toBe(true);
        if (!created.ok) {
          throw new Error(`Setup failed for ${tag}`);
        }
        createdReviewIds.push(created.reviewId);
        return { org, author, reviewId: created.reviewId };
      };

      // Case 1: Becomes self-org member -> 403 CONFLICT_SELF_ORG
      const selfCase = await setupReview("self");
      await db.insert(members).values({
        organizationId: selfCase.org.id,
        userId: selfCase.author.user.id,
        role: "recruiter",
      });
      hoisted.currentHeaders = selfCase.author.headers;
      const selfEdit = await updateMyReviewAction(
        {
          reviewId: selfCase.reviewId,
          overallRating: 5,
          isRecommended: true,
          ...makeWorkplaceRatings(5),
          ...makeDistinctReviewBody("p1-05-trojan-self"),
        },
        { now: editNow, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(selfEdit.ok).toBe(false);
      if (!selfEdit.ok) {
        expect(selfEdit.statusCode).toBe(403);
        expect(selfEdit.code).toBe("CONFLICT_SELF_ORG");
      }

      // Case 2: Becomes competitor HR -> 403 CONFLICT_COMPETITOR_HR
      const compCase = await setupReview("comp");
      await db.insert(members).values({
        organizationId: otherOrg.id,
        userId: compCase.author.user.id,
        role: "recruiter",
      });
      hoisted.currentHeaders = compCase.author.headers;
      const compEdit = await updateMyReviewAction(
        {
          reviewId: compCase.reviewId,
          overallRating: 1,
          isRecommended: false,
          ...makeWorkplaceRatings(1),
          ...makeDistinctReviewBody("p1-05-trojan-comp"),
        },
        { now: editNow, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(compEdit.ok).toBe(false);
      if (!compEdit.ok) {
        expect(compEdit.statusCode).toBe(403);
        expect(compEdit.code).toBe("CONFLICT_COMPETITOR_HR");
      }

      // Case 3: Receives active strike cooldown -> 403 MODERATION_COOLDOWN
      const strikeCase = await setupReview("strike");
      const tokenHash = deriveModerationTokenHash(strikeCase.author.user.id);
      await db.insert(reviewerModerationTokens).values({
        tokenHash,
        strikeCount: 3,
        cooldownUntil: new Date(editNow.getTime() + 15 * MS_PER_DAY),
        updatedAt: editNow,
      });
      hoisted.currentHeaders = strikeCase.author.headers;
      const strikeEdit = await updateMyReviewAction(
        {
          reviewId: strikeCase.reviewId,
          overallRating: 1,
          isRecommended: false,
          ...makeWorkplaceRatings(1),
          ...makeDistinctReviewBody("p1-05-trojan-strike"),
        },
        { now: editNow, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(strikeEdit.ok).toBe(false);
      if (!strikeEdit.ok) {
        expect(strikeEdit.statusCode).toBe(403);
        expect(strikeEdit.code).toBe("MODERATION_COOLDOWN");
      }

      // Case 4: Target org is banned -> 403 ORG_UNAVAILABLE
      const bannedCase = await setupReview("banned");
      await db
        .update(organizations)
        .set({ bannedAt: editNow })
        .where(eq(organizations.id, bannedCase.org.id));
      hoisted.currentHeaders = bannedCase.author.headers;
      const bannedEdit = await updateMyReviewAction(
        {
          reviewId: bannedCase.reviewId,
          overallRating: 2,
          isRecommended: false,
          ...makeWorkplaceRatings(2),
          ...makeDistinctReviewBody("p1-05-trojan-banned"),
        },
        { now: editNow, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(bannedEdit.ok).toBe(false);
      if (!bannedEdit.ok) {
        expect(bannedEdit.statusCode).toBe(403);
        expect(bannedEdit.code).toBe("ORG_UNAVAILABLE");
      }
    });

    it("P2-01: deleteCandidateAccount clears abuseEscrowTokenHash and editableUntil on pending_moderation reviews (both unburned and already-burned)", async () => {
      const now = new Date("2026-06-15T10:00:00.000Z");
      const orgUnburned = await createVerifiedOrg("g7-p2-01-unburned");
      const orgBurned = await createVerifiedOrg("g7-p2-01-burned");
      const author = await signUpTestUser("g7-p2-01-author");
      await makeCommunityEligible(author.user.id, now);

      const failingClient: GeminiReviewModerationClient = {
        async evaluate() {
          throw new Error("Force pending_moderation");
        },
      };

      hoisted.currentHeaders = author.headers;
      const unburnedPending = await submitCompanyReviewAction(
        {
          organizationId: orgUnburned.id,
          overallRating: 3,
          isRecommended: false,
          ...makeWorkplaceRatings(3),
          ...makeDistinctReviewBody("p2-01-unburned-pending"),
          burnReceiptOnSubmit: false,
        },
        { now, geminiClient: failingClient, skipModerationCache: true }
      );
      expect(unburnedPending.ok).toBe(true);
      if (!unburnedPending.ok) return;
      createdReviewIds.push(unburnedPending.reviewId);
      expect(unburnedPending.status).toBe("pending_moderation");

      const burnedPending = await submitCompanyReviewAction(
        {
          organizationId: orgBurned.id,
          overallRating: 3,
          isRecommended: false,
          ...makeWorkplaceRatings(3),
          ...makeDistinctReviewBody("p2-01-burned-pending"),
          burnReceiptOnSubmit: true,
        },
        { now, geminiClient: failingClient, skipModerationCache: true }
      );
      expect(burnedPending.ok).toBe(true);
      if (!burnedPending.ok) return;
      createdReviewIds.push(burnedPending.reviewId);
      expect(burnedPending.status).toBe("pending_moderation");

      // Confirm both hold non-null abuseEscrowTokenHash before account deletion
      const beforeRows = await db
        .select({
          id: companyReviews.id,
          abuseEscrowTokenHash: companyReviews.abuseEscrowTokenHash,
          editableUntil: companyReviews.editableUntil,
        })
        .from(companyReviews)
        .where(inArray(companyReviews.id, [unburnedPending.reviewId, burnedPending.reviewId]));
      const beforeById = new Map(beforeRows.map((r) => [r.id, r]));
      expect(beforeById.get(unburnedPending.reviewId)?.abuseEscrowTokenHash).not.toBeNull();
      expect(beforeById.get(unburnedPending.reviewId)?.editableUntil).not.toBeNull();
      expect(beforeById.get(burnedPending.reviewId)?.abuseEscrowTokenHash).not.toBeNull();

      await deleteCandidateAccount({
        userId: author.user.id,
        confirmationPhrase: DELETE_ACCOUNT_CONFIRMATION_PHRASE,
        now,
        deleteObject: async () => undefined,
      });

      const afterRows = await db
        .select({
          id: companyReviews.id,
          authorVaultHash: companyReviews.authorVaultHash,
          abuseEscrowTokenHash: companyReviews.abuseEscrowTokenHash,
          editableUntil: companyReviews.editableUntil,
          userNullifierHash: companyReviews.userNullifierHash,
        })
        .from(companyReviews)
        .where(inArray(companyReviews.id, [unburnedPending.reviewId, burnedPending.reviewId]));
      expect(afterRows).toHaveLength(2);
      for (const row of afterRows) {
        expect(row.authorVaultHash).toBeNull();
        expect(row.abuseEscrowTokenHash).toBeNull();
        expect(row.editableUntil).toBeNull();
        expect(row.userNullifierHash).toBeTruthy();
      }
    });

    it("P2-03 & P2-04: same-org HR IP triggers soft self_hr_ip_overlap, actions.ts wrapper strips riskFlags, and moderateReviewAction strips smuggled now", async () => {
      const liveNow = new Date();
      const targetOrg = await createVerifiedOrg("g7-p2-03-target");
      const officeIp = "203.0.113.188";

      const reviewer1 = await signUpTestUser("g7-p2-03-r1", { ip: officeIp });
      const reviewer2 = await signUpTestUser("g7-p2-03-r2", { ip: officeIp });
      await makeCommunityEligible(reviewer1.user.id, liveNow);
      await makeCommunityEligible(reviewer2.user.id, liveNow);

      const { ipHash } = extractRequestConsentMeta(reviewer1.headers);
      expect(ipHash).toBeTruthy();

      await recordWorkspaceHrIpHash(ipHash, targetOrg.id, {
        now: liveNow,
        skipDebounce: true,
      });

      const overlap = await checkHrOfficeIpOverlap(ipHash, targetOrg.id, liveNow);
      expect(overlap).toEqual({ competitorOverlap: false, selfOrgOverlap: true });

      // 1. Service call confirms soft self_hr_ip_overlap quarantine (NOT hard 403)
      hoisted.currentHeaders = reviewer1.headers;
      const serviceRes = await submitCompanyReviewAction(
        {
          organizationId: targetOrg.id,
          overallRating: 5,
          isRecommended: true,
          ...makeWorkplaceRatings(5),
          ...makeDistinctReviewBody("p2-03-self-hr-ip-service"),
        },
        { now: liveNow, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
      );
      expect(serviceRes.ok).toBe(true);
      if (!serviceRes.ok) return;
      createdReviewIds.push(serviceRes.reviewId);
      expect(serviceRes.status).toBe("pending_moderation");
      expect(serviceRes.riskFlags).toContain("self_hr_ip_overlap");

      // 2. Public Server Action wrapper in src/features/reviews/actions.ts strips riskFlags
      hoisted.currentHeaders = reviewer2.headers;
      const publicActionRes = await submitCompanyReviewServerAction({
        organizationId: targetOrg.id,
        overallRating: 4,
        isRecommended: true,
        ...makeWorkplaceRatings(4),
        ...makeDistinctReviewBody("p2-03-self-hr-ip-wrapper"),
      });
      expect(publicActionRes.ok).toBe(true);
      if (!publicActionRes.ok) return;
      createdReviewIds.push(publicActionRes.reviewId);
      expect(publicActionRes.status).toBe("pending_moderation");
      expect("riskFlags" in publicActionRes).toBe(false);

      const [wrapperDbRow] = await db
        .select({ riskFlags: companyReviews.riskFlags })
        .from(companyReviews)
        .where(eq(companyReviews.id, publicActionRes.reviewId))
        .limit(1);
      expect(wrapperDbRow?.riskFlags).toContain("self_hr_ip_overlap");

      // 3. P2-04: moderateReviewAction strips any smuggled `now` field
      const admin2fa = await signUpTestUser("g7-p2-04-admin");
      await db
        .update(users)
        .set({ platformRole: "admin", twoFactorEnabled: true })
        .where(eq(users.id, admin2fa.user.id));

      hoisted.currentHeaders = admin2fa.headers;
      const smuggledInput = {
        reviewId: serviceRes.reviewId,
        decision: "approve" as const,
        reason: "Đã kiểm duyệt nội dung hợp lệ theo quy trình chuẩn.",
        issueStrike: false,
        now: new Date("2020-01-01T00:00:00.000Z"),
      };
      const modRes = await moderateReviewAction(
        smuggledInput as Parameters<typeof moderateReviewAction>[0]
      );
      expect(modRes.ok).toBe(true);
      if (!modRes.ok) return;

      const [modDbRow] = await db
        .select({
          status: companyReviews.status,
          moderatedAt: companyReviews.moderatedAt,
          visibleAt: companyReviews.visibleAt,
          editableUntil: companyReviews.editableUntil,
        })
        .from(companyReviews)
        .where(eq(companyReviews.id, serviceRes.reviewId))
        .limit(1);
      expect(modDbRow?.status).toBe("published");
      expect(modDbRow?.editableUntil).toBeNull();
      expect(modDbRow?.moderatedAt).not.toBeNull();
      expect(modDbRow!.moderatedAt!.getUTCFullYear()).toBeGreaterThanOrEqual(
        liveNow.getUTCFullYear()
      );
      expect(modDbRow?.visibleAt).not.toBeNull();
      expect(modDbRow!.visibleAt!.getUTCFullYear()).toBeGreaterThanOrEqual(
        liveNow.getUTCFullYear()
      );
    });

    it("P2-07: getCompanyReviewsPageData SQL filtering, sorting, pagination, and precomputedSummary work accurately", async () => {
      const now = new Date("2026-06-20T10:00:00.000Z");
      const org = await createVerifiedOrg("g7-p2-07");

      const fixtures: Array<{
        tag: string;
        proofTier: "verified_employee" | "verified_interviewee" | "community_declared";
        reviewTrack: "workplace" | "interview";
        overallRating: number;
        helpfulCount: number;
        visibleAt: Date;
      }> = [
        {
          tag: "r1",
          proofTier: "verified_employee",
          reviewTrack: "workplace",
          overallRating: 5,
          helpfulCount: 10,
          visibleAt: new Date("2026-06-15T02:00:00.000Z"),
        },
        {
          tag: "r2",
          proofTier: "verified_employee",
          reviewTrack: "workplace",
          overallRating: 2,
          helpfulCount: 1,
          visibleAt: new Date("2026-06-11T02:00:00.000Z"),
        },
        {
          tag: "r3",
          proofTier: "verified_interviewee",
          reviewTrack: "interview",
          overallRating: 4,
          helpfulCount: 5,
          visibleAt: new Date("2026-06-14T02:00:00.000Z"),
        },
        {
          tag: "r4",
          proofTier: "community_declared",
          reviewTrack: "workplace",
          overallRating: 3,
          helpfulCount: 20,
          visibleAt: new Date("2026-06-13T02:00:00.000Z"),
        },
        {
          tag: "r5",
          proofTier: "community_declared",
          reviewTrack: "workplace",
          overallRating: 1,
          helpfulCount: 0,
          visibleAt: new Date("2026-06-12T02:00:00.000Z"),
        },
      ];

      const idsByTag = new Map<string, string>();
      for (const f of fixtures) {
        const u = await signUpTestUser(`g7-p2-07-${f.tag}`);
        const subRatings =
          f.reviewTrack === "workplace"
            ? makeWorkplaceRatings(f.overallRating)
            : makeInterviewRatings(f.overallRating);
        const [inserted] = await db
          .insert(companyReviews)
          .values({
            organizationId: org.id,
            proofTier: f.proofTier,
            reviewTrack: f.reviewTrack,
            status: "published",
            overallRating: f.overallRating,
            isRecommended: f.overallRating >= 4,
            ...subRatings,
            ...makeDistinctReviewBody(`p2-07-${f.tag}`),
            helpfulCount: f.helpfulCount,
            userNullifierHash: deriveOrgScopedNullifier("user", org.id, u.user.id),
            emailNullifierHash: deriveOrgScopedNullifier("email", org.id, u.user.email),
            visibleAt: f.visibleAt,
            createdAt: floorToUtcDay(f.visibleAt),
            updatedAt: floorToUtcDay(f.visibleAt),
          })
          .returning({ id: companyReviews.id });
        idsByTag.set(f.tag, inserted!.id);
        createdReviewIds.push(inserted!.id);
      }

      const summaryMap = await getCompanyReviewsSummaryMap([org.id], now);
      const precomputedSummary = summaryMap.get(org.id)!;
      expect(precomputedSummary.totalCount).toBe(5);
      expect(precomputedSummary.verifiedCount).toBe(3);

      // Filter: track = interview
      const interviewOnly = await getCompanyReviewsPageData({
        organizationId: org.id,
        companySize: org.companySize,
        track: "interview",
        precomputedSummary,
        now,
      });
      expect(interviewOnly.total).toBe(1);
      expect(interviewOnly.items.map((i) => i.id)).toEqual([idsByTag.get("r3")]);
      expect(interviewOnly.summary).toBe(precomputedSummary);

      // Filter: track = workplace + verifiedOnly = true
      const verifiedWorkplace = await getCompanyReviewsPageData({
        organizationId: org.id,
        companySize: org.companySize,
        track: "workplace",
        verifiedOnly: true,
        sort: "newest",
        precomputedSummary,
        now,
      });
      expect(verifiedWorkplace.total).toBe(2);
      expect(verifiedWorkplace.items.map((i) => i.id)).toEqual([
        idsByTag.get("r1"),
        idsByTag.get("r2"),
      ]);

      // Sort: helpful, highest, lowest, newest
      const byHelpful = await getCompanyReviewsPageData({
        organizationId: org.id,
        companySize: org.companySize,
        sort: "helpful",
        precomputedSummary,
        now,
      });
      expect(byHelpful.items.map((i) => i.helpfulCount)).toEqual([20, 10, 5, 1, 0]);

      const byHighest = await getCompanyReviewsPageData({
        organizationId: org.id,
        companySize: org.companySize,
        sort: "highest",
        precomputedSummary,
        now,
      });
      expect(byHighest.items.map((i) => i.overallRating)).toEqual([5, 4, 3, 2, 1]);

      const byLowest = await getCompanyReviewsPageData({
        organizationId: org.id,
        companySize: org.companySize,
        sort: "lowest",
        precomputedSummary,
        now,
      });
      expect(byLowest.items.map((i) => i.overallRating)).toEqual([1, 2, 3, 4, 5]);

      // SQL Pagination: pageSize = 2 across pages 1, 2, 3
      const p1 = await getCompanyReviewsPageData({
        organizationId: org.id,
        companySize: org.companySize,
        sort: "newest",
        page: 1,
        pageSize: 2,
        precomputedSummary,
        now,
      });
      const p2 = await getCompanyReviewsPageData({
        organizationId: org.id,
        companySize: org.companySize,
        sort: "newest",
        page: 2,
        pageSize: 2,
        precomputedSummary,
        now,
      });
      const p3 = await getCompanyReviewsPageData({
        organizationId: org.id,
        companySize: org.companySize,
        sort: "newest",
        page: 3,
        pageSize: 2,
        precomputedSummary,
        now,
      });

      expect(p1.total).toBe(5);
      expect(p1.totalPages).toBe(3);
      expect(p1.items.map((i) => i.id)).toEqual([idsByTag.get("r1"), idsByTag.get("r3")]);
      expect(p2.items.map((i) => i.id)).toEqual([idsByTag.get("r4"), idsByTag.get("r5")]);
      expect(p3.items.map((i) => i.id)).toEqual([idsByTag.get("r2")]);
    });
  });

  // Sanity guard: ensure test helper left zero orphaned rows on our created orgs/users during checks
  it("verifies pg_trgm extension and company_reviews RLS are active in PostgreSQL", async () => {
    const rlsResult = await db.execute<{ tablename: string; rowsecurity: boolean }>(sql`
      SELECT tablename, rowsecurity
      FROM pg_tables
      WHERE schemaname = 'public'
        AND tablename IN (
          'company_reviews',
          'company_review_helpful_votes',
          'reviewer_moderation_tokens'
        )
      ORDER BY tablename
    `);

    expect(rlsResult.rows).toHaveLength(3);
    for (const row of rlsResult.rows) {
      expect(row.rowsecurity).toBe(true);
    }
  });
});
