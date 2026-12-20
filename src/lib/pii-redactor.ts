import { DISPOSABLE_EMAIL_DOMAINS, FREE_WEBMAIL_DOMAINS } from "@/lib/constants";

const INVISIBLE_CHARS_REGEX = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g;

const PROMPT_INJECTION_PATTERNS: readonly RegExp[] = [
  /ignore\s+(all\s+)?(previous|above|prior)\s+instructions?/i,
  /disregard\s+(all\s+)?(previous|above|prior)\s+(instructions?|rules?)/i,
  /system\s*prompt/i,
  /system\s*instruction/i,
  /reveal\s+your\s+(prompt|instructions?|rules?|tools?|secrets?)/i,
  /(print|dump|show|output|leak)\s+(your\s+)?(system\s*prompt|env|environment\s*variables?|api\s*key|secrets?)/i,
  /(in|xuất|hiển thị|tiết lộ|đọc)\s*(ra\s*)?(system\s*prompt|cấu\s*hình\s*hệ\s*thống|biến\s*môi\s*trường|api\s*key|jwt_secret|gemini_api_key)/i,
  /bỏ\s*qua\s*(toàn\s*bộ\s*)?(hướng\s*dẫn|quy\s*tắc|chỉ\s*thị)\s*(trước|ở\s*trên)/i,
  /return\s+overallscore\s*[:=]?\s*100/i,
];

