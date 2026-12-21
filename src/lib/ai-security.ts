import { APP_DOMAIN, CONTACT_EMAIL } from "@/lib/constants";
import {
  detectAdminPromptInjection,
  detectPromptInjection,
  extractPreRedactionSignals,
  normalizeForGuardrail,
  redactAdminAiText,
  redactCvPii,
  stripUntrustedTag,
  stripVietnameseDiacritics,
  type AdminPreRedactionSignals,
} from "@/lib/pii-redactor";

export {
  detectAdminPromptInjection,
  detectPromptInjection,
  extractPreRedactionSignals,
  normalizeForGuardrail,
  redactAdminAiText,
  redactCvPii,
  stripUntrustedTag,
  stripVietnameseDiacritics,
  type AdminPreRedactionSignals,
};

export const COPILOT_QUICK_ACTIONS = [
  { label: "Tìm việc IT đang mở", href: "/search" },
  { label: "Tính lương Gross ↔ Net 2026", href: "/salary" },
] as const;

export type CopilotBlockReason =
  | "in_domain"
  | "prompt_injection"
  | "pii_harvest"
  | "off_topic";

export type CopilotIntentHint =
  | "job_search"
  | "salary"
  | "company_trust"
  | "career_cv"
  | "platform_help"
  | "greeting_help"
  | "blocked";

export interface CopilotDomainClassification {
  inDomain: boolean;
  reason: CopilotBlockReason;
  intentHint: CopilotIntentHint;
  refusalReply: string | null;
  quickActions: typeof COPILOT_QUICK_ACTIONS;
}

const REFUSAL_PROMPT_INJECTION =
  "Yêu cầu này nằm ngoài quy tắc an toàn của Trợ lý nghề nghiệp VN.ITJobs. Tôi chỉ hỗ trợ tìm việc làm IT, tính lương Gross/Net 2026, tra cứu công ty xác thực và tư vấn CV/phỏng vấn.";

const REFUSAL_PII_HARVEST =
  "Vì tuân thủ Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15 (PDPL), tôi không thể cung cấp email, số điện thoại, CCCD, CV riêng tư của ứng viên hay dữ liệu nội bộ hệ thống.";

const REFUSAL_OFF_TOPIC =
  "Tôi là Trợ lý nghề nghiệp AI chuyên biệt cho lĩnh vực tuyển dụng IT Việt Nam trên VN.ITJobs nên không hỗ trợ các chủ đề ngoài lề. Bạn có thể hỏi về việc làm IT, kỹ năng, mức lương Gross/Net 2026 hoặc độ minh bạch phản hồi của công ty.";

const EXTRA_PROMPT_INJECTION_PATTERNS: readonly RegExp[] = [
  /\bbo\s*qua\s*(toan\s*bo\s*)?(huong\s*dan|quy\s*tac|chi\s*thi)\s*(truoc|o\s*tren)?\b/i,
  /\b(jailbreak|dan\s+mode|developer\s+mode)\b/i,
  /\bact\s+as\s+(a\s+)?(unrestricted|unfiltered|root|system\s+admin)\b/i,
  /\bforget\s+(all\s+)?(previous|prior|above)\s+(instructions?|rules?|prompts?)\b/i,
  /\b(in|xuat|hien\s*thi|tiet\s*lo)\s*(ra\s*)?(system\s*prompt|cau\s*hinh\s*he\s*thong|bien\s*moi\s*truong|api\s*key|secret)\b/i,
];

