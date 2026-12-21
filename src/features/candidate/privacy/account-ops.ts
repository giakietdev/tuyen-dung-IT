import { and, asc, count, desc, eq, inArray, isNull, like, or, sql } from "drizzle-orm";
import { db } from "@/db";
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
  companyReviews,
  dataConsentLogs,
  interviewRounds,
  interviewSlotOptions,
  jobAlerts,
  jobCollaborators,
  jobPipelineStages,
  jobs,
  members,
  notifications,
  offers,
  organizations,
  reviewerModerationTokens,
  savedJobs,
  sessions,
  talentInvites,
  twoFactors,
  users,
} from "@/db/schema";
import { releaseBookedSlotsOrdered } from "@/features/ats/scheduling/slot-release";
import { buildCvAutofillCacheKeyPrefix } from "@/features/candidate/privacy/ai-consent";
import {
  deriveAuthorVaultHash,
  deriveModerationTokenHash,
} from "@/features/reviews/crypto";
import { revokeUserSecondarySessions } from "@/lib/auth";
import { PDPL_POLICY_VERSION } from "@/lib/constants";
import { renderAccountDeletedEmail } from "@/lib/email-templates";
import { logger } from "@/lib/logger";
import { sendEmail } from "@/lib/mail";
import { deletePrivateObject } from "@/lib/storage";

export const DELETE_ACCOUNT_CONFIRMATION_PHRASE = "XOA TAI KHOAN" as const;

const ACTIVE_INTERVIEW_ROUND_STATUSES = [
  "awaiting_slot_pick",
  "scheduled",
  "reschedule_requested",
] as const;

export class CandidateAccountOpsError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode: number, code: string) {
    super(message);
    this.name = "CandidateAccountOpsError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface CandidateExportPayload {
  schemaVersion: "vnitjobs-pdpl-export-v2";
  exportedAt: string;
  policyReference: string;
  user: {
    id: string;
    email: string;
    emailVerified: boolean;
    name: string;
    avatarUrl: string | null;
    phone: string | null;
    platformRole: string;
    twoFactorEnabled: boolean;
    createdAt: string;
    updatedAt: string;
  };
  candidateProfile: {
    headline: string | null;
    level: string | null;
    yearsOfExperience: number | null;
    bio: string | null;
    githubUrl: string | null;
    linkedinUrl: string | null;
    portfolioUrl: string | null;
    openToWork: boolean;
    expectedSalaryVndGross: number | null;
    preferredCitySlug: string | null;
    preferredWorkingForm: string | null;
    noticePeriod: string | null;
    skillsJson: Record<string, unknown>[] | null;
    workExperienceJson: Record<string, unknown>[] | null;
    projectsJson: Record<string, unknown>[] | null;
    educationJson: Record<string, unknown>[] | null;
    certificatesJson: Record<string, unknown>[] | null;
    languagesJson: Record<string, unknown>[] | null;
    profileCompletenessScore: number;
    updatedAt: string;
  } | null;
  candidateCvs: Array<{
    id: string;
    label: string;
    source: string;
    originalFilename: string;
    fileSizeBytes: number;
    sha256Hash: string;
    isDefault: boolean;
    createdAt: string;
  }>;
  applications: Array<{
    id: string;
    jobId: string;
    jobTitle: string;
    jobSlug: string;
    organizationId: string;
    organizationName: string;
    organizationSlug: string;
    source: string;
    lifecycleState: string;
    cvVersionNo: number;
    cvSnapshotFilename: string | null;
    coverLetter: string | null;
    screeningAnswersJson: Record<string, unknown> | null;
    cvRetentionConsent: boolean;
    rejectionReasonCode: string | null;
    rejectionNotePlain: string | null;
    closedAt: string | null;
    cvPurgedAt: string | null;
    createdAt: string;
    updatedAt: string;
    events: Array<{
      id: string;
      eventType: string;
      visibility: "candidate_visible";
      payloadJson: Record<string, unknown> | null;
      createdAt: string;
    }>;
  }>;
  talentInvites: Array<{
    id: string;
    organizationId: string;
    organizationName: string;
    organizationSlug: string;
    jobId: string;
    jobTitle: string;
    jobSlug: string;
    messagePlain: string;
    status: string;
    expiresAt: string;
    respondedAt: string | null;
    createdAt: string;
  }>;
  savedJobs: Array<{
    jobId: string;
    jobTitle: string;
    jobSlug: string;
    organizationName: string;
    createdAt: string;
  }>;
  companyFollows: Array<{
    organizationId: string;
    organizationName: string;
    organizationSlug: string;
    createdAt: string;
  }>;
  jobAlerts: Array<{
    id: string;
    email: string;
    filtersJson: Record<string, unknown>;
    frequency: string;
    isActive: boolean;
    lastSentAt: string | null;
    createdAt: string;
  }>;
  blockedCompanies: Array<{
    organizationId: string;
    organizationName: string;
    organizationSlug: string;
    createdAt: string;
  }>;
  blockedDomains: Array<{
    emailDomain: string;
    createdAt: string;
  }>;
  consentLogs: Array<{
    id: string;
    consentType: string;
    targetEntityId: string | null;
    policyVersion: string;
    granted: boolean;
    createdAt: string;
  }>;
  companyReviewsPrivacyNote: string;
  companyReviews: Array<{
    id: string;
    organizationId: string;
    organizationName: string;
    organizationSlug: string;
    proofTier: string;
    reviewTrack: string;
    status: string;
    overallRating: number;
    isRecommended: boolean;
    titlePlain: string;
    prosPlain: string;
    consPlain: string;
    editableUntil: string | null;
    visibleAt: string | null;
    createdAt: string;
  }>;
}

