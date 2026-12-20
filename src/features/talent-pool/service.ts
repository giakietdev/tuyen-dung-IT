import crypto from "node:crypto";
import { and, asc, count, eq, gte, isNull, lte } from "drizzle-orm";
import { db } from "@/db";
import { activeJobWhere } from "@/db/queries/active-job-where";
import {
  applicationEvents,
  applications,
  candidateCvs,
  candidateProfiles,
  dataConsentLogs,
  jobPipelineStages,
  jobs,
  notifications,
  organizations,
  talentInvites,
  users,
  type DataConsentType,
  type SalaryCurrency,
  type SalaryType,
} from "@/db/schema";
import type { OrgAccessContext } from "@/features/auth/guards";
import { checkCandidateBlocksOrganization } from "@/features/candidate/privacy/matcher";
import { getInFlightFreezeStatus } from "@/features/moderation/in-flight-guard";
import {
  assertTalentPoolRole,
  assertTalentPoolVerifiedOrg,
  vietnamDayStartSql,
} from "@/features/talent-pool/queries";
import {
  acceptTalentInviteSchema,
  cancelTalentInviteSchema,
  declineTalentInviteSchema,
  sendTalentInviteSchema,
  TALENT_POOL_ROLES,
  TalentPoolServiceError,
  type AcceptTalentInviteInput,
  type AcceptTalentInviteResult,
  type CancelTalentInviteResult,
  type DeclineTalentInviteResult,
  type SendTalentInviteInput,
  type SendTalentInviteResult,
} from "@/features/talent-pool/schemas";
import { extractRequestConsentMeta } from "@/lib/consent-context";
import {
  COOLDOWN_DAYS,
  PDPL_POLICY_VERSION,
  TALENT_INVITE_EXPIRY_DAYS,
} from "@/lib/constants";
import {
  renderTalentInviteAcceptedEmail,
  renderTalentInviteEmail,
} from "@/lib/email-templates";
import { getServerEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { sendEmail } from "@/lib/mail";
import { copyPrivateObject, deletePrivateObject } from "@/lib/storage";

export { TALENT_POOL_ROLES, TalentPoolServiceError };
export type {
  AcceptTalentInviteResult,
  CancelTalentInviteResult,
  DeclineTalentInviteResult,
  SendTalentInviteResult,
};

const COOLDOWN_MS = COOLDOWN_DAYS * 24 * 60 * 60 * 1000;
const INVITE_EXPIRY_MS = TALENT_INVITE_EXPIRY_DAYS * 24 * 60 * 60 * 1000;

export interface TalentPoolServiceOptions {
  now?: Date;
  headers?: Headers;
}

function getPgErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }
  const direct = (error as { code?: unknown }).code;
  if (typeof direct === "string") {
    return direct;
  }
  const cause = (error as { cause?: { code?: unknown } }).cause;
  return typeof cause?.code === "string" ? cause.code : undefined;
}

function formatSalarySummary(job: {
  isNegotiable: boolean;
  salaryCurrency: SalaryCurrency;
  salaryType: SalaryType;
  salaryMin: number | null;
  salaryMax: number | null;
}): string {
  if (job.isNegotiable || (job.salaryMin === null && job.salaryMax === null)) {
    return "Thỏa thuận";
  }

  const typeLabel = job.salaryType === "net" ? "Net" : "Gross";
  if (job.salaryCurrency === "USD") {
    const fmt = (val: number) => `$${val.toLocaleString("en-US")}`;
    if (job.salaryMin !== null && job.salaryMax !== null) {
      return `${fmt(job.salaryMin)} – ${fmt(job.salaryMax)} (${typeLabel})`;
    }
    return job.salaryMin !== null
      ? `Từ ${fmt(job.salaryMin)} (${typeLabel})`
      : `Đến ${fmt(job.salaryMax ?? 0)} (${typeLabel})`;
  }

  const fmtVndMillion = (val: number) => {
    const millions = val / 1_000_000;
    const formatted = Number.isInteger(millions)
      ? String(millions)
      : millions.toFixed(1).replace(/\.0$/, "");
    return `${formatted} triệu`;
  };

  if (job.salaryMin !== null && job.salaryMax !== null) {
    return `${fmtVndMillion(job.salaryMin)} – ${fmtVndMillion(job.salaryMax)} VND (${typeLabel})`;
  }
  return job.salaryMin !== null
    ? `Từ ${fmtVndMillion(job.salaryMin)} VND (${typeLabel})`
    : `Đến ${fmtVndMillion(job.salaryMax ?? 0)} VND (${typeLabel})`;
}

