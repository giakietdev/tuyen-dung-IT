import { cache } from "react";
import { and, asc, desc, eq, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { activeJobWhere } from "@/db/queries/active-job-where";
import {
  companyTrustMetrics,
  jobScreeningQuestions,
  jobSkills,
  jobs,
  organizations,
  skills,
  type CompanyModel,
  type CompanySize,
  type JobLevel,
  type JobSkillRequirementType,
  type JobStatus,
  type OrgVerificationStatus,
  type SalaryCurrency,
  type SalaryType,
  type ScreeningAnswerType,
  type SkillCategory,
  type WorkingForm,
} from "@/db/schema";
import {
  normalizeJobSearchFilters,
  type JobSearchFilters,
} from "@/features/jobs/schemas";

const PUBLIC_JOB_DETAIL_STATUSES: readonly JobStatus[] = [
  "published",
  "paused",
  "closed_filled",
  "closed_expired",
  "closed_manual",
];

export interface PublicJobSkill {
  id: string;
  name: string;
  canonicalSlug: string;
  category: SkillCategory;
  requirementType: JobSkillRequirementType;
}

export interface PublicCompanyTrustSummary {
  totalApps90d: number;
  respondedApps14d90d: number;
  responseRate90d: number | null;
  medianResponseHours90d: number | null;
  sampleQualified: boolean;
  computedAt: Date | null;
}

export interface PublicJobOrganizationSummary {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  citySlug: string | null;
  companyModel: CompanyModel | null;
  companySize: CompanySize | null;
  verificationStatus: OrgVerificationStatus;
  hasVerifiedDomain: boolean;
  verifiedEmailDomains: string[];
  trustMetrics: PublicCompanyTrustSummary | null;
}

export interface PublicJobCardItem {
  id: string;
  slug: string;
  title: string;
  level: JobLevel;
  workingForm: WorkingForm;
  citySlug: string;
  address: string | null;
  salaryCurrency: SalaryCurrency;
  salaryType: SalaryType;
  salaryMin: number | null;
  salaryMax: number | null;
  isNegotiable: boolean;
  salaryMinVndGrossEquiv: number | null;
  salaryMaxVndGrossEquiv: number | null;
  benefits: string[];
  headcount: number;
  hiredCount: number;
  status: JobStatus;
  publishedAt: Date | null;
  deadlineAt: Date | null;
  organization: PublicJobOrganizationSummary;
  skills: PublicJobSkill[];
}

export interface PublicJobScreeningQuestion {
  id: string;
  sortOrder: number;
  questionText: string;
  answerType: ScreeningAnswerType;
  optionsJson: string[] | null;
  isRequired: boolean;
  isKnockout: boolean;
}

export interface PublicJobDetail extends PublicJobCardItem {
  descriptionHtml: string;
  viewsCount: number;
  createdAt: Date;
  updatedAt: Date;
  isAcceptingApplications: boolean;
  organization: PublicJobOrganizationSummary & {
    websiteUrl: string | null;
    address: string | null;
    googleMapsUrl: string | null;
    workingTime: string | null;
    overtimePolicy: string | null;
    descriptionHtml: string | null;
  };
  screeningQuestions: PublicJobScreeningQuestion[];
}

export interface SearchPublicJobsResult {
  items: PublicJobCardItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  appliedFilters: JobSearchFilters;
}

export interface HomepageStats {
  activeJobsCount: number;
  verifiedOrgsCount: number;
  medianResponseHours: number | null;
  avgResponseRate: number | null;
}

export interface SkillWithActiveCount {
  id: string;
  name: string;
  canonicalSlug: string;
  category: SkillCategory;
  isFeaturedSeo: boolean;
  activeJobsCount: number;
}

export interface PublicSkillRecord {
  id: string;
  name: string;
  canonicalSlug: string;
  category: SkillCategory;
  aliases: string[];
}

/**
 * Escapes PostgreSQL LIKE/ILIKE wildcard characters (`\`, `%`, `_`) so user input
 * cannot trigger wildcard expansion when paired with `ESCAPE '\'`.
 */
export function escapeLikePattern(raw: string): string {
  return raw.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

function parseNumericOrNull(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) ? num : null;
}

export function mapTrustMetricsSummary(row: {
  trustTotalApps90d: number | null;
  trustRespondedApps14d90d: number | null;
  trustResponseRate90d: string | null;
  trustMedianResponseHours90d: string | null;
  trustSampleQualified: boolean | null;
  trustComputedAt: Date | null;
}): PublicCompanyTrustSummary | null {
  if (row.trustTotalApps90d === null && row.trustSampleQualified === null) {
    return null;
  }
  return {
    totalApps90d: row.trustTotalApps90d ?? 0,
    respondedApps14d90d: row.trustRespondedApps14d90d ?? 0,
    responseRate90d: parseNumericOrNull(row.trustResponseRate90d),
    medianResponseHours90d: parseNumericOrNull(row.trustMedianResponseHours90d),
    sampleQualified: Boolean(row.trustSampleQualified),
    computedAt: row.trustComputedAt,
  };
}

function buildTextSearchPredicate(rawQuery: string): SQL {
  const escaped = escapeLikePattern(rawQuery);
  const ilikeExpr = sql`('%' || public.f_unaccent_vn(${escaped}) || '%')`;

  return sql`(
    ${jobs.searchVector} @@ plainto_tsquery('simple', public.f_unaccent_vn(${rawQuery}))
    OR word_similarity(public.f_unaccent_vn(${rawQuery}), ${jobs.searchTextNorm}) >= 0.4
    OR ${jobs.searchTextNorm} ILIKE ${ilikeExpr} ESCAPE '\\'
    OR public.f_unaccent_vn(${organizations.name}) ILIKE ${ilikeExpr} ESCAPE '\\'
    OR EXISTS (
      SELECT 1
      FROM ${jobSkills} AS js
      INNER JOIN ${skills} AS s ON s.id = js.skill_id
      WHERE js.job_id = ${jobs.id}
        AND (
          public.f_unaccent_vn(s.name) ILIKE ${ilikeExpr} ESCAPE '\\'
          OR s.canonical_slug ILIKE ${ilikeExpr} ESCAPE '\\'
          OR word_similarity(public.f_unaccent_vn(${rawQuery}), public.f_unaccent_vn(s.name)) >= 0.45
          OR EXISTS (
            SELECT 1
            FROM unnest(s.aliases) AS alias_val
            WHERE public.f_unaccent_vn(alias_val) = public.f_unaccent_vn(${rawQuery})
              OR public.f_unaccent_vn(alias_val) ILIKE ${ilikeExpr} ESCAPE '\\'
              OR word_similarity(public.f_unaccent_vn(${rawQuery}), public.f_unaccent_vn(alias_val)) >= 0.45
          )
        )
    )
  )`;
}

function buildSearchWhereConditions(filters: JobSearchFilters, now: Date): SQL {
  const conditions: SQL[] = [activeJobWhere(now)];

  if (filters.q.length > 0) {
    conditions.push(buildTextSearchPredicate(filters.q));
  }

  // Strict AND intersection across requested skill slugs (canonical slug or alias, case-insensitive)
  for (const skillSlug of filters.skills) {
    conditions.push(sql`EXISTS (
      SELECT 1
      FROM ${jobSkills} AS js
      INNER JOIN ${skills} AS s ON s.id = js.skill_id
      WHERE js.job_id = ${jobs.id}
        AND (
          lower(s.canonical_slug) = lower(${skillSlug})
          OR EXISTS (
            SELECT 1
            FROM unnest(s.aliases) AS alias_val
            WHERE lower(alias_val) = lower(${skillSlug})
          )
        )
    )`);
  }

  if (filters.level.length > 0) {
    conditions.push(inArray(jobs.level, filters.level));
  }

  if (filters.workingForm.length > 0) {
    conditions.push(inArray(jobs.workingForm, filters.workingForm));
  }

  if (filters.city !== null) {
    conditions.push(eq(jobs.citySlug, filters.city));
  }

  // Range overlap on normalized VND Gross equivalent salary
  if (filters.salaryMinVnd !== null) {
    conditions.push(
      sql`COALESCE(${jobs.salaryMaxVndGrossEquiv}, ${jobs.salaryMinVndGrossEquiv}) >= ${filters.salaryMinVnd}`
    );
  }

  if (filters.salaryMaxVnd !== null) {
    conditions.push(
      sql`COALESCE(${jobs.salaryMinVndGrossEquiv}, ${jobs.salaryMaxVndGrossEquiv}) <= ${filters.salaryMaxVnd}`
    );
  }

  if (filters.verifiedDomainOnly) {
    conditions.push(sql`cardinality(${organizations.verifiedEmailDomains}) > 0`);
  }

  if (filters.companySlug !== null) {
    conditions.push(eq(organizations.slug, filters.companySlug));
  }

  const combined = and(...conditions);
  if (!combined) {
    throw new Error("Failed to build public job search predicate");
  }
  return combined;
}

function buildSearchOrderBy(filters: JobSearchFilters): SQL[] {
  if (filters.sort === "salary_desc") {
    return [
      sql`COALESCE(${jobs.salaryMaxVndGrossEquiv}, ${jobs.salaryMinVndGrossEquiv}) DESC NULLS LAST`,
      sql`${jobs.publishedAt} DESC NULLS LAST`,
      desc(jobs.createdAt),
    ];
  }

  if (filters.sort === "relevance" && filters.q.length > 0) {
    return [
      sql`(
        ts_rank(${jobs.searchVector}, plainto_tsquery('simple', public.f_unaccent_vn(${filters.q}))) * 2.0
        + word_similarity(public.f_unaccent_vn(${filters.q}), ${jobs.searchTextNorm})
      ) DESC`,
      sql`${jobs.publishedAt} DESC NULLS LAST`,
      desc(jobs.createdAt),
    ];
  }

  return [sql`${jobs.publishedAt} DESC NULLS LAST`, desc(jobs.createdAt)];
}

async function loadSkillsByJobIds(jobIds: string[]): Promise<Map<string, PublicJobSkill[]>> {
  const result = new Map<string, PublicJobSkill[]>();
  if (jobIds.length === 0) {
    return result;
  }

  const rows = await db
    .select({
      jobId: jobSkills.jobId,
      requirementType: jobSkills.requirementType,
      skillId: skills.id,
      name: skills.name,
      canonicalSlug: skills.canonicalSlug,
      category: skills.category,
    })
    .from(jobSkills)
    .innerJoin(skills, eq(jobSkills.skillId, skills.id))
    .where(inArray(jobSkills.jobId, jobIds))
    .orderBy(
      sql`CASE WHEN ${jobSkills.requirementType} = 'must_have' THEN 0 ELSE 1 END ASC`,
      asc(skills.name)
    );

  for (const row of rows) {
    const list = result.get(row.jobId) ?? [];
    list.push({
      id: row.skillId,
      name: row.name,
      canonicalSlug: row.canonicalSlug,
      category: row.category,
      requirementType: row.requirementType,
    });
    result.set(row.jobId, list);
  }

  return result;
}

const jobCardSelectFields = {
  id: jobs.id,
  slug: jobs.slug,
  title: jobs.title,
  level: jobs.level,
  workingForm: jobs.workingForm,
  citySlug: jobs.citySlug,
  address: jobs.address,
  salaryCurrency: jobs.salaryCurrency,
  salaryType: jobs.salaryType,
  salaryMin: jobs.salaryMin,
  salaryMax: jobs.salaryMax,
  isNegotiable: jobs.isNegotiable,
  salaryMinVndGrossEquiv: jobs.salaryMinVndGrossEquiv,
  salaryMaxVndGrossEquiv: jobs.salaryMaxVndGrossEquiv,
  benefits: jobs.benefits,
  headcount: jobs.headcount,
  hiredCount: jobs.hiredCount,
  status: jobs.status,
  publishedAt: jobs.publishedAt,
  deadlineAt: jobs.deadlineAt,
  orgId: organizations.id,
  orgName: organizations.name,
  orgSlug: organizations.slug,
  orgLogoUrl: organizations.logoUrl,
  orgCitySlug: organizations.citySlug,
  orgCompanyModel: organizations.companyModel,
  orgCompanySize: organizations.companySize,
  orgVerificationStatus: organizations.verificationStatus,
  orgVerifiedEmailDomains: organizations.verifiedEmailDomains,
  trustTotalApps90d: companyTrustMetrics.totalApps90d,
  trustRespondedApps14d90d: companyTrustMetrics.respondedApps14d90d,
  trustResponseRate90d: companyTrustMetrics.responseRate90d,
  trustMedianResponseHours90d: companyTrustMetrics.medianResponseHours90d,
  trustSampleQualified: companyTrustMetrics.sampleQualified,
  trustComputedAt: companyTrustMetrics.computedAt,
};

type JobCardQueryRow = {
  id: string;
  slug: string;
  title: string;
  level: JobLevel;
  workingForm: WorkingForm;
  citySlug: string;
  address: string | null;
  salaryCurrency: SalaryCurrency;
  salaryType: SalaryType;
  salaryMin: number | null;
  salaryMax: number | null;
  isNegotiable: boolean;
  salaryMinVndGrossEquiv: number | null;
  salaryMaxVndGrossEquiv: number | null;
  benefits: string[];
  headcount: number;
  hiredCount: number;
  status: JobStatus;
  publishedAt: Date | null;
  deadlineAt: Date | null;
  orgId: string;
  orgName: string;
  orgSlug: string;
  orgLogoUrl: string | null;
  orgCitySlug: string | null;
  orgCompanyModel: CompanyModel | null;
  orgCompanySize: CompanySize | null;
  orgVerificationStatus: OrgVerificationStatus;
  orgVerifiedEmailDomains: string[];
  trustTotalApps90d: number | null;
  trustRespondedApps14d90d: number | null;
  trustResponseRate90d: string | null;
  trustMedianResponseHours90d: string | null;
  trustSampleQualified: boolean | null;
  trustComputedAt: Date | null;
};

function mapRowToPublicJobCard(
  row: JobCardQueryRow,
  skillsMap: Map<string, PublicJobSkill[]>
): PublicJobCardItem {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    level: row.level,
    workingForm: row.workingForm,
    citySlug: row.citySlug,
    address: row.address,
    salaryCurrency: row.salaryCurrency,
    salaryType: row.salaryType,
    salaryMin: row.salaryMin,
    salaryMax: row.salaryMax,
    isNegotiable: row.isNegotiable,
    salaryMinVndGrossEquiv: row.salaryMinVndGrossEquiv,
    salaryMaxVndGrossEquiv: row.salaryMaxVndGrossEquiv,
    benefits: row.benefits ?? [],
    headcount: row.headcount,
    hiredCount: row.hiredCount,
    status: row.status,
    publishedAt: row.publishedAt,
    deadlineAt: row.deadlineAt,
    organization: {
      id: row.orgId,
      name: row.orgName,
      slug: row.orgSlug,
      logoUrl: row.orgLogoUrl,
      citySlug: row.orgCitySlug,
      companyModel: row.orgCompanyModel,
      companySize: row.orgCompanySize,
      verificationStatus: row.orgVerificationStatus,
      hasVerifiedDomain: (row.orgVerifiedEmailDomains?.length ?? 0) > 0,
      verifiedEmailDomains: row.orgVerifiedEmailDomains ?? [],
      trustMetrics: mapTrustMetricsSummary(row),
    },
    skills: skillsMap.get(row.id) ?? [],
  };
}

