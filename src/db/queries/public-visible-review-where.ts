import { and, eq, isNotNull, isNull, lte, type SQL } from "drizzle-orm";
import { companyReviews, organizations } from "@/db/schema";

/**
 * Single Source of Truth filter for publicly visible company reviews (v2.8).
 * Queries using this helper MUST join `companyReviews` with `organizations`.
 *
 * Enforces:
 * - `company_reviews.status = 'published'`
 * - `company_reviews.visible_at IS NOT NULL AND company_reviews.visible_at <= now`
 * - `organizations.verification_status = 'verified'`
 * - `organizations.banned_at IS NULL AND organizations.deleted_at IS NULL`
 */
export function publicVisibleReviewWhere(now: Date = new Date()): SQL {
  const predicate = and(
    eq(companyReviews.status, "published"),
    isNotNull(companyReviews.visibleAt),
    lte(companyReviews.visibleAt, now),
    eq(organizations.verificationStatus, "verified"),
    isNull(organizations.bannedAt),
    isNull(organizations.deletedAt)
  );

  if (!predicate) {
    throw new Error("publicVisibleReviewWhere failed to construct SQL predicate");
  }

  return predicate;
}
