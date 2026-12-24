import { z } from "zod";
import type { Locale } from "@/lib/i18n";

export const ADMIN_AI_RISK_LEVELS = ["low", "medium", "high", "critical"] as const;
export type AdminAiRiskLevel = (typeof ADMIN_AI_RISK_LEVELS)[number];

export const ADMIN_AI_SOURCES = ["gemini", "cache", "deterministic_fallback"] as const;
export type AdminAiSource = (typeof ADMIN_AI_SOURCES)[number];

const RISK_LEVEL_RANK: Record<AdminAiRiskLevel, number> = {
  low: 0,
  medium: 1,
  high: 2,
  critical: 3,
};

/**
 * Deterministic risk/priority floor combiner: guarantees an LLM can only preserve
 * or escalate a server-computed Tier-0 risk floor, never downgrade it.
 */
export function maxAdminRiskLevel(
  a: AdminAiRiskLevel,
  b: AdminAiRiskLevel
): AdminAiRiskLevel {
  return RISK_LEVEL_RANK[a] >= RISK_LEVEL_RANK[b] ? a : b;
}

export const REPORT_TRIAGE_MODES = ["targeted", "untargeted_contact"] as const;
export type ReportTriageMode = (typeof REPORT_TRIAGE_MODES)[number];

export const REPORT_TRIAGE_CREDIBILITY_LEVELS = [
  "high_confidence",
  "needs_verification",
  "likely_false_or_spam",
  "conflict_of_interest",
] as const;
export type ReportTriageCredibility = (typeof REPORT_TRIAGE_CREDIBILITY_LEVELS)[number];

export const reportTriageResultSchema = z.object({
  mode: z.enum(REPORT_TRIAGE_MODES),
  priority: z.enum(ADMIN_AI_RISK_LEVELS),
  credibility: z.enum(REPORT_TRIAGE_CREDIBILITY_LEVELS),
  suggestedCategory: z.string().nullable(),
  summary: z.string(),
  evidencePoints: z.array(z.string()).max(6),
  recommendedNextStep: z.string(),
  draftResolutionNote: z.string(),
  promptInjectionSuspected: z.boolean(),
  deterministicFloor: z.enum(ADMIN_AI_RISK_LEVELS),
  source: z.enum(ADMIN_AI_SOURCES),
  modelName: z.string().nullable(),
});
export type ReportTriageResult = z.infer<typeof reportTriageResultSchema>;

export const ORG_KYB_FLAG_SEVERITIES = ["info", "warning", "high", "critical"] as const;
export type OrgKybFlagSeverity = (typeof ORG_KYB_FLAG_SEVERITIES)[number];

export const ORG_KYB_TAX_CODE_STATUSES = [
  "missing",
  "valid_format",
  "invalid_format",
  "duplicate_active_org",
  "duplicate_banned_org",
] as const;
export type OrgKybTaxCodeStatus = (typeof ORG_KYB_TAX_CODE_STATUSES)[number];

export const ORG_KYB_OWNER_EMAIL_TYPES = [
  "corporate",
  "free_webmail",
  "disposable",
  "unknown",
] as const;
export type OrgKybOwnerEmailType = (typeof ORG_KYB_OWNER_EMAIL_TYPES)[number];

export const orgKybTier0FlagSchema = z.object({
  code: z.string(),
  label: z.string(),
  severity: z.enum(ORG_KYB_FLAG_SEVERITIES),
  detail: z.string().optional(),
});
export type OrgKybTier0Flag = z.infer<typeof orgKybTier0FlagSchema>;

export const orgKybImpersonationMatchSchema = z.object({
  organizationId: z.string(),
  name: z.string(),
  slug: z.string(),
  similarity: z.number(),
});
export type OrgKybImpersonationMatch = z.infer<typeof orgKybImpersonationMatchSchema>;