/**
 * Searches active public IT jobs using Vietnamese FTS (`f_unaccent_vn`), `pg_trgm`
 * typo tolerance, skill alias matching, and multi-dimensional filters.
 * Strictly enforces `activeJobWhere(now)` on `jobs INNER JOIN organizations`.
 */
export async function searchPublicJobs(
  rawFilters: Partial<JobSearchFilters> = {},
  now: Date = new Date()
): Promise<SearchPublicJobsResult> {
  const filters = normalizeJobSearchFilters(rawFilters);
  const whereClause = buildSearchWhereConditions(filters, now);
  const orderByClauses = buildSearchOrderBy(filters);
  const offset = (filters.page - 1) * filters.pageSize;

  const [countRow] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(jobs)
    .innerJoin(organizations, eq(jobs.organizationId, organizations.id))
    .where(whereClause);

  const total = countRow?.total ?? 0;
  const totalPages = total === 0 ? 0 : Math.ceil(total / filters.pageSize);

  if (total === 0 || offset >= total) {
    return {
      items: [],
      total,
      page: filters.page,
      pageSize: filters.pageSize,
      totalPages,
      appliedFilters: filters,
    };
  }

  const rows = await db
    .select(jobCardSelectFields)
    .from(jobs)
    .innerJoin(organizations, eq(jobs.organizationId, organizations.id))
    .leftJoin(
      companyTrustMetrics,
      eq(companyTrustMetrics.organizationId, organizations.id)
    )
    .where(whereClause)
    .orderBy(...orderByClauses)
    .limit(filters.pageSize)
    .offset(offset);

  const skillsMap = await loadSkillsByJobIds(rows.map((r) => r.id));

  return {
    items: rows.map((row) => mapRowToPublicJobCard(row, skillsMap)),
    total,
    page: filters.page,
    pageSize: filters.pageSize,
    totalPages,
    appliedFilters: filters,
  };
}

