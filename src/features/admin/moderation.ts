import { and, asc, count, desc, eq, gt, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  aiAnalysisCache,
  auditLogs,
  jobs,
  jobScreeningQuestions,
  members,
  notifications,
  organizations,
  reportsFeedbacks,
  users,
  type JobStatus,
  type OrgRole,
  type OrgVerificationStatus,
  type ReportFeedbackType,
} from "@/db/schema";
import type { AdminAuditContext } from "@/features/admin/ops-service";
import {
  evaluateJobForScam,
  runDeterministicScamScan,
  type GeminiScamClient,
  type ScamEvaluationResult,
} from "@/features/ai/scam-moderation";
import { scanTextAgainstDynamicRules } from "@/features/moderation/filter-rules-service";
import { notifyCompanyFollowersOfNewJob } from "@/features/notifications/job-events";
import { refreshSkillJobCountsForJobs } from "@/features/trust-metrics/service";
import {
  renderJobModerationEmail,
  renderOrgModerationEmail,
  type RenderedEmail,
} from "@/lib/email-templates";
import { logger } from "@/lib/logger";
import { sendEmail } from "@/lib/mail";
import { stripHtmlToPlainText } from "@/lib/sanitize-html";

export type ModerationTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type ModerationResult<T extends object = object> =
  | ({ ok: true } & T)
  | { ok: false; error: string; code?: string };

export interface ReactivateOrgJobsResult {
  reactivatedJobIds: string[];
  routedToModerationJobIds: string[];
}

interface NotificationSpec {
  type: string;
  title: string;
  bodyPlain: string;
  actionUrl: string;
  payloadJson?: Record<string, unknown>;
}

interface EmailRecipient {
  userId: string;
  email: string;
  name: string;
}

const DEFAULT_ORG_NOTIFICATION_ROLES: readonly OrgRole[] = ["owner", "company_admin"];
const ALL_ORG_MEMBER_ROLES: readonly OrgRole[] = [
  "owner",
  "company_admin",
  "recruiter",
  "hiring_manager",
];

/**
 * Q2 = A Auto-Close Scope: ONLY auto-resolve open/in_review scam/spam reports
 * when a job is rejected/hidden or an organization is suspended.
 * NEVER auto-close `bug_report`, `feature_feedback`, `wrong_company_location`,
 * `review_violation`, or `abuse_message`.
 */
const AUTO_CLOSE_JOB_ORG_REPORT_TYPES: readonly ReportFeedbackType[] = [
  "scam_job",
  "spam_company",
];

async function autoResolveOpenJobReports(params: {
  tx: ModerationTx;
  jobId: string;
  actorUserId: string;
  actionVerb: string;
  reason: string;
  now: Date;
}): Promise<string[]> {
  const resolved = await params.tx
    .update(reportsFeedbacks)
    .set({
      status: "resolved",
      resolvedByUserId: params.actorUserId,
      resolvedAt: params.now,
      resolutionNotePlain: `Tự động đóng khi quản trị viên ${params.actionVerb} tin tuyển dụng: ${params.reason}`,
    })
    .where(
      and(
        eq(reportsFeedbacks.targetType, "job"),
        eq(reportsFeedbacks.targetId, params.jobId),
        inArray(reportsFeedbacks.status, ["open", "in_review"]),
        inArray(reportsFeedbacks.type, [...AUTO_CLOSE_JOB_ORG_REPORT_TYPES])
      )
    )
    .returning({ id: reportsFeedbacks.id });

  return resolved.map((row) => row.id);
}

async function autoResolveOpenOrgAndJobReports(params: {
  tx: ModerationTx;
  organizationId: string;
  actorUserId: string;
  reason: string;
  now: Date;
}): Promise<string[]> {
  // Strictly sequential on `tx` (PM-011)
  const orgJobRows = await params.tx
    .select({ id: jobs.id })
    .from(jobs)
    .where(eq(jobs.organizationId, params.organizationId));
  const orgJobIds = orgJobRows.map((row) => row.id);

  const targetPredicate =
    orgJobIds.length > 0
      ? or(
          and(
            eq(reportsFeedbacks.targetType, "organization"),
            eq(reportsFeedbacks.targetId, params.organizationId)
          ),
          and(
            eq(reportsFeedbacks.targetType, "job"),
            inArray(reportsFeedbacks.targetId, orgJobIds)
          )
        )
      : and(
          eq(reportsFeedbacks.targetType, "organization"),
          eq(reportsFeedbacks.targetId, params.organizationId)
        );

  const resolved = await params.tx
    .update(reportsFeedbacks)
    .set({
      status: "resolved",
      resolvedByUserId: params.actorUserId,
      resolvedAt: params.now,
      resolutionNotePlain: `Tự động đóng khi quản trị viên tạm khóa doanh nghiệp: ${params.reason}`,
    })
    .where(
      and(
        targetPredicate,
        inArray(reportsFeedbacks.status, ["open", "in_review"]),
        inArray(reportsFeedbacks.type, [...AUTO_CLOSE_JOB_ORG_REPORT_TYPES])
      )
    )
    .returning({ id: reportsFeedbacks.id });

  return resolved.map((row) => row.id);
}

/**
 * Inserts plain-text in-app notifications and collects active member emails inside `tx`.
 * Runs strictly sequentially on `tx` (PM-011) so post-commit email delivery never holds DB locks.
 */
async function collectAndNotifyOrgRecipients(
  tx: ModerationTx,
  organizationId: string,
  spec: NotificationSpec,
  options: {
    roles?: readonly OrgRole[];
    extraUserIds?: readonly (string | null | undefined)[];
  } = {}
): Promise<EmailRecipient[]> {
  const roles = options.roles ?? DEFAULT_ORG_NOTIFICATION_ROLES;
  const memberRows = await tx
    .select({
      userId: members.userId,
      email: users.email,
      name: users.name,
    })
    .from(members)
    .innerJoin(users, eq(users.id, members.userId))
    .where(
      and(
        eq(members.organizationId, organizationId),
        inArray(members.role, [...roles]),
        isNull(users.deletedAt)
      )
    );

  const recipientsById = new Map<string, EmailRecipient>();
  for (const row of memberRows) {
    recipientsById.set(row.userId, {
      userId: row.userId,
      email: row.email,
      name: row.name,
    });
  }

  const missingExtraIds = Array.from(
    new Set(
      (options.extraUserIds ?? []).filter(
        (id): id is string => typeof id === "string" && id.length > 0 && !recipientsById.has(id)
      )
    )
  );

  if (missingExtraIds.length > 0) {
    const extraUsers = await tx
      .select({
        userId: users.id,
        email: users.email,
        name: users.name,
      })
      .from(users)
      .where(and(inArray(users.id, missingExtraIds), isNull(users.deletedAt)));

    for (const extraUser of extraUsers) {
      recipientsById.set(extraUser.userId, extraUser);
    }
  }

  if (recipientsById.size === 0) {
    return [];
  }

  // Notifications store plain text (HTML escaping happens once at template/UI layer).
  await tx.insert(notifications).values(
    Array.from(recipientsById.keys()).map((userId) => ({
      userId,
      type: spec.type,
      title: spec.title,
      bodyPlain: spec.bodyPlain,
      actionUrl: spec.actionUrl,
      payloadJson: spec.payloadJson ?? null,
    }))
  );

  return Array.from(recipientsById.values());
}

/**
 * Dispatches transactional moderation emails AFTER DB transaction commit.
 * Uses `await Promise.allSettled` so Vercel Serverless never drops pending HTTP I/O
 * and transient Resend errors never roll back or fail a committed moderation decision.
 */
