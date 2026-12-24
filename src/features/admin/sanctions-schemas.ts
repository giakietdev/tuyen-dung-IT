import { z } from "zod";
import { USER_SANCTION_SCOPES } from "@/db/schema";
import { SANCTION_DURATION_PRESETS } from "@/lib/constants";

const optionalRevokeReasonSchema = z
  .string()
  .trim()
  .optional()
  .superRefine((value, ctx) => {
    if (value === undefined || value.length === 0) {
      return;
    }
    if (value.length < 3) {
      ctx.addIssue({
        code: "custom",
        message: "Ghi chú gỡ hạn chế tối thiểu 3 ký tự nếu được cung cấp.",
      });
    } else if (value.length > 500) {
      ctx.addIssue({
        code: "custom",
        message: "Ghi chú gỡ hạn chế tối đa 500 ký tự.",
      });
    }
  })
  .transform((value) => (value && value.length > 0 ? value : undefined));

export const applyUserSanctionSchema = z.object({
  userId: z.uuid("ID người dùng không hợp lệ."),
  scope: z.enum(USER_SANCTION_SCOPES),
  duration: z.enum(SANCTION_DURATION_PRESETS),
  reason: z
    .string()
    .trim()
    .min(5, "Vui lòng nhập lý do áp dụng hạn chế tối thiểu 5 ký tự.")
    .max(500, "Lý do áp dụng hạn chế tối đa 500 ký tự."),
});

export const revokeUserSanctionSchema = z.object({
  sanctionId: z.uuid("ID hạn chế không hợp lệ."),
  reason: optionalRevokeReasonSchema,
});

export type ApplyUserSanctionInput = z.input<typeof applyUserSanctionSchema>;
export type RevokeUserSanctionInput = z.input<typeof revokeUserSanctionSchema>;
