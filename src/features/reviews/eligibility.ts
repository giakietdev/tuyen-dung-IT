import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lte, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  applications,
  auditLogs,
  candidateCvs,
  candidateProfiles,
  companyReviews,
  interviewRounds,
  jobCollaborators,
  jobs,
  members,
  offers,
  organizations,
  reviewerModerationTokens,
  users,
} from "@/db/schema";
import {
  getOrganizationMatchDomains,
  normalizeEmailDomain,
} from "@/features/candidate/privacy/matcher";
import {
  deriveModerationTokenHash,
  deriveOrgScopedNullifier,
} from "@/features/reviews/crypto";
import type {
  CommunityGateStatus,
  PublicReviewEligibility,
  ReviewEligibilityResult,
} from "@/features/reviews/types";
import {
  DISPOSABLE_EMAIL_DOMAINS,
  FREE_WEBMAIL_DOMAINS,
  PROFILE_COMPLETENESS_HIGH_TIER,
  REVIEW_COMMUNITY_MIN_ACCOUNT_DAYS,
  REVIEW_COMPETITOR_HR_COOLDOWN_DAYS,
  REVIEW_COOLING_OFF_HOURS,
  REVIEW_HIRED_MIN_DAYS,
  REVIEW_SELF_HR_COOLDOWN_DAYS,
} from "@/lib/constants";
import { isPortfolioDemoOrg } from "@/lib/demo-showcase";

const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;
const CLOCK_SKEW_GRACE_MS = 60_000;

const HR_CONFLICT_ROLES = ["owner", "company_admin", "recruiter"] as const;

export type ReviewerConflictKind = "CONFLICT_SELF_ORG" | "CONFLICT_COMPETITOR_HR";

export interface ReviewerConflictCheckResult {
  conflict: ReviewerConflictKind | null;
  message: string | null;
}

export function stripInternalEligibilityFields(
  result: ReviewEligibilityResult
): PublicReviewEligibility {
  if (!result.eligible) {
    return result;
  }
  return {
    eligible: true,
    proofTier: result.proofTier,
    reviewTrack: result.reviewTrack,
  };
}

function extractRawEmailDomain(email: string): string | null {
  const trimmed = email.trim().toLowerCase();
  const atIndex = trimmed.lastIndexOf("@");
  if (atIndex <= 0 || atIndex === trimmed.length - 1) {
    return null;
  }
  return trimmed.slice(atIndex + 1);
}

/**
 * Checks whether `userId` has a Self-Org Conflict of Interest with `targetOrgId`:
 * - Active `members` at `targetOrgId`
 * - Active `job_collaborators` on any job of `targetOrgId`
 * - Corporate email domain matching `getOrganizationMatchDomains(targetOrgId)`
 * - Removed or demoted HR (`owner | company_admin | recruiter`) at `targetOrgId` within 90 days
 */
export async function checkSelfOrgConflict(
  userId: string,
  userEmail: string,
  targetOrgId: string,
  now: Date = new Date()
): Promise<boolean> {
  const selfHrCutoff = new Date(now.getTime() - REVIEW_SELF_HR_COOLDOWN_DAYS * MS_PER_DAY);

  // PM-011 pool concurrency budget (<= 4 even when called inside nested Promise.all):
  // Batch 1 (2 queries): direct membership & job collaborator checks (short-circuit on match).
  const [[memberRow], [collabRow]] = await Promise.all([
    db
      .select({ id: members.id })
      .from(members)
      .where(and(eq(members.userId, userId), eq(members.organizationId, targetOrgId)))
      .limit(1),
    db
      .select({ jobId: jobCollaborators.jobId })
      .from(jobCollaborators)
      .innerJoin(jobs, eq(jobCollaborators.jobId, jobs.id))
      .where(and(eq(jobCollaborators.userId, userId), eq(jobs.organizationId, targetOrgId)))
      .limit(1),
  ]);

  if (memberRow || collabRow) {
    return true;
  }

  // Batch 2 (2 queries): corporate domains + merged removed/demoted HR audit check.
  const [orgDomains, [recentSelfHrAuditRow]] = await Promise.all([
    getOrganizationMatchDomains(targetOrgId),
    db
      .select({ id: auditLogs.id })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.organizationId, targetOrgId),
          sql`${auditLogs.metadataJson}->>'targetUserId' = ${userId}`,
          gt(auditLogs.createdAt, selfHrCutoff),
          or(
            and(
              eq(auditLogs.action, "workspace.member_removed"),
              sql`${auditLogs.metadataJson}->>'removedRole' IN ('owner', 'company_admin', 'recruiter')`
            ),
            and(
              eq(auditLogs.action, "workspace.member_role_updated"),
              sql`${auditLogs.metadataJson}->>'previousRole' IN ('owner', 'company_admin', 'recruiter')`
            )
          )
        )
      )
      .limit(1),
  ]);

  if (recentSelfHrAuditRow) {
    return true;
  }

  const normalizedUserDomain = normalizeEmailDomain(userEmail);
  if (
    normalizedUserDomain &&
    !FREE_WEBMAIL_DOMAINS.has(normalizedUserDomain) &&
    orgDomains.includes(normalizedUserDomain)
  ) {
    return true;
  }

  return false;
}