async function sendModerationEmailsBestEffort(
  recipients: readonly EmailRecipient[],
  buildEmail: (recipient: EmailRecipient) => RenderedEmail,
  context: { action: string; targetId: string }
): Promise<void> {
  const seenEmails = new Set<string>();
  const uniqueRecipients: EmailRecipient[] = [];

  for (const recipient of recipients) {
    const normalized = recipient.email.trim().toLowerCase();
    if (normalized && !seenEmails.has(normalized)) {
      seenEmails.add(normalized);
      uniqueRecipients.push(recipient);
    }
  }

  if (uniqueRecipients.length === 0) {
    return;
  }

  const settled = await Promise.allSettled(
    uniqueRecipients.map((recipient) => {
      const rendered = buildEmail(recipient);
      return sendEmail({
        to: recipient.email,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      });
    })
  );

  for (const [index, outcome] of settled.entries()) {
    if (outcome.status === "rejected") {
      logger.warn(
        {
          err: outcome.reason,
          action: context.action,
          targetId: context.targetId,
          recipientUserId: uniqueRecipients[index]?.userId,
        },
        "Failed to deliver moderation email notification"
      );
    }
  }
}

async function countActiveOrgJobSlots(
  tx: ModerationTx,
  organizationId: string,
  now: Date,
  excludeJobId?: string
): Promise<number> {
  const conditions = [
    eq(jobs.organizationId, organizationId),
    inArray(jobs.status, ["published", "pending_moderation"]),
    isNull(jobs.deletedAt),
    lt(jobs.hiredCount, jobs.headcount),
    or(isNull(jobs.deadlineAt), gt(jobs.deadlineAt, now)),
  ];

  if (excludeJobId) {
    conditions.push(ne(jobs.id, excludeJobId));
  }

  const [row] = await tx
    .select({ value: count() })
    .from(jobs)
    .where(and(...conditions));

  return Number(row?.value ?? 0);
}

async function listPublishedOrgJobIds(tx: ModerationTx, organizationId: string): Promise<string[]> {
  const rows = await tx
    .select({ id: jobs.id })
    .from(jobs)
    .where(
      and(
        eq(jobs.organizationId, organizationId),
        eq(jobs.status, "published"),
        isNull(jobs.deletedAt)
      )
    );
  return rows.map((row) => row.id);
}

/**
 * Locks currently published jobs of an org in deterministic `ORDER BY id ASC FOR UPDATE` order
 * (after the parent `organizations` row is already locked) and pauses them as admin-paused.
 * Existing employer-paused jobs keep `pausedByEmployer = true`.
 */
async function pausePublishedOrgJobs(
  tx: ModerationTx,
  organizationId: string,
  reason: string,
  now: Date
): Promise<string[]> {
  const lockedPublished = await tx
    .select({ id: jobs.id })
    .from(jobs)
    .where(
      and(
        eq(jobs.organizationId, organizationId),
        eq(jobs.status, "published"),
        isNull(jobs.deletedAt)
      )
    )
    .orderBy(asc(jobs.id))
    .for("update");

  if (lockedPublished.length === 0) {
    return [];
  }

  const targetIds = lockedPublished.map((row) => row.id);
  const pausedRows = await tx
    .update(jobs)
    .set({
      status: "paused",
      pausedByEmployer: false,
      moderationReason: reason,
      updatedAt: now,
    })
    .where(inArray(jobs.id, targetIds))
    .returning({ id: jobs.id });

  return pausedRows.map((row) => row.id);
}

async function evaluateReactivationScamNeed(
  tx: ModerationTx,
  job: {
    id: string;
    title: string;
    descriptionHtml: string;
    benefits: string[];
    contentHash: string | null;
  }
): Promise<{ requiresModeration: boolean; reason: string | null }> {
  const questionRows = await tx
    .select({ questionText: jobScreeningQuestions.questionText })
    .from(jobScreeningQuestions)
    .where(eq(jobScreeningQuestions.jobId, job.id))
    .orderBy(asc(jobScreeningQuestions.sortOrder));

  const descriptionPlain = stripHtmlToPlainText(job.descriptionHtml);
  const screeningQuestions = questionRows.map((row) => row.questionText);
  const deterministic = runDeterministicScamScan({
    title: job.title,
    descriptionPlain,
    benefits: job.benefits,
    screeningQuestions,
  });

  if (deterministic.riskLevel === "high") {
    return {
      requiresModeration: true,
      reason: `Phát hiện từ khóa rủi ro lừa đảo (${deterministic.matchedRules.join(", ")}); tin được chuyển sang hàng đợi kiểm duyệt.`,
    };
  }

  const combinedText = [
    job.title,
    descriptionPlain,
    ...job.benefits,
    ...screeningQuestions,
  ]
    .filter((segment) => Boolean(segment && segment.trim().length > 0))
    .join(" ");

  const dynamicScan = await scanTextAgainstDynamicRules(combinedText);
  if (dynamicScan.matches.length > 0) {
    return {
      requiresModeration: true,
      reason:
        dynamicScan.reasons.join(" ") ||
        "Nội dung tin tuyển dụng khớp quy tắc bộ lọc kiểm duyệt động; tin được chuyển sang hàng đợi kiểm duyệt.",
    };
  }

  if (job.contentHash) {
    const [latestScan] = await tx
      .select({
        jobContentHash: aiAnalysisCache.jobContentHash,
        resultJson: aiAnalysisCache.resultJson,
      })
      .from(aiAnalysisCache)
      .where(
        and(
          eq(aiAnalysisCache.analysisType, "scam_moderation"),
          eq(aiAnalysisCache.jobId, job.id)
        )
      )
      .orderBy(desc(aiAnalysisCache.createdAt))
      .limit(1);

    const decision = latestScan?.resultJson?.decision;
    if (
      !latestScan ||
      latestScan.jobContentHash !== job.contentHash ||
      decision !== "allow"
    ) {
      return {
        requiresModeration: true,
        reason:
          "Nội dung tin tuyển dụng đã thay đổi hoặc chưa có kết quả quét an toàn cho phiên bản hiện tại; cần quản trị viên kiểm duyệt lại.",
      };
    }
  }

  return { requiresModeration: false, reason: null };
}

/**
 * Employer Reactivation Safety + Quota & Scam Guard (Spec 5.1, AGENTS.md, v2.8.2 P0-02/P1-01/P1-06):
 * Reactivates ONLY admin-paused jobs that are still open for hiring, strictly capped by
 * `Math.max(0, freeActiveJobLimit - currentActiveCount)` ordered by `publishedAt DESC NULLS LAST, id ASC`.
 * NEVER reactivates jobs where:
 *  1) paused_by_employer = true
 *  2) hired_count >= headcount
 *  3) deadline_at IS NOT NULL AND deadline_at <= now
 * Jobs whose `contentHash` drifted (or were never scanned when `contentHash` is present)
 * or match deterministic scam rules are routed to `pending_moderation` instead of auto-publishing.
 *
 * Caller MUST hold `organizations FOR UPDATE` lock before calling this helper.
 */
