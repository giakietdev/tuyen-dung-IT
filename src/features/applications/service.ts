import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { activeJobWhere } from "@/db/queries/active-job-where";
import {
  aiAnalysisCache,
  applicationEvents,
  applications,
  candidateCvs,
  candidateProfiles,
  dataConsentLogs,
  interviewRounds,
  interviewSlotOptions,
  jobPipelineStages,
  jobs,
  jobScreeningQuestions,
  members,
  notifications,
  offers,
  organizations,
  users,
  type ApplicationLifecycleState,
  type ScreeningAnswerType,
} from "@/db/schema";
import { releaseBookedSlotsOrdered } from "@/features/ats/scheduling/slot-release";
import {
  submitDirectApplicationSchema,
  swapApplicationCvSchema,
  withdrawApplicationSchema,
  type ScreeningAnswerValue,
  type SubmitDirectApplicationInput,
  type SwapApplicationCvInput,
  type WithdrawApplicationInput,
} from "@/features/applications/schemas";
import { checkCandidateBlocksOrganization } from "@/features/candidate/privacy/matcher";
import { getInFlightFreezeStatus } from "@/features/moderation/in-flight-guard";
import {
  formatSanctionBlockMessage,
  getActiveUserSanction,
} from "@/features/moderation/sanctions-gate";
import { extractRequestConsentMeta } from "@/lib/consent-context";
import {
  COOLDOWN_DAYS,
  PDPL_POLICY_VERSION,
  PROFILE_COMPLETENESS_HIGH_TIER,
} from "@/lib/constants";
import {
  renderApplicationSubmittedEmail,
  renderApplicationWithdrawnEmail,
} from "@/lib/email-templates";
import { getServerEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { sendEmail } from "@/lib/mail";
import { checkRateLimit } from "@/lib/rate-limit";
import { copyPrivateObject, deletePrivateObject } from "@/lib/storage";

const COOLDOWN_MS = COOLDOWN_DAYS * 24 * 60 * 60 * 1000;
const COOLDOWN_STATES: readonly ApplicationLifecycleState[] = [
  "rejected",
  "withdrawn",
  "offer_declined",
];
const ACTIVE_INTERVIEW_ROUND_STATUSES = [
  "awaiting_slot_pick",
  "scheduled",
  "reschedule_requested",
] as const;
const HR_NOTIFY_ROLES = ["owner", "company_admin", "recruiter"] as const;

export class ApplicationServiceError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    statusCode: number,
    code: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "ApplicationServiceError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export interface SubmitDirectApplicationOptions {
  headers?: Headers;
  now?: Date;
  skipRateLimit?: boolean;
}

export interface SubmitDirectApplicationResult {
  applicationId: string;
  jobId: string;
  jobSlug: string;
  organizationId: string;
  cvVersionNo: number;
  knockoutFailed: boolean;
}

export interface SwapApplicationCvResult {
  applicationId: string;
  cvId: string;
  cvVersionNo: number;
  cvSnapshotFilename: string;
}

export interface WithdrawApplicationResult {
  applicationId: string;
  lifecycleState: "withdrawn";
  closedAt: Date;
  cancelledInterviewRoundsCount: number;
  releasedAvailabilitySlotsCount: number;
  withdrawnOffersCount: number;
}

interface ScreeningQuestionRow {
  id: string;
  questionText: string;
  answerType: ScreeningAnswerType;
  optionsJson: string[] | null;
  isRequired: boolean;
  isKnockout: boolean;
  knockoutExpectedAnswer: string | null;
}

function isPgUniqueViolation(error: unknown, constraintName?: string): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const err = error as { code?: string; constraint?: string; cause?: unknown };
  if (err.code === "23505") {
    return !constraintName || err.constraint === constraintName;
  }
  if (err.cause && err.cause !== error) {
    return isPgUniqueViolation(err.cause, constraintName);
  }
  return false;
}

function normalizeYesNoAnswer(value: ScreeningAnswerValue): "yes" | "no" | null {
  if (typeof value === "boolean") {
    return value ? "yes" : "no";
  }
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (["yes", "true", "1", "có", "co"].includes(normalized)) {
      return "yes";
    }
    if (["no", "false", "0", "không", "khong"].includes(normalized)) {
      return "no";
    }
  }
  return null;
}

