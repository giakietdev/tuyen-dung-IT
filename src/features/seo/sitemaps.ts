import { and, asc, count, desc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { activeJobWhere } from "@/db/queries/active-job-where";
import { jobs, jobSkills, organizations, skills } from "@/db/schema";
import { APP_URL_DEFAULT, SEO_INDEX_MIN_JOBS, SITEMAP_JOBS_PAGE_SIZE } from "@/lib/constants";
import { isPortfolioDemoOrg } from "@/lib/demo-showcase";
import { getServerEnv } from "@/lib/env";
import { getLocationBySlug } from "@/lib/locations";

const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>';
const SITEMAP_NS = "http://www.sitemaps.org/schemas/sitemap/0.9";

export const SITEMAP_RESPONSE_HEADERS: Record<string, string> = {
  "Content-Type": "application/xml; charset=utf-8",
  "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
};

interface SitemapUrlEntry {
  loc: string;
  lastmod?: string;
  changefreq?: "hourly" | "daily" | "weekly" | "monthly";
  priority?: string;
}

function resolveBaseUrl(baseUrl?: string): string {
  const raw = baseUrl?.trim() || getServerEnv().APP_URL || APP_URL_DEFAULT;
  return raw.replace(/\/+$/, "");
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function toIsoDate(value: Date | string | null | undefined, fallback: Date): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }
  if (typeof value === "string") {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
  }
  return fallback.toISOString();
}

function renderUrlSetXml(entries: readonly SitemapUrlEntry[]): string {
  const items = entries
    .map((entry) => {
      const parts = [`    <loc>${escapeXml(entry.loc)}</loc>`];
      if (entry.lastmod) {
        parts.push(`    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`);
      }
      if (entry.changefreq) {
        parts.push(`    <changefreq>${entry.changefreq}</changefreq>`);
      }
      if (entry.priority) {
        parts.push(`    <priority>${entry.priority}</priority>`);
      }
      return `  <url>\n${parts.join("\n")}\n  </url>`;
    })
    .join("\n");

  if (!items) {
    return `${XML_DECLARATION}\n<urlset xmlns="${SITEMAP_NS}"></urlset>\n`;
  }

  return `${XML_DECLARATION}\n<urlset xmlns="${SITEMAP_NS}">\n${items}\n</urlset>\n`;
}

export async function buildSitemapIndexXml(
  baseUrl?: string,
  now: Date = new Date()
): Promise<string> {
  const origin = resolveBaseUrl(baseUrl);
  const lastmod = now.toISOString();

  const [activeAgg] = await db
    .select({ total: count() })
    .from(jobs)
    .innerJoin(organizations, eq(organizations.id, jobs.organizationId))
    .where(activeJobWhere(now));

  const activeJobsCount = activeAgg?.total ?? 0;
  const totalJobPages = Math.max(1, Math.ceil(activeJobsCount / SITEMAP_JOBS_PAGE_SIZE));

  const sitemapLocs: string[] = [
    `${origin}/sitemaps/static.xml`,
    `${origin}/sitemaps/companies.xml`,
    `${origin}/sitemaps/seo-landings.xml`,
  ];

  for (let page = 1; page <= totalJobPages; page += 1) {
    sitemapLocs.push(`${origin}/sitemaps/jobs-${page}.xml`);
  }

  const items = sitemapLocs
    .map(
      (loc) =>
        `  <sitemap>\n    <loc>${escapeXml(loc)}</loc>\n    <lastmod>${escapeXml(lastmod)}</lastmod>\n  </sitemap>`
    )
    .join("\n");

  return `${XML_DECLARATION}\n<sitemapindex xmlns="${SITEMAP_NS}">\n${items}\n</sitemapindex>\n`;
}