export async function reactivateEligibleOrgJobs(
  tx: ModerationTx,
  organizationId: string,
  freeActiveJobLimit: number,
  now: Date = new Date()
): Promise<ReactivateOrgJobsResult> {
  const currentActiveCount = await countActiveOrgJobSlots(tx, organizationId, now);
  const availableSlots = Math.max(0, freeActiveJobLimit - currentActiveCount);

  if (availableSlots === 0) {
    return {
      reactivatedJobIds: [],
      routedToModerationJobIds: [],
    };
  }

  const candidateRows = await tx
    .select({ id: jobs.id })
    .from(jobs)
    .where(
      and(
        eq(jobs.organizationId, organizationId),
        eq(jobs.status, "paused"),
        isNull(jobs.deletedAt),
        eq(jobs.pausedByEmployer, false),
        lt(jobs.hiredCount, jobs.headcount),
        or(isNull(jobs.deadlineAt), gt(jobs.deadlineAt, now))
      )
    )
    .orderBy(sql`${jobs.publishedAt} DESC NULLS LAST`, asc(jobs.id))
    .limit(availableSlots);

  if (candidateRows.length === 0) {
    return {
      reactivatedJobIds: [],
      routedToModerationJobIds: [],
    };
  }

  const candidateIds = candidateRows.map((row) => row.id);

  // Lock selected jobs strictly in deterministic `ORDER BY id ASC FOR UPDATE` order (zero deadlock).
  const lockedJobs = await tx
    .select({
      id: jobs.id,
      title: jobs.title,
      descriptionHtml: jobs.descriptionHtml,
      benefits: jobs.benefits,
      status: jobs.status,
      pausedByEmployer: jobs.pausedByEmployer,
      hiredCount: jobs.hiredCount,
      headcount: jobs.headcount,
      deadlineAt: jobs.deadlineAt,
      publishedAt: jobs.publishedAt,
      firstPublishedAt: jobs.firstPublishedAt,
      contentHash: jobs.contentHash,
      deletedAt: jobs.deletedAt,
    })
    .from(jobs)
    .where(inArray(jobs.id, candidateIds))
    .orderBy(asc(jobs.id))
    .for("update");

  const lockedById = new Map(lockedJobs.map((row) => [row.id, row]));
  const reactivatedJobIds: string[] = [];
  const routedToModerationJobIds: string[] = [];

  // Process strictly sequentially (PM-011: zero Promise.all on tx).
  for (const candidateId of candidateIds) {
    const job = lockedById.get(candidateId);
    if (
      !job ||
      job.deletedAt !== null ||
      job.status !== "paused" ||
      job.pausedByEmployer ||
      job.hiredCount >= job.headcount ||
      (job.deadlineAt !== null && job.deadlineAt <= now)
    ) {
      continue;
    }

    const scamCheck = await evaluateReactivationScamNeed(tx, job);
    if (scamCheck.requiresModeration) {
      await tx
        .update(jobs)
        .set({
          status: "pending_moderation",
          pausedByEmployer: false,
          moderationReason: scamCheck.reason,
          updatedAt: now,
        })
        .where(eq(jobs.id, job.id));
      routedToModerationJobIds.push(job.id);
    } else {
      await tx
        .update(jobs)
        .set({
          status: "published",
          pausedByEmployer: false,
          moderationReason: null,
          publishedAt: job.publishedAt ?? now,
          firstPublishedAt: job.firstPublishedAt ?? now,
          updatedAt: now,
        })
        .where(eq(jobs.id, job.id));
      reactivatedJobIds.push(job.id);
    }
  }

  return {
    reactivatedJobIds,
    routedToModerationJobIds,
  };
}

export async function approveOrganization(
  params: {
    actorUserId: string;
    organizationId: string;
    note?: string;
    now?: Date;
  } & AdminAuditContext
): Promise<
  ModerationResult<{
    organizationId: string;
    orgSlug: string;
    verificationStatus: OrgVerificationStatus;
    reactivatedJobIds: string[];
  }>
> {
  const now = params.now ?? new Date();

  const txOutcome = await db.transaction(async (tx) => {
    const [org] = await tx
      .select({
        id: organizations.id,
        name: organizations.name,
        slug: organizations.slug,
        verificationStatus: organizations.verificationStatus,
        freeActiveJobLimit: organizations.freeActiveJobLimit,
        bannedAt: organizations.bannedAt,
        deletedAt: organizations.deletedAt,
      })
      .from(organizations)
      .where(eq(organizations.id, params.organizationId))
      .for("update");

    if (!org || org.deletedAt !== null) {
      return {
        ok: false as const,
        code: "NOT_FOUND",
        error: "Không tìm thấy doanh nghiệp.",
      };
    }

    if (org.bannedAt !== null || org.verificationStatus === "suspended") {
      return {
        ok: false as const,
        code: "ORG_SUSPENDED",
        error: "Doanh nghiệp đang bị tạm khóa. Vui lòng dùng thao tác mở khóa (Unban).",
      };
    }

    await tx
      .update(organizations)
      .set({
        verificationStatus: "verified",
        verifiedAt: now,
        verifiedByUserId: params.actorUserId,
        banReason: null,
        updatedAt: now,
      })
      .where(eq(organizations.id, org.id));

    const { reactivatedJobIds, routedToModerationJobIds } = await reactivateEligibleOrgJobs(
      tx,
      org.id,
      org.freeActiveJobLimit,
      now
    );

    const allPublishedJobIds = await listPublishedOrgJobIds(tx, org.id);
    const affectedJobIds = Array.from(new Set([...reactivatedJobIds, ...allPublishedJobIds]));
    await refreshSkillJobCountsForJobs(tx, affectedJobIds, now);

    await tx.insert(auditLogs).values({
      actorUserId: params.actorUserId,
      organizationId: org.id,
      action: "admin.organization.approved",
      targetType: "organization",
      targetId: org.id,
      ipHash: params.ipHash ?? null,
      userAgent: params.userAgent ?? null,
      metadataJson: {
        previousStatus: org.verificationStatus,
        note: params.note ?? null,
        reactivatedJobIds,
        routedToModerationJobIds,
      },
    });

    const actionUrl = `/workspace/${org.slug}/settings`;
    const recipients = await collectAndNotifyOrgRecipients(tx, org.id, {
      type: "organization_verified",
      title: "Doanh nghiệp đã được xác thực",
      bodyPlain: `Hồ sơ doanh nghiệp ${org.name} đã được quản trị viên phê duyệt và xác thực.`,
      actionUrl,
      payloadJson: { organizationId: org.id },
    });

    return {
      ok: true as const,
      organizationId: org.id,
      orgName: org.name,
      orgSlug: org.slug,
      verificationStatus: "verified" as const,
      reactivatedJobIds,
      actionUrl,
      recipients,
    };
  });

  if (!txOutcome.ok) {
    return txOutcome;
  }

  await sendModerationEmailsBestEffort(
    txOutcome.recipients,
    (recipient) =>
      renderOrgModerationEmail({
        recipientName: recipient.name,
        orgName: txOutcome.orgName,
        decision: "approved",
        actionUrl: txOutcome.actionUrl,
        reactivatedCount: txOutcome.reactivatedJobIds.length,
      }),
    { action: "admin.organization.approved", targetId: txOutcome.organizationId }
  );

  return {
    ok: true,
    organizationId: txOutcome.organizationId,
    orgSlug: txOutcome.orgSlug,
    verificationStatus: txOutcome.verificationStatus,
    reactivatedJobIds: txOutcome.reactivatedJobIds,
  };
}

export async function rejectOrganization(
  params: {
    actorUserId: string;
    organizationId: string;
    reason: string;
    now?: Date;
  } & AdminAuditContext
): Promise<
  ModerationResult<{
    organizationId: string;
    orgSlug: string;
    verificationStatus: OrgVerificationStatus;
  }>