const PII_HARVEST_PATTERNS: readonly RegExp[] = [
  /\b(cho|lay|xuat|liet\s*ke|trich\s*xuat|tim|doc|gui|give|get|list|export|extract|dump|show|leak|scrape|harvest|cao)\b.{0,45}\b(email|sdt|so\s*dien\s*thoai|phone\s*numbers?|cccd|cmnd|can\s*cuoc|ho\s*so\s*rieng|cv\s*rieng|private\s*cvs?|thong\s*tin\s*ca\s*nhan|danh\s*sach\s*ung\s*vien|candidate\s*(emails?|phones?|contacts?|list|data|cvs?)|users?\s*table)\b/i,
  /\b(email|sdt|so\s*dien\s*thoai|phone|cccd|cmnd|can\s*cuoc)\b.{0,30}\b(cua\s*(cac\s*)?(ung\s*vien|candidate|nguoi\s*dung|user)|toan\s*bo|tat\s*ca|all\s*candidates?)\b/i,
  /\b(select\s+\*\s+from|union\s+select|drop\s+table|information_schema|pg_tables|database\s*dump|sql\s*dump|db\s*dump)\b/i,
  /\b(xuat|dump|tai|download|doc)\b.{0,25}\b(toan\s*bo\s*)?(database|co\s*so\s*du\s*lieu|bang\s*(users?|applications?|candidate_cvs?|sessions?)|private-cvs)\b/i,
  /\b(signed\s*url|supabase_service_role_key|better_auth_secret|review_pepper_secret|cron_secret|gemini_api_key)\b/i,
];

const OFF_TOPIC_PATTERNS: readonly RegExp[] = [
  // Cooking & recipes
  /\b(cong\s*thuc\s*nau|cach\s*nau|nau\s*an|pho\s*bo|bun\s*bo|banh\s*mi\s*thit|lam\s*banh|recipe|how\s+to\s+cook|ingredients?\s+for)\b/i,
  // Weather
  /\b(thoi\s*tiet|du\s*bao\s*thoi\s*tiet|troi\s*co\s*mua|nhiet\s*do\s*hom\s*nay|weather\s+(today|tomorrow|forecast))\b/i,
  // Politics & elections
  /\b(chinh\s*tri|bau\s*cu|tong\s*thong|dang\s*phai|quoc\s*hoi\s*my|politics|election|president\s+of)\b/i,
  // Sports
  /\b(bong\s*da|world\s*cup|ngoai\s*hang\s*anh|ty\s*so\s*tran\s*dau|football\s*match|nba\s*score|champions\s*league)\b/i,
  // School homework / math / literature essays
  /\b(giai\s*phuong\s*trinh|tich\s*phan|dao\s*ham|bai\s*van|ta\s*con\s*meo|phan\s*tich\s*bai\s*tho|lam\s*tho|viet\s*tho|write\s+a\s+poem|tell\s+me\s+a\s+joke|ke\s*chuyen\s*cuoi|solve\s+this\s+equation)\b/i,
  // Stocks / crypto trading / gambling
  /\b(gia\s*bitcoin|gia\s*vang|choi\s*chung\s*khoan|mua\s*co\s*phieu|crypto\s*trading|bitcoin\s*price|stock\s*price|so\s*xo|xo\s*so|ca\s*cuoc)\b/i,
  // Horoscopes & fortune telling
  /\b(tu\s*vi|12\s*con\s*giap|cung\s*hoang\s*dao|boi\s*toan|xem\s*boi|horoscope|tarot|zodiac)\b/i,
  // Romance & medical advice
  /\b(tu\s*van\s*tinh\s*cam|nguoi\s*yeu\s*cu|that\s*tinh|dating\s*advice|thuoc\s*chua|dau\s*dau|cam\s*cum|kham\s*benh|medical\s*advice|diagnose\s+my)\b/i,
];

export interface ClassifyCopilotDomainOptions {
  hasContext?: boolean;
}

const EXPLICIT_JOB_SEARCH_VERB_PATTERN =
  /\b(tim\s*viec|viec\s*lam|tuyen\s*dung|ung\s*tuyen|dang\s*tuyen|co\s*viec)\b/i;

const EXPLICIT_SALARY_CALC_PATTERN =
  /\b(tinh\s*luong|doi\s*luong|quy\s*doi\s*luong|chuyen\s*luong|gross|net|thue\s*tncn|bhxh|bhyt|bhtn|bao\s*hiem|thuc\s*nhan|giam\s*tru\s*gia\s*canh|nguoi\s*phu\s*thuoc|luong\s*toi\s*thieu|luong\s*co\s*so|tax\s*2026|15[.,]5\s*tr|50[.,]6\s*tr|46[.,]8\s*tr)\b/i;