export function buildStaticSitemapXml(baseUrl?: string): string {
  const origin = resolveBaseUrl(baseUrl);

  const staticEntries: SitemapUrlEntry[] = [
    { loc: `${origin}/`, changefreq: "daily", priority: "1.0" },
    { loc: `${origin}/search`, changefreq: "hourly", priority: "0.9" },
    { loc: `${origin}/employers`, changefreq: "weekly", priority: "0.8" },
    { loc: `${origin}/companies`, changefreq: "daily", priority: "0.8" },
    { loc: `${origin}/salary`, changefreq: "monthly", priority: "0.7" },
    { loc: `${origin}/blog`, changefreq: "weekly", priority: "0.6" },
    { loc: `${origin}/about`, changefreq: "monthly", priority: "0.5" },
    { loc: `${origin}/contact`, changefreq: "monthly", priority: "0.5" },
    { loc: `${origin}/privacy`, changefreq: "monthly", priority: "0.4" },
    { loc: `${origin}/docs`, changefreq: "weekly", priority: "0.7" },
  ];

  return renderUrlSetXml(staticEntries);
}

export async function buildJobsSitemapXml(
  baseUrl?: string,
  page = 1,
  now: Date = new Date()
): Promise<string | null> {
  if (!Number.isInteger(page) || page < 1) {
    return null;
  }

  const origin = resolveBaseUrl(baseUrl);
  const offset = (page - 1) * SITEMAP_JOBS_PAGE_SIZE;

  const rows = await db
    .select({
      slug: jobs.slug,
      orgSlug: organizations.slug,
      updatedAt: jobs.updatedAt,
      publishedAt: jobs.publishedAt,
    })
    .from(jobs)
    .innerJoin(organizations, eq(organizations.id, jobs.organizationId))
    .where(activeJobWhere(now))
    .orderBy(desc(jobs.publishedAt), asc(jobs.id))
    .limit(SITEMAP_JOBS_PAGE_SIZE)
    .offset(offset);

  if (page > 1 && rows.length === 0) {
    return null;
  }

  const entries: SitemapUrlEntry[] = rows
    .filter((row) => !isPortfolioDemoOrg(row.orgSlug))
    .map((row) => ({
      loc: `${origin}/jobs/${encodeURIComponent(row.slug)}`,
      lastmod: toIsoDate(row.updatedAt ?? row.publishedAt, now),
      changefreq: "daily",
      priority: "0.8",
    }));

  return renderUrlSetXml(entries);
}

export async function buildCompaniesSitemapXml(
  baseUrl?: string,
  now: Date = new Date()
): Promise<string> {
  const origin = resolveBaseUrl(baseUrl);

  const rows = await db
    .select({
      slug: organizations.slug,
      updatedAt: organizations.updatedAt,
    })
    .from(organizations)
    .where(
      and(
        eq(organizations.verificationStatus, "verified"),
        isNull(organizations.bannedAt),
        isNull(organizations.deletedAt)
      )
    )
    .orderBy(asc(organizations.slug));

  const entries: SitemapUrlEntry[] = rows
    .filter((row) => !isPortfolioDemoOrg(row.slug))
    .map((row) => ({
      loc: `${origin}/companies/${encodeURIComponent(row.slug)}`,
      lastmod: toIsoDate(row.updatedAt, now),
      changefreq: "weekly",
      priority: "0.7",
    }));

  return renderUrlSetXml(entries);
}

/**
 * Generates Programmatic SEO landing URLs that strictly meet SEO_INDEX_MIN_JOBS (>= 3 active jobs):
 * - /viec-lam-it/remote
 * - /viec-lam-it/tai-[city]
 * - /viec-lam-it/[skill]
 * - /viec-lam-it/[skill]/[city]
 */
