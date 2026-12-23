import { type SQL, sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./auth";
import { organizations } from "./workspace";

export const tsvector = customType<{ data: string }>({
  dataType() {
    return "tsvector";
  },
});

export const SKILL_CATEGORIES = [
  "language",
  "framework",
  "database",
  "cloud_devops",
  "ai_data",
  "mobile",
  "qa",
  "architecture",
  "other",
] as const;
export type SkillCategory = (typeof SKILL_CATEGORIES)[number];

export const JOB_LEVELS = [
  "intern",
  "fresher",
  "junior",
  "middle",
  "senior",
  "lead",
  "manager",
] as const;
export type JobLevel = (typeof JOB_LEVELS)[number];

export const WORKING_FORMS = ["onsite", "hybrid", "remote"] as const;
export type WorkingForm = (typeof WORKING_FORMS)[number];

export const SALARY_CURRENCIES = ["VND", "USD"] as const;
export type SalaryCurrency = (typeof SALARY_CURRENCIES)[number];

export const SALARY_TYPES = ["gross", "net"] as const;
export type SalaryType = (typeof SALARY_TYPES)[number];

export const JOB_STATUSES = [
  "draft",
  "pending_moderation",
  "published",
  "paused",
  "closed_filled",
  "closed_expired",
  "closed_manual",
  "rejected_moderation",
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const JOB_SKILL_REQUIREMENT_TYPES = ["must_have", "nice_to_have"] as const;
export type JobSkillRequirementType = (typeof JOB_SKILL_REQUIREMENT_TYPES)[number];

export const SCREENING_ANSWER_TYPES = [
  "yes_no",
  "single_choice",
  "short_text",
  "number",
] as const;
export type ScreeningAnswerType = (typeof SCREENING_ANSWER_TYPES)[number];

export const PIPELINE_STAGE_TYPES = [
  "applied",
  "screening",
  "interview",
  "offer",
  "hired",
  "rejected",
  "withdrawn",
] as const;
export type PipelineStageType = (typeof PIPELINE_STAGE_TYPES)[number];

export const JOB_COLLABORATOR_ROLES = [
  "hiring_manager",
  "interviewer",
  "lead_recruiter",
] as const;
export type JobCollaboratorRole = (typeof JOB_COLLABORATOR_ROLES)[number];

export const skills = pgTable(
  "skills",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    canonicalSlug: text("canonical_slug").notNull().unique(),
    category: text("category").$type<SkillCategory>().notNull().default("other"),
    aliases: text("aliases")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    isFeaturedSeo: boolean("is_featured_seo").notNull().default(false),
    jobsCountCached: integer("jobs_count_cached").notNull().default(0),
  },
  (t) => [
    index("idx_skills_category").on(t.category),
    check(
      "chk_skills_category",
      sql`${t.category} IN ('language', 'framework', 'database', 'cloud_devops', 'ai_data', 'mobile', 'qa', 'architecture', 'other')`
    ),
  ]
);

export const jobs = pgTable(
  "jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    slug: text("slug").notNull().unique(),
    level: text("level").$type<JobLevel>().notNull(),
    workingForm: text("working_form").$type<WorkingForm>().notNull(),
    citySlug: text("city_slug").notNull(),
    address: text("address"),
    salaryCurrency: text("salary_currency").$type<SalaryCurrency>().notNull().default("VND"),
    salaryType: text("salary_type").$type<SalaryType>().notNull().default("gross"),
    salaryMin: bigint("salary_min", { mode: "number" }),
    salaryMax: bigint("salary_max", { mode: "number" }),
    isNegotiable: boolean("is_negotiable").notNull().default(false),
    salaryMinVndGrossEquiv: bigint("salary_min_vnd_gross_equiv", { mode: "number" }),
    salaryMaxVndGrossEquiv: bigint("salary_max_vnd_gross_equiv", { mode: "number" }),
    benefits: text("benefits")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    descriptionHtml: text("description_html").notNull(),
    headcount: integer("headcount").notNull().default(1),
    hiredCount: integer("hired_count").notNull().default(0),
    status: text("status").$type<JobStatus>().notNull().default("draft"),
    pausedByEmployer: boolean("paused_by_employer").notNull().default(false),
    pausedAt: timestamp("paused_at", { withTimezone: true }),
    moderationReason: text("moderation_reason"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    firstPublishedAt: timestamp("first_published_at", { withTimezone: true }),
    deadlineAt: timestamp("deadline_at", { withTimezone: true }),
    viewsCount: integer("views_count").notNull().default(0),
    contentHash: text("content_hash"),
    searchTextNorm: text("search_text_norm").generatedAlwaysAs(
      (): SQL =>
        sql`public.f_unaccent_vn(coalesce(title, '') || ' ' || coalesce(city_slug, '') || ' ' || coalesce(address, ''))`
    ),
    searchVector: tsvector("search_vector").generatedAlwaysAs(
      (): SQL =>
        sql`to_tsvector('simple', public.f_unaccent_vn(coalesce(title, '') || ' ' || coalesce(city_slug, '') || ' ' || coalesce(address, '')))`
    ),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("chk_jobs_headcount_gte_1", sql`${t.headcount} >= 1`),
    check("chk_jobs_hired_count_gte_0", sql`${t.hiredCount} >= 0`),
    check(
      "chk_jobs_status",
      sql`${t.status} IN ('draft', 'pending_moderation', 'published', 'paused', 'closed_filled', 'closed_expired', 'closed_manual', 'rejected_moderation')`
    ),
    index("idx_jobs_active_filter")
      .on(t.status, t.workingForm, t.citySlug, t.level, t.publishedAt.desc())
      .where(sql`${t.deletedAt} IS NULL`),
    index("idx_jobs_published_salary")
      .on(t.salaryMaxVndGrossEquiv.desc())
      .where(sql`${t.status} = 'published'`),
    index("idx_jobs_org_first_published").on(t.organizationId, t.firstPublishedAt.desc()),
  ]
);

export const jobSkills = pgTable(
  "job_skills",
  {
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    skillId: uuid("skill_id")
      .notNull()
      .references(() => skills.id, { onDelete: "cascade" }),
    requirementType: text("requirement_type")
      .$type<JobSkillRequirementType>()
      .notNull()
      .default("must_have"),
  },
  (t) => [
    primaryKey({ columns: [t.jobId, t.skillId] }),
    index("idx_job_skills_skill_req_job").on(t.skillId, t.requirementType, t.jobId),
    check(
      "chk_job_skills_requirement_type",
      sql`${t.requirementType} IN ('must_have', 'nice_to_have')`
    ),
  ]
);

export const jobScreeningQuestions = pgTable(
  "job_screening_questions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(0),
    questionText: text("question_text").notNull(),
    answerType: text("answer_type").$type<ScreeningAnswerType>().notNull(),
    optionsJson: jsonb("options_json").$type<string[] | null>(),
    isRequired: boolean("is_required").notNull().default(true),
    isKnockout: boolean("is_knockout").notNull().default(false),
    knockoutExpectedAnswer: text("knockout_expected_answer"),
  },
  (t) => [
    index("idx_job_screening_questions_job_sort").on(t.jobId, t.sortOrder),
    check(
      "chk_job_screening_questions_answer_type",
      sql`${t.answerType} IN ('yes_no', 'single_choice', 'short_text', 'number')`
    ),
  ]
);