/**
 * Checks whether `userId` is an active or recently-removed/demoted (< 30 days) HR
 * (`owner | company_admin | recruiter`) at ANY organization other than `targetOrgId`.
 */
export async function checkCompetitorHrConflict(
  userId: string,
  targetOrgId: string,
  now: Date = new Date()
): Promise<boolean> {
  const competitorHrCutoff = new Date(
    now.getTime() - REVIEW_COMPETITOR_HR_COOLDOWN_DAYS * MS_PER_DAY
  );

  const [[otherActiveHr], [otherRemovedHr], [otherDemotedHr]] = await Promise.all([
    db
      .select({ id: members.id })
      .from(members)
      .innerJoin(organizations, eq(members.organizationId, organizations.id))
      .where(
        and(
          eq(members.userId, userId),
          ne(members.organizationId, targetOrgId),
          inArray(members.role, [...HR_CONFLICT_ROLES]),
          isNull(organizations.deletedAt)
        )
      )
      .limit(1),
    db
      .select({ id: auditLogs.id })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.action, "workspace.member_removed"),
          isNotNull(auditLogs.organizationId),
          ne(auditLogs.organizationId, targetOrgId),
          sql`${auditLogs.metadataJson}->>'targetUserId' = ${userId}`,
          sql`${auditLogs.metadataJson}->>'removedRole' IN ('owner', 'company_admin', 'recruiter')`,
          gt(auditLogs.createdAt, competitorHrCutoff)
        )
      )
      .limit(1),
    db
      .select({ id: auditLogs.id })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.action, "workspace.member_role_updated"),
          isNotNull(auditLogs.organizationId),
          ne(auditLogs.organizationId, targetOrgId),
          sql`${auditLogs.metadataJson}->>'targetUserId' = ${userId}`,
          sql`${auditLogs.metadataJson}->>'previousRole' IN ('owner', 'company_admin', 'recruiter')`,
          gt(auditLogs.createdAt, competitorHrCutoff)
        )
      )
      .limit(1),
  ]);

  return Boolean(otherActiveHr || otherRemovedHr || otherDemotedHr);
}

/**
 * Shared Conflict-of-Interest guard for review submission and helpful voting.
 */
export async function checkReviewerConflictOfInterest(
  userId: string,
  userEmail: string,
  targetOrgId: string,
  now: Date = new Date()
): Promise<ReviewerConflictCheckResult> {
  const isSelfConflict = await checkSelfOrgConflict(userId, userEmail, targetOrgId, now);
  if (isSelfConflict) {
    return {
      conflict: "CONFLICT_SELF_ORG",
      message:
        "Tài khoản đang hoặc vừa thuộc tổ chức này không thể gửi đánh giá hoặc bình chọn hữu ích để tránh xung đột lợi ích.",
    };
  }

  const isCompetitorHr = await checkCompetitorHrConflict(userId, targetOrgId, now);
  if (isCompetitorHr) {
    return {
      conflict: "CONFLICT_COMPETITOR_HR",
      message:
        "Tài khoản HR/Quản trị của doanh nghiệp khác không thể đánh giá hoặc tương tác trên trang đánh giá của công ty đối thủ.",
    };
  }

  return { conflict: null, message: null };
}

