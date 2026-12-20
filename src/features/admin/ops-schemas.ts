import { z } from "zod";
import {
  REPORT_FEEDBACK_STATUSES,
  REPORT_FEEDBACK_TYPES,
  SKILL_CATEGORIES,
} from "@/db/schema";
import { ADMIN_MAX_QUOTA_LIMIT } from "@/lib/constants";

const CANONICAL_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function deduplicateStringsCaseInsensitive(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of values) {
    const trimmed = raw.trim();
    if (!trimmed) {
      continue;
    }
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  }

  return result;
}

const canonicalSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Canonical slug không được để trống.")
  .max(80, "Canonical slug tối đa 80 ký tự.")
  .regex(
    CANONICAL_SLUG_REGEX,
    "Canonical slug chỉ gồm chữ thường không dấu, số và dấu gạch ngang (VD: spring-boot)."
  );

const skillNameSchema = z
  .string()
  .trim()
  .min(1, "Tên kỹ năng không được để trống.")
  .max(80, "Tên kỹ năng tối đa 80 ký tự.");

const aliasesSchema = z
  .array(z.string().trim().min(1).max(80))
  .max(60, "Tối đa 60 bí danh (aliases) cho mỗi kỹ năng.")
  .transform((items) => deduplicateStringsCaseInsensitive(items));

const optionalTrimmedString = (maxLength: number) =>
  z
    .string()
    .trim()
    .max(maxLength)
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined));

export const PUBLIC_CONTACT_FEEDBACK_TYPES = [
  "bug_report",
  "feature_feedback",
  "scam_job",
  "spam_company",
  "abuse_message",
] as const;

export type PublicContactFeedbackType = (typeof PUBLIC_CONTACT_FEEDBACK_TYPES)[number];

export const listSkillsAdminFilterSchema = z.object({
  query: optionalTrimmedString(100),
  category: z.enum([...SKILL_CATEGORIES, "all"]).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(200),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(30),
});

export const createSkillSchema = z.object({
  name: skillNameSchema,
  canonicalSlug: canonicalSlugSchema,
  category: z.enum(SKILL_CATEGORIES).default("other"),
  aliases: aliasesSchema.default([]),
  isFeaturedSeo: z.boolean().default(false),
});

export const updateSkillSchema = z
  .object({
    skillId: z.uuid("ID kỹ năng không hợp lệ."),
    name: skillNameSchema.optional(),
    canonicalSlug: canonicalSlugSchema.optional(),
    category: z.enum(SKILL_CATEGORIES).optional(),
    aliases: aliasesSchema.optional(),
    isFeaturedSeo: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.canonicalSlug !== undefined ||
      data.category !== undefined ||
      data.aliases !== undefined ||
      data.isFeaturedSeo !== undefined,
    {
      message: "Cần cung cấp ít nhất một trường để cập nhật kỹ năng.",
    }
  );

export const deleteSkillSchema = z.object({
  skillId: z.uuid("ID kỹ năng không hợp lệ."),
});

export const mergeSkillsSchema = z.object({
  sourceSkillId: z.uuid("ID kỹ năng nguồn không hợp lệ."),
  targetSkillId: z.uuid("ID kỹ năng đích không hợp lệ."),
});

const quotaLimitSchema = z
  .number()
  .int("Hạn mức phải là số nguyên.")
  .min(0, "Hạn mức không được nhỏ hơn 0.")
  .max(
    ADMIN_MAX_QUOTA_LIMIT,
    `Hạn mức không được vượt quá ${ADMIN_MAX_QUOTA_LIMIT}.`
  );

export const updateOrganizationQuotaSchema = z.object({
  organizationId: z.uuid("ID doanh nghiệp không hợp lệ."),
  freeActiveJobLimit: quotaLimitSchema,
  freeMonthlyPublishCap: quotaLimitSchema,
  dailyTalentInviteCap: quotaLimitSchema,
  reason: z
    .string()
    .trim()
    .min(3, "Vui lòng nhập lý do điều chỉnh tối thiểu 3 ký tự.")
    .max(1000, "Lý do điều chỉnh tối đa 1.000 ký tự."),
});

const optionalDateSchema = z
  .union([z.date(), z.string().trim().min(1)])
  .optional()
  .transform((value, ctx) => {
    if (value === undefined) {
      return undefined;
    }
    const parsed = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      ctx.addIssue({
        code: "custom",
        message: "Ngày lọc không hợp lệ.",
      });
      return z.NEVER;
    }
    return parsed;
  });

export const queryAuditLogsSchema = z.object({
  action: optionalTrimmedString(120),
  targetType: optionalTrimmedString(80),
  actorQuery: optionalTrimmedString(160),
  dateFrom: optionalDateSchema,
  dateTo: optionalDateSchema,
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const listReportsAdminFilterSchema = z.object({
  status: z.enum([...REPORT_FEEDBACK_STATUSES, "all"]).optional(),
  type: z.enum([...REPORT_FEEDBACK_TYPES, "all"]).optional(),
  targetId: z.uuid("ID mục tiêu không hợp lệ.").optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const bulkUpdateReportsByTargetSchema = z.object({
  targetType: z
    .string()
    .trim()
    .min(1, "Loại mục tiêu không được để trống.")
    .max(64, "Loại mục tiêu tối đa 64 ký tự."),
  targetId: z.uuid("ID mục tiêu không hợp lệ."),
  status: z.enum(["resolved", "dismissed"]),
  resolutionNotePlain: z
    .string()
    .trim()
    .max(2000, "Ghi chú xử lý tối đa 2.000 ký tự.")
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
});

export const updateReportStatusSchema = z.object({
  reportId: z.uuid("ID báo cáo không hợp lệ."),
  status: z.enum(REPORT_FEEDBACK_STATUSES),
  resolutionNotePlain: z
    .string()
    .trim()
    .max(2000, "Ghi chú xử lý tối đa 2.000 ký tự.")
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
});

export const submitContactFeedbackSchema = z.object({
  type: z.enum(PUBLIC_CONTACT_FEEDBACK_TYPES).default("feature_feedback"),
  title: optionalTrimmedString(150),
  descriptionPlain: z
    .string()
    .trim()
    .min(10, "Vui lòng nhập nội dung chi tiết tối thiểu 10 ký tự.")
    .max(4000, "Nội dung chi tiết tối đa 4.000 ký tự."),
  reporterEmail: z
    .union([z.literal(""), z.string().trim().email("Email liên hệ không hợp lệ.").max(255)])
    .optional()
    .transform((value) => (value && value.length > 0 ? value.toLowerCase() : undefined)),
});

export type ListSkillsAdminFilterInput = z.input<typeof listSkillsAdminFilterSchema>;
export type CreateSkillInput = z.input<typeof createSkillSchema>;
export type UpdateSkillInput = z.input<typeof updateSkillSchema>;
export type DeleteSkillInput = z.input<typeof deleteSkillSchema>;
export type MergeSkillsInput = z.input<typeof mergeSkillsSchema>;
export type UpdateOrganizationQuotaInput = z.input<typeof updateOrganizationQuotaSchema>;
export type QueryAuditLogsInput = z.input<typeof queryAuditLogsSchema>;
export type ListReportsAdminFilterInput = z.input<typeof listReportsAdminFilterSchema>;
export type BulkUpdateReportsByTargetInput = z.input<typeof bulkUpdateReportsByTargetSchema>;
export type UpdateReportStatusInput = z.input<typeof updateReportStatusSchema>;
export type SubmitContactFeedbackInput = z.input<typeof submitContactFeedbackSchema>;
