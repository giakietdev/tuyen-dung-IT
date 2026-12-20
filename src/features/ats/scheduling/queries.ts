import { and, asc, eq, gte, inArray, isNotNull, lte } from "drizzle-orm";
import { db } from "@/db";
import {
  applicationEvents,
  applications,
  interviewerAvailabilitySlots,
  interviewRoundInterviewers,
  interviewRounds,
  interviewSlotOptionLocks,
  interviewSlotOptions,
  jobCollaborators,
  jobs,
  organizations,
  users,
  type JobStatus,
  type OrgVerificationStatus,
} from "@/db/schema";
import type { JobAccessContext, OrgAccessContext } from "@/features/auth/guards";
import {
  listAvailabilitySlotsFilterSchema,
  SchedulingServiceError,
  uuidSchema,
  type AvailabilitySlotBookedRoundSummary,
  type AvailabilitySlotItem,
  type CandidateInterviewRoundItem,
  type InterviewRoundInterviewerItem,
  type InterviewRoundItem,
  type InterviewSlotOptionItem,
  type ListAvailabilitySlotsFilter,
} from "@/features/ats/scheduling/schemas";

export interface SchedulingQueryOptions {
  now?: Date;
}

/**
 * Commits lazy expiry for any overdue `awaiting_slot_pick` interview rounds belonging to an application.
 * Uses `FOR UPDATE SKIP LOCKED` so concurrent readers never deadlock or emit duplicate events.
 */
export async function expireOverdueRoundsForApplication(
  applicationId: string,
  now: Date = new Date()
): Promise<number> {
  return await db.transaction(async (tx) => {
    const overdueRounds = await tx
      .select({
        id: interviewRounds.id,
        roundNumber: interviewRounds.roundNumber,
        title: interviewRounds.title,
      })
      .from(interviewRounds)
      .where(
        and(
          eq(interviewRounds.applicationId, applicationId),
          eq(interviewRounds.status, "awaiting_slot_pick"),
          isNotNull(interviewRounds.invitationExpiresAt),
          lte(interviewRounds.invitationExpiresAt, now)
        )
      )
      .orderBy(asc(interviewRounds.id))
      .for("update", { skipLocked: true });

    if (overdueRounds.length === 0) {
      return 0;
    }

    const overdueIds = overdueRounds.map((round) => round.id);

    await tx
      .update(interviewRounds)
      .set({ status: "expired" })
      .where(
        and(
          inArray(interviewRounds.id, overdueIds),
          eq(interviewRounds.status, "awaiting_slot_pick")
        )
      );

    await tx
      .update(interviewSlotOptions)
      .set({ status: "expired" })
      .where(
        and(
          inArray(interviewSlotOptions.interviewRoundId, overdueIds),
          eq(interviewSlotOptions.status, "available")
        )
      );

    await tx.insert(applicationEvents).values(
      overdueRounds.map((round) => ({
        applicationId,
        eventType: "interview_invitation_expired",
        visibility: "candidate_visible" as const,
        actorUserId: null,
        payloadJson: {
          roundId: round.id,
          roundNumber: round.roundNumber,
          title: round.title,
          expiredAt: now.toISOString(),
        },
        createdAt: now,
      }))
    );

    return overdueRounds.length;
  });
}

