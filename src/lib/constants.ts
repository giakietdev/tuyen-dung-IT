export const APP_DOMAIN = "vnitjobs.me" as const;
export const APP_URL_DEFAULT = "https://vnitjobs.me" as const;
export const APP_VERSION = "2.0.0" as const;
export const CONTACT_EMAIL = "contact@vnitjobs.me" as const;

export const PDPL_CV_PURGE_DAYS = 30;
export const PDPL_PURGE_BATCH_SIZE = 100;
export const COPILOT_MAX_MESSAGE_CHARS = 1_000;
export const COPILOT_MAX_TOOL_TURNS = 3;
export const AI_SCREENING_CACHE_TTL_DAYS = 30;
export const AI_CV_AUTOFILL_CACHE_TTL_DAYS = 14;
export const AI_INTERVIEW_PREP_CACHE_TTL_DAYS = 14;
export const HR_MESSAGE_DRAFT_MAX_CHARS = 900;
export const AI_JD_LINTER_MIN_DESCRIPTION_CHARS = 120;
export const GEMINI_LITE_TIMEOUT_MS = 12_000;
export const GEMINI_SMART_TIMEOUT_MS = 22_000;
export const GEMINI_INTERACTION_TIMEOUT_MS = GEMINI_LITE_TIMEOUT_MS;
export const ADMIN_MAX_QUOTA_LIMIT = 500;
export const DEV_DEFAULT_BETTER_AUTH_SECRET =
  "dev-only-replace-with-at-least-32-character-random-secret" as const;
export const DEV_DEFAULT_REVIEW_PEPPER_SECRET =
  "dev-only-review-pepper-replace-with-at-least-32-character-secret" as const;
export const MAX_DAILY_JOB_ALERT_EMAILS = 40;
export const JOB_ALERT_CONFIRM_TTL_HOURS = 24;
export const PUBLIC_AGENT_MAX_BODY_BYTES = 16 * 1024;
export const DOMAIN_OTP_MAX_FAILED_ATTEMPTS = 5;
export const PDF_INLINE_CSP_HEADER =
  "default-src 'self'; object-src 'self'; script-src 'none'; frame-ancestors 'self'; base-uri 'none'" as const;

export const MAX_CV_SIZE_BYTES = 4 * 1024 * 1024;
export const MAX_CV_COUNT_PER_CANDIDATE = 5;
export const MAX_CV_EXTRACTED_TEXT_BYTES = 30 * 1024;

export const MAX_COMPANY_LOGO_SIZE_BYTES = 1 * 1024 * 1024;
export const DEFAULT_COMPANY_LOGO_BUCKET = "company-logos" as const;
export const ALLOWED_COMPANY_LOGO_MIME_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

export const PROFILE_COMPLETENESS_HIGH_TIER = 60;
export const APPLY_LIMIT_HIGH_24H = 10;
export const APPLY_LIMIT_HIGH_7D = 30;
export const APPLY_LIMIT_LOW_24H = 3;

export const PDPL_POLICY_VERSION = "2026-01-pdpl-v1" as const;
export const CV_SIGNED_URL_TTL_SECONDS = 120;
export const DEFAULT_CV_BUCKET = "private-cvs" as const;
export const MAX_ACTIVE_JOB_ALERTS_PER_EMAIL = 5;

export const FREE_ACTIVE_JOB_LIMIT = 5;
export const FREE_MONTHLY_PUBLISH_CAP = 10;
export const DAILY_TALENT_INVITE_CAP = 10;

export const COOLDOWN_DAYS = 30;
export const TALENT_INVITE_EXPIRY_DAYS = 14;

export const DEFAULT_USD_TO_VND_RATE = 25_500;
export const SEO_INDEX_MIN_JOBS = 3;
export const JOB_ROLE_EDIT_LOCK_HOURS = 48;
export const SITEMAP_JOBS_PAGE_SIZE = 1_000;

export const TRUST_METRICS_MIN_SAMPLE = 5;
export const TRUST_METRICS_WINDOW_DAYS = 90;
export const TRUST_METRICS_RESPONSE_SLA_DAYS = 14;

export const ATS_CHAT_MAX_LENGTH = 2_000;
export const ATS_CHAT_READONLY_DAYS_AFTER_CLOSE = 14;
export const DEFAULT_OFFER_EXPIRY_DAYS = 7;
export const MAX_OFFER_EXPIRY_DAYS = 30;
export const DEFAULT_INTERVIEW_MIN_NOTICE_HOURS = 4;
export const DEFAULT_INTERVIEW_INVITE_EXPIRY_DAYS = 7;

