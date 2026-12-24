import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Bell,
  Building2,
  Calculator,
  Clock,
  Columns3,
  FileText,
  MapPin,
  Search,
  UserRound,
} from "lucide-react";
import { CompanyLogo } from "@/components/companies/company-logo";
import { PlayfulBentoGrid } from "@/components/home/playful-bento-grid";
import { PlayfulHeroHeadline } from "@/components/home/playful-hero-headline";
import { PlayfulHeroStage, type HeroDeckJob } from "@/components/home/playful-hero-stage";
import { HomeMarqueeBand, type MarqueeSkillLink } from "@/components/home/home-marquee-band";
import {
  HanoiTowerIcon,
  HcmTowerIcon,
  RemoteWaveIcon,
  VerifiedSealIcon,
} from "@/components/icons/craft-icons";
import { TechLogo } from "@/components/icons/tech-logos";
import { PublicShellServer } from "@/components/jobs/public-shell-server";
import { JobCard } from "@/components/jobs/job-card";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  getHomepageStats,
  listSkillsWithActiveCounts,
  searchPublicJobs,
} from "@/features/jobs/queries";
import {
  getPersonalizedJobsForCandidate,
  type PersonalizedJobsResult,
} from "@/features/jobs/recommendations";
import { RecommendedJobsSection } from "@/features/jobs/components/recommended-jobs-section";
import { listVerifiedCompanies } from "@/features/companies/queries";
import { formatSalaryDisplay } from "@/features/salary/calculator-2026";
import { getSkillCategoryTone } from "@/lib/brand-color";
import {
  getPortfolioDemoBadgeLabel,
  isPortfolioDemoOrg,
  isShowcaseOrg,
} from "@/lib/demo-showcase";
import { VN_LOCATIONS, formatCityLabel, getLocationDisplayName } from "@/lib/locations";
import { APP_URL_DEFAULT, FREE_ACTIVE_JOB_LIMIT } from "@/lib/constants";
import { getServerI18n } from "@/lib/i18n-server";
import { getOptionalRequestSession } from "@/lib/request-session";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { locale, t } = await getServerI18n();
  return {
    title: t("seo.homeTitle"),
    description: t("seo.homeDescription"),
    alternates: {
      canonical: APP_URL_DEFAULT,
    },
    openGraph: {
      title: t("seo.homeTitle"),
      description: t("seo.homeDescription"),
      siteName: t("common.brand"),
      locale: locale === "en" ? "en_US" : "vi_VN",
      type: "website",
      url: "/",
    },
    twitter: {
      card: "summary_large_image",
      title: t("seo.homeTitle"),
      description: t("seo.homeDescription"),
    },
  };
}

// Fallback stack for a freshly launched DB: links into full-text search so
// they never 404 even before SEO skill pages have active jobs.
const FALLBACK_STACK = [
  "TypeScript",
  "Next.js",
  "Go",
  "Rust",
  "Kubernetes",
  "PostgreSQL",
  "Python AI",
  "React Native",
  "DevOps",
  "Java Spring",
  "Flutter",
  "Data Engineering",
];

const QUICK_CHIPS = [
  {
    href: "/viec-lam-it/remote",
    labelKey: "homeUi.chipRemote" as const,
    icon: RemoteWaveIcon,
    hoverClass: "hover:border-[#7dd3fc] hover:bg-[#f0f9ff]",
  },
  {
    href: "/viec-lam-it/tai-ho-chi-minh",
    labelKey: "homeUi.chipHcm" as const,
    icon: HcmTowerIcon,
    hoverClass: "hover:border-[#fdba74] hover:bg-[#fff7ed]",
  },
  {
    href: "/viec-lam-it/tai-ha-noi",
    labelKey: "homeUi.chipHanoi" as const,
    icon: HanoiTowerIcon,
    hoverClass: "hover:border-[#6ee7b7] hover:bg-[#ecfdf5]",
  },
];

