import { type SQL, sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./auth";
import { organizations } from "./workspace";

export const REVIEW_PROOF_TIERS = [
  "verified_employee",
  "verified_interviewee",
  "community_declared",
] as const;
export type ReviewProofTier = (typeof REVIEW_PROOF_TIERS)[number];

export const REVIEW_TRACKS = ["workplace", "interview"] as const;
export type ReviewTrack = (typeof REVIEW_TRACKS)[number];

export const REVIEW_STATUSES = [
  "pending_moderation",
  "published",
  "rejected",
  "hidden",
  "withdrawn",
  "retracted_by_author",
] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

/**
 * Blind Vault company reviews table (v2.8).
 * Invariant: ZERO author foreign keys to `users`, `jobs`, or `applications`.
 * `moderatedByUserId` and `employerReplyByUserId` reference admin/employer actors ONLY.
 */
export const companyReviews = pgTable(
  "company_reviews",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    proofTier: text("proof_tier").$type<ReviewProofTier>().notNull(),
    reviewTrack: text("review_track").$type<ReviewTrack>().notNull(),
    status: text("status").$type<ReviewStatus>().notNull().default("pending_moderation"),
    overallRating: integer("overall_rating").notNull(),
    isRecommended: boolean("is_recommended").notNull(),

    // 5 workplace sub-ratings (strictly for verified_employee / community_declared)
    ratingSalary: integer("rating_salary"),
    ratingTraining: integer("rating_training"),
    ratingManagement: integer("rating_management"),
    ratingCulture: integer("rating_culture"),
    ratingWorkspace: integer("rating_workspace"),

    // 3 interview sub-ratings (strictly for verified_interviewee)
    ratingJdAccuracy: integer("rating_jd_accuracy"),
    ratingInterviewerRespect: integer("rating_interviewer_respect"),
    ratingProcessTransparency: integer("rating_process_transparency"),

    titlePlain: text("title_plain").notNull(),
    prosPlain: text("pros_plain").notNull(),
    consPlain: text("cons_plain").notNull(),
    normBodyTrgm: text("norm_body_trgm").generatedAlwaysAs(
      (): SQL =>
        sql`public.f_unaccent_vn(coalesce(title_plain, '') || ' ' || coalesce(pros_plain, '') || ' ' || coalesce(cons_plain, ''))`
    ),

    // Domain-separated HKDF-SHA256 Blind Vault & Anti-Sybil hashes
    userNullifierHash: text("user_nullifier_hash").notNull(),
    emailNullifierHash: text("email_nullifier_hash").notNull(),
    proofNullifierHash: text("proof_nullifier_hash"),
    authorVaultHash: text("author_vault_hash"),
    abuseEscrowTokenHash: text("abuse_escrow_token_hash"),

    riskFlags: text("risk_flags")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    moderationSummaryJson: jsonb("moderation_summary_json").$type<Record<string, unknown> | null>(),
    moderationNotePlain: text("moderation_note_plain"),
    moderatedByUserId: uuid("moderated_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    moderatedAt: timestamp("moderated_at", { withTimezone: true }),

    employerReplyPlain: text("employer_reply_plain"),
    employerReplyByUserId: uuid("employer_reply_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    employerRepliedAt: timestamp("employer_replied_at", { withTimezone: true }),

    helpfulCount: integer("helpful_count").notNull().default(0),

    editableUntil: timestamp("editable_until", { withTimezone: true }),
    visibleAt: timestamp("visible_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .default(sql`date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .default(sql`date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`),
  },
  (t) => [
    check(
      "chk_company_reviews_proof_tier",
      sql`${t.proofTier} IN ('verified_employee', 'verified_interviewee', 'community_declared')`
    ),
    check("chk_company_reviews_track", sql`${t.reviewTrack} IN ('workplace', 'interview')`),
    check(
      "chk_company_reviews_status",
      sql`${t.status} IN ('pending_moderation', 'published', 'rejected', 'hidden', 'withdrawn', 'retracted_by_author')`
    ),
    check("chk_company_reviews_overall_rating", sql`${t.overallRating} BETWEEN 1 AND 5`),
    check("chk_company_reviews_helpful_count_gte_0", sql`${t.helpfulCount} >= 0`),
    // Explicit IS NOT NULL guards avoid PostgreSQL three-valued NULL-passes-CHECK pitfall inside OR branches
    check(
      "chk_company_reviews_track_ratings",
      sql`(
        ${t.proofTier} = 'verified_interviewee'
        AND ${t.reviewTrack} = 'interview'
        AND ${t.ratingSalary} IS NULL
        AND ${t.ratingTraining} IS NULL
        AND ${t.ratingManagement} IS NULL
        AND ${t.ratingCulture} IS NULL
        AND ${t.ratingWorkspace} IS NULL
        AND ${t.ratingJdAccuracy} IS NOT NULL AND ${t.ratingJdAccuracy} BETWEEN 1 AND 5
        AND ${t.ratingInterviewerRespect} IS NOT NULL AND ${t.ratingInterviewerRespect} BETWEEN 1 AND 5
        AND ${t.ratingProcessTransparency} IS NOT NULL AND ${t.ratingProcessTransparency} BETWEEN 1 AND 5
      ) OR (
        ${t.proofTier} IN ('verified_employee', 'community_declared')
        AND ${t.reviewTrack} = 'workplace'
        AND ${t.ratingSalary} IS NOT NULL AND ${t.ratingSalary} BETWEEN 1 AND 5
        AND ${t.ratingTraining} IS NOT NULL AND ${t.ratingTraining} BETWEEN 1 AND 5
        AND ${t.ratingManagement} IS NOT NULL AND ${t.ratingManagement} BETWEEN 1 AND 5
        AND ${t.ratingCulture} IS NOT NULL AND ${t.ratingCulture} BETWEEN 1 AND 5
        AND ${t.ratingWorkspace} IS NOT NULL AND ${t.ratingWorkspace} BETWEEN 1 AND 5
        AND ${t.ratingJdAccuracy} IS NULL
        AND ${t.ratingInterviewerRespect} IS NULL
        AND ${t.ratingProcessTransparency} IS NULL
      )`
    ),
    check(
      "chk_company_reviews_no_escrow_when_published",
      sql`${t.status} <> 'published' OR ${t.abuseEscrowTokenHash} IS NULL`
    ),
    check(
      "chk_company_reviews_coarse_created_at",
      sql`EXTRACT(HOUR FROM ${t.createdAt} AT TIME ZONE 'UTC') = 0 AND EXTRACT(MINUTE FROM ${t.createdAt} AT TIME ZONE 'UTC') = 0 AND EXTRACT(SECOND FROM ${t.createdAt} AT TIME ZONE 'UTC') = 0`
    ),
    uniqueIndex("uq_company_reviews_org_user_nullifier")
      .on(t.organizationId, t.userNullifierHash)
      .where(sql`${t.status} <> 'withdrawn'`),
    uniqueIndex("uq_company_reviews_org_email_nullifier")
      .on(t.organizationId, t.emailNullifierHash)
      .where(sql`${t.status} <> 'withdrawn'`),
    uniqueIndex("uq_company_reviews_org_proof_nullifier")
      .on(t.organizationId, t.proofNullifierHash)
      .where(sql`${t.status} <> 'withdrawn' AND ${t.proofNullifierHash} IS NOT NULL`),
    index("idx_company_reviews_org_status_visible").on(
      t.organizationId,
      t.status,
      t.visibleAt.desc()
    ),
    index("idx_company_reviews_status_created").on(t.status, t.createdAt.desc()),
    index("idx_company_reviews_org_created").on(t.organizationId, t.createdAt.desc()),
    index("idx_company_reviews_author_vault")
      .on(t.authorVaultHash)
      .where(sql`${t.authorVaultHash} IS NOT NULL`),
  ]
);

export const companyReviewHelpfulVotes = pgTable(
  "company_review_helpful_votes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    reviewId: uuid("review_id")
      .notNull()
      .references(() => companyReviews.id, { onDelete: "cascade" }),
    voterNullifierHash: text("voter_nullifier_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .default(sql`date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`),
  },
  (t) => [
    uniqueIndex("uq_company_review_helpful_votes_review_voter").on(
      t.reviewId,
      t.voterNullifierHash
    ),
    check(
      "chk_company_review_helpful_votes_coarse_created_at",
      sql`EXTRACT(HOUR FROM ${t.createdAt} AT TIME ZONE 'UTC') = 0 AND EXTRACT(MINUTE FROM ${t.createdAt} AT TIME ZONE 'UTC') = 0 AND EXTRACT(SECOND FROM ${t.createdAt} AT TIME ZONE 'UTC') = 0`
    ),
  ]
);

export const reviewerModerationTokens = pgTable(
  "reviewer_moderation_tokens",
  {
    tokenHash: text("token_hash").primaryKey(),
    strikeCount: integer("strike_count").notNull().default(0),
    cooldownUntil: timestamp("cooldown_until", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("chk_reviewer_moderation_tokens_strike_gte_0", sql`${t.strikeCount} >= 0`)]
);
