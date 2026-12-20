import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { ChevronRight, ChevronLeft, Info, Briefcase } from "lucide-react";
import { PublicShellServer } from "@/components/jobs/public-shell-server";
import { JobCard } from "@/components/jobs/job-card";
import { Card, CardContent } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { getSavedJobIds } from "@/features/candidate/engagement/queries";
import {
  getSkillBySlug,
  listSkillsWithActiveCounts,
  searchPublicJobs,
} from "@/features/jobs/queries";
import { auth } from "@/lib/auth";
import { APP_URL_DEFAULT, SEO_INDEX_MIN_JOBS } from "@/lib/constants";
import { getSkillCategoryTone } from "@/lib/brand-color";
import { VN_LOCATIONS, getLocationBySlug } from "@/lib/locations";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

type SeoSlugParams = Promise<{ slug: string }>;
type SeoSearchParams = Promise<Record<string, string | string[] | undefined>>;

function parsePage(raw: Record<string, string | string[] | undefined>): number {
  const value = Array.isArray(raw.page) ? raw.page[0] : raw.page;
  const parsed = Number.parseInt(value ?? "1", 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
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

  const skill = await getSkillBySlug(normalized);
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
  const { slug } = await params;
  const target = await resolveSeoTarget(slug);

  if (!target) {
    return {
      title: "Không tìm thấy trang",
      robots: { index: false, follow: false },
    };
  }

  const result =
    target.kind === "city"
      ? await searchPublicJobs({ city: target.location.slug, page: 1, pageSize: 1 })
      : await searchPublicJobs({ skills: [target.skill.canonicalSlug], page: 1, pageSize: 1 });

  const title =
    target.kind === "city"
      ? t("seo.cityPageTitle", { city: target.location.name })
      : t("seo.skillPageTitle", { skill: target.skill.name });

  const description =
    target.kind === "city"
      ? t("seo.cityPageDescription", { city: target.location.name, count: result.total })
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
  const [{ slug }, rawSearch] = await Promise.all([params, searchParams]);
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
      ? searchPublicJobs({ city: target.location.slug, page, pageSize: 20, sort: "newest" })
      : searchPublicJobs({ skills: [target.skill.canonicalSlug], page, pageSize: 20, sort: "newest" }),
    listSkillsWithActiveCounts(),
    auth.api.getSession({ headers: await headers() }).catch(() => null),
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

  const heading =
    target.kind === "city"
      ? `Việc làm IT tại ${target.location.name}`
      : `Việc làm ${target.skill.name} tại Việt Nam`;

  const description =
    target.kind === "city"
      ? t("seo.cityPageDescription", { city: target.location.name, count: result.total })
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
            {target.kind === "city" ? target.location.name : target.skill.name}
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
            Lọc nâng cao theo lương &amp; cấp bậc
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
                Xem tất cả việc làm IT
              </Link>
            </CardContent>
          </Card>
        )}

        {result.totalPages > 1 ? (
          <nav
            aria-label="Phân trang"
            className="mt-8 flex items-center justify-between border-t border-[var(--border-default)] pt-5"
          >
            {result.page > 1 ? (
              <Link
                href={result.page - 1 === 1 ? basePath : `${basePath}?page=${result.page - 1}`}
                className={buttonVariants({ variant: "outline", size: "default" })}
              >
                <ChevronLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Trang trước</span>
              </Link>
            ) : (
              <span />
            )}
            <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
              Trang {result.page} / {result.totalPages}
            </span>
            {result.page < result.totalPages ? (
              <Link
                href={`${basePath}?page=${result.page + 1}`}
                className={buttonVariants({ variant: "outline", size: "default" })}
              >
                <span>Trang sau</span>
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
              ? `Việc làm ${target.skill.name} theo thành phố`
              : `Kỹ năng IT nổi bật tại ${target.location.name}`}
          </h2>
          <div className="flex flex-wrap gap-2">
            {target.kind === "skill"
              ? majorCities.map((loc) => (
                  <Link
                    key={loc.slug}
                    href={`/viec-lam-it/${target.skill.canonicalSlug}/${loc.slug}`}
                    className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] shadow-[0_1px_2px_rgba(9,9,11,0.03)] transition-colors duration-150 hover:border-[var(--accent-coral)] hover:text-[var(--accent-coral-text)]"
                  >
                    {target.skill.name} tại {loc.name}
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
                      {skill.name} tại {target.location.name}
                    </Link>
                  );
                })}
            <Link
              href="/viec-lam-it/remote"
              className="rounded-lg border border-[#bae6fd] bg-[var(--accent-sky-soft)]/50 px-3 py-1.5 text-xs font-medium text-[var(--accent-sky-text)] transition-colors duration-150 hover:bg-[var(--accent-sky-soft)]"
            >
              Việc làm IT Remote
            </Link>
          </div>
        </section>
      </div>
    </PublicShellServer>
  );
}
