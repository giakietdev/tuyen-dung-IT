import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { ChevronRight, ChevronLeft, Info, Briefcase } from "lucide-react";
import { PublicShellServer } from "@/components/jobs/public-shell-server";
import { JobCard } from "@/components/jobs/job-card";
import { Card, CardContent } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { getSavedJobIds } from "@/features/candidate/engagement/queries";
import {
  getCachedSearchPublicJobs,
  getCachedSkillBySlug,
  listSkillsWithActiveCounts,
} from "@/features/jobs/queries";
import {
  APP_URL_DEFAULT,
  MAX_PUBLIC_SEARCH_PAGE,
  PUBLIC_STATS_CACHE_TTL_SECONDS,
  SEO_INDEX_MIN_JOBS,
} from "@/lib/constants";
import { getSkillCategoryTone } from "@/lib/brand-color";
import { VN_LOCATIONS, getLocationBySlug, getLocationDisplayName } from "@/lib/locations";
import { getServerI18n } from "@/lib/i18n-server";
import { runWithPublicDataCache } from "@/lib/public-cache";
import { getOptionalRequestSession } from "@/lib/request-session";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

type SeoSlugParams = Promise<{ slug: string }>;
type SeoSearchParams = Promise<Record<string, string | string[] | undefined>>;

function parsePage(raw: Record<string, string | string[] | undefined>): number {
  const value = Array.isArray(raw.page) ? raw.page[0] : raw.page;
  const parsed = Number.parseInt(value ?? "1", 10);
  return Number.isFinite(parsed) && parsed >= 1
    ? Math.min(MAX_PUBLIC_SEARCH_PAGE, parsed)
    : 1;
}

async function resolveSeoTarget(rawSlug: string) {
  const normalized = rawSlug.trim().toLowerCase();

  if (normalized.startsWith("tai-")) {
    const citySlug = normalized.slice(4);
    const location = getLocationBySlug(citySlug);
    if (!location) {
      return null;
    }
    return {
      kind: "city" as const,
      canonicalSegment: `tai-${location.slug}`,
      location,
    };
  }

  const skill = await getCachedSkillBySlug(normalized);
  if (!skill) {
    return null;
  }

  return {
    kind: "skill" as const,
    canonicalSegment: skill.canonicalSlug,
    skill,
  };
}

export async function generateMetadata({
  params,
}: {
  params: SeoSlugParams;
}): Promise<Metadata> {
  const [{ locale, t }, { slug }] = await Promise.all([getServerI18n(), params]);
  const target = await resolveSeoTarget(slug);

  if (!target) {
    return {
      title: t("publicUi.pageNotFoundMeta"),
      robots: { index: false, follow: false },
    };
  }

  const result =
    target.kind === "city"
      ? await getCachedSearchPublicJobs(
          JSON.stringify({ city: target.location.slug, page: 1, pageSize: 20, sort: "newest" })
        )
      : await getCachedSearchPublicJobs(
          JSON.stringify({
            skills: [target.skill.canonicalSlug],
            page: 1,
            pageSize: 20,
            sort: "newest",
          })
        );

  const cityName = target.kind === "city" ? getLocationDisplayName(target.location, locale) : "";
  const title =
    target.kind === "city"
      ? t("seo.cityPageTitle", { city: cityName })
      : t("seo.skillPageTitle", { skill: target.skill.name });

  const description =
    target.kind === "city"
      ? t("seo.cityPageDescription", { city: cityName, count: result.total })
      : t("seo.skillPageDescription", { skill: target.skill.name, count: result.total });

  return {
    title,
    description,
    alternates: {
      canonical: `${APP_URL_DEFAULT}/viec-lam-it/${target.canonicalSegment}`,
    },
    robots: {
      index: result.total >= SEO_INDEX_MIN_JOBS,
      follow: true,
    },
  };
}