> {
  const now = params.now ?? new Date();

  const txOutcome = await db.transaction(async (tx) => {
    const [org] = await tx
      .select({
        id: organizations.id,
        name: organizations.name,
        slug: organizations.slug,
        verificationStatus: organizations.verificationStatus,
        bannedAt: organizations.bannedAt,
        deletedAt: organizations.deletedAt,
      })
      .from(organizations)
      .where(eq(organizations.id, params.organizationId))
      .for("update");

    if (!org || org.deletedAt !== null) {
      return {
        ok: false as const,
        code: "NOT_FOUND",
        error: "Không tìm thấy doanh nghiệp.",
      };
    }

    if (org.bannedAt !== null || org.verificationStatus === "suspended") {
      return {
        ok: false as const,
        code: "ORG_SUSPENDED",
        error: "Doanh nghiệp đang bị tạm khóa. Không thể chuyển sang trạng thái từ chối.",
      };
    }

    await tx
      .update(organizations)
      .set({
        verificationStatus: "rejected",
        banReason: params.reason,
        updatedAt: now,
      })
      .where(eq(organizations.id, org.id));

    let pausedJobIds: string[] = [];
    if (org.verificationStatus === "verified") {
      pausedJobIds = await pausePublishedOrgJobs(tx, org.id, params.reason, now);
      await refreshSkillJobCountsForJobs(tx, pausedJobIds, now);
    }

    await tx.insert(auditLogs).values({
      actorUserId: params.actorUserId,
      organizationId: org.id,
      action: "admin.organization.rejected",
      targetType: "organization",
      targetId: org.id,
      ipHash: params.ipHash ?? null,
      userAgent: params.userAgent ?? null,
      metadataJson: {
        previousStatus: org.verificationStatus,
        reason: params.reason,
        pausedJobIds,
      },
    });

    const actionUrl = `/workspace/${org.slug}/settings`;
    const recipients = await collectAndNotifyOrgRecipients(tx, org.id, {
      type: "organization_rejected",
      title: "Yêu cầu xác thực doanh nghiệp cần bổ sung",
      bodyPlain: `Hồ sơ doanh nghiệp ${org.name} chưa được duyệt. Lý do: ${params.reason}`,
      actionUrl,
      payloadJson: { organizationId: org.id, reason: params.reason, pausedJobIds },
    });

    return {
      ok: true as const,
      organizationId: org.id,
      orgName: org.name,
      orgSlug: org.slug,
      verificationStatus: "rejected" as const,
      actionUrl,
      recipients,
    };
  });

  if (!txOutcome.ok) {
    return txOutcome;
  }

  await sendModerationEmailsBestEffort(
    txOutcome.recipients,
    (recipient) =>
      renderOrgModerationEmail({
        recipientName: recipient.name,
        orgName: txOutcome.orgName,
        decision: "rejected",
        reasonOrSummary: params.reason,
        actionUrl: txOutcome.actionUrl,
      }),
    { action: "admin.organization.rejected", targetId: txOutcome.organizationId }
  );

  return {
    ok: true,
    organizationId: txOutcome.organizationId,
    orgSlug: txOutcome.orgSlug,
    verificationStatus: txOutcome.verificationStatus,
  };
}

export async function suspendOrganization(
  params: {
    actorUserId: string;
    organizationId: string;
    reason: string;
    now?: Date;
  } & AdminAuditContext
): Promise<
  ModerationResult<{
    organizationId: string;
    orgSlug: string;
    verificationStatus: OrgVerificationStatus;
    pausedJobIds: string[];
  }>
> {
  const now = params.now ?? new Date();

  const txOutcome = await db.transaction(async (tx) => {
    const [org] = await tx
      .select({
        id: organizations.id,
        name: organizations.name,
        slug: organizations.slug,
        verificationStatus: organizations.verificationStatus,
        deletedAt: organizations.deletedAt,
      })
      .from(organizations)
      .where(eq(organizations.id, params.organizationId))
      .for("update");

    if (!org || org.deletedAt !== null) {
      return {
        ok: false as const,
        code: "NOT_FOUND",
        error: "Không tìm thấy doanh nghiệp.",
      };
    }

    await tx
      .update(organizations)
      .set({
        verificationStatus: "suspended",
        bannedAt: now,
        banReason: params.reason,
        updatedAt: now,
      })
      .where(eq(organizations.id, org.id));

    const pausedJobIds = await pausePublishedOrgJobs(tx, org.id, params.reason, now);
    await refreshSkillJobCountsForJobs(tx, pausedJobIds, now);

    const autoResolvedReportIds = await autoResolveOpenOrgAndJobReports({
      tx,
      organizationId: org.id,
      actorUserId: params.actorUserId,
      reason: params.reason,
      now,
    });

    await tx.insert(auditLogs).values({
      actorUserId: params.actorUserId,
      organizationId: org.id,
      action: "admin.organization.suspended",
      targetType: "organization",
      targetId: org.id,
      ipHash: params.ipHash ?? null,
      userAgent: params.userAgent ?? null,
      metadataJson: {
        previousStatus: org.verificationStatus,
        reason: params.reason,
        pausedJobIds,
        autoResolvedReportIds,
      },
    });

    const actionUrl = "/workspace";
    const recipients = await collectAndNotifyOrgRecipients(
      tx,
      org.id,
      {
        type: "organization_suspended",
        title: "Doanh nghiệp đã bị tạm khóa",
        bodyPlain: `Workspace ${org.name} đã bị tạm khóa. Lý do: ${params.reason}`,
        actionUrl,
        payloadJson: { organizationId: org.id, reason: params.reason, pausedJobIds },
      },
      { roles: ALL_ORG_MEMBER_ROLES }
    );

    return {
      ok: true as const,
      organizationId: org.id,
      orgName: org.name,
      orgSlug: org.slug,
      verificationStatus: "suspended" as const,
      pausedJobIds,
      actionUrl,
      recipients,
    };
  });

  if (!txOutcome.ok) {
    return txOutcome;
  }

  await sendModerationEmailsBestEffort(
    txOutcome.recipients,
    (recipient) =>
      renderOrgModerationEmail({
        recipientName: recipient.name,
        orgName: txOutcome.orgName,
        decision: "suspended",
        reasonOrSummary: params.reason,
        actionUrl: txOutcome.actionUrl,
      }),
    { action: "admin.organization.suspended", targetId: txOutcome.organizationId }
  );

  return {
    ok: true,
    organizationId: txOutcome.organizationId,
    orgSlug: txOutcome.orgSlug,
    verificationStatus: txOutcome.verificationStatus,
    pausedJobIds: txOutcome.pausedJobIds,
  };
}

export async function unbanOrganization(
  params: {
    actorUserId: string;
    organizationId: string;
    note?: string;
    now?: Date;
  } & AdminAuditContext
): Promise<
  ModerationResult<{
    organizationId: string;
    orgSlug: string;
    verificationStatus: OrgVerificationStatus;
    reactivatedJobIds: string[];
  }>
