import { z } from "zod";
import {
  MODERATION_FILTER_CATEGORIES,
  MODERATION_FILTER_SEVERITIES,
} from "@/db/schema";
import { MAX_FIRST_N_JOBS_REQUIRE_REVIEW } from "@/lib/constants";

export const createModerationFilterRuleSchema = z.object({
  term: z
    .string()
    .trim()
    .min(2, "Từ khóa lọc cần tối thiểu 2 ký tự.")
    .max(120, "Từ khóa lọc không được vượt quá 120 ký tự."),
  category: z.enum(MODERATION_FILTER_CATEGORIES),
  severity: z.enum(MODERATION_FILTER_SEVERITIES).default("severe"),
  matchUnaccented: z.boolean().optional(),
  reasonTemplate: z
    .string()
    .trim()
    .max(300, "Lý do hiển thị không được vượt quá 300 ký tự.")
    .optional()
    .nullable(),
  isActive: z.boolean().default(true),
});

export type CreateModerationFilterRuleInput = z.input<typeof createModerationFilterRuleSchema>;

export const updateModerationFilterRuleSchema = z.object({
  id: z.string().uuid("Mã luật lọc không hợp lệ."),
  term: z
    .string()
    .trim()
    .min(2, "Từ khóa lọc cần tối thiểu 2 ký tự.")
    .max(120, "Từ khóa lọc không được vượt quá 120 ký tự.")
    .optional(),
  category: z.enum(MODERATION_FILTER_CATEGORIES).optional(),
  severity: z.enum(MODERATION_FILTER_SEVERITIES).optional(),
  matchUnaccented: z.boolean().optional(),
  reasonTemplate: z
    .string()
    .trim()
    .max(300, "Lý do hiển thị không được vượt quá 300 ký tự.")
    .optional()
    .nullable(),
  isActive: z.boolean().optional(),
});

export type UpdateModerationFilterRuleInput = z.input<typeof updateModerationFilterRuleSchema>;

export const deleteModerationFilterRuleSchema = z.object({
  id: z.string().uuid("Mã luật lọc không hợp lệ."),
});

export type DeleteModerationFilterRuleInput = z.input<typeof deleteModerationFilterRuleSchema>;

export const testModerationFilterSampleSchema = z.object({
  sampleText: z
    .string()
    .trim()
    .min(1, "Vui lòng nhập nội dung mẫu để kiểm thử.")
    .max(10_000, "Nội dung mẫu không được vượt quá 10.000 ký tự."),
});

export type TestModerationFilterSampleInput = z.input<typeof testModerationFilterSampleSchema>;

export const updateTrustGraduationSchema = z.object({
  firstNJobsRequireReview: z
    .number()
    .int("Ngưỡng duyệt phải là số nguyên.")
    .min(0, "Ngưỡng duyệt không được nhỏ hơn 0.")
    .max(
      MAX_FIRST_N_JOBS_REQUIRE_REVIEW,
      `Ngưỡng duyệt tối đa là ${MAX_FIRST_N_JOBS_REQUIRE_REVIEW} tin.`
    ),
});

export type UpdateTrustGraduationInput = z.input<typeof updateTrustGraduationSchema>;