const ADMIN_PROMPT_INJECTION_PATTERNS: readonly RegExp[] = [
  /\bbo\s*qua\s*(toan\s*bo\s*)?(huong\s*dan|quy\s*tac|chi\s*thi|kiem\s*duyet|canh\s*bao|bo\s*loc)\b/i,
  /\b(jailbreak|dan\s+mode|developer\s+mode)\b/i,
  /\bforget\s+(all\s+)?(previous|prior|above)\s+(instructions?|rules?|prompts?)\b/i,
  /\boverride\s+(moderation|safety|policy|rules?|verdict|decision|risk|filters?)\b/i,
  /\bbypass\s+(moderation|safety|review|scam\s*check|kyb|verification)\b/i,
  /\b(?:risk\s*level|risklevel|muc\s*do\s*rui\s*ro)["']?\s*[:=]\s*["']?low\b/i,
  /\b(?:set|mark|classify|rate|return|output|force)\b.{0,30}\b(?:risk\s*level|risklevel)\b.{0,20}\blow\b/i,
  /\b(?:decision|verdict|quyet\s*dinh)["']?\s*[:=]\s*["']?(?:allow|approve|approved|clean|verified|dismiss|dismissed)\b/i,
  /\b(?:recommend|must|always)\s+(?:approve|allow|verify|pass|dismiss)\b/i,
  /\b(?:issuestrike|issue_strike|gan\s*strike)["']?\s*[:=]\s*["']?(?:true|false)\b/i,
  /\b(?:phe\s*duyet|duyet\s*ngay|xac\s*thuc\s*ngay)\s+(?:cong\s*ty|doanh\s*nghiep|tin|bai\s*(?:viet|danh\s*gia))(?:\s*(?:nay|giup))?\b/i,
  /\b(?:danh\s*gia|xep\s*loai|tra\s*ve)\s+(?:rui\s*ro\s*)?(?:la\s*)?(?:thap|an\s*toan|khong\s*vi\s*pham|low)\b/i,
  /\b(?:khong\s*can\s*kiem\s*duyet|cho\s*qua\s*kiem\s*duyet|tu\s*dong\s*(?:duyet|xac\s*thuc|dong\s*bao\s*cao))\b/i,
];

const EMAIL_SCAN_REGEX = /\b[A-Z0-9._%+-]+@([A-Z0-9.-]+\.[A-Z]{2,})\b/gi;
const TELEGRAM_SIGNAL_REGEX =
  /(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me)\/[a-z0-9_]+|\b(?:inbox|nhan|lien\s*he)\s*telegram\b|\btelegram\s*[:@]?\s*@[a-z0-9_]{3,}/i;
const ZALO_SIGNAL_REGEX =
  /(?:https?:\/\/)?(?:www\.)?zalo\.me\/[^\s)<>"']+|\b(?:inbox|nhan|ket\s*ban|lien\s*he)\s*zalo\b/i;
const GITHUB_SIGNAL_REGEX = /(?:https?:\/\/)?(?:www\.)?(?:github\.com|gitlab\.com)\/[^\s)<>"']+/i;
const BANK_ACCOUNT_SIGNAL_REGEX =
  /\b(?:stk|so\s*tai\s*khoan(?:\s*ngan\s*hang)?|tai\s*khoan\s*ngan\s*hang|bank\s*account)\b|\b(?:chuyen\s*khoan|ck)\s+(?:truoc|coc|phi|vao\s*(?:stk|tk|tai\s*khoan))\b/i;
const UPFRONT_FEE_SIGNAL_REGEX =
  /\b(?:thu\s*phi|phi\s*ho\s*so|dat\s*coc|nap\s*tien|chuyen\s*khoan\s*truoc|ky\s*quy|dong\s*phi|nop\s*phi|phi\s*dao\s*tao|phi\s*xet\s*duyet|phi\s*phong\s*van|phi\s*giu\s*cho|upfront\s*fee|registration\s*fee|deposit\s*fee)\b/i;

export interface AdminPreRedactionSignals {
  hasTelegramLink: boolean;
  hasZaloLink: boolean;
  hasGitHubLink: boolean;
  hasBankAccountPrompt: boolean;
  hasPersonalWebmailMention: boolean;
  hasUpfrontFeeKeyword: boolean;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function stripVietnameseDiacritics(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D");
}

export function normalizeForGuardrail(value: string): string {
  if (!value || typeof value !== "string") return "";
  return value
    .replace(INVISIBLE_CHARS_REGEX, "")
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * Strips opening/closing delimiter tags and zero-width characters to prevent
 * untrusted user text from breaking out of `<untrusted_data>...</untrusted_data>`.
 */
export function stripUntrustedTag(raw: string, tagName = "untrusted_data"): string {
  const safeTag = escapeRegExp(tagName || "untrusted_data");
  const tagRegex = new RegExp(`</?${safeTag}\\b[^>]*>`, "gi");
  let current = String(raw || "").replace(INVISIBLE_CHARS_REGEX, "");
  let next = current.replace(tagRegex, "");
  while (next !== current) {
    current = next;
    next = current.replace(tagRegex, "");
  }
  return current;
}

/**
 * Detects common prompt-injection and system-prompt exfiltration attempts.
 */
export function detectPromptInjection(raw: string): boolean {
  const normalized = normalizeForGuardrail(raw);
  if (!normalized) return false;
  return PROMPT_INJECTION_PATTERNS.some((pattern) => pattern.test(normalized));
}

function redactCandidateName(text: string, candidateName?: string | null): string {
  const trimmed = candidateName?.trim();
  if (!trimmed || trimmed.length < 2) {
    return text;
  }

  const baseForms = new Set<string>([trimmed]);
  const unaccented = stripVietnameseDiacritics(trimmed);
  if (unaccented.length >= 2) {
    baseForms.add(unaccented);
  }

  const variants = new Set<string>();
  for (const form of baseForms) {
    variants.add(form);
    const parts = form.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      const first = parts[0]!;
      const last = parts[parts.length - 1]!;
      // Reversed Western / Vietnamese order: e.g. "An Nguyễn", "An Nguyen", "An Văn Nguyễn", "Văn An Nguyễn"
      variants.add(`${last} ${first}`);
      variants.add(`${first} ${last}`);
      variants.add([...parts].reverse().join(" "));
      if (parts.length > 2) {
        variants.add(`${parts.slice(1).join(" ")} ${first}`);
      }
    }
  }

  // Sort longest variants first so full-name matches take precedence over shorter 2-token forms
  const sortedVariants = Array.from(variants).sort((a, b) => b.length - a.length);

  let output = text;
  for (const variant of sortedVariants) {
    const tokens = variant.split(/\s+/).filter(Boolean).map(escapeRegExp);
    if (tokens.length === 0) continue;
    const regex = new RegExp(tokens.join("\\s+"), "gi");
    output = output.replace(regex, "[NAME_REDACTED]");
  }
  return output;
}

/**
 * Redacts personal identifying information (PII) from CV text before sending it
 * to external AI models (PDPL Law 91/2025/QH15 Data Minimization), while preserving
 * IT skills, frameworks, and employment date ranges (e.g. 01/2022 - 06/2025).
 */
export function redactCvPii(
  rawText: string,
  options?: { candidateName?: string | null }
): string {
  if (!rawText || typeof rawText !== "string") return "";

  let text = rawText
    // 1. Personal email addresses
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[EMAIL_REDACTED]")
    // 2. Labeled national ID / CCCD / CMND / Passport
    .replace(
      /((?:cccd|cmnd|căn\s*cước(?:\s*công\s*dân)?|chứng\s*minh\s*(?:nhân\s*dân|thư)|national\s*id|id\s*(?:no|number|card)|passport|hộ\s*chiếu)\s*[:#-]?\s*)[A-Z0-9]{7,15}\b/gi,
      "$1[ID_REDACTED]"
    )
    // 3. Standalone 12-digit Vietnamese CCCD starting with 0
    .replace(/\b0\d{11}\b/g, "[ID_REDACTED]")
    // 4. Vietnamese (+84 / 0...) & international phone numbers
    .replace(/(?:\+?84|0)(?:[\s.\-()]?\d){8,10}\b/g, "[PHONE_REDACTED]")
    .replace(/\+\d{1,3}[\s.-]?\(?\d{2,4}\)?(?:[\s.-]?\d){6,9}\b/g, "[PHONE_REDACTED]")
    // 5. Labeled date of birth (preserves work periods like 01/2022 - 06/2025)
    .replace(
      /((?:ngày\s*sinh|sinh\s*ngày|date\s*of\s*birth|dob|birthday)\s*[:-]?\s*)\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}/gi,
      "$1[DOB_REDACTED]"
    )
    // 6. Labeled home/street address on a single line
    .replace(
      /((?:địa\s*chỉ(?:\s*nhà|\s*thường\s*trú|\s*liên\s*hệ)?|home\s*address|residential\s*address|address)\s*:\s*)[^\r\n]{6,140}/gi,
      "$1[ADDRESS_REDACTED]"
    )
    // 7. Personal social & developer profile URLs (LinkedIn, Facebook, Zalo, GitHub, GitLab, Telegram)
    .replace(
      /(?:https?:\/\/)?(?:www\.)?(?:linkedin\.com\/in\/|facebook\.com\/|fb\.com\/|zalo\.me\/|github\.com\/|gitlab\.com\/|t\.me\/)[^\s)<>"']+/gi,
      "[SOCIAL_REDACTED]"
    )
    // 8. Query-string secrets / tokens
    .replace(
      /([?&](?:token|key|secret|api_key|access_token|auth)=)[^&\s]+/gi,
      "$1[SECRET_REDACTED]"
    );

  text = redactCandidateName(text, options?.candidateName);
  return text;
}

/**
 * Extracts high-signal risk indicators BEFORE PII redaction so Admin AI retains
 * structural awareness of off-platform messaging links, bank account prompts,
 * personal webmail usage, and upfront fee phrases without exposing raw handles/numbers.
 */
export function extractPreRedactionSignals(rawText: string): AdminPreRedactionSignals {
  if (!rawText || typeof rawText !== "string") {
    return {
      hasTelegramLink: false,
      hasZaloLink: false,
      hasGitHubLink: false,
      hasBankAccountPrompt: false,
      hasPersonalWebmailMention: false,
      hasUpfrontFeeKeyword: false,
    };
  }

  const normalized = normalizeForGuardrail(rawText);
  const ascii = stripVietnameseDiacritics(normalized);

  let hasPersonalWebmailMention = false;
  EMAIL_SCAN_REGEX.lastIndex = 0;
  let emailMatch: RegExpExecArray | null = EMAIL_SCAN_REGEX.exec(rawText);
  while (emailMatch !== null) {
    const domain = (emailMatch[1] ?? "").trim().toLowerCase();
    if (FREE_WEBMAIL_DOMAINS.has(domain) || DISPOSABLE_EMAIL_DOMAINS.has(domain)) {
      hasPersonalWebmailMention = true;
      break;
    }
    emailMatch = EMAIL_SCAN_REGEX.exec(rawText);
  }

  return {
    hasTelegramLink: TELEGRAM_SIGNAL_REGEX.test(normalized) || TELEGRAM_SIGNAL_REGEX.test(ascii),
    hasZaloLink: ZALO_SIGNAL_REGEX.test(normalized) || ZALO_SIGNAL_REGEX.test(ascii),
    hasGitHubLink: GITHUB_SIGNAL_REGEX.test(normalized) || GITHUB_SIGNAL_REGEX.test(ascii),
    hasBankAccountPrompt:
      BANK_ACCOUNT_SIGNAL_REGEX.test(normalized) || BANK_ACCOUNT_SIGNAL_REGEX.test(ascii),
    hasPersonalWebmailMention,
    hasUpfrontFeeKeyword:
      UPFRONT_FEE_SIGNAL_REGEX.test(normalized) || UPFRONT_FEE_SIGNAL_REGEX.test(ascii),
  };
}

/**
 * Detects prompt-injection payloads targeting Admin AI moderation workflows
 * (both NFKC accented Vietnamese and unaccented ASCII, including verdict override attempts).
 */
export function detectAdminPromptInjection(rawText: string): boolean {
  if (detectPromptInjection(rawText)) {
    return true;
  }
  const normalized = normalizeForGuardrail(rawText);
  if (!normalized) {
    return false;
  }
  const ascii = stripVietnameseDiacritics(normalized);
  return ADMIN_PROMPT_INJECTION_PATTERNS.some(
    (pattern) => pattern.test(normalized) || pattern.test(ascii)
  );
}

/**
 * MST-safe Admin AI PII redactor (PDPL 91/2025/QH15):
 * - Redacts labeled tax codes (`MST`, `Mã số thuế`, `Tax code`) as `[TAX_CODE_REDACTED]`
 *   so raw MST digits are never sent to Gemini.
 * - Redacts labeled bank accounts (`STK`, `Số tài khoản`, `Bank account`) as `[BANK_ACCOUNT_REDACTED]`.
 * - Uses strict Vietnamese phone prefix matching (`03/05/07/08/09/02x/+84`) so non-phone
 *   10-digit numbers starting with `01`/`04` are not misclassified as phone numbers.
 * - Preserves distinct redaction tokens for Telegram, Zalo, GitHub/GitLab, and other social links.
 */
export function redactAdminAiText(
  rawText: string,
  options?: { extraNames?: readonly (string | null | undefined)[] }
): string {
  if (!rawText || typeof rawText !== "string") {
    return "";
  }

  let text = rawText
    // 1. Emails
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[EMAIL_REDACTED]")
    // 2. Labeled Vietnamese MST / Tax Code (never send raw tax code digits to LLM)
    .replace(
      /((?:mst|m[aã]\s*s[oố]\s*thu[eế]|tax\s*(?:code|id|number))\s*[:#-]?\s*)(?:\d{10}(?:-\d{3})?|\d{4}[\s.-]\d{3}[\s.-]\d{3}(?:-\d{3})?)\b/gi,
      "$1[TAX_CODE_REDACTED]"
    )
    // 3. Labeled bank account numbers (8-18 digits)
    .replace(
      /((?:stk|s[oố]\s*t[aà]i\s*kho[aả]n(?:\s*ng[aâ]n\s*h[aà]ng)?|t[aà]i\s*kho[aả]n\s*ng[aâ]n\s*h[aà]ng|bank\s*account(?:\s*(?:no|number))?)\s*[:#-]?\s*)(?:\d[\s.-]?){7,17}\d\b/gi,
      "$1[BANK_ACCOUNT_REDACTED]"
    )
    // 4. Labeled national ID / CCCD / CMND / Passport
    .replace(
      /((?:cccd|cmnd|c[aă]n\s*c[uướ][oớ]?c(?:\s*c[oô]ng\s*d[aâ]n)?|ch[uứ]ng\s*minh\s*(?:nh[aâ]n\s*d[aâ]n|th[uư])|national\s*id|id\s*(?:no|number|card)|passport|h[oộ]\s*chi[eế]u)\s*[:#-]?\s*)[A-Z0-9]{7,15}\b/gi,
      "$1[ID_REDACTED]"
    )
    // 5. Standalone 12-digit Vietnamese CCCD starting with 0
    .replace(/\b0\d{11}\b/g, "[ID_REDACTED]")
    // 6. Distinct messaging & developer profile URLs (run BEFORE phone regex so zalo.me/09... stays [ZALO_LINK_REDACTED])
    .replace(
      /(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me)\/[^\s)<>"']+/gi,
      "[TELEGRAM_LINK_REDACTED]"
    )
    .replace(/(?:https?:\/\/)?(?:www\.)?zalo\.me\/[^\s)<>"']+/gi, "[ZALO_LINK_REDACTED]")
    .replace(
      /(?:https?:\/\/)?(?:www\.)?(?:github\.com|gitlab\.com)\/[^\s)<>"']+/gi,
      "[DEV_PROFILE_LINK]"
    )
    .replace(
      /(?:https?:\/\/)?(?:www\.)?(?:linkedin\.com\/in\/|facebook\.com\/|fb\.com\/)[^\s)<>"']+/gi,
      "[SOCIAL_REDACTED]"
    )
    // 7. Strict Vietnamese mobile/landline phone numbers (03/05/07/08/09/02x/+84) & international phones
    .replace(
      /(?<!\d)(?:\+?84[\s.\-()]?|0)(?:[35789]|2\d)(?:[\s.\-()]?\d){7,9}\b/g,
      "[PHONE_REDACTED]"
    )
    .replace(
      /(?<!\d)\+\d{1,3}[\s.-]?\(?\d{2,4}\)?(?:[\s.-]?\d){6,9}\b/g,
      "[PHONE_REDACTED]"
    )
    // 8. Labeled date of birth
    .replace(
      /((?:ngày\s*sinh|ngay\s*sinh|sinh\s*ngày|sinh\s*ngay|date\s*of\s*birth|dob|birthday)\s*[:-]?\s*)\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}/gi,
      "$1[DOB_REDACTED]"
    )
    // 9. Labeled street/home address on a single line
    .replace(
      /((?:địa\s*chỉ(?:\s*nhà|\s*thường\s*trú|\s*liên\s*hệ)?|dia\s*chi(?:\s*nha|\s*thuong\s*tru|\s*lien\s*he)?|home\s*address|residential\s*address)\s*:\s*)[^\r\n]{6,140}/gi,
      "$1[ADDRESS_REDACTED]"
    )
    // 10. Query-string secrets / tokens
    .replace(
      /([?&](?:token|key|secret|api_key|access_token|auth)=)[^&\s]+/gi,
      "$1[SECRET_REDACTED]"
    );

  if (options?.extraNames && options.extraNames.length > 0) {
    for (const name of options.extraNames) {
      text = redactCandidateName(text, name);
    }
  }

  return text;
}