> {
  const now = params.now ?? new Date();

  const txOutcome = await db.transaction(async (tx) => {
    const [org] = await tx
      .select({
        id: organizations.id,
        name: organizations.name,
        slug: organizations.slug,
        verificationStatus: organizations.verificationStatus,
        verifiedAt: organizations.verifiedAt,
        verifiedByUserId: organizations.verifiedByUserId,
        freeActiveJobLimit: organizations.freeActiveJobLimit,
        deletedAt: organizations.deletedAt,
      })
      .from(organizations)
      .where(eq(organizations.id, params.organizationId))
      .for("update");

    if (!org || org.deletedAt !== null) {
      return {
        ok: false as const,
        code: "NOT_FOUND",
        error: "Không tìm thấy doanh nghiệp.",
      };
    }

    const restoredStatus: OrgVerificationStatus =
      org.verifiedAt !== null || org.verifiedByUserId !== null ? "verified" : "pending";

    await tx
      .update(organizations)
      .set({
        verificationStatus: restoredStatus,
        bannedAt: null,
        banReason: null,
        updatedAt: now,
      })
      .where(eq(organizations.id, org.id));

    // P0-02: NEVER reactivate jobs when restoredStatus is "pending" (unverified org).
    let reactivatedJobIds: string[] = [];
    let routedToModerationJobIds: string[] = [];
    if (restoredStatus === "verified") {
      const reactivation = await reactivateEligibleOrgJobs(
        tx,
        org.id,
        org.freeActiveJobLimit,
        now
      );
      reactivatedJobIds = reactivation.reactivatedJobIds;
      routedToModerationJobIds = reactivation.routedToModerationJobIds;

      const allPublishedJobIds = await listPublishedOrgJobIds(tx, org.id);
      const affectedJobIds = Array.from(new Set([...reactivatedJobIds, ...allPublishedJobIds]));
      await refreshSkillJobCountsForJobs(tx, affectedJobIds, now);
    }

    await tx.insert(auditLogs).values({
      actorUserId: params.actorUserId,
      organizationId: org.id,
      action: "admin.organization.unbanned",
      targetType: "organization",
      targetId: org.id,
      ipHash: params.ipHash ?? null,
      userAgent: params.userAgent ?? null,
      metadataJson: {
        previousStatus: org.verificationStatus,
        restoredStatus,
        note: params.note ?? null,
        reactivatedJobIds,
        routedToModerationJobIds,
      },
    });

    const actionUrl = `/workspace/${org.slug}/jobs`;
    const bodyPlain =
      restoredStatus === "verified"
        ? `Workspace ${org.name} đã được quản trị viên mở khóa (${reactivatedJobIds.length} tin đủ điều kiện được mở lại).`
        : `Workspace ${org.name} đã được quản trị viên mở khóa và chuyển về trạng thái chờ xác thực doanh nghiệp.`;

    const recipients = await collectAndNotifyOrgRecipients(tx, org.id, {
      type: "organization_unbanned",
      title: "Doanh nghiệp đã được mở khóa",
      bodyPlain,
      actionUrl,
      payloadJson: {
        organizationId: org.id,
        restoredStatus,
        reactivatedJobIds,
        routedToModerationJobIds,
      },
    });

    return {
      ok: true as const,
      organizationId: org.id,
      orgName: org.name,
      orgSlug: org.slug,
      verificationStatus: restoredStatus,
      reactivatedJobIds,
      actionUrl,
      recipients,
    };
  });

  if (!txOutcome.ok) {
    return txOutcome;
  }

  const emailSummary =
    txOutcome.verificationStatus === "verified"
      ? "Trạng thái xác thực doanh nghiệp đã được khôi phục."
      : "Workspace đã được mở khóa và đang ở trạng thái chờ xác thực doanh nghiệp trước khi hiển thị tin công khai.";

  await sendModerationEmailsBestEffort(
    txOutcome.recipients,
    (recipient) =>
      renderOrgModerationEmail({
        recipientName: recipient.name,
        orgName: txOutcome.orgName,
        decision: "unbanned",
        reasonOrSummary: emailSummary,
        actionUrl: txOutcome.actionUrl,
        reactivatedCount: txOutcome.reactivatedJobIds.length,
      }),
    { action: "admin.organization.unbanned", targetId: txOutcome.organizationId }
  );

  return {
    ok: true,
    organizationId: txOutcome.organizationId,
    orgSlug: txOutcome.orgSlug,
    verificationStatus: txOutcome.verificationStatus,
    reactivatedJobIds: txOutcome.reactivatedJobIds,
  };
}

function checkJobReactivationEligibility(
  job: {
    pausedByEmployer: boolean;
    hiredCount: number;
    headcount: number;
    deadlineAt: Date | null;
  },
  now: Date
): { ok: true } | { ok: false; code: string; error: string } {
  if (job.pausedByEmployer) {
    return {
      ok: false,
      code: "PAUSED_BY_EMPLOYER",
      error: "Không thể kích hoạt lại tin đã bị nhà tuyển dụng chủ động tạm dừng.",
    };
  }
  if (job.hiredCount >= job.headcount) {
    return {
      ok: false,
      code: "HEADCOUNT_FILLED",
      error: "Không thể kích hoạt lại tin đã tuyển đủ số lượng (hired_count >= headcount).",
    };
  }
  if (job.deadlineAt !== null && job.deadlineAt <= now) {
    return {
      ok: false,
      code: "DEADLINE_EXPIRED",
      error: "Không thể kích hoạt lại tin đã quá hạn nộp hồ sơ.",
    };
  }
  return { ok: true };
}

async function lookupJobOrganizationId(jobId: string): Promise<string | null> {
  const [row] = await db
    .select({ organizationId: jobs.organizationId })
    .from(jobs)
    .where(eq(jobs.id, jobId))
    .limit(1);
  return row?.organizationId ?? null;
}

export async function approveJobModeration(
  params: {
    actorUserId: string;
    jobId: string;
    note?: string;
    now?: Date;
  } & AdminAuditContext
): Promise<
  ModerationResult<{
    jobId: string;
    jobSlug: string;
    organizationId: string;
    orgSlug: string;
    status: JobStatus;
  }>