function validateAndEvaluateScreeningQuestions(
  questions: readonly ScreeningQuestionRow[],
  rawAnswers: Record<string, ScreeningAnswerValue>
): {
  answersJson: Record<string, unknown>;
  knockoutFailed: boolean;
} {
  const answersJson: Record<string, unknown> = {};
  let knockoutFailed = false;

  for (const question of questions) {
    const rawValue = rawAnswers[question.id];
    const isEmpty =
      rawValue === undefined || (typeof rawValue === "string" && rawValue.trim().length === 0);

    if (isEmpty) {
      if (question.isRequired) {
        throw new ApplicationServiceError(
          `Vui lòng trả lời câu hỏi bắt buộc: "${question.questionText}".`,
          400,
          "SCREENING_ANSWER_REQUIRED",
          { questionId: question.id }
        );
      }
      if (question.isKnockout && question.knockoutExpectedAnswer !== null) {
        knockoutFailed = true;
      }
      continue;
    }

    let normalizedAnswer: string | number;
    if (question.answerType === "yes_no") {
      const yn = normalizeYesNoAnswer(rawValue);
      if (!yn) {
        throw new ApplicationServiceError(
          `Câu trả lời cho "${question.questionText}" phải là Có hoặc Không.`,
          400,
          "INVALID_SCREENING_ANSWER",
          { questionId: question.id }
        );
      }
      normalizedAnswer = yn;
    } else if (question.answerType === "number") {
      const numericVal = typeof rawValue === "number" ? rawValue : Number(String(rawValue).trim());
      if (!Number.isFinite(numericVal)) {
        throw new ApplicationServiceError(
          `Câu trả lời cho "${question.questionText}" phải là số hợp lệ.`,
          400,
          "INVALID_SCREENING_ANSWER",
          { questionId: question.id }
        );
      }
      normalizedAnswer = numericVal;
    } else if (question.answerType === "single_choice") {
      const strVal = String(rawValue).trim();
      if (
        question.optionsJson &&
        question.optionsJson.length > 0 &&
        !question.optionsJson.includes(strVal)
      ) {
        throw new ApplicationServiceError(
          `Lựa chọn cho câu hỏi "${question.questionText}" không hợp lệ.`,
          400,
          "INVALID_SCREENING_ANSWER",
          { questionId: question.id }
        );
      }
      normalizedAnswer = strVal;
    } else {
      normalizedAnswer = String(rawValue).trim();
    }

    let passedKnockout = true;
    if (question.isKnockout && question.knockoutExpectedAnswer !== null) {
      const expectedRaw = question.knockoutExpectedAnswer.trim();
      if (question.answerType === "yes_no") {
        const expectedYn = normalizeYesNoAnswer(expectedRaw) ?? expectedRaw.toLowerCase();
        passedKnockout = String(normalizedAnswer).toLowerCase() === expectedYn;
      } else if (question.answerType === "number") {
        const expectedNum = Number(expectedRaw);
        passedKnockout = Number.isFinite(expectedNum) && Number(normalizedAnswer) >= expectedNum;
      } else {
        passedKnockout =
          String(normalizedAnswer).trim().toLowerCase() === expectedRaw.toLowerCase();
      }
      if (!passedKnockout) {
        knockoutFailed = true;
      }
    }

    answersJson[question.id] = {
      questionText: question.questionText,
      answerType: question.answerType,
      answer: normalizedAnswer,
      isKnockout: question.isKnockout,
      passedKnockout,
    };
  }

  return { answersJson, knockoutFailed };
}

async function checkApplyAntiSpamLimit(
  userId: string,
  profileCompletenessScore: number
): Promise<void> {
  const key = `apply:${userId}`;
  if (profileCompletenessScore >= PROFILE_COMPLETENESS_HIGH_TIER) {
    const rate24h = await checkRateLimit("apply_high_24h", key);
    if (!rate24h.allowed) {
      throw new ApplicationServiceError(
        "Bạn đã đạt giới hạn 10 đơn ứng tuyển trong 24 giờ. Vui lòng thử lại sau.",
        429,
        "APPLY_RATE_LIMITED",
        { tier: "high", window: "24h", resetAt: rate24h.resetAt }
      );
    }
    const rate7d = await checkRateLimit("apply_high_7d", key);
    if (!rate7d.allowed) {
      throw new ApplicationServiceError(
        "Bạn đã đạt giới hạn 30 đơn ứng tuyển trong 7 ngày. Vui lòng thử lại sau.",
        429,
        "APPLY_RATE_LIMITED",
        { tier: "high", window: "7d", resetAt: rate7d.resetAt }
      );
    }
    return;
  }

  const rateLow = await checkRateLimit("apply_low_24h", key);
  if (!rateLow.allowed) {
    throw new ApplicationServiceError(
      "Hồ sơ dưới 60% được nộp tối đa 3 đơn/24 giờ. Hãy hoàn thiện hồ sơ lên 60% để mở hạn mức 10 đơn/24 giờ.",
      429,
      "APPLY_RATE_LIMITED",
      { tier: "low", window: "24h", resetAt: rateLow.resetAt }
    );
  }
}

async function safeDeleteStorageObject(storageKey: string): Promise<void> {
  try {
    await deletePrivateObject(storageKey);
  } catch (error) {
    logger.warn({ err: error, storageKey }, "Failed to clean up private CV snapshot object");
  }
}

/**
 * 1-Click Direct Apply flow:
 * - Enforces PDPL consent, activeJobWhere(now), Privacy Guard (blocked company confirmation),
 *   30-day cooldown, sliding-window anti-spam tiers, and screening questions / knockout evaluation.
 * - Copies an immutable CV snapshot before entering the ACID DB transaction (cleaning up on error).
 * - Awaits confirmation email before returning (Vercel Serverless invariant).
 */