export const REJECTION_REASON_CODES = [
  "skills_mismatch",
  "experience_gap",
  "culture_fit",
  "salary_mismatch",
  "position_filled",
  "knockout_failed",
  "other",
] as const;

export type RejectionReasonCode = (typeof REJECTION_REASON_CODES)[number];

export const REJECTION_REASON_LABELS: Readonly<Record<RejectionReasonCode, string>> = {
  skills_mismatch: "Kỹ năng chuyên môn chưa phù hợp",
  experience_gap: "Kinh nghiệm chưa đáp ứng yêu cầu vị trí",
  culture_fit: "Mức độ phù hợp văn hóa làm việc",
  salary_mismatch: "Mức lương kỳ vọng vượt ngân sách",
  position_filled: "Vị trí đã tuyển đủ nhân sự",
  knockout_failed: "Chưa đạt câu hỏi sàng lọc bắt buộc",
  other: "Lý do khác",
};

export const FREE_WEBMAIL_DOMAINS: ReadonlySet<string> = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.com.vn",
  "ymail.com",
  "outlook.com",
  "outlook.com.vn",
  "hotmail.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "proton.me",
  "protonmail.com",
  "zoho.com",
  "aol.com",
  "gmx.com",
  "mail.com",
  "yandex.com",
  "tutanota.com",
  "fastmail.com",
]);

// v2.8 Company Reviews & Maps SSOT Constants
export const REVIEW_COOLING_OFF_HOURS = 72;
export const REVIEW_EDIT_GRACE_HOURS = 24;
export const REVIEW_PUBLISH_MIN_DAYS = 2;
export const REVIEW_PUBLISH_MAX_DAYS = 5;
export const REVIEW_PUBLISH_BATCH_HOUR_UTC = 2;
export const REVIEW_HIRED_MIN_DAYS = 14;
export const REVIEW_COMMUNITY_MIN_ACCOUNT_DAYS = 7;
export const REVIEW_SELF_HR_COOLDOWN_DAYS = 90;
export const REVIEW_COMPETITOR_HR_COOLDOWN_DAYS = 30;
export const REVIEW_HR_IP_TTL_SECONDS = 14 * 86_400;
export const REVIEW_STRIKE_LOCK_THRESHOLD = 3;
export const REVIEW_STRIKE_COOLDOWN_DAYS = 30;

export const REVIEW_TITLE_MIN_CHARS = 8;
export const REVIEW_TITLE_MAX_CHARS = 120;
export const REVIEW_CONTENT_MIN_CHARS = 40;
export const REVIEW_CONTENT_MAX_CHARS = 2_000;
export const REVIEW_MIN_WORDS = 8;
export const REVIEW_MIN_UNIQUE_WORD_RATIO = 0.45;
export const REVIEW_EMPLOYER_REPLY_MAX_CHARS = 1_500;
export const REVIEW_EMPLOYER_DISPUTE_CAP_30D = 5;
export const REVIEW_BURST_24H_LIMIT = 3;
export const REVIEW_LOW_STAR_BURST_72H_LIMIT = 4;
export const REVIEW_TRIGRAM_SIMILARITY_THRESHOLD = 0.55;

export const REVIEW_BAYESIAN_C = 5.0;
export const REVIEW_BAYESIAN_PRIOR_M = 3.8;
export const REVIEW_COMMUNITY_LOG_KAPPA = 2.5;
export const REVIEW_WEIGHT_VERIFIED_EMPLOYEE = 1.0;
export const REVIEW_WEIGHT_VERIFIED_INTERVIEWEE = 0.75;
export const REVIEW_WEIGHT_COMMUNITY_DECLARED = 0.35;
export const REVIEW_TIME_DECAY_MONTHS = 24;
export const REVIEW_TIME_DECAY_FACTOR = 0.6;
export const REVIEW_OFFICIAL_MIN_VERIFIED = 3;
export const REVIEW_COMMUNITY_MIN_TOTAL = 5;
export const REVIEW_QUARTER_ONLY_THRESHOLD = 10;