async function hydrateRoundsForApplication(applicationId: string): Promise<InterviewRoundItem[]> {
  const roundRows = await db
    .select({
      id: interviewRounds.id,
      applicationId: interviewRounds.applicationId,
      stageId: interviewRounds.stageId,
      roundNumber: interviewRounds.roundNumber,
      title: interviewRounds.title,
      locationType: interviewRounds.locationType,
      meetingLink: interviewRounds.meetingLink,
      locationAddress: interviewRounds.locationAddress,
      notesPlain: interviewRounds.notesPlain,
      status: interviewRounds.status,
      scheduledStartAt: interviewRounds.scheduledStartAt,
      scheduledEndAt: interviewRounds.scheduledEndAt,
      icsUid: interviewRounds.icsUid,
      icsSequence: interviewRounds.icsSequence,
      minNoticeHours: interviewRounds.minNoticeHours,
      invitationExpiresAt: interviewRounds.invitationExpiresAt,
      reminder24hSentAt: interviewRounds.reminder24hSentAt,
      reminder2hSentAt: interviewRounds.reminder2hSentAt,
      createdByUserId: interviewRounds.createdByUserId,
      createdAt: interviewRounds.createdAt,
    })
    .from(interviewRounds)
    .where(eq(interviewRounds.applicationId, applicationId))
    .orderBy(asc(interviewRounds.roundNumber), asc(interviewRounds.createdAt));

  if (roundRows.length === 0) {
    return [];
  }

  const roundIds = roundRows.map((round) => round.id);

  const [interviewerRows, optionRows] = await Promise.all([
    db
      .select({
        interviewRoundId: interviewRoundInterviewers.interviewRoundId,
        userId: users.id,
        name: users.name,
        email: users.email,
        avatarUrl: users.avatarUrl,
      })
      .from(interviewRoundInterviewers)
      .innerJoin(users, eq(interviewRoundInterviewers.interviewerUserId, users.id))
      .where(inArray(interviewRoundInterviewers.interviewRoundId, roundIds))
      .orderBy(asc(users.name)),
    db
      .select({
        id: interviewSlotOptions.id,
        interviewRoundId: interviewSlotOptions.interviewRoundId,
        startAt: interviewSlotOptions.startAt,
        endAt: interviewSlotOptions.endAt,
        status: interviewSlotOptions.status,
      })
      .from(interviewSlotOptions)
      .where(inArray(interviewSlotOptions.interviewRoundId, roundIds))
      .orderBy(asc(interviewSlotOptions.startAt), asc(interviewSlotOptions.id)),
  ]);

  const optionIds = optionRows.map((opt) => opt.id);
  const lockRows =
    optionIds.length > 0
      ? await db
          .select({
            slotOptionId: interviewSlotOptionLocks.slotOptionId,
            availabilitySlotId: interviewSlotOptionLocks.availabilitySlotId,
          })
          .from(interviewSlotOptionLocks)
          .where(inArray(interviewSlotOptionLocks.slotOptionId, optionIds))
          .orderBy(asc(interviewSlotOptionLocks.availabilitySlotId))
      : [];

  const locksByOptionId = new Map<string, string[]>();
  for (const lock of lockRows) {
    const existing = locksByOptionId.get(lock.slotOptionId);
    if (existing) {
      existing.push(lock.availabilitySlotId);
    } else {
      locksByOptionId.set(lock.slotOptionId, [lock.availabilitySlotId]);
    }
  }

  const interviewersByRoundId = new Map<string, InterviewRoundInterviewerItem[]>();
  for (const row of interviewerRows) {
    const list = interviewersByRoundId.get(row.interviewRoundId) ?? [];
    list.push({
      userId: row.userId,
      name: row.name,
      email: row.email,
      avatarUrl: row.avatarUrl,
    });
    interviewersByRoundId.set(row.interviewRoundId, list);
  }

  const optionsByRoundId = new Map<string, InterviewSlotOptionItem[]>();
  for (const opt of optionRows) {
    const list = optionsByRoundId.get(opt.interviewRoundId) ?? [];
    list.push({
      id: opt.id,
      startAt: opt.startAt,
      endAt: opt.endAt,
      status: opt.status,
      availabilitySlotIds: locksByOptionId.get(opt.id) ?? [],
    });
    optionsByRoundId.set(opt.interviewRoundId, list);
  }

  return roundRows.map((round) => ({
    ...round,
    interviewers: interviewersByRoundId.get(round.id) ?? [],
    slotOptions: optionsByRoundId.get(round.id) ?? [],
  }));
}

/**
 * Lists interviewer availability slots for the current workspace.
 * - `hiring_manager`: restricted to own slots by default (403 if requesting another member).
 * - `owner | company_admin | recruiter`: can view org-wide interviewer slots with booked round summaries.
 */