export const orgKybTier0SummarySchema = z.object({
  deterministicFloor: z.enum(ADMIN_AI_RISK_LEVELS),
  taxCodeStatus: z.enum(ORG_KYB_TAX_CODE_STATUSES),
  ownerEmailDomainType: z.enum(ORG_KYB_OWNER_EMAIL_TYPES),
  ownerAccountAgeDays: z.number().nullable(),
  ownerEmailVerified: z.boolean().nullable(),
  hasVerifiedDomain: z.boolean(),
  hasDisposableOrWebmailVerifiedDomain: z.boolean(),
  websiteApexDomain: z.string().nullable(),
  verifiedApexDomains: z.array(z.string()),
  websiteDomainMismatch: z.boolean(),
  shellFarmLinkedOrgCount: z.number().int().min(0),
  shellFarmLinkedBannedOrgCount: z.number().int().min(0),
  duplicateTaxCodeOrgCount: z.number().int().min(0),
  duplicateTaxCodeBannedOrgCount: z.number().int().min(0),
  rejectedOrHiddenJobsCount: z.number().int().min(0),
  openReportsCount: z.number().int().min(0),
  previousNamesCount: z.number().int().min(0),
  impersonationMatches: z.array(orgKybImpersonationMatchSchema).default([]),
  flags: z.array(orgKybTier0FlagSchema),
});
export type OrgKybTier0Summary = z.infer<typeof orgKybTier0SummarySchema>;

export const ORG_KYB_IT_FIT_LEVELS = [
  "strong_it",
  "partial_it",
  "non_it_or_unclear",
  "suspicious",
] as const;
export type OrgKybItFit = (typeof ORG_KYB_IT_FIT_LEVELS)[number];

export const orgKybAiBriefResultSchema = z.object({
  riskLevel: z.enum(ADMIN_AI_RISK_LEVELS),
  deterministicFloor: z.enum(ADMIN_AI_RISK_LEVELS),
  itIndustryFit: z.enum(ORG_KYB_IT_FIT_LEVELS),
  summary: z.string(),
  inconsistencies: z.array(z.string()).max(6),
  verificationQuestions: z.array(z.string()).max(4),
  promptInjectionSuspected: z.boolean(),
  impersonationMatches: z.array(orgKybImpersonationMatchSchema).default([]),
  source: z.enum(ADMIN_AI_SOURCES),
  modelName: z.string().nullable(),
});
export type OrgKybAiBriefResult = z.infer<typeof orgKybAiBriefResultSchema>;

export const MODERATION_REASON_DRAFT_TARGETS = ["organization", "job", "review"] as const;
export type ModerationReasonDraftTarget = (typeof MODERATION_REASON_DRAFT_TARGETS)[number];

export const MODERATION_REASON_DRAFT_DECISIONS = [
  "reject",
  "suspend",
  "hide",
  "approve",
  "restore",
] as const;
export type ModerationReasonDraftDecision = (typeof MODERATION_REASON_DRAFT_DECISIONS)[number];

export const moderationReasonDraftResultSchema = z.object({
  draftReason: z.string(),
  source: z.enum(ADMIN_AI_SOURCES),
  modelName: z.string().nullable(),
});
export type ModerationReasonDraftResult = z.infer<typeof moderationReasonDraftResultSchema>;

export interface ModerationReasonPreset {
  id: string;
  label: string;
  text: string;
}

/**
 * 0-token Vietnamese moderation reason presets for 1-click insertion into admin forms.
 */