function formatExpiryLabelVn(expiresAt: Date): string {
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(expiresAt);
}

function hasActiveCooldown(
  invites: ReadonlyArray<{
    status: string;
    expiresAt: Date;
    respondedAt: Date | null;
    createdAt: Date;
  }>,
  cooldownCutoffMs: number
): boolean {
  for (const invite of invites) {
    if (invite.status === "declined") {
      const anchorMs = (invite.respondedAt ?? invite.createdAt).getTime();
      if (anchorMs > cooldownCutoffMs) {
        return true;
      }
    } else if (invite.status === "expired") {
      const anchorMs = (invite.respondedAt ?? invite.expiresAt).getTime();
      if (anchorMs > cooldownCutoffMs) {
        return true;
      }
    }
  }
  return false;
}

async function cleanupSnapshotQuietly(snapshotKey: string): Promise<void> {
  try {
    await deletePrivateObject(snapshotKey);
  } catch (cleanupError) {
    logger.warn(
      { err: cleanupError, snapshotKey },
      "Failed to clean up orphan CV snapshot after acceptTalentInvite error"
    );
  }
}

/**
 * Sends an Opt-In Talent Pool invite from a verified organization to an open-to-work candidate.
 * Enforces URL-scoped RBAC, verified org gate, `activeJobWhere(now)`, `organizations FOR UPDATE`
 * daily cap in `Asia/Ho_Chi_Minh`, anti-oracle `404 CANDIDATE_UNAVAILABLE` for blocked/closed
 * candidates, lazy 14-day expiry, duplicate pending check, and 30-day decline/expiry cooldown.
 */