/**
 * Loads a public job detail page by slug.
 * Exposes published, employer-paused, and closed jobs belonging to active verified organizations
 * so shared links show a transparent closed banner rather than a broken 404.
 * Never exposes admin-hidden (`paused` with `pausedByEmployer = false`), draft,
 * pending_moderation, rejected_moderation, deleted, or unverified/banned org jobs.
 */
export async function getPublicJobBySlug(
  slug: string,
  now: Date = new Date()
): Promise<PublicJobDetail | null> {
  const normalizedSlug = slug.trim().toLowerCase();
  if (!normalizedSlug) {
    return null;
  }

  const [row] = await db
    .select({
      ...jobCardSelectFields,
      descriptionHtml: jobs.descriptionHtml,
      viewsCount: jobs.viewsCount,
      createdAt: jobs.createdAt,
      updatedAt: jobs.updatedAt,
      orgWebsiteUrl: organizations.websiteUrl,
      orgAddress: organizations.address,
      orgGoogleMapsUrl: organizations.googleMapsUrl,
      orgWorkingTime: organizations.workingTime,
      orgOvertimePolicy: organizations.overtimePolicy,
      orgDescriptionHtml: organizations.descriptionHtml,
    })
    .from(jobs)
    .innerJoin(organizations, eq(jobs.organizationId, organizations.id))
    .leftJoin(
      companyTrustMetrics,
      eq(companyTrustMetrics.organizationId, organizations.id)
    )
    .where(
      and(
        eq(jobs.slug, normalizedSlug),
        isNull(jobs.deletedAt),
        inArray(jobs.status, [...PUBLIC_JOB_DETAIL_STATUSES]),
        or(ne(jobs.status, "paused"), eq(jobs.pausedByEmployer, true)),
        eq(organizations.verificationStatus, "verified"),
        isNull(organizations.bannedAt),
        isNull(organizations.deletedAt)
      )
    )
    .limit(1);

  if (!row) {
    return null;
  }

  const [skillsMap, screeningRows] = await Promise.all([
    loadSkillsByJobIds([row.id]),
    db
      .select({
        id: jobScreeningQuestions.id,
        sortOrder: jobScreeningQuestions.sortOrder,
        questionText: jobScreeningQuestions.questionText,
        answerType: jobScreeningQuestions.answerType,
        optionsJson: jobScreeningQuestions.optionsJson,
        isRequired: jobScreeningQuestions.isRequired,
        isKnockout: jobScreeningQuestions.isKnockout,
      })
      .from(jobScreeningQuestions)
      .where(eq(jobScreeningQuestions.jobId, row.id))
      .orderBy(asc(jobScreeningQuestions.sortOrder)),
  ]);

  const card = mapRowToPublicJobCard(row, skillsMap);
  const isAcceptingApplications =
    row.status === "published" &&
    row.hiredCount < row.headcount &&
    (row.deadlineAt === null || row.deadlineAt > now);

  return {
    ...card,
    descriptionHtml: row.descriptionHtml,
    viewsCount: row.viewsCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    isAcceptingApplications,
    organization: {
      ...card.organization,
      websiteUrl: row.orgWebsiteUrl,
      address: row.orgAddress,
      googleMapsUrl: row.orgGoogleMapsUrl,
      workingTime: row.orgWorkingTime,
      overtimePolicy: row.orgOvertimePolicy,
      descriptionHtml: row.orgDescriptionHtml,
    },
    screeningQuestions: screeningRows,
  };
}