export const MODERATION_REASON_PRESETS: Readonly<{
  organization: Readonly<Record<"reject" | "suspend", readonly ModerationReasonPreset[]>>;
  job: Readonly<Record<"reject" | "hide", readonly ModerationReasonPreset[]>>;
  review: Readonly<
    Record<"approve" | "reject" | "hide" | "restore", readonly ModerationReasonPreset[]>
  >;
}> = {
  organization: {
    reject: [
      {
        id: "org_missing_info",
        label: "Thiếu thông tin xác minh",
        text: "Hồ sơ doanh nghiệp chưa đầy đủ thông tin pháp lý (website, địa chỉ trụ sở hoặc mô tả hoạt động CNTT). Vui lòng bổ sung và gửi xét duyệt lại.",
      },
      {
        id: "org_domain_unverified",
        label: "Chưa xác minh tên miền",
        text: "Doanh nghiệp chưa hoàn tất xác minh tên miền email công việc chính thức. Vui lòng xác minh bằng email tên miền riêng của tổ chức.",
      },
      {
        id: "org_non_it",
        label: "Ngoài phạm vi ngành IT",
        text: "Lĩnh vực hoạt động hiện tại chưa phù hợp với phạm vi tuyển dụng chuyên ngành Công nghệ Thông tin trên VN.ITJobs.",
      },
      {
        id: "org_inconsistent_profile",
        label: "Thông tin chưa nhất quán",
        text: "Thông tin doanh nghiệp có điểm chưa nhất quán giữa tên tổ chức, website và mô tả hoạt động. Vui lòng rà soát và cập nhật chính xác.",
      },
    ],
    suspend: [
      {
        id: "org_scam_signals",
        label: "Dấu hiệu tuyển dụng lừa đảo",
        text: "Tài khoản doanh nghiệp bị tạm khóa do phát hiện dấu hiệu tuyển dụng không minh bạch hoặc yêu cầu ứng viên nộp phí/đặt cọc trái quy định.",
      },
      {
        id: "org_impersonation",
        label: "Nghi vấn mạo danh",
        text: "Workspace bị tạm khóa để xác minh nghi vấn mạo danh thương hiệu hoặc thông tin pháp lý của tổ chức khác.",
      },
      {
        id: "org_spam_policy",
        label: "Vi phạm chính sách spam",
        text: "Tài khoản doanh nghiệp bị tạm khóa do đăng tin lặp lại hàng loạt hoặc vi phạm nghiêm trọng tiêu chuẩn sử dụng nền tảng.",
      },
    ],
  },
  job: {
    reject: [
      {
        id: "job_scam_fee",
        label: "Nghi vấn thu phí / lừa đảo",
        text: "Tin tuyển dụng bị từ chối do chứa nội dung có dấu hiệu yêu cầu nộp phí, đặt cọc hoặc tuyển dụng không minh bạch.",
      },
      {
        id: "job_unclear_jd",
        label: "JD thiếu minh bạch",
        text: "Nội dung tin tuyển dụng chưa mô tả rõ vai trò kỹ thuật IT, yêu cầu công việc hoặc thông tin đãi ngộ chưa nhất quán. Vui lòng cập nhật và gửi lại.",
      },
      {
        id: "job_non_it",
        label: "Không thuộc vị trí IT",
        text: "Vị trí tuyển dụng này không thuộc nhóm ngành Công nghệ Thông tin trong phạm vi hỗ trợ của VN.ITJobs.",
      },
      {
        id: "job_offplatform_contact",
        label: "Điều hướng kênh cá nhân",
        text: "Tin tuyển dụng điều hướng ứng viên liên hệ qua kênh nhắn tin cá nhân thiếu kiểm chứng. Vui lòng sử dụng quy trình ứng tuyển minh bạch trên VN.ITJobs.",
      },
    ],
    hide: [
      {
        id: "job_reported_scam",
        label: "Tạm ẩn theo báo cáo vi phạm",
        text: "Tin tuyển dụng được tạm ẩn để rà soát theo phản ánh về tính minh bạch của vị trí tuyển dụng. Vui lòng cập nhật nội dung và gửi kiểm duyệt lại.",
      },
      {
        id: "job_inaccurate_details",
        label: "Thông tin sai lệch thực tế",
        text: "Tin tuyển dụng được tạm ẩn do thông tin mức lương, địa điểm hoặc yêu cầu công việc chưa khớp thực tế phản ánh. Vui lòng chỉnh sửa chính xác.",
      },
      {
        id: "job_policy_violation",
        label: "Vi phạm quy chuẩn nội dung",
        text: "Tin tuyển dụng được tạm ẩn do vi phạm tiêu chuẩn cộng đồng và chính sách đăng tin minh bạch của VN.ITJobs.",
      },
    ],
  },
  review: {
    approve: [
      {
        id: "review_constructive_valid",
        label: "Nội dung khách quan, hợp lệ",
        text: "Nội dung đánh giá khách quan, mang tính xây dựng và tuân thủ tiêu chuẩn cộng đồng VN.ITJobs.",
      },
      {
        id: "review_manual_cleared",
        label: "Đã rà soát an toàn",
        text: "Đã kiểm tra thủ công nội dung và tín hiệu an toàn; bài đánh giá đủ điều kiện xuất bản.",
      },
    ],
    reject: [
      {
        id: "review_doxxing_pii",
        label: "Tiết lộ thông tin cá nhân",
        text: "Bài đánh giá bị từ chối do nêu đích danh cá nhân hoặc tiết lộ thông tin liên hệ riêng tư trái quy định bảo vệ dữ liệu.",
      },
      {
        id: "review_profanity",
        label: "Ngôn từ xúc phạm / công kích",
        text: "Bài đánh giá bị từ chối do sử dụng ngôn từ công kích cá nhân hoặc xúc phạm không phù hợp tiêu chuẩn cộng đồng.",
      },
      {
        id: "review_unverified_legal",
        label: "Cáo buộc pháp lý chưa kiểm chứng",
        text: "Bài đánh giá chứa cáo buộc pháp lý nghiêm trọng vượt quá phạm vi xác minh của nền tảng nên không thể xuất bản.",
      },
      {
        id: "review_coordinated_spam",
        label: "Nghi vấn spam / trùng lặp",
        text: "Bài đánh giá bị từ chối do trùng lặp bất thường hoặc có dấu hiệu thao túng điểm đánh giá.",
      },
    ],
    hide: [
      {
        id: "review_hide_reported",
        label: "Vi phạm sau khi rà soát báo cáo",
        text: "Bài đánh giá được tạm ẩn sau khi rà soát báo cáo vi phạm tiêu chuẩn cộng đồng hoặc tiết lộ thông tin định danh cá nhân.",
      },
      {
        id: "review_hide_conflict",
        label: "Xung đột lợi ích",
        text: "Bài đánh giá được tạm ẩn do phát hiện dấu hiệu xung đột lợi ích hoặc không đảm bảo tính khách quan.",
      },
    ],
    restore: [
      {
        id: "review_restore_valid",
        label: "Đã xác minh lại, không vi phạm",
        text: "Sau khi rà soát lại báo cáo và nội dung, bài đánh giá tuân thủ tiêu chuẩn cộng đồng và được khôi phục hiển thị.",
      },
    ],
  },
};

