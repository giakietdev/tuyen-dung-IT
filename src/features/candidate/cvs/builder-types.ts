import { z } from "zod";
import type { JobLevel, WorkingForm } from "@/db/schema/jobs";
import type { JobMatchSkill } from "@/features/ai/skill-matcher";
import {
  CV_TEMPLATE_IDS,
  DEFAULT_CV_TEMPLATE_ID,
  type CvTemplateId,
} from "@/lib/constants";
import type { MessageKey } from "@/lib/i18n";
import type { ProfilePdfInput, ProfilePdfProject } from "@/lib/pdf-generator";
import { toSafeHttpUrl } from "@/lib/safe-url";

export const CV_BUILDER_SECTION_KEYS = [
  "summary",
  "skills",
  "workExperience",
  "projects",
  "education",
  "certificates",
  "languages",
] as const;

export type CvBuilderSectionKey = (typeof CV_BUILDER_SECTION_KEYS)[number];

export interface CvTemplateMetadata {
  id: CvTemplateId;
  nameKey: MessageKey;
  subtitleKey: MessageKey;
  bestForKey: MessageKey;
  linesPerPage: number;
  accentHex: string;
}

const optionalNullableText = (maxLength: number, fieldLabel: string) =>
  z
    .string()
    .trim()
    .max(maxLength, `${fieldLabel} tối đa ${maxLength} ký tự.`)
    .nullable()
    .optional()
    .transform((val) => {
      if (!val || val.length === 0) {
        return null;
      }
      return val;
    });

const optionalSafeHttpUrl = (fieldLabel: string) =>
  z
    .string()
    .trim()
    .max(500, `${fieldLabel} tối đa 500 ký tự.`)
    .nullable()
    .optional()
    .refine(
      (val) => {
        if (val === undefined || val === null || val.length === 0) {
          return true;
        }
        return toSafeHttpUrl(val) !== null;
      },
      { message: `${fieldLabel} phải là đường dẫn HTTP/HTTPS hợp lệ.` }
    )
    .transform((val) => {
      if (!val || val.length === 0) {
        return null;
      }
      return toSafeHttpUrl(val);
    });

export const cvBuilderSectionsSchema = z.object({
  summary: z.boolean().default(true),
  skills: z.boolean().default(true),
  workExperience: z.boolean().default(true),
  projects: z.boolean().default(true),
  education: z.boolean().default(true),
  certificates: z.boolean().default(true),
  languages: z.boolean().default(true),
});

export const cvBuilderContactSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(1, "Họ và tên không được để trống.")
    .max(120, "Họ và tên tối đa 120 ký tự."),
  headline: optionalNullableText(180, "Chức danh chuyên môn"),
  email: optionalNullableText(160, "Email liên hệ"),
  phone: optionalNullableText(30, "Số điện thoại"),
  location: optionalNullableText(100, "Địa điểm"),
  githubUrl: optionalSafeHttpUrl("Liên kết GitHub"),
  linkedinUrl: optionalSafeHttpUrl("Liên kết LinkedIn"),
  portfolioUrl: optionalSafeHttpUrl("Liên kết Portfolio"),
});

export const cvBuilderSkillItemSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1, "Mã kỹ năng không được để trống.")
    .max(64, "Mã kỹ năng tối đa 64 ký tự."),
  label: z
    .string()
    .trim()
    .min(1, "Tên kỹ năng không được để trống.")
    .max(80, "Tên kỹ năng tối đa 80 ký tự."),
  years: z
    .number({ error: "Số năm kinh nghiệm phải là số hợp lệ." })
    .min(0, "Số năm kinh nghiệm không được âm.")
    .max(50, "Số năm kinh nghiệm tối đa 50 năm.")
    .nullable()
    .optional()
    .transform((val) => (val === undefined ? null : val)),
  included: z.boolean().default(true),
});

export const cvBuilderWorkItemSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1, "Mã mục kinh nghiệm không được để trống.")
    .max(64, "Mã mục kinh nghiệm tối đa 64 ký tự."),
  company: z
    .string()
    .trim()
    .min(1, "Tên công ty không được để trống.")
    .max(140, "Tên công ty tối đa 140 ký tự."),
  role: z
    .string()
    .trim()
    .min(1, "Vị trí công việc không được để trống.")
    .max(140, "Vị trí công việc tối đa 140 ký tự."),
  period: optionalNullableText(80, "Thời gian làm việc"),
  summary: optionalNullableText(1200, "Mô tả kinh nghiệm"),
  included: z.boolean().default(true),
});

export const cvBuilderProjectItemSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1, "Mã dự án không được để trống.")
    .max(64, "Mã dự án tối đa 64 ký tự."),
  name: z
    .string()
    .trim()
    .min(1, "Tên dự án không được để trống.")
    .max(140, "Tên dự án tối đa 140 ký tự."),
  role: optionalNullableText(100, "Vai trò trong dự án"),
  techStack: optionalNullableText(300, "Công nghệ sử dụng"),
  summary: optionalNullableText(1200, "Mô tả dự án"),
  url: optionalSafeHttpUrl("Liên kết dự án"),
  included: z.boolean().default(true),
});

export const cvBuilderEducationItemSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1, "Mã học vấn không được để trống.")
    .max(64, "Mã học vấn tối đa 64 ký tự."),
  school: z
    .string()
    .trim()
    .min(1, "Tên trường không được để trống.")
    .max(160, "Tên trường tối đa 160 ký tự."),
  degree: optionalNullableText(160, "Chuyên ngành / Bằng cấp"),
  period: optionalNullableText(80, "Thời gian học"),
  included: z.boolean().default(true),
});