/**
 * Returns active related jobs ranked by overlapping skill count, then same city, then recency.
 * Strictly applies `activeJobWhere(now)`.
 */
export async function getRelatedActiveJobs(
  params: {
    jobId: string;
    citySlug: string;
    skillIds: string[];
    limit?: number;
  },
  now: Date = new Date()
): Promise<PublicJobCardItem[]> {
  const limit = Math.min(12, Math.max(1, Math.floor(params.limit ?? 4)));
  const uniqueSkillIds = Array.from(new Set(params.skillIds.filter((id) => id.trim().length > 0)));

  const skillOverlapScore =
    uniqueSkillIds.length > 0
      ? sql<number>`(
          SELECT count(*)::int
          FROM ${jobSkills} AS js
          WHERE js.job_id = ${jobs.id}
            AND ${inArray(sql`js.skill_id`, uniqueSkillIds)}
        )`
      : sql<number>`0`;

  const sameCityScore = sql<number>`CASE WHEN ${jobs.citySlug} = ${params.citySlug} THEN 1 ELSE 0 END`;

  const rows = await db
    .select(jobCardSelectFields)
    .from(jobs)
    .innerJoin(organizations, eq(jobs.organizationId, organizations.id))
    .leftJoin(
      companyTrustMetrics,
      eq(companyTrustMetrics.organizationId, organizations.id)
    )
    .where(and(activeJobWhere(now), ne(jobs.id, params.jobId)))
    .orderBy(
      desc(skillOverlapScore),
      desc(sameCityScore),
      sql`${jobs.publishedAt} DESC NULLS LAST`,
      desc(jobs.createdAt)
    )
    .limit(limit);

  const skillsMap = await loadSkillsByJobIds(rows.map((r) => r.id));
  return rows.map((row) => mapRowToPublicJobCard(row, skillsMap));
}