export async function listAvailabilitySlots(
  ctx: OrgAccessContext,
  rawFilter?: ListAvailabilitySlotsFilter
): Promise<AvailabilitySlotItem[]> {
  const parsed = listAvailabilitySlotsFilterSchema.safeParse(rawFilter ?? {});
  if (!parsed.success) {
    throw new SchedulingServiceError(
      parsed.error.issues[0]?.message ?? "Bộ lọc khung giờ không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }

  const filter = parsed.data;
  const isHiringManager = ctx.member.role === "hiring_manager";

  if (
    isHiringManager &&
    filter.interviewerUserId &&
    filter.interviewerUserId !== ctx.session.user.id
  ) {
    throw new SchedulingServiceError(
      "Hiring Manager chỉ có thể xem khung giờ trống của chính mình.",
      403,
      "FORBIDDEN"
    );
  }

  const targetInterviewerId = isHiringManager
    ? ctx.session.user.id
    : filter.interviewerUserId;

  const conditions = [eq(interviewerAvailabilitySlots.organizationId, ctx.organization.id)];

  if (targetInterviewerId) {
    conditions.push(eq(interviewerAvailabilitySlots.interviewerUserId, targetInterviewerId));
  }

  if (filter.status) {
    const statuses = Array.isArray(filter.status) ? filter.status : [filter.status];
    conditions.push(inArray(interviewerAvailabilitySlots.status, statuses));
  }

  if (filter.from) {
    conditions.push(gte(interviewerAvailabilitySlots.endAt, filter.from));
  }

  if (filter.to) {
    conditions.push(lte(interviewerAvailabilitySlots.startAt, filter.to));
  }

  const slotRows = await db
    .select({
      id: interviewerAvailabilitySlots.id,
      organizationId: interviewerAvailabilitySlots.organizationId,
      interviewerUserId: interviewerAvailabilitySlots.interviewerUserId,
      interviewerName: users.name,
      interviewerEmail: users.email,
      startAt: interviewerAvailabilitySlots.startAt,
      endAt: interviewerAvailabilitySlots.endAt,
      status: interviewerAvailabilitySlots.status,
      bookedByRoundId: interviewerAvailabilitySlots.bookedByRoundId,
      createdAt: interviewerAvailabilitySlots.createdAt,
    })
    .from(interviewerAvailabilitySlots)
    .innerJoin(users, eq(interviewerAvailabilitySlots.interviewerUserId, users.id))
    .where(and(...conditions))
    .orderBy(asc(interviewerAvailabilitySlots.startAt), asc(interviewerAvailabilitySlots.id));

  const bookedRoundIds = Array.from(
    new Set(
      slotRows
        .map((row) => row.bookedByRoundId)
        .filter((roundId): roundId is string => roundId !== null)
    )
  );

  const bookedRoundMap = new Map<string, AvailabilitySlotBookedRoundSummary>();
  if (bookedRoundIds.length > 0) {
    const roundSummaries = await db
      .select({
        roundId: interviewRounds.id,
        applicationId: interviewRounds.applicationId,
        roundNumber: interviewRounds.roundNumber,
        title: interviewRounds.title,
        status: interviewRounds.status,
        scheduledStartAt: interviewRounds.scheduledStartAt,
        scheduledEndAt: interviewRounds.scheduledEndAt,
        candidateName: users.name,
        jobTitle: jobs.title,
      })
      .from(interviewRounds)
      .innerJoin(applications, eq(interviewRounds.applicationId, applications.id))
      .innerJoin(jobs, eq(applications.jobId, jobs.id))
      .innerJoin(users, eq(applications.candidateUserId, users.id))
      .where(
        and(
          inArray(interviewRounds.id, bookedRoundIds),
          eq(applications.organizationId, ctx.organization.id)
        )
      );

    for (const summary of roundSummaries) {
      bookedRoundMap.set(summary.roundId, summary);
    }
  }

  return slotRows.map((row) => ({
    ...row,
    bookedRound: row.bookedByRoundId ? (bookedRoundMap.get(row.bookedByRoundId) ?? null) : null,
  }));
}

/**
 * Lists interview rounds for an application within an organization workspace.
 * Enforces URL-scoped tenant isolation and job-collaborator access for `hiring_manager`
 * (mirroring `requireJobAccess`), plus committed lazy expiry of overdue invitations.
 */
export async function listJobApplicationInterviewRounds(
  ctx: OrgAccessContext | JobAccessContext,
  applicationId: string,
  options: SchedulingQueryOptions = {}
): Promise<InterviewRoundItem[]> {
  if (!uuidSchema.safeParse(applicationId).success) {
    throw new SchedulingServiceError("Mã đơn ứng tuyển không hợp lệ.", 400, "VALIDATION_ERROR");
  }

  const [app] = await db
    .select({
      id: applications.id,
      jobId: applications.jobId,
      organizationId: applications.organizationId,
    })
    .from(applications)
    .where(
      and(
        eq(applications.id, applicationId),
        eq(applications.organizationId, ctx.organization.id)
      )
    )
    .limit(1);

  if (!app) {
    throw new SchedulingServiceError(
      "Không tìm thấy đơn ứng tuyển trong workspace này.",
      404,
      "APPLICATION_NOT_FOUND"
    );
  }

  if ("job" in ctx && ctx.job.id !== app.jobId) {
    throw new SchedulingServiceError(
      "Đơn ứng tuyển không thuộc tin tuyển dụng đang xem.",
      403,
      "FORBIDDEN"
    );
  }

  if (ctx.member.role === "hiring_manager" && !("job" in ctx)) {
    const [collaborator] = await db
      .select({ role: jobCollaborators.role })
      .from(jobCollaborators)
      .where(
        and(
          eq(jobCollaborators.jobId, app.jobId),
          eq(jobCollaborators.userId, ctx.session.user.id)
        )
      )
      .limit(1);

    if (!collaborator) {
      throw new SchedulingServiceError(
        "Hiring Manager chỉ có thể xem lịch phỏng vấn của tin tuyển dụng được phân công.",
        403,
        "FORBIDDEN"
      );
    }
  }

  const now = options.now ?? new Date();
  await expireOverdueRoundsForApplication(app.id, now);

  return await hydrateRoundsForApplication(app.id);
}

/**
 * Lists interview rounds for a candidate's own application.
 * Enforces strict ownership and commits lazy expiry for any overdue `awaiting_slot_pick` rounds.
 */
export async function listCandidateInterviewRounds(
  userId: string,
  applicationId: string,
  options: SchedulingQueryOptions = {}
): Promise<CandidateInterviewRoundItem[]> {
  if (!uuidSchema.safeParse(applicationId).success) {
    throw new SchedulingServiceError("Mã đơn ứng tuyển không hợp lệ.", 400, "VALIDATION_ERROR");
  }

  const [app] = await db
    .select({
      id: applications.id,
      candidateUserId: applications.candidateUserId,
    })
    .from(applications)
    .where(
      and(eq(applications.id, applicationId), eq(applications.candidateUserId, userId))
    )
    .limit(1);

  if (!app) {
    throw new SchedulingServiceError(
      "Không tìm thấy đơn ứng tuyển của bạn.",
      404,
      "APPLICATION_NOT_FOUND"
    );
  }

  const now = options.now ?? new Date();
  await expireOverdueRoundsForApplication(app.id, now);

  const rounds = await hydrateRoundsForApplication(app.id);
  return rounds.map((round) => ({
    id: round.id,
    applicationId: round.applicationId,
    roundNumber: round.roundNumber,
    title: round.title,
    locationType: round.locationType,
    meetingLink: round.meetingLink,
    locationAddress: round.locationAddress,
    notesPlain: round.notesPlain,
    status: round.status,
    scheduledStartAt: round.scheduledStartAt,
    scheduledEndAt: round.scheduledEndAt,
    icsUid: round.icsUid,
    icsSequence: round.icsSequence,
    minNoticeHours: round.minNoticeHours,
    invitationExpiresAt: round.invitationExpiresAt,
    createdAt: round.createdAt,
    interviewers: round.interviewers.map(({ userId: interviewerId, name, avatarUrl }) => ({
      userId: interviewerId,
      name,
      avatarUrl,
    })),
    slotOptions: round.slotOptions.map(({ id, startAt, endAt, status }) => ({
      id,
      startAt,
      endAt,
      status,
    })),
  }));
}

export interface InterviewRoundIcsRecord {
  roundId: string;
  applicationId: string;
  jobId: string;
  organizationId: string;
  orgSlug: string;
  orgName: string;
  orgVerificationStatus: OrgVerificationStatus;
  orgBannedAt: Date | null;
  orgDeletedAt: Date | null;
  jobTitle: string;
  jobStatus: JobStatus;
  jobPausedByEmployer: boolean;
  jobDeletedAt: Date | null;
  candidateUserId: string;
  candidateName: string;
  candidateEmail: string;
  roundNumber: number;
  title: string;
  locationType: InterviewRoundItem["locationType"];
  meetingLink: string | null;
  locationAddress: string | null;
  notesPlain: string | null;
  status: InterviewRoundItem["status"];
  scheduledStartAt: Date | null;
  scheduledEndAt: Date | null;
  icsUid: string;
  icsSequence: number;
  interviewers: Array<{ userId: string; name: string; email: string }>;
}

/**
 * Loads full interview round metadata needed to authorize and render an RFC 5545 `.ics` file.
 */
export async function getInterviewRoundIcsRecord(
  roundId: string
): Promise<InterviewRoundIcsRecord | null> {
  if (!uuidSchema.safeParse(roundId).success) {
    return null;
  }

  const [row] = await db
    .select({
      roundId: interviewRounds.id,
      applicationId: interviewRounds.applicationId,
      jobId: applications.jobId,
      organizationId: applications.organizationId,
      orgSlug: organizations.slug,
      orgName: organizations.name,
      orgVerificationStatus: organizations.verificationStatus,
      orgBannedAt: organizations.bannedAt,
      orgDeletedAt: organizations.deletedAt,
      jobTitle: jobs.title,
      jobStatus: jobs.status,
      jobPausedByEmployer: jobs.pausedByEmployer,
      jobDeletedAt: jobs.deletedAt,
      candidateUserId: applications.candidateUserId,
      candidateName: users.name,
      candidateEmail: users.email,
      roundNumber: interviewRounds.roundNumber,
      title: interviewRounds.title,
      locationType: interviewRounds.locationType,
      meetingLink: interviewRounds.meetingLink,
      locationAddress: interviewRounds.locationAddress,
      notesPlain: interviewRounds.notesPlain,
      status: interviewRounds.status,
      scheduledStartAt: interviewRounds.scheduledStartAt,
      scheduledEndAt: interviewRounds.scheduledEndAt,
      icsUid: interviewRounds.icsUid,
      icsSequence: interviewRounds.icsSequence,
    })
    .from(interviewRounds)
    .innerJoin(applications, eq(interviewRounds.applicationId, applications.id))
    .innerJoin(jobs, eq(applications.jobId, jobs.id))
    .innerJoin(organizations, eq(applications.organizationId, organizations.id))
    .innerJoin(users, eq(applications.candidateUserId, users.id))
    .where(eq(interviewRounds.id, roundId))
    .limit(1);

  if (!row) {
    return null;
  }

  const interviewers = await db
    .select({
      userId: users.id,
      name: users.name,
      email: users.email,
    })
    .from(interviewRoundInterviewers)
    .innerJoin(users, eq(interviewRoundInterviewers.interviewerUserId, users.id))
    .where(eq(interviewRoundInterviewers.interviewRoundId, roundId))
    .orderBy(asc(users.name));

  return {
    ...row,
    interviewers,
  };
}