export async function submitDirectApplication(
  userId: string,
  rawInput: SubmitDirectApplicationInput,
  options: SubmitDirectApplicationOptions = {}
): Promise<SubmitDirectApplicationResult> {
  const parsed = submitDirectApplicationSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ApplicationServiceError(
      parsed.error.issues[0]?.message ?? "Dữ liệu ứng tuyển không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }
  const input = parsed.data;
  const now = options.now ?? new Date();

  if (!input.pdplConsent) {
    throw new ApplicationServiceError(
      "Bạn cần đồng ý điều khoản xử lý dữ liệu cá nhân (Luật 91/2025/QH15) trước khi nộp hồ sơ.",
      400,
      "PDPL_CONSENT_REQUIRED"
    );
  }

  const applySanction = await getActiveUserSanction(userId, "apply_block", now);
  if (applySanction) {
    throw new ApplicationServiceError(
      formatSanctionBlockMessage(applySanction),
      403,
      "USER_SANCTIONED_APPLY_BLOCK",
      {
        sanctionId: applySanction.id,
        scope: applySanction.scope,
        expiresAt: applySanction.expiresAt?.toISOString() ?? null,
      }
    );
  }

  // 1. Verify active job strictly via activeJobWhere(now)
  const [jobRow] = await db
    .select({
      id: jobs.id,
      slug: jobs.slug,
      title: jobs.title,
      organizationId: jobs.organizationId,
      createdByUserId: jobs.createdByUserId,
      orgName: organizations.name,
      orgSlug: organizations.slug,
    })
    .from(jobs)
    .innerJoin(organizations, eq(jobs.organizationId, organizations.id))
    .where(and(eq(jobs.id, input.jobId), activeJobWhere(now)))
    .limit(1);

  if (!jobRow) {
    throw new ApplicationServiceError(
      "Tin tuyển dụng không tồn tại hoặc đã đóng nhận hồ sơ.",
      404,
      "JOB_NOT_ACCEPTING_APPLICATIONS"
    );
  }

  // 2. Verify candidate user, Vault CV ownership, and profile completeness (PM-011 <= 4 concurrency)
  const [[candidateUser], [cvRow], [profileRow]] = await Promise.all([
    db
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1),
    db
      .select({
        id: candidateCvs.id,
        label: candidateCvs.label,
        storageKey: candidateCvs.storageKey,
        originalFilename: candidateCvs.originalFilename,
        sha256Hash: candidateCvs.sha256Hash,
        extractedText: candidateCvs.extractedText,
      })
      .from(candidateCvs)
      .where(and(eq(candidateCvs.id, input.cvId), eq(candidateCvs.candidateUserId, userId)))
      .limit(1),
    db
      .select({ profileCompletenessScore: candidateProfiles.profileCompletenessScore })
      .from(candidateProfiles)
      .where(eq(candidateProfiles.userId, userId))
      .limit(1),
  ]);

  if (!candidateUser) {
    throw new ApplicationServiceError("Không tìm thấy tài khoản ứng viên.", 404, "USER_NOT_FOUND");
  }
  if (!cvRow) {
    throw new ApplicationServiceError(
      "Không tìm thấy CV đã chọn trong Kho CV của bạn.",
      404,
      "CV_NOT_FOUND"
    );
  }

  const [screeningRows, blockCheck] = await Promise.all([
    db
      .select({
        id: jobScreeningQuestions.id,
        questionText: jobScreeningQuestions.questionText,
        answerType: jobScreeningQuestions.answerType,
        optionsJson: jobScreeningQuestions.optionsJson,
        isRequired: jobScreeningQuestions.isRequired,
        isKnockout: jobScreeningQuestions.isKnockout,
        knockoutExpectedAnswer: jobScreeningQuestions.knockoutExpectedAnswer,
      })
      .from(jobScreeningQuestions)
      .where(eq(jobScreeningQuestions.jobId, jobRow.id))
      .orderBy(asc(jobScreeningQuestions.sortOrder)),
    checkCandidateBlocksOrganization(userId, jobRow.organizationId),
  ]);

  // 3. Privacy Guard: require explicit confirmation when applying to a blocked company/domain
  if (blockCheck.blocked && !input.confirmApplyToBlockedCompany) {
    throw new ApplicationServiceError(
      "Bạn đang chặn doanh nghiệp này trong cài đặt Riêng tư. Vui lòng xác nhận nếu vẫn muốn nộp hồ sơ.",
      409,
      "BLOCKED_COMPANY_CONFIRM_REQUIRED",
      {
        reason: blockCheck.reason,
        matchedDomain: blockCheck.matchedDomain,
      }
    );
  }

  // 4. Validate screening questions & evaluate knockout rules
  const { answersJson, knockoutFailed } = validateAndEvaluateScreeningQuestions(
    screeningRows,
    input.screeningAnswers
  );

  // 5. Fast pre-check active application & 30-day cooldown before consuming rate limit / storage I/O
  const cooldownCutoff = new Date(now.getTime() - COOLDOWN_MS);
  const [[existingActive], [recentClosed]] = await Promise.all([
    db
      .select({ id: applications.id })
      .from(applications)
      .where(
        and(
          eq(applications.jobId, jobRow.id),
          eq(applications.candidateUserId, userId),
          eq(applications.lifecycleState, "active")
        )
      )
      .limit(1),
    db
      .select({ closedAt: applications.closedAt })
      .from(applications)
      .where(
        and(
          eq(applications.jobId, jobRow.id),
          eq(applications.candidateUserId, userId),
          inArray(applications.lifecycleState, [...COOLDOWN_STATES]),
          gt(applications.closedAt, cooldownCutoff)
        )
      )
      .orderBy(desc(applications.closedAt))
      .limit(1),
  ]);

  if (existingActive) {
    throw new ApplicationServiceError(
      "Bạn đã có đơn ứng tuyển đang xử lý cho vị trí này.",
      409,
      "ALREADY_APPLIED",
      { applicationId: existingActive.id }
    );
  }

  if (recentClosed?.closedAt) {
    const cooldownUntil = new Date(recentClosed.closedAt.getTime() + COOLDOWN_MS);
    throw new ApplicationServiceError(
      "Bạn đang trong thời gian chờ 30 ngày trước khi có thể ứng tuyển lại vị trí này.",
      409,
      "COOLDOWN_ACTIVE",
      { cooldownUntil: cooldownUntil.toISOString() }
    );
  }

  // 6. Sliding-window anti-spam check
  if (!options.skipRateLimit) {
    await checkApplyAntiSpamLimit(userId, profileRow?.profileCompletenessScore ?? 0);
  }

  // 7. Copy immutable CV snapshot outside the DB transaction (cleanup on any TX failure)
  const applicationId = randomUUID();
  const snapshotKey = `applications/${applicationId}/v1-${randomUUID()}.pdf`;
  await copyPrivateObject(cvRow.storageKey, snapshotKey);

  const consentMeta = extractRequestConsentMeta(options.headers);

  try {
    await db.transaction(async (tx) => {
      // Re-verify active & cooldown inside TX to close concurrent race windows
      const [activeInTx] = await tx
        .select({ id: applications.id })
        .from(applications)
        .where(
          and(
            eq(applications.jobId, jobRow.id),
            eq(applications.candidateUserId, userId),
            eq(applications.lifecycleState, "active")
          )
        )
        .limit(1);

      if (activeInTx) {
        throw new ApplicationServiceError(
          "Bạn đã có đơn ứng tuyển đang xử lý cho vị trí này.",
          409,
          "ALREADY_APPLIED",
          { applicationId: activeInTx.id }
        );
      }

      const [closedInTx] = await tx
        .select({ closedAt: applications.closedAt })
        .from(applications)
        .where(
          and(
            eq(applications.jobId, jobRow.id),
            eq(applications.candidateUserId, userId),
            inArray(applications.lifecycleState, [...COOLDOWN_STATES]),
            gt(applications.closedAt, cooldownCutoff)
          )
        )
        .orderBy(desc(applications.closedAt))
        .limit(1);

      if (closedInTx?.closedAt) {
        const cooldownUntil = new Date(closedInTx.closedAt.getTime() + COOLDOWN_MS);
        throw new ApplicationServiceError(
          "Bạn đang trong thời gian chờ 30 ngày trước khi có thể ứng tuyển lại vị trí này.",
          409,
          "COOLDOWN_ACTIVE",
          { cooldownUntil: cooldownUntil.toISOString() }
        );
      }

      const [appliedStage] = await tx
        .select({ id: jobPipelineStages.id })
        .from(jobPipelineStages)
        .where(
          and(eq(jobPipelineStages.jobId, jobRow.id), eq(jobPipelineStages.stageType, "applied"))
        )
        .orderBy(asc(jobPipelineStages.sortOrder))
        .limit(1);

      await tx.insert(applications).values({
        id: applicationId,
        jobId: jobRow.id,
        organizationId: jobRow.organizationId,
        candidateUserId: userId,
        source: "direct_apply",
        currentStageId: appliedStage?.id ?? null,
        lifecycleState: "active",
        cvSourceId: cvRow.id,
        cvVersionNo: 1,
        cvSnapshotStorageKey: snapshotKey,
        cvSnapshotFilename: cvRow.originalFilename,
        cvSnapshotSha256: cvRow.sha256Hash,
        cvExtractedTextSnapshot: cvRow.extractedText,
        coverLetter: input.coverLetter ?? null,
        screeningAnswersJson: Object.keys(answersJson).length > 0 ? answersJson : null,
        knockoutFailed,
        cvRetentionConsent: input.cvRetentionConsent,
        createdAt: now,
        updatedAt: now,
      });

      await tx.insert(applicationEvents).values({
        applicationId,
        eventType: "application_submitted",
        visibility: "candidate_visible",
        actorUserId: userId,
        payloadJson: {
          source: "direct_apply",
          cvVersionNo: 1,
          cvLabel: cvRow.label,
          cvFilename: cvRow.originalFilename,
          blockedCompanyConfirmed: blockCheck.blocked,
        },
        createdAt: now,
      });

      const consentRows: (typeof dataConsentLogs.$inferInsert)[] = [
        {
          userId,
          consentType: "application_cv_processing",
          targetEntityId: applicationId,
          policyVersion: PDPL_POLICY_VERSION,
          granted: true,
          ipHash: consentMeta.ipHash,
          userAgent: consentMeta.userAgent,
          createdAt: now,
        },
      ];

      if (input.cvRetentionConsent) {
        consentRows.push({
          userId,
          consentType: "rejected_cv_retention",
          targetEntityId: applicationId,
          policyVersion: PDPL_POLICY_VERSION,
          granted: true,
          ipHash: consentMeta.ipHash,
          userAgent: consentMeta.userAgent,
          createdAt: now,
        });
      }

      // Strictly sequential on tx (PM-011): only insert ai_cv_processing if not already granted
      if (input.aiCvProcessingConsent) {
        const [latestAiConsent] = await tx
          .select({ granted: dataConsentLogs.granted })
          .from(dataConsentLogs)
          .where(
            and(
              eq(dataConsentLogs.userId, userId),
              eq(dataConsentLogs.consentType, "ai_cv_processing")
            )
          )
          .orderBy(desc(dataConsentLogs.createdAt), desc(dataConsentLogs.id))
          .limit(1);

        if (!latestAiConsent?.granted) {
          consentRows.push({
            userId,
            consentType: "ai_cv_processing",
            targetEntityId: applicationId,
            policyVersion: PDPL_POLICY_VERSION,
            granted: true,
            ipHash: consentMeta.ipHash,
            userAgent: consentMeta.userAgent,
            createdAt: now,
          });
        }
      }

      await tx.insert(dataConsentLogs).values(consentRows);

      // In-app notifications for candidate + org HR members
      const hrMembers = await tx
        .select({ userId: members.userId })
        .from(members)
        .where(
          and(
            eq(members.organizationId, jobRow.organizationId),
            inArray(members.role, [...HR_NOTIFY_ROLES])
          )
        );

      const hrRecipientIds = new Set<string>(hrMembers.map((m) => m.userId));
      if (jobRow.createdByUserId) {
        hrRecipientIds.add(jobRow.createdByUserId);
      }
      hrRecipientIds.delete(userId);

      const notificationRows: (typeof notifications.$inferInsert)[] = [
        {
          userId,
          type: "application_submitted",
          title: `Đã nộp hồ sơ vị trí ${jobRow.title}`,
          bodyPlain: `Đơn ứng tuyển của bạn tại ${jobRow.orgName} đã được ghi nhận với CV "${cvRow.label}".`,
          actionUrl: `/candidate/applications/${applicationId}`,
          payloadJson: { applicationId, jobId: jobRow.id },
          createdAt: now,
        },
      ];

      for (const hrUserId of hrRecipientIds) {
        notificationRows.push({
          userId: hrUserId,
          type: "new_application",
          title: `Hồ sơ mới cho vị trí ${jobRow.title}`,
          bodyPlain: `${candidateUser.name} vừa nộp hồ sơ ứng tuyển vị trí ${jobRow.title}.`,
          actionUrl: `/workspace/${jobRow.orgSlug}/applicants`,
          payloadJson: { applicationId, jobId: jobRow.id },
          createdAt: now,
        });
      }

      await tx.insert(notifications).values(notificationRows);
    });
  } catch (error) {
    await safeDeleteStorageObject(snapshotKey);
    if (isPgUniqueViolation(error, "uq_applications_one_active_per_job")) {
      throw new ApplicationServiceError(
        "Bạn đã có đơn ứng tuyển đang xử lý cho vị trí này.",
        409,
        "ALREADY_APPLIED"
      );
    }
    throw error;
  }

  // 8. Await confirmation email before returning (Vercel Serverless invariant)
  const appUrl = getServerEnv().APP_URL.replace(/\/+$/, "");
  const rendered = renderApplicationSubmittedEmail({
    candidateName: candidateUser.name,
    orgName: jobRow.orgName,
    jobTitle: jobRow.title,
    cvLabel: cvRow.label,
    applicationUrl: `${appUrl}/candidate/applications/${applicationId}`,
  });

  try {
    await sendEmail({
      to: candidateUser.email,
      ...rendered,
    });
  } catch (emailError) {
    logger.error(
      { err: emailError, applicationId },
      "Failed to deliver application submitted email"
    );
  }

  return {
    applicationId,
    jobId: jobRow.id,
    jobSlug: jobRow.slug,
    organizationId: jobRow.organizationId,
    cvVersionNo: 1,
    knockoutFailed,
  };
}

