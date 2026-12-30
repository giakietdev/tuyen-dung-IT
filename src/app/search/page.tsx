import type { Metadata } from "next";
import Link from "next/link";
import { Briefcase, ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import { PublicShellServer } from "@/components/jobs/public-shell-server";
import { FilterBar } from "@/components/jobs/filter-bar";
import { JobCard } from "@/components/jobs/job-card";
import { Card, CardContent } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { JobAlertForm } from "@/features/candidate/engagement/components/job-alert-form";
import { getSavedJobIds } from "@/features/candidate/engagement/queries";
import {
  parseJobSearchParams,
  serializeJobSearchParams,
  type JobSearchFilters,
} from "@/features/jobs/schemas";
import { getCachedSearchPublicJobs, listSkillsWithActiveCounts } from "@/features/jobs/queries";
import { APP_URL_DEFAULT, PUBLIC_STATS_CACHE_TTL_SECONDS } from "@/lib/constants";
import { getServerI18n } from "@/lib/i18n-server";
import { runWithPublicDataCache } from "@/lib/public-cache";
import { getOptionalRequestSession } from "@/lib/request-session";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

type RawSearchParams = Promise<Record<string, string | string[] | undefined>>;

function countActiveFilterFacets(filters: JobSearchFilters): number {
  let count = 0;
  if (filters.q.length > 0) count += 1;
  if (filters.skills.length > 0) count += filters.skills.length;
  if (filters.level.length > 0) count += 1;
  if (filters.workingForm.length > 0) count += 1;
  if (filters.city !== null) count += 1;
  if (filters.salaryMinVnd !== null) count += 1;
  if (filters.salaryMaxVnd !== null) count += 1;
  if (filters.verifiedDomainOnly) count += 1;
  if (filters.companySlug !== null) count += 1;
  return count;
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: RawSearchParams;
}): Promise<Metadata> {
  const [{ t }, raw] = await Promise.all([getServerI18n(), searchParams]);
  const filters = parseJobSearchParams(raw);
  const result = await getCachedSearchPublicJobs(JSON.stringify(filters));
  const activeFacets = countActiveFilterFacets(filters);
  const shouldNoindex = activeFacets > 1 || result.total === 0;

  return {
    title: filters.q ? t("publicUi.searchMetaQuery", { q: filters.q }) : t("seo.searchMetaTitle"),
    description: t("seo.searchMetaDescription"),
    alternates: {
      canonical: `${APP_URL_DEFAULT}/search`,
    },
    robots: shouldNoindex
      ? { index: false, follow: true }
      : { index: true, follow: true },
  };
}

export default async function SearchPage({
  searchParams,
}: {
  searchParams: RawSearchParams;
}) {
  const [{ t }, raw] = await Promise.all([getServerI18n(), searchParams]);
  const filters = parseJobSearchParams(raw);

  const [result, skillsOptions, session] = await Promise.all([
    getCachedSearchPublicJobs(JSON.stringify(filters)),
    runWithPublicDataCache(
      ["public-skills-active-counts"],
      PUBLIC_STATS_CACHE_TTL_SECONDS,
      () => listSkillsWithActiveCounts()
    ),
    getOptionalRequestSession(),
  ]);

  const sessionUser = session?.user
    ? { id: session.user.id, email: session.user.email }
    : null;

  const savedJobIdList = sessionUser
    ? await getSavedJobIds(
        sessionUser.id,
        result.items.map((item) => item.id),
      )
    : [];
  const savedJobIds = new Set(savedJobIdList);

  const buildPageHref = (targetPage: number): string => {
    const qs = serializeJobSearchParams({
      ...result.appliedFilters,
      page: targetPage,
    });
    return qs ? `/search?${qs}` : "/search";
  };

  return (
    <PublicShellServer>
      <div className="mx-auto max-w-[1160px]">
        <header className="mb-6">
          <h1 className="font-display text-[28px] font-bold leading-[1.15] tracking-[-0.01em] text-[var(--text-primary)] sm:text-[34px]">
            {t("jobs.searchTitle")}
          </h1>
          <p className="mt-1.5 max-w-[64ch] text-[15px] text-[var(--text-secondary)]">
            {t("publicUi.searchSubtitle")}
          </p>
        </header>

        <FilterBar
          filters={result.appliedFilters}
          skillsOptions={skillsOptions.map((s) => ({
            name: s.name,
            canonicalSlug: s.canonicalSlug,
            activeJobsCount: s.activeJobsCount,
          }))}
        />

        <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start">
          <div>
            <div className="flex items-center justify-between gap-2 text-sm">
              <p className="inline-flex items-center gap-2 font-medium tabular-nums text-[var(--text-primary)]">
                <span className="h-2 w-2 rounded-full bg-[var(--accent-primary)]" aria-hidden="true" />
                {t("jobs.resultsCount", { count: result.total })}
              </p>
              {result.totalPages > 1 ? (
                <p className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                  {t("common.pageOf", { page: result.page, total: result.totalPages })}
                </p>
              ) : null}
            </div>

            {result.items.length > 0 ? (
              <div className="mt-4 flex flex-col gap-3">
                {result.items.map((job) => (
                  <JobCard
                    key={job.id}
                    job={job}
                    showSaveButton
                    showCompareButton
                    isSignedIn={Boolean(sessionUser)}
                    isSaved={savedJobIds.has(job.id)}
                    returnPath="/search"
                  />
                ))}
              </div>
            ) : (
              <Card className="mt-4">
                <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
                  <Briefcase className="h-9 w-9 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
                  <h2 className="text-base font-semibold text-[var(--text-primary)]">
                    {t("jobs.emptyTitle")}
                  </h2>
                  <p className="max-w-md text-sm text-[var(--text-secondary)]">
                    {t("jobs.emptyDescription")}
                  </p>
                  <Link
                    href="/search"
                    className={cn(buttonVariants({ variant: "outline", size: "default" }), "mt-2")}
                  >
                    <RotateCcw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    <span>{t("jobs.resetFilters")}</span>
                  </Link>
                </CardContent>
              </Card>
            )}

            {/* Pagination */}
            {result.totalPages > 1 ? (
              <nav
                aria-label={t("publicUi.paginationAria")}
                className="mt-8 flex items-center justify-between border-t border-[var(--border-default)] pt-5"
              >
                {result.page > 1 ? (
                  <Link
                    href={buildPageHref(result.page - 1)}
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
                    href={buildPageHref(result.page + 1)}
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

          <aside className="lg:sticky lg:top-24">
            <JobAlertForm
              compact
              isSignedIn={Boolean(sessionUser)}
              defaultEmail={sessionUser?.email ?? null}
              filters={{
                q: result.appliedFilters.q,
                skills: result.appliedFilters.skills,
                level: result.appliedFilters.level,
                workingForm: result.appliedFilters.workingForm,
                city: result.appliedFilters.city,
                salaryMinVnd: result.appliedFilters.salaryMinVnd,
                salaryMaxVnd: result.appliedFilters.salaryMaxVnd,
                verifiedDomainOnly: result.appliedFilters.verifiedDomainOnly,
                companySlug: result.appliedFilters.companySlug,
              }}
            />
          </aside>
        </div>
      </div>
    </PublicShellServer>
  );
}