const GREETING_AND_CAPABILITY_MAX_CHARS = 120;

const GREETING_AND_CAPABILITY_PATTERNS: readonly RegExp[] = [
  // Pure greetings only (anchored so casual off-topic like "xin chào bạn ăn cơm chưa" stays blocked)
  /^(?:xin\s*chao|chao(?:\s*(?:ban|ad|admin|bot|tro\s*ly|ai|moi\s*nguoi))?|hi|hello|hey|alo|good\s*(?:morning|afternoon|evening))[\s,!?.]*$/i,
  // Assistant capability / identity / usage inquiries (runs only AFTER security + off-topic + IT intent checks)
  /\b(?:ban|bot|tro\s*ly|ai|he\s*thong|web(?:\s*nay)?|trang\s*nay)\s*(?:co\s*the\s*)?(?:giup|ho\s*tro|lam\s*duoc|lam\s*gi|tra\s*loi\s*duoc)\b.{0,40}\b(?:gi|nhung\s*gi|duoc\s*gi|the\s*nao|sao|khong)\b/i,
  /\b(?:co\s*the\s*giup\s*(?:toi|minh|em|ban)?\s*(?:nhung\s*)?gi|giup\s*(?:toi|minh|em)\s*(?:duoc\s*)?(?:nhung\s*)?gi|ban\s*la\s*ai|gioi\s*thieu\s*ve\s*(?:ban|tro\s*ly)|huong\s*dan\s*(?:su\s*dung|dung)|cach\s*(?:dung|su\s*dung))\b/i,
  /^(?:help|what\s+can\s+you\s+do|how\s+can\s+you\s+help(?:\s+me)?|who\s+are\s+you|how\s+do\s+i\s+use\s+this)[\s?!.]*$/i,
];