export const MODERATION_REASON_PRESETS_EN: Readonly<{
  organization: Readonly<Record<"reject" | "suspend", readonly ModerationReasonPreset[]>>;
  job: Readonly<Record<"reject" | "hide", readonly ModerationReasonPreset[]>>;
  review: Readonly<
    Record<"approve" | "reject" | "hide" | "restore", readonly ModerationReasonPreset[]>
  >;
}> = {
  organization: {
    reject: [
      {
        id: "org_missing_info",
        label: "Missing verification info",
        text: "The organization profile lacks required legal details (website, office address, or IT business description). Please complete and resubmit for review.",
      },
      {
        id: "org_domain_unverified",
        label: "Domain not verified",
        text: "The organization has not completed official corporate email domain verification. Please verify using your organization's custom email domain.",
      },
      {
        id: "org_non_it",
        label: "Outside IT industry scope",
        text: "The current business scope does not match IT industry recruitment on VN.ITJobs.",
      },
      {
        id: "org_inconsistent_profile",
        label: "Inconsistent profile info",
        text: "Organization details are inconsistent across company name, website, and business description. Please review and update accurately.",
      },
    ],
    suspend: [
      {
        id: "org_scam_signals",
        label: "Recruitment scam signals",
        text: "Organization account suspended due to non-transparent recruitment signals or requesting illegal fees/deposits from candidates.",
      },
      {
        id: "org_impersonation",
        label: "Suspected impersonation",
        text: "Workspace suspended to investigate suspected brand or legal entity impersonation.",
      },
      {
        id: "org_spam_policy",
        label: "Spam policy violation",
        text: "Organization account suspended for repeated bulk spam postings or serious platform policy violations.",
      },
    ],
  },
  job: {
    reject: [
      {
        id: "job_scam_fee",
        label: "Suspected fee / scam",
        text: "Job posting rejected because it shows signs of requesting fees, deposits, or non-transparent recruitment.",
      },
      {
        id: "job_unclear_jd",
        label: "Unclear job description",
        text: "Job description lacks clear IT technical role details, requirements, or consistent compensation info. Please update and resubmit.",
      },
      {
        id: "job_non_it",
        label: "Not an IT role",
        text: "This position is outside the Information Technology scope supported on VN.ITJobs.",
      },
      {
        id: "job_offplatform_contact",
        label: "Off-platform personal contact",
        text: "Job posting redirects candidates to unverified personal messaging channels. Please use the transparent application flow on VN.ITJobs.",
      },
    ],
    hide: [
      {
        id: "job_reported_scam",
        label: "Hidden due to violation report",
        text: "Job posting temporarily hidden for review following a transparency report. Please update the content and resubmit for moderation.",
      },
      {
        id: "job_inaccurate_details",
        label: "Inaccurate job details",
        text: "Job posting temporarily hidden because salary, location, or requirements do not match reported reality. Please correct accurately.",
      },
      {
        id: "job_policy_violation",
        label: "Content policy violation",
        text: "Job posting temporarily hidden for violating VN.ITJobs community standards and transparent posting policies.",
      },
    ],
  },
  review: {
    approve: [
      {
        id: "review_constructive_valid",
        label: "Objective & valid content",
        text: "Review content is objective, constructive, and complies with VN.ITJobs community guidelines.",
      },
      {
        id: "review_manual_cleared",
        label: "Manually safety-cleared",
        text: "Content and safety signals manually verified; review is eligible for publication.",
      },
    ],
    reject: [
      {
        id: "review_doxxing_pii",
        label: "Exposes personal info (PII)",
        text: "Review rejected for naming individuals or disclosing private contact details in violation of data privacy rules.",
      },
      {
        id: "review_profanity",
        label: "Abusive / offensive language",
        text: "Review rejected for personal attacks or offensive language violating community guidelines.",
      },
      {
        id: "review_unverified_legal",
        label: "Unverified legal allegations",
        text: "Review contains serious legal allegations beyond the platform's verification scope and cannot be published.",
      },
      {
        id: "review_coordinated_spam",
        label: "Suspected spam / duplicate",
        text: "Review rejected due to abnormal duplication or suspected rating manipulation.",
      },
    ],
    hide: [
      {
        id: "review_hide_reported",
        label: "Violation after report review",
        text: "Review temporarily hidden after reviewing a report of community guideline violations or PII exposure.",
      },
      {
        id: "review_hide_conflict",
        label: "Conflict of interest",
        text: "Review temporarily hidden due to detected conflict of interest or lack of objectivity.",
      },
    ],
    restore: [
      {
        id: "review_restore_valid",
        label: "Re-verified, no violation",
        text: "After re-reviewing the report and content, this review complies with community guidelines and has been restored.",
      },
    ],
  },
};

