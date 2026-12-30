import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { ChevronRight, ChevronLeft, Info, Briefcase } from "lucide-react";
import { PublicShellServer } from "@/components/jobs/public-shell-server";
import { JobCard } from "@/components/jobs/job-card";
import { Card, CardContent } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { getSavedJobIds } from "@/features/candidate/engagement/queries";
import { getCachedSearchPublicJobs, getCachedSkillBySlug } from "@/features/jobs/queries";
import { APP_URL_DEFAULT, MAX_PUBLIC_SEARCH_PAGE, SEO_INDEX_MIN_JOBS } from "@/lib/constants";
import { getLocationBySlug, getLocationDisplayName } from "@/lib/locations";
import { getServerI18n } from "@/lib/i18n-server";
import { getOptionalRequestSession } from "@/lib/request-session";

export const dynamic = "force-dynamic";

type SkillCityParams = Promise<{ slug: string; city: string }>;
type SkillCitySearchParams = Promise<Record<string, string | string[] | undefined>>;

function parsePage(raw: Record<string, string | string[] | undefined>): number {
  const value = Array.isArray(raw.page) ? raw.page[0] : raw.page;
  const parsed = Number.parseInt(value ?? "1", 10);
  return Number.isFinite(parsed) && parsed >= 1
    ? Math.min(MAX_PUBLIC_SEARCH_PAGE, parsed)
    : 1;
}

async function resolveSkillAndCity(rawSlug: string, rawCity: string) {
  const normalizedSlug = rawSlug.trim().toLowerCase();
  const normalizedCity = rawCity.trim().toLowerCase();

  // Reject `tai-*` prefixes in the 2-segment route
  if (!normalizedSlug || normalizedSlug.startsWith("tai-")) {
    return null;
  }

  const location = getLocationBySlug(normalizedCity);
  if (!location) {
    return null;
  }

  const skill = await getCachedSkillBySlug(normalizedSlug);
  if (!skill) {
    return null;
  }

  return { skill, location };
}

export async function generateMetadata({
  params,
}: {
  params: SkillCityParams;
}): Promise<Metadata> {
  const [{ locale, t }, { slug, city }] = await Promise.all([getServerI18n(), params]);
  const resolved = await resolveSkillAndCity(slug, city);

  if (!resolved) {
    return {
      title: t("publicUi.pageNotFoundMeta"),
      robots: { index: false, follow: false },
    };
  }

  const result = await getCachedSearchPublicJobs(
    JSON.stringify({
      skills: [resolved.skill.canonicalSlug],
      city: resolved.location.slug,
      page: 1,
      pageSize: 20,
      sort: "newest",
    })
  );

  const cityName = getLocationDisplayName(resolved.location, locale);
  return {
    title: t("seo.skillCityPageTitle", {
      skill: resolved.skill.name,
      city: cityName,
    }),
    description: t("seo.skillCityPageDescription", {
      skill: resolved.skill.name,
      city: cityName,
      count: result.total,
    }),
    alternates: {
      canonical: `${APP_URL_DEFAULT}/viec-lam-it/${resolved.skill.canonicalSlug}/${resolved.location.slug}`,
    },
    robots: {
      index: result.total >= SEO_INDEX_MIN_JOBS,
      follow: true,
    },
  };
}