async function resolveGlobalCoolingOffEndsAt(
  userId: string,
  targetOrgId: string,
  now: Date
): Promise<Date | null> {
  const maxAllowedPastEvent = new Date(now.getTime() + CLOCK_SKEW_GRACE_MS);

  const [[latestRejected], [latestInterview], [latestRemoved]] = await Promise.all([
    db
      .select({ closedAt: applications.closedAt })
      .from(applications)
      .where(
        and(
          eq(applications.candidateUserId, userId),
          eq(applications.organizationId, targetOrgId),
          eq(applications.lifecycleState, "rejected"),
          isNotNull(applications.closedAt),
          lte(applications.closedAt, maxAllowedPastEvent)
        )
      )
      .orderBy(desc(applications.closedAt))
      .limit(1),
    db
      .select({ scheduledEndAt: interviewRounds.scheduledEndAt })
      .from(interviewRounds)
      .innerJoin(applications, eq(interviewRounds.applicationId, applications.id))
      .where(
        and(
          eq(applications.candidateUserId, userId),
          eq(applications.organizationId, targetOrgId),
          isNotNull(interviewRounds.scheduledEndAt),
          lte(interviewRounds.scheduledEndAt, now)
        )
      )
      .orderBy(desc(interviewRounds.scheduledEndAt))
      .limit(1),
    db
      .select({ createdAt: auditLogs.createdAt })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.action, "workspace.member_removed"),
          eq(auditLogs.organizationId, targetOrgId),
          sql`${auditLogs.metadataJson}->>'targetUserId' = ${userId}`,
          lte(auditLogs.createdAt, maxAllowedPastEvent)
        )
      )
      .orderBy(desc(auditLogs.createdAt))
      .limit(1),
  ]);

  const candidates: number[] = [];
  if (latestRejected?.closedAt) {
    candidates.push(latestRejected.closedAt.getTime());
  }
  if (latestInterview?.scheduledEndAt) {
    candidates.push(latestInterview.scheduledEndAt.getTime());
  }
  if (latestRemoved?.createdAt) {
    candidates.push(latestRemoved.createdAt.getTime());
  }

  if (candidates.length === 0) {
    return null;
  }

  const latestEventMs = Math.max(...candidates);
  const coolingOffEndsMs = latestEventMs + REVIEW_COOLING_OFF_HOURS * MS_PER_HOUR;
  if (coolingOffEndsMs > now.getTime()) {
    return new Date(coolingOffEndsMs);
  }

  return null;
}

function hasValidFormerHmTenure(
  removedAt: Date,
  metadataJson: Record<string, unknown> | null
): boolean {
  const rawCreatedAt = metadataJson?.memberCreatedAt;
  if (typeof rawCreatedAt !== "string" || rawCreatedAt.trim().length === 0) {
    return false;
  }
  const memberCreatedMs = Date.parse(rawCreatedAt);
  if (!Number.isFinite(memberCreatedMs)) {
    return false;
  }
  return removedAt.getTime() - memberCreatedMs >= REVIEW_HIRED_MIN_DAYS * MS_PER_DAY;
}

async function resolveVerifiedEmployeeProofKey(
  userId: string,
  targetOrgId: string,
  now: Date
): Promise<string | null> {
  const hiredCutoff = new Date(now.getTime() - REVIEW_HIRED_MIN_DAYS * MS_PER_DAY);
  const removedHmCutoff = new Date(now.getTime() - REVIEW_COOLING_OFF_HOURS * MS_PER_HOUR);

  const [[hiredApp], removedHmLogs, [priorHrDemotion]] = await Promise.all([
    db
      .select({ id: applications.id })
      .from(applications)
      .where(
        and(
          eq(applications.candidateUserId, userId),
          eq(applications.organizationId, targetOrgId),
          eq(applications.lifecycleState, "hired"),
          sql`COALESCE(${applications.closedAt}, ${applications.updatedAt}) <= ${hiredCutoff}`
        )
      )
      .orderBy(asc(applications.createdAt))
      .limit(1),
    db
      .select({
        id: auditLogs.id,
        createdAt: auditLogs.createdAt,
        metadataJson: auditLogs.metadataJson,
      })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.action, "workspace.member_removed"),
          eq(auditLogs.organizationId, targetOrgId),
          sql`${auditLogs.metadataJson}->>'targetUserId' = ${userId}`,
          sql`${auditLogs.metadataJson}->>'removedRole' = 'hiring_manager'`,
          lte(auditLogs.createdAt, removedHmCutoff)
        )
      )
      .orderBy(asc(auditLogs.createdAt)),
    db
      .select({ id: auditLogs.id })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.action, "workspace.member_role_updated"),
          eq(auditLogs.organizationId, targetOrgId),
          sql`${auditLogs.metadataJson}->>'targetUserId' = ${userId}`,
          sql`${auditLogs.metadataJson}->>'previousRole' IN ('owner', 'company_admin', 'recruiter')`
        )
      )
      .limit(1),
  ]);

  if (hiredApp) {
    return `emp:${hiredApp.id}`;
  }
  if (priorHrDemotion) {
    return null;
  }
  const qualifiedRemovedHmLog = removedHmLogs.find((log) =>
    hasValidFormerHmTenure(log.createdAt, log.metadataJson)
  );
  if (qualifiedRemovedHmLog) {
    return `emp:${qualifiedRemovedHmLog.id}`;
  }
  return null;
}

