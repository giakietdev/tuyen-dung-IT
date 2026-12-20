import { z } from "zod";
import type { MessageSenderSide, OrgRole } from "@/db/schema";
import {
  ATS_CHAT_MAX_LENGTH,
  ATS_CHAT_READONLY_DAYS_AFTER_CLOSE,
} from "@/lib/constants";

export const ATS_CHAT_EMPLOYER_SEND_ROLES = [
  "owner",
  "company_admin",
  "recruiter",
] as const;
export type AtsChatEmployerSendRole = (typeof ATS_CHAT_EMPLOYER_SEND_ROLES)[number];

export const CHAT_READ_ONLY_REASONS = [
  "archived_14d",
  "hiring_manager_readonly",
  "moderation_frozen",
] as const;
export type ChatReadOnlyReason = (typeof CHAT_READ_ONLY_REASONS)[number];

const MS_PER_DAY = 86_400_000;

export class AtsMessageServiceError extends Error {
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
    this.name = "AtsMessageServiceError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export const sendApplicationMessageSchema = z.object({
  applicationId: z.string().uuid("Mã đơn ứng tuyển không hợp lệ."),
  bodyPlain: z
    .string()
    .trim()
    .min(1, "Tin nhắn không được để trống.")
    .max(ATS_CHAT_MAX_LENGTH, `Tin nhắn tối đa ${ATS_CHAT_MAX_LENGTH.toLocaleString("vi-VN")} ký tự.`),
});

export type SendApplicationMessageInput = z.input<typeof sendApplicationMessageSchema>;
export type SendApplicationMessageParsed = z.output<typeof sendApplicationMessageSchema>;

export interface ApplicationMessageDto {
  id: string;
  applicationId: string;
  senderUserId: string;
  senderName: string;
  senderSide: MessageSenderSide;
  bodyPlain: string;
  readAt: Date | null;
  createdAt: Date;
}

export interface ChatReadOnlyState {
  isReadOnly: boolean;
  readOnlyReason: ChatReadOnlyReason | null;
  readOnlyAt: Date | null;
}

export interface ApplicationMessagesThreadResult extends ChatReadOnlyState {
  applicationId: string;
  messages: ApplicationMessageDto[];
  unreadCount: number;
}

export interface SendApplicationMessageResult {
  message: ApplicationMessageDto;
}

export interface MarkApplicationMessagesReadResult {
  applicationId: string;
  viewerSide: MessageSenderSide;
  markedCount: number;
  readAt: Date;
}

/**
 * Computes the read-only state for an application chat thread:
 * - Threads lock permanently to read-only 14 days after `applications.closed_at`.
 * - Workspace `hiring_manager` viewers always have read-only access.
 */
export function computeChatReadOnlyState(params: {
  closedAt: Date | null;
  now: Date;
  viewerOrgRole?: OrgRole | null;
}): ChatReadOnlyState {
  const readOnlyAt = params.closedAt
    ? new Date(params.closedAt.getTime() + ATS_CHAT_READONLY_DAYS_AFTER_CLOSE * MS_PER_DAY)
    : null;

  if (readOnlyAt && params.now.getTime() > readOnlyAt.getTime()) {
    return {
      isReadOnly: true,
      readOnlyReason: "archived_14d",
      readOnlyAt,
    };
  }

  if (params.viewerOrgRole === "hiring_manager") {
    return {
      isReadOnly: true,
      readOnlyReason: "hiring_manager_readonly",
      readOnlyAt,
    };
  }

  return {
    isReadOnly: false,
    readOnlyReason: null,
    readOnlyAt,
  };
}

export function serializeMessageForRealtime(
  dto: ApplicationMessageDto
): Record<string, unknown> {
  return {
    id: dto.id,
    applicationId: dto.applicationId,
    senderUserId: dto.senderUserId,
    senderName: dto.senderName,
    senderSide: dto.senderSide,
    bodyPlain: dto.bodyPlain,
    readAt: dto.readAt ? dto.readAt.toISOString() : null,
    createdAt: dto.createdAt.toISOString(),
  };
}
