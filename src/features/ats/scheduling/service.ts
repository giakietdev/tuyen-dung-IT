import crypto from "node:crypto";
import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  applicationEvents,
  applications,
  interviewerAvailabilitySlots,
  interviewRoundInterviewers,
  interviewRounds,
  interviewSlotOptionLocks,
  interviewSlotOptions,
  jobPipelineStages,
  jobs,
  members,
  notifications,
  offers,
  organizations,
  users,
  type InterviewLocationType,
  type OrgRole,
} from "@/db/schema";
import type { OrgAccessContext } from "@/features/auth/guards";
import type { InterviewRoundIcsRecord } from "@/features/ats/scheduling/queries";
import { getInFlightFreezeStatus } from "@/features/moderation/in-flight-guard";
import {
  ATS_HR_ROLES,
  cancelAvailabilitySlotSchema,
  cancelInterviewRoundSchema,
  completeInterviewRoundSchema,
  createAvailabilitySlotSchema,
  createAvailabilitySlotsBatchSchema,
  createInterviewRoundSchema,
  MAX_SLOT_DURATION_MINUTES,
  MIN_SLOT_DURATION_MINUTES,
  ORG_ADMIN_ROLES,
  requestRescheduleInterviewRoundSchema,
  SchedulingServiceError,
  selectInterviewSlotOptionSchema,
  type CancelAvailabilitySlotResult,
  type CancelInterviewRoundResult,
  type CompleteInterviewRoundResult,
  type CreatedAvailabilitySlotResult,
  type CreateAvailabilitySlotInput,
  type CreateInterviewRoundInput,
  type CreateInterviewRoundResult,
  type ProcessInterviewRemindersResult,
  type RequestRescheduleInterviewRoundInput,
  type RequestRescheduleInterviewRoundResult,
  type SelectInterviewSlotOptionInput,
  type SelectInterviewSlotOptionResult,
} from "@/features/ats/scheduling/schemas";
import { APP_DOMAIN, DEFAULT_INTERVIEW_INVITE_EXPIRY_DAYS } from "@/lib/constants";
import {
  renderInterviewCancelledEmail,
  renderInterviewConfirmedEmail,
  renderInterviewInviteEmail,
  renderInterviewReminderEmail,
} from "@/lib/email-templates";
import { getServerEnv } from "@/lib/env";
import { generateInterviewIcs, type IcsAttendee } from "@/lib/ics";
import { logger } from "@/lib/logger";
import { sendEmail, type EmailAttachment } from "@/lib/mail";
import { broadcastRealtimeEvent } from "@/lib/realtime";

export { ATS_HR_ROLES, ORG_ADMIN_ROLES, SchedulingServiceError };

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const MINUTE_MS = 60 * 1000;
const CRON_EXPIRY_BATCH_LIMIT = 100;
const CRON_REMINDER_BATCH_LIMIT = 50;
const CANCELLABLE_ROUND_STATUSES = [
  "awaiting_slot_pick",
  "scheduled",
  "reschedule_requested",
] as const;

export interface SchedulingServiceOptions {
  now?: Date;
}

function isHrRole(role: OrgRole): boolean {
  return (ATS_HR_ROLES as readonly string[]).includes(role);
}

function isOrgAdminRole(role: OrgRole): boolean {
  return (ORG_ADMIN_ROLES as readonly string[]).includes(role);
}

function assertHrRole(ctx: OrgAccessContext): void {
  if (!isHrRole(ctx.member.role)) {
    throw new SchedulingServiceError(
      "Chỉ Owner, Company Admin hoặc HR Recruiter mới có quyền thực hiện thao tác này.",
      403,
      "FORBIDDEN"
    );
  }
}

function getPgErrorInfo(error: unknown): { code?: string; constraint?: string } {
  if (!error || typeof error !== "object") {
    return {};
  }
  const err = error as {
    code?: unknown;
    constraint?: unknown;
    constraint_name?: unknown;
    cause?: { code?: unknown; constraint?: unknown; constraint_name?: unknown };
  };
  const code =
    typeof err.code === "string"
      ? err.code
      : typeof err.cause?.code === "string"
        ? err.cause.code
        : undefined;
  const constraint =
    typeof err.constraint === "string"
      ? err.constraint
      : typeof err.constraint_name === "string"
        ? err.constraint_name
        : typeof err.cause?.constraint === "string"
          ? err.cause.constraint
          : typeof err.cause?.constraint_name === "string"
            ? err.cause.constraint_name
            : undefined;

  return { code, constraint };
}

function isSlotOverlapPgError(error: unknown): boolean {
  const { code, constraint } = getPgErrorInfo(error);
  return code === "23P01" || constraint === "excl_no_overlapping_interviewer_slots";
}

function getAppBaseUrl(): string {
  return getServerEnv().APP_URL.replace(/\/+$/, "");
}

function getOrganizerEmail(): string {
  const mailFrom = getServerEnv().MAIL_FROM;
  const angleMatch = /<([^>\s]+)>/.exec(mailFrom);
  if (angleMatch?.[1]) {
    return angleMatch[1];
  }
  return `no-reply@${APP_DOMAIN}`;
}

function formatVietnamDateTime(date: Date): string {
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(date);
}

