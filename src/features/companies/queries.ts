import { cache } from "react";
import { and, asc, eq, isNull, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { activeJobWhere } from "@/db/queries/active-job-where";
import {
  COMPANY_MODELS,
  companyTrustMetrics,
  jobs,
  organizations,
  type CompanyModel,
  type CompanySize,
  type OrgVerificationStatus,
} from "@/db/schema";
import {
  escapeLikePattern,
  mapTrustMetricsSummary,
  searchPublicJobs,
  type PublicCompanyTrustSummary,
  type PublicJobCardItem,
} from "@/features/jobs/queries";
import { getCompanyReviewsSummaryMap } from "@/features/reviews/queries";
import { createEmptyCompanyReviewSummary } from "@/features/reviews/scoring";
import type { CompanyReviewSummary } from "@/features/reviews/types";
import {
  MAX_COMPANY_SEARCH_QUERY_LENGTH,
  MAX_PUBLIC_COMPANIES_PAGE,
} from "@/lib/constants";
import { isValidCitySlug } from "@/lib/locations";

const COMPANY_MODEL_SET: ReadonlySet<string> = new Set(COMPANY_MODELS);
const DEFAULT_COMPANIES_PAGE_SIZE = 12;
const MAX_COMPANIES_PAGE_SIZE = 50;

export interface PublicCompanyListItem {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  websiteUrl: string | null;
  citySlug: string | null;
  address: string | null;
  companyModel: CompanyModel | null;
  companySize: CompanySize | null;
  verificationStatus: OrgVerificationStatus;
  hasVerifiedDomain: boolean;
  verifiedEmailDomains: string[];
  activeJobsCount: number;
  trustMetrics: PublicCompanyTrustSummary | null;
  reviewSummary: CompanyReviewSummary;
}

export interface ListVerifiedCompaniesParams {
  q?: string;
  city?: string;
  model?: CompanyModel;
  page?: number;
  pageSize?: number;
}

export interface ListVerifiedCompaniesResult {
  items: PublicCompanyListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface PublicCompanyDetail extends PublicCompanyListItem {
  googleMapsUrl: string | null;
  workingTime: string | null;
  overtimePolicy: string | null;
  descriptionHtml: string | null;
  verifiedAt: Date | null;
  activeJobs: PublicJobCardItem[];
}

function buildVerifiedCompanyConditions(params: ListVerifiedCompaniesParams): SQL {
  const conditions: SQL[] = [
    eq(organizations.verificationStatus, "verified"),
    isNull(organizations.bannedAt),
    isNull(organizations.deletedAt),
  ];

  const q = params.q?.replace(/\s+/g, " ").trim().slice(0, MAX_COMPANY_SEARCH_QUERY_LENGTH) ?? "";
  if (q.length > 0) {
    const escaped = escapeLikePattern(q);
    const ilikeExpr = sql`('%' || public.f_unaccent_vn(${escaped}) || '%')`;
    conditions.push(sql`(
      public.f_unaccent_vn(${organizations.name}) ILIKE ${ilikeExpr} ESCAPE '\\'
      OR word_similarity(public.f_unaccent_vn(${q}), public.f_unaccent_vn(${organizations.name})) >= 0.4
      OR public.f_unaccent_vn(COALESCE(${organizations.address}, '')) ILIKE ${ilikeExpr} ESCAPE '\\'
    )`);
  }

  const city = params.city?.trim().toLowerCase() ?? "";
  if (city.length > 0 && isValidCitySlug(city)) {
    conditions.push(eq(organizations.citySlug, city));
  }

  if (params.model && COMPANY_MODEL_SET.has(params.model)) {
    conditions.push(eq(organizations.companyModel, params.model));
  }

  const combined = and(...conditions);
  if (!combined) {
    throw new Error("Failed to construct verified company query predicate");
  }
  return combined;
}

/**
 * Lists verified, active IT companies with live active job counts computed strictly
 * via `activeJobWhere(now)` and public 90-day trust metrics.
 */
export async function listVerifiedCompanies(
  params: ListVerifiedCompaniesParams = {},
  now: Date = new Date()
): Promise<ListVerifiedCompaniesResult> {
  const page =
    typeof params.page === "number" && Number.isFinite(params.page) && params.page >= 1
      ? Math.min(MAX_PUBLIC_COMPANIES_PAGE, Math.floor(params.page))
      : 1;
  const rawPageSize =
    typeof params.pageSize === "number" && Number.isFinite(params.pageSize)
      ? Math.floor(params.pageSize)
      : DEFAULT_COMPANIES_PAGE_SIZE;
  const pageSize = Math.min(MAX_COMPANIES_PAGE_SIZE, Math.max(1, rawPageSize));
  const offset = (page - 1) * pageSize;

  const whereClause = buildVerifiedCompanyConditions(params);

  const [countRow] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(organizations)
    .where(whereClause);

  const total = countRow?.total ?? 0;
  const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);

  if (total === 0 || offset >= total) {
    return {
      items: [],
      total,
      page,
      pageSize,
      totalPages,
    };
  }

  const activeJobCounts = db
    .select({
      organizationId: jobs.organizationId,
      cnt: sql<number>`count(*)::int`.as("cnt"),
    })
    .from(jobs)
    .innerJoin(organizations, eq(jobs.organizationId, organizations.id))
    .where(activeJobWhere(now))
    .groupBy(jobs.organizationId)
    .as("active_job_counts");

  const rows = await db
    .select({
      id: organizations.id,
      name: organizations.name,
      slug: organizations.slug,
      logoUrl: organizations.logoUrl,
      websiteUrl: organizations.websiteUrl,
      citySlug: organizations.citySlug,
      address: organizations.address,
      companyModel: organizations.companyModel,
      companySize: organizations.companySize,
      verificationStatus: organizations.verificationStatus,
      verifiedEmailDomains: organizations.verifiedEmailDomains,
      activeJobsCount: sql<number>`COALESCE(${activeJobCounts.cnt}, 0)::int`,
      trustTotalApps90d: companyTrustMetrics.totalApps90d,
      trustRespondedApps14d90d: companyTrustMetrics.respondedApps14d90d,
      trustResponseRate90d: companyTrustMetrics.responseRate90d,
      trustMedianResponseHours90d: companyTrustMetrics.medianResponseHours90d,
      trustSampleQualified: companyTrustMetrics.sampleQualified,
      trustComputedAt: companyTrustMetrics.computedAt,
    })
    .from(organizations)
    .leftJoin(activeJobCounts, eq(organizations.id, activeJobCounts.organizationId))
    .leftJoin(
      companyTrustMetrics,
      eq(companyTrustMetrics.organizationId, organizations.id)
    )
    .where(whereClause)
    .orderBy(
      sql`COALESCE(${activeJobCounts.cnt}, 0) DESC`,
      sql`${companyTrustMetrics.responseRate90d} DESC NULLS LAST`,
      asc(organizations.name)
    )
    .limit(pageSize)
    .offset(offset);

  const reviewSummaryMap = await getCompanyReviewsSummaryMap(
    rows.map((row) => row.id),
    now
  );

  return {
    items: rows.map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      logoUrl: row.logoUrl,
      websiteUrl: row.websiteUrl,
      citySlug: row.citySlug,
      address: row.address,
      companyModel: row.companyModel,
      companySize: row.companySize,
      verificationStatus: row.verificationStatus,
      hasVerifiedDomain: (row.verifiedEmailDomains?.length ?? 0) > 0,
      verifiedEmailDomains: row.verifiedEmailDomains ?? [],
      activeJobsCount: row.activeJobsCount,
      trustMetrics: mapTrustMetricsSummary(row),
      reviewSummary: reviewSummaryMap.get(row.id) ?? createEmptyCompanyReviewSummary(row.id),
    })),
    total,
    page,
    pageSize,
    totalPages,
  };
}

