import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  applicationEvents,
  applications,
  interviewRounds,
  interviewSlotOptions,
  jobPipelineStages,
  jobs,
  notifications,
  offers,
  organizations,
  users,
  type OrgRole,
  type PipelineStageType,
} from "@/db/schema";
import { assertContextJobAccess } from "@/features/ats/applicants/queries";
import { releaseBookedSlotsOrdered } from "@/features/ats/scheduling/slot-release";
import {
  addApplicationInternalNoteSchema,
  moveApplicationStageSchema,
  rejectApplicationSchema,
  type AddApplicationInternalNoteInput,
  type MoveApplicationStageInput,
  type RejectApplicationInput,
} from "@/features/ats/applicants/schemas";
import {
  ForbiddenError,
  type JobAccessContext,
  type OrgAccessContext,
} from "@/features/auth/guards";
import { REJECTION_REASON_LABELS, type RejectionReasonCode } from "@/lib/constants";
import { renderApplicationRejectedEmail } from "@/lib/email-templates";
import { getServerEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { sendEmail } from "@/lib/mail";
import { broadcastRealtimeEvent } from "@/lib/realtime";

export const ATS_APPLICANT_MUTATION_ROLES: readonly OrgRole[] = [
  "owner",
  "company_admin",
  "recruiter",
] as const;

const TERMINAL_STAGE_TYPES: readonly PipelineStageType[] = [
  "hired",
  "rejected",
  "withdrawn",
] as const;

const ACTIVE_INTERVIEW_ROUND_STATUSES = [
  "awaiting_slot_pick",
  "scheduled",
  "reschedule_requested",
] as const;

export class AtsApplicantServiceError extends Error {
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
    this.name = "AtsApplicantServiceError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export interface MarkApplicationViewedResult {
  applicationId: string;
  newlyViewed: boolean;
  firstViewedAt: Date | null;
}

export interface MoveApplicationStageResult {
  applicationId: string;
  jobId: string;
  fromStageId: string | null;
  fromStageName: string | null;
  toStageId: string;
  toStageName: string;
  toStageType: PipelineStageType;
  firstRespondedAt: Date;
}

export interface AddApplicationInternalNoteResult {
  eventId: string;
  applicationId: string;
  jobId: string;
  createdAt: Date;
}

export interface RejectApplicationResult {
  applicationId: string;
  jobId: string;
  lifecycleState: "rejected";
  rejectionReasonCode: RejectionReasonCode;
  closedAt: Date;
  firstRespondedAt: Date;
  cancelledInterviewRoundsCount: number;
  releasedAvailabilitySlotsCount: number;
  withdrawnOffersCount: number;
}

function assertApplicantMutationRole(ctx: OrgAccessContext): void {
  if (!ATS_APPLICANT_MUTATION_ROLES.includes(ctx.member.role)) {
    throw new ForbiddenError(
      "Chỉ Owner, Company Admin hoặc Recruiter mới có quyền chuyển vòng hoặc từ chối hồ sơ."
    );
  }
}

async function resolveApplicationWithJobAccess(
  ctx: OrgAccessContext | JobAccessContext,
  applicationId: string
): Promise<{
  id: string;
  jobId: string;
  organizationId: string;
  firstViewedAt: Date | null;
}> {
  const [app] = await db
    .select({
      id: applications.id,
      jobId: applications.jobId,
      organizationId: applications.organizationId,
      firstViewedAt: applications.firstViewedAt,
    })
    .from(applications)
    .where(eq(applications.id, applicationId))
    .limit(1);

  if (!app) {
    throw new AtsApplicantServiceError(
      "Không tìm thấy hồ sơ ứng tuyển.",
      404,
      "APPLICATION_NOT_FOUND"
    );
  }

  if (app.organizationId !== ctx.organization.id) {
    throw new ForbiddenError("Application does not belong to this organization workspace");
  }

  await assertContextJobAccess(ctx, app.jobId);
  return app;
}

/**
 * Idempotently stamps `applications.first_viewed_at` when NULL and appends a
 * `candidate_visible` `application_viewed` event.
 * Enforces URL-scoped `requireJobAccess` (blocks unassigned `hiring_manager` with 403).
 */
export async function markApplicationViewed(
  ctx: OrgAccessContext | JobAccessContext,
  applicationId: string,
  options: { now?: Date } = {}
): Promise<MarkApplicationViewedResult> {
  const app = await resolveApplicationWithJobAccess(ctx, applicationId);
  const now = options.now ?? new Date();

  const result = await db.transaction(async (tx) => {
    // Atomic conditional UPDATE prevents duplicate `application_viewed` events under concurrency
    const [updated] = await tx
      .update(applications)
      .set({
        firstViewedAt: now,
        updatedAt: now,
      })
      .where(and(eq(applications.id, app.id), isNull(applications.firstViewedAt)))
      .returning({
        id: applications.id,
        firstViewedAt: applications.firstViewedAt,
      });

    if (!updated) {
      return {
        applicationId: app.id,
        newlyViewed: false,
        firstViewedAt: app.firstViewedAt,
      };
    }

    await tx.insert(applicationEvents).values({
      applicationId: app.id,
      eventType: "application_viewed",
      visibility: "candidate_visible",
      actorUserId: ctx.session.user.id,
      payloadJson: {
        viewerRole: ctx.member.role,
      },
      createdAt: now,
    });

    return {
      applicationId: app.id,
      newlyViewed: true,
      firstViewedAt: updated.firstViewedAt,
    };
  });

  if (result.newlyViewed) {
    await broadcastRealtimeEvent({
      topic: `app:${app.id}`,
      event: "application_viewed",
      payload: {
        applicationId: app.id,
        firstViewedAt: (result.firstViewedAt ?? now).toISOString(),
      },
    });
  }

  return result;
}

/**
 * Moves an active application to another non-terminal stage belonging to the SAME job.
 * Strictly requires `owner | company_admin | recruiter` (`hiring_manager` -> 403).
 * Sets `firstRespondedAt = COALESCE(firstRespondedAt, now)`, logs `stage_changed`
 * (`candidate_visible`) + optional `internal_note` (`internal_only`), and awaits
 * Supabase Realtime Broadcast post-commit.
 */
export async function moveApplicationStage(
  ctx: OrgAccessContext,
  rawInput: MoveApplicationStageInput,
  options: { now?: Date } = {}
): Promise<MoveApplicationStageResult> {
  assertApplicantMutationRole(ctx);

  const parsed = moveApplicationStageSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AtsApplicantServiceError(
      parsed.error.issues[0]?.message ?? "Dữ liệu chuyển vòng không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }
  const input = parsed.data;
  const now = options.now ?? new Date();
  const nowIso = now.toISOString();

  const txResult = await db.transaction(async (tx) => {
    const [lockedApp] = await tx
      .select({
        id: applications.id,
        jobId: applications.jobId,
        organizationId: applications.organizationId,
        lifecycleState: applications.lifecycleState,
        currentStageId: applications.currentStageId,
        firstRespondedAt: applications.firstRespondedAt,
      })
      .from(applications)
      .where(eq(applications.id, input.applicationId))
      .for("update");

    if (!lockedApp) {
      throw new AtsApplicantServiceError(
        "Không tìm thấy hồ sơ ứng tuyển.",
        404,
        "APPLICATION_NOT_FOUND"
      );
    }

    if (lockedApp.organizationId !== ctx.organization.id) {
      throw new ForbiddenError("Application does not belong to this organization workspace");
    }

    if (lockedApp.lifecycleState !== "active") {
      throw new AtsApplicantServiceError(
        "Chỉ có thể chuyển vòng cho hồ sơ đang xử lý (active).",
        409,
        "APPLICATION_NOT_ACTIVE"
      );
    }

    const [targetStage] = await tx
      .select({
        id: jobPipelineStages.id,
        name: jobPipelineStages.name,
        stageType: jobPipelineStages.stageType,
      })
      .from(jobPipelineStages)
      .where(
        and(
          eq(jobPipelineStages.id, input.targetStageId),
          eq(jobPipelineStages.jobId, lockedApp.jobId)
        )
      )
      .limit(1);

    if (!targetStage) {
      throw new AtsApplicantServiceError(
        "Vòng tuyển dụng đích không tồn tại trong tin tuyển dụng này.",
        404,
        "STAGE_NOT_FOUND"
      );
    }

    if (TERMINAL_STAGE_TYPES.includes(targetStage.stageType)) {
      throw new AtsApplicantServiceError(
        "Không thể kéo trực tiếp hồ sơ vào vòng kết thúc (Đã tuyển / Từ chối / Rút đơn). Vui lòng dùng thao tác Từ chối hoặc Offer.",
        409,
        "TERMINAL_STAGE_NOT_ALLOWED"
      );
    }

    if (lockedApp.currentStageId === targetStage.id) {
      throw new AtsApplicantServiceError(
        "Hồ sơ hiện đã ở đúng vòng tuyển dụng này.",
        409,
        "ALREADY_IN_STAGE"
      );
    }

    let fromStageName: string | null = null;
    if (lockedApp.currentStageId) {
      const [fromStage] = await tx
        .select({ name: jobPipelineStages.name })
        .from(jobPipelineStages)
        .where(eq(jobPipelineStages.id, lockedApp.currentStageId))
        .limit(1);
      fromStageName = fromStage?.name ?? null;
    }

    const [updatedApp] = await tx
      .update(applications)
      .set({
        currentStageId: targetStage.id,
        firstRespondedAt: sql`COALESCE(${applications.firstRespondedAt}, ${nowIso}::timestamptz)`,
        updatedAt: now,
      })
      .where(eq(applications.id, lockedApp.id))
      .returning({
        firstRespondedAt: applications.firstRespondedAt,
      });

    const eventsToInsert: (typeof applicationEvents.$inferInsert)[] = [
      {
        applicationId: lockedApp.id,
        eventType: "stage_changed",
        visibility: "candidate_visible",
        actorUserId: ctx.session.user.id,
        payloadJson: {
          fromStageId: lockedApp.currentStageId,
          fromStageName,
          toStageId: targetStage.id,
          toStageName: targetStage.name,
          toStageType: targetStage.stageType,
        },
        createdAt: now,
      },
    ];

    if (input.internalNote) {
      eventsToInsert.push({
        applicationId: lockedApp.id,
        eventType: "internal_note",
        visibility: "internal_only",
        actorUserId: ctx.session.user.id,
        payloadJson: {
          notePlain: input.internalNote,
          authorRole: ctx.member.role,
          stageId: targetStage.id,
          stageName: targetStage.name,
        },
        createdAt: now,
      });
    }

    await tx.insert(applicationEvents).values(eventsToInsert);

    return {
      applicationId: lockedApp.id,
      jobId: lockedApp.jobId,
      fromStageId: lockedApp.currentStageId,
      fromStageName,
      toStageId: targetStage.id,
      toStageName: targetStage.name,
      toStageType: targetStage.stageType,
      firstRespondedAt: updatedApp?.firstRespondedAt ?? now,
    };
  });

  await broadcastRealtimeEvent({
    topic: `app:${txResult.applicationId}`,
    event: "stage_changed",
    payload: {
      applicationId: txResult.applicationId,
      fromStageId: txResult.fromStageId,
      fromStageName: txResult.fromStageName,
      toStageId: txResult.toStageId,
      toStageName: txResult.toStageName,
      toStageType: txResult.toStageType,
      updatedAt: now.toISOString(),
    },
  });

  return txResult;
}

/**
 * Adds an `internal_only` note to an application timeline.
 * Permitted for `owner | company_admin | recruiter` AND `hiring_manager` on assigned jobs
 * (via `requireJobAccess` semantics). Never exposed to candidates.
 */
export async function addApplicationInternalNote(
  ctx: OrgAccessContext | JobAccessContext,
  rawInput: AddApplicationInternalNoteInput,
  options: { now?: Date } = {}
): Promise<AddApplicationInternalNoteResult> {
  const parsed = addApplicationInternalNoteSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AtsApplicantServiceError(
      parsed.error.issues[0]?.message ?? "Nội dung ghi chú nội bộ không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }
  const input = parsed.data;
  const now = options.now ?? new Date();

  const app = await resolveApplicationWithJobAccess(ctx, input.applicationId);

  const [created] = await db
    .insert(applicationEvents)
    .values({
      applicationId: app.id,
      eventType: "internal_note",
      visibility: "internal_only",
      actorUserId: ctx.session.user.id,
      payloadJson: {
        notePlain: input.notePlain,
        authorRole: ctx.member.role,
      },
      createdAt: now,
    })
    .returning({
      id: applicationEvents.id,
      createdAt: applicationEvents.createdAt,
    });

  if (!created) {
    throw new AtsApplicantServiceError(
      "Không thể lưu ghi chú nội bộ lúc này.",
      500,
      "INTERNAL_NOTE_CREATE_FAILED"
    );
  }

  return {
    eventId: created.id,
    applicationId: app.id,
    jobId: app.jobId,
    createdAt: created.createdAt,
  };
}

/**
 * Rejects an active application atomically:
 * - Strictly requires `owner | company_admin | recruiter` (`hiring_manager` -> 403).
 * - Locks `applications FOR UPDATE`, transitions `lifecycleState = 'rejected'`, `closedAt = now`,
 *   `firstRespondedAt = COALESCE(firstRespondedAt, now)`, moves to `rejected` stage, cancels
 *   active `interview_rounds` (incrementing `icsSequence`), releases `booked`
 *   `interviewer_availability_slots`, supersedes active slot options, withdraws `pending`
 *   `offers`, records `application_rejected` (`candidate_visible`) + candidate notification.
 * - Post-commit awaits `sendEmail(renderApplicationRejectedEmail(...))` and `broadcastRealtimeEvent`.
 */
export async function rejectApplication(
  ctx: OrgAccessContext,
  rawInput: RejectApplicationInput,
  options: { now?: Date } = {}
): Promise<RejectApplicationResult> {
  assertApplicantMutationRole(ctx);

  const parsed = rejectApplicationSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AtsApplicantServiceError(
      parsed.error.issues[0]?.message ?? "Dữ liệu từ chối hồ sơ không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }
  const input = parsed.data;
  const now = options.now ?? new Date();
  const nowIso = now.toISOString();
  const reasonLabel = REJECTION_REASON_LABELS[input.rejectionReasonCode];

  const txResult = await db.transaction(async (tx) => {
    const [lockedApp] = await tx
      .select({
        id: applications.id,
        jobId: applications.jobId,
        organizationId: applications.organizationId,
        candidateUserId: applications.candidateUserId,
        lifecycleState: applications.lifecycleState,
        currentStageId: applications.currentStageId,
      })
      .from(applications)
      .where(eq(applications.id, input.applicationId))
      .for("update");

    if (!lockedApp) {
      throw new AtsApplicantServiceError(
        "Không tìm thấy hồ sơ ứng tuyển.",
        404,
        "APPLICATION_NOT_FOUND"
      );
    }

    if (lockedApp.organizationId !== ctx.organization.id) {
      throw new ForbiddenError("Application does not belong to this organization workspace");
    }

    if (lockedApp.lifecycleState !== "active") {
      throw new AtsApplicantServiceError(
        "Hồ sơ này đã kết thúc và không thể từ chối thêm lần nữa.",
        409,
        "APPLICATION_NOT_ACTIVE"
      );
    }

    const [rejectedStage] = await tx
      .select({ id: jobPipelineStages.id })
      .from(jobPipelineStages)
      .where(
        and(
          eq(jobPipelineStages.jobId, lockedApp.jobId),
          eq(jobPipelineStages.stageType, "rejected")
        )
      )
      .orderBy(asc(jobPipelineStages.sortOrder))
      .limit(1);

    const [jobMeta] = await tx
      .select({
        title: jobs.title,
        orgName: organizations.name,
      })
      .from(jobs)
      .innerJoin(organizations, eq(jobs.organizationId, organizations.id))
      .where(eq(jobs.id, lockedApp.jobId))
      .limit(1);

    const [candidateUser] = await tx
      .select({
        name: users.name,
        email: users.email,
      })
      .from(users)
      .where(eq(users.id, lockedApp.candidateUserId))
      .limit(1);

    const [updatedApp] = await tx
      .update(applications)
      .set({
        lifecycleState: "rejected",
        closedAt: now,
        firstRespondedAt: sql`COALESCE(${applications.firstRespondedAt}, ${nowIso}::timestamptz)`,
        currentStageId: rejectedStage?.id ?? lockedApp.currentStageId,
        rejectionReasonCode: input.rejectionReasonCode,
        rejectionNotePlain: input.rejectionNotePlain,
        updatedAt: now,
      })
      .where(eq(applications.id, lockedApp.id))
      .returning({
        firstRespondedAt: applications.firstRespondedAt,
      });

    // Cancel active interview rounds (incrementing icsSequence) & release booked slots atomically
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
      eventType: "application_rejected",
      visibility: "candidate_visible",
      actorUserId: ctx.session.user.id,
      payloadJson: {
        rejectionReasonCode: input.rejectionReasonCode,
        rejectionReasonLabel: reasonLabel,
        rejectionNotePlain: input.rejectionNotePlain,
        cancelledInterviewRoundsCount: cancelledRounds.length,
        releasedAvailabilitySlotsCount: releasedSlotsCount,
        withdrawnOffersCount: withdrawnOffers.length,
      },
      createdAt: now,
    });

    const jobTitle = jobMeta?.title ?? "vị trí tuyển dụng";
    const orgName = jobMeta?.orgName ?? ctx.organization.name;

    await tx.insert(notifications).values({
      userId: lockedApp.candidateUserId,
      type: "application_rejected",
      title: `Cập nhật kết quả hồ sơ vị trí ${jobTitle}`,
      bodyPlain: input.rejectionNotePlain
        ? `${orgName} đã cập nhật kết quả hồ sơ (${reasonLabel}): ${input.rejectionNotePlain}`
        : `${orgName} đã cập nhật kết quả hồ sơ của bạn. Lý do chính: ${reasonLabel}.`,
      actionUrl: `/candidate/applications/${lockedApp.id}`,
      payloadJson: {
        applicationId: lockedApp.id,
        jobId: lockedApp.jobId,
        rejectionReasonCode: input.rejectionReasonCode,
      },
      createdAt: now,
    });

    return {
      applicationId: lockedApp.id,
      jobId: lockedApp.jobId,
      firstRespondedAt: updatedApp?.firstRespondedAt ?? now,
      cancelledInterviewRoundsCount: cancelledRounds.length,
      releasedAvailabilitySlotsCount: releasedSlotsCount,
      withdrawnOffersCount: withdrawnOffers.length,
      jobTitle,
      orgName,
      candidateName: candidateUser?.name ?? "Ứng viên",
      candidateEmail: candidateUser?.email ?? null,
    };
  });

  // Post-commit side effects: always await before returning on Vercel Serverless
  const appUrl = getServerEnv().APP_URL.replace(/\/+$/, "");
  const sideEffects: Promise<unknown>[] = [
    broadcastRealtimeEvent({
      topic: `app:${txResult.applicationId}`,
      event: "application_rejected",
      payload: {
        applicationId: txResult.applicationId,
        lifecycleState: "rejected",
        rejectionReasonCode: input.rejectionReasonCode,
        closedAt: now.toISOString(),
      },
    }),
  ];

  if (txResult.candidateEmail) {
    const rendered = renderApplicationRejectedEmail({
      candidateName: txResult.candidateName,
      orgName: txResult.orgName,
      jobTitle: txResult.jobTitle,
      reasonLabel,
      notePlain: input.rejectionNotePlain,
      detailUrl: `${appUrl}/candidate/applications/${txResult.applicationId}`,
    });
    sideEffects.push(
      sendEmail({
        to: txResult.candidateEmail,
        ...rendered,
      })
    );
  }

  const settled = await Promise.allSettled(sideEffects);
  for (const res of settled) {
    if (res.status === "rejected") {
      logger.error(
        { err: res.reason, applicationId: txResult.applicationId },
        "Post-commit side effect failed during rejectApplication"
      );
    }
  }

  return {
    applicationId: txResult.applicationId,
    jobId: txResult.jobId,
    lifecycleState: "rejected",
    rejectionReasonCode: input.rejectionReasonCode,
    closedAt: now,
    firstRespondedAt: txResult.firstRespondedAt,
    cancelledInterviewRoundsCount: txResult.cancelledInterviewRoundsCount,
    releasedAvailabilitySlotsCount: txResult.releasedAvailabilitySlotsCount,
    withdrawnOffersCount: txResult.withdrawnOffersCount,
  };
}