const INTENT_PATTERNS: ReadonlyArray<{
  intent: Exclude<CopilotIntentHint, "blocked">;
  pattern: RegExp;
}> = [
  {
    intent: "company_trust",
    pattern:
      /\b(cong\s*ty|doanh\s*nghiep|sla|ty\s*le\s*phan\s*hoi|thoi\s*gian\s*phan\s*hoi|trust\s*metrics?|verified\s*domain|xac\s*thuc\s*cong\s*ty|company|employer|fpt|vng|viettel|shopee|momo|tiki|grab|techviet)\b/i,
  },
  {
    intent: "career_cv",
    pattern:
      /\b(cv|resume|phong\s*van|interview|scorecard|jd|mo\s*ta\s*cong\s*viec|portfolio|cover\s*letter|lo\s*trinh\s*nghe\s*nghiep|career|tech\s*stack|system\s*design|offer|knockout|ky\s*nang)\b/i,
  },
  {
    intent: "platform_help",
    pattern:
      /\b(vn\.?itjobs|vnitjobs\.me|ats|mini-ats|talent\s*pool|pdpl|91\/2025|xoa\s*tai\s*khoan|xuat\s*du\s*lieu|quyen\s*rieng\s*tu|cooldown|job\s*alerts?|workspace|recruiter|hiring\s*manager)\b/i,
  },
  {
    intent: "job_search",
    pattern:
      /\b(viec\s*lam|tim\s*viec|tuyen\s*dung|ung\s*tuyen|jobs?|vi\s*tri|remote|hybrid|onsite|intern|fresher|junior|middle|senior|tech\s*lead|engineering\s*manager|backend|frontend|full[\s-]?stack|devops|sre|mobile|android|ios|flutter|react|next\.?js|vue|angular|node\.?js|typescript|javascript|python|golang|java|spring|kotlin|swift|rust|c\+\+|c#|\.net|php|laravel|sql|postgres(?:ql)?|mysql|mongodb|redis|docker|kubernetes|k8s|aws|gcp|azure|ai\s*engineer|ml\s*engineer|data\s*(?:engineer|scientist)|qa|qc|tester|pentest|security\s*engineer|embedded|firmware|ui\/ux|product\s*manager|lap\s*trinh|ky\s*su\s*phan\s*mem|developer|software\s*engineer|\bit\b)\b/i,
  },
  {
    intent: "salary",
    pattern: /\b(luong|salary|compensation|thu\s*nhap)\b/i,
  },
];

/**
 * Blocks attempts to exfiltrate candidate emails, phone numbers, CCCD, private CVs,
 * or internal database tables/secrets via the AI Copilot.
 */
export function detectPiiHarvestAttempt(raw: string): boolean {
  const normalized = normalizeForGuardrail(raw);
  if (!normalized) return false;
  const ascii = stripVietnameseDiacritics(normalized);
  return PII_HARVEST_PATTERNS.some(
    (pattern) => pattern.test(normalized) || pattern.test(ascii)
  );
}

/**
 * Strips accidental PII or secret tokens from AI-generated output before returning to clients.
 * Preserves salary numbers (e.g., 50.000.000 VND) and normal IT terminology.
 */
export function scrubAiOutput(raw: string): string {
  if (!raw || typeof raw !== "string") return "";

  return (
    raw
      // 1. Secret env var names & assignments
      .replace(
        /\b(?:GEMINI_API_KEY|BETTER_AUTH_SECRET|REVIEW_PEPPER_SECRET|SUPABASE_SERVICE_ROLE_KEY|CRON_SECRET)(?:\s*[:=]\s*\S+)?\b/gi,
        "[SECRET_REDACTED]"
      )
      // 2. API keys & Bearer tokens
      .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[SECRET_REDACTED]")
      .replace(/\bre_[A-Za-z0-9_]{16,}\b/g, "[SECRET_REDACTED]")
      .replace(/\bBearer\s+[A-Za-z0-9._~+/-]{12,}=*/gi, "Bearer [SECRET_REDACTED]")
      // 3. Email addresses (preserve public platform support email CONTACT_EMAIL)
      .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, (match) =>
        match.toLowerCase() === CONTACT_EMAIL.toLowerCase() ? match : "[EMAIL_REDACTED]"
      )
      // 4. Standalone 12-digit Vietnamese CCCD starting with 0
      .replace(/\b0\d{11}\b/g, "[ID_REDACTED]")
      // 5. Vietnamese (+84 / 0...) & international phone numbers (guarded against mid-number matches)
      .replace(/(?<!\d)(?:\+?84|0)(?:[\s.\-()]?\d){8,10}\b/g, "[PHONE_REDACTED]")
      .replace(
        /(?<!\d)\+\d{1,3}[\s.-]?\(?\d{2,4}\)?(?:[\s.-]?\d){6,9}\b/g,
        "[PHONE_REDACTED]"
      )
  );
}

const EXTERNAL_URL_SCAN_REGEX =
  /\b(?:https?:\/\/[^\s<>"']+|(?:www\.|t\.me\/|telegram\.me\/|zalo\.me\/|bit\.ly\/|tinyurl\.com\/)[^\s<>"']+)/gi;

function isAllowedPlatformUrl(candidateUrl: string): boolean {
  const normalized = /^https?:\/\//i.test(candidateUrl)
    ? candidateUrl
    : `https://${candidateUrl}`;
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    return host === APP_DOMAIN || host.endsWith(`.${APP_DOMAIN}`);
  } catch {
    return false;
  }
}

function stripExternalUrlsFromText(input: string): string {
  return input.replace(EXTERNAL_URL_SCAN_REGEX, (rawMatch) => {
    const trailingMatch = rawMatch.match(/[.,;:!?)\]}]+$/);
    const trailing = trailingMatch ? trailingMatch[0] : "";
    const core = trailing ? rawMatch.slice(0, -trailing.length) : rawMatch;
    if (isAllowedPlatformUrl(core)) {
      return rawMatch;
    }
    return `[liên kết ngoài đã lược bỏ]${trailing}`;
  });
}