async function resolveVerifiedIntervieweeProofKey(
  userId: string,
  targetOrgId: string,
  now: Date
): Promise<string | null> {
  const [[offerApp], [interviewApp]] = await Promise.all([
    db
      .select({ applicationId: offers.applicationId })
      .from(offers)
      .innerJoin(applications, eq(offers.applicationId, applications.id))
      .where(
        and(
          eq(applications.candidateUserId, userId),
          eq(applications.organizationId, targetOrgId)
        )
      )
      .orderBy(asc(offers.createdAt))
      .limit(1),
    db
      .select({ applicationId: interviewRounds.applicationId })
      .from(interviewRounds)
      .innerJoin(applications, eq(interviewRounds.applicationId, applications.id))
      .where(
        and(
          eq(applications.candidateUserId, userId),
          eq(applications.organizationId, targetOrgId),
          sql`(
            ${interviewRounds.status} = 'completed'
            OR EXISTS (
              SELECT 1 FROM interview_scorecards sc
              WHERE sc.interview_round_id = ${interviewRounds.id}
            )
            OR (
              ${interviewRounds.status} = 'scheduled'
              AND ${interviewRounds.scheduledEndAt} IS NOT NULL
              AND ${interviewRounds.scheduledEndAt} <= ${now}
            )
            OR (
              ${interviewRounds.status} = 'cancelled'
              AND ${interviewRounds.scheduledEndAt} IS NOT NULL
              AND ${interviewRounds.scheduledEndAt} <= COALESCE(${applications.closedAt}, ${now})
              AND ${interviewRounds.scheduledEndAt} <= ${now}
              AND NOT EXISTS (
                SELECT 1 FROM application_events ae
                WHERE ae.application_id = ${interviewRounds.applicationId}
                  AND ae.event_type = 'interview_cancelled'
                  AND ae.payload_json->>'roundId' = ${interviewRounds.id}::text
                  AND ae.created_at < ${interviewRounds.scheduledEndAt}
              )
            )
          )`
        )
      )
      .orderBy(asc(interviewRounds.createdAt))
      .limit(1),
  ]);

  if (offerApp) {
    return `int:${offerApp.applicationId}`;
  }
  if (interviewApp) {
    return `int:${interviewApp.applicationId}`;
  }
  return null;
}

async function evaluateCommunityDeclaredGates(
  user: { id: string; email: string; emailVerified: boolean; createdAt: Date },
  now: Date
): Promise<CommunityGateStatus> {
  const emailDomain = extractRawEmailDomain(user.email);
  const nonDisposableEmail = Boolean(
    emailDomain && !DISPOSABLE_EMAIL_DOMAINS.has(emailDomain)
  );
  const accountAgeMet =
    user.createdAt.getTime() <= now.getTime() - REVIEW_COMMUNITY_MIN_ACCOUNT_DAYS * MS_PER_DAY;

  const [[profileRow], [uniqueCvRow]] = await Promise.all([
    db
      .select({ profileCompletenessScore: candidateProfiles.profileCompletenessScore })
      .from(candidateProfiles)
      .where(eq(candidateProfiles.userId, user.id))
      .limit(1),
    db
      .select({ id: candidateCvs.id })
      .from(candidateCvs)
      .where(
        and(
          eq(candidateCvs.candidateUserId, user.id),
          sql`NOT EXISTS (
            SELECT 1 FROM candidate_cvs other_cv
            WHERE other_cv.sha256_hash = ${candidateCvs.sha256Hash}
              AND other_cv.candidate_user_id <> ${user.id}
          )`
        )
      )
      .limit(1),
  ]);

  return {
    emailVerified: user.emailVerified === true,
    nonDisposableEmail,
    accountAgeMet,
    profileCompletenessMet:
      (profileRow?.profileCompletenessScore ?? 0) >= PROFILE_COMPLETENESS_HIGH_TIER,
    uniqueCvUploaded: Boolean(uniqueCvRow),
  };
}

