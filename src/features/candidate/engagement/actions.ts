"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import {
  AuthGuardError,
  UnauthorizedError,
  requireSession,
} from "@/features/auth/guards";
import type { CreateJobAlertInput } from "@/features/candidate/engagement/schemas";
import {
  createJobAlert,
  deleteJobAlert,
  EngagementServiceError,
  toggleCompanyFollow,
  toggleJobAlert,
  toggleSavedJob,
  type CreateJobAlertResult,
  type ToggleCompanyFollowResult,
  type ToggleJobAlertResult,
  type ToggleSavedJobResult,
} from "@/features/candidate/engagement/service";
import { verifyBotIdBasic } from "@/lib/botid";
import { logger } from "@/lib/logger";
import { extractTrustedClientIp } from "@/lib/request-ip";

export interface EngagementActionErrorResult {
  ok: false;
  error: string;
  code?: string;
  statusCode?: number;
}

export type ToggleSavedJobActionResult =
  | { ok: true; data: ToggleSavedJobResult }
  | EngagementActionErrorResult;

export type ToggleCompanyFollowActionResult =
  | { ok: true; data: ToggleCompanyFollowResult }
  | EngagementActionErrorResult;

export interface PublicJobAlertResult {
  id: string;
  email: string;
  frequency: CreateJobAlertResult["frequency"];
  filters: CreateJobAlertResult["filters"];
  isActive: boolean;
  requiresEmailConfirmation: boolean;
  createdAt: Date;
}

export type CreateJobAlertActionResult =
  | { ok: true; data: PublicJobAlertResult }
  | EngagementActionErrorResult;

export type ToggleJobAlertActionResult =
  | { ok: true; data: ToggleJobAlertResult }
  | EngagementActionErrorResult;

export type DeleteJobAlertActionResult =
  | { ok: true; data: { id: string; deleted: true } }
  | EngagementActionErrorResult;

async function resolveRequestHeaders(): Promise<Headers | undefined> {
  try {
    return await headers();
  } catch {
    return undefined;
  }
}

function safeRevalidatePath(path: string): void {
  try {
    revalidatePath(path);
  } catch {
    // No-op when invoked outside Next.js request lifecycle (e.g. integration tests)
  }
}

function handleEngagementError(
  error: unknown,
  actionName: string
): EngagementActionErrorResult {
  if (error instanceof AuthGuardError) {
    return {
      ok: false,
      error: error.message,
      code: error.code,
      statusCode: error.statusCode,
    };
  }
  if (error instanceof EngagementServiceError) {
    return {
      ok: false,
      error: error.message,
      code: error.code,
      statusCode: error.statusCode,
    };
  }
  logger.error({ err: error }, `${actionName} failed`);
  return {
    ok: false,
    error: "Không thể cập nhật dữ liệu lúc này. Vui lòng thử lại.",
    code: "INTERNAL_ERROR",
    statusCode: 500,
  };
}

export async function toggleSavedJobAction(
  jobId: string
): Promise<ToggleSavedJobActionResult> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requireSession({ headers: reqHeaders });
    const data = await toggleSavedJob(session.user.id, jobId);
    safeRevalidatePath("/candidate");
    safeRevalidatePath("/candidate/saved");
    safeRevalidatePath("/search");
    return { ok: true, data };
  } catch (error) {
    return handleEngagementError(error, "toggleSavedJobAction");
  }
}

export async function toggleCompanyFollowAction(
  organizationId: string
): Promise<ToggleCompanyFollowActionResult> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requireSession({ headers: reqHeaders });
    const data = await toggleCompanyFollow(session.user.id, organizationId);
    safeRevalidatePath("/candidate");
    safeRevalidatePath("/candidate/following");
    safeRevalidatePath("/companies");
    return { ok: true, data };
  } catch (error) {
    return handleEngagementError(error, "toggleCompanyFollowAction");
  }
}

/**
 * Creates a Job Alert for either a signed-in user or a guest (by email).
 * Never returns secret `unsubscribeToken` or `confirmToken` to the client.
 */
export async function createJobAlertAction(
  input: CreateJobAlertInput
): Promise<CreateJobAlertActionResult> {
  try {
    const botCheck = await verifyBotIdBasic("action:create_job_alert");
    if (!botCheck.allowed) {
      return {
        ok: false,
        code: "BOT_DETECTED",
        statusCode: 403,
        error:
          "Không thể xác minh phiên trình duyệt hợp lệ. Vui lòng tải lại trang hoặc tắt tiện ích chặn script rồi thử lại.",
      };
    }

    const reqHeaders = await resolveRequestHeaders();
    let userId: string | null = null;
    let userEmailVerified = false;
    let fallbackEmail: string | null = null;

    if (reqHeaders) {
      try {
        const session = await requireSession({ headers: reqHeaders });
        userId = session.user.id;
        userEmailVerified = Boolean(session.user.emailVerified);
        fallbackEmail = session.user.email;
      } catch (authError) {
        if (!(authError instanceof UnauthorizedError)) {
          throw authError;
        }
      }
    }

    const created = await createJobAlert(input, {
      userId,
      userEmailVerified,
      fallbackEmail,
      clientKey: extractTrustedClientIp(reqHeaders) ?? undefined,
    });

    safeRevalidatePath("/candidate/alerts");
    return {
      ok: true,
      data: {
        id: created.id,
        email: created.email,
        frequency: created.frequency,
        filters: created.filters,
        isActive: created.isActive,
        requiresEmailConfirmation: created.requiresEmailConfirmation,
        createdAt: created.createdAt,
      },
    };
  } catch (error) {
    return handleEngagementError(error, "createJobAlertAction");
  }
}

export async function toggleJobAlertAction(
  alertId: string
): Promise<ToggleJobAlertActionResult> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requireSession({ headers: reqHeaders });
    const data = await toggleJobAlert(session.user.id, alertId);
    safeRevalidatePath("/candidate/alerts");
    return { ok: true, data };
  } catch (error) {
    return handleEngagementError(error, "toggleJobAlertAction");
  }
}

export async function deleteJobAlertAction(
  alertId: string
): Promise<DeleteJobAlertActionResult> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requireSession({ headers: reqHeaders });
    const data = await deleteJobAlert(session.user.id, alertId);
    safeRevalidatePath("/candidate/alerts");
    return { ok: true, data };
  } catch (error) {
    return handleEngagementError(error, "deleteJobAlertAction");
  }
}