export function getModerationReasonPresets(
  targetType: ModerationReasonDraftTarget,
  decision: ModerationReasonDraftDecision,
  locale: Locale = "vi"
): readonly ModerationReasonPreset[] {
  const presets = locale === "en" ? MODERATION_REASON_PRESETS_EN : MODERATION_REASON_PRESETS;
  if (targetType === "organization" && (decision === "reject" || decision === "suspend")) {
    return presets.organization[decision];
  }
  if (targetType === "job" && (decision === "reject" || decision === "hide")) {
    return presets.job[decision];
  }
  if (
    targetType === "review" &&
    (decision === "approve" || decision === "reject" || decision === "hide" || decision === "restore")
  ) {
    return presets.review[decision];
  }
  return [];
}

const REPORT_PRIORITY_LABELS: Record<Locale, Record<AdminAiRiskLevel, string>> = {
  vi: {
    low: "Ưu tiên: Thấp",
    medium: "Ưu tiên: Trung bình",
    high: "Ưu tiên: Cao",
    critical: "Ưu tiên: Khẩn cấp",
  },
  en: {
    low: "Priority: Low",
    medium: "Priority: Medium",
    high: "Priority: High",
    critical: "Priority: Critical",
  },
};

export function getReportPriorityLabel(level: AdminAiRiskLevel, locale: Locale = "vi"): string {
  return REPORT_PRIORITY_LABELS[locale][level];
}

