import { sql } from "drizzle-orm";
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
import { applications } from "./ats";
import { users } from "./auth";
import { jobs } from "./jobs";
import { organizations } from "./workspace";

export const AI_ANALYSIS_TYPES = [
  "jd_cv_fit",
  "screening_summary",
  "interview_kit",
  "jd_linter",
  "scam_moderation",
  "cv_profile_autofill",
  "interview_prep",
  "review_moderation",
] as const;
export type AiAnalysisType = (typeof AI_ANALYSIS_TYPES)[number];

export const REPORT_FEEDBACK_TYPES = [
  "scam_job",
  "spam_company",
  "abuse_message",
  "bug_report",
  "feature_feedback",
  "review_violation",
  "wrong_company_location",
] as const;
export type ReportFeedbackType = (typeof REPORT_FEEDBACK_TYPES)[number];

export const REPORT_FEEDBACK_STATUSES = ["open", "in_review", "resolved", "dismissed"] as const;
export type ReportFeedbackStatus = (typeof REPORT_FEEDBACK_STATUSES)[number];

export const MODERATION_FILTER_CATEGORIES = [
  "fee_deposit",
  "gambling",
  "classic_scam",
  "discrimination",
  "custom_blocked",
] as const;
export type ModerationFilterCategory = (typeof MODERATION_FILTER_CATEGORIES)[number];

export const MODERATION_FILTER_SEVERITIES = ["severe", "mild"] as const;
export type ModerationFilterSeverity = (typeof MODERATION_FILTER_SEVERITIES)[number];

export const USER_SANCTION_SCOPES = ["apply_block", "chat_mute", "job_post_block"] as const;
export type UserSanctionScope = (typeof USER_SANCTION_SCOPES)[number];

export const aiAnalysisCache = pgTable(
  "ai_analysis_cache",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    analysisType: text("analysis_type").$type<AiAnalysisType>().notNull(),
    cacheKey: text("cache_key").notNull().unique(),
    cvSha256: text("cv_sha256"),
    jobId: uuid("job_id").references(() => jobs.id, { onDelete: "cascade" }),
    jobContentHash: text("job_content_hash"),
    applicationId: uuid("application_id").references(() => applications.id, {
      onDelete: "cascade",
    }),
    cvVersionNo: integer("cv_version_no"),
    modelName: text("model_name").notNull(),
    resultJson: jsonb("result_json").$type<Record<string, unknown>>().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_ai_cache_fit_lookup").on(t.cvSha256, t.jobId, t.jobContentHash),
    index("idx_ai_cache_app_lookup").on(t.applicationId, t.cvVersionNo),
    check(
      "chk_ai_analysis_cache_type",
      sql`${t.analysisType} IN ('jd_cv_fit', 'screening_summary', 'interview_kit', 'jd_linter', 'scam_moderation', 'cv_profile_autofill', 'interview_prep', 'review_moderation')`
    ),
  ]
);

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    bodyPlain: text("body_plain").notNull(),
    actionUrl: text("action_url"),
    payloadJson: jsonb("payload_json").$type<Record<string, unknown> | null>(),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_notifications_user_read_created").on(t.userId, t.readAt, t.createdAt)]
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    organizationId: uuid("organization_id").references(() => organizations.id, {
      onDelete: "set null",
    }),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id"),
    ipHash: text("ip_hash"),
    userAgent: text("user_agent"),
    metadataJson: jsonb("metadata_json").$type<Record<string, unknown> | null>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_audit_logs_org_created").on(t.organizationId, t.createdAt),
    index("idx_audit_logs_actor_created").on(t.actorUserId, t.createdAt),
  ]
);

export const reportsFeedbacks = pgTable(
  "reports_feedbacks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    reporterUserId: uuid("reporter_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    reporterEmail: text("reporter_email"),
    type: text("type").$type<ReportFeedbackType>().notNull(),
    targetType: text("target_type"),
    targetId: uuid("target_id"),
    descriptionPlain: text("description_plain").notNull(),
    status: text("status").$type<ReportFeedbackStatus>().notNull().default("open"),
    resolvedByUserId: uuid("resolved_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    resolutionNotePlain: text("resolution_note_plain"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_reports_feedbacks_status_created").on(t.status, t.createdAt),
    check(
      "chk_reports_feedbacks_type",
      sql`${t.type} IN ('scam_job', 'spam_company', 'abuse_message', 'bug_report', 'feature_feedback', 'review_violation', 'wrong_company_location')`
    ),
    check(
      "chk_reports_feedbacks_status",
      sql`${t.status} IN ('open', 'in_review', 'resolved', 'dismissed')`
    ),
  ]
);

export const moderationFilterRules = pgTable(
  "moderation_filter_rules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    term: text("term").notNull(),
    normalizedTerm: text("normalized_term").notNull(),
    category: text("category").$type<ModerationFilterCategory>().notNull(),
    severity: text("severity").$type<ModerationFilterSeverity>().notNull().default("severe"),
    matchUnaccented: boolean("match_unaccented").notNull().default(true),
    reasonTemplate: text("reason_template"),
    isActive: boolean("is_active").notNull().default(true),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedByUserId: uuid("updated_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_moderation_filter_rules_normalized_cat").on(t.normalizedTerm, t.category),
    index("idx_moderation_filter_rules_active")
      .on(t.category, t.severity)
      .where(sql`${t.isActive} = true`),
    check(
      "chk_moderation_filter_rules_category",
      sql`${t.category} IN ('fee_deposit', 'gambling', 'classic_scam', 'discrimination', 'custom_blocked')`
    ),
    check(
      "chk_moderation_filter_rules_severity",
      sql`${t.severity} IN ('severe', 'mild')`
    ),
  ]
);

export const userSanctions = pgTable(
  "user_sanctions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    scope: text("scope").$type<UserSanctionScope>().notNull(),
    reasonPlain: text("reason_plain").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedByUserId: uuid("revoked_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    revokeReasonPlain: text("revoke_reason_plain"),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "chk_user_sanctions_scope",
      sql`${t.scope} IN ('apply_block', 'chat_mute', 'job_post_block')`
    ),
    check(
      "chk_user_sanctions_expires_after_starts",
      sql`${t.expiresAt} IS NULL OR ${t.expiresAt} > ${t.startsAt}`
    ),
    uniqueIndex("uq_user_sanctions_active_user_scope")
      .on(t.userId, t.scope)
      .where(sql`${t.revokedAt} IS NULL`),
    index("idx_user_sanctions_active_lookup")
      .on(t.userId, t.scope, t.expiresAt)
      .where(sql`${t.revokedAt} IS NULL`),
    index("idx_user_sanctions_expires_at")
      .on(t.expiresAt)
      .where(sql`${t.revokedAt} IS NULL AND ${t.expiresAt} IS NOT NULL`),
  ]
);

export const platformSettings = pgTable(
  "platform_settings",
  {
    key: text("key").primaryKey(),
    valueJson: jsonb("value_json").$type<Record<string, unknown>>().notNull(),
    updatedByUserId: uuid("updated_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("chk_platform_settings_key", sql`${t.key} ~ '^[a-z0-9_]{2,64}$'`),
  ]
);