/**
 * Aggregates live homepage metrics using `activeJobWhere(now)` and qualified company trust metrics.
 */
export async function getHomepageStats(now: Date = new Date()): Promise<HomepageStats> {
  const [[activeJobsRow], [verifiedOrgsRow], [trustRow]] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(jobs)
      .innerJoin(organizations, eq(jobs.organizationId, organizations.id))
      .where(activeJobWhere(now)),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(organizations)
      .where(
        and(
          eq(organizations.verificationStatus, "verified"),
          isNull(organizations.bannedAt),
          isNull(organizations.deletedAt)
        )
      ),
    db
      .select({
        medianResponseHours: sql<string | null>`ROUND(
          (
            PERCENTILE_CONT(0.5) WITHIN GROUP (
              ORDER BY ${companyTrustMetrics.medianResponseHours90d}::double precision
            ) FILTER (WHERE ${companyTrustMetrics.medianResponseHours90d} IS NOT NULL)
          )::numeric,
          1
        )::text`,
        avgResponseRate: sql<string | null>`ROUND(
          AVG(${companyTrustMetrics.responseRate90d}::double precision)::numeric,
          1
        )::text`,
      })
      .from(companyTrustMetrics)
      .innerJoin(
        organizations,
        eq(companyTrustMetrics.organizationId, organizations.id)
      )
      .where(
        and(
          eq(organizations.verificationStatus, "verified"),
          isNull(organizations.bannedAt),
          isNull(organizations.deletedAt),
          eq(companyTrustMetrics.sampleQualified, true)
        )
      ),
  ]);

  return {
    activeJobsCount: activeJobsRow?.count ?? 0,
    verifiedOrgsCount: verifiedOrgsRow?.count ?? 0,
    medianResponseHours: parseNumericOrNull(trustRow?.medianResponseHours),
    avgResponseRate: parseNumericOrNull(trustRow?.avgResponseRate),
  };
}

