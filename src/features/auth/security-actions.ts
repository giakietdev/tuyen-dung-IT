"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { AuthGuardError, requireSession } from "@/features/auth/guards";
import {
  type ChangeEmailInput,
  type ChangePasswordInput,
  type RegenerateBackupCodesInput,
  type RevokeOtherSessionsInput,
  type RevokeSessionInput,
  type SetLocalPasswordInput,
  changeEmailSchema,
  changePasswordSchema,
  regenerateBackupCodesSchema,
  revokeOtherSessionsSchema,
  revokeSessionSchema,
  setLocalPasswordSchema,
} from "@/features/auth/security-schemas";
import {
  AccountSecurityError,
  changeUserPassword,
  regenerateUserBackupCodes,
  requestUserEmailChange,
  revokeAllOtherSessions,
  revokeSingleSession,
  setOAuthUserLocalPassword,
} from "@/features/auth/security-service";

export type SecurityActionFailure = {
  ok: false;
  error: string;
  code?: string;
};

export type RevokeSessionActionResult =
  | { ok: true; revokedSessionId: string }
  | SecurityActionFailure;

export type RevokeOtherSessionsActionResult =
  | { ok: true; revokedCount: number }
  | SecurityActionFailure;

export type ChangePasswordActionResult =
  | { ok: true }
  | SecurityActionFailure;

export type SetLocalPasswordActionResult =
  | { ok: true }
  | SecurityActionFailure;

export type RequestEmailChangeActionResult =
  | { ok: true; requiresOldEmailConfirmation: boolean }
  | SecurityActionFailure;

export type RegenerateBackupCodesActionResult =
  | { ok: true; backupCodes: string[] }
  | SecurityActionFailure;

function toActionFailure(error: unknown, fallbackMessage: string): SecurityActionFailure {
  if (error instanceof AccountSecurityError || error instanceof AuthGuardError) {
    return { ok: false, error: error.message, code: error.code };
  }
  return { ok: false, error: fallbackMessage };
}

export async function revokeSessionAction(
  input: RevokeSessionInput,
): Promise<RevokeSessionActionResult> {
  const parsed = revokeSessionSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.",
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const reqHeaders = await headers();
    const session = await requireSession({ headers: reqHeaders });
    const result = await revokeSingleSession({
      session,
      headers: reqHeaders,
      sessionId: parsed.data.sessionId,
    });
    revalidatePath("/candidate/settings/security");
    return { ok: true, revokedSessionId: result.revokedSessionId };
  } catch (error) {
    return toActionFailure(error, "Không thể thu hồi phiên đăng nhập.");
  }
}

export async function revokeOtherSessionsAction(
  input: RevokeOtherSessionsInput,
): Promise<RevokeOtherSessionsActionResult> {
  const parsed = revokeOtherSessionsSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Vui lòng xác nhận trước khi đăng xuất tất cả thiết bị khác.",
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const reqHeaders = await headers();
    const session = await requireSession({ headers: reqHeaders });
    const result = await revokeAllOtherSessions({
      session,
      headers: reqHeaders,
    });
    revalidatePath("/candidate/settings/security");
    return { ok: true, revokedCount: result.revokedCount };
  } catch (error) {
    return toActionFailure(error, "Không thể đăng xuất các thiết bị khác.");
  }
}

export async function changePasswordAction(
  input: ChangePasswordInput,
): Promise<ChangePasswordActionResult> {
  const parsed = changePasswordSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Mật khẩu không hợp lệ.",
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const reqHeaders = await headers();
    const session = await requireSession({ headers: reqHeaders });
    await changeUserPassword({
      session,
      headers: reqHeaders,
      currentPassword: parsed.data.currentPassword,
      newPassword: parsed.data.newPassword,
    });
    revalidatePath("/candidate/settings/security");
    return { ok: true };
  } catch (error) {
    return toActionFailure(error, "Không thể đổi mật khẩu.");
  }
}

export async function setLocalPasswordAction(
  input: SetLocalPasswordInput,
): Promise<SetLocalPasswordActionResult> {
  const parsed = setLocalPasswordSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Mật khẩu mới không hợp lệ.",
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const reqHeaders = await headers();
    const session = await requireSession({ headers: reqHeaders });
    await setOAuthUserLocalPassword({
      session,
      headers: reqHeaders,
      newPassword: parsed.data.newPassword,
    });
    revalidatePath("/candidate/settings/security");
    return { ok: true };
  } catch (error) {
    return toActionFailure(error, "Không thể đặt mật khẩu cục bộ.");
  }
}

export async function requestEmailChangeAction(
  input: ChangeEmailInput,
): Promise<RequestEmailChangeActionResult> {
  const parsed = changeEmailSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Địa chỉ email không hợp lệ.",
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const reqHeaders = await headers();
    const session = await requireSession({ headers: reqHeaders });
    const result = await requestUserEmailChange({
      session,
      headers: reqHeaders,
      newEmail: parsed.data.newEmail,
    });
    revalidatePath("/candidate/settings/security");
    return {
      ok: true,
      requiresOldEmailConfirmation: result.requiresOldEmailConfirmation,
    };
  } catch (error) {
    return toActionFailure(error, "Không thể gửi yêu cầu đổi email.");
  }
}

export async function regenerateBackupCodesAction(
  input: RegenerateBackupCodesInput,
): Promise<RegenerateBackupCodesActionResult> {
  const parsed = regenerateBackupCodesSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Vui lòng nhập mật khẩu để xác nhận.",
      code: "VALIDATION_ERROR",
    };
  }

  try {
    const reqHeaders = await headers();
    const session = await requireSession({ headers: reqHeaders });
    const result = await regenerateUserBackupCodes({
      session,
      headers: reqHeaders,
      password: parsed.data.password,
    });
    revalidatePath("/candidate/settings/security");
    return { ok: true, backupCodes: result.backupCodes };
  } catch (error) {
    return toActionFailure(error, "Không thể tạo lại mã dự phòng.");
  }
}
