import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  applicationEvents,
  applications,
  jobPipelineStages,
  jobs,
  members,
  notifications,
  offers,
  organizations,
  users,
  type JobStatus,
} from "@/db/schema";
import { expireOverdueOffersForApplication } from "@/features/ats/offers/queries";
import {
  formatOfferSalarySummary,
  formatVietnamDateLabel,
  formatVietnamDateTimeLabel,
  OFFER_HR_ROLES,
  OfferServiceError,
  resolveOfferExpiresAt,
  respondToOfferSchema,
  sendOfferSchema,
  withdrawOfferSchema,
  type OfferDto,
  type RespondToOfferInput,
  type RespondToOfferResult,
  type SendOfferInput,
  type SendOfferResult,
  type WithdrawOfferInput,
  type WithdrawOfferResult,
} from "@/features/ats/offers/schemas";
import { ForbiddenError, type OrgAccessContext } from "@/features/auth/guards";
import { getInFlightFreezeStatus } from "@/features/moderation/in-flight-guard";
import {
  renderOfferRespondedEmail,
  renderOfferSentEmail,
  renderOfferWithdrawnEmail,
} from "@/lib/email-templates";
import { getServerEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { sendEmail } from "@/lib/mail";
import { broadcastRealtimeEvent } from "@/lib/realtime";

export { expireOverdueOffersForApplication } from "@/features/ats/offers/queries";

function isOfferHrRole(role: string): boolean {
  return (OFFER_HR_ROLES as readonly string[]).includes(role);
}

function isPgUniqueViolation(error: unknown, constraintName?: string): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const err = error as {
    code?: string;
    constraint?: string;
    constraint_name?: string;
    cause?: unknown;
  };
  if (err.code === "23505") {
    const matchedConstraint = err.constraint_name ?? err.constraint;
    return !constraintName || matchedConstraint === constraintName;
  }
  if (err.cause && err.cause !== error) {
    return isPgUniqueViolation(err.cause, constraintName);
  }
  return false;
}

async function settlePostCommitTasks(
  tasks: readonly Promise<unknown>[],
  contextLabel: string,
  meta: Record<string, unknown>
): Promise<void> {
  const results = await Promise.allSettled(tasks);
  for (const res of results) {
    if (res.status === "rejected") {
      logger.error({ err: res.reason, ...meta }, `${contextLabel} side effect failed`);
    }
  }
}

/**
 * HR sends a timed Offer to an active candidate.
 * - HR roles (`owner` | `company_admin` | `recruiter`) only; `hiring_manager` -> 403.
 * - Commits lazy expiry first, then locks strictly `jobs` -> `applications` (`FOR UPDATE`).
 * - Catches partial unique index `uq_offers_one_pending_per_application` -> 409 OFFER_ALREADY_PENDING.
 * - Moves application to `offer` stage if configured, sets `first_responded_at`, logs `offer_sent`,
 *   notifies candidate, and awaits email + realtime broadcast post-commit.
 */
