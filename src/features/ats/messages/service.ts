import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  applicationMessages,
  applications,
  jobCollaborators,
  jobs,
  members,
  notifications,
  organizations,
  users,
  type MessageSenderSide,
} from "@/db/schema";
import {
  ATS_CHAT_EMPLOYER_SEND_ROLES,
  AtsMessageServiceError,
  computeChatReadOnlyState,
  sendApplicationMessageSchema,
  serializeMessageForRealtime,
  type ApplicationMessageDto,
  type MarkApplicationMessagesReadResult,
  type SendApplicationMessageInput,
  type SendApplicationMessageResult,
} from "@/features/ats/messages/schemas";
import { ForbiddenError, type OrgAccessContext } from "@/features/auth/guards";
import { getInFlightFreezeStatus } from "@/features/moderation/in-flight-guard";
import {
  formatSanctionBlockMessage,
  getActiveUserSanction,
} from "@/features/moderation/sanctions-gate";
import { checkRateLimit } from "@/lib/rate-limit";
import { broadcastRealtimeEvent } from "@/lib/realtime";

const uuidSchema = z.string().uuid();
const NOTIFICATION_PREVIEW_MAX_LENGTH = 160;

function truncatePreview(bodyPlain: string): string {
  if (bodyPlain.length <= NOTIFICATION_PREVIEW_MAX_LENGTH) {
    return bodyPlain;
  }
  return `${bodyPlain.slice(0, NOTIFICATION_PREVIEW_MAX_LENGTH - 1)}…`;
}

function isEmployerSendRole(role: string): boolean {
  return (ATS_CHAT_EMPLOYER_SEND_ROLES as readonly string[]).includes(role);
}

/**
 * Candidate sends a 1-1 message on their own application.
 * - Enforces 1..2000 plain-text length, closed_at + 14d read-only lock, and `ats_chat` rate limit.
 * - Notifies workspace HR members and broadcasts post-commit on `app:${applicationId}`.
 */
