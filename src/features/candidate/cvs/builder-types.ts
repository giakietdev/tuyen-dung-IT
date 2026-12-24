import { z } from "zod";
import type { JobLevel, WorkingForm } from "@/db/schema/jobs";
import type { JobMatchSkill } from "@/features/ai/skill-matcher";
import {
  CV_TEMPLATE_IDS,
  DEFAULT_CV_TEMPLATE_ID,
  type CvTemplateId,
} from "@/lib/constants";
import { translate, type Locale, type MessageKey } from "@/lib/i18n";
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

const optionalNullableText = (maxLength: number, fieldLabel: string, locale: Locale = "vi") =>
  z
    .string()
    .trim()
    .max(
      maxLength,
      locale === "en"
        ? `${fieldLabel} must be at most ${maxLength} characters.`
        : `${fieldLabel} tối đa ${maxLength} ký tự.`
    )
    .nullable()
    .optional()
    .transform((val) => {
      if (!val || val.length === 0) {
        return null;
      }
      return val;
    });

const optionalSafeHttpUrl = (fieldLabel: string, locale: Locale = "vi") =>
  z
    .string()
    .trim()
    .max(
      500,
      locale === "en"
        ? `${fieldLabel} must be at most 500 characters.`
        : `${fieldLabel} tối đa 500 ký tự.`
    )
    .nullable()
    .optional()
    .refine(
      (val) => {
        if (val === undefined || val === null || val.length === 0) {
          return true;
        }
        return toSafeHttpUrl(val) !== null;
      },
      {
        message:
          locale === "en"
            ? `${fieldLabel} must be a valid HTTP/HTTPS URL.`
            : `${fieldLabel} phải là đường dẫn HTTP/HTTPS hợp lệ.`,
      }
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

export function createCvBuilderContactSchema(locale: Locale = "vi") {
  const isEn = locale === "en";
  return z.object({
    fullName: z
      .string()
      .trim()
      .min(1, isEn ? "Full name is required." : "Họ và tên không được để trống.")
      .max(120, isEn ? "Full name must be at most 120 characters." : "Họ và tên tối đa 120 ký tự."),
    headline: optionalNullableText(180, isEn ? "Professional headline" : "Chức danh chuyên môn", locale),
    email: optionalNullableText(160, isEn ? "Contact email" : "Email liên hệ", locale),
    phone: optionalNullableText(30, isEn ? "Phone number" : "Số điện thoại", locale),
    location: optionalNullableText(100, isEn ? "Location" : "Địa điểm", locale),
    githubUrl: optionalSafeHttpUrl(isEn ? "GitHub URL" : "Liên kết GitHub", locale),
    linkedinUrl: optionalSafeHttpUrl(isEn ? "LinkedIn URL" : "Liên kết LinkedIn", locale),
    portfolioUrl: optionalSafeHttpUrl(isEn ? "Portfolio URL" : "Liên kết Portfolio", locale),
  });
}

export function createCvBuilderSkillItemSchema(locale: Locale = "vi") {
  const isEn = locale === "en";
  return z.object({
    id: z
      .string()
      .trim()
      .min(1, isEn ? "Skill ID is required." : "Mã kỹ năng không được để trống.")
      .max(64, isEn ? "Skill ID must be at most 64 characters." : "Mã kỹ năng tối đa 64 ký tự."),
    label: z
      .string()
      .trim()
      .min(1, isEn ? "Skill name is required." : "Tên kỹ năng không được để trống.")
      .max(80, isEn ? "Skill name must be at most 80 characters." : "Tên kỹ năng tối đa 80 ký tự."),
    years: z
      .number({
        error: isEn
          ? "Years of experience must be a valid number."
          : "Số năm kinh nghiệm phải là số hợp lệ.",
      })
      .min(0, isEn ? "Years of experience cannot be negative." : "Số năm kinh nghiệm không được âm.")
      .max(50, isEn ? "Years of experience must be at most 50." : "Số năm kinh nghiệm tối đa 50 năm.")
      .nullable()
      .optional()
      .transform((val) => (val === undefined ? null : val)),
    included: z.boolean().default(true),
  });
}

export function createCvBuilderWorkItemSchema(locale: Locale = "vi") {
  const isEn = locale === "en";
  return z.object({
    id: z
      .string()
      .trim()
      .min(1, isEn ? "Experience item ID is required." : "Mã mục kinh nghiệm không được để trống.")
      .max(
        64,
        isEn
          ? "Experience item ID must be at most 64 characters."
          : "Mã mục kinh nghiệm tối đa 64 ký tự."
      ),
    company: z
      .string()
      .trim()
      .min(1, isEn ? "Company name is required." : "Tên công ty không được để trống.")
      .max(
        140,
        isEn ? "Company name must be at most 140 characters." : "Tên công ty tối đa 140 ký tự."
      ),
    role: z
      .string()
      .trim()
      .min(1, isEn ? "Job role is required." : "Vị trí công việc không được để trống.")
      .max(
        140,
        isEn ? "Job role must be at most 140 characters." : "Vị trí công việc tối đa 140 ký tự."
      ),
    period: optionalNullableText(80, isEn ? "Employment period" : "Thời gian làm việc", locale),
    summary: optionalNullableText(1200, isEn ? "Experience summary" : "Mô tả kinh nghiệm", locale),
    included: z.boolean().default(true),
  });
}

export function createCvBuilderProjectItemSchema(locale: Locale = "vi") {
  const isEn = locale === "en";
  return z.object({
    id: z
      .string()
      .trim()
      .min(1, isEn ? "Project ID is required." : "Mã dự án không được để trống.")
      .max(64, isEn ? "Project ID must be at most 64 characters." : "Mã dự án tối đa 64 ký tự."),
    name: z
      .string()
      .trim()
      .min(1, isEn ? "Project name is required." : "Tên dự án không được để trống.")
      .max(140, isEn ? "Project name must be at most 140 characters." : "Tên dự án tối đa 140 ký tự."),
    role: optionalNullableText(100, isEn ? "Project role" : "Vai trò trong dự án", locale),
    techStack: optionalNullableText(300, isEn ? "Tech stack" : "Công nghệ sử dụng", locale),
    summary: optionalNullableText(1200, isEn ? "Project summary" : "Mô tả dự án", locale),
    url: optionalSafeHttpUrl(isEn ? "Project URL" : "Liên kết dự án", locale),
    included: z.boolean().default(true),
  });
}

export function createCvBuilderEducationItemSchema(locale: Locale = "vi") {
  const isEn = locale === "en";
  return z.object({
    id: z
      .string()
      .trim()
      .min(1, isEn ? "Education item ID is required." : "Mã học vấn không được để trống.")
      .max(
        64,
        isEn ? "Education item ID must be at most 64 characters." : "Mã học vấn tối đa 64 ký tự."
      ),
    school: z
      .string()
      .trim()
      .min(1, isEn ? "School name is required." : "Tên trường không được để trống.")
      .max(160, isEn ? "School name must be at most 160 characters." : "Tên trường tối đa 160 ký tự."),
    degree: optionalNullableText(160, isEn ? "Major / Degree" : "Chuyên ngành / Bằng cấp", locale),
    period: optionalNullableText(80, isEn ? "Study period" : "Thời gian học", locale),
    included: z.boolean().default(true),
  });
}

export function createCvBuilderTextItemSchema(locale: Locale = "vi") {
  const isEn = locale === "en";
  return z.object({
    id: z
      .string()
      .trim()
      .min(1, isEn ? "Item ID is required." : "Mã mục không được để trống.")
      .max(64, isEn ? "Item ID must be at most 64 characters." : "Mã mục tối đa 64 ký tự."),
    text: z
      .string()
      .trim()
      .min(1, isEn ? "Content is required." : "Nội dung không được để trống.")
      .max(200, isEn ? "Content must be at most 200 characters." : "Nội dung tối đa 200 ký tự."),
    included: z.boolean().default(true),
  });
}

export function createCvBuilderDraftSchema(locale: Locale = "vi") {
  const isEn = locale === "en";
  return z.object({
    templateId: z
      .enum(CV_TEMPLATE_IDS, {
        error: isEn ? "Invalid CV layout template." : "Mẫu bố cục CV không hợp lệ.",
      })
      .default(DEFAULT_CV_TEMPLATE_ID),
    label: z
      .string()
      .trim()
      .min(1, isEn ? "CV title is required." : "Tên CV không được để trống.")
      .max(120, isEn ? "CV title must be at most 120 characters." : "Tên CV tối đa 120 ký tự."),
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
    contact: createCvBuilderContactSchema(locale),
    summary: optionalNullableText(2000, isEn ? "Professional summary" : "Giới thiệu bản thân", locale),
    skills: z
      .array(createCvBuilderSkillItemSchema(locale))
      .max(40, isEn ? "Maximum 40 skills per CV." : "Tối đa 40 kỹ năng trong một CV.")
      .default([]),
    workExperience: z
      .array(createCvBuilderWorkItemSchema(locale))
      .max(20, isEn ? "Maximum 20 work experience entries." : "Tối đa 20 mục kinh nghiệm làm việc.")
      .default([]),
    projects: z
      .array(createCvBuilderProjectItemSchema(locale))
      .max(20, isEn ? "Maximum 20 featured projects." : "Tối đa 20 dự án nổi bật.")
      .default([]),
    education: z
      .array(createCvBuilderEducationItemSchema(locale))
      .max(10, isEn ? "Maximum 10 education entries." : "Tối đa 10 mục học vấn.")
      .default([]),
    certificates: z
      .array(createCvBuilderTextItemSchema(locale))
      .max(20, isEn ? "Maximum 20 certificates." : "Tối đa 20 chứng chỉ.")
      .default([]),
    languages: z
      .array(createCvBuilderTextItemSchema(locale))
      .max(10, isEn ? "Maximum 10 languages." : "Tối đa 10 ngoại ngữ.")
      .default([]),
  });
}

export function createCvBuilderSaveSchema(locale: Locale = "vi") {
  return createCvBuilderDraftSchema(locale);
}

export function createCvBuilderExportSchema(locale: Locale = "vi") {
  return createCvBuilderDraftSchema(locale).omit({ setAsDefault: true });
}

export const cvBuilderContactSchema = createCvBuilderContactSchema("vi");
export const cvBuilderSkillItemSchema = createCvBuilderSkillItemSchema("vi");
export const cvBuilderWorkItemSchema = createCvBuilderWorkItemSchema("vi");
export const cvBuilderProjectItemSchema = createCvBuilderProjectItemSchema("vi");
export const cvBuilderEducationItemSchema = createCvBuilderEducationItemSchema("vi");
export const cvBuilderTextItemSchema = createCvBuilderTextItemSchema("vi");
export const cvBuilderDraftSchema = createCvBuilderDraftSchema("vi");
export const cvBuilderSaveSchema = cvBuilderDraftSchema;
export const cvBuilderExportSchema = createCvBuilderExportSchema("vi");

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

export interface CvTemplateLocalizedLabels {
  name: string;
  subtitle: string;
  bestFor: string;
}

export function getCvTemplateLabels(
  templateId: CvTemplateId,
  locale: Locale = "vi"
): CvTemplateLocalizedLabels {
  return {
    name: translate(locale, `cvBuilder.templates.${templateId}.name` as MessageKey),
    subtitle: translate(locale, `cvBuilder.templates.${templateId}.subtitle` as MessageKey),
    bestFor: translate(locale, `cvBuilder.templates.${templateId}.bestFor` as MessageKey),
  };
}

export function getAtsPageFitLabel(
  status: AtsPageFitStatus,
  locale: Locale = "vi"
): string {
  return translate(locale, `cvBuilder.ats.status.${status}` as MessageKey);
}

export function getAtsCheckLabels(
  key: AtsCheckKey,
  locale: Locale = "vi"
): { label: string; hint: string } {
  return {
    label: translate(locale, `cvBuilder.ats.checks.${key}.label` as MessageKey),
    hint: translate(locale, `cvBuilder.ats.checks.${key}.hint` as MessageKey),
  };
}