/**
 * Lists all skills with live active job counts computed strictly via `activeJobWhere(now)`.
 */
export async function listSkillsWithActiveCounts(
  now: Date = new Date()
): Promise<SkillWithActiveCount[]> {
  const activeCounts = db
    .select({
      skillId: jobSkills.skillId,
      cnt: sql<number>`count(distinct ${jobSkills.jobId})::int`.as("cnt"),
    })
    .from(jobSkills)
    .innerJoin(jobs, eq(jobSkills.jobId, jobs.id))
    .innerJoin(organizations, eq(jobs.organizationId, organizations.id))
    .where(activeJobWhere(now))
    .groupBy(jobSkills.skillId)
    .as("active_counts");

  const rows = await db
    .select({
      id: skills.id,
      name: skills.name,
      canonicalSlug: skills.canonicalSlug,
      category: skills.category,
      isFeaturedSeo: skills.isFeaturedSeo,
      activeJobsCount: sql<number>`COALESCE(${activeCounts.cnt}, 0)::int`,
    })
    .from(skills)
    .leftJoin(activeCounts, eq(skills.id, activeCounts.skillId))
    .orderBy(
      sql`COALESCE(${activeCounts.cnt}, 0) DESC`,
      desc(skills.isFeaturedSeo),
      asc(skills.name)
    );

  return rows;
}