function formatInterviewRangeLabel(startAt: Date, endAt: Date): string {
  const startLabel = formatVietnamDateTime(startAt);
  const endTimeLabel = new Intl.DateTimeFormat("vi-VN", {
    timeStyle: "short",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(endAt);
  return `${startLabel} – ${endTimeLabel} (GMT+7)`;
}

function formatLocationLabel(
  locationType: InterviewLocationType,
  meetingLink: string | null,
  locationAddress: string | null
): string {
  if (locationType === "online") {
    return meetingLink ? "Phỏng vấn trực tuyến (Online)" : "Phỏng vấn trực tuyến";
  }
  return locationAddress ?? "Phỏng vấn trực tiếp tại văn phòng";
}

function formatIcsLocation(
  locationType: InterviewLocationType,
  meetingLink: string | null,
  locationAddress: string | null
): string {
  if (locationType === "online") {
    return meetingLink ?? "Online";
  }
  return locationAddress ?? "Offline";
}

function buildRoundIcsAttachment(params: {
  uid: string;
  sequence: number;
  method: "REQUEST" | "CANCEL";
  roundNumber: number;
  roundTitle: string;
  jobTitle: string;
  orgName: string;
  candidateName: string;
  locationType: InterviewLocationType;
  meetingLink: string | null;
  locationAddress: string | null;
  notesPlain: string | null;
  startAt: Date;
  endAt: Date;
  attendees: readonly IcsAttendee[];
  dtStamp?: Date;
}): { icsContent: string; attachment: EmailAttachment } {
  const descriptionParts = [
    `Vị trí: ${params.jobTitle}`,
    `Vòng phỏng vấn: ${params.roundTitle} (Vòng ${params.roundNumber})`,
    `Ứng viên: ${params.candidateName}`,
    `Doanh nghiệp: ${params.orgName}`,
  ];
  if (params.meetingLink) {
    descriptionParts.push(`Liên kết họp: ${params.meetingLink}`);
  }
  if (params.locationAddress) {
    descriptionParts.push(`Địa chỉ: ${params.locationAddress}`);
  }
  if (params.notesPlain) {
    descriptionParts.push(`Ghi chú: ${params.notesPlain}`);
  }

  const icsContent = generateInterviewIcs({
    uid: params.uid,
    sequence: params.sequence,
    method: params.method,
    summary: `[${params.orgName}] ${params.roundTitle} — ${params.jobTitle}`,
    description: descriptionParts.join("\n"),
    location: formatIcsLocation(params.locationType, params.meetingLink, params.locationAddress),
    startAt: params.startAt,
    endAt: params.endAt,
    organizerName: `${params.orgName} (VN.ITJobs)`,
    organizerEmail: getOrganizerEmail(),
    attendees: params.attendees,
    dtStamp: params.dtStamp,
  });

  return {
    icsContent,
    attachment: {
      filename: `interview-round-${params.roundNumber}.ics`,
      content: icsContent,
      contentType: `text/calendar; charset=utf-8; method=${params.method}`,
    },
  };
}

/**
 * Generates an RFC 5545 `.ics` string for an authorized interview round record.
 */
export function buildInterviewRoundIcsDocument(
  record: InterviewRoundIcsRecord,
  dtStamp: Date = new Date()
): string {
  if (!record.scheduledStartAt || !record.scheduledEndAt) {
    throw new SchedulingServiceError(
      "Vòng phỏng vấn chưa có khung giờ cụ thể để xuất tệp lịch .ics.",
      409,
      "ROUND_NOT_SCHEDULED"
    );
  }

  const attendeeMap = new Map<string, IcsAttendee>();
  attendeeMap.set(record.candidateEmail.toLowerCase(), {
    name: record.candidateName,
    email: record.candidateEmail,
  });
  for (const interviewer of record.interviewers) {
    attendeeMap.set(interviewer.email.toLowerCase(), {
      name: interviewer.name,
      email: interviewer.email,
    });
  }

  const method = record.status === "cancelled" ? "CANCEL" : "REQUEST";
  const { icsContent } = buildRoundIcsAttachment({
    uid: record.icsUid,
    sequence: record.icsSequence,
    method,
    roundNumber: record.roundNumber,
    roundTitle: record.title,
    jobTitle: record.jobTitle,
    orgName: record.orgName,
    candidateName: record.candidateName,
    locationType: record.locationType,
    meetingLink: record.meetingLink,
    locationAddress: record.locationAddress,
    notesPlain: record.notesPlain,
    startAt: record.scheduledStartAt,
    endAt: record.scheduledEndAt,
    attendees: Array.from(attendeeMap.values()),
    dtStamp,
  });

  return icsContent;
}

async function assertOrgMembersExist(orgId: string, userIds: readonly string[]): Promise<void> {
  const uniqueIds = Array.from(new Set(userIds));
  if (uniqueIds.length === 0) {
    return;
  }

  const memberRows = await db
    .select({ userId: members.userId })
    .from(members)
    .where(and(eq(members.organizationId, orgId), inArray(members.userId, uniqueIds)));

  if (memberRows.length !== uniqueIds.length) {
    throw new SchedulingServiceError(
      "Một hoặc nhiều người phỏng vấn không thuộc workspace của doanh nghiệp này.",
      400,
      "INTERVIEWER_NOT_IN_ORG"
    );
  }
}

async function awaitSideEffectsQuietly(
  tasks: readonly Promise<unknown>[],
  contextLabel: string,
  meta: Record<string, unknown>
): Promise<void> {
  if (tasks.length === 0) {
    return;
  }
  const results = await Promise.allSettled(tasks);
  for (const result of results) {
    if (result.status === "rejected") {
      logger.error({ err: result.reason, ...meta }, `${contextLabel} side effect failed`);
    }
  }
}

/**
 * Creates a single open interviewer availability slot.
 * Enforces duration 15..480 min and translates Postgres GiST `23P01` overlaps to `409 AVAILABILITY_SLOT_OVERLAP`.
 */
export async function createAvailabilitySlot(
  ctx: OrgAccessContext,
  rawInput: CreateAvailabilitySlotInput
): Promise<CreatedAvailabilitySlotResult> {
  const parsed = createAvailabilitySlotSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new SchedulingServiceError(
      parsed.error.issues[0]?.message ?? "Thông tin khung giờ trống không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }

  const data = parsed.data;
  const targetInterviewerId = data.interviewerUserId ?? ctx.session.user.id;

  if (targetInterviewerId !== ctx.session.user.id) {
    assertHrRole(ctx);
    await assertOrgMembersExist(ctx.organization.id, [targetInterviewerId]);
  }

  try {
    const [created] = await db
      .insert(interviewerAvailabilitySlots)
      .values({
        organizationId: ctx.organization.id,
        interviewerUserId: targetInterviewerId,
        startAt: data.startAt,
        endAt: data.endAt,
        status: "open",
      })
      .returning({
        id: interviewerAvailabilitySlots.id,
        organizationId: interviewerAvailabilitySlots.organizationId,
        interviewerUserId: interviewerAvailabilitySlots.interviewerUserId,
        startAt: interviewerAvailabilitySlots.startAt,
        endAt: interviewerAvailabilitySlots.endAt,
        status: interviewerAvailabilitySlots.status,
        createdAt: interviewerAvailabilitySlots.createdAt,
      });

    if (!created) {
      throw new SchedulingServiceError(
        "Không thể tạo khung giờ trống lúc này.",
        500,
        "SLOT_CREATE_FAILED"
      );
    }

    return created;
  } catch (error) {
    if (isSlotOverlapPgError(error)) {
      throw new SchedulingServiceError(
        "Khung giờ trống bị trùng với một lịch đã tồn tại của người phỏng vấn.",
        409,
        "AVAILABILITY_SLOT_OVERLAP"
      );
    }
    throw error;
  }
}

/**
 * Atomically creates multiple open interviewer availability slots in a single transaction.
 * Rolls back all rows and returns `409 AVAILABILITY_SLOT_OVERLAP` if any slot hits GiST `23P01`.
 */
export async function createAvailabilitySlotsBatch(
  ctx: OrgAccessContext,
  rawInputs: readonly CreateAvailabilitySlotInput[]
): Promise<CreatedAvailabilitySlotResult[]> {
  const parsed = createAvailabilitySlotsBatchSchema.safeParse(rawInputs);
  if (!parsed.success) {
    throw new SchedulingServiceError(
      parsed.error.issues[0]?.message ?? "Danh sách khung giờ trống không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }

  const rowsToInsert = parsed.data.map((item) => ({
    organizationId: ctx.organization.id,
    interviewerUserId: item.interviewerUserId ?? ctx.session.user.id,
    startAt: item.startAt,
    endAt: item.endAt,
    status: "open" as const,
  }));

  const otherInterviewerIds = Array.from(
    new Set(
      rowsToInsert.map((row) => row.interviewerUserId).filter((id) => id !== ctx.session.user.id)
    )
  );

  if (otherInterviewerIds.length > 0) {
    assertHrRole(ctx);
    await assertOrgMembersExist(ctx.organization.id, otherInterviewerIds);
  }

  try {
    return await db.transaction(async (tx) => {
      return await tx.insert(interviewerAvailabilitySlots).values(rowsToInsert).returning({
        id: interviewerAvailabilitySlots.id,
        organizationId: interviewerAvailabilitySlots.organizationId,
        interviewerUserId: interviewerAvailabilitySlots.interviewerUserId,
        startAt: interviewerAvailabilitySlots.startAt,
        endAt: interviewerAvailabilitySlots.endAt,
        status: interviewerAvailabilitySlots.status,
        createdAt: interviewerAvailabilitySlots.createdAt,
      });
    });
  } catch (error) {
    if (isSlotOverlapPgError(error)) {
      throw new SchedulingServiceError(
        "Một hoặc nhiều khung giờ trống bị trùng với lịch đã có của người phỏng vấn.",
        409,
        "AVAILABILITY_SLOT_OVERLAP"
      );
    }
    throw error;
  }
}

/**
 * Cancels an `open` interviewer availability slot.
 * Permitted for the slot's own interviewer OR `owner | company_admin` of the org.
 * Rejects `booked` slots with `409 SLOT_BOOKED_CANCEL_ROUND`.
 */
export async function cancelAvailabilitySlot(
  ctx: OrgAccessContext,
  slotId: string
): Promise<CancelAvailabilitySlotResult> {
  const parsed = cancelAvailabilitySlotSchema.safeParse({ slotId });
  if (!parsed.success) {
    throw new SchedulingServiceError(
      parsed.error.issues[0]?.message ?? "Mã khung giờ không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }

  const txResult = await db.transaction(async (tx) => {
    const [slot] = await tx
      .select({
        id: interviewerAvailabilitySlots.id,
        interviewerUserId: interviewerAvailabilitySlots.interviewerUserId,
        status: interviewerAvailabilitySlots.status,
      })
      .from(interviewerAvailabilitySlots)
      .where(
        and(
          eq(interviewerAvailabilitySlots.id, parsed.data.slotId),
          eq(interviewerAvailabilitySlots.organizationId, ctx.organization.id)
        )
      )
      .for("update");

    if (!slot) {
      throw new SchedulingServiceError(
        "Không tìm thấy khung giờ trống trong workspace này.",
        404,
        "SLOT_NOT_FOUND"
      );
    }

    const canCancel =
      slot.interviewerUserId === ctx.session.user.id || isOrgAdminRole(ctx.member.role);
    if (!canCancel) {
      throw new SchedulingServiceError(
        "Bạn chỉ có thể hủy khung giờ trống của chính mình (hoặc cần quyền Owner / Company Admin).",
        403,
        "FORBIDDEN"
      );
    }

    if (slot.status === "booked") {
      throw new SchedulingServiceError(
        "Khung giờ này đã được ứng viên đặt lịch phỏng vấn. Vui lòng hủy vòng phỏng vấn trước.",
        409,
        "SLOT_BOOKED_CANCEL_ROUND"
      );
    }

    if (slot.status === "cancelled") {
      throw new SchedulingServiceError(
        "Khung giờ trống này đã được hủy trước đó.",
        409,
        "SLOT_ALREADY_CANCELLED"
      );
    }

    await tx
      .update(interviewerAvailabilitySlots)
      .set({ status: "cancelled" })
      .where(eq(interviewerAvailabilitySlots.id, slot.id));

    // Mark any pending options referencing this cancelled slot as unavailable
    const affectedOptions = await tx
      .select({
        optionId: interviewSlotOptions.id,
        roundId: interviewSlotOptions.interviewRoundId,
      })
      .from(interviewSlotOptionLocks)
      .innerJoin(
        interviewSlotOptions,
        eq(interviewSlotOptionLocks.slotOptionId, interviewSlotOptions.id)
      )
      .where(
        and(
          eq(interviewSlotOptionLocks.availabilitySlotId, slot.id),
          eq(interviewSlotOptions.status, "available")
        )
      );

    const affectedOptionIds = affectedOptions.map((row) => row.optionId);
    const affectedRoundIds = Array.from(new Set(affectedOptions.map((row) => row.roundId)));

    if (affectedOptionIds.length > 0) {
      await tx
        .update(interviewSlotOptions)
        .set({ status: "taken_by_other" })
        .where(
          and(
            inArray(interviewSlotOptions.id, affectedOptionIds),
            eq(interviewSlotOptions.status, "available")
          )
        );
    }

    return { slotId: slot.id, affectedRoundIds };
  });

  await awaitSideEffectsQuietly(
    txResult.affectedRoundIds.map((roundId) =>
      broadcastRealtimeEvent({
        topic: `round:${roundId}`,
        event: "slot_taken",
        payload: {
          roundId,
          takenSlotIds: [txResult.slotId],
          reason: "slot_cancelled",
        },
      })
    ),
    "cancelAvailabilitySlot",
    { slotId: txResult.slotId }
  );

  return {
    slotId: txResult.slotId,
    status: "cancelled",
  };
}

interface ResolvedSlotOption {
  startAt: Date;
  endAt: Date;
  availabilitySlotIds: string[];
}

function validateAndResolveSlotOptions(params: {
  rawOptions: ReadonlyArray<{
    startAt?: Date;
    endAt?: Date;
    availabilitySlotIds: readonly string[];
  }>;
  interviewerSet: ReadonlySet<string>;
  slotMap: ReadonlyMap<
    string,
    {
      id: string;
      interviewerUserId: string;
      startAt: Date;
      endAt: Date;
      status: string;
    }
  >;
}): ResolvedSlotOption[] {
  const resolved: ResolvedSlotOption[] = [];

  for (const option of params.rawOptions) {
    const uniqueSlotIds = Array.from(new Set(option.availabilitySlotIds));
    const coveredInterviewers = new Set<string>();
    let overlapStartMs = -Infinity;
    let overlapEndMs = Infinity;

    for (const slotId of uniqueSlotIds) {
      const slot = params.slotMap.get(slotId);
      if (!slot) {
        throw new SchedulingServiceError(
          "Khung giờ trống không tồn tại trong workspace của doanh nghiệp.",
          400,
          "INVALID_AVAILABILITY_SLOT"
        );
      }
      if (slot.status !== "open") {
        throw new SchedulingServiceError(
          "Một hoặc nhiều khung giờ trống đã được đặt hoặc đã hủy.",
          409,
          "SLOT_UNAVAILABLE"
        );
      }
      if (!params.interviewerSet.has(slot.interviewerUserId)) {
        throw new SchedulingServiceError(
          "Khung giờ trống thuộc người phỏng vấn không nằm trong hội đồng vòng này.",
          400,
          "INVALID_PANEL_SLOTS"
        );
      }
      if (coveredInterviewers.has(slot.interviewerUserId)) {
        throw new SchedulingServiceError(
          "Mỗi người phỏng vấn chỉ được gắn 1 khung giờ trong cùng một lựa chọn lịch.",
          400,
          "INVALID_PANEL_SLOTS"
        );
      }
      coveredInterviewers.add(slot.interviewerUserId);
      overlapStartMs = Math.max(overlapStartMs, slot.startAt.getTime());
      overlapEndMs = Math.min(overlapEndMs, slot.endAt.getTime());
    }

    if (coveredInterviewers.size !== params.interviewerSet.size) {
      throw new SchedulingServiceError(
        "Mỗi khung giờ lựa chọn phải có lịch trống hợp lệ của toàn bộ người phỏng vấn trong hội đồng.",
        400,
        "INVALID_PANEL_SLOTS"
      );
    }

    if (overlapEndMs <= overlapStartMs) {
      throw new SchedulingServiceError(
        "Các khung giờ trống của hội đồng phỏng vấn không có khoảng thời gian giao nhau hợp lệ.",
        400,
        "NO_OVERLAPPING_WINDOW"
      );
    }

    const startAt = option.startAt ?? new Date(overlapStartMs);
    const endAt = option.endAt ?? new Date(overlapEndMs);

    if (startAt.getTime() < overlapStartMs || endAt.getTime() > overlapEndMs) {
      throw new SchedulingServiceError(
        "Khung giờ lựa chọn phải nằm trọn trong khoảng giao nhau của toàn bộ hội đồng phỏng vấn.",
        400,
        "OPTION_OUTSIDE_SLOT_WINDOW"
      );
    }

    const durationMin = (endAt.getTime() - startAt.getTime()) / MINUTE_MS;
    if (durationMin < MIN_SLOT_DURATION_MINUTES || durationMin > MAX_SLOT_DURATION_MINUTES) {
      throw new SchedulingServiceError(
        `Thời lượng khung giờ lựa chọn phải từ ${MIN_SLOT_DURATION_MINUTES} đến ${MAX_SLOT_DURATION_MINUTES} phút.`,
        400,
        "VALIDATION_ERROR"
      );
    }

    resolved.push({
      startAt,
      endAt,
      availabilitySlotIds: uniqueSlotIds,
    });
  }

  return resolved;
}

/**
 * HR (`owner | company_admin | recruiter`) creates an interview round with Panel Interview slot options.
 * Validates active application, org membership of every interviewer, and overlapping open availability slots.
 */
export async function createInterviewRound(
  ctx: OrgAccessContext,
  rawInput: CreateInterviewRoundInput,
  options: SchedulingServiceOptions = {}
): Promise<CreateInterviewRoundResult> {
  assertHrRole(ctx);

  const parsed = createInterviewRoundSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new SchedulingServiceError(
      parsed.error.issues[0]?.message ?? "Thông tin vòng phỏng vấn không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }

  const input = parsed.data;
  const now = options.now ?? new Date();
  const invitationExpiresAt =
    input.invitationExpiresAt ??
    new Date(now.getTime() + DEFAULT_INTERVIEW_INVITE_EXPIRY_DAYS * DAY_MS);

  if (invitationExpiresAt.getTime() <= now.getTime()) {
    throw new SchedulingServiceError(
      "Hạn chọn lịch phỏng vấn phải nằm ở thời điểm trong tương lai.",
      400,
      "INVALID_INVITATION_EXPIRY"
    );
  }

  const uniqueInterviewerIds = Array.from(new Set(input.interviewerUserIds));
  const interviewerSet = new Set(uniqueInterviewerIds);
  const allRequestedSlotIds = Array.from(
    new Set(input.slotOptions.flatMap((opt) => opt.availabilitySlotIds))
  );

  const txResult = await db.transaction(async (tx) => {
    const [lockedApp] = await tx
      .select({
        id: applications.id,
        jobId: applications.jobId,
        organizationId: applications.organizationId,
        candidateUserId: applications.candidateUserId,
        lifecycleState: applications.lifecycleState,
      })
      .from(applications)
      .where(
        and(
          eq(applications.id, input.applicationId),
          eq(applications.organizationId, ctx.organization.id)
        )
      )
      .for("update");

    if (!lockedApp) {
      throw new SchedulingServiceError(
        "Không tìm thấy đơn ứng tuyển trong workspace này.",
        404,
        "APPLICATION_NOT_FOUND"
      );
    }

    if (lockedApp.lifecycleState !== "active") {
      throw new SchedulingServiceError(
        "Chỉ có thể tạo lịch phỏng vấn cho đơn ứng tuyển đang ở trạng thái hoạt động.",
        409,
        "APPLICATION_NOT_ACTIVE"
      );
    }

    if (input.stageId) {
      const [stageRow] = await tx
        .select({ id: jobPipelineStages.id })
        .from(jobPipelineStages)
        .where(
          and(eq(jobPipelineStages.id, input.stageId), eq(jobPipelineStages.jobId, lockedApp.jobId))
        )
        .limit(1);

      if (!stageRow) {
        throw new SchedulingServiceError(
          "Vòng tuyển dụng không thuộc tin tuyển dụng này.",
          400,
          "INVALID_STAGE"
        );
      }
    }

    const memberRows = await tx
      .select({ userId: members.userId })
      .from(members)
      .where(
        and(
          eq(members.organizationId, ctx.organization.id),
          inArray(members.userId, uniqueInterviewerIds)
        )
      );

    if (memberRows.length !== uniqueInterviewerIds.length) {
      throw new SchedulingServiceError(
        "Một hoặc nhiều người phỏng vấn không phải là thành viên của doanh nghiệp.",
        400,
        "INTERVIEWER_NOT_IN_ORG"
      );
    }

    const slotRows = await tx
      .select({
        id: interviewerAvailabilitySlots.id,
        interviewerUserId: interviewerAvailabilitySlots.interviewerUserId,
        startAt: interviewerAvailabilitySlots.startAt,
        endAt: interviewerAvailabilitySlots.endAt,
        status: interviewerAvailabilitySlots.status,
      })
      .from(interviewerAvailabilitySlots)
      .where(
        and(
          eq(interviewerAvailabilitySlots.organizationId, ctx.organization.id),
          inArray(interviewerAvailabilitySlots.id, allRequestedSlotIds)
        )
      );

    const slotMap = new Map(slotRows.map((slot) => [slot.id, slot]));
    const resolvedOptions = validateAndResolveSlotOptions({
      rawOptions: input.slotOptions,
      interviewerSet,
      slotMap,
    });

    const [maxRoundRow] = await tx
      .select({
        maxRound: sql<number>`coalesce(max(${interviewRounds.roundNumber}), 0)::int`,
      })
      .from(interviewRounds)
      .where(eq(interviewRounds.applicationId, lockedApp.id));

    const [jobMeta] = await tx
      .select({ title: jobs.title })
      .from(jobs)
      .where(eq(jobs.id, lockedApp.jobId))
      .limit(1);

    const [candidateUser] = await tx
      .select({ name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, lockedApp.candidateUserId))
      .limit(1);

    const roundId = crypto.randomUUID();
    const roundNumber = (maxRoundRow?.maxRound ?? 0) + 1;
    const icsUid = `${roundId}@${APP_DOMAIN}`;

    await tx.insert(interviewRounds).values({
      id: roundId,
      applicationId: lockedApp.id,
      stageId: input.stageId ?? null,
      roundNumber,
      title: input.title,
      locationType: input.locationType,
      meetingLink: input.meetingLink ?? null,
      locationAddress: input.locationAddress ?? null,
      notesPlain: input.notesPlain ?? null,
      status: "awaiting_slot_pick",
      icsUid,
      icsSequence: 0,
      minNoticeHours: input.minNoticeHours,
      invitationExpiresAt,
      createdByUserId: ctx.session.user.id,
      createdAt: now,
    });

    await tx.insert(interviewRoundInterviewers).values(
      uniqueInterviewerIds.map((interviewerUserId) => ({
        interviewRoundId: roundId,
        interviewerUserId,
      }))
    );

    const createdOptions = resolvedOptions.map((opt) => ({
      id: crypto.randomUUID(),
      startAt: opt.startAt,
      endAt: opt.endAt,
      availabilitySlotIds: opt.availabilitySlotIds,
    }));

    await tx.insert(interviewSlotOptions).values(
      createdOptions.map((opt) => ({
        id: opt.id,
        interviewRoundId: roundId,
        startAt: opt.startAt,
        endAt: opt.endAt,
        status: "available" as const,
      }))
    );

    const lockRows = createdOptions.flatMap((opt) =>
      opt.availabilitySlotIds.map((availabilitySlotId) => ({
        slotOptionId: opt.id,
        availabilitySlotId,
      }))
    );

    await tx.insert(interviewSlotOptionLocks).values(lockRows);

    await tx
      .update(applications)
      .set({
        firstRespondedAt: sql`COALESCE(${applications.firstRespondedAt}, ${now.toISOString()}::timestamptz)`,
        updatedAt: now,
      })
      .where(eq(applications.id, lockedApp.id));

    await tx.insert(applicationEvents).values({
      applicationId: lockedApp.id,
      eventType: "interview_invited",
      visibility: "candidate_visible",
      actorUserId: ctx.session.user.id,
      payloadJson: {
        roundId,
        roundNumber,
        title: input.title,
        locationType: input.locationType,
        slotOptionsCount: createdOptions.length,
        minNoticeHours: input.minNoticeHours,
        invitationExpiresAt: invitationExpiresAt.toISOString(),
        interviewerCount: uniqueInterviewerIds.length,
      },
      createdAt: now,
    });

    const jobTitle = jobMeta?.title ?? "vị trí tuyển dụng";
    await tx.insert(notifications).values({
      userId: lockedApp.candidateUserId,
      type: "interview_invited",
      title: `Mời chọn lịch phỏng vấn: ${input.title}`,
      bodyPlain: `${ctx.organization.name} mời bạn chọn 1 trong ${createdOptions.length} khung giờ cho vòng ${input.title} (${jobTitle}).`,
      actionUrl: `/candidate/applications/${lockedApp.id}`,
      payloadJson: {
        applicationId: lockedApp.id,
        roundId,
        roundNumber,
      },
      createdAt: now,
    });

    return {
      roundId,
      applicationId: lockedApp.id,
      roundNumber,
      title: input.title,
      icsUid,
      icsSequence: 0,
      invitationExpiresAt,
      interviewerUserIds: uniqueInterviewerIds,
      slotOptions: createdOptions,
      jobTitle,
      candidateName: candidateUser?.name ?? "Ứng viên",
      candidateEmail: candidateUser?.email ?? null,
    };
  });

  const appUrl = getAppBaseUrl();
  const sideEffects: Promise<unknown>[] = [
    broadcastRealtimeEvent({
      topic: `app:${txResult.applicationId}`,
      event: "round_updated",
      payload: {
        applicationId: txResult.applicationId,
        roundId: txResult.roundId,
        roundNumber: txResult.roundNumber,
        status: "awaiting_slot_pick",
      },
    }),
  ];

  if (txResult.candidateEmail) {
    const emailContent = renderInterviewInviteEmail({
      candidateName: txResult.candidateName,
      orgName: ctx.organization.name,
      jobTitle: txResult.jobTitle,
      roundTitle: txResult.title,
      expiresAtLabel: formatVietnamDateTime(txResult.invitationExpiresAt),
      minNoticeHours: input.minNoticeHours,
      slotCount: txResult.slotOptions.length,
      pickSlotUrl: `${appUrl}/candidate/applications/${txResult.applicationId}`,
    });
    sideEffects.push(sendEmail({ to: txResult.candidateEmail, ...emailContent }));
  }

  await awaitSideEffectsQuietly(sideEffects, "createInterviewRound", {
    roundId: txResult.roundId,
  });

  return {
    roundId: txResult.roundId,
    applicationId: txResult.applicationId,
    roundNumber: txResult.roundNumber,
    title: txResult.title,
    status: "awaiting_slot_pick",
    icsUid: txResult.icsUid,
    icsSequence: txResult.icsSequence,
    invitationExpiresAt: txResult.invitationExpiresAt,
    interviewerUserIds: txResult.interviewerUserIds,
    slotOptions: txResult.slotOptions,
  };
}

/**
 * Candidate Self-Scheduling (Zero-Deadlock ACID Transaction).
 *
 * Locking discipline (strictly aligned with reject/withdraw/delete to eliminate AB-BA deadlocks):
 * 1. Light lookup of `applicationId` from `interview_rounds` (unlocked)
 * 2. `applications WHERE id = applicationId FOR UPDATE` FIRST
 * 3. `interview_rounds WHERE id = roundId FOR UPDATE` SECOND
 * 4. Committed lazy expiry if `invitationExpiresAt <= now` (commits BEFORE throwing `409 ROUND_INVITATION_EXPIRED`)
 * 5. `interviewer_availability_slots WHERE id IN (...slotIds) ORDER BY id ASC FOR UPDATE` THIRD
 * 6. Verifies every locked slot is `open` AND `option.startAt >= now + minNoticeHours * 3600_000`
 * 7. Books slots, marks chosen option `selected`, sibling options `superseded`, conflicting options in OTHER rounds `taken_by_other`
 * 8. Post-commit awaits Realtime Broadcast + RFC 5545 `.ics` (`METHOD:REQUEST`) emails.
 */
export async function selectInterviewSlotOption(
  userId: string,
  rawInput: SelectInterviewSlotOptionInput,
  options: SchedulingServiceOptions = {}
): Promise<SelectInterviewSlotOptionResult> {
  const parsed = selectInterviewSlotOptionSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new SchedulingServiceError(
      parsed.error.issues[0]?.message ?? "Thông tin chọn khung giờ không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }

  const input = parsed.data;
  const now = options.now ?? new Date();

  type SelectTxOutcome =
    | { outcome: "expired" }
    | {
        outcome: "booked";
        roundId: string;
        applicationId: string;
        roundNumber: number;
        title: string;
        optionId: string;
        scheduledStartAt: Date;
        scheduledEndAt: Date;
        locationType: InterviewLocationType;
        meetingLink: string | null;
        locationAddress: string | null;
        notesPlain: string | null;
        icsUid: string;
        icsSequence: number;
        bookedSlotIds: string[];
        affectedOtherRoundIds: string[];
        orgName: string;
        orgSlug: string;
        jobTitle: string;
        candidateName: string;
        candidateEmail: string;
        interviewers: Array<{ userId: string; name: string; email: string }>;
      };

  const txOutcome: SelectTxOutcome = await db.transaction(async (tx) => {
    // 1. Light unlocked lookup for parent applicationId so we can lock parent -> child in global order
    const [roundLookup] = await tx
      .select({ applicationId: interviewRounds.applicationId })
      .from(interviewRounds)
      .where(eq(interviewRounds.id, input.roundId))
      .limit(1);

    if (!roundLookup) {
      throw new SchedulingServiceError("Không tìm thấy vòng phỏng vấn.", 404, "ROUND_NOT_FOUND");
    }

    // 2. Lock applications FOR UPDATE FIRST (matches reject/withdraw/delete lock order)
    const [lockedApp] = await tx
      .select({
        id: applications.id,
        jobId: applications.jobId,
        organizationId: applications.organizationId,
        candidateUserId: applications.candidateUserId,
        lifecycleState: applications.lifecycleState,
      })
      .from(applications)
      .where(eq(applications.id, roundLookup.applicationId))
      .for("update");

    if (!lockedApp || lockedApp.candidateUserId !== userId) {
      throw new SchedulingServiceError(
        "Bạn không có quyền chọn lịch cho vòng phỏng vấn này.",
        403,
        "FORBIDDEN"
      );
    }

    if (lockedApp.lifecycleState !== "active") {
      throw new SchedulingServiceError(
        "Đơn ứng tuyển không còn hoạt động nên không thể chọn lịch phỏng vấn.",
        409,
        "APPLICATION_NOT_ACTIVE"
      );
    }

    // 3. Lock interview_rounds FOR UPDATE SECOND
    const [lockedRound] = await tx
      .select({
        id: interviewRounds.id,
        applicationId: interviewRounds.applicationId,
        roundNumber: interviewRounds.roundNumber,
        title: interviewRounds.title,
        locationType: interviewRounds.locationType,
        meetingLink: interviewRounds.meetingLink,
        locationAddress: interviewRounds.locationAddress,
        notesPlain: interviewRounds.notesPlain,
        status: interviewRounds.status,
        icsUid: interviewRounds.icsUid,
        icsSequence: interviewRounds.icsSequence,
        minNoticeHours: interviewRounds.minNoticeHours,
        invitationExpiresAt: interviewRounds.invitationExpiresAt,
        createdByUserId: interviewRounds.createdByUserId,
      })
      .from(interviewRounds)
      .where(
        and(eq(interviewRounds.id, input.roundId), eq(interviewRounds.applicationId, lockedApp.id))
      )
      .for("update");

    if (!lockedRound) {
      throw new SchedulingServiceError("Không tìm thấy vòng phỏng vấn.", 404, "ROUND_NOT_FOUND");
    }

    const [jobMeta] = await tx
      .select({
        title: jobs.title,
        status: jobs.status,
        pausedByEmployer: jobs.pausedByEmployer,
        deletedAt: jobs.deletedAt,
      })
      .from(jobs)
      .where(eq(jobs.id, lockedApp.jobId))
      .limit(1);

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
      .select({ name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, lockedApp.candidateUserId))
      .limit(1);

    if (!jobMeta || !orgMeta || !candidateUser) {
      throw new SchedulingServiceError(
        "Bạn không có quyền chọn lịch cho vòng phỏng vấn này.",
        403,
        "FORBIDDEN"
      );
    }

    const freeze = getInFlightFreezeStatus({
      orgVerificationStatus: orgMeta.verificationStatus,
      orgBannedAt: orgMeta.bannedAt,
      orgDeletedAt: orgMeta.deletedAt,
      jobStatus: jobMeta.status,
      jobPausedByEmployer: jobMeta.pausedByEmployer,
      jobDeletedAt: jobMeta.deletedAt,
    });
    if (freeze.isFrozen) {
      throw new SchedulingServiceError(
        freeze.message ??
          "Doanh nghiệp hoặc tin tuyển dụng đang tạm đóng băng kiểm duyệt nên không thể chọn lịch phỏng vấn.",
        403,
        "INTERVIEW_FROZEN_BY_MODERATION"
      );
    }

    const appMeta = {
      id: lockedApp.id,
      jobId: lockedApp.jobId,
      organizationId: lockedApp.organizationId,
      candidateUserId: lockedApp.candidateUserId,
      lifecycleState: lockedApp.lifecycleState,
      jobTitle: jobMeta.title,
      orgName: orgMeta.name,
      orgSlug: orgMeta.slug,
      candidateName: candidateUser.name,
      candidateEmail: candidateUser.email,
    };

    if (lockedRound.status !== "awaiting_slot_pick") {
      throw new SchedulingServiceError(
        "Vòng phỏng vấn này không ở trạng thái chờ chọn lịch.",
        409,
        "ROUND_NOT_AWAITING_SLOT_PICK"
      );
    }

    // Committed Lazy Expiry: persist expired state cleanly before throwing 409 outside TX
    if (
      lockedRound.invitationExpiresAt &&
      lockedRound.invitationExpiresAt.getTime() <= now.getTime()
    ) {
      await tx
        .update(interviewRounds)
        .set({ status: "expired" })
        .where(eq(interviewRounds.id, lockedRound.id));

      await tx
        .update(interviewSlotOptions)
        .set({ status: "expired" })
        .where(
          and(
            eq(interviewSlotOptions.interviewRoundId, lockedRound.id),
            eq(interviewSlotOptions.status, "available")
          )
        );

      await tx.insert(applicationEvents).values({
        applicationId: appMeta.id,
        eventType: "interview_invitation_expired",
        visibility: "candidate_visible",
        actorUserId: null,
        payloadJson: {
          roundId: lockedRound.id,
          roundNumber: lockedRound.roundNumber,
          title: lockedRound.title,
          expiredAt: now.toISOString(),
        },
        createdAt: now,
      });

      return { outcome: "expired" };
    }

    const [optionRow] = await tx
      .select({
        id: interviewSlotOptions.id,
        startAt: interviewSlotOptions.startAt,
        endAt: interviewSlotOptions.endAt,
        status: interviewSlotOptions.status,
      })
      .from(interviewSlotOptions)
      .where(
        and(
          eq(interviewSlotOptions.id, input.optionId),
          eq(interviewSlotOptions.interviewRoundId, lockedRound.id)
        )
      )
      .limit(1);

    if (!optionRow) {
      throw new SchedulingServiceError(
        "Không tìm thấy khung giờ lựa chọn thuộc vòng phỏng vấn này.",
        404,
        "SLOT_OPTION_NOT_FOUND"
      );
    }

    if (optionRow.status !== "available") {
      throw new SchedulingServiceError(
        "Khung giờ này đã được ứng viên khác chọn hoặc không còn khả dụng.",
        409,
        "SLOT_UNAVAILABLE"
      );
    }

    const lockRows = await tx
      .select({
        availabilitySlotId: interviewSlotOptionLocks.availabilitySlotId,
      })
      .from(interviewSlotOptionLocks)
      .where(eq(interviewSlotOptionLocks.slotOptionId, optionRow.id));

    const sortedSlotIds = Array.from(new Set(lockRows.map((row) => row.availabilitySlotId))).sort();

    if (sortedSlotIds.length === 0) {
      throw new SchedulingServiceError(
        "Khung giờ lựa chọn không còn liên kết với lịch trống khả dụng.",
        409,
        "SLOT_UNAVAILABLE"
      );
    }

    // Strict global lock ordering (ORDER BY id ASC FOR UPDATE) guarantees 0 deadlocks under Panel contention
    const lockedSlots = await tx
      .select({
        id: interviewerAvailabilitySlots.id,
        status: interviewerAvailabilitySlots.status,
        startAt: interviewerAvailabilitySlots.startAt,
        endAt: interviewerAvailabilitySlots.endAt,
      })
      .from(interviewerAvailabilitySlots)
      .where(inArray(interviewerAvailabilitySlots.id, sortedSlotIds))
      .orderBy(asc(interviewerAvailabilitySlots.id))
      .for("update");

    if (
      lockedSlots.length !== sortedSlotIds.length ||
      lockedSlots.some((slot) => slot.status !== "open")
    ) {
      throw new SchedulingServiceError(
        "Khung giờ này vừa được ứng viên khác chọn. Vui lòng chọn khung giờ còn trống khác.",
        409,
        "SLOT_UNAVAILABLE"
      );
    }

    const minAllowedStartMs = now.getTime() + lockedRound.minNoticeHours * HOUR_MS;
    if (optionRow.startAt.getTime() < minAllowedStartMs) {
      throw new SchedulingServiceError(
        `Khung giờ phỏng vấn phải cách thời điểm hiện tại tối thiểu ${lockedRound.minNoticeHours} giờ.`,
        409,
        "MIN_NOTICE_VIOLATION"
      );
    }

    await tx
      .update(interviewerAvailabilitySlots)
      .set({
        status: "booked",
        bookedByRoundId: lockedRound.id,
      })
      .where(inArray(interviewerAvailabilitySlots.id, sortedSlotIds));

    await tx
      .update(interviewSlotOptions)
      .set({ status: "selected" })
      .where(eq(interviewSlotOptions.id, optionRow.id));

    await tx
      .update(interviewSlotOptions)
      .set({ status: "superseded" })
      .where(
        and(
          eq(interviewSlotOptions.interviewRoundId, lockedRound.id),
          ne(interviewSlotOptions.id, optionRow.id),
          eq(interviewSlotOptions.status, "available")
        )
      );

    const conflictingOtherOptions = await tx
      .select({
        optionId: interviewSlotOptions.id,
        roundId: interviewSlotOptions.interviewRoundId,
      })
      .from(interviewSlotOptionLocks)
      .innerJoin(
        interviewSlotOptions,
        eq(interviewSlotOptionLocks.slotOptionId, interviewSlotOptions.id)
      )
      .where(
        and(
          inArray(interviewSlotOptionLocks.availabilitySlotId, sortedSlotIds),
          ne(interviewSlotOptions.interviewRoundId, lockedRound.id),
          eq(interviewSlotOptions.status, "available")
        )
      );

    const otherOptionIds = Array.from(new Set(conflictingOtherOptions.map((row) => row.optionId)));
    const affectedOtherRoundIds = Array.from(
      new Set(conflictingOtherOptions.map((row) => row.roundId))
    );

    if (otherOptionIds.length > 0) {
      await tx
        .update(interviewSlotOptions)
        .set({ status: "taken_by_other" })
        .where(
          and(
            inArray(interviewSlotOptions.id, otherOptionIds),
            eq(interviewSlotOptions.status, "available")
          )
        );
    }

    const nextIcsSequence = lockedRound.icsSequence + 1;

    await tx
      .update(interviewRounds)
      .set({
        status: "scheduled",
        scheduledStartAt: optionRow.startAt,
        scheduledEndAt: optionRow.endAt,
        icsSequence: nextIcsSequence,
      })
      .where(eq(interviewRounds.id, lockedRound.id));

    await tx
      .update(applications)
      .set({
        firstRespondedAt: sql`COALESCE(${applications.firstRespondedAt}, ${now.toISOString()}::timestamptz)`,
        updatedAt: now,
      })
      .where(eq(applications.id, appMeta.id));

    await tx.insert(applicationEvents).values({
      applicationId: appMeta.id,
      eventType: "interview_booked",
      visibility: "candidate_visible",
      actorUserId: userId,
      payloadJson: {
        roundId: lockedRound.id,
        roundNumber: lockedRound.roundNumber,
        optionId: optionRow.id,
        title: lockedRound.title,
        scheduledStartAt: optionRow.startAt.toISOString(),
        scheduledEndAt: optionRow.endAt.toISOString(),
        icsSequence: nextIcsSequence,
      },
      createdAt: now,
    });

    const panelInterviewers = await tx
      .select({
        userId: users.id,
        name: users.name,
        email: users.email,
      })
      .from(interviewRoundInterviewers)
      .innerJoin(users, eq(interviewRoundInterviewers.interviewerUserId, users.id))
      .where(eq(interviewRoundInterviewers.interviewRoundId, lockedRound.id))
      .orderBy(asc(users.name));

    const hrMembers = await tx
      .select({ userId: members.userId })
      .from(members)
      .where(
        and(
          eq(members.organizationId, appMeta.organizationId),
          inArray(members.role, [...ATS_HR_ROLES])
        )
      );

    const notifyRecipientIds = new Set<string>();
    for (const interviewer of panelInterviewers) {
      notifyRecipientIds.add(interviewer.userId);
    }
    for (const hr of hrMembers) {
      notifyRecipientIds.add(hr.userId);
    }
    if (lockedRound.createdByUserId) {
      notifyRecipientIds.add(lockedRound.createdByUserId);
    }
    notifyRecipientIds.delete(userId);

    const timeLabel = formatInterviewRangeLabel(optionRow.startAt, optionRow.endAt);
    if (notifyRecipientIds.size > 0) {
      await tx.insert(notifications).values(
        Array.from(notifyRecipientIds).map((recipientId) => ({
          userId: recipientId,
          type: "interview_booked",
          title: `Đã chốt lịch phỏng vấn: ${lockedRound.title}`,
          bodyPlain: `${appMeta.candidateName} đã chọn khung giờ ${timeLabel} cho vị trí ${appMeta.jobTitle}.`,
          actionUrl: `/workspace/${appMeta.orgSlug}/applicants`,
          payloadJson: {
            applicationId: appMeta.id,
            roundId: lockedRound.id,
            scheduledStartAt: optionRow.startAt.toISOString(),
          },
          createdAt: now,
        }))
      );
    }

    return {
      outcome: "booked",
      roundId: lockedRound.id,
      applicationId: appMeta.id,
      roundNumber: lockedRound.roundNumber,
      title: lockedRound.title,
      optionId: optionRow.id,
      scheduledStartAt: optionRow.startAt,
      scheduledEndAt: optionRow.endAt,
      locationType: lockedRound.locationType,
      meetingLink: lockedRound.meetingLink,
      locationAddress: lockedRound.locationAddress,
      notesPlain: lockedRound.notesPlain,
      icsUid: lockedRound.icsUid,
      icsSequence: nextIcsSequence,
      bookedSlotIds: sortedSlotIds,
      affectedOtherRoundIds,
      orgName: appMeta.orgName,
      orgSlug: appMeta.orgSlug,
      jobTitle: appMeta.jobTitle,
      candidateName: appMeta.candidateName,
      candidateEmail: appMeta.candidateEmail,
      interviewers: panelInterviewers,
    };
  });

  if (txOutcome.outcome === "expired") {
    throw new SchedulingServiceError(
      "Lời mời chọn lịch phỏng vấn đã hết hạn. Vui lòng liên hệ nhà tuyển dụng để được gửi lịch mới.",
      409,
      "ROUND_INVITATION_EXPIRED"
    );
  }

  // Post-commit side effects: Realtime Broadcast + RFC 5545 .ics emails (awaited on Vercel Serverless)
  const appUrl = getAppBaseUrl();
  const timeLabel = formatInterviewRangeLabel(txOutcome.scheduledStartAt, txOutcome.scheduledEndAt);
  const locationLabel = formatLocationLabel(
    txOutcome.locationType,
    txOutcome.meetingLink,
    txOutcome.locationAddress
  );

  const attendeeMap = new Map<string, IcsAttendee>();
  attendeeMap.set(txOutcome.candidateEmail.toLowerCase(), {
    name: txOutcome.candidateName,
    email: txOutcome.candidateEmail,
  });
  for (const interviewer of txOutcome.interviewers) {
    attendeeMap.set(interviewer.email.toLowerCase(), {
      name: interviewer.name,
      email: interviewer.email,
    });
  }

  const { attachment } = buildRoundIcsAttachment({
    uid: txOutcome.icsUid,
    sequence: txOutcome.icsSequence,
    method: "REQUEST",
    roundNumber: txOutcome.roundNumber,
    roundTitle: txOutcome.title,
    jobTitle: txOutcome.jobTitle,
    orgName: txOutcome.orgName,
    candidateName: txOutcome.candidateName,
    locationType: txOutcome.locationType,
    meetingLink: txOutcome.meetingLink,
    locationAddress: txOutcome.locationAddress,
    notesPlain: txOutcome.notesPlain,
    startAt: txOutcome.scheduledStartAt,
    endAt: txOutcome.scheduledEndAt,
    attendees: Array.from(attendeeMap.values()),
    dtStamp: now,
  });

  const sideEffects: Promise<unknown>[] = [];

  for (const otherRoundId of txOutcome.affectedOtherRoundIds) {
    sideEffects.push(
      broadcastRealtimeEvent({
        topic: `round:${otherRoundId}`,
        event: "slot_taken",
        payload: {
          roundId: otherRoundId,
          takenSlotIds: txOutcome.bookedSlotIds,
          bookedByRoundId: txOutcome.roundId,
        },
      })
    );
  }

  const roundUpdatedPayload = {
    roundId: txOutcome.roundId,
    applicationId: txOutcome.applicationId,
    status: "scheduled",
    scheduledStartAt: txOutcome.scheduledStartAt.toISOString(),
    scheduledEndAt: txOutcome.scheduledEndAt.toISOString(),
    icsSequence: txOutcome.icsSequence,
  };

  sideEffects.push(
    broadcastRealtimeEvent({
      topic: `round:${txOutcome.roundId}`,
      event: "round_updated",
      payload: roundUpdatedPayload,
    }),
    broadcastRealtimeEvent({
      topic: `app:${txOutcome.applicationId}`,
      event: "round_updated",
      payload: roundUpdatedPayload,
    })
  );

  const candidateEmail = renderInterviewConfirmedEmail({
    recipientName: txOutcome.candidateName,
    candidateName: txOutcome.candidateName,
    orgName: txOutcome.orgName,
    jobTitle: txOutcome.jobTitle,
    roundTitle: txOutcome.title,
    scheduledTimeLabel: timeLabel,
    locationLabel,
    meetingLink: txOutcome.meetingLink,
    notesPlain: txOutcome.notesPlain,
    detailUrl: `${appUrl}/candidate/applications/${txOutcome.applicationId}`,
  });

  sideEffects.push(
    sendEmail({
      to: txOutcome.candidateEmail,
      ...candidateEmail,
      attachments: [attachment],
    })
  );

  const emailedSet = new Set<string>([txOutcome.candidateEmail.toLowerCase()]);
  for (const interviewer of txOutcome.interviewers) {
    const normalizedEmail = interviewer.email.toLowerCase();
    if (emailedSet.has(normalizedEmail)) {
      continue;
    }
    emailedSet.add(normalizedEmail);
    const interviewerEmail = renderInterviewConfirmedEmail({
      recipientName: interviewer.name,
      candidateName: txOutcome.candidateName,
      orgName: txOutcome.orgName,
      jobTitle: txOutcome.jobTitle,
      roundTitle: txOutcome.title,
      scheduledTimeLabel: timeLabel,
      locationLabel,
      meetingLink: txOutcome.meetingLink,
      notesPlain: txOutcome.notesPlain,
      detailUrl: `${appUrl}/workspace/${txOutcome.orgSlug}/applicants`,
    });
    sideEffects.push(
      sendEmail({
        to: interviewer.email,
        ...interviewerEmail,
        attachments: [attachment],
      })
    );
  }

  await awaitSideEffectsQuietly(sideEffects, "selectInterviewSlotOption", {
    roundId: txOutcome.roundId,
  });

  return {
    roundId: txOutcome.roundId,
    applicationId: txOutcome.applicationId,
    optionId: txOutcome.optionId,
    status: "scheduled",
    scheduledStartAt: txOutcome.scheduledStartAt,
    scheduledEndAt: txOutcome.scheduledEndAt,
    icsUid: txOutcome.icsUid,
    icsSequence: txOutcome.icsSequence,
    bookedSlotIds: txOutcome.bookedSlotIds,
    affectedOtherRoundIds: txOutcome.affectedOtherRoundIds,
  };
}

/**
 * HR (`owner | company_admin | recruiter`) cancels an active interview round.
 * Releases ONLY `interviewer_availability_slots WHERE booked_by_round_id = roundId AND status = 'booked'`,
 * increments `icsSequence`, and awaits `METHOD:CANCEL` `.ics` emails + Realtime Broadcast.
 */
export async function cancelInterviewRound(
  ctx: OrgAccessContext,
  roundId: string,
  reason?: string | null,
  options: SchedulingServiceOptions = {}
): Promise<CancelInterviewRoundResult> {
  assertHrRole(ctx);

  const parsed = cancelInterviewRoundSchema.safeParse({ roundId, reason });
  if (!parsed.success) {
    throw new SchedulingServiceError(
      parsed.error.issues[0]?.message ?? "Thông tin hủy lịch phỏng vấn không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }

  const input = parsed.data;
  const now = options.now ?? new Date();

  const txResult = await db.transaction(async (tx) => {
    const [lockedRound] = await tx
      .select({
        id: interviewRounds.id,
        applicationId: interviewRounds.applicationId,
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
      .where(eq(interviewRounds.id, input.roundId))
      .for("update");

    if (!lockedRound) {
      throw new SchedulingServiceError("Không tìm thấy vòng phỏng vấn.", 404, "ROUND_NOT_FOUND");
    }

    const [appMeta] = await tx
      .select({
        id: applications.id,
        organizationId: applications.organizationId,
        candidateUserId: applications.candidateUserId,
        jobTitle: jobs.title,
        orgName: organizations.name,
        orgSlug: organizations.slug,
        candidateName: users.name,
        candidateEmail: users.email,
      })
      .from(applications)
      .innerJoin(jobs, eq(applications.jobId, jobs.id))
      .innerJoin(organizations, eq(applications.organizationId, organizations.id))
      .innerJoin(users, eq(applications.candidateUserId, users.id))
      .where(
        and(
          eq(applications.id, lockedRound.applicationId),
          eq(applications.organizationId, ctx.organization.id)
        )
      )
      .limit(1);

    if (!appMeta) {
      throw new SchedulingServiceError(
        "Không tìm thấy vòng phỏng vấn trong workspace này.",
        404,
        "ROUND_NOT_FOUND"
      );
    }

    if (!(CANCELLABLE_ROUND_STATUSES as readonly string[]).includes(lockedRound.status)) {
      throw new SchedulingServiceError(
        "Vòng phỏng vấn này đã kết thúc hoặc đã bị hủy trước đó.",
        409,
        "ROUND_NOT_CANCELLABLE"
      );
    }

    const nextIcsSequence = lockedRound.icsSequence + 1;

    await tx
      .update(interviewRounds)
      .set({
        status: "cancelled",
        icsSequence: nextIcsSequence,
      })
      .where(eq(interviewRounds.id, lockedRound.id));

    // Strictly release ONLY slots booked by THIS round (never touch other rounds' booked slots)
    const releasedSlots = await tx
      .update(interviewerAvailabilitySlots)
      .set({
        status: "open",
        bookedByRoundId: null,
      })
      .where(
        and(
          eq(interviewerAvailabilitySlots.bookedByRoundId, lockedRound.id),
          eq(interviewerAvailabilitySlots.status, "booked")
        )
      )
      .returning({ id: interviewerAvailabilitySlots.id });

    await tx
      .update(interviewSlotOptions)
      .set({ status: "superseded" })
      .where(
        and(
          eq(interviewSlotOptions.interviewRoundId, lockedRound.id),
          inArray(interviewSlotOptions.status, ["available", "selected"])
        )
      );

    await tx.insert(applicationEvents).values({
      applicationId: appMeta.id,
      eventType: "interview_cancelled",
      visibility: "candidate_visible",
      actorUserId: ctx.session.user.id,
      payloadJson: {
        roundId: lockedRound.id,
        roundNumber: lockedRound.roundNumber,
        title: lockedRound.title,
        reason: input.reason ?? null,
        releasedSlotsCount: releasedSlots.length,
        icsSequence: nextIcsSequence,
      },
      createdAt: now,
    });

    const panelInterviewers = await tx
      .select({
        userId: users.id,
        name: users.name,
        email: users.email,
      })
      .from(interviewRoundInterviewers)
      .innerJoin(users, eq(interviewRoundInterviewers.interviewerUserId, users.id))
      .where(eq(interviewRoundInterviewers.interviewRoundId, lockedRound.id))
      .orderBy(asc(users.name));

    const notificationRows: Array<typeof notifications.$inferInsert> = [
      {
        userId: appMeta.candidateUserId,
        type: "interview_cancelled",
        title: `Đã hủy lịch phỏng vấn: ${lockedRound.title}`,
        bodyPlain: input.reason
          ? `${appMeta.orgName} đã hủy vòng ${lockedRound.title} (${appMeta.jobTitle}). Lý do: ${input.reason}`
          : `${appMeta.orgName} đã hủy vòng ${lockedRound.title} (${appMeta.jobTitle}).`,
        actionUrl: `/candidate/applications/${appMeta.id}`,
        payloadJson: { applicationId: appMeta.id, roundId: lockedRound.id },
        createdAt: now,
      },
    ];

    for (const interviewer of panelInterviewers) {
      if (interviewer.userId === ctx.session.user.id) {
        continue;
      }
      notificationRows.push({
        userId: interviewer.userId,
        type: "interview_cancelled",
        title: `Hủy lịch phỏng vấn: ${lockedRound.title}`,
        bodyPlain: `Buổi phỏng vấn với ứng viên ${appMeta.candidateName} (${appMeta.jobTitle}) đã bị hủy.`,
        actionUrl: `/workspace/${appMeta.orgSlug}/applicants`,
        payloadJson: { applicationId: appMeta.id, roundId: lockedRound.id },
        createdAt: now,
      });
    }

    await tx.insert(notifications).values(notificationRows);

    return {
      roundId: lockedRound.id,
      applicationId: appMeta.id,
      roundNumber: lockedRound.roundNumber,
      title: lockedRound.title,
      locationType: lockedRound.locationType,
      meetingLink: lockedRound.meetingLink,
      locationAddress: lockedRound.locationAddress,
      notesPlain: lockedRound.notesPlain,
      scheduledStartAt: lockedRound.scheduledStartAt,
      scheduledEndAt: lockedRound.scheduledEndAt,
      icsUid: lockedRound.icsUid,
      icsSequence: nextIcsSequence,
      releasedSlotIds: releasedSlots.map((slot) => slot.id),
      orgName: appMeta.orgName,
      orgSlug: appMeta.orgSlug,
      jobTitle: appMeta.jobTitle,
      candidateName: appMeta.candidateName,
      candidateEmail: appMeta.candidateEmail,
      interviewers: panelInterviewers,
    };
  });

  const appUrl = getAppBaseUrl();
  const scheduledTimeLabel =
    txResult.scheduledStartAt && txResult.scheduledEndAt
      ? formatInterviewRangeLabel(txResult.scheduledStartAt, txResult.scheduledEndAt)
      : null;

  let cancelAttachments: EmailAttachment[] | undefined;
  if (txResult.scheduledStartAt && txResult.scheduledEndAt) {
    const attendeeMap = new Map<string, IcsAttendee>();
    attendeeMap.set(txResult.candidateEmail.toLowerCase(), {
      name: txResult.candidateName,
      email: txResult.candidateEmail,
    });
    for (const interviewer of txResult.interviewers) {
      attendeeMap.set(interviewer.email.toLowerCase(), {
        name: interviewer.name,
        email: interviewer.email,
      });
    }

    const { attachment } = buildRoundIcsAttachment({
      uid: txResult.icsUid,
      sequence: txResult.icsSequence,
      method: "CANCEL",
      roundNumber: txResult.roundNumber,
      roundTitle: txResult.title,
      jobTitle: txResult.jobTitle,
      orgName: txResult.orgName,
      candidateName: txResult.candidateName,
      locationType: txResult.locationType,
      meetingLink: txResult.meetingLink,
      locationAddress: txResult.locationAddress,
      notesPlain: txResult.notesPlain,
      startAt: txResult.scheduledStartAt,
      endAt: txResult.scheduledEndAt,
      attendees: Array.from(attendeeMap.values()),
      dtStamp: now,
    });
    cancelAttachments = [attachment];
  }

  const sideEffects: Promise<unknown>[] = [];

  const roundCancelledPayload = {
    roundId: txResult.roundId,
    applicationId: txResult.applicationId,
    status: "cancelled",
    icsSequence: txResult.icsSequence,
  };

  sideEffects.push(
    broadcastRealtimeEvent({
      topic: `round:${txResult.roundId}`,
      event: "round_updated",
      payload: roundCancelledPayload,
    }),
    broadcastRealtimeEvent({
      topic: `app:${txResult.applicationId}`,
      event: "round_updated",
      payload: roundCancelledPayload,
    })
  );

  const candidateEmail = renderInterviewCancelledEmail({
    recipientName: txResult.candidateName,
    candidateName: txResult.candidateName,
    orgName: txResult.orgName,
    jobTitle: txResult.jobTitle,
    roundTitle: txResult.title,
    scheduledTimeLabel,
    reasonPlain: input.reason,
    detailUrl: `${appUrl}/candidate/applications/${txResult.applicationId}`,
  });

  sideEffects.push(
    sendEmail({
      to: txResult.candidateEmail,
      ...candidateEmail,
      attachments: cancelAttachments,
    })
  );

  const emailedSet = new Set<string>([txResult.candidateEmail.toLowerCase()]);
  for (const interviewer of txResult.interviewers) {
    const normalizedEmail = interviewer.email.toLowerCase();
    if (emailedSet.has(normalizedEmail)) {
      continue;
    }
    emailedSet.add(normalizedEmail);
    const interviewerEmail = renderInterviewCancelledEmail({
      recipientName: interviewer.name,
      candidateName: txResult.candidateName,
      orgName: txResult.orgName,
      jobTitle: txResult.jobTitle,
      roundTitle: txResult.title,
      scheduledTimeLabel,
      reasonPlain: input.reason,
      detailUrl: `${appUrl}/workspace/${txResult.orgSlug}/applicants`,
    });
    sideEffects.push(
      sendEmail({
        to: interviewer.email,
        ...interviewerEmail,
        attachments: cancelAttachments,
      })
    );
  }

  await awaitSideEffectsQuietly(sideEffects, "cancelInterviewRound", {
    roundId: txResult.roundId,
  });

  return {
    roundId: txResult.roundId,
    applicationId: txResult.applicationId,
    status: "cancelled",
    icsSequence: txResult.icsSequence,
    releasedSlotIds: txResult.releasedSlotIds,
  };
}

/**
 * HR (`owner | company_admin | recruiter`) marks a `scheduled` interview round as `completed`.
 */
export async function completeInterviewRound(
  ctx: OrgAccessContext,
  roundId: string,
  options: SchedulingServiceOptions = {}
): Promise<CompleteInterviewRoundResult> {
  assertHrRole(ctx);

  const parsed = completeInterviewRoundSchema.safeParse({ roundId });
  if (!parsed.success) {
    throw new SchedulingServiceError(
      parsed.error.issues[0]?.message ?? "Mã vòng phỏng vấn không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }

  const now = options.now ?? new Date();

  const txResult = await db.transaction(async (tx) => {
    const [lockedRound] = await tx
      .select({
        id: interviewRounds.id,
        applicationId: interviewRounds.applicationId,
        roundNumber: interviewRounds.roundNumber,
        title: interviewRounds.title,
        status: interviewRounds.status,
      })
      .from(interviewRounds)
      .where(eq(interviewRounds.id, parsed.data.roundId))
      .for("update");

    if (!lockedRound) {
      throw new SchedulingServiceError("Không tìm thấy vòng phỏng vấn.", 404, "ROUND_NOT_FOUND");
    }

    const [app] = await tx
      .select({ id: applications.id })
      .from(applications)
      .where(
        and(
          eq(applications.id, lockedRound.applicationId),
          eq(applications.organizationId, ctx.organization.id)
        )
      )
      .limit(1);

    if (!app) {
      throw new SchedulingServiceError(
        "Không tìm thấy vòng phỏng vấn trong workspace này.",
        404,
        "ROUND_NOT_FOUND"
      );
    }

    if (lockedRound.status !== "scheduled") {
      throw new SchedulingServiceError(
        "Chỉ có thể hoàn tất vòng phỏng vấn đang ở trạng thái đã chốt lịch.",
        409,
        "ROUND_NOT_SCHEDULED"
      );
    }

    await tx
      .update(interviewRounds)
      .set({ status: "completed" })
      .where(eq(interviewRounds.id, lockedRound.id));

    await tx.insert(applicationEvents).values({
      applicationId: app.id,
      eventType: "interview_completed",
      visibility: "candidate_visible",
      actorUserId: ctx.session.user.id,
      payloadJson: {
        roundId: lockedRound.id,
        roundNumber: lockedRound.roundNumber,
        title: lockedRound.title,
        completedAt: now.toISOString(),
      },
      createdAt: now,
    });

    return {
      roundId: lockedRound.id,
      applicationId: app.id,
    };
  });

  const payload = {
    roundId: txResult.roundId,
    applicationId: txResult.applicationId,
    status: "completed",
  };

  await awaitSideEffectsQuietly(
    [
      broadcastRealtimeEvent({
        topic: `round:${txResult.roundId}`,
        event: "round_updated",
        payload,
      }),
      broadcastRealtimeEvent({
        topic: `app:${txResult.applicationId}`,
        event: "round_updated",
        payload,
      }),
    ],
    "completeInterviewRound",
    { roundId: txResult.roundId }
  );

  return {
    roundId: txResult.roundId,
    applicationId: txResult.applicationId,
    status: "completed",
  };
}

/**
 * Candidate requests rescheduling a `scheduled` interview round.
 * Transitions round to `reschedule_requested`, logs event, notifies HR, and broadcasts Realtime update.
 */
export async function requestRescheduleInterviewRound(
  userId: string,
  rawInput: RequestRescheduleInterviewRoundInput,
  options: SchedulingServiceOptions = {}
): Promise<RequestRescheduleInterviewRoundResult> {
  const parsed = requestRescheduleInterviewRoundSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new SchedulingServiceError(
      parsed.error.issues[0]?.message ?? "Thông tin yêu cầu đổi lịch không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }

  const input = parsed.data;
  const now = options.now ?? new Date();

  const txResult = await db.transaction(async (tx) => {
    // 1. Light unlocked lookup for parent applicationId to lock parent -> child (matches selectInterviewSlotOption)
    const [roundLookup] = await tx
      .select({ applicationId: interviewRounds.applicationId })
      .from(interviewRounds)
      .where(eq(interviewRounds.id, input.roundId))
      .limit(1);

    if (!roundLookup) {
      throw new SchedulingServiceError("Không tìm thấy vòng phỏng vấn.", 404, "ROUND_NOT_FOUND");
    }

    // 2. Lock applications FOR UPDATE FIRST (deadlock-free global lock hierarchy)
    const [lockedApp] = await tx
      .select({
        id: applications.id,
        jobId: applications.jobId,
        organizationId: applications.organizationId,
        candidateUserId: applications.candidateUserId,
        lifecycleState: applications.lifecycleState,
      })
      .from(applications)
      .where(eq(applications.id, roundLookup.applicationId))
      .for("update");

    if (!lockedApp || lockedApp.candidateUserId !== userId) {
      throw new SchedulingServiceError(
        "Bạn không có quyền gửi yêu cầu đổi lịch cho vòng phỏng vấn này.",
        403,
        "FORBIDDEN"
      );
    }

    if (lockedApp.lifecycleState !== "active") {
      throw new SchedulingServiceError(
        "Đơn ứng tuyển không còn hoạt động.",
        409,
        "APPLICATION_NOT_ACTIVE"
      );
    }

    // 3. Lock interview_rounds FOR UPDATE SECOND
    const [lockedRound] = await tx
      .select({
        id: interviewRounds.id,
        applicationId: interviewRounds.applicationId,
        roundNumber: interviewRounds.roundNumber,
        title: interviewRounds.title,
        status: interviewRounds.status,
        createdByUserId: interviewRounds.createdByUserId,
      })
      .from(interviewRounds)
      .where(
        and(eq(interviewRounds.id, input.roundId), eq(interviewRounds.applicationId, lockedApp.id))
      )
      .for("update");

    if (!lockedRound) {
      throw new SchedulingServiceError("Không tìm thấy vòng phỏng vấn.", 404, "ROUND_NOT_FOUND");
    }

    // Plain non-locking sequential reads (PM-011 compliant)
    const [jobMeta] = await tx
      .select({
        title: jobs.title,
        status: jobs.status,
        pausedByEmployer: jobs.pausedByEmployer,
        deletedAt: jobs.deletedAt,
      })
      .from(jobs)
      .where(eq(jobs.id, lockedApp.jobId))
      .limit(1);

    const [orgMeta] = await tx
      .select({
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
      .where(eq(users.id, lockedApp.candidateUserId))
      .limit(1);

    if (!jobMeta || !orgMeta || !candidateUser) {
      throw new SchedulingServiceError(
        "Bạn không có quyền gửi yêu cầu đổi lịch cho vòng phỏng vấn này.",
        403,
        "FORBIDDEN"
      );
    }

    const freeze = getInFlightFreezeStatus({
      orgVerificationStatus: orgMeta.verificationStatus,
      orgBannedAt: orgMeta.bannedAt,
      orgDeletedAt: orgMeta.deletedAt,
      jobStatus: jobMeta.status,
      jobPausedByEmployer: jobMeta.pausedByEmployer,
      jobDeletedAt: jobMeta.deletedAt,
    });
    if (freeze.isFrozen) {
      throw new SchedulingServiceError(
        freeze.message ??
          "Doanh nghiệp hoặc tin tuyển dụng đang tạm đóng băng kiểm duyệt nên không thể yêu cầu đổi lịch phỏng vấn.",
        403,
        "INTERVIEW_FROZEN_BY_MODERATION"
      );
    }

    const appMeta = {
      id: lockedApp.id,
      organizationId: lockedApp.organizationId,
      candidateUserId: lockedApp.candidateUserId,
      lifecycleState: lockedApp.lifecycleState,
      jobTitle: jobMeta.title,
      orgSlug: orgMeta.slug,
      candidateName: candidateUser.name,
    };

    if (lockedRound.status !== "scheduled") {
      throw new SchedulingServiceError(
        "Chỉ có thể yêu cầu đổi lịch khi vòng phỏng vấn đã được chốt lịch.",
        409,
        "ROUND_NOT_SCHEDULED"
      );
    }

    await tx
      .update(interviewRounds)
      .set({ status: "reschedule_requested" })
      .where(eq(interviewRounds.id, lockedRound.id));

    await tx.insert(applicationEvents).values({
      applicationId: appMeta.id,
      eventType: "interview_reschedule_requested",
      visibility: "candidate_visible",
      actorUserId: userId,
      payloadJson: {
        roundId: lockedRound.id,
        roundNumber: lockedRound.roundNumber,
        title: lockedRound.title,
        reason: input.reason ?? null,
      },
      createdAt: now,
    });

    const hrMembers = await tx
      .select({ userId: members.userId })
      .from(members)
      .where(
        and(
          eq(members.organizationId, appMeta.organizationId),
          inArray(members.role, [...ATS_HR_ROLES])
        )
      );

    const hrRecipientIds = new Set<string>(hrMembers.map((m) => m.userId));
    if (lockedRound.createdByUserId) {
      hrRecipientIds.add(lockedRound.createdByUserId);
    }
    hrRecipientIds.delete(userId);

    if (hrRecipientIds.size > 0) {
      await tx.insert(notifications).values(
        Array.from(hrRecipientIds).map((hrUserId) => ({
          userId: hrUserId,
          type: "interview_reschedule_requested",
          title: `Ứng viên đề nghị đổi lịch: ${lockedRound.title}`,
          bodyPlain: input.reason
            ? `${appMeta.candidateName} đề nghị đổi lịch phỏng vấn (${appMeta.jobTitle}). Lý do: ${input.reason}`
            : `${appMeta.candidateName} đề nghị đổi lịch phỏng vấn (${appMeta.jobTitle}).`,
          actionUrl: `/workspace/${appMeta.orgSlug}/applicants`,
          payloadJson: { applicationId: appMeta.id, roundId: lockedRound.id },
          createdAt: now,
        }))
      );
    }

    return {
      roundId: lockedRound.id,
      applicationId: appMeta.id,
    };
  });

  const payload = {
    roundId: txResult.roundId,
    applicationId: txResult.applicationId,
    status: "reschedule_requested",
  };

  await awaitSideEffectsQuietly(
    [
      broadcastRealtimeEvent({
        topic: `round:${txResult.roundId}`,
        event: "round_updated",
        payload,
      }),
      broadcastRealtimeEvent({
        topic: `app:${txResult.applicationId}`,
        event: "round_updated",
        payload,
      }),
    ],
    "requestRescheduleInterviewRound",
    { roundId: txResult.roundId }
  );

  return {
    roundId: txResult.roundId,
    applicationId: txResult.applicationId,
    status: "reschedule_requested",
  };
}

async function expireOverdueRoundsBatch(now: Date): Promise<number> {
  const candidates = await db
    .select({ id: interviewRounds.id })
    .from(interviewRounds)
    .where(
      and(
        eq(interviewRounds.status, "awaiting_slot_pick"),
        isNotNull(interviewRounds.invitationExpiresAt),
        lte(interviewRounds.invitationExpiresAt, now)
      )
    )
    .orderBy(asc(interviewRounds.invitationExpiresAt), asc(interviewRounds.id))
    .limit(CRON_EXPIRY_BATCH_LIMIT);

  if (candidates.length === 0) {
    return 0;
  }

  let expiredCount = 0;
  for (const candidate of candidates) {
    const expired = await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(interviewRounds)
        .set({ status: "expired" })
        .where(
          and(
            eq(interviewRounds.id, candidate.id),
            eq(interviewRounds.status, "awaiting_slot_pick"),
            isNotNull(interviewRounds.invitationExpiresAt),
            lte(interviewRounds.invitationExpiresAt, now)
          )
        )
        .returning({
          id: interviewRounds.id,
          applicationId: interviewRounds.applicationId,
          roundNumber: interviewRounds.roundNumber,
          title: interviewRounds.title,
        });

      if (!updated) {
        return false;
      }

      await tx
        .update(interviewSlotOptions)
        .set({ status: "expired" })
        .where(
          and(
            eq(interviewSlotOptions.interviewRoundId, updated.id),
            eq(interviewSlotOptions.status, "available")
          )
        );

      await tx.insert(applicationEvents).values({
        applicationId: updated.applicationId,
        eventType: "interview_invitation_expired",
        visibility: "candidate_visible",
        actorUserId: null,
        payloadJson: {
          roundId: updated.id,
          roundNumber: updated.roundNumber,
          title: updated.title,
          expiredAt: now.toISOString(),
          source: "cron",
        },
        createdAt: now,
      });

      return true;
    });

    if (expired) {
      expiredCount += 1;
    }
  }

  return expiredCount;
}

async function expireOverdueOffersBatch(now: Date): Promise<number> {
  const candidates = await db
    .select({ id: offers.id })
    .from(offers)
    .where(and(eq(offers.status, "pending"), lte(offers.expiresAt, now)))
    .orderBy(asc(offers.expiresAt), asc(offers.id))
    .limit(CRON_EXPIRY_BATCH_LIMIT);

  if (candidates.length === 0) {
    return 0;
  }

  let expiredCount = 0;
  for (const candidate of candidates) {
    const expired = await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(offers)
        .set({ status: "expired" })
        .where(
          and(eq(offers.id, candidate.id), eq(offers.status, "pending"), lte(offers.expiresAt, now))
        )
        .returning({
          id: offers.id,
          applicationId: offers.applicationId,
        });

      if (!updated) {
        return false;
      }

      await tx.insert(applicationEvents).values({
        applicationId: updated.applicationId,
        eventType: "offer_expired",
        visibility: "candidate_visible",
        actorUserId: null,
        payloadJson: {
          offerId: updated.id,
          expiredAt: now.toISOString(),
          source: "cron",
        },
        createdAt: now,
      });

      return true;
    });

    if (expired) {
      expiredCount += 1;
    }
  }

  return expiredCount;
}

interface ReminderWindowConfig {
  kind: "24h" | "2h";
  minOffsetMs: number;
  maxOffsetMs: number;
  windowLabel: string;
  notificationType: "interview_reminder_24h" | "interview_reminder_2h";
}

const REMINDER_24H_CONFIG: ReminderWindowConfig = {
  kind: "24h",
  minOffsetMs: 22 * HOUR_MS,
  maxOffsetMs: 26 * HOUR_MS,
  windowLabel: "Trước 24 giờ",
  notificationType: "interview_reminder_24h",
};

const REMINDER_2H_CONFIG: ReminderWindowConfig = {
  kind: "2h",
  minOffsetMs: 30 * MINUTE_MS,
  maxOffsetMs: 3 * HOUR_MS,
  windowLabel: "Trước 2 giờ",
  notificationType: "interview_reminder_2h",
};

async function claimAndSendReminderWindow(
  config: ReminderWindowConfig,
  now: Date
): Promise<{ claimed: number; sent: number; failed: number }> {
  const windowStart = new Date(now.getTime() + config.minOffsetMs);
  const windowEnd = new Date(now.getTime() + config.maxOffsetMs);
  const sentAtCol =
    config.kind === "24h" ? interviewRounds.reminder24hSentAt : interviewRounds.reminder2hSentAt;

  const dueRounds = await db
    .select({ id: interviewRounds.id })
    .from(interviewRounds)
    .innerJoin(applications, eq(interviewRounds.applicationId, applications.id))
    .innerJoin(jobs, eq(applications.jobId, jobs.id))
    .innerJoin(organizations, eq(applications.organizationId, organizations.id))
    .where(
      and(
        eq(interviewRounds.status, "scheduled"),
        isNotNull(interviewRounds.scheduledStartAt),
        gte(interviewRounds.scheduledStartAt, windowStart),
        lte(interviewRounds.scheduledStartAt, windowEnd),
        isNull(sentAtCol),
        eq(applications.lifecycleState, "active"),
        eq(organizations.verificationStatus, "verified"),
        isNull(organizations.bannedAt),
        isNull(organizations.deletedAt),
        isNull(jobs.deletedAt),
        or(ne(jobs.status, "paused"), eq(jobs.pausedByEmployer, true))
      )
    )
    .orderBy(asc(interviewRounds.scheduledStartAt), asc(interviewRounds.id))
    .limit(CRON_REMINDER_BATCH_LIMIT);

  let claimedCount = 0;
  let sentCount = 0;
  let failedCount = 0;
  const appUrl = getAppBaseUrl();

  for (const due of dueRounds) {
    // Atomic Claim: only one concurrent cron worker can win the UPDATE ... WHERE sent_at IS NULL RETURNING
    const [claimed] = await db
      .update(interviewRounds)
      .set(config.kind === "24h" ? { reminder24hSentAt: now } : { reminder2hSentAt: now })
      .where(
        and(
          eq(interviewRounds.id, due.id),
          eq(interviewRounds.status, "scheduled"),
          isNull(sentAtCol)
        )
      )
      .returning({
        id: interviewRounds.id,
        applicationId: interviewRounds.applicationId,
        title: interviewRounds.title,
        locationType: interviewRounds.locationType,
        meetingLink: interviewRounds.meetingLink,
        locationAddress: interviewRounds.locationAddress,
        scheduledStartAt: interviewRounds.scheduledStartAt,
        scheduledEndAt: interviewRounds.scheduledEndAt,
      });

    if (!claimed || !claimed.scheduledStartAt || !claimed.scheduledEndAt) {
      continue;
    }

    claimedCount += 1;

    try {
      const [[appMeta], panelInterviewers] = await Promise.all([
        db
          .select({
            id: applications.id,
            candidateUserId: applications.candidateUserId,
            lifecycleState: applications.lifecycleState,
            jobTitle: jobs.title,
            jobStatus: jobs.status,
            jobPausedByEmployer: jobs.pausedByEmployer,
            jobDeletedAt: jobs.deletedAt,
            orgName: organizations.name,
            orgSlug: organizations.slug,
            orgVerificationStatus: organizations.verificationStatus,
            orgBannedAt: organizations.bannedAt,
            orgDeletedAt: organizations.deletedAt,
            candidateName: users.name,
            candidateEmail: users.email,
          })
          .from(applications)
          .innerJoin(jobs, eq(applications.jobId, jobs.id))
          .innerJoin(organizations, eq(applications.organizationId, organizations.id))
          .innerJoin(users, eq(applications.candidateUserId, users.id))
          .where(eq(applications.id, claimed.applicationId))
          .limit(1),
        db
          .select({
            userId: users.id,
            name: users.name,
            email: users.email,
          })
          .from(interviewRoundInterviewers)
          .innerJoin(users, eq(interviewRoundInterviewers.interviewerUserId, users.id))
          .where(eq(interviewRoundInterviewers.interviewRoundId, claimed.id))
          .orderBy(asc(users.name)),
      ]);

      // PM-004 re-verification after atomic claim: rollback claim timestamp if org/job was frozen or app closed
      const freeze = appMeta
        ? getInFlightFreezeStatus({
            orgVerificationStatus: appMeta.orgVerificationStatus,
            orgBannedAt: appMeta.orgBannedAt,
            orgDeletedAt: appMeta.orgDeletedAt,
            jobStatus: appMeta.jobStatus,
            jobPausedByEmployer: appMeta.jobPausedByEmployer,
            jobDeletedAt: appMeta.jobDeletedAt,
          })
        : null;

      if (!appMeta || appMeta.lifecycleState !== "active" || freeze?.isFrozen) {
        await db
          .update(interviewRounds)
          .set(config.kind === "24h" ? { reminder24hSentAt: null } : { reminder2hSentAt: null })
          .where(and(eq(interviewRounds.id, claimed.id), eq(sentAtCol, now)));
        claimedCount -= 1;
        continue;
      }

      const timeLabel = formatInterviewRangeLabel(claimed.scheduledStartAt, claimed.scheduledEndAt);
      const locationLabel = formatLocationLabel(
        claimed.locationType,
        claimed.meetingLink,
        claimed.locationAddress
      );

      const emailPromises: Promise<unknown>[] = [];
      const candidateEmail = renderInterviewReminderEmail({
        recipientName: appMeta.candidateName,
        candidateName: appMeta.candidateName,
        orgName: appMeta.orgName,
        jobTitle: appMeta.jobTitle,
        roundTitle: claimed.title,
        reminderWindowLabel: config.windowLabel,
        scheduledTimeLabel: timeLabel,
        locationLabel,
        meetingLink: claimed.meetingLink,
        detailUrl: `${appUrl}/candidate/applications/${appMeta.id}`,
      });
      emailPromises.push(sendEmail({ to: appMeta.candidateEmail, ...candidateEmail }));

      const emailedSet = new Set<string>([appMeta.candidateEmail.toLowerCase()]);
      for (const interviewer of panelInterviewers) {
        const normalizedEmail = interviewer.email.toLowerCase();
        if (emailedSet.has(normalizedEmail)) {
          continue;
        }
        emailedSet.add(normalizedEmail);
        const interviewerEmail = renderInterviewReminderEmail({
          recipientName: interviewer.name,
          candidateName: appMeta.candidateName,
          orgName: appMeta.orgName,
          jobTitle: appMeta.jobTitle,
          roundTitle: claimed.title,
          reminderWindowLabel: config.windowLabel,
          scheduledTimeLabel: timeLabel,
          locationLabel,
          meetingLink: claimed.meetingLink,
          detailUrl: `${appUrl}/workspace/${appMeta.orgSlug}/applicants`,
        });
        emailPromises.push(sendEmail({ to: interviewer.email, ...interviewerEmail }));
      }

      // Await all reminder emails; if any throws, catch block resets reminder_*_sent_at to NULL for retry
      await Promise.all(emailPromises);

      const notificationRows: Array<typeof notifications.$inferInsert> = [
        {
          userId: appMeta.candidateUserId,
          type: config.notificationType,
          title: `Nhắc lịch phỏng vấn (${config.windowLabel}): ${claimed.title}`,
          bodyPlain: `Buổi phỏng vấn vị trí ${appMeta.jobTitle} tại ${appMeta.orgName} diễn ra vào ${timeLabel}.`,
          actionUrl: `/candidate/applications/${appMeta.id}`,
          payloadJson: { applicationId: appMeta.id, roundId: claimed.id, window: config.kind },
          createdAt: now,
        },
      ];

      const notifiedUsers = new Set<string>([appMeta.candidateUserId]);
      for (const interviewer of panelInterviewers) {
        if (notifiedUsers.has(interviewer.userId)) {
          continue;
        }
        notifiedUsers.add(interviewer.userId);
        notificationRows.push({
          userId: interviewer.userId,
          type: config.notificationType,
          title: `Nhắc lịch phỏng vấn (${config.windowLabel}): ${claimed.title}`,
          bodyPlain: `Buổi phỏng vấn với ứng viên ${appMeta.candidateName} (${appMeta.jobTitle}) diễn ra vào ${timeLabel}.`,
          actionUrl: `/workspace/${appMeta.orgSlug}/applicants`,
          payloadJson: { applicationId: appMeta.id, roundId: claimed.id, window: config.kind },
          createdAt: now,
        });
      }

      await db.insert(notifications).values(notificationRows);
      sentCount += 1;
    } catch (error) {
      failedCount += 1;
      logger.error(
        { err: error, roundId: claimed.id, reminderKind: config.kind },
        "Interview reminder delivery failed; resetting claim timestamp for retry"
      );

      try {
        await db
          .update(interviewRounds)
          .set(config.kind === "24h" ? { reminder24hSentAt: null } : { reminder2hSentAt: null })
          .where(and(eq(interviewRounds.id, claimed.id), eq(sentAtCol, now)));
      } catch (resetError) {
        logger.error(
          { err: resetError, roundId: claimed.id, reminderKind: config.kind },
          "Failed to reset interview reminder claim timestamp"
        );
      }
    }
  }

  return { claimed: claimedCount, sent: sentCount, failed: failedCount };
}

/**
 * PM-004 Reliable Cron Processor:
 * 1. Batch lazy-expires overdue `awaiting_slot_pick` interview rounds (`LIMIT 100`) & overdue `pending` offers (`LIMIT 100`).
 * 2. Sends 24h (`now + 22h..26h`) and 2h (`now + 30m..3h`) interview reminders (`LIMIT 50` each) using Atomic Claim
 *    (`UPDATE ... WHERE reminder_*_sent_at IS NULL RETURNING`) so concurrent runs deliver strictly once.
 */
export async function processInterviewRemindersAndExpiries(
  now: Date = new Date()
): Promise<ProcessInterviewRemindersResult> {
  const expiredRoundsCount = await expireOverdueRoundsBatch(now);
  const expiredOffersCount = await expireOverdueOffersBatch(now);
  const reminders24h = await claimAndSendReminderWindow(REMINDER_24H_CONFIG, now);
  const reminders2h = await claimAndSendReminderWindow(REMINDER_2H_CONFIG, now);

  return {
    expiredRoundsCount,
    expiredOffersCount,
    reminders24hClaimed: reminders24h.claimed,
    reminders24hSent: reminders24h.sent,
    reminders24hFailed: reminders24h.failed,
    reminders2hClaimed: reminders2h.claimed,
    reminders2hSent: reminders2h.sent,
    reminders2hFailed: reminders2h.failed,
  };
}