const REPORT_CREDIBILITY_LABELS: Record<Locale, Record<ReportTriageCredibility, string>> = {
  vi: {
    high_confidence: "Độ tin cậy: Cao",
    needs_verification: "Cần xác minh thêm",
    likely_false_or_spam: "Nghi vấn báo cáo sai / spam",
    conflict_of_interest: "Cảnh báo xung đột lợi ích",
  },
  en: {
    high_confidence: "Credibility: High",
    needs_verification: "Needs verification",
    likely_false_or_spam: "Likely false / spam",
    conflict_of_interest: "Conflict of interest",
  },
};

export function getReportCredibilityLabel(
  credibility: ReportTriageCredibility,
  locale: Locale = "vi"
): string {
  return REPORT_CREDIBILITY_LABELS[locale][credibility];
}

const ORG_KYB_RISK_LABELS: Record<Locale, Record<AdminAiRiskLevel, string>> = {
  vi: {
    low: "Rủi ro KYB: Thấp",
    medium: "Rủi ro KYB: Trung bình",
    high: "Rủi ro KYB: Cao",
    critical: "Rủi ro KYB: Nghiêm trọng",
  },
  en: {
    low: "KYB Risk: Low",
    medium: "KYB Risk: Medium",
    high: "KYB Risk: High",
    critical: "KYB Risk: Critical",
  },
};

export function getOrgKybRiskLevelLabel(level: AdminAiRiskLevel, locale: Locale = "vi"): string {
  return ORG_KYB_RISK_LABELS[locale][level];
}

const ORG_KYB_IT_FIT_LABELS: Record<Locale, Record<OrgKybItFit, string>> = {
  vi: {
    strong_it: "Độ phù hợp IT: Rõ ràng",
    partial_it: "Độ phù hợp IT: Một phần",
    non_it_or_unclear: "Độ phù hợp IT: Chưa rõ / Ngoài IT",
    suspicious: "Độ phù hợp IT: Đáng ngờ",
  },
  en: {
    strong_it: "IT Fit: Strong",
    partial_it: "IT Fit: Partial",
    non_it_or_unclear: "IT Fit: Unclear / Non-IT",
    suspicious: "IT Fit: Suspicious",
  },
};

export function getOrgKybItFitLabel(fit: OrgKybItFit, locale: Locale = "vi"): string {
  return ORG_KYB_IT_FIT_LABELS[locale][fit];
}

