import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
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
