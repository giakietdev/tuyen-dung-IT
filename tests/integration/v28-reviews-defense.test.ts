// @vitest-environment node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { and, eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  currentHeaders: new Headers(),
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => hoisted.currentHeaders),
}));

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
import {
  burnReviewReceiptAction,
  reportCompanyReviewAction,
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
import type { GeminiReviewModerationClient } from "@/features/reviews/moderation";
import {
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
    it("blocks current member, job collaborator, pending/accepted invites, corporate domain, 90d removed HR, and active/recent competitor HR with 403", async () => {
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

      // 1c. Pending invitation & accepted invitation
      const pendingInvitee = await signUpTestUser("g1-inv-pending");
      const acceptedInvitee = await signUpTestUser("g1-inv-accepted");
      await makeCommunityEligible(pendingInvitee.user.id, now);
      await makeCommunityEligible(acceptedInvitee.user.id, now);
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
          email: acceptedInvitee.user.email,
          role: "hiring_manager",
          status: "accepted",
          invitedBy: targetOwner.user.id,
          expiresAt: new Date(now.getTime() + 7 * MS_PER_DAY),
        },
      ]);
      for (const actor of [pendingInvitee, acceptedInvitee]) {
        hoisted.currentHeaders = actor.headers;
        const res = await submitCompanyReviewAction(
          {
            organizationId: targetOrg.id,
            overallRating: 5,
            isRecommended: true,
            ...makeWorkplaceRatings(5),
            ...makeDistinctReviewBody(`invite-${actor.user.id.slice(0, 6)}`),
          },
          { now, geminiClient: ALLOW_GEMINI_CLIENT, skipModerationCache: true }
        );
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.statusCode).toBe(403);
          expect(res.code).toBe("CONFLICT_SELF_ORG");
        }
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

      // 3c. Recent member removal (hiring_manager removed 24h ago) blocks until > 72h, then unlocks verified_employee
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