export const DISPOSABLE_EMAIL_DOMAINS: ReadonlySet<string> = new Set([
  "mailinator.com",
  "guerrillamail.com",
  "guerrillamail.net",
  "guerrillamail.org",
  "guerrillamail.de",
  "guerrillamailblock.com",
  "10minutemail.com",
  "10minutemail.net",
  "tempmail.com",
  "temp-mail.org",
  "temp-mail.io",
  "yopmail.com",
  "yopmail.fr",
  "yopmail.net",
  "sharklasers.com",
  "grr.la",
  "pokemail.net",
  "spam4.me",
  "trashmail.com",
  "trashmail.net",
  "trashmail.me",
  "getnada.com",
  "nada.email",
  "mohmal.com",
  "dispostable.com",
  "maildrop.cc",
  "mailnesia.com",
  "throwawaymail.com",
  "fakeinbox.com",
  "mintemail.com",
  "burnermail.io",
  "tempail.com",
  "emailondeck.com",
  "tmpmail.org",
  "tmpmail.net",
  "tempr.email",
  "dropmail.me",
  "mytemp.email",
  "mailcatch.com",
  "crazymailing.com",
  "getairmail.com",
  "harakirimail.com",
  "inboxbear.com",
  "moakt.com",
]);

// v2.11 Smart Discovery, ATS Power-User & GitHub Sync SSOT Constants
export const MAX_COMPARE_JOBS = 3;
export const MAX_BULK_ATS_APPLICATIONS = 20;
export const SALARY_BENCHMARK_MIN_SAMPLE = 3;
export const GITHUB_SYNC_TIMEOUT_MS = 8_000;

// v2.12 IT CV Builder Studio SSOT Constants
export const CV_TEMPLATE_IDS = ["classic_jake", "modern_tech", "compact_senior"] as const;
export type CvTemplateId = (typeof CV_TEMPLATE_IDS)[number];
export const DEFAULT_CV_TEMPLATE_ID: CvTemplateId = "modern_tech";
export const MAX_CV_BUILDER_BODY_BYTES = 64 * 1024;

// v2.14-A Account Security, Views Analytics, Retention & VietQR SSOT Constants
export const MAX_PAUSE_DEADLINE_EXTENSION_DAYS = 30;
export const PUBLIC_JOB_VIEWS_MIN_DISPLAY = 10;
export const JOB_VIEW_DEDUPE_TTL_SECONDS = 1800;
export const NEW_DEVICE_SEEN_TTL_SECONDS = 30 * 24 * 60 * 60;
export const NEW_DEVICE_ALERT_DEDUPE_SECONDS = 24 * 60 * 60;
export const NEW_DEVICE_SIGNUP_GRACE_MS = 2 * 60 * 1000;
export const VIETQR_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;
export const VIETQR_NOT_FOUND_CACHE_TTL_SECONDS = 60 * 60;
export const VIETQR_TIMEOUT_MS = 5_000;

// v2.14-B Admin Trust Graduation, Dynamic Filters, Timed Sanctions, Step-Up & Maintenance SSOT Constants
export const DEFAULT_FIRST_N_JOBS_REQUIRE_REVIEW = 2;
export const MAX_FIRST_N_JOBS_REQUIRE_REVIEW = 20;
export const MODERATION_FILTER_CACHE_TTL_SECONDS = 600;
export const MODERATION_FILTER_SMART_UNACCENT_MIN_CHARS = 6;
export const JOB_REPORT_AUTO_ALERT_THRESHOLD = 3;
export const JOB_REPORT_ALERT_DEDUPE_SECONDS = 86_400;
export const ADMIN_STEP_UP_TTL_SECONDS = 900;
export const ADMIN_STEP_UP_USED_CODE_TTL_SECONDS = 90;
export const MAINTENANCE_REDIS_KEY = "vnitjobs:maintenance" as const;
export const MAINTENANCE_RAM_CACHE_TTL_MS = 30_000;
export const MAINTENANCE_FETCH_TIMEOUT_MS = 800;
export const MAINTENANCE_DEFAULT_RETRY_AFTER_SECONDS = 300;
export const SANCTION_DURATION_PRESETS = ["24h", "7d", "30d", "permanent"] as const;
export type SanctionDurationPreset = (typeof SANCTION_DURATION_PRESETS)[number];

// v2.17 BotID Basic, Public Cache & Pagination Hardening SSOT Constants
export const MAX_PUBLIC_SEARCH_PAGE = 100;
export const MAX_PUBLIC_COMPANIES_PAGE = 50;
export const MAX_PUBLIC_REVIEWS_PAGE = 50;
export const MAX_COMPANY_SEARCH_QUERY_LENGTH = 120;
export const MAX_SITEMAP_JOBS_PAGE = 100;
export const PUBLIC_STATS_CACHE_TTL_SECONDS = 60;
export const PUBLIC_SALARY_CACHE_TTL_SECONDS = 120;
export const PUBLIC_JOBS_META_CACHE_TAG = "public-jobs-meta" as const;
