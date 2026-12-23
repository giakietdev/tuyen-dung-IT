import { z } from "zod";

const emailField = z
  .string()
  .trim()
  .min(1, "Vui lòng nhập địa chỉ email.")
  .pipe(z.email("Địa chỉ email không đúng định dạng."));

const strongPasswordField = z
  .string()
  .min(8, "Mật khẩu cần tối thiểu 8 ký tự.")
  .max(128, "Mật khẩu tối đa 128 ký tự.")
  .regex(/[A-Za-z]/, "Mật khẩu cần có ít nhất 1 chữ cái.")
  .regex(/\d/, "Mật khẩu cần có ít nhất 1 chữ số.");

export const revokeSessionSchema = z.object({
  sessionId: z.string().trim().min(1, "Thiếu mã phiên đăng nhập.").max(128),
});

export const revokeOtherSessionsSchema = z.object({
  confirm: z.literal(true),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Vui lòng nhập mật khẩu hiện tại.").max(128),
  newPassword: strongPasswordField,
});

export const setLocalPasswordSchema = z.object({
  newPassword: strongPasswordField,
});

export const changeEmailSchema = z.object({
  newEmail: emailField,
});

export const regenerateBackupCodesSchema = z.object({
  password: z.string().min(1, "Vui lòng nhập mật khẩu tài khoản để xác nhận.").max(128),
});

export type RevokeSessionInput = z.infer<typeof revokeSessionSchema>;
export type RevokeOtherSessionsInput = z.infer<typeof revokeOtherSessionsSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type SetLocalPasswordInput = z.infer<typeof setLocalPasswordSchema>;
export type ChangeEmailInput = z.infer<typeof changeEmailSchema>;
export type RegenerateBackupCodesInput = z.infer<typeof regenerateBackupCodesSchema>;