async function loadPublicCompanyBySlug(
  normalizedSlug: string,
  now: Date
): Promise<PublicCompanyDetail | null> {
  const [row] = await db
    .select({
      id: organizations.id,
      name: organizations.name,
      slug: organizations.slug,
      logoUrl: organizations.logoUrl,
      websiteUrl: organizations.websiteUrl,
      citySlug: organizations.citySlug,
      address: organizations.address,
      googleMapsUrl: organizations.googleMapsUrl,
      companyModel: organizations.companyModel,
      companySize: organizations.companySize,
      workingTime: organizations.workingTime,
      overtimePolicy: organizations.overtimePolicy,
      descriptionHtml: organizations.descriptionHtml,
      verificationStatus: organizations.verificationStatus,
      verifiedEmailDomains: organizations.verifiedEmailDomains,
      verifiedAt: organizations.verifiedAt,
      trustTotalApps90d: companyTrustMetrics.totalApps90d,
      trustRespondedApps14d90d: companyTrustMetrics.respondedApps14d90d,
      trustResponseRate90d: companyTrustMetrics.responseRate90d,
      trustMedianResponseHours90d: companyTrustMetrics.medianResponseHours90d,
      trustSampleQualified: companyTrustMetrics.sampleQualified,
      trustComputedAt: companyTrustMetrics.computedAt,
    })
    .from(organizations)
    .leftJoin(
      companyTrustMetrics,
      eq(companyTrustMetrics.organizationId, organizations.id)
    )
    .where(
      and(
        eq(organizations.slug, normalizedSlug),
        eq(organizations.verificationStatus, "verified"),
        isNull(organizations.bannedAt),
        isNull(organizations.deletedAt)
      )
    )
    .limit(1);

  if (!row) {
    return null;
  }

  const [activeJobsResult, reviewSummaryMap] = await Promise.all([
    searchPublicJobs(
      {
        companySlug: row.slug,
        sort: "newest",
        page: 1,
        pageSize: 50,
      },
      now
    ),
    getCompanyReviewsSummaryMap([row.id], now),
  ]);

  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    logoUrl: row.logoUrl,
    websiteUrl: row.websiteUrl,
    citySlug: row.citySlug,
    address: row.address,
    googleMapsUrl: row.googleMapsUrl,
    companyModel: row.companyModel,
    companySize: row.companySize,
    workingTime: row.workingTime,
    overtimePolicy: row.overtimePolicy,
    descriptionHtml: row.descriptionHtml,
    verificationStatus: row.verificationStatus,
    hasVerifiedDomain: (row.verifiedEmailDomains?.length ?? 0) > 0,
    verifiedEmailDomains: row.verifiedEmailDomains ?? [],
    verifiedAt: row.verifiedAt,
    activeJobsCount: activeJobsResult.total,
    activeJobs: activeJobsResult.items,
    trustMetrics: mapTrustMetricsSummary(row),
    reviewSummary: reviewSummaryMap.get(row.id) ?? createEmptyCompanyReviewSummary(row.id),
  };
}

