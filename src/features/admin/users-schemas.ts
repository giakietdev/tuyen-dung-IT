import { z } from "zod";
import { PLATFORM_ROLES } from "@/db/schema";
import { SANCTION_DURATION_PRESETS } from "@/lib/constants";

export const USER_STATUS_FILTERS = ["all", "active", "banned"] as const;
export type UserStatusFilter = (typeof USER_STATUS_FILTERS)[number];

export const USER_ROLE_FILTERS = ["all", ...PLATFORM_ROLES] as const;
export type UserRoleFilter = (typeof USER_ROLE_FILTERS)[number];

const optionalTrimmedString = (maxLength: number) =>
  z
    .string()
    .trim()
    .max(maxLength)
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined));

const optionalUnbanReasonSchema = z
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
        message: "Ghi chú mở khóa tối thiểu 3 ký tự nếu được cung cấp.",
      });
    } else if (value.length > 500) {
      ctx.addIssue({
        code: "custom",
        message: "Ghi chú mở khóa tối đa 500 ký tự.",
      });
    }
  })
  .transform((value) => (value && value.length > 0 ? value : undefined));

export const userStatusFilterSchema = z.enum(USER_STATUS_FILTERS);
export const userRoleFilterSchema = z.enum(USER_ROLE_FILTERS);

export const listUsersAdminFilterSchema = z.object({
  status: userStatusFilterSchema.optional().default("all"),
  role: userRoleFilterSchema.optional().default("all"),
  query: optionalTrimmedString(160),
  targetId: z.uuid("ID người dùng không hợp lệ.").optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const banUserSchema = z.object({
  userId: z.uuid("ID người dùng không hợp lệ."),
  duration: z.enum(SANCTION_DURATION_PRESETS).default("permanent"),
  reason: z
    .string()
    .trim()
    .min(5, "Vui lòng nhập lý do tạm khóa tối thiểu 5 ký tự.")
    .max(500, "Lý do tạm khóa tối đa 500 ký tự."),
});

export const unbanUserSchema = z.object({
  userId: z.uuid("ID người dùng không hợp lệ."),
  reason: optionalUnbanReasonSchema,
});

export const updateUserPlatformRoleSchema = z.object({
  userId: z.uuid("ID người dùng không hợp lệ."),
  nextRole: z.enum(PLATFORM_ROLES),
  reason: z
    .string()
    .trim()
    .min(5, "Vui lòng nhập lý do thay đổi vai trò tối thiểu 5 ký tự.")
    .max(500, "Lý do thay đổi vai trò tối đa 500 ký tự."),
});

export type ListUsersAdminFilterInput = z.input<typeof listUsersAdminFilterSchema>;
export type BanUserInput = z.input<typeof banUserSchema>;
export type UnbanUserInput = z.input<typeof unbanUserSchema>;
export type UpdateUserPlatformRoleInput = z.input<typeof updateUserPlatformRoleSchema>;
