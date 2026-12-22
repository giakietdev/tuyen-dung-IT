import { z } from "zod";
import { APPLICATION_LIFECYCLE_STATES } from "@/db/schema/ats";
import {
  MAX_BULK_ATS_APPLICATIONS,
  REJECTION_REASON_CODES,
} from "@/lib/constants";

export const KNOCKOUT_FILTER_OPTIONS = ["all", "passed", "failed"] as const;
export type KnockoutFilterOption = (typeof KNOCKOUT_FILTER_OPTIONS)[number];

export const APPLICANT_SORT_OPTIONS = ["newest", "best_match"] as const;
export type ApplicantSortOption = (typeof APPLICANT_SORT_OPTIONS)[number];

export const LIFECYCLE_FILTER_OPTIONS = ["all", ...APPLICATION_LIFECYCLE_STATES] as const;
export type LifecycleFilterOption = (typeof LIFECYCLE_FILTER_OPTIONS)[number];

const optionalPlainText = (maxLength: number, maxError: string) =>
  z
    .string()
    .trim()
    .max(maxLength, maxError)
    .nullable()
    .optional()
    .transform((val) => {
      if (val === undefined || val === null || val.length === 0) {
        return null;
      }
      return val;
    });

export const listJobApplicantsFilterSchema = z.object({
  stageId: z.uuid("Mã vòng tuyển dụng không hợp lệ.").optional(),
  lifecycleState: z.enum(LIFECYCLE_FILTER_OPTIONS).optional().default("all"),
  knockout: z.enum(KNOCKOUT_FILTER_OPTIONS).optional().default("all"),
  search: z
    .string()
    .trim()
    .max(120, "Từ khóa tìm kiếm tối đa 120 ký tự.")
    .optional()
    .transform((val) => (val && val.length > 0 ? val : undefined)),
});

export const moveApplicationStageSchema = z.object({
  applicationId: z.uuid("Mã hồ sơ ứng tuyển không hợp lệ."),
  targetStageId: z.uuid("Mã vòng tuyển dụng đích không hợp lệ."),
  internalNote: optionalPlainText(2000, "Ghi chú nội bộ tối đa 2.000 ký tự."),
});

export const addApplicationInternalNoteSchema = z.object({
  applicationId: z.uuid("Mã hồ sơ ứng tuyển không hợp lệ."),
  notePlain: z
    .string()
    .trim()
    .min(1, "Vui lòng nhập nội dung ghi chú nội bộ.")
    .max(2000, "Ghi chú nội bộ tối đa 2.000 ký tự."),
});

export const rejectApplicationSchema = z.object({
  applicationId: z.uuid("Mã hồ sơ ứng tuyển không hợp lệ."),
  rejectionReasonCode: z.enum(REJECTION_REASON_CODES, {
    error: "Lý do từ chối không hợp lệ.",
  }),
  rejectionNotePlain: optionalPlainText(
    1000,
    "Ghi chú từ chối gửi ứng viên tối đa 1.000 ký tự."
  ),
});

const bulkApplicationIdsSchema = z
  .array(z.uuid("Mã hồ sơ ứng tuyển không hợp lệ."))
  .min(1, "Vui lòng chọn ít nhất 1 hồ sơ ứng tuyển.")
  .max(
    MAX_BULK_ATS_APPLICATIONS,
    `Chỉ được thao tác tối đa ${MAX_BULK_ATS_APPLICATIONS} hồ sơ mỗi lượt.`
  );

export const bulkMoveApplicationStageSchema = z.object({
  jobId: z.uuid("Mã tin tuyển dụng không hợp lệ."),
  applicationIds: bulkApplicationIdsSchema,
  targetStageId: z.uuid("Mã vòng tuyển dụng đích không hợp lệ."),
  internalNote: optionalPlainText(2000, "Ghi chú nội bộ tối đa 2.000 ký tự."),
});

export const bulkRejectApplicationsSchema = z.object({
  jobId: z.uuid("Mã tin tuyển dụng không hợp lệ."),
  applicationIds: bulkApplicationIdsSchema,
  rejectionReasonCode: z.enum(REJECTION_REASON_CODES, {
    error: "Lý do từ chối không hợp lệ.",
  }),
  rejectionNotePlain: optionalPlainText(
    1000,
    "Ghi chú từ chối gửi ứng viên tối đa 1.000 ký tự."
  ),
});

export type ListJobApplicantsFilterInput = z.input<typeof listJobApplicantsFilterSchema>;
export type ParsedListJobApplicantsFilter = z.output<typeof listJobApplicantsFilterSchema>;
export type MoveApplicationStageInput = z.input<typeof moveApplicationStageSchema>;
export type AddApplicationInternalNoteInput = z.input<
  typeof addApplicationInternalNoteSchema
>;
export type RejectApplicationInput = z.input<typeof rejectApplicationSchema>;
export type BulkMoveApplicationStageInput = z.input<typeof bulkMoveApplicationStageSchema>;
export type BulkRejectApplicationsInput = z.input<typeof bulkRejectApplicationsSchema>;