export async function sendCandidateApplicationMessage(
  userId: string,
  rawInput: SendApplicationMessageInput,
  now: Date = new Date()
): Promise<SendApplicationMessageResult> {
  const parsed = sendApplicationMessageSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AtsMessageServiceError(
      parsed.error.issues[0]?.message ?? "Nội dung tin nhắn không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }
  const input = parsed.data;

  const chatSanction = await getActiveUserSanction(userId, "chat_mute", now);
  if (chatSanction) {
    throw new AtsMessageServiceError(
      formatSanctionBlockMessage(chatSanction),
      403,
      "USER_SANCTIONED_CHAT_MUTE",
      {
        sanctionId: chatSanction.id,
        scope: chatSanction.scope,
        expiresAt: chatSanction.expiresAt?.toISOString() ?? null,
      }
    );
  }

  const [app] = await db
    .select({
      id: applications.id,
      jobId: applications.jobId,
      organizationId: applications.organizationId,
      closedAt: applications.closedAt,
      jobTitle: jobs.title,
      jobStatus: jobs.status,
      jobPausedByEmployer: jobs.pausedByEmployer,
      jobDeletedAt: jobs.deletedAt,
      orgSlug: organizations.slug,
      orgVerificationStatus: organizations.verificationStatus,
      orgBannedAt: organizations.bannedAt,
      orgDeletedAt: organizations.deletedAt,
      candidateName: users.name,
    })
    .from(applications)
    .innerJoin(jobs, eq(applications.jobId, jobs.id))
    .innerJoin(organizations, eq(applications.organizationId, organizations.id))
    .innerJoin(users, eq(applications.candidateUserId, users.id))
    .where(
      and(
        eq(applications.id, input.applicationId),
        eq(applications.candidateUserId, userId)
      )
    )
    .limit(1);

  if (!app) {
    throw new AtsMessageServiceError(
      "Không tìm thấy đơn ứng tuyển.",
      404,
      "APPLICATION_NOT_FOUND"
    );
  }

  const precheckFreeze = getInFlightFreezeStatus({
    orgVerificationStatus: app.orgVerificationStatus,
    orgBannedAt: app.orgBannedAt,
    orgDeletedAt: app.orgDeletedAt,
    jobStatus: app.jobStatus,
    jobPausedByEmployer: app.jobPausedByEmployer,
    jobDeletedAt: app.jobDeletedAt,
  });
  if (precheckFreeze.isFrozen) {
    throw new AtsMessageServiceError(
      precheckFreeze.message ??
        "Doanh nghiệp hoặc tin tuyển dụng đang tạm đóng băng kiểm duyệt nên không thể gửi tin nhắn.",
      403,
      "CHAT_FROZEN_BY_MODERATION",
      { reasonCode: precheckFreeze.reasonCode }
    );
  }

  const readOnlyState = computeChatReadOnlyState({
    closedAt: app.closedAt,
    now,
    viewerOrgRole: null,
  });
  if (readOnlyState.isReadOnly && readOnlyState.readOnlyReason === "archived_14d") {
    throw new AtsMessageServiceError(
      "Cuộc trò chuyện đã chuyển sang chế độ chỉ đọc sau 14 ngày kể từ khi hồ sơ đóng.",
      403,
      "CHAT_READ_ONLY_ARCHIVED",
      { readOnlyAt: readOnlyState.readOnlyAt?.toISOString() ?? null }
    );
  }

  const rate = await checkRateLimit("ats_chat", userId);
  if (!rate.allowed) {
    throw new AtsMessageServiceError(
      "Bạn gửi tin nhắn quá nhanh. Vui lòng thử lại sau ít phút.",
      429,
      "CHAT_RATE_LIMITED",
      { resetAt: rate.resetAt }
    );
  }

  const messageDto = await db.transaction(async (tx) => {
    // Re-check moderation Soft Freeze inside TX before insert & post-commit Realtime broadcast
    const [txModerationState] = await tx
      .select({
        orgVerificationStatus: organizations.verificationStatus,
        orgBannedAt: organizations.bannedAt,
        orgDeletedAt: organizations.deletedAt,
        jobStatus: jobs.status,
        jobPausedByEmployer: jobs.pausedByEmployer,
        jobDeletedAt: jobs.deletedAt,
      })
      .from(jobs)
      .innerJoin(organizations, eq(jobs.organizationId, organizations.id))
      .where(and(eq(jobs.id, app.jobId), eq(organizations.id, app.organizationId)))
      .limit(1);

    if (txModerationState) {
      const txFreeze = getInFlightFreezeStatus(txModerationState);
      if (txFreeze.isFrozen) {
        throw new AtsMessageServiceError(
          txFreeze.message ??
            "Doanh nghiệp hoặc tin tuyển dụng đang tạm đóng băng kiểm duyệt nên không thể gửi tin nhắn.",
          403,
          "CHAT_FROZEN_BY_MODERATION",
          { reasonCode: txFreeze.reasonCode }
        );
      }
    }

    const [inserted] = await tx
      .insert(applicationMessages)
      .values({
        applicationId: app.id,
        senderUserId: userId,
        senderSide: "candidate",
        bodyPlain: input.bodyPlain,
        createdAt: now,
      })
      .returning();

    if (!inserted) {
      throw new AtsMessageServiceError(
        "Không thể gửi tin nhắn lúc này.",
        500,
        "MESSAGE_INSERT_FAILED"
      );
    }

    const hrMembers = await tx
      .select({ userId: members.userId })
      .from(members)
      .where(
        and(
          eq(members.organizationId, app.organizationId),
          inArray(members.role, [...ATS_CHAT_EMPLOYER_SEND_ROLES])
        )
      );

    const recipientIds = Array.from(
      new Set(hrMembers.map((row) => row.userId).filter((id) => id !== userId))
    );

    if (recipientIds.length > 0) {
      await tx.insert(notifications).values(
        recipientIds.map((hrUserId) => ({
          userId: hrUserId,
          type: "application_message",
          title: `Tin nhắn mới từ ${app.candidateName} — ${app.jobTitle}`,
          bodyPlain: truncatePreview(input.bodyPlain),
          actionUrl: `/workspace/${app.orgSlug}/applicants`,
          payloadJson: {
            applicationId: app.id,
            messageId: inserted.id,
            senderSide: "candidate",
          },
          createdAt: now,
        }))
      );
    }

    const dto: ApplicationMessageDto = {
      id: inserted.id,
      applicationId: inserted.applicationId,
      senderUserId: inserted.senderUserId,
      senderName: app.candidateName,
      senderSide: inserted.senderSide,
      bodyPlain: inserted.bodyPlain,
      readAt: inserted.readAt,
      createdAt: inserted.createdAt,
    };

    return dto;
  });

  await broadcastRealtimeEvent({
    topic: `app:${app.id}`,
    event: "message_created",
    payload: serializeMessageForRealtime(messageDto),
  });

  return { message: messageDto };
}

/**
 * Workspace HR member (`owner` | `company_admin` | `recruiter`) sends a 1-1 message.
 * - `hiring_manager` is strictly rejected with 403 FORBIDDEN.
 * - Atomically updates `applications.first_responded_at = COALESCE(first_responded_at, now)`.
 * - Notifies candidate and broadcasts post-commit on `app:${applicationId}`.
 */
export async function sendWorkspaceApplicationMessage(
  ctx: OrgAccessContext,
  rawInput: SendApplicationMessageInput,
  now: Date = new Date()
): Promise<SendApplicationMessageResult> {
  if (!isEmployerSendRole(ctx.member.role)) {
    throw new ForbiddenError(
      "Hiring managers only have read-only access to candidate chat messages"
    );
  }

  const parsed = sendApplicationMessageSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AtsMessageServiceError(
      parsed.error.issues[0]?.message ?? "Nội dung tin nhắn không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }
  const input = parsed.data;

  const chatSanction = await getActiveUserSanction(ctx.session.user.id, "chat_mute", now);
  if (chatSanction) {
    throw new AtsMessageServiceError(
      formatSanctionBlockMessage(chatSanction),
      403,
      "USER_SANCTIONED_CHAT_MUTE",
      {
        sanctionId: chatSanction.id,
        scope: chatSanction.scope,
        expiresAt: chatSanction.expiresAt?.toISOString() ?? null,
      }
    );
  }

  const [app] = await db
    .select({
      id: applications.id,
      jobId: applications.jobId,
      candidateUserId: applications.candidateUserId,
      closedAt: applications.closedAt,
      jobTitle: jobs.title,
    })
    .from(applications)
    .innerJoin(jobs, eq(applications.jobId, jobs.id))
    .where(
      and(
        eq(applications.id, input.applicationId),
        eq(applications.organizationId, ctx.organization.id),
        isNull(jobs.deletedAt)
      )
    )
    .limit(1);

  if (!app) {
    throw new AtsMessageServiceError(
      "Không tìm thấy đơn ứng tuyển.",
      404,
      "APPLICATION_NOT_FOUND"
    );
  }

  const readOnlyState = computeChatReadOnlyState({
    closedAt: app.closedAt,
    now,
    viewerOrgRole: ctx.member.role,
  });
  if (readOnlyState.isReadOnly && readOnlyState.readOnlyReason === "archived_14d") {
    throw new AtsMessageServiceError(
      "Cuộc trò chuyện đã chuyển sang chế độ chỉ đọc sau 14 ngày kể từ khi hồ sơ đóng.",
      403,
      "CHAT_READ_ONLY_ARCHIVED",
      { readOnlyAt: readOnlyState.readOnlyAt?.toISOString() ?? null }
    );
  }

  const rate = await checkRateLimit("ats_chat", ctx.session.user.id);
  if (!rate.allowed) {
    throw new AtsMessageServiceError(
      "Bạn gửi tin nhắn quá nhanh. Vui lòng thử lại sau ít phút.",
      429,
      "CHAT_RATE_LIMITED",
      { resetAt: rate.resetAt }
    );
  }

  const nowIso = now.toISOString();

  const messageDto = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(applicationMessages)
      .values({
        applicationId: app.id,
        senderUserId: ctx.session.user.id,
        senderSide: "employer",
        bodyPlain: input.bodyPlain,
        createdAt: now,
      })
      .returning();

    if (!inserted) {
      throw new AtsMessageServiceError(
        "Không thể gửi tin nhắn lúc này.",
        500,
        "MESSAGE_INSERT_FAILED"
      );
    }

    await tx
      .update(applications)
      .set({
        firstRespondedAt: sql`COALESCE(${applications.firstRespondedAt}, ${nowIso}::timestamptz)`,
        updatedAt: now,
      })
      .where(eq(applications.id, app.id));

    if (app.candidateUserId !== ctx.session.user.id) {
      await tx.insert(notifications).values({
        userId: app.candidateUserId,
        type: "application_message",
        title: `Tin nhắn mới từ ${ctx.organization.name} — ${app.jobTitle}`,
        bodyPlain: truncatePreview(input.bodyPlain),
        actionUrl: `/candidate/applications/${app.id}`,
        payloadJson: {
          applicationId: app.id,
          messageId: inserted.id,
          senderSide: "employer",
        },
        createdAt: now,
      });
    }

    const dto: ApplicationMessageDto = {
      id: inserted.id,
      applicationId: inserted.applicationId,
      senderUserId: inserted.senderUserId,
      senderName: ctx.session.user.name,
      senderSide: inserted.senderSide,
      bodyPlain: inserted.bodyPlain,
      readAt: inserted.readAt,
      createdAt: inserted.createdAt,
    };

    return dto;
  });

  await broadcastRealtimeEvent({
    topic: `app:${app.id}`,
    event: "message_created",
    payload: serializeMessageForRealtime(messageDto),
  });

  return { message: messageDto };
}