function formatNumberTrimmed(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function SectionHeading({
  title,
  badge,
  description,
  action,
}: {
  title: string;
  badge?: ReactNode;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-[60ch]">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="font-display text-[26px] font-bold leading-[1.25] tracking-[-0.012em] text-[var(--text-primary)] sm:text-[31px]">
            {title}
          </h2>
          {badge}
        </div>
        {description ? (
          <p className="mt-2.5 text-[15px] leading-relaxed text-[var(--text-secondary)]">{description}</p>
        ) : null}
      </div>
      {action}
    </div>
  );
}

export default async function HomePage() {
  const [{ locale, t }, stats, featuredJobsResult, allSkills, verifiedCompaniesResult] =
    await Promise.all([
      getServerI18n(),
      getHomepageStats(),
      searchPublicJobs({ page: 1, pageSize: 6, sort: "newest" }),
      listSkillsWithActiveCounts(),
      listVerifiedCompanies({ page: 1, pageSize: 4 }),
    ]);

  let personalizedJobs: PersonalizedJobsResult | null = null;
  try {
    const session = await getOptionalRequestSession();
    if (session?.user?.id) {
      personalizedJobs = await getPersonalizedJobsForCandidate(session.user.id, { limit: 4 });
    }
  } catch {
    personalizedJobs = null;
  }

  const popularSkills = allSkills
    .filter((skill) => skill.activeJobsCount > 0 || skill.isFeaturedSeo)
    .slice(0, 10);

  // Marquee row 1: real SEO skill pages first, topped up with search links.
  const marqueeSkills: MarqueeSkillLink[] = popularSkills.map((skill) => ({
    label: skill.name,
    href: `/viec-lam-it/${skill.canonicalSlug}`,
    category: skill.category,
  }));
  const seenLabels = new Set(marqueeSkills.map((skill) => skill.label.toLowerCase()));
  for (const label of FALLBACK_STACK) {
    if (marqueeSkills.length >= 14) {
      break;
    }
    if (!seenLabels.has(label.toLowerCase())) {
      seenLabels.add(label.toLowerCase());
      marqueeSkills.push({ label, href: `/search?q=${encodeURIComponent(label)}` });
    }
  }

  const hasLiveJobs = stats.activeJobsCount > 0;
  const hasShowcaseData = featuredJobsResult.items.some((job) =>
    isShowcaseOrg(job.organization.slug)
  );
  // Build rotating Hero deck with company diversity first so users see real
  // open roles cycle smoothly with their actual logos, salaries, and links.
  const heroPool: typeof featuredJobsResult.items = [];
  const seenHeroOrgs = new Set<string>();
  for (const job of featuredJobsResult.items) {
    if (!seenHeroOrgs.has(job.organization.slug)) {
      seenHeroOrgs.add(job.organization.slug);
      heroPool.push(job);
    }
  }
  for (const job of featuredJobsResult.items) {
    if (heroPool.length >= 6) {
      break;
    }
    if (!heroPool.some((item) => item.id === job.id)) {
      heroPool.push(job);
    }
  }
  const heroDeckJobs: HeroDeckJob[] = heroPool.slice(0, 6).map((job) => {
    const salary = formatSalaryDisplay(
      {
        salaryCurrency: job.salaryCurrency,
        salaryType: job.salaryType,
        salaryMin: job.salaryMin,
        salaryMax: job.salaryMax,
        isNegotiable: job.isNegotiable,
      },
      locale,
    );
    const mustHaveSkills = job.skills.filter((skill) => skill.requirementType === "must_have");
    const chosenSkills = (mustHaveSkills.length > 0 ? mustHaveSkills : job.skills).slice(0, 4);
    return {
      id: job.id,
      href: `/jobs/${job.slug}`,
      title: job.title,
      companyName: job.organization.name,
      companySlug: job.organization.slug,
      companyLogoUrl: job.organization.logoUrl,
      hasVerifiedDomain: job.organization.hasVerifiedDomain,
      isPortfolioDemo: isPortfolioDemoOrg(job.organization.slug),
      locationLabel: `${formatCityLabel(job.citySlug, locale)} · ${t(`jobs.workingForms.${job.workingForm}`)}`,
      salaryPrimary: salary.primaryText,
      salarySubtext: salary.typeLabel
        ? t("homeUi.salarySubtextWithType", { type: salary.typeLabel })
        : t("homeUi.salarySubtextNegotiable"),
      skills: chosenSkills.map((skill) => ({ name: skill.name, category: skill.category })),
    };
  });
  const slaDisplay =
    stats.avgResponseRate !== null && stats.medianResponseHours !== null
      ? `${formatNumberTrimmed(stats.avgResponseRate)}% · ~${formatNumberTrimmed(stats.medianResponseHours)}h`
      : t("homeUi.slaCollecting");

  const fullHeroTitle = t("home.heroTitle");
  const commaIdx = fullHeroTitle.indexOf(", ");
  const heroTitleLead = commaIdx !== -1 ? fullHeroTitle.slice(0, commaIdx + 1) : fullHeroTitle;

  return (
    <PublicShellServer heroTone="light" fullBleed>
      {/* ------------------------------------------------------------ */}
      {/* Split 2-Column Playful Kinetic Daylight Hero + Marquee        */}
      {/* ------------------------------------------------------------ */}
      <div className="vn-daylight-hero relative isolate overflow-hidden border-b border-[var(--border-default)] text-[var(--text-primary)]">
        <div aria-hidden="true" className="vn-daylight-mesh pointer-events-none absolute inset-0 -z-10" />

        <section className="mx-auto grid w-full max-w-[1200px] items-center gap-10 px-4 pb-12 pt-10 sm:px-6 sm:pb-16 sm:pt-14 lg:grid-cols-[1.08fr_0.92fr] lg:gap-12 lg:px-8 lg:pt-16">
          {/* Left column: playful rotating headline + elevated search + chips */}
          <div className="text-left">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-[#a7f3d0] bg-white px-3.5 py-1.5 text-xs font-semibold text-[var(--status-success-text)] shadow-[0_2px_10px_-4px_rgba(5,150,105,0.22)]">
              <span className="h-2 w-2 rounded-full bg-[var(--accent-signal)]" aria-hidden="true" />
              <span>{t("homeUi.heroBadge")}</span>
            </div>

            <PlayfulHeroHeadline lead={heroTitleLead} />

            <p className="mt-6 max-w-[52ch] text-base leading-relaxed text-[var(--text-secondary)] sm:text-[17px]">
              {t("home.heroSubtitle")}
            </p>

            <form
              action="/search"
              method="get"
              role="search"
              className="mt-7 flex flex-col gap-1.5 rounded-2xl border border-[#e2e8f0] bg-white p-1.5 shadow-[0_20px_50px_-24px_rgba(15,23,42,0.16),0_0_0_1px_rgba(15,23,42,0.03)] sm:flex-row sm:items-center"
            >
              <div className="relative min-w-0 flex-1">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <input
                  type="search"
                  name="q"
                  placeholder={t("jobs.searchPlaceholder")}
                  aria-label={t("jobs.searchTitle")}
                  className="h-12 w-full rounded-xl bg-transparent pl-10 pr-3 text-[15px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors duration-150 hover:bg-[var(--bg-subtle)]/60"
                />
              </div>

              <div className="relative sm:w-52">
                <MapPin
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <select
                  name="city"
                  aria-label={t("jobs.cityLabel")}
                  defaultValue=""
                  className="flex h-12 w-full cursor-pointer items-center whitespace-nowrap truncate rounded-xl border-t border-[var(--border-default)] bg-transparent pl-9 pr-3 text-sm leading-normal text-[var(--text-primary)] transition-colors duration-150 hover:bg-[var(--bg-subtle)]/60 sm:rounded-l-none sm:border-l sm:border-t-0 [&>option]:bg-white [&>option]:text-[var(--text-primary)]"
                >
                  <option value="">{t("jobs.allCities")}</option>
                  {VN_LOCATIONS.map((loc) => (
                    <option key={loc.slug} value={loc.slug}>
                      {getLocationDisplayName(loc, locale)}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                className={cn(buttonVariants({ size: "lg" }), "h-12 shrink-0 rounded-xl px-5")}
              >
                <Search className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("jobs.searchButton")}</span>
              </button>
            </form>

            <nav aria-label={t("homeUi.quickExploreAria")} className="mt-4 flex flex-wrap items-center gap-2">
              {QUICK_CHIPS.map(({ href, labelKey, icon: Icon, hoverClass }) => (
                <Link
                  key={href}
                  href={href}
                  prefetch={false}
                  className={cn(
                    "vn-spring-lift inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--border-default)] bg-white/95 px-3.5 text-sm font-medium text-[var(--text-secondary)] shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:text-[var(--text-primary)] hover:shadow-sm",
                    hoverClass,
                  )}
                >
                  <Icon className="h-4 w-4" />
                  <span>{t(labelKey)}</span>
                </Link>
              ))}
            </nav>
          </div>

          {/* Right column: playful layered cards + floating stickers */}
          <PlayfulHeroStage jobs={heroDeckJobs} />
        </section>

        <div className="border-t border-[var(--border-default)]/70 bg-white/95 py-6">
          <div className="mx-auto w-full max-w-[1200px] px-4 sm:px-6 lg:px-8">
            <HomeMarqueeBand skills={marqueeSkills} />
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------------ */}
      {/* Architectural Zinc reading zone + Interactive Bento Grid      */}
      {/* ------------------------------------------------------------ */}
      <div className="bg-[var(--bg-canvas)]">
        <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-16 px-4 py-14 sm:px-6 lg:px-8">
          <PlayfulBentoGrid />
          {hasLiveJobs ? (
            <>
              <section
                aria-label={t("homeUi.transparencyAria")}
                className="vn-reveal grid divide-y divide-[var(--border-default)] rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-[var(--shadow-crisp)] sm:grid-cols-3 sm:divide-x sm:divide-y-0"
              >
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 px-5 py-4">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--accent-primary)]" aria-hidden="true" />
                  <span className="whitespace-nowrap text-2xl font-bold tracking-[-0.01em] tabular-nums text-[var(--accent-primary)]">
                    {stats.activeJobsCount}
                  </span>
                  <span className="text-sm text-[var(--text-secondary)]">{t("homeUi.kpiActiveJobs")}</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 px-5 py-4">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--accent-sky)]" aria-hidden="true" />
                  <span className="whitespace-nowrap text-2xl font-bold tracking-[-0.01em] tabular-nums text-[var(--accent-sky-text)]">
                    {stats.verifiedOrgsCount}
                  </span>
                  <span className="text-sm text-[var(--text-secondary)]">{t("homeUi.kpiVerifiedOrgs")}</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 px-5 py-4">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--accent-coral)]" aria-hidden="true" />
                  <span className="whitespace-nowrap text-xl font-bold tracking-[-0.01em] tabular-nums text-[var(--accent-coral-text)] lg:text-2xl">
                    {slaDisplay}
                  </span>
                  <span className="whitespace-nowrap text-sm text-[var(--text-secondary)]">
                    {t("homeUi.kpiResponse90d")}
                  </span>
                </div>
              </section>

              {personalizedJobs && personalizedJobs.hasProfileSignal && personalizedJobs.items.length > 0 ? (
                <RecommendedJobsSection
                  items={personalizedJobs.items}
                  hasProfileSignal={personalizedJobs.hasProfileSignal}
                  variant="home"
                  className="vn-reveal"
                />
              ) : null}

              <section aria-label={t("homeUi.featuredJobsAria")} className="vn-reveal">
                <SectionHeading
                  title={t("homeUi.featuredJobsTitle")}
                  badge={
                    hasShowcaseData ? (
                      <Badge
                        variant="sky"
                        title={t("homeUi.betaShowcaseTitle")}
                      >
                        {t("homeUi.betaShowcaseBadge")}
                      </Badge>
                    ) : null
                  }
                  description={t("homeUi.featuredJobsDesc")}
                  action={
                    <Link href="/search" className={buttonVariants({ variant: "outline", size: "sm" })}>
                      <span>{t("homeUi.viewAll")}</span>
                      <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    </Link>
                  }
                />
                <div className="grid gap-4 md:grid-cols-2">
                  {featuredJobsResult.items.map((job) => (
                    <JobCard key={job.id} job={job} layout="grid" />
                  ))}
                </div>
              </section>
            </>
          ) : (
            <section aria-label={t("homeUi.getStartedAria")} className="vn-reveal">
              <SectionHeading
                title={t("homeUi.getStartedTitle")}
                description={t("homeUi.getStartedDesc")}
              />
              <div className="grid gap-4 md:grid-cols-2">
                <article className="flex flex-col gap-5 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-raised)] sm:p-7">
                  <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[var(--accent-sky)]">
                    <UserRound className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="font-display text-[22px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                      {t("homeUi.forCandidatesTitle")}
                    </h3>
                    <p className="mt-1.5 text-[15px] leading-relaxed text-[var(--text-secondary)]">
                      {t("homeUi.forCandidatesDesc")}
                    </p>
                  </div>
                  <ul className="flex flex-col gap-2.5 text-[15px] text-[var(--text-secondary)]">
                    <li className="flex items-center gap-2.5">
                      <FileText className="h-4 w-4 text-[var(--accent-sky)]" strokeWidth={1.75} aria-hidden="true" />
                      {t("homeUi.forCandidatesBullet1")}
                    </li>
                    <li className="flex items-center gap-2.5">
                      <Bell className="h-4 w-4 text-[var(--accent-sky)]" strokeWidth={1.75} aria-hidden="true" />
                      {t("homeUi.forCandidatesBullet2")}
                    </li>
                    <li className="flex items-center gap-2.5">
                      <Calculator className="h-4 w-4 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
                      <Link href="/salary" className="underline-offset-4 hover:text-[var(--accent-primary)] hover:underline">
                        {t("homeUi.forCandidatesBullet3")}
                      </Link>
                    </li>
                  </ul>
                  <Link
                    href="/auth/sign-up?next=%2Fcandidate"
                    className={cn(buttonVariants({ size: "lg" }), "mt-auto self-start")}
                  >
                    {t("homeUi.forCandidatesCta")}
                    <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </Link>
                </article>

                <article className="flex flex-col gap-5 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-raised)] sm:p-7">
                  <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#fed7aa] bg-[var(--accent-coral-soft)] text-[var(--accent-coral)]">
                    <Columns3 className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="font-display text-[22px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                      {t("homeUi.forEmployersTitle")}
                    </h3>
                    <p className="mt-1.5 text-[15px] leading-relaxed text-[var(--text-secondary)]">
                      {t("homeUi.forEmployersDesc")}
                    </p>
                  </div>
                  <ul className="flex flex-col gap-2.5 text-[15px] text-[var(--text-secondary)]">
                    <li className="flex items-center gap-2.5">
                      <VerifiedSealIcon className="h-4 w-4" />
                      {t("homeUi.forEmployersBullet1")}
                    </li>
                    <li className="flex items-center gap-2.5">
                      <Clock className="h-4 w-4 text-[var(--accent-coral)]" strokeWidth={1.75} aria-hidden="true" />
                      {t("homeUi.forEmployersBullet2")}
                    </li>
                    <li className="flex items-center gap-2.5">
                      <Building2 className="h-4 w-4 text-[var(--accent-coral)]" strokeWidth={1.75} aria-hidden="true" />
                      <span>
                        <span className="font-mono tabular-nums">{FREE_ACTIVE_JOB_LIMIT}</span>{" "}
                        {t("homeUi.forEmployersBullet3Suffix")}
                      </span>
                    </li>
                  </ul>
                  <Link
                    href="/auth/sign-up?next=%2Fworkspace"
                    className={cn(buttonVariants({ variant: "mono", size: "lg" }), "mt-auto self-start")}
                  >
                    {t("homeUi.forEmployersCta")}
                    <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </Link>
                </article>
              </div>
            </section>
          )}

          {popularSkills.length > 0 ? (
            <section aria-label={t("homeUi.popularSkillsAria")} className="vn-reveal">
              <SectionHeading
                title={t("homeUi.popularSkillsTitle")}
                action={
                  <Link href="/search" className="text-sm font-semibold text-[var(--accent-primary)] hover:underline">
                    {t("homeUi.openFullFilters")}
                  </Link>
                }
              />
              <div className="flex flex-wrap gap-2">
                {popularSkills.map((skill) => {
                  const tone = getSkillCategoryTone(skill.category, skill.name);
                  return (
                    <Link
                      key={skill.id}
                      href={`/viec-lam-it/${skill.canonicalSlug}`}
                      prefetch={false}
                      className={cn(
                        "inline-flex items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-2 text-sm font-medium text-[var(--text-primary)] shadow-[0_1px_2px_rgba(9,9,11,0.04)] transition-colors duration-150",
                        tone.hoverLight,
                      )}
                    >
                      <TechLogo name={skill.name} category={skill.category} className="h-4 w-4" />
                      <span>{skill.name}</span>
                      <span className="rounded-md bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-xs tabular-nums text-[var(--text-muted)]">
                        {skill.activeJobsCount}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </section>
          ) : null}

          {verifiedCompaniesResult.items.length > 0 ? (
            <section aria-label={t("homeUi.verifiedCompaniesAria")} className="vn-reveal">
              <SectionHeading
                title={t("homeUi.verifiedCompaniesTitle")}
                description={t("companies.subtitle")}
                action={
                  <Link href="/companies" className={buttonVariants({ variant: "outline", size: "sm" })}>
                    <Building2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    <span>{t("homeUi.companyDirectory")}</span>
                  </Link>
                }
              />
              <div className="grid gap-4 sm:grid-cols-2">
                {verifiedCompaniesResult.items.map((company) => {
                  const trust = company.trustMetrics;
                  const qualified =
                    Boolean(trust?.sampleQualified) &&
                    trust?.responseRate90d !== null &&
                    trust?.medianResponseHours90d !== null;

                  return (
                    <Link
                      key={company.id}
                      href={`/companies/${company.slug}`}
                      prefetch={false}
                      className="vn-spring-lift group flex flex-col justify-between gap-3 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-crisp)] hover:border-[#bae6fd] hover:shadow-[var(--shadow-raised)]"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-start gap-3">
                          <CompanyLogo
                            name={company.name}
                            slug={company.slug}
                            logoUrl={company.logoUrl}
                            size="sm"
                            interactive
                            decorative
                          />
                          <div className="min-w-0 space-y-1">
                            <h3 className="truncate text-base font-semibold leading-snug text-[var(--text-primary)]">
                              {company.name}
                            </h3>
                            <p className="flex items-center gap-1.5 text-[13px] leading-relaxed text-[var(--text-muted)]">
                              <MapPin className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                              <span className="truncate">
                                {company.citySlug
                                  ? formatCityLabel(company.citySlug, locale)
                                  : t("homeUi.vietnamLabel")}
                                {company.companyModel
                                  ? ` · ${t(`companies.models.${company.companyModel}`)}`
                                  : ""}
                              </span>
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                          {company.hasVerifiedDomain ? (
                            <Badge variant="sky">
                              <VerifiedSealIcon className="h-3.5 w-3.5" />
                              Verified
                            </Badge>
                          ) : null}
                          {isPortfolioDemoOrg(company.slug) ? (
                            <Badge variant="outline" className="text-[var(--text-muted)]">
                              {getPortfolioDemoBadgeLabel(locale)}
                            </Badge>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex items-center justify-between border-t border-[var(--border-default)] pt-3 text-[13px]">
                        <span className="font-semibold tabular-nums text-[var(--accent-primary)]">
                          {t("companies.openJobsCount", { count: company.activeJobsCount })}
                        </span>
                        {qualified ? (
                          <span className="inline-flex items-center gap-1 font-medium tabular-nums text-[var(--accent-coral-text)]">
                            <Clock className="h-3.5 w-3.5 text-[var(--accent-coral)]" strokeWidth={1.75} aria-hidden="true" />
                            <span>
                              {formatNumberTrimmed(trust!.responseRate90d!)}% · ~
                              {formatNumberTrimmed(trust!.medianResponseHours90d!)}h
                            </span>
                          </span>
                        ) : (
                          <span className="text-[var(--text-muted)]">{t("homeUi.slaCollectingFull")}</span>
                        )}
                      </div>
                    </Link>
                  );
                })}
              </div>
            </section>
          ) : null}
          {/* -------------------------------------------------------- */}
          {/* Playful Rounded Daylight CTA Card                         */}
          {/* -------------------------------------------------------- */}
          <section className="vn-daylight-hero relative isolate overflow-hidden rounded-[28px] border border-[#e2e8f0] px-6 py-14 text-center shadow-[0_24px_60px_-34px_rgba(15,23,42,0.16)] sm:px-10 sm:py-16">
            <div
              aria-hidden="true"
              className="vn-daylight-mesh pointer-events-none absolute inset-0 -z-10"
            />
            <span
              aria-hidden="true"
              className="hidden rounded-full border border-[#a7f3d0] bg-[#ecfdf5] px-3 py-1 text-xs font-semibold tabular-nums text-[#065f46] shadow-xs sm:inline-flex"
            >
              {t("homeUi.ctaBadge")}
            </span>
            <div className="mx-auto mt-5 flex max-w-[60ch] flex-col items-center gap-5">
              <h2 className="font-display text-[26px] font-extrabold leading-[1.24] tracking-[-0.015em] text-[var(--text-primary)] sm:text-[36px]">
                {t("home.ctaTitle")}
              </h2>
              <p className="max-w-[50ch] text-base leading-relaxed text-[var(--text-secondary)]">
                {t("home.ctaSubtitle")}
              </p>
              <div className="mt-1 flex flex-wrap items-center justify-center gap-4">
                <Link
                  href="/auth/sign-up"
                  className={cn(buttonVariants({ size: "lg" }), "vn-spring-lift rounded-xl px-6")}
                >
                  {t("homeUi.ctaSignUp")}
                  <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                </Link>
                <Link
                  href="/search"
                  className={cn(buttonVariants({ variant: "outline", size: "lg" }), "rounded-xl bg-white/90 px-5")}
                >
                  {t("homeUi.ctaBrowseJobs")}
                </Link>
              </div>
            </div>
          </section>
        </div>
      </div>
    </PublicShellServer>
  );
}