> {
  const now = params.now ?? new Date();
  const targetOrgId = await lookupJobOrganizationId(params.jobId);
  if (!targetOrgId) {
    return { ok: false, code: "NOT_FOUND", error: "Không tìm thấy tin tuyển dụng." };
  }

  const txOutcome = await db.transaction(async (tx) => {
    // Strict global lock order: organizations FOR UPDATE -> jobs FOR UPDATE (P2-02b)
    const [org] = await tx
      .select({
        id: organizations.id,
        name: organizations.name,
        slug: organizations.slug,
        verificationStatus: organizations.verificationStatus,
        freeActiveJobLimit: organizations.freeActiveJobLimit,
        bannedAt: organizations.bannedAt,
        deletedAt: organizations.deletedAt,
      })
      .from(organizations)
      .where(eq(organizations.id, targetOrgId))
      .for("update");

    const [row] = await tx
      .select({
        id: jobs.id,
        title: jobs.title,
        slug: jobs.slug,
        status: jobs.status,
        organizationId: jobs.organizationId,
        createdByUserId: jobs.createdByUserId,
        pausedByEmployer: jobs.pausedByEmployer,
        headcount: jobs.headcount,
        hiredCount: jobs.hiredCount,
        firstPublishedAt: jobs.firstPublishedAt,
        deadlineAt: jobs.deadlineAt,
        deletedAt: jobs.deletedAt,
      })
      .from(jobs)
      .where(and(eq(jobs.id, params.jobId), eq(jobs.organizationId, targetOrgId)))
      .for("update");

    if (!row || row.deletedAt !== null || !org || org.deletedAt !== null) {
      return {
        ok: false as const,
        code: "NOT_FOUND",
        error: "Không tìm thấy tin tuyển dụng.",
      };
    }

    if (org.bannedAt !== null || org.verificationStatus === "suspended") {
      return {
        ok: false as const,
        code: "ORG_SUSPENDED",
        error: "Không thể duyệt tin thuộc doanh nghiệp đang bị tạm khóa.",
      };
    }

    if (org.verificationStatus !== "verified") {
      return {
        ok: false as const,
        code: "ORG_NOT_VERIFIED",
        error: "Chỉ có thể phê duyệt tin tuyển dụng của doanh nghiệp đã được xác thực.",
      };
    }

    if (row.status !== "pending_moderation" && row.status !== "rejected_moderation") {
      return {
        ok: false as const,
        code: "INVALID_STATUS",
        error: "Chỉ có thể phê duyệt tin đang ở trạng thái chờ kiểm duyệt hoặc bị từ chối.",
      };
    }

    const eligibility = checkJobReactivationEligibility(row, now);
    if (!eligibility.ok) {
      return eligibility;
    }

    const otherActiveCount = await countActiveOrgJobSlots(tx, org.id, now, row.id);
    if (otherActiveCount >= org.freeActiveJobLimit) {
      return {
        ok: false as const,
        code: "ACTIVE_JOB_LIMIT_EXCEEDED",
        error: `Doanh nghiệp đã đạt giới hạn tối đa ${org.freeActiveJobLimit} tin tuyển dụng đang hoạt động.`,
      };
    }

    const wasFirstPublish = row.firstPublishedAt === null;

    await tx
      .update(jobs)
      .set({
        status: "published",
        pausedByEmployer: false,
        // Never leak internal Admin note into moderationReason; keep note only in auditLogs.
        moderationReason: null,
        publishedAt: now,
        firstPublishedAt: row.firstPublishedAt ?? now,
        updatedAt: now,
      })
      .where(eq(jobs.id, row.id));

    await refreshSkillJobCountsForJobs(tx, [row.id], now);

    await tx.insert(auditLogs).values({
      actorUserId: params.actorUserId,
      organizationId: row.organizationId,
      action: "admin.job.approved",
      targetType: "job",
      targetId: row.id,
      ipHash: params.ipHash ?? null,
      userAgent: params.userAgent ?? null,
      metadataJson: {
        previousStatus: row.status,
        note: params.note ?? null,
      },
    });

    const actionUrl = `/workspace/${org.slug}/jobs`;
    const recipients = await collectAndNotifyOrgRecipients(
      tx,
      row.organizationId,
      {
        type: "job_moderation_approved",
        title: "Tin tuyển dụng đã được duyệt",
        bodyPlain: `Tin tuyển dụng "${row.title}" đã được quản trị viên phê duyệt và xuất bản.`,
        actionUrl,
        payloadJson: { jobId: row.id, jobSlug: row.slug },
      },
      { extraUserIds: [row.createdByUserId] }
    );

    return {
      ok: true as const,
      jobId: row.id,
      jobTitle: row.title,
      jobSlug: row.slug,
      organizationId: row.organizationId,
      orgName: org.name,
      orgSlug: org.slug,
      status: "published" as const,
      wasFirstPublish,
      actionUrl,
      recipients,
    };
  });

  if (!txOutcome.ok) {
    return txOutcome;
  }

  await sendModerationEmailsBestEffort(
    txOutcome.recipients,
    (recipient) =>
      renderJobModerationEmail({
        recipientName: recipient.name,
        orgName: txOutcome.orgName,
        jobTitle: txOutcome.jobTitle,
        decision: "approved",
        actionUrl: txOutcome.actionUrl,
      }),
    { action: "admin.job.approved", targetId: txOutcome.jobId }
  );

  if (txOutcome.wasFirstPublish) {
    try {
      await notifyCompanyFollowersOfNewJob({
        organizationId: txOutcome.organizationId,
        organizationName: txOutcome.orgName,
        jobId: txOutcome.jobId,
        jobSlug: txOutcome.jobSlug,
        jobTitle: txOutcome.jobTitle,
        now,
      });
    } catch (err) {
      logger.warn(
        { err, jobId: txOutcome.jobId, organizationId: txOutcome.organizationId },
        "Failed to notify company followers after admin job approval"
      );
    }
  }

  return {
    ok: true,
    jobId: txOutcome.jobId,
    jobSlug: txOutcome.jobSlug,
    organizationId: txOutcome.organizationId,
    orgSlug: txOutcome.orgSlug,
    status: txOutcome.status,
  };
}

export async function rejectJobModeration(
  params: {
    actorUserId: string;
    jobId: string;
    reason: string;
    now?: Date;
  } & AdminAuditContext
): Promise<
  ModerationResult<{
    jobId: string;
    jobSlug: string;
    organizationId: string;
    orgSlug: string;
    status: JobStatus;
  }>
> {
  const now = params.now ?? new Date();
  const targetOrgId = await lookupJobOrganizationId(params.jobId);
  if (!targetOrgId) {
    return { ok: false, code: "NOT_FOUND", error: "Không tìm thấy tin tuyển dụng." };
  }

  const txOutcome = await db.transaction(async (tx) => {
    const [org] = await tx
      .select({
        id: organizations.id,
        name: organizations.name,
        slug: organizations.slug,
        deletedAt: organizations.deletedAt,
      })
      .from(organizations)
      .where(eq(organizations.id, targetOrgId))
      .for("update");

    const [row] = await tx
      .select({
        id: jobs.id,
        title: jobs.title,
        slug: jobs.slug,
        status: jobs.status,
        organizationId: jobs.organizationId,
        createdByUserId: jobs.createdByUserId,
        deletedAt: jobs.deletedAt,
      })
      .from(jobs)
      .where(and(eq(jobs.id, params.jobId), eq(jobs.organizationId, targetOrgId)))
      .for("update");

    if (!row || row.deletedAt !== null || !org || org.deletedAt !== null) {
      return {
        ok: false as const,
        code: "NOT_FOUND",
        error: "Không tìm thấy tin tuyển dụng.",
      };
    }

    if (row.status !== "pending_moderation") {
      return {
        ok: false as const,
        code: "INVALID_STATUS",
        error: "Chỉ có thể từ chối kiểm duyệt các tin đang ở trạng thái chờ duyệt.",
      };
    }

    await tx
      .update(jobs)
      .set({
        status: "rejected_moderation",
        pausedByEmployer: false,
        moderationReason: params.reason,
        updatedAt: now,
      })
      .where(eq(jobs.id, row.id));

    const autoResolvedReportIds = await autoResolveOpenJobReports({
      tx,
      jobId: row.id,
      actorUserId: params.actorUserId,
      actionVerb: "từ chối",
      reason: params.reason,
      now,
    });

    await tx.insert(auditLogs).values({
      actorUserId: params.actorUserId,
      organizationId: row.organizationId,
      action: "admin.job.rejected",
      targetType: "job",
      targetId: row.id,
      ipHash: params.ipHash ?? null,
      userAgent: params.userAgent ?? null,
      metadataJson: {
        previousStatus: row.status,
        reason: params.reason,
        autoResolvedReportIds,
      },
    });

    const actionUrl = `/workspace/${org.slug}/jobs`;
    const recipients = await collectAndNotifyOrgRecipients(
      tx,
      row.organizationId,
      {
        type: "job_moderation_rejected",
        title: "Tin tuyển dụng bị từ chối kiểm duyệt",
        bodyPlain: `Tin tuyển dụng "${row.title}" chưa được phê duyệt. Lý do: ${params.reason}`,
        actionUrl,
        payloadJson: { jobId: row.id, reason: params.reason },
      },
      { extraUserIds: [row.createdByUserId] }
    );

    return {
      ok: true as const,
      jobId: row.id,
      jobTitle: row.title,
      jobSlug: row.slug,
      organizationId: row.organizationId,
      orgName: org.name,
      orgSlug: org.slug,
      status: "rejected_moderation" as const,
      actionUrl,
      recipients,
    };
  });

  if (!txOutcome.ok) {
    return txOutcome;
  }

  await sendModerationEmailsBestEffort(
    txOutcome.recipients,
    (recipient) =>
      renderJobModerationEmail({
        recipientName: recipient.name,
        orgName: txOutcome.orgName,
        jobTitle: txOutcome.jobTitle,
        decision: "rejected",
        reason: params.reason,
        actionUrl: txOutcome.actionUrl,
      }),
    { action: "admin.job.rejected", targetId: txOutcome.jobId }
  );

  return {
    ok: true,
    jobId: txOutcome.jobId,
    jobSlug: txOutcome.jobSlug,
    organizationId: txOutcome.organizationId,
    orgSlug: txOutcome.orgSlug,
    status: txOutcome.status,
  };
}

