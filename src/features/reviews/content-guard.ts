import {
  REVIEW_CONTENT_MAX_CHARS,
  REVIEW_CONTENT_MIN_CHARS,
  REVIEW_EMPLOYER_REPLY_MAX_CHARS,
  REVIEW_MIN_UNIQUE_WORD_RATIO,
  REVIEW_MIN_WORDS,
  REVIEW_TITLE_MAX_CHARS,
  REVIEW_TITLE_MIN_CHARS,
} from "@/lib/constants";

const INVISIBLE_CHARS_REGEX = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g;
const REPEATED_CHAR_SPAM_REGEX = /(.)\1{5,}/u;
const MEANINGFUL_WORD_REGEX = /[\p{L}\p{N}]*\p{L}[\p{L}\p{N}]*/gu;

const EMAIL_PII_REGEX = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const VN_PHONE_PII_REGEX =
  /(?:^|[^\d])(?:\+?84|0)(?:3|5|7|8|9|2\d)(?:[\s.\-()]?\d){7,8}(?:$|[^\d])/;
const INTL_PHONE_PII_REGEX =
  /(?:^|[^\d])\+\d{1,3}[\s.-]?\(?\d{2,4}\)?(?:[\s.-]?\d){6,9}(?:$|[^\d])/;
const CCCD_12_DIGIT_REGEX = /(?:^|[^\d])0\d{11}(?:$|[^\d])/;
const LABELED_NATIONAL_ID_REGEX =
  /(?:cccd|cmnd|căn\s*cước(?:\s*công\s*dân)?|chứng\s*minh\s*nhân\s*dân)\s*[:#-]?\s*\d{9,12}\b/i;
const PERSONAL_SOCIAL_URL_REGEX =
  /(?:https?:\/\/)?(?:www\.|m\.)?(?:facebook\.com|fb\.com|linkedin\.com\/in|zalo\.me|t\.me|telegram\.me|instagram\.com|tiktok\.com\/@)\/[^\s)<>"']+/i;

const SPECIFIC_DATE_WARNING_REGEX =
  /(?:\b(?:0?[1-9]|[12]\d|3[01])[/.-](?:0?[1-9]|1[0-2])(?:[/.-](?:19|20)?\d{2})?\b|\bngày\s+(?:0?[1-9]|[12]\d|3[01])\s+tháng\s+(?:0?[1-9]|1[0-2])\b)/i;

/**
 * Vietnamese profanity matched WITH diacritics preserved to avoid false positives on
 * everyday Vietnamese words (`lớn` vs `lồn`, `các` vs `cặc`, `buổi` vs `buồi`, `đi` vs `đĩ`, `đủ` vs `đụ`).
 */
const ACCENTED_VIETNAMESE_PROFANITY: readonly string[] = [
  "lồn",
  "cặc",
  "buồi",
  "địt",
  "địt mẹ",
  "đụ má",
  "đụ mẹ",
  "đéo",
  "đm",
  "đcm",
  "đcmm",
  "đmm",
  "con đĩ",
  "đồ chó",
  "chó đẻ",
  "mất dạy",
  "óc chó",
  "ngu như chó",
  "súc vật",
  "khốn nạn",
  "vô học",
  "rác rưởi",
  "cút mẹ",
  "mẹ mày",
  "bố mày",
];

/**
 * Unambiguous unaccented Vietnamese & English profanity/slurs safe to match after
 * diacritic stripping (zero collision with normal Vietnamese IT vocabulary).
 */
const UNACCENTED_PROFANITY: readonly string[] = [
  "dit me",
  "dit con me",
  "du ma",
  "du me",
  "dcmm",
  "vcl",
  "vkl",
  "clmm",
  "oc cho",
  "ngu nhu cho",
  "do cho",
  "thang cho",
  "cho de",
  "suc vat",
  "khon nan",
  "mat day",
  "fuck",
  "fucking",
  "fucker",
  "motherfucker",
  "shit",
  "bullshit",
  "bitch",
  "asshole",
  "bastard",
  "cunt",
  "dickhead",
  "retard",
  "faggot",
  "nigger",
  "whore",
  "slut",
];

/**
 * Honorifics & role prefixes that signal a following 2-syllable token is a personal name
 * rather than a common Vietnamese noun (e.g., `"anh Văn Hòa"` vs `"văn hóa"`).
 */
const HONORIFIC_PREFIXES_ACCENTED: readonly string[] = [
  "anh",
  "chị",
  "em",
  "ông",
  "bà",
  "sếp",
  "hr",
  "lead",
  "pm",
  "po",
  "cto",
  "ceo",
  "coo",
  "cfo",
  "manager",
  "director",
  "gđ",
  "giám đốc",
  "trưởng phòng",
  "bạn",
  "mr",
  "ms",
  "mrs",
];

const HONORIFIC_PREFIXES_UNACCENTED: readonly string[] = [
  "anh",
  "chi",
  "em",
  "ong",
  "ba",
  "sep",
  "hr",
  "lead",
  "pm",
  "po",
  "cto",
  "ceo",
  "coo",
  "cfo",
  "manager",
  "director",
  "gd",
  "giam doc",
  "truong phong",
  "ban",
  "mr",
  "ms",
  "mrs",
];

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function stripInvisibleCharsAndNfkc(raw: string): string {
  if (!raw || typeof raw !== "string") {
    return "";
  }
  return raw.replace(INVISIBLE_CHARS_REGEX, "").normalize("NFKC");
}

export function unaccentVietnamese(raw: string): string {
  return stripInvisibleCharsAndNfkc(raw)
    .replace(/[đĐ]/g, (ch) => (ch === "Đ" ? "D" : "d"))
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function normalizeAccentedLower(raw: string): string {
  return stripInvisibleCharsAndNfkc(raw).toLowerCase().replace(/\s+/g, " ").trim();
}

function normalizeUnaccentedLower(raw: string): string {
  return unaccentVietnamese(raw).toLowerCase().replace(/\s+/g, " ").trim();
}

function buildUnicodeBoundaryRegex(phrase: string, flags: string): RegExp {
  const escaped = escapeRegExp(phrase).replace(/\s+/g, "\\s+");
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?:$|[^\\p{L}\\p{N}])`, flags);
}

const ACCENTED_PROFANITY_PATTERNS: readonly RegExp[] = ACCENTED_VIETNAMESE_PROFANITY.map((phrase) =>
  buildUnicodeBoundaryRegex(phrase, "iu")
);

const UNACCENTED_PROFANITY_PATTERNS: readonly RegExp[] = UNACCENTED_PROFANITY.map((phrase) =>
  buildUnicodeBoundaryRegex(phrase, "iu")
);

const ACCENTED_HONORIFIC_GROUP = HONORIFIC_PREFIXES_ACCENTED.map((prefix) =>
  escapeRegExp(prefix).replace(/\s+/g, "\\s+")
).join("|");

const UNACCENTED_HONORIFIC_GROUP = HONORIFIC_PREFIXES_UNACCENTED.map((prefix) =>
  escapeRegExp(prefix).replace(/\s+/g, "\\s+")
).join("|");

export function hasProfanityOrSlur(raw: string): boolean {
  const accentedLower = normalizeAccentedLower(raw);
  if (!accentedLower) {
    return false;
  }

  for (const pattern of ACCENTED_PROFANITY_PATTERNS) {
    if (pattern.test(accentedLower)) {
      return true;
    }
  }

  const unaccentedLower = normalizeUnaccentedLower(raw);
  for (const pattern of UNACCENTED_PROFANITY_PATTERNS) {
    if (pattern.test(unaccentedLower)) {
      return true;
    }
  }

  return false;
}

export type PiiMatchKind = "email" | "phone" | "national_id" | "social_url";

export function detectDirectPii(raw: string): PiiMatchKind | null {
  const clean = stripInvisibleCharsAndNfkc(raw);
  if (!clean) {
    return null;
  }

  if (EMAIL_PII_REGEX.test(clean)) {
    return "email";
  }
  if (PERSONAL_SOCIAL_URL_REGEX.test(clean)) {
    return "social_url";
  }
  if (CCCD_12_DIGIT_REGEX.test(clean) || LABELED_NATIONAL_ID_REGEX.test(clean)) {
    return "national_id";
  }
  if (VN_PHONE_PII_REGEX.test(clean) || INTL_PHONE_PII_REGEX.test(clean)) {
    return "phone";
  }
  return null;
}

function toTitleCaseSyllable(token: string): string {
  const lower = token.toLowerCase();
  const chars = Array.from(lower);
  if (chars.length === 0) {
    return "";
  }
  return `${chars[0]!.toUpperCase()}${chars.slice(1).join("")}`;
}

function isPureAsciiLetters(value: string): boolean {
  return /^[a-z\s]+$/i.test(value);
}

function matchesTwoSyllableNameContextAware(
  cleanText: string,
  syllables: readonly [string, string]
): boolean {
  const firstAccentedTitle = toTitleCaseSyllable(syllables[0]);
  const secondAccentedTitle = toTitleCaseSyllable(syllables[1]);
  const firstAccentedLower = syllables[0].toLowerCase();
  const secondAccentedLower = syllables[1].toLowerCase();

  // 1. Exact accented + Title-Cased match (e.g., "Văn Hòa" matches, "văn hóa" / "Văn Hóa" / "văn hòa" do NOT)
  const exactCapitalizedPattern = new RegExp(
    `(?:^|[^\\p{L}\\p{N}])${escapeRegExp(firstAccentedTitle)}\\s+${escapeRegExp(secondAccentedTitle)}(?:$|[^\\p{L}\\p{N}])`,
    "u"
  );
  if (exactCapitalizedPattern.test(cleanText)) {
    return true;
  }

  // 2a. Honorific + exact accented name (case-insensitive: "anh Văn Hòa", "sếp văn hòa" match;
  //     "bạn văn hóa" does NOT match because diacritics differ).
  const honorificAccentedPattern = new RegExp(
    `(?:^|[^\\p{L}\\p{N}])(?:${ACCENTED_HONORIFIC_GROUP})\\.?\\s+${escapeRegExp(firstAccentedLower)}\\s+${escapeRegExp(secondAccentedLower)}(?:$|[^\\p{L}\\p{N}])`,
    "iu"
  );
  if (honorificAccentedPattern.test(cleanText)) {
    return true;
  }

  // 2b. Honorific + unaccented ASCII evasion ("anh van hoa", "hr van hoa"):
  //     Only triggers when the captured 2-syllable span in the original text is purely unaccented ASCII,
  //     so accented different words like "bạn văn hóa" can NEVER false-positive.
  const firstAscii = unaccentVietnamese(syllables[0]).toLowerCase();
  const secondAscii = unaccentVietnamese(syllables[1]).toLowerCase();
  if (firstAscii.length >= 2 && secondAscii.length >= 2) {
    const directAsciiAfterHonorific = new RegExp(
      `(?:^|[^\\p{L}\\p{N}])(?:${ACCENTED_HONORIFIC_GROUP}|${UNACCENTED_HONORIFIC_GROUP})\\.?\\s+(${escapeRegExp(firstAscii)}\\s+${escapeRegExp(secondAscii)})(?:$|[^\\p{L}\\p{N}])`,
      "iu"
    );
    const directMatch = directAsciiAfterHonorific.exec(cleanText);
    if (directMatch?.[1] && isPureAsciiLetters(directMatch[1])) {
      return true;
    }
  }

  return false;
}

/**
 * Checks whether `text` names any person from `personNames` using context-aware Vietnamese rules:
 * - >= 3-syllable names: match unaccented word boundaries (plus last-2-syllable context-aware rule).
 * - 2-syllable names: match ONLY when accented-capitalized (`"Văn Hòa"`) OR preceded by a personal
 *   honorific (`anh|chị|sếp|hr|lead|pm|...`) so common nouns like `"văn hóa"` NEVER false-positive.
 */
export function detectNamedPersonReference(
  rawText: string,
  personNames: readonly string[]
): string | null {
  const cleanText = stripInvisibleCharsAndNfkc(rawText);
  if (!cleanText || personNames.length === 0) {
    return null;
  }
  const unaccentedText = normalizeUnaccentedLower(cleanText);

  for (const rawName of personNames) {
    const cleanName = stripInvisibleCharsAndNfkc(rawName).replace(/\s+/g, " ").trim();
    if (!cleanName) {
      continue;
    }

    const syllables = cleanName.split(/\s+/).filter((token) => /\p{L}/u.test(token));
    if (syllables.length < 2) {
      continue;
    }

    if (syllables.length >= 3) {
      const fullUnaccented = normalizeUnaccentedLower(syllables.join(" "));
      if (fullUnaccented.length >= 6) {
        const fullRegex = buildUnicodeBoundaryRegex(fullUnaccented, "iu");
        if (fullRegex.test(unaccentedText)) {
          return cleanName;
        }
      }

      // Also guard the 2-syllable given name (last 2 syllables) with context-aware rules
      const lastTwo: [string, string] = [
        syllables[syllables.length - 2]!,
        syllables[syllables.length - 1]!,
      ];
      if (
        lastTwo[0].length >= 2 &&
        lastTwo[1].length >= 2 &&
        matchesTwoSyllableNameContextAware(cleanText, lastTwo)
      ) {
        return cleanName;
      }
      continue;
    }

    // Exactly 2 syllables
    const pair: [string, string] = [syllables[0]!, syllables[1]!];
    if (pair[0].length < 2 || pair[1].length < 2) {
      continue;
    }
    if (matchesTwoSyllableNameContextAware(cleanText, pair)) {
      return cleanName;
    }
  }

  return null;
}

export interface TextQualityStats {
  charCount: number;
  wordCount: number;
  uniqueWordCount: number;
  uniqueWordRatio: number;
  hasRepeatedCharSpam: boolean;
}

export function analyzeReviewTextQuality(raw: string): TextQualityStats {
  const clean = stripInvisibleCharsAndNfkc(raw).trim();
  const words = clean.match(MEANINGFUL_WORD_REGEX) ?? [];
  const normalizedWords = words.map((word) => normalizeAccentedLower(word));
  const uniqueWordCount = new Set(normalizedWords).size;
  const wordCount = words.length;

  return {
    charCount: clean.length,
    wordCount,
    uniqueWordCount,
    uniqueWordRatio: wordCount > 0 ? uniqueWordCount / wordCount : 0,
    hasRepeatedCharSpam: REPEATED_CHAR_SPAM_REGEX.test(clean),
  };
}

export interface ReviewContentFieldErrors {
  titlePlain?: string;
  prosPlain?: string;
  consPlain?: string;
}

export type ReviewContentGuardResult =
  | { ok: true }
  | {
      ok: false;
      code:
        | "INVALID_REVIEW_STRUCTURE"
        | "CONTENT_PROFANITY_BLOCKED"
        | "CONTENT_PII_BLOCKED"
        | "CONTENT_MEMBER_DOXXING_BLOCKED";
      message: string;
      fieldErrors?: ReviewContentFieldErrors;
    };

export interface ValidateReviewContentInput {
  titlePlain: string;
  prosPlain: string;
  consPlain: string;
  orgMemberNames?: readonly string[];
}

function validateSectionQuality(
  raw: string,
  label: string
): string | null {
  const stats = analyzeReviewTextQuality(raw);
  if (stats.charCount < REVIEW_CONTENT_MIN_CHARS) {
    return `${label} cần tối thiểu ${REVIEW_CONTENT_MIN_CHARS} ký tự để đảm bảo phản hồi có giá trị.`;
  }
  if (stats.charCount > REVIEW_CONTENT_MAX_CHARS) {
    return `${label} tối đa ${REVIEW_CONTENT_MAX_CHARS} ký tự.`;
  }
  if (stats.hasRepeatedCharSpam) {
    return `${label} chứa chuỗi ký tự lặp lại bất thường.`;
  }
  if (stats.wordCount < REVIEW_MIN_WORDS) {
    return `${label} cần tối thiểu ${REVIEW_MIN_WORDS} từ có nghĩa.`;
  }
  if (stats.uniqueWordRatio < REVIEW_MIN_UNIQUE_WORD_RATIO) {
    return `${label} lặp từ quá nhiều (cần nội dung mô tả cụ thể hơn).`;
  }
  return null;
}

/**
 * Validates balanced review structure, blocks profanity/slurs, direct PII,
 * and context-aware named references to organization members.
 */
export function validateReviewContent(
  input: ValidateReviewContentInput
): ReviewContentGuardResult {
  const titleClean = stripInvisibleCharsAndNfkc(input.titlePlain).trim();
  const fieldErrors: ReviewContentFieldErrors = {};

  if (
    titleClean.length < REVIEW_TITLE_MIN_CHARS ||
    titleClean.length > REVIEW_TITLE_MAX_CHARS
  ) {
    fieldErrors.titlePlain = `Tiêu đề cần từ ${REVIEW_TITLE_MIN_CHARS} đến ${REVIEW_TITLE_MAX_CHARS} ký tự.`;
  } else if (REPEATED_CHAR_SPAM_REGEX.test(titleClean)) {
    fieldErrors.titlePlain = "Tiêu đề chứa chuỗi ký tự lặp lại bất thường.";
  }

  const prosError = validateSectionQuality(input.prosPlain, "Ưu điểm");
  if (prosError) {
    fieldErrors.prosPlain = prosError;
  }

  const consError = validateSectionQuality(input.consPlain, "Điểm cần cải thiện");
  if (consError) {
    fieldErrors.consPlain = consError;
  }

  if (Object.keys(fieldErrors).length > 0) {
    const firstMessage =
      fieldErrors.titlePlain ??
      fieldErrors.prosPlain ??
      fieldErrors.consPlain ??
      "Nội dung đánh giá chưa đạt cấu trúc tối thiểu.";
    return {
      ok: false,
      code: "INVALID_REVIEW_STRUCTURE",
      message: firstMessage,
      fieldErrors,
    };
  }

  const combined = `${input.titlePlain}\n${input.prosPlain}\n${input.consPlain}`;

  if (hasProfanityOrSlur(combined)) {
    return {
      ok: false,
      code: "CONTENT_PROFANITY_BLOCKED",
      message:
        "Nội dung chứa ngôn từ thô tục hoặc xúc phạm. Vui lòng giữ giọng văn khách quan, xây dựng.",
    };
  }

  const piiKind = detectDirectPii(combined);
  if (piiKind) {
    return {
      ok: false,
      code: "CONTENT_PII_BLOCKED",
      message:
        "Không được đăng thông tin cá nhân (SĐT, email, CCCD, hoặc liên kết mạng xã hội cá nhân) trong bài đánh giá.",
    };
  }

  const memberNames = input.orgMemberNames ?? [];
  if (memberNames.length > 0) {
    const matchedMember = detectNamedPersonReference(combined, memberNames);
    if (matchedMember) {
      return {
        ok: false,
        code: "CONTENT_MEMBER_DOXXING_BLOCKED",
        message:
          "Vui lòng không nêu tên cá nhân cụ thể trong công ty để bảo vệ quyền riêng tư. Bạn có thể mô tả theo vai trò/phòng ban.",
      };
    }
  }

  return { ok: true };
}

export interface SelfDoxxingWarningInput {
  titlePlain: string;
  prosPlain: string;
  consPlain: string;
  authorName?: string | null;
  authorEmail?: string | null;
}

/**
 * Non-blocking Privacy Shield check warning the author before submission
 * if their draft may accidentally reveal their own identity or exact interview date.
 */
export function checkSelfDoxxingWarnings(input: SelfDoxxingWarningInput): string[] {
  const combined = stripInvisibleCharsAndNfkc(
    `${input.titlePlain}\n${input.prosPlain}\n${input.consPlain}`
  );
  if (!combined.trim()) {
    return [];
  }

  const warnings: string[] = [];

  if (input.authorName?.trim()) {
    const matchedOwnName = detectNamedPersonReference(combined, [input.authorName.trim()]);
    if (matchedOwnName) {
      warnings.push(
        "Nội dung có thể chứa họ tên của chính bạn — hãy xóa bỏ để giữ ẩn danh tuyệt đối."
      );
    }
  }

  if (input.authorEmail?.includes("@")) {
    const rawHandle = input.authorEmail.split("@")[0]?.trim().toLowerCase() ?? "";
    const compactHandle = rawHandle.replace(/[._+-]/g, "");
    const lowerCombined = combined.toLowerCase();
    const matchedRaw =
      rawHandle.length >= 4 &&
      buildUnicodeBoundaryRegex(rawHandle, "iu").test(lowerCombined);
    const matchedCompact =
      compactHandle.length >= 5 &&
      compactHandle !== rawHandle &&
      buildUnicodeBoundaryRegex(compactHandle, "iu").test(lowerCombined);

    if (matchedRaw || matchedCompact) {
      warnings.push(
        "Nội dung có chứa chuỗi giống tên tài khoản email của bạn — cân nhắc lược bỏ để tránh bị nhận diện."
      );
    }
  }

  if (SPECIFIC_DATE_WARNING_REGEX.test(combined)) {
    warnings.push(
      "Nội dung có đề cập ngày/tháng cụ thể (dd/mm) — doanh nghiệp có thể đối chiếu lịch phỏng vấn. Hãy đổi sang mốc thời gian chung (VD: quý trước)."
    );
  }

  return warnings;
}

export interface ValidateEmployerReplyInput {
  replyPlain: string;
  candidateNames?: readonly string[];
  candidateEmails?: readonly string[];
}

export type EmployerReplyGuardResult =
  | { ok: true }
  | {
      ok: false;
      code:
        | "INVALID_REPLY_LENGTH"
        | "REPLY_PROFANITY_BLOCKED"
        | "REPLY_PII_BLOCKED"
        | "REPLY_CANDIDATE_DOXXING_BLOCKED";
      message: string;
    };

/**
 * Hard-blocks official employer replies that leak direct PII or attempt to identify
 * (doxx/retaliate against) a candidate using applicant names or emails of that organization.
 */
export function validateEmployerReplyAntiDoxxing(
  input: ValidateEmployerReplyInput
): EmployerReplyGuardResult {
  const cleanReply = stripInvisibleCharsAndNfkc(input.replyPlain).trim();
  if (cleanReply.length < 10 || cleanReply.length > REVIEW_EMPLOYER_REPLY_MAX_CHARS) {
    return {
      ok: false,
      code: "INVALID_REPLY_LENGTH",
      message: `Phản hồi chính thức cần từ 10 đến ${REVIEW_EMPLOYER_REPLY_MAX_CHARS} ký tự.`,
    };
  }

  if (hasProfanityOrSlur(cleanReply)) {
    return {
      ok: false,
      code: "REPLY_PROFANITY_BLOCKED",
      message: "Phản hồi doanh nghiệp không được chứa ngôn từ công kích hoặc thô tục.",
    };
  }

  if (detectDirectPii(cleanReply)) {
    return {
      ok: false,
      code: "REPLY_PII_BLOCKED",
      message:
        "Phản hồi doanh nghiệp không được chứa SĐT, email, CCCD hoặc liên kết mạng xã hội cá nhân.",
    };
  }

  const candidateEmails = input.candidateEmails ?? [];
  const lowerReply = cleanReply.toLowerCase();
  for (const rawEmail of candidateEmails) {
    const email = rawEmail.trim().toLowerCase();
    if (!email) continue;
    if (lowerReply.includes(email)) {
      return {
        ok: false,
        code: "REPLY_CANDIDATE_DOXXING_BLOCKED",
        message:
          "Phản hồi doanh nghiệp bị chặn vì có dấu hiệu tiết lộ danh tính ứng viên/nhân viên.",
      };
    }
    const handle = email.split("@")[0]?.trim() ?? "";
    if (handle.length >= 5 && buildUnicodeBoundaryRegex(handle, "iu").test(lowerReply)) {
      return {
        ok: false,
        code: "REPLY_CANDIDATE_DOXXING_BLOCKED",
        message:
          "Phản hồi doanh nghiệp bị chặn vì có dấu hiệu tiết lộ danh tính ứng viên/nhân viên.",
      };
    }
  }

  const candidateNames = input.candidateNames ?? [];
  if (candidateNames.length > 0) {
    const matchedCandidate = detectNamedPersonReference(cleanReply, candidateNames);
    if (matchedCandidate) {
      return {
        ok: false,
        code: "REPLY_CANDIDATE_DOXXING_BLOCKED",
        message:
          "Phản hồi doanh nghiệp bị chặn vì có dấu hiệu tiết lộ tên cá nhân ứng viên/nhân viên.",
      };
    }
  }

  return { ok: true };
}