export default async function SkillCitySeoPage({
  params,
  searchParams,
}: {
  params: SkillCityParams;
  searchParams: SkillCitySearchParams;
}) {
  const [{ locale, t }, { slug, city }, rawSearch] = await Promise.all([
    getServerI18n(),
    params,
    searchParams,
  ]);
  const resolved = await resolveSkillAndCity(slug, city);

  if (!resolved) {
    notFound();
  }

  const page = parsePage(rawSearch);

  if (slug.trim().toLowerCase() !== resolved.skill.canonicalSlug.toLowerCase()) {
    const canonicalPath = `/viec-lam-it/${resolved.skill.canonicalSlug}/${resolved.location.slug}`;
    permanentRedirect(page > 1 ? `${canonicalPath}?page=${page}` : canonicalPath);
  }
  const [result, sessionResult] = await Promise.all([
    getCachedSearchPublicJobs(
      JSON.stringify({
        skills: [resolved.skill.canonicalSlug],
        city: resolved.location.slug,
        page,
        pageSize: 20,
        sort: "newest",
      })
    ),
    getOptionalRequestSession(),
  ]);

  const sessionUserId = sessionResult?.user?.id ?? null;
  const savedJobIds = new Set(
    sessionUserId
      ? await getSavedJobIds(
          sessionUserId,
          result.items.map((item) => item.id),
        )
      : [],
  );

  const basePath = `/viec-lam-it/${resolved.skill.canonicalSlug}/${resolved.location.slug}`;
  const cityName = getLocationDisplayName(resolved.location, locale);

  return (
    <PublicShellServer>
      <div className="mx-auto max-w-[920px]">
        <nav aria-label="Breadcrumb" className="mb-4 flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)]">
          <Link href="/" className="hover:text-[var(--accent-primary)]">
            {t("seo.breadcrumbHome")}
          </Link>
          <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          <Link
            href={`/viec-lam-it/${resolved.skill.canonicalSlug}`}
            className="hover:text-[var(--accent-primary)]"
          >
            {resolved.skill.name}
          </Link>
          <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          <span className="font-medium text-[var(--text-primary)]">{cityName}</span>
        </nav>

        <header className="mb-6">
          <h1 className="font-display text-[28px] font-bold leading-[1.15] tracking-[-0.01em] text-[var(--text-primary)] sm:text-[36px]">
            {t("publicUi.skillJobsInCityHeading", {
              skill: resolved.skill.name,
              city: cityName,
            })}
          </h1>
          <p className="mt-2 max-w-[68ch] text-[15px] text-[var(--text-secondary)]">
            {t("seo.skillCityPageDescription", {
              skill: resolved.skill.name,
              city: cityName,
              count: result.total,
            })}
          </p>
        </header>

        {result.total < SEO_INDEX_MIN_JOBS ? (
          <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4 text-sm text-[var(--text-secondary)]">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("seo.lowInventoryNotice")}</span>
          </div>
        ) : null}

        <div className="mb-4 flex items-center justify-between text-sm">
          <p className="font-medium tabular-nums text-[var(--text-primary)]">
            {t("jobs.resultsCount", { count: result.total })}
          </p>
          <Link
            href={`/search?skills=${resolved.skill.canonicalSlug}&city=${resolved.location.slug}`}
            className="text-xs font-medium text-[var(--accent-primary)] hover:underline"
          >
            {t("publicUi.advancedFilter")}
          </Link>
        </div>

        {result.items.length > 0 ? (
          <div className="flex flex-col gap-3">
            {result.items.map((job) => (
              <JobCard
                key={job.id}
                job={job}
                showSaveButton
                isSignedIn={Boolean(sessionUserId)}
                isSaved={savedJobIds.has(job.id)}
                returnPath={basePath}
              />
            ))}
          </div>
        ) : (
          <Card>
            <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
              <Briefcase className="h-8 w-8 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {t("jobs.emptyTitle")}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Link
                  href={`/viec-lam-it/${resolved.skill.canonicalSlug}`}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  {t("publicUi.allSkillJobs", { skill: resolved.skill.name })}
                </Link>
                <Link
                  href={`/viec-lam-it/tai-${resolved.location.slug}`}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  {t("publicUi.allCityItJobs", { city: cityName })}
                </Link>
              </div>
            </CardContent>
          </Card>
        )}

        {result.totalPages > 1 ? (
          <nav
            aria-label={t("publicUi.paginationSimpleAria")}
            className="mt-8 flex items-center justify-between border-t border-[var(--border-default)] pt-5"
          >
            {result.page > 1 ? (
              <Link
                href={result.page - 1 === 1 ? basePath : `${basePath}?page=${result.page - 1}`}
                className={buttonVariants({ variant: "outline", size: "default" })}
              >
                <ChevronLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("common.previousPage")}</span>
              </Link>
            ) : (
              <span />
            )}
            <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
              {t("common.pageOf", { page: result.page, total: result.totalPages })}
            </span>
            {result.page < result.totalPages ? (
              <Link
                href={`${basePath}?page=${result.page + 1}`}
                className={buttonVariants({ variant: "outline", size: "default" })}
              >
                <span>{t("common.nextPage")}</span>
                <ChevronRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </Link>
            ) : (
              <span />
            )}
          </nav>
        ) : null}
      </div>
    </PublicShellServer>
  );
}