export type ReviewEligibilityMode = "passive_ui" | "submit_mutation";

export interface EvaluateReviewEligibilityParams {
  userId: string | null | undefined;
  organizationId: string;
  mode?: ReviewEligibilityMode;
  now?: Date;
}

/**
 * Evaluates a user's eligibility to review `organizationId` in strict defense order:
 * 1. Q4 Portfolio Demo lock (`PORTFOLIO_DEMO_LOCKED`, while `LEGACY_SHOWCASE_ORG_SLUGS` remain open)
 * 2. Self-Org Conflict of Interest (`CONFLICT_SELF_ORG`)
 * 3. Competitor HR Conflict of Interest (`CONFLICT_COMPETITOR_HR`)
 * 4. Abuse Strike Cooldown (`MODERATION_COOLDOWN`)
 * 5. Global 72h Cooling-Off (`COOLING_OFF_72H`, blocks ALL tracks)
 * 6. 3 Proof Tiers (highest wins: `verified_employee` -> `verified_interviewee` -> `community_declared`)
 * 7. Triple HKDF Nullifier pre-check (`ALREADY_REVIEWED`; masked in `passive_ui` for burned receipts)
 */
export async function evaluateReviewEligibility(
  params: EvaluateReviewEligibilityParams
): Promise<ReviewEligibilityResult> {
  const now = params.now ?? new Date();
  const mode: ReviewEligibilityMode = params.mode ?? "submit_mutation";

  if (!params.userId) {
    return {
      eligible: false,
      reason: "UNAUTHENTICATED",
      message: "Vui lòng đăng nhập tài khoản ứng viên để gửi đánh giá ẩn danh.",
    };
  }

  const [[org], [user]] = await Promise.all([
    db
      .select({
        id: organizations.id,
        slug: organizations.slug,
        verificationStatus: organizations.verificationStatus,
        bannedAt: organizations.bannedAt,
        deletedAt: organizations.deletedAt,
      })
      .from(organizations)
      .where(eq(organizations.id, params.organizationId))
      .limit(1),
    db
      .select({
        id: users.id,
        email: users.email,
        emailVerified: users.emailVerified,
        createdAt: users.createdAt,
        deletedAt: users.deletedAt,
        bannedAt: users.bannedAt,
      })
      .from(users)
      .where(eq(users.id, params.userId))
      .limit(1),
  ]);

  if (!user || user.deletedAt !== null || user.bannedAt !== null) {
    return {
      eligible: false,
      reason: "UNAUTHENTICATED",
      message: "Tài khoản không khả dụng để thực hiện đánh giá.",
    };
  }

  if (!org || org.deletedAt !== null || org.bannedAt !== null || org.verificationStatus !== "verified") {
    return {
      eligible: false,
      reason: "PORTFOLIO_DEMO_LOCKED",
      message: "Doanh nghiệp này hiện không mở tính năng đánh giá công khai.",
    };
  }

  // 1. Q4: Portfolio Demo lock (real third-party showcase brands only; LEGACY_SHOWCASE_ORG_SLUGS remain open)
  if (isPortfolioDemoOrg(org.slug)) {
    return {
      eligible: false,
      reason: "PORTFOLIO_DEMO_LOCKED",
      message:
        "Hồ sơ doanh nghiệp minh họa (Demo Portfolio) không mở tính năng gửi đánh giá.",
    };
  }

  // 2 & 3. Conflict-of-Interest: Self-Org then Competitor HR
  const conflictResult = await checkReviewerConflictOfInterest(
    user.id,
    user.email,
    org.id,
    now
  );
  if (conflictResult.conflict) {
    return {
      eligible: false,
      reason: conflictResult.conflict,
      message: conflictResult.message ?? "Tài khoản không đủ điều kiện do xung đột lợi ích.",
    };
  }

  // 4. Abuse Strike Cooldown
  const moderationTokenHash = deriveModerationTokenHash(user.id);
  const [strikeRow] = await db
    .select({ cooldownUntil: reviewerModerationTokens.cooldownUntil })
    .from(reviewerModerationTokens)
    .where(eq(reviewerModerationTokens.tokenHash, moderationTokenHash))
    .limit(1);

  if (strikeRow?.cooldownUntil && strikeRow.cooldownUntil.getTime() > now.getTime()) {
    return {
      eligible: false,
      reason: "MODERATION_COOLDOWN",
      message:
        "Tài khoản đang trong thời gian tạm khóa quyền gửi đánh giá do vi phạm quy chuẩn cộng đồng trước đó.",
      cooldownEndsAt: strikeRow.cooldownUntil.toISOString(),
    };
  }

  // 5. Global 72h Cooling-Off (blocks ALL tracks)
  const coolingOffEndsAt = await resolveGlobalCoolingOffEndsAt(user.id, org.id, now);
  if (coolingOffEndsAt) {
    return {
      eligible: false,
      reason: "COOLING_OFF_72H",
      message:
        "Hệ thống áp dụng thời gian hạ nhiệt 72 giờ sau sự kiện tuyển dụng/rời workspace gần nhất tại công ty này để đảm bảo đánh giá khách quan.",
      cooldownEndsAt: coolingOffEndsAt.toISOString(),
    };
  }

  // 6. 3 Proof Tiers (pick highest)
  let proofTier: "verified_employee" | "verified_interviewee" | "community_declared";
  let reviewTrack: "workplace" | "interview";
  let proofKey: string | null = null;

  const employeeProofKey = await resolveVerifiedEmployeeProofKey(user.id, org.id, now);
  if (employeeProofKey) {
    proofTier = "verified_employee";
    reviewTrack = "workplace";
    proofKey = employeeProofKey;
  } else {
    const intervieweeProofKey = await resolveVerifiedIntervieweeProofKey(user.id, org.id, now);
    if (intervieweeProofKey) {
      proofTier = "verified_interviewee";
      reviewTrack = "interview";
      proofKey = intervieweeProofKey;
    } else {
      const communityGates = await evaluateCommunityDeclaredGates(user, now);
      const allCommunityGatesMet =
        communityGates.emailVerified &&
        communityGates.nonDisposableEmail &&
        communityGates.accountAgeMet &&
        communityGates.profileCompletenessMet &&
        communityGates.uniqueCvUploaded;

      if (!allCommunityGatesMet) {
        return {
          eligible: false,
          reason: "COMMUNITY_GATES_UNMET",
          message:
            "Để gửi đánh giá cộng đồng ẩn danh, tài khoản cần hoàn thành đầy đủ 5 tiêu chí chống tài khoản ảo.",
          communityGates,
        };
      }

      proofTier = "community_declared";
      reviewTrack = "workplace";
      proofKey = null;
    }
  }

  // 7. Triple Nullifier Pre-Check (status <> 'withdrawn')
  const userNullifierHash = deriveOrgScopedNullifier("user", org.id, user.id);
  const emailNullifierHash = deriveOrgScopedNullifier("email", org.id, user.email);
  const proofNullifierHash = proofKey
    ? deriveOrgScopedNullifier("proof", org.id, proofKey)
    : null;

  const nullifierChecks = [
    eq(companyReviews.userNullifierHash, userNullifierHash),
    eq(companyReviews.emailNullifierHash, emailNullifierHash),
  ];
  if (proofNullifierHash) {
    nullifierChecks.push(eq(companyReviews.proofNullifierHash, proofNullifierHash));
  }

  const [existingReview] = await db
    .select({
      id: companyReviews.id,
      authorVaultHash: companyReviews.authorVaultHash,
    })
    .from(companyReviews)
    .where(
      and(
        eq(companyReviews.organizationId, org.id),
        ne(companyReviews.status, "withdrawn"),
        or(...nullifierChecks)
      )
    )
    .limit(1);

  if (existingReview) {
    // Plausible deniability (P0-01): burned-receipt accounts must look 100% identical to
    // never-reviewed accounts during passive page rendering; submit_mutation still hard-blocks 409.
    if (mode === "passive_ui" && existingReview.authorVaultHash === null) {
      return {
        eligible: true,
        proofTier,
        reviewTrack,
        proofKey,
      };
    }
    return {
      eligible: false,
      reason: "ALREADY_REVIEWED",
      message: "Bạn đã gửi đánh giá cho doanh nghiệp này trước đó.",
    };
  }

  return {
    eligible: true,
    proofTier,
    reviewTrack,
    proofKey,
  };
}