export const cvBuilderTextItemSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1, "Mã mục không được để trống.")
    .max(64, "Mã mục tối đa 64 ký tự."),
  text: z
    .string()
    .trim()
    .min(1, "Nội dung không được để trống.")
    .max(200, "Nội dung tối đa 200 ký tự."),
  included: z.boolean().default(true),
});

export const cvBuilderDraftSchema = z.object({
  templateId: z
    .enum(CV_TEMPLATE_IDS, { error: "Mẫu bố cục CV không hợp lệ." })
    .default(DEFAULT_CV_TEMPLATE_ID),
  label: z
    .string()
    .trim()
    .min(1, "Tên CV không được để trống.")
    .max(120, "Tên CV tối đa 120 ký tự."),
  setAsDefault: z.boolean().default(false),
  sections: cvBuilderSectionsSchema.default({
    summary: true,
    skills: true,
    workExperience: true,
    projects: true,
    education: true,
    certificates: true,
    languages: true,
  }),
  contact: cvBuilderContactSchema,
  summary: optionalNullableText(2000, "Giới thiệu bản thân"),
  skills: z
    .array(cvBuilderSkillItemSchema)
    .max(40, "Tối đa 40 kỹ năng trong một CV.")
    .default([]),
  workExperience: z
    .array(cvBuilderWorkItemSchema)
    .max(20, "Tối đa 20 mục kinh nghiệm làm việc.")
    .default([]),
  projects: z
    .array(cvBuilderProjectItemSchema)
    .max(20, "Tối đa 20 dự án nổi bật.")
    .default([]),
  education: z
    .array(cvBuilderEducationItemSchema)
    .max(10, "Tối đa 10 mục học vấn.")
    .default([]),
  certificates: z
    .array(cvBuilderTextItemSchema)
    .max(20, "Tối đa 20 chứng chỉ.")
    .default([]),
  languages: z
    .array(cvBuilderTextItemSchema)
    .max(10, "Tối đa 10 ngoại ngữ.")
    .default([]),
});

export const cvBuilderSaveSchema = cvBuilderDraftSchema;
export const cvBuilderExportSchema = cvBuilderDraftSchema.omit({ setAsDefault: true });

export type CvBuilderSections = z.output<typeof cvBuilderSectionsSchema>;
export type CvBuilderContact = z.output<typeof cvBuilderContactSchema>;
export type CvBuilderSkillItem = z.output<typeof cvBuilderSkillItemSchema>;
export type CvBuilderWorkItem = z.output<typeof cvBuilderWorkItemSchema>;
export type CvBuilderProjectItem = z.output<typeof cvBuilderProjectItemSchema>;
export type CvBuilderEducationItem = z.output<typeof cvBuilderEducationItemSchema>;
export type CvBuilderTextItem = z.output<typeof cvBuilderTextItemSchema>;
export type CvBuilderDraft = z.output<typeof cvBuilderDraftSchema>;
export type CvBuilderSaveInput = z.input<typeof cvBuilderSaveSchema>;
export type CvBuilderExportInput = z.input<typeof cvBuilderExportSchema>;
export type CvBuilderExportDraft = z.output<typeof cvBuilderExportSchema>;

export interface TailorJobContext {
  id: string;
  slug: string;
  title: string;
  level: JobLevel;
  workingForm: WorkingForm;
  citySlug: string;
  organizationName: string;
  organizationSlug: string;
  isSaved: boolean;
  skills: JobMatchSkill[];
}

export interface CvBuilderPdfProject extends ProfilePdfProject {
  url?: string | null;
}

export interface CvBuilderPdfInput extends Omit<ProfilePdfInput, "projects"> {
  projects?: readonly CvBuilderPdfProject[];
}

export interface CvDocumentVisibleCounts {
  skills: number;
  workExperience: number;
  projects: number;
  education: number;
  certificates: number;
  languages: number;
}

export interface CvDocumentModel {
  templateId: CvTemplateId;
  label: string;
  sections: CvBuilderSections;
  pdfInput: CvBuilderPdfInput;
  plainTextForMatching: string;
  visibleCounts: CvDocumentVisibleCounts;
}

export type AtsCheckKey =
  | "contact_complete"
  | "tech_links"
  | "skills_depth"
  | "experience_or_projects"
  | "quantified_impact";

export interface AtsCheckItem {
  key: AtsCheckKey;
  passed: boolean;
  labelKey: MessageKey;
  hintKey: MessageKey;
}

export type AtsPageFitStatus = "ideal_1_page" | "tight_1_page" | "overflow_2_pages";

export interface AtsReadabilityReport {
  templateId: CvTemplateId;
  linesPerPage: number;
  estimatedLines: number;
  fillPercent: number;
  estimatedPages: 1 | 2 | 3;
  pageFitStatus: AtsPageFitStatus;
  passedCount: number;
  totalCount: number;
  score: number;
  checks: AtsCheckItem[];
}

export interface CvBuilderInitialData {
  initialDraft: CvBuilderDraft;
  cvCount: number;
  vaultLimit: number;
  tailorJobs: TailorJobContext[];
  initialJobSlug: string | null;
  requestedJobUnavailable: boolean;
  hasProfileContent: boolean;
}