/**
 * In-Place CV Swap:
 * Strictly permitted ONLY when `lifecycleState === 'active'` AND `currentStage.stageType === 'applied'`.
 * Locks `applications FOR UPDATE`, increments `cvVersionNo`, deletes stale `ai_analysis_cache` rows
 * for the application, appends a `candidate_visible` `cv_updated` event, and deletes the old snapshot after commit.
 */
export async function swapApplicationCv(
  userId: string,
  rawInput: SwapApplicationCvInput,
  options: { now?: Date } = {}
): Promise<SwapApplicationCvResult> {
  const parsed = swapApplicationCvSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ApplicationServiceError(
      parsed.error.issues[0]?.message ?? "Dữ liệu đổi CV không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }
  const input = parsed.data;
  const now = options.now ?? new Date();

  const [[cvRow], [precheckApp]] = await Promise.all([
    db
      .select({
        id: candidateCvs.id,
        label: candidateCvs.label,
        storageKey: candidateCvs.storageKey,
        originalFilename: candidateCvs.originalFilename,
        sha256Hash: candidateCvs.sha256Hash,
        extractedText: candidateCvs.extractedText,
      })
      .from(candidateCvs)
      .where(and(eq(candidateCvs.id, input.cvId), eq(candidateCvs.candidateUserId, userId)))
      .limit(1),
    db
      .select({
        id: applications.id,
        lifecycleState: applications.lifecycleState,
        cvVersionNo: applications.cvVersionNo,
        stageType: jobPipelineStages.stageType,
        jobStatus: jobs.status,
        jobPausedByEmployer: jobs.pausedByEmployer,
        jobDeletedAt: jobs.deletedAt,
        orgVerificationStatus: organizations.verificationStatus,
        orgBannedAt: organizations.bannedAt,
        orgDeletedAt: organizations.deletedAt,
      })
      .from(applications)
      .innerJoin(jobs, eq(applications.jobId, jobs.id))
      .innerJoin(organizations, eq(applications.organizationId, organizations.id))
      .leftJoin(jobPipelineStages, eq(applications.currentStageId, jobPipelineStages.id))
      .where(
        and(eq(applications.id, input.applicationId), eq(applications.candidateUserId, userId))
      )
      .limit(1),
  ]);

  if (!cvRow) {
    throw new ApplicationServiceError(
      "Không tìm thấy CV trong Kho CV của bạn.",
      404,
      "CV_NOT_FOUND"
    );
  }

  if (!precheckApp) {
    throw new ApplicationServiceError(
      "Không tìm thấy đơn ứng tuyển.",
      404,
      "APPLICATION_NOT_FOUND"
    );
  }

  const precheckFreeze = getInFlightFreezeStatus({
    orgVerificationStatus: precheckApp.orgVerificationStatus,
    orgBannedAt: precheckApp.orgBannedAt,
    orgDeletedAt: precheckApp.orgDeletedAt,
    jobStatus: precheckApp.jobStatus,
    jobPausedByEmployer: precheckApp.jobPausedByEmployer,
    jobDeletedAt: precheckApp.jobDeletedAt,
  });
  if (precheckFreeze.isFrozen) {
    throw new ApplicationServiceError(
      precheckFreeze.message ??
        "Doanh nghiệp hoặc tin tuyển dụng đang tạm đóng băng kiểm duyệt nên không thể đổi CV.",
      403,
      "APPLICATION_FROZEN_BY_MODERATION",
      { reasonCode: precheckFreeze.reasonCode }
    );
  }

  if (precheckApp.lifecycleState !== "active" || precheckApp.stageType !== "applied") {
    throw new ApplicationServiceError(
      "Chỉ được phép đổi CV khi đơn đang xử lý và vẫn ở bước Đã nộp (Applied).",
      409,
      "CV_SWAP_NOT_ALLOWED"
    );
  }

  const newSnapshotKey = `applications/${input.applicationId}/v${precheckApp.cvVersionNo + 1}-${randomUUID()}.pdf`;
  await copyPrivateObject(cvRow.storageKey, newSnapshotKey);

  let oldSnapshotKey: string | null = null;
  let updatedVersionNo = precheckApp.cvVersionNo + 1;

  try {
    await db.transaction(async (tx) => {
      const [lockedApp] = await tx
        .select({
          id: applications.id,
          jobId: applications.jobId,
          organizationId: applications.organizationId,
          lifecycleState: applications.lifecycleState,
          currentStageId: applications.currentStageId,
          cvVersionNo: applications.cvVersionNo,
          cvSnapshotStorageKey: applications.cvSnapshotStorageKey,
        })
        .from(applications)
        .where(
          and(eq(applications.id, input.applicationId), eq(applications.candidateUserId, userId))
        )
        .for("update");

      if (!lockedApp) {
        throw new ApplicationServiceError(
          "Không tìm thấy đơn ứng tuyển.",
          404,
          "APPLICATION_NOT_FOUND"
        );
      }

      // Re-verify Soft Freeze inside TX (sequential plain reads, PM-011 compliant)
      const [jobRow] = await tx
        .select({
          status: jobs.status,
          pausedByEmployer: jobs.pausedByEmployer,
          deletedAt: jobs.deletedAt,
        })
        .from(jobs)
        .where(eq(jobs.id, lockedApp.jobId))
        .limit(1);

      const [orgRow] = await tx
        .select({
          verificationStatus: organizations.verificationStatus,
          bannedAt: organizations.bannedAt,
          deletedAt: organizations.deletedAt,
        })
        .from(organizations)
        .where(eq(organizations.id, lockedApp.organizationId))
        .limit(1);

      if (jobRow && orgRow) {
        const txFreeze = getInFlightFreezeStatus({
          orgVerificationStatus: orgRow.verificationStatus,
          orgBannedAt: orgRow.bannedAt,
          orgDeletedAt: orgRow.deletedAt,
          jobStatus: jobRow.status,
          jobPausedByEmployer: jobRow.pausedByEmployer,
          jobDeletedAt: jobRow.deletedAt,
        });
        if (txFreeze.isFrozen) {
          throw new ApplicationServiceError(
            txFreeze.message ??
              "Doanh nghiệp hoặc tin tuyển dụng đang tạm đóng băng kiểm duyệt nên không thể đổi CV.",
            403,
            "APPLICATION_FROZEN_BY_MODERATION",
            { reasonCode: txFreeze.reasonCode }
          );
        }
      }

      if (lockedApp.lifecycleState !== "active" || !lockedApp.currentStageId) {
        throw new ApplicationServiceError(
          "Chỉ được phép đổi CV khi đơn đang xử lý và vẫn ở bước Đã nộp (Applied).",
          409,
          "CV_SWAP_NOT_ALLOWED"
        );
      }

      const [stage] = await tx
        .select({ stageType: jobPipelineStages.stageType })
        .from(jobPipelineStages)
        .where(eq(jobPipelineStages.id, lockedApp.currentStageId))
        .limit(1);

      if (!stage || stage.stageType !== "applied") {
        throw new ApplicationServiceError(
          "Hồ sơ đã chuyển sang bước tiếp theo nên không thể đổi CV.",
          409,
          "CV_SWAP_NOT_ALLOWED"
        );
      }

      oldSnapshotKey = lockedApp.cvSnapshotStorageKey;
      updatedVersionNo = lockedApp.cvVersionNo + 1;

      await tx
        .update(applications)
        .set({
          cvSourceId: cvRow.id,
          cvVersionNo: updatedVersionNo,
          cvSnapshotStorageKey: newSnapshotKey,
          cvSnapshotFilename: cvRow.originalFilename,
          cvSnapshotSha256: cvRow.sha256Hash,
          cvExtractedTextSnapshot: cvRow.extractedText,
          updatedAt: now,
        })
        .where(eq(applications.id, lockedApp.id));

      // Invalidate ALL stale AI analysis cache rows linked to this application
      await tx.delete(aiAnalysisCache).where(eq(aiAnalysisCache.applicationId, lockedApp.id));

      await tx.insert(applicationEvents).values({
        applicationId: lockedApp.id,
        eventType: "cv_updated",
        visibility: "candidate_visible",
        actorUserId: userId,
        payloadJson: {
          previousVersionNo: lockedApp.cvVersionNo,
          cvVersionNo: updatedVersionNo,
          cvLabel: cvRow.label,
          cvFilename: cvRow.originalFilename,
        },
        createdAt: now,
      });
    });
  } catch (error) {
    await safeDeleteStorageObject(newSnapshotKey);
    throw error;
  }

  // Delete superseded snapshot file after commit
  if (oldSnapshotKey && oldSnapshotKey !== newSnapshotKey) {
    await safeDeleteStorageObject(oldSnapshotKey);
  }

  return {
    applicationId: input.applicationId,
    cvId: cvRow.id,
    cvVersionNo: updatedVersionNo,
    cvSnapshotFilename: cvRow.originalFilename,
  };
}

/**
 * Soft Withdraw Application:
 * - NEVER hard-deletes the `applications` row (preserves 30-day cooldown & audit trail).
 * - Locks `applications FOR UPDATE`, transitions `lifecycleState = 'withdrawn'` and `closedAt = now`,
 *   moves to `'withdrawn'` stage if present, cancels active `interview_rounds`, releases `booked`
 *   `interviewer_availability_slots`, withdraws `pending` `offers`, logs event + HR notifications,
 *   and awaits `sendEmail(renderApplicationWithdrawnEmail(...))` after commit.
 */
export async function withdrawApplication(
  userId: string,
  rawInput: WithdrawApplicationInput,
  options: { now?: Date } = {}
): Promise<WithdrawApplicationResult> {
  const parsed = withdrawApplicationSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ApplicationServiceError(
      parsed.error.issues[0]?.message ?? "Dữ liệu rút hồ sơ không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }
  const input = parsed.data;
  const now = options.now ?? new Date();

  const txResult = await db.transaction(async (tx) => {
    const [lockedApp] = await tx
      .select({
        id: applications.id,
        jobId: applications.jobId,
        organizationId: applications.organizationId,
        lifecycleState: applications.lifecycleState,
        currentStageId: applications.currentStageId,
      })
      .from(applications)
      .where(
        and(eq(applications.id, input.applicationId), eq(applications.candidateUserId, userId))
      )
      .for("update");

    if (!lockedApp) {
      throw new ApplicationServiceError(
        "Không tìm thấy đơn ứng tuyển.",
        404,
        "APPLICATION_NOT_FOUND"
      );
    }

    if (lockedApp.lifecycleState !== "active") {
      throw new ApplicationServiceError(
        "Đơn ứng tuyển này đã kết thúc và không thể rút thêm lần nữa.",
        409,
        "APPLICATION_NOT_ACTIVE"
      );
    }

    const [withdrawnStage] = await tx
      .select({ id: jobPipelineStages.id })
      .from(jobPipelineStages)
      .where(
        and(
          eq(jobPipelineStages.jobId, lockedApp.jobId),
          eq(jobPipelineStages.stageType, "withdrawn")
        )
      )
      .orderBy(asc(jobPipelineStages.sortOrder))
      .limit(1);

    const [jobMeta] = await tx
      .select({
        jobTitle: jobs.title,
        createdByUserId: jobs.createdByUserId,
        orgName: organizations.name,
        orgSlug: organizations.slug,
      })
      .from(jobs)
      .innerJoin(organizations, eq(jobs.organizationId, organizations.id))
      .where(eq(jobs.id, lockedApp.jobId))
      .limit(1);

    const [candidateUser] = await tx
      .select({ name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    await tx
      .update(applications)
      .set({
        lifecycleState: "withdrawn",
        closedAt: now,
        currentStageId: withdrawnStage?.id ?? lockedApp.currentStageId,
        updatedAt: now,
      })
      .where(eq(applications.id, lockedApp.id));

    // Cancel active interview rounds and release booked interviewer slots atomically
    const cancelledRounds = await tx
      .update(interviewRounds)
      .set({
        status: "cancelled",
        icsSequence: sql`${interviewRounds.icsSequence} + 1`,
      })
      .where(
        and(
          eq(interviewRounds.applicationId, lockedApp.id),
          inArray(interviewRounds.status, [...ACTIVE_INTERVIEW_ROUND_STATUSES])
        )
      )
      .returning({ id: interviewRounds.id });

    let releasedSlotsCount = 0;
    if (cancelledRounds.length > 0) {
      const roundIds = cancelledRounds.map((r) => r.id);
      const releasedSlotIds = await releaseBookedSlotsOrdered(tx, roundIds);
      releasedSlotsCount = releasedSlotIds.length;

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

    // Withdraw any pending offers on this application
    const withdrawnOffers = await tx
      .update(offers)
      .set({
        status: "withdrawn",
        respondedAt: now,
      })
      .where(and(eq(offers.applicationId, lockedApp.id), eq(offers.status, "pending")))
      .returning({ id: offers.id });

    await tx.insert(applicationEvents).values({
      applicationId: lockedApp.id,
      eventType: "application_withdrawn",
      visibility: "candidate_visible",
      actorUserId: userId,
      payloadJson: {
        reason: input.reason ?? null,
        cancelledInterviewRoundsCount: cancelledRounds.length,
        releasedAvailabilitySlotsCount: releasedSlotsCount,
        withdrawnOffersCount: withdrawnOffers.length,
      },
      createdAt: now,
    });

    // Notify HR members
    const hrRows = await tx
      .select({
        userId: members.userId,
        email: users.email,
        name: users.name,
      })
      .from(members)
      .innerJoin(users, eq(members.userId, users.id))
      .where(
        and(
          eq(members.organizationId, lockedApp.organizationId),
          inArray(members.role, [...HR_NOTIFY_ROLES])
        )
      );

    const hrRecipients = new Map<string, { email: string; name: string }>();
    for (const row of hrRows) {
      if (row.userId !== userId) {
        hrRecipients.set(row.userId, { email: row.email, name: row.name });
      }
    }

    const jobTitle = jobMeta?.jobTitle ?? "vị trí tuyển dụng";
    const orgName = jobMeta?.orgName ?? "doanh nghiệp";
    const orgSlug = jobMeta?.orgSlug ?? "";
    const candidateName = candidateUser?.name ?? "Ứng viên";

    if (hrRecipients.size > 0) {
      await tx.insert(notifications).values(
        Array.from(hrRecipients.keys()).map((hrUserId) => ({
          userId: hrUserId,
          type: "application_withdrawn",
          title: `${candidateName} đã rút hồ sơ vị trí ${jobTitle}`,
          bodyPlain: input.reason
            ? `Ứng viên đã chủ động rút hồ sơ. Lý do: ${input.reason}`
            : "Ứng viên đã chủ động rút hồ sơ khỏi quy trình tuyển dụng.",
          actionUrl: orgSlug ? `/workspace/${orgSlug}/applicants` : "/workspace",
          payloadJson: {
            applicationId: lockedApp.id,
            jobId: lockedApp.jobId,
          },
          createdAt: now,
        }))
      );
    }

    return {
      applicationId: lockedApp.id,
      cancelledInterviewRoundsCount: cancelledRounds.length,
      releasedAvailabilitySlotsCount: releasedSlotsCount,
      withdrawnOffersCount: withdrawnOffers.length,
      jobTitle,
      orgName,
      orgSlug,
      candidateName,
      candidateEmail: candidateUser?.email ?? null,
      hrEmails: Array.from(hrRecipients.values()),
    };
  });

  // Await transactional emails before returning
  const appUrl = getServerEnv().APP_URL.replace(/\/+$/, "");
  const emailPromises: Promise<unknown>[] = [];

  if (txResult.candidateEmail) {
    const candidateMail = renderApplicationWithdrawnEmail({
      recipientName: txResult.candidateName,
      candidateName: txResult.candidateName,
      orgName: txResult.orgName,
      jobTitle: txResult.jobTitle,
      reason: input.reason,
      detailUrl: `${appUrl}/candidate/applications/${txResult.applicationId}`,
    });
    emailPromises.push(sendEmail({ to: txResult.candidateEmail, ...candidateMail }));
  }

  for (const hr of txResult.hrEmails.slice(0, 5)) {
    const hrMail = renderApplicationWithdrawnEmail({
      recipientName: hr.name,
      candidateName: txResult.candidateName,
      orgName: txResult.orgName,
      jobTitle: txResult.jobTitle,
      reason: input.reason,
      detailUrl: txResult.orgSlug
        ? `${appUrl}/workspace/${txResult.orgSlug}/applicants`
        : `${appUrl}/workspace`,
    });
    emailPromises.push(sendEmail({ to: hr.email, ...hrMail }));
  }

  const emailResults = await Promise.allSettled(emailPromises);
  for (const res of emailResults) {
    if (res.status === "rejected") {
      logger.error(
        { err: res.reason, applicationId: txResult.applicationId },
        "Failed to deliver application withdrawn email"
      );
    }
  }

  return {
    applicationId: txResult.applicationId,
    lifecycleState: "withdrawn",
    closedAt: now,
    cancelledInterviewRoundsCount: txResult.cancelledInterviewRoundsCount,
    releasedAvailabilitySlotsCount: txResult.releasedAvailabilitySlotsCount,
    withdrawnOffersCount: txResult.withdrawnOffersCount,
  };
}