export async function sendTalentInvite(
  ctx: OrgAccessContext,
  rawInput: SendTalentInviteInput,
  options: TalentPoolServiceOptions = {}
): Promise<SendTalentInviteResult> {
  assertTalentPoolVerifiedOrg(ctx);

  const parsed = sendTalentInviteSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new TalentPoolServiceError(
      parsed.error.issues[0]?.message ?? "Thông tin lời mời ứng tuyển không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }

  const data = parsed.data;
  const now = options.now ?? new Date();
  const expiresAt = new Date(now.getTime() + INVITE_EXPIRY_MS);
  const cooldownCutoffMs = now.getTime() - COOLDOWN_MS;
  const dayStart = vietnamDayStartSql(now);

  type SendTxOutcome =
    | { outcome: "cooldown_active" }
    | { outcome: "already_applied" }
    | {
        outcome: "created";
        inviteId: string;
        expiresAt: Date;
        dailyQuota: { used: number; cap: number; remaining: number };
        emailPayload: {
          to: string;
          candidateName: string;
          orgName: string;
          jobTitle: string;
          salarySummary: string;
        };
      };

  let txOutcome: SendTxOutcome;

  try {
    txOutcome = await db.transaction(async (tx): Promise<SendTxOutcome> => {
      // Serialize daily cap enforcement per organization without cross-org contention
      const [lockedOrg] = await tx
        .select({
          id: organizations.id,
          name: organizations.name,
          slug: organizations.slug,
          verificationStatus: organizations.verificationStatus,
          bannedAt: organizations.bannedAt,
          deletedAt: organizations.deletedAt,
          dailyTalentInviteCap: organizations.dailyTalentInviteCap,
        })
        .from(organizations)
        .where(eq(organizations.id, ctx.organization.id))
        .for("update");

      if (
        !lockedOrg ||
        lockedOrg.deletedAt !== null ||
        lockedOrg.bannedAt !== null ||
        lockedOrg.verificationStatus !== "verified"
      ) {
        throw new TalentPoolServiceError(
          "Doanh nghiệp cần hoàn tất xác thực trước khi gửi lời mời Talent Pool.",
          403,
          "ORG_NOT_VERIFIED"
        );
      }

      // Target job MUST belong to this organization AND satisfy activeJobWhere(now)
      const [activeJob] = await tx
        .select({
          id: jobs.id,
          title: jobs.title,
          isNegotiable: jobs.isNegotiable,
          salaryCurrency: jobs.salaryCurrency,
          salaryType: jobs.salaryType,
          salaryMin: jobs.salaryMin,
          salaryMax: jobs.salaryMax,
        })
        .from(jobs)
        .innerJoin(organizations, eq(organizations.id, jobs.organizationId))
        .where(
          and(
            eq(jobs.id, data.jobId),
            eq(jobs.organizationId, lockedOrg.id),
            activeJobWhere(now)
          )
        )
        .limit(1);

      if (!activeJob) {
        throw new TalentPoolServiceError(
          "Tin tuyển dụng không tồn tại hoặc không còn ở trạng thái đang mở nhận hồ sơ.",
          400,
          "JOB_NOT_ACTIVE"
        );
      }

      const [dailyCountRow] = await tx
        .select({ total: count() })
        .from(talentInvites)
        .where(
          and(
            eq(talentInvites.organizationId, lockedOrg.id),
            gte(talentInvites.createdAt, dayStart)
          )
        );

      const usedToday = Number(dailyCountRow?.total ?? 0);
      if (usedToday >= lockedOrg.dailyTalentInviteCap) {
        throw new TalentPoolServiceError(
          `Doanh nghiệp đã đạt giới hạn ${lockedOrg.dailyTalentInviteCap} lời mời trong ngày (giờ Việt Nam).`,
          429,
          "DAILY_INVITE_CAP_REACHED"
        );
      }

      // Anti-oracle candidate availability & privacy block check
      const [candidateRow] = await tx
        .select({
          userId: users.id,
          email: users.email,
          name: users.name,
          bannedAt: users.bannedAt,
          deletedAt: users.deletedAt,
          openToWork: candidateProfiles.openToWork,
        })
        .from(candidateProfiles)
        .innerJoin(users, eq(users.id, candidateProfiles.userId))
        .where(eq(candidateProfiles.userId, data.candidateUserId))
        .limit(1);

      const blockCheck = candidateRow
        ? await checkCandidateBlocksOrganization(candidateRow.userId, lockedOrg.id, tx)
        : { blocked: false, reason: null, matchedDomain: null };

      if (
        !candidateRow ||
        !candidateRow.openToWork ||
        candidateRow.bannedAt !== null ||
        candidateRow.deletedAt !== null ||
        blockCheck.blocked
      ) {
        // Generic 404 NEVER reveals whether the candidate blocked this company/domain
        throw new TalentPoolServiceError(
          "Ứng viên hiện không khả dụng để nhận lời mời.",
          404,
          "CANDIDATE_UNAVAILABLE"
        );
      }

      // Lazily expire stale pending invites for this (org, candidate) pair
      await tx
        .update(talentInvites)
        .set({ status: "expired" })
        .where(
          and(
            eq(talentInvites.organizationId, lockedOrg.id),
            eq(talentInvites.candidateUserId, candidateRow.userId),
            eq(talentInvites.status, "pending"),
            lte(talentInvites.expiresAt, now)
          )
        );

      const existingInvites = await tx
        .select({
          id: talentInvites.id,
          status: talentInvites.status,
          expiresAt: talentInvites.expiresAt,
          respondedAt: talentInvites.respondedAt,
          createdAt: talentInvites.createdAt,
        })
        .from(talentInvites)
        .where(
          and(
            eq(talentInvites.organizationId, lockedOrg.id),
            eq(talentInvites.candidateUserId, candidateRow.userId)
          )
        );

      if (existingInvites.some((item) => item.status === "pending")) {
        throw new TalentPoolServiceError(
          "Doanh nghiệp đã có lời mời đang chờ phản hồi gửi tới ứng viên này.",
          409,
          "INVITE_ALREADY_PENDING"
        );
      }

      // Return outcome instead of throwing so any lazy-expiry UPDATE commits cleanly
      if (hasActiveCooldown(existingInvites, cooldownCutoffMs)) {
        return { outcome: "cooldown_active" };
      }

      const [existingActiveApp] = await tx
        .select({ id: applications.id })
        .from(applications)
        .where(
          and(
            eq(applications.jobId, activeJob.id),
            eq(applications.candidateUserId, candidateRow.userId),
            eq(applications.lifecycleState, "active")
          )
        )
        .limit(1);

      if (existingActiveApp) {
        return { outcome: "already_applied" };
      }

      const [inserted] = await tx
        .insert(talentInvites)
        .values({
          organizationId: lockedOrg.id,
          jobId: activeJob.id,
          candidateUserId: candidateRow.userId,
          invitedByUserId: ctx.session.user.id,
          messagePlain: data.messagePlain,
          status: "pending",
          expiresAt,
          createdAt: now,
        })
        .returning({ id: talentInvites.id, expiresAt: talentInvites.expiresAt });

      if (!inserted) {
        throw new Error("Failed to insert talent_invites row");
      }

      await tx.insert(notifications).values({
        userId: candidateRow.userId,
        type: "talent_invite_received",
        title: `${lockedOrg.name} mời bạn ứng tuyển vị trí ${activeJob.title}`,
        bodyPlain: data.messagePlain.slice(0, 240),
        actionUrl: "/candidate/invites",
        payloadJson: {
          inviteId: inserted.id,
          organizationId: lockedOrg.id,
          jobId: activeJob.id,
        },
        createdAt: now,
      });

      const nextUsed = usedToday + 1;
      return {
        outcome: "created",
        inviteId: inserted.id,
        expiresAt: inserted.expiresAt,
        dailyQuota: {
          used: nextUsed,
          cap: lockedOrg.dailyTalentInviteCap,
          remaining: Math.max(0, lockedOrg.dailyTalentInviteCap - nextUsed),
        },
        emailPayload: {
          to: candidateRow.email,
          candidateName: candidateRow.name,
          orgName: lockedOrg.name,
          jobTitle: activeJob.title,
          salarySummary: formatSalarySummary(activeJob),
        },
      };
    });
  } catch (error) {
    if (getPgErrorCode(error) === "23505") {
      throw new TalentPoolServiceError(
        "Doanh nghiệp đã có lời mời đang chờ phản hồi gửi tới ứng viên này.",
        409,
        "INVITE_ALREADY_PENDING"
      );
    }
    throw error;
  }

  if (txOutcome.outcome === "cooldown_active") {
    throw new TalentPoolServiceError(
      `Ứng viên đang trong thời gian chờ ${COOLDOWN_DAYS} ngày sau khi từ chối hoặc hết hạn lời mời trước đó.`,
      409,
      "INVITE_COOLDOWN_ACTIVE"
    );
  }

  if (txOutcome.outcome === "already_applied") {
    throw new TalentPoolServiceError(
      "Ứng viên hiện đã có đơn ứng tuyển đang xử lý cho vị trí này.",
      409,
      "ALREADY_APPLIED"
    );
  }

  const appUrl = getServerEnv().APP_URL.replace(/\/+$/, "");
  const rendered = renderTalentInviteEmail({
    candidateName: txOutcome.emailPayload.candidateName,
    orgName: txOutcome.emailPayload.orgName,
    jobTitle: txOutcome.emailPayload.jobTitle,
    salarySummary: txOutcome.emailPayload.salarySummary,
    messagePlain: data.messagePlain,
    inviteUrl: `${appUrl}/candidate/invites`,
    expiresAtLabel: formatExpiryLabelVn(txOutcome.expiresAt),
  });

  // Always await transactional email on Vercel Serverless
  await sendEmail({
    to: txOutcome.emailPayload.to,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
  });

  return {
    inviteId: txOutcome.inviteId,
    status: "pending",
    expiresAt: txOutcome.expiresAt,
    dailyQuota: txOutcome.dailyQuota,
  };
}

/**
 * Allows an authorized HR member to cancel a `pending` talent invite (`cancelled_by_employer`).
 */
export async function cancelTalentInvite(
  ctx: OrgAccessContext,
  inviteId: string,
  options: TalentPoolServiceOptions = {}
): Promise<CancelTalentInviteResult> {
  assertTalentPoolRole(ctx);

  const parsed = cancelTalentInviteSchema.safeParse({ inviteId });
  if (!parsed.success) {
    throw new TalentPoolServiceError(
      parsed.error.issues[0]?.message ?? "Mã lời mời không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }

  const now = options.now ?? new Date();

  const txResult = await db.transaction(async (tx) => {
    const [invite] = await tx
      .select({
        id: talentInvites.id,
        status: talentInvites.status,
        expiresAt: talentInvites.expiresAt,
      })
      .from(talentInvites)
      .where(
        and(
          eq(talentInvites.id, parsed.data.inviteId),
          eq(talentInvites.organizationId, ctx.organization.id)
        )
      )
      .for("update");

    if (!invite) {
      throw new TalentPoolServiceError("Không tìm thấy lời mời ứng tuyển.", 404, "INVITE_NOT_FOUND");
    }

    if (invite.status !== "pending") {
      throw new TalentPoolServiceError(
        "Chỉ có thể thu hồi lời mời đang ở trạng thái chờ phản hồi.",
        409,
        "INVITE_NOT_PENDING"
      );
    }

    if (invite.expiresAt <= now) {
      await tx
        .update(talentInvites)
        .set({ status: "expired" })
        .where(eq(talentInvites.id, invite.id));
      return { outcome: "expired" as const };
    }

    await tx
      .update(talentInvites)
      .set({
        status: "cancelled_by_employer",
        respondedAt: now,
      })
      .where(eq(talentInvites.id, invite.id));

    return {
      outcome: "cancelled" as const,
      inviteId: invite.id,
      respondedAt: now,
    };
  });

  if (txResult.outcome === "expired") {
    throw new TalentPoolServiceError("Lời mời này đã hết hạn.", 409, "INVITE_EXPIRED");
  }

  return {
    inviteId: txResult.inviteId,
    status: "cancelled_by_employer",
    respondedAt: txResult.respondedAt,
  };
}

/**
 * Candidate accepts an Opt-In Talent Pool invite with a Vault CV and mandatory PDPL consent.
 * Copies the CV snapshot BEFORE opening the DB transaction (cleaning up on failure),
 * then atomically transitions the invite, inserts `applications (source = 'talent_invite')`,
 * appends `application_events`, writes PDPL `data_consent_logs`, and notifies the inviter.
 */
export async function acceptTalentInvite(
  userId: string,
  rawInput: AcceptTalentInviteInput,
  options: TalentPoolServiceOptions = {}
): Promise<AcceptTalentInviteResult> {
  const parsed = acceptTalentInviteSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new TalentPoolServiceError(
      parsed.error.issues[0]?.message ?? "Dữ liệu chấp nhận lời mời không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }

  const data = parsed.data;
  const now = options.now ?? new Date();
  const consentMeta = extractRequestConsentMeta(options.headers);

  // Pre-TX lookups to validate ownership and avoid holding DB locks during storage I/O
  const [[cvPreview], [invitePreview]] = await Promise.all([
    db
      .select({
        id: candidateCvs.id,
        storageKey: candidateCvs.storageKey,
      })
      .from(candidateCvs)
      .where(and(eq(candidateCvs.id, data.cvId), eq(candidateCvs.candidateUserId, userId)))
      .limit(1),
    db
      .select({
        id: talentInvites.id,
        organizationId: talentInvites.organizationId,
        jobId: talentInvites.jobId,
        status: talentInvites.status,
        expiresAt: talentInvites.expiresAt,
        orgVerificationStatus: organizations.verificationStatus,
        orgBannedAt: organizations.bannedAt,
        orgDeletedAt: organizations.deletedAt,
        jobStatus: jobs.status,
        jobPausedByEmployer: jobs.pausedByEmployer,
        jobDeletedAt: jobs.deletedAt,
      })
      .from(talentInvites)
      .innerJoin(organizations, eq(organizations.id, talentInvites.organizationId))
      .innerJoin(jobs, eq(jobs.id, talentInvites.jobId))
      .where(and(eq(talentInvites.id, data.inviteId), eq(talentInvites.candidateUserId, userId)))
      .limit(1),
  ]);

  if (!cvPreview) {
    throw new TalentPoolServiceError("Không tìm thấy CV đã chọn trong Kho CV của bạn.", 404, "CV_NOT_FOUND");
  }

  if (!invitePreview) {
    throw new TalentPoolServiceError("Không tìm thấy lời mời ứng tuyển.", 404, "INVITE_NOT_FOUND");
  }

  if (invitePreview.status !== "pending") {
    throw new TalentPoolServiceError(
      "Lời mời này không còn ở trạng thái chờ phản hồi.",
      409,
      "INVITE_NOT_PENDING"
    );
  }

  const precheckFreeze = getInFlightFreezeStatus({
    orgVerificationStatus: invitePreview.orgVerificationStatus,
    orgBannedAt: invitePreview.orgBannedAt,
    orgDeletedAt: invitePreview.orgDeletedAt,
    jobStatus: invitePreview.jobStatus,
    jobPausedByEmployer: invitePreview.jobPausedByEmployer,
    jobDeletedAt: invitePreview.jobDeletedAt,
  });
  if (precheckFreeze.isFrozen) {
    throw new TalentPoolServiceError(
      precheckFreeze.message ??
        "Doanh nghiệp hoặc tin tuyển dụng đang tạm đóng băng do kiểm duyệt nên không thể chấp nhận lời mời.",
      403,
      "INVITE_FROZEN_BY_MODERATION"
    );
  }

  let snapshotKey: string | null = null;
  if (invitePreview.expiresAt > now) {
    snapshotKey = `snapshots/${invitePreview.organizationId}/${invitePreview.jobId}/${userId}/${crypto.randomUUID()}.pdf`;
    await copyPrivateObject(cvPreview.storageKey, snapshotKey);
  }

  type AcceptTxOutcome =
    | { outcome: "expired" }
    | {
        outcome: "accepted";
        inviteId: string;
        applicationId: string;
        orgSlug: string;
        respondedAt: Date;
        emailPayload: {
          to: string;
          recruiterName: string;
          candidateName: string;
          orgName: string;
          jobTitle: string;
        } | null;
      };

  let txResult: AcceptTxOutcome;

  try {
    txResult = await db.transaction(async (tx): Promise<AcceptTxOutcome> => {
      const [invite] = await tx
        .select()
        .from(talentInvites)
        .where(and(eq(talentInvites.id, data.inviteId), eq(talentInvites.candidateUserId, userId)))
        .for("update");

      if (!invite) {
        throw new TalentPoolServiceError("Không tìm thấy lời mời ứng tuyển.", 404, "INVITE_NOT_FOUND");
      }

      if (invite.status !== "pending") {
        throw new TalentPoolServiceError(
          "Lời mời này không còn ở trạng thái chờ phản hồi.",
          409,
          "INVITE_NOT_PENDING"
        );
      }

      if (invite.expiresAt <= now) {
        await tx
          .update(talentInvites)
          .set({ status: "expired" })
          .where(eq(talentInvites.id, invite.id));
        return { outcome: "expired" };
      }

      if (!snapshotKey) {
        throw new Error("CV snapshot was not prepared for an unexpired invite");
      }

      const [moderationTarget] = await tx
        .select({
          orgVerificationStatus: organizations.verificationStatus,
          orgBannedAt: organizations.bannedAt,
          orgDeletedAt: organizations.deletedAt,
          jobStatus: jobs.status,
          jobPausedByEmployer: jobs.pausedByEmployer,
          jobDeletedAt: jobs.deletedAt,
        })
        .from(jobs)
        .innerJoin(organizations, eq(organizations.id, jobs.organizationId))
        .where(and(eq(jobs.id, invite.jobId), eq(jobs.organizationId, invite.organizationId)))
        .limit(1);

      if (moderationTarget) {
        const txFreeze = getInFlightFreezeStatus(moderationTarget);
        if (txFreeze.isFrozen) {
          throw new TalentPoolServiceError(
            txFreeze.message ??
              "Doanh nghiệp hoặc tin tuyển dụng đang tạm đóng băng do kiểm duyệt nên không thể chấp nhận lời mời.",
            403,
            "INVITE_FROZEN_BY_MODERATION"
          );
        }
      }

      const [activeJob] = await tx
        .select({
          id: jobs.id,
          title: jobs.title,
          orgName: organizations.name,
          orgSlug: organizations.slug,
        })
        .from(jobs)
        .innerJoin(organizations, eq(organizations.id, jobs.organizationId))
        .where(
          and(
            eq(jobs.id, invite.jobId),
            eq(jobs.organizationId, invite.organizationId),
            activeJobWhere(now)
          )
        )
        .limit(1);

      if (!activeJob) {
        throw new TalentPoolServiceError(
          "Tin tuyển dụng này hiện không còn mở nhận hồ sơ.",
          409,
          "JOB_NO_LONGER_ACTIVE"
        );
      }

      const [existingActiveApp] = await tx
        .select({ id: applications.id })
        .from(applications)
        .where(
          and(
            eq(applications.jobId, invite.jobId),
            eq(applications.candidateUserId, userId),
            eq(applications.lifecycleState, "active")
          )
        )
        .limit(1);

      if (existingActiveApp) {
        throw new TalentPoolServiceError(
          "Bạn đã có đơn ứng tuyển đang xử lý cho vị trí này.",
          409,
          "ALREADY_APPLIED"
        );
      }

      const [cvRow] = await tx
        .select({
          id: candidateCvs.id,
          originalFilename: candidateCvs.originalFilename,
          sha256Hash: candidateCvs.sha256Hash,
          extractedText: candidateCvs.extractedText,
        })
        .from(candidateCvs)
        .where(and(eq(candidateCvs.id, data.cvId), eq(candidateCvs.candidateUserId, userId)))
        .limit(1);

      if (!cvRow) {
        throw new TalentPoolServiceError(
          "Không tìm thấy CV đã chọn trong Kho CV của bạn.",
          404,
          "CV_NOT_FOUND"
        );
      }

      const [appliedStage] = await tx
        .select({ id: jobPipelineStages.id })
        .from(jobPipelineStages)
        .where(
          and(
            eq(jobPipelineStages.jobId, invite.jobId),
            eq(jobPipelineStages.stageType, "applied")
          )
        )
        .orderBy(asc(jobPipelineStages.sortOrder))
        .limit(1);

      const [application] = await tx
        .insert(applications)
        .values({
          jobId: invite.jobId,
          organizationId: invite.organizationId,
          candidateUserId: userId,
          source: "talent_invite",
          currentStageId: appliedStage?.id ?? null,
          lifecycleState: "active",
          cvSourceId: cvRow.id,
          cvVersionNo: 1,
          cvSnapshotStorageKey: snapshotKey,
          cvSnapshotFilename: cvRow.originalFilename,
          cvSnapshotSha256: cvRow.sha256Hash,
          cvExtractedTextSnapshot: cvRow.extractedText,
          coverLetter: data.coverLetter ?? null,
          screeningAnswersJson: null,
          knockoutFailed: false,
          cvRetentionConsent: data.cvRetentionConsent,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: applications.id });

      if (!application) {
        throw new Error("Failed to insert applications row on talent invite accept");
      }

      await tx
        .update(talentInvites)
        .set({
          status: "accepted",
          respondedAt: now,
          resultingApplicationId: application.id,
        })
        .where(eq(talentInvites.id, invite.id));

      await tx.insert(applicationEvents).values({
        applicationId: application.id,
        eventType: "application_submitted",
        visibility: "candidate_visible",
        actorUserId: userId,
        payloadJson: {
          source: "talent_invite",
          talentInviteId: invite.id,
          cvVersionNo: 1,
          cvFilename: cvRow.originalFilename,
        },
        createdAt: now,
      });

      const consentEntries: Array<{
        userId: string;
        consentType: DataConsentType;
        targetEntityId: string;
        policyVersion: string;
        granted: boolean;
        ipHash: string | null;
        userAgent: string | null;
        createdAt: Date;
      }> = [
        {
          userId,
          consentType: "talent_invite_accept",
          targetEntityId: invite.id,
          policyVersion: PDPL_POLICY_VERSION,
          granted: true,
          ipHash: consentMeta.ipHash,
          userAgent: consentMeta.userAgent,
          createdAt: now,
        },
        {
          userId,
          consentType: "application_cv_processing",
          targetEntityId: application.id,
          policyVersion: PDPL_POLICY_VERSION,
          granted: true,
          ipHash: consentMeta.ipHash,
          userAgent: consentMeta.userAgent,
          createdAt: now,
        },
      ];

      if (data.cvRetentionConsent) {
        consentEntries.push({
          userId,
          consentType: "rejected_cv_retention",
          targetEntityId: application.id,
          policyVersion: PDPL_POLICY_VERSION,
          granted: true,
          ipHash: consentMeta.ipHash,
          userAgent: consentMeta.userAgent,
          createdAt: now,
        });
      }

      await tx.insert(dataConsentLogs).values(consentEntries);

      const [candidateUser] = await tx
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      const candidateName = candidateUser?.name ?? "Ứng viên";
      let emailPayload: {
        to: string;
        recruiterName: string;
        candidateName: string;
        orgName: string;
        jobTitle: string;
      } | null = null;

      if (invite.invitedByUserId) {
        const [inviter] = await tx
          .select({ id: users.id, name: users.name, email: users.email, deletedAt: users.deletedAt })
          .from(users)
          .where(and(eq(users.id, invite.invitedByUserId), isNull(users.deletedAt)))
          .limit(1);

        if (inviter) {
          await tx.insert(notifications).values({
            userId: inviter.id,
            type: "talent_invite_accepted",
            title: `${candidateName} đã chấp nhận lời mời ứng tuyển`,
            bodyPlain: `Ứng viên đã đồng ý vị trí ${activeJob.title} và gửi kèm CV chính thức.`,
            actionUrl: `/workspace/${activeJob.orgSlug}/talent`,
            payloadJson: {
              inviteId: invite.id,
              applicationId: application.id,
              jobId: activeJob.id,
            },
            createdAt: now,
          });

          emailPayload = {
            to: inviter.email,
            recruiterName: inviter.name,
            candidateName,
            orgName: activeJob.orgName,
            jobTitle: activeJob.title,
          };
        }
      }

      return {
        outcome: "accepted",
        inviteId: invite.id,
        applicationId: application.id,
        orgSlug: activeJob.orgSlug,
        respondedAt: now,
        emailPayload,
      };
    });
  } catch (error) {
    if (snapshotKey) {
      await cleanupSnapshotQuietly(snapshotKey);
    }
    if (getPgErrorCode(error) === "23505") {
      throw new TalentPoolServiceError(
        "Bạn đã có đơn ứng tuyển đang xử lý cho vị trí này.",
        409,
        "ALREADY_APPLIED"
      );
    }
    throw error;
  }

  if (txResult.outcome === "expired") {
    if (snapshotKey) {
      await cleanupSnapshotQuietly(snapshotKey);
    }
    throw new TalentPoolServiceError("Lời mời này đã hết hạn.", 409, "INVITE_EXPIRED");
  }

  if (txResult.emailPayload) {
    const appUrl = getServerEnv().APP_URL.replace(/\/+$/, "");
    const rendered = renderTalentInviteAcceptedEmail({
      recruiterName: txResult.emailPayload.recruiterName,
      candidateName: txResult.emailPayload.candidateName,
      orgName: txResult.emailPayload.orgName,
      jobTitle: txResult.emailPayload.jobTitle,
      workspaceUrl: `${appUrl}/workspace/${txResult.orgSlug}/talent`,
    });

    // Always await transactional email on Vercel Serverless
    await sendEmail({
      to: txResult.emailPayload.to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });
  }

  return {
    inviteId: txResult.inviteId,
    applicationId: txResult.applicationId,
    orgSlug: txResult.orgSlug,
    status: "accepted",
    respondedAt: txResult.respondedAt,
  };
}

/**
 * Candidate declines a `pending` Opt-In Talent Pool invite (triggers 30-day cooldown for the org).
 */
export async function declineTalentInvite(
  userId: string,
  inviteId: string,
  options: TalentPoolServiceOptions = {}
): Promise<DeclineTalentInviteResult> {
  const parsed = declineTalentInviteSchema.safeParse({ inviteId });
  if (!parsed.success) {
    throw new TalentPoolServiceError(
      parsed.error.issues[0]?.message ?? "Mã lời mời không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }

  const now = options.now ?? new Date();

  const txResult = await db.transaction(async (tx) => {
    const [invite] = await tx
      .select({
        id: talentInvites.id,
        status: talentInvites.status,
        expiresAt: talentInvites.expiresAt,
      })
      .from(talentInvites)
      .where(
        and(
          eq(talentInvites.id, parsed.data.inviteId),
          eq(talentInvites.candidateUserId, userId)
        )
      )
      .for("update");

    if (!invite) {
      throw new TalentPoolServiceError("Không tìm thấy lời mời ứng tuyển.", 404, "INVITE_NOT_FOUND");
    }

    if (invite.status !== "pending") {
      throw new TalentPoolServiceError(
        "Lời mời này không còn ở trạng thái chờ phản hồi.",
        409,
        "INVITE_NOT_PENDING"
      );
    }

    if (invite.expiresAt <= now) {
      await tx
        .update(talentInvites)
        .set({ status: "expired" })
        .where(eq(talentInvites.id, invite.id));
      return { outcome: "expired" as const };
    }

    await tx
      .update(talentInvites)
      .set({
        status: "declined",
        respondedAt: now,
      })
      .where(eq(talentInvites.id, invite.id));

    return {
      outcome: "declined" as const,
      inviteId: invite.id,
      respondedAt: now,
    };
  });

  if (txResult.outcome === "expired") {
    throw new TalentPoolServiceError("Lời mời này đã hết hạn.", 409, "INVITE_EXPIRED");
  }

  return {
    inviteId: txResult.inviteId,
    status: "declined",
    respondedAt: txResult.respondedAt,
  };
}