/**
 * Marks all unread messages from the counterpart side on an application as read (`readAt = now`).
 * Verifies ownership (candidate) or org/job membership (employer) before mutating.
 */
export async function markApplicationMessagesRead(
  userId: string,
  applicationId: string,
  viewerSide: MessageSenderSide,
  now: Date = new Date()
): Promise<MarkApplicationMessagesReadResult> {
  if (!uuidSchema.safeParse(applicationId).success) {
    throw new AtsMessageServiceError("Mã đơn ứng tuyển không hợp lệ.", 400, "VALIDATION_ERROR");
  }

  const [app] = await db
    .select({
      id: applications.id,
      jobId: applications.jobId,
      organizationId: applications.organizationId,
      candidateUserId: applications.candidateUserId,
    })
    .from(applications)
    .where(eq(applications.id, applicationId))
    .limit(1);

  if (!app) {
    throw new AtsMessageServiceError(
      "Không tìm thấy đơn ứng tuyển.",
      404,
      "APPLICATION_NOT_FOUND"
    );
  }

  if (viewerSide === "candidate") {
    if (app.candidateUserId !== userId) {
      throw new ForbiddenError("You do not have access to this application thread");
    }
  } else {
    const [member] = await db
      .select({ role: members.role })
      .from(members)
      .where(
        and(
          eq(members.organizationId, app.organizationId),
          eq(members.userId, userId)
        )
      )
      .limit(1);

    if (!member) {
      throw new ForbiddenError("You do not have access to this organization workspace");
    }

    if (member.role === "hiring_manager") {
      const [collaborator] = await db
        .select({ role: jobCollaborators.role })
        .from(jobCollaborators)
        .where(
          and(
            eq(jobCollaborators.jobId, app.jobId),
            eq(jobCollaborators.userId, userId)
          )
        )
        .limit(1);

      if (!collaborator) {
        throw new ForbiddenError("Hiring managers can only access jobs assigned to them");
      }
    }
  }

  const counterpartSide: MessageSenderSide =
    viewerSide === "candidate" ? "employer" : "candidate";

  const updated = await db
    .update(applicationMessages)
    .set({ readAt: now })
    .where(
      and(
        eq(applicationMessages.applicationId, app.id),
        eq(applicationMessages.senderSide, counterpartSide),
        isNull(applicationMessages.readAt)
      )
    )
    .returning({ id: applicationMessages.id });

  return {
    applicationId: app.id,
    viewerSide,
    markedCount: updated.length,
    readAt: now,
  };
}