const loadCachedPublicCompanyByNormalizedSlug = cache((normalizedSlug: string) =>
  loadPublicCompanyBySlug(normalizedSlug, new Date())
);

/**
 * Per-request React.cache() wrapper keyed by slug string so `generateMetadata`
 * and `CompanyDetailPage` execute at most one company detail query per request.
 */
export const getCachedPublicCompanyBySlug = cache(
  (slug: string): Promise<PublicCompanyDetail | null> => {
    const normalizedSlug = slug.trim().toLowerCase();
    if (!normalizedSlug) {
      return Promise.resolve(null);
    }
    return loadCachedPublicCompanyByNormalizedSlug(normalizedSlug);
  }
);

/**
 * Loads a verified company's public profile along with its active jobs
 * (strictly filtered through `activeJobWhere(now)`).
 * Deduplicated per RSC request via `React.cache` when `now` is omitted (P2-07).
 */
export async function getPublicCompanyBySlug(
  slug: string,
  now?: Date
): Promise<PublicCompanyDetail | null> {
  const normalizedSlug = slug.trim().toLowerCase();
  if (!normalizedSlug) {
    return null;
  }

  if (now === undefined) {
    return loadCachedPublicCompanyByNormalizedSlug(normalizedSlug);
  }

  return loadPublicCompanyBySlug(normalizedSlug, now);
}