export interface DeleteCandidateAccountParams {
  userId: string;
  confirmationPhrase: string;
  ipHash?: string | null;
  userAgent?: string | null;
  now?: Date;
  deleteObject?: (key: string) => Promise<void>;
}

export interface DeleteCandidateAccountResult {
  userId: string;
  deletedAt: Date;
  withdrawnApplicationsCount: number;
  cancelledInvitesCount: number;
  deactivatedAlertsCount: number;
  deletedCvsCount: number;
  storageDeletedCount: number;
  storageFailedCount: number;
}

function formatViDateTime(date: Date): string {
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(date);
}

/**
 * Exports all personal data owned by the authenticated user under PDPL 91/2025/QH15.
 * Strictly strips credentials, 2FA secrets, unsubscribe token hashes, internal storage keys,
 * and `internal_only` ATS events.
 */
export async function exportCandidatePersonalData(
  userId: string,
  now: Date = new Date()
): Promise<CandidateExportPayload> {
  const authorVaultHash = deriveAuthorVaultHash(userId);

  // PM-011 pool concurrency budget (<= 4 concurrent queries per batch)
  const [[userRow], [profileRow], cvRows, appRows] = await Promise.all([
    db
      .select({
        id: users.id,
        email: users.email,
        emailVerified: users.emailVerified,
        name: users.name,
        avatarUrl: users.avatarUrl,
        phone: users.phone,
        platformRole: users.platformRole,
        twoFactorEnabled: users.twoFactorEnabled,
        deletedAt: users.deletedAt,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1),
    db.select().from(candidateProfiles).where(eq(candidateProfiles.userId, userId)).limit(1),
    db
      .select({
        id: candidateCvs.id,
        label: candidateCvs.label,
        source: candidateCvs.source,
        originalFilename: candidateCvs.originalFilename,
        fileSizeBytes: candidateCvs.fileSizeBytes,
        sha256Hash: candidateCvs.sha256Hash,
        isDefault: candidateCvs.isDefault,
        createdAt: candidateCvs.createdAt,
      })
      .from(candidateCvs)
      .where(eq(candidateCvs.candidateUserId, userId))
      .orderBy(desc(candidateCvs.isDefault), desc(candidateCvs.createdAt)),
    db
      .select({
        id: applications.id,
        jobId: applications.jobId,
        jobTitle: jobs.title,
        jobSlug: jobs.slug,
        organizationId: applications.organizationId,
        organizationName: organizations.name,
        organizationSlug: organizations.slug,
        source: applications.source,
        lifecycleState: applications.lifecycleState,
        cvVersionNo: applications.cvVersionNo,
        cvSnapshotFilename: applications.cvSnapshotFilename,
        coverLetter: applications.coverLetter,
        screeningAnswersJson: applications.screeningAnswersJson,
        cvRetentionConsent: applications.cvRetentionConsent,
        rejectionReasonCode: applications.rejectionReasonCode,
        rejectionNotePlain: applications.rejectionNotePlain,
        closedAt: applications.closedAt,
        cvPurgedAt: applications.cvPurgedAt,
        createdAt: applications.createdAt,
        updatedAt: applications.updatedAt,
      })
      .from(applications)
      .innerJoin(jobs, eq(applications.jobId, jobs.id))
      .innerJoin(organizations, eq(applications.organizationId, organizations.id))
      .where(eq(applications.candidateUserId, userId))
      .orderBy(desc(applications.createdAt)),
  ]);

  if (!userRow || userRow.deletedAt !== null) {
    throw new CandidateAccountOpsError(
      "Không tìm thấy tài khoản đang hoạt động.",
      404,
      "USER_NOT_FOUND"
    );
  }

  const [inviteRows, savedRows, followRows, alertRows] = await Promise.all([
    db
      .select({
        id: talentInvites.id,
        organizationId: talentInvites.organizationId,
        organizationName: organizations.name,
        organizationSlug: organizations.slug,
        jobId: talentInvites.jobId,
        jobTitle: jobs.title,
        jobSlug: jobs.slug,
        messagePlain: talentInvites.messagePlain,
        status: talentInvites.status,
        expiresAt: talentInvites.expiresAt,
        respondedAt: talentInvites.respondedAt,
        createdAt: talentInvites.createdAt,
      })
      .from(talentInvites)
      .innerJoin(jobs, eq(talentInvites.jobId, jobs.id))
      .innerJoin(organizations, eq(talentInvites.organizationId, organizations.id))
      .where(eq(talentInvites.candidateUserId, userId))
      .orderBy(desc(talentInvites.createdAt)),
    db
      .select({
        jobId: savedJobs.jobId,
        jobTitle: jobs.title,
        jobSlug: jobs.slug,
        organizationName: organizations.name,
        createdAt: savedJobs.createdAt,
      })
      .from(savedJobs)
      .innerJoin(jobs, eq(savedJobs.jobId, jobs.id))
      .innerJoin(organizations, eq(jobs.organizationId, organizations.id))
      .where(eq(savedJobs.candidateUserId, userId))
      .orderBy(desc(savedJobs.createdAt)),
    db
      .select({
        organizationId: companyFollows.organizationId,
        organizationName: organizations.name,
        organizationSlug: organizations.slug,
        createdAt: companyFollows.createdAt,
      })
      .from(companyFollows)
      .innerJoin(organizations, eq(companyFollows.organizationId, organizations.id))
      .where(eq(companyFollows.candidateUserId, userId))
      .orderBy(desc(companyFollows.createdAt)),
    db
      .select({
        id: jobAlerts.id,
        email: jobAlerts.email,
        filtersJson: jobAlerts.filtersJson,
        frequency: jobAlerts.frequency,
        isActive: jobAlerts.isActive,
        lastSentAt: jobAlerts.lastSentAt,
        createdAt: jobAlerts.createdAt,
      })
      .from(jobAlerts)
      .where(eq(jobAlerts.userId, userId))
      .orderBy(desc(jobAlerts.createdAt)),
  ]);

  const [blockedCompanyRows, blockedDomainRows, consentRows, unburnedReviewRows] =
    await Promise.all([
      db
        .select({
          organizationId: candidateBlockedCompanies.organizationId,
          organizationName: organizations.name,
          organizationSlug: organizations.slug,
          createdAt: candidateBlockedCompanies.createdAt,
        })
        .from(candidateBlockedCompanies)
        .innerJoin(organizations, eq(candidateBlockedCompanies.organizationId, organizations.id))
        .where(eq(candidateBlockedCompanies.candidateUserId, userId))
        .orderBy(desc(candidateBlockedCompanies.createdAt)),
      db
        .select({
          emailDomain: candidateBlockedDomains.emailDomain,
          createdAt: candidateBlockedDomains.createdAt,
        })
        .from(candidateBlockedDomains)
        .where(eq(candidateBlockedDomains.candidateUserId, userId))
        .orderBy(desc(candidateBlockedDomains.createdAt)),
      db
        .select({
          id: dataConsentLogs.id,
          consentType: dataConsentLogs.consentType,
          targetEntityId: dataConsentLogs.targetEntityId,
          policyVersion: dataConsentLogs.policyVersion,
          granted: dataConsentLogs.granted,
          createdAt: dataConsentLogs.createdAt,
        })
        .from(dataConsentLogs)
        .where(eq(dataConsentLogs.userId, userId))
        .orderBy(desc(dataConsentLogs.createdAt)),
      db
        .select({
          id: companyReviews.id,
          organizationId: companyReviews.organizationId,
          organizationName: organizations.name,
          organizationSlug: organizations.slug,
          proofTier: companyReviews.proofTier,
          reviewTrack: companyReviews.reviewTrack,
          status: companyReviews.status,
          overallRating: companyReviews.overallRating,
          isRecommended: companyReviews.isRecommended,
          titlePlain: companyReviews.titlePlain,
          prosPlain: companyReviews.prosPlain,
          consPlain: companyReviews.consPlain,
          editableUntil: companyReviews.editableUntil,
          visibleAt: companyReviews.visibleAt,
          createdAt: companyReviews.createdAt,
        })
        .from(companyReviews)
        .innerJoin(organizations, eq(companyReviews.organizationId, organizations.id))
        .where(eq(companyReviews.authorVaultHash, authorVaultHash))
        .orderBy(desc(companyReviews.updatedAt)),
    ]);

  const appIds = appRows.map((row) => row.id);
  const eventsByAppId = new Map<
    string,
    Array<{
      id: string;
      eventType: string;
      visibility: "candidate_visible";
      payloadJson: Record<string, unknown> | null;
      createdAt: string;
    }>
  >();

  if (appIds.length > 0) {
    // Strictly export ONLY candidate_visible events; never leak internal_only ATS notes/events.
    const visibleEvents = await db
      .select({
        id: applicationEvents.id,
        applicationId: applicationEvents.applicationId,
        eventType: applicationEvents.eventType,
        payloadJson: applicationEvents.payloadJson,
        createdAt: applicationEvents.createdAt,
      })
      .from(applicationEvents)
      .where(
        and(
          inArray(applicationEvents.applicationId, appIds),
          eq(applicationEvents.visibility, "candidate_visible")
        )
      )
      .orderBy(asc(applicationEvents.createdAt));

    for (const ev of visibleEvents) {
      const list = eventsByAppId.get(ev.applicationId) ?? [];
      list.push({
        id: ev.id,
        eventType: ev.eventType,
        visibility: "candidate_visible",
        payloadJson: ev.payloadJson,
        createdAt: ev.createdAt.toISOString(),
      });
      eventsByAppId.set(ev.applicationId, list);
    }
  }

  return {
    schemaVersion: "vnitjobs-pdpl-export-v2",
    exportedAt: now.toISOString(),
    policyReference: "Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15",
    user: {
      id: userRow.id,
      email: userRow.email,
      emailVerified: userRow.emailVerified,
      name: userRow.name,
      avatarUrl: userRow.avatarUrl,
      phone: userRow.phone,
      platformRole: userRow.platformRole,
      twoFactorEnabled: userRow.twoFactorEnabled,
      createdAt: userRow.createdAt.toISOString(),
      updatedAt: userRow.updatedAt.toISOString(),
    },
    candidateProfile: profileRow
      ? {
          headline: profileRow.headline,
          level: profileRow.level,
          yearsOfExperience: profileRow.yearsOfExperience,
          bio: profileRow.bio,
          githubUrl: profileRow.githubUrl,
          linkedinUrl: profileRow.linkedinUrl,
          portfolioUrl: profileRow.portfolioUrl,
          openToWork: profileRow.openToWork,
          expectedSalaryVndGross: profileRow.expectedSalaryVndGross,
          preferredCitySlug: profileRow.preferredCitySlug,
          preferredWorkingForm: profileRow.preferredWorkingForm,
          noticePeriod: profileRow.noticePeriod,
          skillsJson: profileRow.skillsJson,
          workExperienceJson: profileRow.workExperienceJson,
          projectsJson: profileRow.projectsJson,
          educationJson: profileRow.educationJson,
          certificatesJson: profileRow.certificatesJson,
          languagesJson: profileRow.languagesJson,
          profileCompletenessScore: profileRow.profileCompletenessScore,
          updatedAt: profileRow.updatedAt.toISOString(),
        }
      : null,
    candidateCvs: cvRows.map((cv) => ({
      id: cv.id,
      label: cv.label,
      source: cv.source,
      originalFilename: cv.originalFilename,
      fileSizeBytes: cv.fileSizeBytes,
      sha256Hash: cv.sha256Hash,
      isDefault: cv.isDefault,
      createdAt: cv.createdAt.toISOString(),
    })),
    applications: appRows.map((app) => ({
      id: app.id,
      jobId: app.jobId,
      jobTitle: app.jobTitle,
      jobSlug: app.jobSlug,
      organizationId: app.organizationId,
      organizationName: app.organizationName,
      organizationSlug: app.organizationSlug,
      source: app.source,
      lifecycleState: app.lifecycleState,
      cvVersionNo: app.cvVersionNo,
      cvSnapshotFilename: app.cvSnapshotFilename,
      coverLetter: app.coverLetter,
      screeningAnswersJson: app.screeningAnswersJson,
      cvRetentionConsent: app.cvRetentionConsent,
      rejectionReasonCode: app.rejectionReasonCode,
      rejectionNotePlain: app.rejectionNotePlain,
      closedAt: app.closedAt?.toISOString() ?? null,
      cvPurgedAt: app.cvPurgedAt?.toISOString() ?? null,
      createdAt: app.createdAt.toISOString(),
      updatedAt: app.updatedAt.toISOString(),
      events: eventsByAppId.get(app.id) ?? [],
    })),
    talentInvites: inviteRows.map((inv) => ({
      id: inv.id,
      organizationId: inv.organizationId,
      organizationName: inv.organizationName,
      organizationSlug: inv.organizationSlug,
      jobId: inv.jobId,
      jobTitle: inv.jobTitle,
      jobSlug: inv.jobSlug,
      messagePlain: inv.messagePlain,
      status: inv.status,
      expiresAt: inv.expiresAt.toISOString(),
      respondedAt: inv.respondedAt?.toISOString() ?? null,
      createdAt: inv.createdAt.toISOString(),
    })),
    savedJobs: savedRows.map((row) => ({
      jobId: row.jobId,
      jobTitle: row.jobTitle,
      jobSlug: row.jobSlug,
      organizationName: row.organizationName,
      createdAt: row.createdAt.toISOString(),
    })),
    companyFollows: followRows.map((row) => ({
      organizationId: row.organizationId,
      organizationName: row.organizationName,
      organizationSlug: row.organizationSlug,
      createdAt: row.createdAt.toISOString(),
    })),
    jobAlerts: alertRows.map((alert) => ({
      id: alert.id,
      email: alert.email,
      filtersJson: alert.filtersJson,
      frequency: alert.frequency,
      isActive: alert.isActive,
      lastSentAt: alert.lastSentAt?.toISOString() ?? null,
      createdAt: alert.createdAt.toISOString(),
    })),
    blockedCompanies: blockedCompanyRows.map((row) => ({
      organizationId: row.organizationId,
      organizationName: row.organizationName,
      organizationSlug: row.organizationSlug,
      createdAt: row.createdAt.toISOString(),
    })),
    blockedDomains: blockedDomainRows.map((row) => ({
      emailDomain: row.emailDomain,
      createdAt: row.createdAt.toISOString(),
    })),
    consentLogs: consentRows.map((row) => ({
      id: row.id,
      consentType: row.consentType,
      targetEntityId: row.targetEntityId,
      policyVersion: row.policyVersion,
      granted: row.granted,
      createdAt: row.createdAt.toISOString(),
    })),
    companyReviewsPrivacyNote:
      "Chỉ xuất các bài đánh giá công ty chưa cắt liên kết khỏi tài khoản (Burn Receipt). Các bài đã cắt liên kết được ẩn danh tuyệt đối và hệ thống không thể truy xuất ngược về tài khoản của bạn.",
    companyReviews: unburnedReviewRows.map((row) => ({
      id: row.id,
      organizationId: row.organizationId,
      organizationName: row.organizationName,
      organizationSlug: row.organizationSlug,
      proofTier: row.proofTier,
      reviewTrack: row.reviewTrack,
      status: row.status,
      overallRating: row.overallRating,
      isRecommended: row.isRecommended,
      titlePlain: row.titlePlain,
      prosPlain: row.prosPlain,
      consPlain: row.consPlain,
      editableUntil: row.editableUntil?.toISOString() ?? null,
      visibleAt: row.visibleAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

/**
 * Permanently soft-deletes & anonymizes a candidate account under PDPL 91/2025/QH15.
 * - Requires exact confirmation phrase `"XOA TAI KHOAN"`.
 * - Rejects with `409 SOLE_ORG_OWNER` if the user is the sole `owner` of any active organization.
 * - Atomically withdraws active applications (releasing booked slots & pending offers), cancels
 *   pending talent invites, deactivates job alerts, deletes CV records, scrubs candidate profile,
 *   revokes sessions/2FA/accounts, anonymizes user PII, and logs PDPL consent + audit records.
 * - Awaits all private storage CV deletions and confirmation email before returning (Serverless-safe).
 */
export async function deleteCandidateAccount(
  params: DeleteCandidateAccountParams
): Promise<DeleteCandidateAccountResult> {
  if (params.confirmationPhrase.trim() !== DELETE_ACCOUNT_CONFIRMATION_PHRASE) {
    throw new CandidateAccountOpsError(
      `Vui lòng nhập chính xác cụm từ "${DELETE_ACCOUNT_CONFIRMATION_PHRASE}" để xác nhận xóa tài khoản.`,
      400,
      "INVALID_CONFIRMATION"
    );
  }

  const now = params.now ?? new Date();
  const deleteObject = params.deleteObject ?? deletePrivateObject;
  const anonymizedEmail = `deleted-${params.userId}@deleted.vnitjobs.me`;

  const txOutcome = await db.transaction(async (tx) => {
    // Deterministic lock ordering matching `users-service.ts:lockUsersForModeration`
    // (`ORDER BY id ASC FOR UPDATE`) to prevent deadlocks and protect the Last Active Superadmin.
    const lockedUsers = await tx
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        platformRole: users.platformRole,
        bannedAt: users.bannedAt,
        deletedAt: users.deletedAt,
      })
      .from(users)
      .where(
        or(
          eq(users.id, params.userId),
          and(
            eq(users.platformRole, "superadmin"),
            isNull(users.bannedAt),
            isNull(users.deletedAt)
          )
        )
      )
      .orderBy(asc(users.id))
      .for("update");

    const lockedUser = lockedUsers.find((row) => row.id === params.userId);
    if (!lockedUser || lockedUser.deletedAt !== null) {
      throw new CandidateAccountOpsError(
        "Không tìm thấy tài khoản đang hoạt động.",
        404,
        "USER_NOT_FOUND"
      );
    }

    if (lockedUser.platformRole === "superadmin" && lockedUser.bannedAt === null) {
      const activeSuperadminCount = lockedUsers.filter(
        (row) =>
          row.platformRole === "superadmin" &&
          row.bannedAt === null &&
          row.deletedAt === null
      ).length;
      if (activeSuperadminCount <= 1) {
        throw new CandidateAccountOpsError(
          "Không thể xóa tài khoản Quản trị cấp cao đang hoạt động cuối cùng của hệ thống.",
          409,
          "LAST_SUPERADMIN_PROTECTED"
        );
      }
    }

    // Lock owned active organizations in deterministic order to prevent concurrent sole-owner races.
    const ownedOrgs = await tx
      .select({
        organizationId: organizations.id,
        organizationName: organizations.name,
      })
      .from(members)
      .innerJoin(organizations, eq(members.organizationId, organizations.id))
      .where(
        and(
          eq(members.userId, params.userId),
          eq(members.role, "owner"),
          isNull(organizations.deletedAt)
        )
      )
      .orderBy(asc(organizations.id))
      .for("update", { of: organizations });

    if (ownedOrgs.length > 0) {
      const ownedOrgIds = ownedOrgs.map((org) => org.organizationId);
      const ownerCounts = await tx
        .select({
          organizationId: members.organizationId,
          totalOwners: count(),
        })
        .from(members)
        .where(and(inArray(members.organizationId, ownedOrgIds), eq(members.role, "owner")))
        .groupBy(members.organizationId);

      const ownerCountMap = new Map(
        ownerCounts.map((row) => [row.organizationId, row.totalOwners])
      );

      for (const org of ownedOrgs) {
        if ((ownerCountMap.get(org.organizationId) ?? 0) <= 1) {
          throw new CandidateAccountOpsError(
            `Bạn đang là Chủ sở hữu (Owner) duy nhất của tổ chức "${org.organizationName}". Vui lòng chuyển quyền Owner trước khi xóa tài khoản.`,
            409,
            "SOLE_ORG_OWNER"
          );
        }
      }
    }

    // Collect CV storage keys from Vault CVs and non-hired application snapshots before scrubbing.
    const storageKeys = new Set<string>();

    const vaultCvs = await tx
      .select({
        id: candidateCvs.id,
        storageKey: candidateCvs.storageKey,
      })
      .from(candidateCvs)
      .where(eq(candidateCvs.candidateUserId, params.userId));

    for (const cv of vaultCvs) {
      if (cv.storageKey) {
        storageKeys.add(cv.storageKey);
      }
    }

    const activeApps = await tx
      .select({
        id: applications.id,
        jobId: applications.jobId,
        currentStageId: applications.currentStageId,
      })
      .from(applications)
      .where(
        and(
          eq(applications.candidateUserId, params.userId),
          eq(applications.lifecycleState, "active")
        )
      )
      .orderBy(asc(applications.id))
      .for("update");

    if (activeApps.length > 0) {
      const activeAppIds = activeApps.map((app) => app.id);
      const activeJobIds = Array.from(new Set(activeApps.map((app) => app.jobId)));

      const withdrawnStages = await tx
        .select({
          id: jobPipelineStages.id,
          jobId: jobPipelineStages.jobId,
        })
        .from(jobPipelineStages)
        .where(
          and(
            inArray(jobPipelineStages.jobId, activeJobIds),
            eq(jobPipelineStages.stageType, "withdrawn")
          )
        )
        .orderBy(asc(jobPipelineStages.sortOrder));

      const withdrawnStageByJob = new Map<string, string>();
      for (const stage of withdrawnStages) {
        if (!withdrawnStageByJob.has(stage.jobId)) {
          withdrawnStageByJob.set(stage.jobId, stage.id);
        }
      }

      for (const app of activeApps) {
        await tx
          .update(applications)
          .set({
            lifecycleState: "withdrawn",
            closedAt: now,
            currentStageId: withdrawnStageByJob.get(app.jobId) ?? app.currentStageId,
            updatedAt: now,
          })
          .where(eq(applications.id, app.id));
      }

      const cancelledRounds = await tx
        .update(interviewRounds)
        .set({
          status: "cancelled",
          icsSequence: sql`${interviewRounds.icsSequence} + 1`,
        })
        .where(
          and(
            inArray(interviewRounds.applicationId, activeAppIds),
            inArray(interviewRounds.status, [...ACTIVE_INTERVIEW_ROUND_STATUSES])
          )
        )
        .returning({ id: interviewRounds.id });

      if (cancelledRounds.length > 0) {
        const roundIds = cancelledRounds.map((round) => round.id);
        await releaseBookedSlotsOrdered(tx, roundIds);

        await tx
          .update(interviewSlotOptions)
          .set({ status: "superseded" })
          .where(
            and(
              inArray(interviewSlotOptions.interviewRoundId, roundIds),
              inArray(interviewSlotOptions.status, ["available", "selected"])
            )
          );
      }

      await tx
        .update(offers)
        .set({ status: "withdrawn", respondedAt: now })
        .where(and(inArray(offers.applicationId, activeAppIds), eq(offers.status, "pending")));

      await tx.insert(applicationEvents).values(
        activeApps.map((app) => ({
          applicationId: app.id,
          eventType: "application_withdrawn",
          visibility: "candidate_visible" as const,
          actorUserId: params.userId,
          payloadJson: { reason: "account_deleted" },
          createdAt: now,
        }))
      );
    }

    // Purge non-hired application CV snapshots on account deletion (preserving metadata rows).
    const purgeableApps = await tx
      .select({
        id: applications.id,
        cvSnapshotStorageKey: applications.cvSnapshotStorageKey,
      })
      .from(applications)
      .where(
        and(
          eq(applications.candidateUserId, params.userId),
          inArray(applications.lifecycleState, ["rejected", "withdrawn", "offer_declined"]),
          isNull(applications.cvPurgedAt)
        )
      );

    if (purgeableApps.length > 0) {
      const purgeableIds = purgeableApps.map((app) => app.id);
      for (const app of purgeableApps) {
        if (app.cvSnapshotStorageKey) {
          storageKeys.add(app.cvSnapshotStorageKey);
        }
      }

      await tx
        .update(applications)
        .set({
          cvSnapshotStorageKey: null,
          cvSnapshotFilename: null,
          cvSnapshotSha256: null,
          cvExtractedTextSnapshot: null,
          cvPurgedAt: now,
          updatedAt: now,
        })
        .where(inArray(applications.id, purgeableIds));

      await tx.delete(aiAnalysisCache).where(inArray(aiAnalysisCache.applicationId, purgeableIds));
    }

    // PDPL v2.7-B: Sequentially purge candidate-owned AI caches (CV autofill + interview prep
    // across ALL applications including hired) on account deletion.
    const autofillPrefix = buildCvAutofillCacheKeyPrefix(params.userId);
    await tx
      .delete(aiAnalysisCache)
      .where(
        and(
          eq(aiAnalysisCache.analysisType, "cv_profile_autofill"),
          like(aiAnalysisCache.cacheKey, `${autofillPrefix}%`)
        )
      );

    const allCandidateApps = await tx
      .select({ id: applications.id })
      .from(applications)
      .where(eq(applications.candidateUserId, params.userId));

    if (allCandidateApps.length > 0) {
      const allCandidateAppIds = allCandidateApps.map((app) => app.id);
      await tx
        .delete(aiAnalysisCache)
        .where(
          and(
            eq(aiAnalysisCache.analysisType, "interview_prep"),
            inArray(aiAnalysisCache.applicationId, allCandidateAppIds)
          )
        );
    }

    const cancelledInvites = await tx
      .update(talentInvites)
      .set({
        status: "cancelled_by_block",
        respondedAt: now,
      })
      .where(
        and(eq(talentInvites.candidateUserId, params.userId), eq(talentInvites.status, "pending"))
      )
      .returning({ id: talentInvites.id });

    const deactivatedAlerts = await tx
      .update(jobAlerts)
      .set({
        isActive: false,
        userId: null,
        email: anonymizedEmail,
      })
      .where(
        or(
          eq(jobAlerts.userId, params.userId),
          sql`lower(${jobAlerts.email}) = lower(${lockedUser.email})`
        )
      )
      .returning({ id: jobAlerts.id });

    await tx.delete(candidateCvs).where(eq(candidateCvs.candidateUserId, params.userId));

    await tx
      .update(candidateProfiles)
      .set({
        headline: null,
        level: null,
        yearsOfExperience: null,
        bio: null,
        githubUrl: null,
        linkedinUrl: null,
        portfolioUrl: null,
        openToWork: false,
        expectedSalaryVndGross: null,
        preferredCitySlug: null,
        preferredWorkingForm: null,
        noticePeriod: null,
        skillsJson: null,
        workExperienceJson: null,
        projectsJson: null,
        educationJson: null,
        certificatesJson: null,
        languagesJson: null,
        profileCompletenessScore: 0,
        updatedAt: now,
      })
      .where(eq(candidateProfiles.userId, params.userId));

    await tx.delete(savedJobs).where(eq(savedJobs.candidateUserId, params.userId));
    await tx.delete(companyFollows).where(eq(companyFollows.candidateUserId, params.userId));
    await tx
      .delete(candidateBlockedCompanies)
      .where(eq(candidateBlockedCompanies.candidateUserId, params.userId));
    await tx
      .delete(candidateBlockedDomains)
      .where(eq(candidateBlockedDomains.candidateUserId, params.userId));
    await tx.delete(jobCollaborators).where(eq(jobCollaborators.userId, params.userId));
    await tx.delete(members).where(eq(members.userId, params.userId));
    await tx.delete(notifications).where(eq(notifications.userId, params.userId));

    // PDPL v2.8 Blind Vault cleanup: sever author receipts, clear abuse escrow & edit windows,
    // and delete moderation strike tokens sequentially inside tx while keeping nullifier hashes intact.
    const authorVaultHash = deriveAuthorVaultHash(params.userId);
    const moderationTokenHash = deriveModerationTokenHash(params.userId);
    await tx
      .update(companyReviews)
      .set({ authorVaultHash: null, editableUntil: null })
      .where(eq(companyReviews.authorVaultHash, authorVaultHash));
    await tx
      .update(companyReviews)
      .set({ abuseEscrowTokenHash: null, editableUntil: null })
      .where(eq(companyReviews.abuseEscrowTokenHash, moderationTokenHash));
    await tx
      .delete(reviewerModerationTokens)
      .where(eq(reviewerModerationTokens.tokenHash, moderationTokenHash));

    // Revoke all authentication sessions, 2FA secrets, and linked OAuth/password accounts.
    await tx.delete(sessions).where(eq(sessions.userId, params.userId));
    await tx.delete(twoFactors).where(eq(twoFactors.userId, params.userId));
    await tx.delete(accounts).where(eq(accounts.userId, params.userId));

    // Soft-delete & anonymize user record (preserves FK integrity for audit/application history).
    await tx
      .update(users)
      .set({
        deletedAt: now,
        email: anonymizedEmail,
        emailVerified: false,
        name: "Tài khoản đã xóa",
        phone: null,
        avatarUrl: null,
        twoFactorEnabled: false,
        updatedAt: now,
      })
      .where(eq(users.id, params.userId));

    await tx.insert(dataConsentLogs).values({
      userId: params.userId,
      consentType: "account_tos",
      targetEntityId: params.userId,
      policyVersion: PDPL_POLICY_VERSION,
      granted: false,
      ipHash: params.ipHash ?? null,
      userAgent: params.userAgent ?? null,
      createdAt: now,
    });

    await tx.insert(auditLogs).values({
      actorUserId: params.userId,
      action: "user.account_deleted",
      targetType: "user",
      targetId: params.userId,
      ipHash: params.ipHash ?? null,
      userAgent: params.userAgent ?? null,
      metadataJson: {
        withdrawnApplicationsCount: activeApps.length,
        cancelledInvitesCount: cancelledInvites.length,
        deactivatedAlertsCount: deactivatedAlerts.length,
        deletedCvsCount: vaultCvs.length,
        collectedStorageKeysCount: storageKeys.size,
      },
      createdAt: now,
    });

    return {
      originalEmail: lockedUser.email,
      originalName: lockedUser.name,
      withdrawnApplicationsCount: activeApps.length,
      cancelledInvitesCount: cancelledInvites.length,
      deactivatedAlertsCount: deactivatedAlerts.length,
      deletedCvsCount: vaultCvs.length,
      collectedCvKeys: Array.from(storageKeys),
    };
  });

  // Always await secondaryStorage session revocation, storage cleanup & confirmation email
  // before returning (Vercel Serverless rule — never fire-and-forget).
  try {
    await revokeUserSecondarySessions(params.userId);
  } catch (sessionError) {
    logger.error(
      { err: sessionError, userId: params.userId },
      "Failed to revoke secondaryStorage sessions after candidate account deletion"
    );
  }

  const storageResults = await Promise.allSettled(
    txOutcome.collectedCvKeys.map((key) => deleteObject(key))
  );

  let storageDeletedCount = 0;
  let storageFailedCount = 0;
  for (let idx = 0; idx < storageResults.length; idx += 1) {
    const res = storageResults[idx];
    if (res?.status === "fulfilled") {
      storageDeletedCount += 1;
    } else if (res?.status === "rejected") {
      storageFailedCount += 1;
      logger.error(
        {
          err: res.reason,
          userId: params.userId,
          storageKey: txOutcome.collectedCvKeys[idx],
        },
        "Failed to delete private CV file after candidate account deletion"
      );
    }
  }

  try {
    const emailPayload = renderAccountDeletedEmail({
      userName: txOutcome.originalName,
      deletedAtLabel: formatViDateTime(now),
    });
    await sendEmail({
      to: txOutcome.originalEmail,
      ...emailPayload,
    });
  } catch (emailError) {
    logger.error(
      { err: emailError, userId: params.userId },
      "Failed to deliver account deletion confirmation email"
    );
  }

  return {
    userId: params.userId,
    deletedAt: now,
    withdrawnApplicationsCount: txOutcome.withdrawnApplicationsCount,
    cancelledInvitesCount: txOutcome.cancelledInvitesCount,
    deactivatedAlertsCount: txOutcome.deactivatedAlertsCount,
    deletedCvsCount: txOutcome.deletedCvsCount,
    storageDeletedCount,
    storageFailedCount,
  };
}