export default async function SeoSlugPage({
  params,
  searchParams,
}: {
  params: SeoSlugParams;
  searchParams: SeoSearchParams;
}) {
  const [{ locale, t }, { slug }, rawSearch] = await Promise.all([
    getServerI18n(),
    params,
    searchParams,
  ]);
  const target = await resolveSeoTarget(slug);

  if (!target) {
    notFound();
  }

  const page = parsePage(rawSearch);

  if (
    target.kind === "skill" &&
    slug.trim().toLowerCase() !== target.skill.canonicalSlug.toLowerCase()
  ) {
    const canonicalPath = `/viec-lam-it/${target.skill.canonicalSlug}`;
    permanentRedirect(page > 1 ? `${canonicalPath}?page=${page}` : canonicalPath);
  }

  const [result, allSkills, sessionResult] = await Promise.all([
    target.kind === "city"
      ? getCachedSearchPublicJobs(
          JSON.stringify({ city: target.location.slug, page, pageSize: 20, sort: "newest" })
        )
      : getCachedSearchPublicJobs(
          JSON.stringify({
            skills: [target.skill.canonicalSlug],
            page,
            pageSize: 20,
            sort: "newest",
          })
        ),
    runWithPublicDataCache(
      ["public-skills-active-counts"],
      PUBLIC_STATS_CACHE_TTL_SECONDS,
      () => listSkillsWithActiveCounts()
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

  const targetCityName =
    target.kind === "city" ? getLocationDisplayName(target.location, locale) : "";

  const heading =
    target.kind === "city"
      ? t("publicUi.itJobsInCity", { city: targetCityName })
      : t("publicUi.skillJobsInVietnam", { skill: target.skill.name });

  const description =
    target.kind === "city"
      ? t("seo.cityPageDescription", { city: targetCityName, count: result.total })
      : t("seo.skillPageDescription", { skill: target.skill.name, count: result.total });

  const searchHref =
    target.kind === "city"
      ? `/search?city=${target.location.slug}`
      : `/search?skills=${target.skill.canonicalSlug}`;

  const basePath = `/viec-lam-it/${target.canonicalSegment}`;
  const majorCities = VN_LOCATIONS.filter((loc) => !loc.isNationwide).slice(0, 5);
  const topSkills = allSkills.filter((s) => s.activeJobsCount > 0).slice(0, 8);

  return (
    <PublicShellServer>
      <div className="mx-auto max-w-[920px]">
        <nav aria-label="Breadcrumb" className="mb-4 flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
          <Link href="/" className="hover:text-[var(--accent-primary)]">
            {t("seo.breadcrumbHome")}
          </Link>
          <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          <Link href="/search" className="hover:text-[var(--accent-primary)]">
            {t("seo.breadcrumbJobs")}
          </Link>
          <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          <span className="font-medium text-[var(--text-primary)]">
            {target.kind === "city" ? targetCityName : target.skill.name}
          </span>
        </nav>

        <header className="mb-6">
          <h1 className="font-display text-[28px] font-bold leading-[1.15] tracking-[-0.01em] text-[var(--text-primary)] sm:text-[36px]">
            {heading}
          </h1>
          <p className="mt-2 max-w-[68ch] text-[15px] text-[var(--text-secondary)]">{description}</p>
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
          <Link href={searchHref} className="text-xs font-medium text-[var(--accent-primary)] hover:underline">
            {t("publicUi.advancedFilterSalaryLevel")}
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
              <Link href="/search" className={buttonVariants({ variant: "outline", size: "sm" })}>
                {t("publicUi.viewAllItJobs")}
              </Link>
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

        {/* Internal Cross-links */}
        <section className="mt-12 border-t border-[var(--border-default)] pt-8">
          <h2 className="mb-3 font-display text-lg font-semibold text-[var(--text-primary)]">
            {target.kind === "skill"
              ? t("publicUi.skillJobsByCityTitle", { skill: target.skill.name })
              : t("publicUi.topSkillsInCityTitle", { city: targetCityName })}
          </h2>
          <div className="flex flex-wrap gap-2">
            {target.kind === "skill"
              ? majorCities.map((loc) => (
                  <Link
                    key={loc.slug}
                    href={`/viec-lam-it/${target.skill.canonicalSlug}/${loc.slug}`}
                    className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] shadow-[0_1px_2px_rgba(9,9,11,0.03)] transition-colors duration-150 hover:border-[var(--accent-coral)] hover:text-[var(--accent-coral-text)]"
                  >
                    {t("publicUi.skillInCity", {
                      skill: target.skill.name,
                      city: getLocationDisplayName(loc, locale),
                    })}
                  </Link>
                ))
              : topSkills.map((skill) => {
                  const tone = getSkillCategoryTone(skill.category, skill.name);
                  return (
                    <Link
                      key={skill.id}
                      href={`/viec-lam-it/${skill.canonicalSlug}/${target.location.slug}`}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] shadow-[0_1px_2px_rgba(9,9,11,0.03)] transition-colors duration-150",
                        tone.hoverLight,
                      )}
                    >
                      <span className={cn("h-1.5 w-1.5 rounded-full", tone.dotLight)} aria-hidden="true" />
                      {t("publicUi.skillInCity", { skill: skill.name, city: targetCityName })}
                    </Link>
                  );
                })}
            <Link
              href="/viec-lam-it/remote"
              className="rounded-lg border border-[#bae6fd] bg-[var(--accent-sky-soft)]/50 px-3 py-1.5 text-xs font-medium text-[var(--accent-sky-text)] transition-colors duration-150 hover:bg-[var(--accent-sky-soft)]"
            >
              {t("publicUi.remoteItJobs")}
            </Link>
          </div>
        </section>
      </div>
    </PublicShellServer>
  );
}