const REVIEW_RISK_FLAG_LABELS: Record<Locale, Record<string, string>> = {
  vi: {
    ai_flagged: "AI gắn cờ kiểm duyệt",
    ai_unavailable_quarantine: "Cách ly do AI tạm gián đoạn",
    self_hr_ip_overlap: "Trùng IP HR nội bộ",
    competitor_hr_ip_overlap: "Trùng IP HR đối thủ",
    trigram_duplicate: "Trùng lặp nội dung (Trigram)",
    burst_quarantine: "Đột biến bất thường (Burst)",
    static_doxxing_or_legal: "Phát hiện từ khóa pháp lý / lộ PII",
    legal_allegation: "Cáo buộc pháp lý nhạy cảm",
    profanity_harassment: "Ngôn từ công kích / tục tĩu",
    doxxing_pii: "Nguy cơ lộ thông tin cá nhân",
    coordinated_spam: "Nghi vấn spam có tổ chức",
    gemini_pending_moderation: "AI đề nghị kiểm duyệt thủ công",
    prompt_injection_suspected: "Nghi vấn thao túng AI (Prompt Injection)",
  },
  en: {
    ai_flagged: "AI flagged for moderation",
    ai_unavailable_quarantine: "Quarantined (AI unavailable)",
    self_hr_ip_overlap: "Internal HR IP overlap",
    competitor_hr_ip_overlap: "Competitor HR IP overlap",
    trigram_duplicate: "Duplicate content (Trigram)",
    burst_quarantine: "Abnormal spike (Burst)",
    static_doxxing_or_legal: "Legal / PII keyword detected",
    legal_allegation: "Sensitive legal allegation",
    profanity_harassment: "Abusive / profane language",
    doxxing_pii: "Personal info (PII) exposure risk",
    coordinated_spam: "Suspected coordinated spam",
    gemini_pending_moderation: "AI recommended manual review",
    prompt_injection_suspected: "Suspected AI prompt injection",
  },
};

export function getReviewRiskFlagLabel(flag: string, locale: Locale = "vi"): string {
  const fallback = locale === "en" ? "Additional moderation flag" : "Cờ kiểm duyệt bổ sung";
  return REVIEW_RISK_FLAG_LABELS[locale][flag] ?? fallback;
}

const REVIEW_MODERATION_CATEGORY_LABELS: Record<Locale, Record<string, string>> = {
  vi: {
    clean: "Nội dung hợp lệ",
    constructive_criticism: "Góp ý xây dựng",
    legal_allegation: "Cáo buộc pháp lý",
    doxxing_pii: "Lộ thông tin cá nhân (PII)",
    abusive_profanity: "Ngôn từ công kích / tục tĩu",
    profanity_harassment: "Ngôn từ công kích / quấy rối",
    coordinated_spam: "Nghi vấn spam có tổ chức",
    off_topic_spam: "Nội dung rác / lạc đề",
  },
  en: {
    clean: "Valid content",
    constructive_criticism: "Constructive feedback",
    legal_allegation: "Legal allegation",
    doxxing_pii: "Personal info exposure (PII)",
    abusive_profanity: "Abusive / profane language",
    profanity_harassment: "Abusive / harassing language",
    coordinated_spam: "Suspected coordinated spam",
    off_topic_spam: "Spam / off-topic content",
  },
};

export function getReviewModerationCategoryLabel(
  category: string,
  locale: Locale = "vi"
): string {
  const fallback = locale === "en" ? "Other moderation category" : "Phân loại kiểm duyệt khác";
  return REVIEW_MODERATION_CATEGORY_LABELS[locale][category] ?? fallback;
}

const REVIEW_MODERATION_DECISION_LABELS: Record<Locale, Record<string, string>> = {
  vi: {
    allow: "Cho phép xuất bản",
    pending_moderation: "Cần kiểm duyệt thủ công",
    block: "Chặn xuất bản",
    reject_inline: "Từ chối trực tiếp",
  },
  en: {
    allow: "Allow publication",
    pending_moderation: "Manual moderation required",
    block: "Block publication",
    reject_inline: "Reject inline",
  },
};

export function getReviewModerationDecisionLabel(
  decision: string | null,
  locale: Locale = "vi"
): string {
  const fallback = locale === "en" ? "Manual moderation required" : "Cần kiểm duyệt thủ công";
  if (!decision) {
    return fallback;
  }
  return REVIEW_MODERATION_DECISION_LABELS[locale][decision] ?? fallback;
}