export async function sendOffer(
  ctx: OrgAccessContext,
  rawInput: SendOfferInput,
  now: Date = new Date()
): Promise<SendOfferResult> {
  if (!isOfferHrRole(ctx.member.role)) {
    throw new ForbiddenError("Chỉ Owner, Company Admin hoặc Recruiter mới được gửi Offer.");
  }

  const parsed = sendOfferSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new OfferServiceError(
      parsed.error.issues[0]?.message ?? "Dữ liệu Offer không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }
  const input = parsed.data;
  const expiresAt = resolveOfferExpiresAt(input, now);

  const [appLookup] = await db
    .select({
      id: applications.id,
      jobId: applications.jobId,
    })
    .from(applications)
    .where(
      and(
        eq(applications.id, input.applicationId),
        eq(applications.organizationId, ctx.organization.id)
      )
    )
    .limit(1);

  if (!appLookup) {
    throw new OfferServiceError(
      "Không tìm thấy đơn ứng tuyển trong workspace này.",
      404,
      "APPLICATION_NOT_FOUND"
    );
  }

  // Commit any overdue pending offer expiry BEFORE acquiring main locks.
  await expireOverdueOffersForApplication(appLookup.id, now);

  const salarySummary = formatOfferSalarySummary({
    salaryAmount: input.salaryAmount,
    salaryCurrency: input.salaryCurrency,
    salaryType: input.salaryType,
  });
  const nowIso = now.toISOString();

  let txResult: {
    offer: OfferDto;
    jobTitle: string;
    candidateEmail: string | null;
    candidateName: string;
  };

  try {
    txResult = await db.transaction(async (tx) => {
      // Strict lock order: jobs -> applications (deadlock-free with accept/withdraw).
      const [lockedJob] = await tx
        .select({
          id: jobs.id,
          title: jobs.title,
          headcount: jobs.headcount,
          hiredCount: jobs.hiredCount,
        })
        .from(jobs)
        .where(
          and(
            eq(jobs.id, appLookup.jobId),
            eq(jobs.organizationId, ctx.organization.id),
            isNull(jobs.deletedAt)
          )
        )
        .for("update");

      if (!lockedJob) {
        throw new OfferServiceError("Không tìm thấy tin tuyển dụng.", 404, "JOB_NOT_FOUND");
      }

      const [lockedApp] = await tx
        .select({
          id: applications.id,
          jobId: applications.jobId,
          candidateUserId: applications.candidateUserId,
          lifecycleState: applications.lifecycleState,
          currentStageId: applications.currentStageId,
        })
        .from(applications)
        .where(
          and(
            eq(applications.id, appLookup.id),
            eq(applications.organizationId, ctx.organization.id)
          )
        )
        .for("update");

      if (!lockedApp) {
        throw new OfferServiceError("Không tìm thấy đơn ứng tuyển.", 404, "APPLICATION_NOT_FOUND");
      }

      if (lockedApp.lifecycleState !== "active") {
        throw new OfferServiceError(
          "Chỉ có thể gửi Offer cho đơn ứng tuyển đang hoạt động.",
          409,
          "APPLICATION_NOT_ACTIVE"
        );
      }

      if (lockedJob.hiredCount >= lockedJob.headcount) {
        throw new OfferServiceError(
          "Vị trí này đã tuyển đủ số lượng nhân sự (headcount).",
          409,
          "JOB_HEADCOUNT_FILLED"
        );
      }

      const [insertedOffer] = await tx
        .insert(offers)
        .values({
          applicationId: lockedApp.id,
          createdByUserId: ctx.session.user.id,
          salaryAmount: input.salaryAmount,
          salaryCurrency: input.salaryCurrency,
          salaryType: input.salaryType,
          startDate: input.startDate ?? null,
          benefitsSummaryPlain: input.benefitsSummaryPlain ?? null,
          notesPlain: input.notesPlain ?? null,
          status: "pending",
          expiresAt,
          createdAt: now,
        })
        .returning();

      if (!insertedOffer) {
        throw new OfferServiceError("Không thể tạo Offer lúc này.", 500, "OFFER_INSERT_FAILED");
      }

      const [offerStage] = await tx
        .select({ id: jobPipelineStages.id })
        .from(jobPipelineStages)
        .where(
          and(eq(jobPipelineStages.jobId, lockedJob.id), eq(jobPipelineStages.stageType, "offer"))
        )
        .orderBy(asc(jobPipelineStages.sortOrder))
        .limit(1);

      const [candidateUser] = await tx
        .select({ name: users.name, email: users.email })
        .from(users)
        .where(eq(users.id, lockedApp.candidateUserId))
        .limit(1);

      await tx
        .update(applications)
        .set({
          currentStageId: offerStage?.id ?? lockedApp.currentStageId,
          firstRespondedAt: sql`COALESCE(${applications.firstRespondedAt}, ${nowIso}::timestamptz)`,
          updatedAt: now,
        })
        .where(eq(applications.id, lockedApp.id));

      await tx.insert(applicationEvents).values({
        applicationId: lockedApp.id,
        eventType: "offer_sent",
        visibility: "candidate_visible",
        actorUserId: ctx.session.user.id,
        payloadJson: {
          offerId: insertedOffer.id,
          salaryAmount: insertedOffer.salaryAmount,
          salaryCurrency: insertedOffer.salaryCurrency,
          salaryType: insertedOffer.salaryType,
          salarySummary,
          startDate: insertedOffer.startDate?.toISOString() ?? null,
          expiresAt: insertedOffer.expiresAt.toISOString(),
        },
        createdAt: now,
      });

      await tx.insert(notifications).values({
        userId: lockedApp.candidateUserId,
        type: "offer_sent",
        title: `Bạn nhận được Offer cho vị trí ${lockedJob.title}`,
        bodyPlain: `${ctx.organization.name} đã gửi đề nghị tuyển dụng (${salarySummary}). Hạn phản hồi: ${formatVietnamDateTimeLabel(expiresAt)}.`,
        actionUrl: `/candidate/applications/${lockedApp.id}`,
        payloadJson: {
          applicationId: lockedApp.id,
          offerId: insertedOffer.id,
          jobId: lockedJob.id,
        },
        createdAt: now,
      });

      return {
        offer: {
          id: insertedOffer.id,
          applicationId: insertedOffer.applicationId,
          createdByUserId: insertedOffer.createdByUserId,
          createdByName: ctx.session.user.name,
          salaryAmount: insertedOffer.salaryAmount,
          salaryCurrency: insertedOffer.salaryCurrency,
          salaryType: insertedOffer.salaryType,
          salarySummary,
          startDate: insertedOffer.startDate,
          benefitsSummaryPlain: insertedOffer.benefitsSummaryPlain,
          notesPlain: insertedOffer.notesPlain,
          status: insertedOffer.status,
          expiresAt: insertedOffer.expiresAt,
          respondedAt: insertedOffer.respondedAt,
          candidateResponseNote: insertedOffer.candidateResponseNote,
          createdAt: insertedOffer.createdAt,
        },
        jobTitle: lockedJob.title,
        candidateEmail: candidateUser?.email ?? null,
        candidateName: candidateUser?.name ?? "Ứng viên",
      };
    });
  } catch (error) {
    if (isPgUniqueViolation(error, "uq_offers_one_pending_per_application")) {
      throw new OfferServiceError(
        "Đơn ứng tuyển này đang có một Offer chờ phản hồi.",
        409,
        "OFFER_ALREADY_PENDING"
      );
    }
    throw error;
  }

  const appUrl = getServerEnv().APP_URL.replace(/\/+$/, "");
  const tasks: Promise<unknown>[] = [
    broadcastRealtimeEvent({
      topic: `app:${txResult.offer.applicationId}`,
      event: "offer_updated",
      payload: {
        applicationId: txResult.offer.applicationId,
        offerId: txResult.offer.id,
        status: txResult.offer.status,
        expiresAt: txResult.offer.expiresAt.toISOString(),
      },
    }),
  ];

  if (txResult.candidateEmail) {
    const email = renderOfferSentEmail({
      candidateName: txResult.candidateName,
      orgName: ctx.organization.name,
      jobTitle: txResult.jobTitle,
      salarySummary,
      startDateLabel: txResult.offer.startDate
        ? formatVietnamDateLabel(txResult.offer.startDate)
        : null,
      expiresAtLabel: formatVietnamDateTimeLabel(txResult.offer.expiresAt),
      benefitsSummaryPlain: txResult.offer.benefitsSummaryPlain,
      notesPlain: txResult.offer.notesPlain,
      offerUrl: `${appUrl}/candidate/applications/${txResult.offer.applicationId}`,
    });
    tasks.push(sendEmail({ to: txResult.candidateEmail, ...email }));
  }

  await settlePostCommitTasks(tasks, "sendOffer", {
    applicationId: txResult.offer.applicationId,
    offerId: txResult.offer.id,
  });

  return { offer: txResult.offer };
}

/**
 * HR withdraws a pending Offer.
 * - HR roles (`owner` | `company_admin` | `recruiter`) only; `hiring_manager` -> 403.
 * - Locks strictly `jobs` -> `applications` -> `offers` (`FOR UPDATE`).
 * - Updates status `'withdrawn'`, `responded_at = now`, logs `offer_withdrawn`, notifies candidate,
 *   and awaits email + realtime broadcast post-commit.
 */
export async function withdrawOffer(
  ctx: OrgAccessContext,
  offerIdOrInput: string | WithdrawOfferInput,
  now: Date = new Date()
): Promise<WithdrawOfferResult> {
  if (!isOfferHrRole(ctx.member.role)) {
    throw new ForbiddenError("Chỉ Owner, Company Admin hoặc Recruiter mới được thu hồi Offer.");
  }

  const normalizedRaw: WithdrawOfferInput =
    typeof offerIdOrInput === "string" ? { offerId: offerIdOrInput } : offerIdOrInput;
  const parsed = withdrawOfferSchema.safeParse(normalizedRaw);
  if (!parsed.success) {
    throw new OfferServiceError(
      parsed.error.issues[0]?.message ?? "Dữ liệu thu hồi Offer không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }
  const input = parsed.data;

  const [lookup] = await db
    .select({
      offerId: offers.id,
      applicationId: offers.applicationId,
      jobId: applications.jobId,
    })
    .from(offers)
    .innerJoin(applications, eq(offers.applicationId, applications.id))
    .where(and(eq(offers.id, input.offerId), eq(applications.organizationId, ctx.organization.id)))
    .limit(1);

  if (!lookup) {
    throw new OfferServiceError(
      "Không tìm thấy Offer trong workspace này.",
      404,
      "OFFER_NOT_FOUND"
    );
  }

  await expireOverdueOffersForApplication(lookup.applicationId, now);

  const txResult = await db.transaction(async (tx) => {
    // Strict lock order: jobs -> applications -> offers (deadlock-free).
    const [lockedJob] = await tx
      .select({ id: jobs.id, title: jobs.title })
      .from(jobs)
      .where(
        and(
          eq(jobs.id, lookup.jobId),
          eq(jobs.organizationId, ctx.organization.id),
          isNull(jobs.deletedAt)
        )
      )
      .for("update");

    if (!lockedJob) {
      throw new OfferServiceError("Không tìm thấy tin tuyển dụng.", 404, "JOB_NOT_FOUND");
    }

    const [lockedApp] = await tx
      .select({
        id: applications.id,
        candidateUserId: applications.candidateUserId,
      })
      .from(applications)
      .where(
        and(
          eq(applications.id, lookup.applicationId),
          eq(applications.organizationId, ctx.organization.id)
        )
      )
      .for("update");

    if (!lockedApp) {
      throw new OfferServiceError("Không tìm thấy đơn ứng tuyển.", 404, "APPLICATION_NOT_FOUND");
    }

    const [lockedOffer] = await tx
      .select({
        id: offers.id,
        status: offers.status,
      })
      .from(offers)
      .where(and(eq(offers.id, lookup.offerId), eq(offers.applicationId, lockedApp.id)))
      .for("update");

    if (!lockedOffer) {
      throw new OfferServiceError("Không tìm thấy Offer.", 404, "OFFER_NOT_FOUND");
    }

    if (lockedOffer.status === "expired") {
      throw new OfferServiceError("Offer đã hết hạn phản hồi.", 409, "OFFER_EXPIRED");
    }

    if (lockedOffer.status !== "pending") {
      throw new OfferServiceError(
        "Chỉ có thể thu hồi Offer đang ở trạng thái chờ phản hồi.",
        409,
        "OFFER_NOT_PENDING"
      );
    }

    await tx
      .update(offers)
      .set({
        status: "withdrawn",
        respondedAt: now,
      })
      .where(eq(offers.id, lockedOffer.id));

    await tx.insert(applicationEvents).values({
      applicationId: lockedApp.id,
      eventType: "offer_withdrawn",
      visibility: "candidate_visible",
      actorUserId: ctx.session.user.id,
      payloadJson: {
        offerId: lockedOffer.id,
        reasonPlain: input.reasonPlain ?? null,
      },
      createdAt: now,
    });

    const [candidateUser] = await tx
      .select({ name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, lockedApp.candidateUserId))
      .limit(1);

    await tx.insert(notifications).values({
      userId: lockedApp.candidateUserId,
      type: "offer_withdrawn",
      title: `Offer cho vị trí ${lockedJob.title} đã được thu hồi`,
      bodyPlain: input.reasonPlain
        ? `${ctx.organization.name} đã thu hồi Offer. Lý do: ${input.reasonPlain}`
        : `${ctx.organization.name} đã thu hồi đề nghị tuyển dụng đang chờ phản hồi.`,
      actionUrl: `/candidate/applications/${lockedApp.id}`,
      payloadJson: {
        applicationId: lockedApp.id,
        offerId: lockedOffer.id,
      },
      createdAt: now,
    });

    return {
      offerId: lockedOffer.id,
      applicationId: lockedApp.id,
      jobTitle: lockedJob.title,
      candidateName: candidateUser?.name ?? "Ứng viên",
      candidateEmail: candidateUser?.email ?? null,
    };
  });

  const appUrl = getServerEnv().APP_URL.replace(/\/+$/, "");
  const tasks: Promise<unknown>[] = [
    broadcastRealtimeEvent({
      topic: `app:${txResult.applicationId}`,
      event: "offer_updated",
      payload: {
        applicationId: txResult.applicationId,
        offerId: txResult.offerId,
        status: "withdrawn",
        respondedAt: now.toISOString(),
      },
    }),
  ];

  if (txResult.candidateEmail) {
    const email = renderOfferWithdrawnEmail({
      candidateName: txResult.candidateName,
      orgName: ctx.organization.name,
      jobTitle: txResult.jobTitle,
      reasonPlain: input.reasonPlain,
      detailUrl: `${appUrl}/candidate/applications/${txResult.applicationId}`,
    });
    tasks.push(sendEmail({ to: txResult.candidateEmail, ...email }));
  }

  await settlePostCommitTasks(tasks, "withdrawOffer", {
    applicationId: txResult.applicationId,
    offerId: txResult.offerId,
  });

  return {
    offerId: txResult.offerId,
    applicationId: txResult.applicationId,
    status: "withdrawn",
    respondedAt: now,
  };
}

interface RespondOfferTxOutcomeResponded {
  outcome: "accepted" | "declined";
  offerId: string;
  applicationId: string;
  lifecycleState: "hired" | "offer_declined";
  jobStatus: JobStatus;
  hiredCount: number;
  headcount: number;
  jobTitle: string;
  orgName: string;
  orgSlug: string;
  candidateName: string;
  hrEmails: Array<{ email: string; name: string }>;
}

type RespondOfferTxOutcome = { outcome: "expired" } | RespondOfferTxOutcomeResponded;

/**
 * Candidate accepts or declines a pending Offer.
 * - Commits lazy expiry first, then locks strictly `jobs` -> `applications` -> `offers` (`FOR UPDATE`).
 * - If overdue under lock, commits `status = 'expired'` + `offer_expired` and throws `409 OFFER_EXPIRED`.
 * - On `accept`: enforces `hired_count < headcount` (else `409 JOB_HEADCOUNT_FILLED`), increments
 *   `jobs.hired_count`, auto-closes job to `'closed_filled'` when full, transitions application to
 *   `'hired'` + `hired` stage, logs `offer_accepted` & `application_hired`, notifies HR.
 * - On `decline`: transitions application to `'offer_declined'` (strictly distinct from `'rejected'`),
 *   sets `closed_at = now` (triggering 30-day cooldown), logs `offer_declined`, notifies HR.
 */
export async function respondToOffer(
  userId: string,
  rawInput: RespondToOfferInput,
  now: Date = new Date()
): Promise<RespondToOfferResult> {
  const parsed = respondToOfferSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new OfferServiceError(
      parsed.error.issues[0]?.message ?? "Dữ liệu phản hồi Offer không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }
  const input = parsed.data;

  const [lookup] = await db
    .select({
      offerId: offers.id,
      applicationId: offers.applicationId,
      jobId: applications.jobId,
      candidateUserId: applications.candidateUserId,
    })
    .from(offers)
    .innerJoin(applications, eq(offers.applicationId, applications.id))
    .where(eq(offers.id, input.offerId))
    .limit(1);

  if (!lookup) {
    throw new OfferServiceError("Không tìm thấy Offer.", 404, "OFFER_NOT_FOUND");
  }

  if (lookup.candidateUserId !== userId) {
    throw new ForbiddenError("Bạn không có quyền phản hồi Offer này.");
  }

  // Commit any overdue expiry BEFORE acquiring main locks so expiry is never rolled back.
  await expireOverdueOffersForApplication(lookup.applicationId, now);

  const txOutcome: RespondOfferTxOutcome = await db.transaction(async (tx) => {
    // Strict lock order: jobs -> applications -> offers (zero deadlock invariant).
    const [lockedJob] = await tx
      .select({
        id: jobs.id,
        organizationId: jobs.organizationId,
        title: jobs.title,
        status: jobs.status,
        pausedByEmployer: jobs.pausedByEmployer,
        deletedAt: jobs.deletedAt,
        headcount: jobs.headcount,
        hiredCount: jobs.hiredCount,
      })
      .from(jobs)
      .where(eq(jobs.id, lookup.jobId))
      .for("update");

    if (!lockedJob) {
      throw new OfferServiceError("Không tìm thấy tin tuyển dụng.", 404, "JOB_NOT_FOUND");
    }

    const [lockedApp] = await tx
      .select({
        id: applications.id,
        organizationId: applications.organizationId,
        lifecycleState: applications.lifecycleState,
        currentStageId: applications.currentStageId,
      })
      .from(applications)
      .where(
        and(eq(applications.id, lookup.applicationId), eq(applications.candidateUserId, userId))
      )
      .for("update");

    if (!lockedApp) {
      throw new OfferServiceError("Không tìm thấy đơn ứng tuyển.", 404, "APPLICATION_NOT_FOUND");
    }

    const [lockedOffer] = await tx
      .select({
        id: offers.id,
        status: offers.status,
        expiresAt: offers.expiresAt,
      })
      .from(offers)
      .where(and(eq(offers.id, lookup.offerId), eq(offers.applicationId, lockedApp.id)))
      .for("update");

    if (!lockedOffer) {
      throw new OfferServiceError("Không tìm thấy Offer.", 404, "OFFER_NOT_FOUND");
    }

    // Handle microsecond boundary expiry under lock cleanly by committing `expired`.
    if (lockedOffer.status === "pending" && lockedOffer.expiresAt.getTime() <= now.getTime()) {
      await tx.update(offers).set({ status: "expired" }).where(eq(offers.id, lockedOffer.id));

      await tx.insert(applicationEvents).values({
        applicationId: lockedApp.id,
        eventType: "offer_expired",
        visibility: "candidate_visible",
        actorUserId: null,
        payloadJson: {
          offerId: lockedOffer.id,
          expiresAt: lockedOffer.expiresAt.toISOString(),
        },
        createdAt: now,
      });

      return { outcome: "expired" };
    }

    if (lockedOffer.status === "expired") {
      throw new OfferServiceError("Offer đã hết hạn phản hồi.", 409, "OFFER_EXPIRED");
    }

    if (lockedOffer.status !== "pending") {
      throw new OfferServiceError(
        "Offer này đã được phản hồi hoặc không còn hiệu lực.",
        409,
        "OFFER_NOT_PENDING"
      );
    }

    if (lockedApp.lifecycleState !== "active") {
      throw new OfferServiceError(
        "Đơn ứng tuyển không còn ở trạng thái đang hoạt động.",
        409,
        "APPLICATION_NOT_ACTIVE"
      );
    }

    // Plain non-locking SELECT on organizations (preserves jobs -> applications -> offers lock hierarchy)
    const [orgMeta] = await tx
      .select({
        name: organizations.name,
        slug: organizations.slug,
        verificationStatus: organizations.verificationStatus,
        bannedAt: organizations.bannedAt,
        deletedAt: organizations.deletedAt,
      })
      .from(organizations)
      .where(eq(organizations.id, lockedApp.organizationId))
      .limit(1);

    const [candidateUser] = await tx
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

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
          inArray(members.role, [...OFFER_HR_ROLES])
        )
      );

    const hrRecipients = new Map<string, { email: string; name: string }>();
    for (const row of hrRows) {
      if (row.userId !== userId) {
        hrRecipients.set(row.userId, { email: row.email, name: row.name });
      }
    }

    const orgName = orgMeta?.name ?? "doanh nghiệp";
    const orgSlug = orgMeta?.slug ?? "";
    const candidateName = candidateUser?.name ?? "Ứng viên";
    const responseNote = input.note ?? null;

    if (input.decision === "accept") {
      const freeze = getInFlightFreezeStatus({
        orgVerificationStatus: orgMeta ? orgMeta.verificationStatus : "pending",
        orgBannedAt: orgMeta ? orgMeta.bannedAt : null,
        orgDeletedAt: orgMeta ? orgMeta.deletedAt : new Date(0),
        jobStatus: lockedJob.status,
        jobPausedByEmployer: lockedJob.pausedByEmployer,
        jobDeletedAt: lockedJob.deletedAt,
      });
      if (freeze.isFrozen) {
        throw new OfferServiceError(
          freeze.message ??
            "Doanh nghiệp hoặc tin tuyển dụng đang tạm đóng băng kiểm duyệt nên không thể chấp nhận Offer.",
          403,
          "OFFER_FROZEN_BY_MODERATION"
        );
      }

      if (lockedJob.hiredCount >= lockedJob.headcount) {
        throw new OfferServiceError(
          "Vị trí này đã tuyển đủ số lượng nhân sự (headcount).",
          409,
          "JOB_HEADCOUNT_FILLED"
        );
      }

      const [hiredStage] = await tx
        .select({ id: jobPipelineStages.id })
        .from(jobPipelineStages)
        .where(
          and(eq(jobPipelineStages.jobId, lockedJob.id), eq(jobPipelineStages.stageType, "hired"))
        )
        .orderBy(asc(jobPipelineStages.sortOrder))
        .limit(1);

      const nextHiredCount = lockedJob.hiredCount + 1;
      const nextJobStatus: JobStatus =
        nextHiredCount >= lockedJob.headcount ? "closed_filled" : lockedJob.status;

      await tx
        .update(offers)
        .set({
          status: "accepted",
          respondedAt: now,
          candidateResponseNote: responseNote,
        })
        .where(eq(offers.id, lockedOffer.id));

      await tx
        .update(applications)
        .set({
          lifecycleState: "hired",
          currentStageId: hiredStage?.id ?? lockedApp.currentStageId,
          closedAt: now,
          updatedAt: now,
        })
        .where(eq(applications.id, lockedApp.id));

      await tx
        .update(jobs)
        .set({
          hiredCount: nextHiredCount,
          status: nextJobStatus,
          updatedAt: now,
        })
        .where(eq(jobs.id, lockedJob.id));

      await tx.insert(applicationEvents).values([
        {
          applicationId: lockedApp.id,
          eventType: "offer_accepted",
          visibility: "candidate_visible",
          actorUserId: userId,
          payloadJson: {
            offerId: lockedOffer.id,
            note: responseNote,
          },
          createdAt: now,
        },
        {
          applicationId: lockedApp.id,
          eventType: "application_hired",
          visibility: "candidate_visible",
          actorUserId: userId,
          payloadJson: {
            offerId: lockedOffer.id,
            jobId: lockedJob.id,
            hiredCount: nextHiredCount,
            headcount: lockedJob.headcount,
            jobClosedFilled: nextJobStatus === "closed_filled",
          },
          createdAt: now,
        },
      ]);

      if (hrRecipients.size > 0) {
        await tx.insert(notifications).values(
          Array.from(hrRecipients.keys()).map((hrUserId) => ({
            userId: hrUserId,
            type: "offer_accepted",
            title: `${candidateName} đã chấp nhận Offer — ${lockedJob.title}`,
            bodyPlain: responseNote
              ? `Ứng viên đã chấp nhận Offer. Lời nhắn: ${responseNote}`
              : `Ứng viên đã chấp nhận Offer (${nextHiredCount}/${lockedJob.headcount} headcount).`,
            actionUrl: orgSlug ? `/workspace/${orgSlug}/applicants` : "/workspace",
            payloadJson: {
              applicationId: lockedApp.id,
              offerId: lockedOffer.id,
              jobId: lockedJob.id,
            },
            createdAt: now,
          }))
        );
      }

      return {
        outcome: "accepted",
        offerId: lockedOffer.id,
        applicationId: lockedApp.id,
        lifecycleState: "hired",
        jobStatus: nextJobStatus,
        hiredCount: nextHiredCount,
        headcount: lockedJob.headcount,
        jobTitle: lockedJob.title,
        orgName,
        orgSlug,
        candidateName,
        hrEmails: Array.from(hrRecipients.values()),
      };
    }

    // Decline Offer: lifecycle_state = 'offer_declined' (strictly distinct from 'rejected').
    await tx
      .update(offers)
      .set({
        status: "declined",
        respondedAt: now,
        candidateResponseNote: responseNote,
      })
      .where(eq(offers.id, lockedOffer.id));

    await tx
      .update(applications)
      .set({
        lifecycleState: "offer_declined",
        closedAt: now,
        updatedAt: now,
      })
      .where(eq(applications.id, lockedApp.id));

    await tx.insert(applicationEvents).values({
      applicationId: lockedApp.id,
      eventType: "offer_declined",
      visibility: "candidate_visible",
      actorUserId: userId,
      payloadJson: {
        offerId: lockedOffer.id,
        note: responseNote,
      },
      createdAt: now,
    });

    if (hrRecipients.size > 0) {
      await tx.insert(notifications).values(
        Array.from(hrRecipients.keys()).map((hrUserId) => ({
          userId: hrUserId,
          type: "offer_declined",
          title: `${candidateName} đã từ chối Offer — ${lockedJob.title}`,
          bodyPlain: responseNote
            ? `Ứng viên đã từ chối Offer. Lời nhắn: ${responseNote}`
            : "Ứng viên đã từ chối đề nghị tuyển dụng.",
          actionUrl: orgSlug ? `/workspace/${orgSlug}/applicants` : "/workspace",
          payloadJson: {
            applicationId: lockedApp.id,
            offerId: lockedOffer.id,
            jobId: lockedJob.id,
          },
          createdAt: now,
        }))
      );
    }

    return {
      outcome: "declined",
      offerId: lockedOffer.id,
      applicationId: lockedApp.id,
      lifecycleState: "offer_declined",
      jobStatus: lockedJob.status,
      hiredCount: lockedJob.hiredCount,
      headcount: lockedJob.headcount,
      jobTitle: lockedJob.title,
      orgName,
      orgSlug,
      candidateName,
      hrEmails: Array.from(hrRecipients.values()),
    };
  });

  if (txOutcome.outcome === "expired") {
    throw new OfferServiceError("Offer đã hết hạn phản hồi.", 409, "OFFER_EXPIRED");
  }

  const appUrl = getServerEnv().APP_URL.replace(/\/+$/, "");
  const workspaceUrl = txOutcome.orgSlug
    ? `${appUrl}/workspace/${txOutcome.orgSlug}/applicants`
    : `${appUrl}/workspace`;

  const sideEffects: Promise<unknown>[] = [
    broadcastRealtimeEvent({
      topic: `app:${txOutcome.applicationId}`,
      event: "offer_updated",
      payload: {
        applicationId: txOutcome.applicationId,
        offerId: txOutcome.offerId,
        status: txOutcome.outcome,
        lifecycleState: txOutcome.lifecycleState,
        jobStatus: txOutcome.jobStatus,
        respondedAt: now.toISOString(),
      },
    }),
  ];

  for (const hr of txOutcome.hrEmails.slice(0, 5)) {
    const email = renderOfferRespondedEmail({
      recipientName: hr.name,
      candidateName: txOutcome.candidateName,
      orgName: txOutcome.orgName,
      jobTitle: txOutcome.jobTitle,
      decision: txOutcome.outcome,
      responseNotePlain: input.note ?? null,
      workspaceUrl,
    });
    sideEffects.push(sendEmail({ to: hr.email, ...email }));
  }

  await settlePostCommitTasks(sideEffects, "respondToOffer", {
    applicationId: txOutcome.applicationId,
    offerId: txOutcome.offerId,
    outcome: txOutcome.outcome,
  });

  return {
    offerId: txOutcome.offerId,
    applicationId: txOutcome.applicationId,
    status: txOutcome.outcome,
    lifecycleState: txOutcome.lifecycleState,
    jobStatus: txOutcome.jobStatus,
    hiredCount: txOutcome.hiredCount,
    headcount: txOutcome.headcount,
    respondedAt: now,
  };
}