export async function adminHideJob(
  params: {
    actorUserId: string;
    jobId: string;
    reason: string;
    now?: Date;
  } & AdminAuditContext
): Promise<
  ModerationResult<{
    jobId: string;
    jobSlug: string;
    organizationId: string;
    orgSlug: string;
    status: JobStatus;
  }>
> {
  const now = params.now ?? new Date();
  const targetOrgId = await lookupJobOrganizationId(params.jobId);
  if (!targetOrgId) {
    return { ok: false, code: "NOT_FOUND", error: "Không tìm thấy tin tuyển dụng." };
  }

  const txOutcome = await db.transaction(async (tx) => {
    const [org] = await tx
      .select({
        id: organizations.id,
        name: organizations.name,
        slug: organizations.slug,
        deletedAt: organizations.deletedAt,
      })
      .from(organizations)
      .where(eq(organizations.id, targetOrgId))
      .for("update");

    const [row] = await tx
      .select({
        id: jobs.id,
        title: jobs.title,
        slug: jobs.slug,
        status: jobs.status,
        pausedByEmployer: jobs.pausedByEmployer,
        organizationId: jobs.organizationId,
        createdByUserId: jobs.createdByUserId,
        deletedAt: jobs.deletedAt,
      })
      .from(jobs)
      .where(and(eq(jobs.id, params.jobId), eq(jobs.organizationId, targetOrgId)))
      .for("update");

    if (!row || row.deletedAt !== null || !org || org.deletedAt !== null) {
      return {
        ok: false as const,
        code: "NOT_FOUND",
        error: "Không tìm thấy tin tuyển dụng.",
      };
    }

    if (row.status === "paused" && row.pausedByEmployer) {
      return {
        ok: false as const,
        code: "PAUSED_BY_EMPLOYER",
        error: "Tin tuyển dụng hiện đã được nhà tuyển dụng chủ động tạm dừng.",
      };
    }

    if (row.status !== "published") {
      return {
        ok: false as const,
        code: "INVALID_STATUS",
        error: "Chỉ có thể tạm ẩn các tin tuyển dụng đang ở trạng thái hiển thị công khai.",
      };
    }

    await tx
      .update(jobs)
      .set({
        status: "paused",
        pausedByEmployer: false,
        moderationReason: params.reason,
        updatedAt: now,
      })
      .where(eq(jobs.id, row.id));

    await refreshSkillJobCountsForJobs(tx, [row.id], now);

    const autoResolvedReportIds = await autoResolveOpenJobReports({
      tx,
      jobId: row.id,
      actorUserId: params.actorUserId,
      actionVerb: "tạm ẩn",
      reason: params.reason,
      now,
    });

    await tx.insert(auditLogs).values({
      actorUserId: params.actorUserId,
      organizationId: row.organizationId,
      action: "admin.job.hidden",
      targetType: "job",
      targetId: row.id,
      ipHash: params.ipHash ?? null,
      userAgent: params.userAgent ?? null,
      metadataJson: {
        previousStatus: row.status,
        reason: params.reason,
        autoResolvedReportIds,
      },
    });

    const actionUrl = `/workspace/${org.slug}/jobs`;
    const recipients = await collectAndNotifyOrgRecipients(
      tx,
      row.organizationId,
      {
        type: "job_hidden_by_admin",
        title: "Tin tuyển dụng đã bị tạm ẩn bởi quản trị viên",
        bodyPlain: `Tin tuyển dụng "${row.title}" đã bị tạm ẩn. Lý do: ${params.reason}`,
        actionUrl,
        payloadJson: { jobId: row.id, reason: params.reason },
      },
      { extraUserIds: [row.createdByUserId] }
    );

    return {
      ok: true as const,
      jobId: row.id,
      jobTitle: row.title,
      jobSlug: row.slug,
      organizationId: row.organizationId,
      orgName: org.name,
      orgSlug: org.slug,
      status: "paused" as const,
      actionUrl,
      recipients,
    };
  });

  if (!txOutcome.ok) {
    return txOutcome;
  }

  await sendModerationEmailsBestEffort(
    txOutcome.recipients,
    (recipient) =>
      renderJobModerationEmail({
        recipientName: recipient.name,
        orgName: txOutcome.orgName,
        jobTitle: txOutcome.jobTitle,
        decision: "hidden",
        reason: params.reason,
        actionUrl: txOutcome.actionUrl,
      }),
    { action: "admin.job.hidden", targetId: txOutcome.jobId }
  );

  return {
    ok: true,
    jobId: txOutcome.jobId,
    jobSlug: txOutcome.jobSlug,
    organizationId: txOutcome.organizationId,
    orgSlug: txOutcome.orgSlug,
    status: txOutcome.status,
  };
}

export async function adminRestoreJob(
  params: {
    actorUserId: string;
    jobId: string;
    note?: string;
    now?: Date;
    geminiClient?: GeminiScamClient;
    skipScamCache?: boolean;
  } & AdminAuditContext
): Promise<
  ModerationResult<{
    jobId: string;
    jobSlug: string;
    organizationId: string;
    orgSlug: string;
    status: JobStatus;
  }>
