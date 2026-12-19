import crypto from "node:crypto";
import type { CompanySize } from "@/db/schema/workspace";
import {
  REVIEW_PUBLISH_BATCH_HOUR_UTC,
  REVIEW_PUBLISH_MAX_DAYS,
  REVIEW_PUBLISH_MIN_DAYS,
  REVIEW_QUARTER_ONLY_THRESHOLD,
} from "@/lib/constants";
import { getServerEnv } from "@/lib/env";

const MS_PER_DAY = 86_400_000;
const HKDF_KEY_LENGTH_BYTES = 32;

export type OrgNullifierScope = "user" | "email" | "proof";

function resolveReviewPepper(pepperOverride?: string): string {
  return pepperOverride ?? getServerEnv().REVIEW_PEPPER_SECRET;
}

function deriveHkdfHex(ikm: string, salt: string, info: string): string {
  const derived = crypto.hkdfSync(
    "sha256",
    Buffer.from(ikm, "utf8"),
    Buffer.from(salt, "utf8"),
    Buffer.from(info, "utf8"),
    HKDF_KEY_LENGTH_BYTES
  );
  return Buffer.from(derived).toString("hex");
}

/**
 * Canonicalizes an email address for anti-Sybil nullifier derivation:
 * - trims and lowercases
 * - folds `googlemail.com` -> `gmail.com`
 * - strips `+tag` suffixes and `.` dots from Gmail local parts
 */
export function canonicalizeEmailForNullifier(rawEmail: string): string {
  const trimmed = rawEmail.trim().toLowerCase();
  const atIndex = trimmed.lastIndexOf("@");
  if (atIndex <= 0 || atIndex === trimmed.length - 1) {
    return trimmed;
  }

  let localPart = trimmed.slice(0, atIndex);
  let domain = trimmed.slice(atIndex + 1);

  if (domain === "googlemail.com") {
    domain = "gmail.com";
  }

  if (domain === "gmail.com") {
    const plusIndex = localPart.indexOf("+");
    if (plusIndex !== -1) {
      localPart = localPart.slice(0, plusIndex);
    }
    localPart = localPart.replace(/\./g, "");
  }

  return `${localPart}@${domain}`;
}

/**
 * Derives an organization-scoped HKDF-SHA256 nullifier hash.
 * Each `(scope, organizationId, subject)` triple is cryptographically domain-separated
 * so nullifiers cannot be correlated across organizations or scopes.
 */
export function deriveOrgScopedNullifier(
  scope: OrgNullifierScope,
  organizationId: string,
  subject: string,
  pepperOverride?: string
): string {
  const normalizedSubject =
    scope === "email" ? canonicalizeEmailForNullifier(subject) : subject.trim();
  const pepper = resolveReviewPepper(pepperOverride);
  return deriveHkdfHex(pepper, organizationId, `vnitjobs:review:${scope}:v1:${normalizedSubject}`);
}

/**
 * Derives the Blind Vault lookup hash enabling an author to view/edit/withdraw/burn
 * their own unburned reviews without storing `user_id` on `company_reviews`.
 */
export function deriveAuthorVaultHash(userId: string, pepperOverride?: string): string {
  const pepper = resolveReviewPepper(pepperOverride);
  return deriveHkdfHex(
    pepper,
    "vnitjobs:review:author_vault:salt:v1",
    `vnitjobs:review:author_vault:v1:${userId.trim()}`
  );
}

/**
 * Derives the domain-separated moderation strike token hash for `reviewer_moderation_tokens`.
 * Unlinkable to `authorVaultHash` or any published review.
 */
export function deriveModerationTokenHash(userId: string, pepperOverride?: string): string {
  const pepper = resolveReviewPepper(pepperOverride);
  return deriveHkdfHex(
    pepper,
    "vnitjobs:review:mod_strike:salt:v1",
    `vnitjobs:review:mod_strike:v1:${userId.trim()}`
  );
}

/**
 * Derives a review-scoped helpful vote nullifier hash to enforce 1 vote per user per review
 * without storing `user_id` in `company_review_helpful_votes`.
 */
export function deriveVoterNullifierHash(
  reviewId: string,
  userId: string,
  pepperOverride?: string
): string {
  const pepper = resolveReviewPepper(pepperOverride);
  return deriveHkdfHex(pepper, reviewId, `vnitjobs:review:vote:v1:${userId.trim()}`);
}

/**
 * Floors a timestamp to `00:00:00.000Z` UTC so `company_reviews.created_at`
 * never leaks sub-day submission timing.
 */
export function floorToUtcDay(date: Date = new Date()): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 0, 0, 0, 0));
}

/**
 * Floors a timestamp to `HH:00:00.000Z` UTC for coarse `editable_until` grace windows.
 */
export function floorToUtcHour(date: Date = new Date()): Date {
  return new Date(
    Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate(),
      date.getUTCHours(),
      0,
      0,
      0
    )
  );
}

/**
 * Computes the quantized batch publication timestamp:
 * the next `02:00:00.000Z` UTC (`09:00` ICT) strictly after `now + days`
 * where `days` is uniformly sampled from `[2, 5]` (or clamped `randomDaysOverride`).
 * Guarantees `visibleAt > floorToUtcHour(now + 24h)` by at least 24 hours.
 */
export function computeQuantizedVisibleAt(
  now: Date = new Date(),
  randomDaysOverride?: number
): Date {
  const days =
    randomDaysOverride !== undefined
      ? Math.max(REVIEW_PUBLISH_MIN_DAYS, Math.min(REVIEW_PUBLISH_MAX_DAYS, Math.trunc(randomDaysOverride)))
      : crypto.randomInt(REVIEW_PUBLISH_MIN_DAYS, REVIEW_PUBLISH_MAX_DAYS + 1);

  const targetMs = now.getTime() + days * MS_PER_DAY;
  const target = new Date(targetMs);

  let candidate = new Date(
    Date.UTC(
      target.getUTCFullYear(),
      target.getUTCMonth(),
      target.getUTCDate(),
      REVIEW_PUBLISH_BATCH_HOUR_UTC,
      0,
      0,
      0
    )
  );

  if (candidate.getTime() <= targetMs) {
    candidate = new Date(candidate.getTime() + MS_PER_DAY);
  }

  return candidate;
}

/**
 * Formats a coarse Vietnamese display period label (k-anonymity):
 * - Small companies (`1_49`) or fewer than `REVIEW_QUARTER_ONLY_THRESHOLD` (10) visible reviews: `"Quý Q/YYYY"`
 * - Otherwise: `"Tháng M/YYYY"`
 */
export function formatReviewDisplayPeriod(
  visibleAt: Date | string,
  companySize: CompanySize | string | null | undefined,
  visibleCount: number
): string {
  const date = typeof visibleAt === "string" ? new Date(visibleAt) : visibleAt;
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const quarter = Math.floor((month - 1) / 3) + 1;

  if (companySize === "1_49" || visibleCount < REVIEW_QUARTER_ONLY_THRESHOLD) {
    return `Quý ${quarter}/${year}`;
  }

  return `Tháng ${month}/${year}`;
}
