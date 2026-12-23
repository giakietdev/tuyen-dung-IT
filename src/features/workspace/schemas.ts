import { z } from "zod";
import { isValidCitySlug } from "@/lib/locations";
import { toSafeHttpUrl } from "@/lib/safe-url";

const VN_TAX_CODE_RE = /^\d{10}(?:-\d{3})?$/;

export const INVITABLE_ORG_ROLES = ["company_admin", "recruiter", "hiring_manager"] as const;
export type InvitableOrgRole = (typeof INVITABLE_ORG_ROLES)[number];

export const MANAGEABLE_ORG_ROLES = [
  "owner",
  "company_admin",
  "recruiter",
  "hiring_manager",
] as const;
export type ManageableOrgRole = (typeof MANAGEABLE_ORG_ROLES)[number];

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function slugifyOrgName(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export const createOrganizationSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Tên công ty cần tối thiểu 2 ký tự.")
    .max(120, "Tên công ty tối đa 120 ký tự."),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, "Đường dẫn slug cần tối thiểu 2 ký tự.")
    .max(64, "Đường dẫn slug tối đa 64 ký tự.")
    .regex(SLUG_RE, "Slug chỉ gồm chữ thường không dấu, số và dấu gạch ngang (-)."),
  websiteUrl: z
    .string()
    .trim()
    .optional()
    .transform((val) => (val === "" ? undefined : val))
    .refine(
      (val) => val === undefined || toSafeHttpUrl(val) !== null,
      "URL website không hợp lệ (cần bắt đầu bằng http:// hoặc https://).",
    ),
  taxCode: z
    .string()
    .trim()
    .optional()
    .transform((val) => {
      if (!val) {
        return undefined;
      }
      const normalized = val.replace(/\s+/g, "");
      return normalized.length === 0 ? undefined : normalized;
    })
    .refine(
      (val) => val === undefined || VN_TAX_CODE_RE.test(val),
      "Mã số thuế phải gồm 10 chữ số (hoặc 10 chữ số kèm -3 chữ số chi nhánh).",
    ),
  address: z
    .string()
    .trim()
    .max(240, "Địa chỉ tối đa 240 ký tự.")
    .optional()
    .transform((val) => (val === "" ? undefined : val)),
  citySlug: z
    .string()
    .trim()
    .toLowerCase()
    .optional()
    .transform((val) => (val === "" ? undefined : val))
    .refine(
      (val) => val === undefined || isValidCitySlug(val),
      "Thành phố không hợp lệ.",
    ),
});

export const inviteOrgMemberSchema = z.object({
  orgSlug: z.string().trim().min(1, "Thiếu thông tin tổ chức."),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Vui lòng nhập email người được mời.")
    .pipe(z.email("Địa chỉ email không đúng định dạng.")),
  role: z.enum(INVITABLE_ORG_ROLES, {
    error: "Vai trò không hợp lệ.",
  }),
});

export const revokeOrgInvitationSchema = z.object({
  orgSlug: z.string().trim().min(1, "Thiếu thông tin tổ chức."),
  invitationId: z.uuid("ID lời mời không hợp lệ."),
});

export const acceptOrgInvitationSchema = z.object({
  token: z.string().trim().min(1, "Mã lời mời không hợp lệ."),
});

export const updateOrgMemberRoleSchema = z.object({
  orgSlug: z.string().trim().min(1, "Thiếu thông tin tổ chức."),
  memberId: z.uuid("ID thành viên không hợp lệ."),
  role: z.enum(MANAGEABLE_ORG_ROLES, {
    error: "Vai trò không hợp lệ.",
  }),
});

export const removeOrgMemberSchema = z.object({
  orgSlug: z.string().trim().min(1, "Thiếu thông tin tổ chức."),
  memberId: z.uuid("ID thành viên không hợp lệ."),
});

export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;
export type InviteOrgMemberInput = z.infer<typeof inviteOrgMemberSchema>;
export type RevokeOrgInvitationInput = z.infer<typeof revokeOrgInvitationSchema>;
export type AcceptOrgInvitationInput = z.infer<typeof acceptOrgInvitationSchema>;
export type UpdateOrgMemberRoleInput = z.infer<typeof updateOrgMemberRoleSchema>;
export type RemoveOrgMemberInput = z.infer<typeof removeOrgMemberSchema>;