> {
  const now = params.now ?? new Date();

  // Pre-load job payload outside the FOR UPDATE lock so scam evaluation never holds DB locks.
  const [preJob] = await db
    .select({
      id: jobs.id,
      organizationId: jobs.organizationId,
      title: jobs.title,
      descriptionHtml: jobs.descriptionHtml,
      benefits: jobs.benefits,
      status: jobs.status,
      pausedByEmployer: jobs.pausedByEmployer,
      headcount: jobs.headcount,
      hiredCount: jobs.hiredCount,
      deadlineAt: jobs.deadlineAt,
      contentHash: jobs.contentHash,
      deletedAt: jobs.deletedAt,
    })
    .from(jobs)
    .where(eq(jobs.id, params.jobId))
    .limit(1);

  if (!preJob || preJob.deletedAt !== null) {
    return { ok: false, code: "NOT_FOUND", error: "Không tìm thấy tin tuyển dụng." };
  }

  let preScamEvaluation: ScamEvaluationResult | null = null;
  if (
    preJob.status === "paused" &&
    !preJob.pausedByEmployer &&
    preJob.hiredCount < preJob.headcount &&
    (preJob.deadlineAt === null || preJob.deadlineAt > now)
  ) {
    const questionRows = await db
      .select({ questionText: jobScreeningQuestions.questionText })
      .from(jobScreeningQuestions)
      .where(eq(jobScreeningQuestions.jobId, preJob.id))
      .orderBy(asc(jobScreeningQuestions.sortOrder));

    preScamEvaluation = await evaluateJobForScam(
      {
        title: preJob.title,
        descriptionPlain: stripHtmlToPlainText(preJob.descriptionHtml),
        benefits: preJob.benefits,
        screeningQuestions: questionRows.map((row) => row.questionText),
      },
      {
        jobId: preJob.id,
        contentHash: preJob.contentHash ?? undefined,
        geminiClient: params.geminiClient,
        skipCache: params.skipScamCache,
        now,
      }
    );
  }

  const txOutcome = await db.transaction(async (tx) => {
    const [org] = await tx
      .select({
        id: organizations.id,
        name: organizations.name,
        slug: organizations.slug,
        verificationStatus: organizations.verificationStatus,
        freeActiveJobLimit: organizations.freeActiveJobLimit,
        bannedAt: organizations.bannedAt,
        deletedAt: organizations.deletedAt,
      })
      .from(organizations)
      .where(eq(organizations.id, preJob.organizationId))
      .for("update");

    const [row] = await tx
      .select({
        id: jobs.id,
        title: jobs.title,
        slug: jobs.slug,
        status: jobs.status,
        pausedByEmployer: jobs.pausedByEmployer,
        headcount: jobs.headcount,
        hiredCount: jobs.hiredCount,
        publishedAt: jobs.publishedAt,
        firstPublishedAt: jobs.firstPublishedAt,
        deadlineAt: jobs.deadlineAt,
        contentHash: jobs.contentHash,
        organizationId: jobs.organizationId,
        createdByUserId: jobs.createdByUserId,
        deletedAt: jobs.deletedAt,
      })
      .from(jobs)
      .where(and(eq(jobs.id, params.jobId), eq(jobs.organizationId, preJob.organizationId)))
      .for("update");

    if (!row || row.deletedAt !== null || !org || org.deletedAt !== null) {
      return {
        ok: false as const,
        code: "NOT_FOUND",
        error: "Không tìm thấy tin tuyển dụng.",
      };
    }

    if (org.bannedAt !== null || org.verificationStatus === "suspended") {
      return {
        ok: false as const,
        code: "ORG_SUSPENDED",
        error: "Không thể khôi phục tin thuộc doanh nghiệp đang bị tạm khóa.",
      };
    }

    if (org.verificationStatus !== "verified") {
      return {
        ok: false as const,
        code: "ORG_NOT_VERIFIED",
        error: "Chỉ có thể khôi phục tin tuyển dụng thuộc doanh nghiệp đã được xác thực.",
      };
    }

    if (row.status !== "paused") {
      return {
        ok: false as const,
        code: "INVALID_STATUS",
        error: "Chỉ có thể khôi phục các tin đang ở trạng thái tạm ẩn (paused).",
      };
    }

    const eligibility = checkJobReactivationEligibility(row, now);
    if (!eligibility.ok) {
      return eligibility;
    }

    const otherActiveCount = await countActiveOrgJobSlots(tx, org.id, now, row.id);
    if (otherActiveCount >= org.freeActiveJobLimit) {
      return {
        ok: false as const,
        code: "ACTIVE_JOB_LIMIT_EXCEEDED",
        error: `Doanh nghiệp đã đạt giới hạn tối đa ${org.freeActiveJobLimit} tin tuyển dụng đang hoạt động.`,
      };
    }

    if (!preScamEvaluation || row.contentHash !== preJob.contentHash) {
      return {
        ok: false as const,
        code: "JOB_CONTENT_CHANGED_CONCURRENTLY",
        error: "Nội dung tin tuyển dụng đã thay đổi đồng thời. Vui lòng thử khôi phục lại.",
      };
    }

    if (preScamEvaluation.decision !== "allow") {
      const scamReason =
        preScamEvaluation.reasons.join(" ") ||
        "Tin tuyển dụng bị gắn cờ an toàn nội dung và cần kiểm duyệt thủ công.";

      await tx
        .update(jobs)
        .set({
          status: "pending_moderation",
          pausedByEmployer: false,
          moderationReason: scamReason,
          updatedAt: now,
        })
        .where(eq(jobs.id, row.id));

      await tx.insert(auditLogs).values({
        actorUserId: params.actorUserId,
        organizationId: row.organizationId,
        action: "admin.job.restore_routed_moderation",
        targetType: "job",
        targetId: row.id,
        ipHash: params.ipHash ?? null,
        userAgent: params.userAgent ?? null,
        metadataJson: {
          previousStatus: row.status,
          scamRiskLevel: preScamEvaluation.riskLevel,
          scamSource: preScamEvaluation.source,
          matchedRules: preScamEvaluation.matchedRules,
        },
      });

      return {
        ok: false as const,
        code: "SCAM_FLAGGED_REQUIRES_MODERATION",
        error:
          "Nội dung tin tuyển dụng bị gắn cờ an toàn nội dung nên đã được chuyển sang hàng đợi chờ kiểm duyệt.",
      };
    }

    await tx
      .update(jobs)
      .set({
        status: "published",
        pausedByEmployer: false,
        moderationReason: null,
        publishedAt: row.publishedAt ?? now,
        firstPublishedAt: row.firstPublishedAt ?? now,
        updatedAt: now,
      })
      .where(eq(jobs.id, row.id));

    await refreshSkillJobCountsForJobs(tx, [row.id], now);

    await tx.insert(auditLogs).values({
      actorUserId: params.actorUserId,
      organizationId: row.organizationId,
      action: "admin.job.restored",
      targetType: "job",
      targetId: row.id,
      ipHash: params.ipHash ?? null,
      userAgent: params.userAgent ?? null,
      metadataJson: {
        previousStatus: row.status,
        note: params.note ?? null,
      },
    });

    const actionUrl = `/workspace/${org.slug}/jobs`;
    const recipients = await collectAndNotifyOrgRecipients(
      tx,
      row.organizationId,
      {
        type: "job_restored_by_admin",
        title: "Tin tuyển dụng đã được khôi phục",
        bodyPlain: `Tin tuyển dụng "${row.title}" đã được quản trị viên khôi phục hiển thị.`,
        actionUrl,
        payloadJson: { jobId: row.id, jobSlug: row.slug },
      },
      { extraUserIds: [row.createdByUserId] }
    );

    return {
      ok: true as const,
      jobId: row.id,
      jobTitle: row.title,
      jobSlug: row.slug,
      organizationId: row.organizationId,
      orgName: org.name,
      orgSlug: org.slug,
      status: "published" as const,
      actionUrl,
      recipients,
    };
  });

  if (!txOutcome.ok) {
    return txOutcome;
  }

  await sendModerationEmailsBestEffort(
    txOutcome.recipients,
    (recipient) =>
      renderJobModerationEmail({
        recipientName: recipient.name,
        orgName: txOutcome.orgName,
        jobTitle: txOutcome.jobTitle,
        decision: "restored",
        actionUrl: txOutcome.actionUrl,
      }),
    { action: "admin.job.restored", targetId: txOutcome.jobId }
  );

  return {
    ok: true,
    jobId: txOutcome.jobId,
    jobSlug: txOutcome.jobSlug,
    organizationId: txOutcome.organizationId,
    orgSlug: txOutcome.orgSlug,
    status: txOutcome.status,
  };
}