export const jobPipelineStages = pgTable(
  "job_pipeline_stages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    stageType: text("stage_type").$type<PipelineStageType>().notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    isSystemLocked: boolean("is_system_locked").notNull().default(false),
  },
  (t) => [
    index("idx_job_pipeline_stages_job_sort").on(t.jobId, t.sortOrder),
    check(
      "chk_job_pipeline_stages_stage_type",
      sql`${t.stageType} IN ('applied', 'screening', 'interview', 'offer', 'hired', 'rejected', 'withdrawn')`
    ),
  ]
);

export const jobCollaborators = pgTable(
  "job_collaborators",
  {
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").$type<JobCollaboratorRole>().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.jobId, t.userId] }),
    index("idx_job_collaborators_user_id").on(t.userId),
    check(
      "chk_job_collaborators_role",
      sql`${t.role} IN ('hiring_manager', 'interviewer', 'lead_recruiter')`
    ),
  ]
);

export const jobDailyStats = pgTable(
  "job_daily_stats",
  {
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    statDate: date("stat_date", { mode: "string" }).notNull(),
    views: integer("views").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.jobId, t.statDate] }),
    index("idx_job_daily_stats_stat_date").on(t.statDate.desc()),
    check("chk_job_daily_stats_views_gte_0", sql`${t.views} >= 0`),
  ]
);