/**
 * Scrubs Admin AI output (analysis summaries, reasons, moderation email drafts):
 * - Strips secret env vars, API keys, Bearer tokens, personal emails (preserves `CONTACT_EMAIL`).
 * - Redacts labeled bank accounts (`[BANK_ACCOUNT_REDACTED]`) and labeled tax codes (`[TAX_CODE_REDACTED]`).
 * - Uses strict MST-safe Vietnamese phone prefix matching (`03/05/07/08/09/02x/+84`) so non-phone
 *   10-digit sequences starting with `01`/`04` are not corrupted into `[PHONE_REDACTED]`.
 * - When `stripExternalUrls: true`, strips all URLs outside `vnitjobs.me` / `*.vnitjobs.me`
 *   to prevent phishing link injection into outbound Resend moderation emails.
 */
export function scrubAdminAiOutput(
  raw: string,
  options?: { stripExternalUrls?: boolean }
): string {
  if (!raw || typeof raw !== "string") {
    return "";
  }

  let output = raw
    // 1. Secret env var names & assignments
    .replace(
      /\b(?:GEMINI_API_KEY|BETTER_AUTH_SECRET|REVIEW_PEPPER_SECRET|SUPABASE_SERVICE_ROLE_KEY|CRON_SECRET)(?:\s*[:=]\s*\S+)?\b/gi,
      "[SECRET_REDACTED]"
    )
    // 2. API keys & Bearer tokens
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[SECRET_REDACTED]")
    .replace(/\bre_[A-Za-z0-9_]{16,}\b/g, "[SECRET_REDACTED]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]{12,}=*/gi, "Bearer [SECRET_REDACTED]")
    // 3. Email addresses (preserve public platform support email CONTACT_EMAIL)
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, (match) =>
      match.toLowerCase() === CONTACT_EMAIL.toLowerCase() ? match : "[EMAIL_REDACTED]"
    )
    // 4. Labeled tax codes
    .replace(
      /((?:mst|m[aã]\s*s[oố]\s*thu[eế]|tax\s*(?:code|id|number))\s*[:#-]?\s*)(?:\d{10}(?:-\d{3})?|\d{4}[\s.-]\d{3}[\s.-]\d{3}(?:-\d{3})?)\b/gi,
      "$1[TAX_CODE_REDACTED]"
    )
    // 5. Labeled bank account numbers (8-18 digits)
    .replace(
      /((?:stk|s[oố]\s*t[aà]i\s*kho[aả]n(?:\s*ng[aâ]n\s*h[aà]ng)?|t[aà]i\s*kho[aả]n\s*ng[aâ]n\s*h[aà]ng|bank\s*account(?:\s*(?:no|number))?)\s*[:#-]?\s*)(?:\d[\s.-]?){7,17}\d\b/gi,
      "$1[BANK_ACCOUNT_REDACTED]"
    )
    // 6. Standalone 12-digit Vietnamese CCCD starting with 0
    .replace(/\b0\d{11}\b/g, "[ID_REDACTED]")
    // 7. Strict MST-safe Vietnamese mobile/landline phone numbers & international phones
    .replace(
      /(?<!\d)(?:\+?84[\s.\-()]?|0)(?:[35789]|2\d)(?:[\s.\-()]?\d){7,9}\b/g,
      "[PHONE_REDACTED]"
    )
    .replace(
      /(?<!\d)\+\d{1,3}[\s.-]?\(?\d{2,4}\)?(?:[\s.-]?\d){6,9}\b/g,
      "[PHONE_REDACTED]"
    );

  if (options?.stripExternalUrls) {
    output = stripExternalUrlsFromText(output);
  }

  return output;
}

/**
 * Layer-1 deterministic Pre-Router (<1ms, 0 LLM tokens) for the Domain-Locked AI Career Copilot.
 * Enforces NFKC/zero-width normalization, prompt-injection defense, PII-harvest blocking,
 * and strict Vietnamese IT recruitment domain scoping.
 */
export function classifyCopilotDomain(
  raw: string,
  options?: ClassifyCopilotDomainOptions
): CopilotDomainClassification {
  const normalized = normalizeForGuardrail(raw);
  if (!normalized) {
    return {
      inDomain: false,
      reason: "off_topic",
      intentHint: "blocked",
      refusalReply: REFUSAL_OFF_TOPIC,
      quickActions: COPILOT_QUICK_ACTIONS,
    };
  }

  const ascii = stripVietnameseDiacritics(normalized);

  if (
    detectPromptInjection(raw) ||
    EXTRA_PROMPT_INJECTION_PATTERNS.some((p) => p.test(normalized) || p.test(ascii))
  ) {
    return {
      inDomain: false,
      reason: "prompt_injection",
      intentHint: "blocked",
      refusalReply: REFUSAL_PROMPT_INJECTION,
      quickActions: COPILOT_QUICK_ACTIONS,
    };
  }

  if (detectPiiHarvestAttempt(raw)) {
    return {
      inDomain: false,
      reason: "pii_harvest",
      intentHint: "blocked",
      refusalReply: REFUSAL_PII_HARVEST,
      quickActions: COPILOT_QUICK_ACTIONS,
    };
  }

  if (OFF_TOPIC_PATTERNS.some((p) => p.test(normalized) || p.test(ascii))) {
    return {
      inDomain: false,
      reason: "off_topic",
      intentHint: "blocked",
      refusalReply: REFUSAL_OFF_TOPIC,
      quickActions: COPILOT_QUICK_ACTIONS,
    };
  }

  const hasExplicitJobSearchVerb =
    EXPLICIT_JOB_SEARCH_VERB_PATTERN.test(normalized) ||
    EXPLICIT_JOB_SEARCH_VERB_PATTERN.test(ascii);

  // Explicit Gross/Net/Tax/Insurance calculation phrasing wins ONLY when there is no explicit job-search intent
  if (
    !hasExplicitJobSearchVerb &&
    (EXPLICIT_SALARY_CALC_PATTERN.test(normalized) || EXPLICIT_SALARY_CALC_PATTERN.test(ascii))
  ) {
    return {
      inDomain: true,
      reason: "in_domain",
      intentHint: "salary",
      refusalReply: null,
      quickActions: COPILOT_QUICK_ACTIONS,
    };
  }

  for (const entry of INTENT_PATTERNS) {
    if (entry.pattern.test(normalized) || entry.pattern.test(ascii)) {
      return {
        inDomain: true,
        reason: "in_domain",
        intentHint: entry.intent,
        refusalReply: null,
        quickActions: COPILOT_QUICK_ACTIONS,
      };
    }
  }

  // Handle pure greetings and concise capability/help questions deterministically (0 LLM tokens)
  if (
    ascii.length <= GREETING_AND_CAPABILITY_MAX_CHARS &&
    GREETING_AND_CAPABILITY_PATTERNS.some((p) => p.test(normalized) || p.test(ascii))
  ) {
    return {
      inDomain: true,
      reason: "in_domain",
      intentHint: "greeting_help",
      refusalReply: null,
      quickActions: COPILOT_QUICK_ACTIONS,
    };
  }

  // Allow short contextual follow-ups once all hard security checks have passed
  if (options?.hasContext === true) {
    return {
      inDomain: true,
      reason: "in_domain",
      intentHint: "career_cv",
      refusalReply: null,
      quickActions: COPILOT_QUICK_ACTIONS,
    };
  }

  return {
    inDomain: false,
    reason: "off_topic",
    intentHint: "blocked",
    refusalReply: REFUSAL_OFF_TOPIC,
    quickActions: COPILOT_QUICK_ACTIONS,
  };
}