/**
 * Fetches a single skill by canonical slug or alias (case-insensitive),
 * prioritizing exact `canonical_slug` matches over alias fallback matches.
 */
export async function getSkillBySlug(slug: string): Promise<PublicSkillRecord | null> {
  const normalized = slug.trim().toLowerCase();
  if (!normalized) {
    return null;
  }

  const [row] = await db
    .select({
      id: skills.id,
      name: skills.name,
      canonicalSlug: skills.canonicalSlug,
      category: skills.category,
      aliases: skills.aliases,
    })
    .from(skills)
    .where(
      or(
        eq(skills.canonicalSlug, normalized),
        sql`lower(${skills.canonicalSlug}) = ${normalized}`,
        sql`EXISTS (
          SELECT 1
          FROM unnest(${skills.aliases}) AS alias_val
          WHERE lower(alias_val) = ${normalized}
        )`
      )
    )
    .orderBy(
      sql`CASE WHEN lower(${skills.canonicalSlug}) = ${normalized} THEN 0 ELSE 1 END ASC`,
      asc(skills.canonicalSlug),
      asc(skills.id)
    )
    .limit(1);

  return row ?? null;
}

/**
 * Per-request React.cache() wrappers keyed by primitive strings so `generateMetadata`
 * and `Page` share a single Postgres round-trip within the same RSC render pass.
 */
export const getCachedPublicJobBySlug = cache((slug: string) => getPublicJobBySlug(slug));

export const getCachedSkillBySlug = cache((slug: string) => getSkillBySlug(slug));

export const getCachedSearchPublicJobs = cache((serializedFilters: string) =>
  searchPublicJobs(JSON.parse(serializedFilters) as Partial<JobSearchFilters>)
);