export async function buildSeoLandingsSitemapXml(
  baseUrl?: string,
  now: Date = new Date()
): Promise<string> {
  const origin = resolveBaseUrl(baseUrl);
  const activePredicate = activeJobWhere(now);

  const [[remoteAgg], cityRows, skillRows, skillCityRows] = await Promise.all([
    db
      .select({
        total: sql<number>`count(distinct ${jobs.id})::int`,
        lastMod: sql<Date | string | null>`max(${jobs.updatedAt})`,
      })
      .from(jobs)
      .innerJoin(organizations, eq(organizations.id, jobs.organizationId))
      .where(and(activePredicate, eq(jobs.workingForm, "remote"))),
    db
      .select({
        citySlug: jobs.citySlug,
        total: sql<number>`count(distinct ${jobs.id})::int`,
        lastMod: sql<Date | string | null>`max(${jobs.updatedAt})`,
      })
      .from(jobs)
      .innerJoin(organizations, eq(organizations.id, jobs.organizationId))
      .where(activePredicate)
      .groupBy(jobs.citySlug)
      .having(sql`count(distinct ${jobs.id}) >= ${SEO_INDEX_MIN_JOBS}`)
      .orderBy(asc(jobs.citySlug)),
    db
      .select({
        skillSlug: skills.canonicalSlug,
        total: sql<number>`count(distinct ${jobs.id})::int`,
        lastMod: sql<Date | string | null>`max(${jobs.updatedAt})`,
      })
      .from(jobSkills)
      .innerJoin(skills, eq(skills.id, jobSkills.skillId))
      .innerJoin(jobs, eq(jobs.id, jobSkills.jobId))
      .innerJoin(organizations, eq(organizations.id, jobs.organizationId))
      .where(activePredicate)
      .groupBy(skills.canonicalSlug)
      .having(sql`count(distinct ${jobs.id}) >= ${SEO_INDEX_MIN_JOBS}`)
      .orderBy(asc(skills.canonicalSlug)),
    db
      .select({
        skillSlug: skills.canonicalSlug,
        citySlug: jobs.citySlug,
        total: sql<number>`count(distinct ${jobs.id})::int`,
        lastMod: sql<Date | string | null>`max(${jobs.updatedAt})`,
      })
      .from(jobSkills)
      .innerJoin(skills, eq(skills.id, jobSkills.skillId))
      .innerJoin(jobs, eq(jobs.id, jobSkills.jobId))
      .innerJoin(organizations, eq(organizations.id, jobs.organizationId))
      .where(activePredicate)
      .groupBy(skills.canonicalSlug, jobs.citySlug)
      .having(sql`count(distinct ${jobs.id}) >= ${SEO_INDEX_MIN_JOBS}`)
      .orderBy(asc(skills.canonicalSlug), asc(jobs.citySlug)),
  ]);

  const entries: SitemapUrlEntry[] = [];

  if ((remoteAgg?.total ?? 0) >= SEO_INDEX_MIN_JOBS) {
    entries.push({
      loc: `${origin}/viec-lam-it/remote`,
      lastmod: toIsoDate(remoteAgg?.lastMod, now),
      changefreq: "daily",
      priority: "0.8",
    });
  }

  for (const row of cityRows) {
    const location = getLocationBySlug(row.citySlug);
    if (!location || location.isNationwide) {
      continue;
    }
    entries.push({
      loc: `${origin}/viec-lam-it/tai-${encodeURIComponent(location.slug)}`,
      lastmod: toIsoDate(row.lastMod, now),
      changefreq: "daily",
      priority: "0.8",
    });
  }

  for (const row of skillRows) {
    entries.push({
      loc: `${origin}/viec-lam-it/${encodeURIComponent(row.skillSlug)}`,
      lastmod: toIsoDate(row.lastMod, now),
      changefreq: "daily",
      priority: "0.8",
    });
  }

  for (const row of skillCityRows) {
    const location = getLocationBySlug(row.citySlug);
    if (!location || location.isNationwide) {
      continue;
    }
    entries.push({
      loc: `${origin}/viec-lam-it/${encodeURIComponent(row.skillSlug)}/${encodeURIComponent(location.slug)}`,
      lastmod: toIsoDate(row.lastMod, now),
      changefreq: "daily",
      priority: "0.7",
    });
  }

  return renderUrlSetXml(entries);
}
