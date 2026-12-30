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
import { CandidateToolkitSection } from "@/components/home/candidate-toolkit-section";
import { HomeJobsShowcase } from "@/components/home/home-jobs-showcase";
import { LiveStackPulse } from "@/components/home/live-stack-pulse";
import { NeoHeroHeadline } from "@/components/home/neo-hero-headline";
import { NeoTechMarquee, type NeoMarqueeSkillLink } from "@/components/home/neo-tech-marquee";
import {
  HanoiTowerIcon,
  HcmTowerIcon,
  RemoteWaveIcon,
  VerifiedSealIcon,
} from "@/components/icons/craft-icons";
import { PublicShellServer } from "@/components/jobs/public-shell-server";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { buildStackPulseData } from "@/features/home/stack-pulse";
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
import {
  getPortfolioDemoBadgeLabel,
  isPortfolioDemoOrg,
  isShowcaseOrg,
} from "@/lib/demo-showcase";
import { VN_LOCATIONS, formatCityLabel, getLocationDisplayName } from "@/lib/locations";
import {
  APP_URL_DEFAULT,
  FREE_ACTIVE_JOB_LIMIT,
  PUBLIC_STATS_CACHE_TTL_SECONDS,
} from "@/lib/constants";
import { getServerI18n } from "@/lib/i18n-server";
import { runWithPublicDataCache } from "@/lib/public-cache";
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

// Fallback tech stack for freshly launched DBs so the marquee never 404s.
const FALLBACK_MARQUEE_STACK = [
  "TypeScript",
  "Next.js",
  "Go",
  "Python",
  "React",
  "Node.js",
  "Kubernetes",
  "Docker",
  "PostgreSQL",
  "AWS",
  "Java",
  "Rust",
  "Flutter",
  "DevOps",
];

const QUICK_CHIPS = [
  {
    href: "/viec-lam-it/remote",
    labelKey: "homeUi.chipRemote" as const,
    icon: RemoteWaveIcon,
    toneClass:
      "border-[#bae6fd] bg-[#f0f9ff]/90 text-[#075985] hover:border-[#38bdf8] hover:bg-[#e0f2fe]",
  },
  {
    href: "/viec-lam-it/tai-ho-chi-minh",
    labelKey: "homeUi.chipHcm" as const,
    icon: HcmTowerIcon,
    toneClass:
      "border-[#fed7aa] bg-[#fff7ed]/90 text-[#9a3412] hover:border-[#fb923c] hover:bg-[#ffedd5]",
  },
  {
    href: "/viec-lam-it/tai-ha-noi",
    labelKey: "homeUi.chipHanoi" as const,
    icon: HanoiTowerIcon,
    toneClass:
      "border-[#a7f3d0] bg-[#ecfdf5]/90 text-[#065f46] hover:border-[#34d399] hover:bg-[#d1fae5]",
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
          <p className="mt-2.5 text-[15px] leading-relaxed text-[var(--text-secondary)]">
            {description}
          </p>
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
      runWithPublicDataCache(
        ["public-homepage-stats"],
        PUBLIC_STATS_CACHE_TTL_SECONDS,
        () => getHomepageStats()
      ),
      searchPublicJobs({ page: 1, pageSize: 36, sort: "newest" }),
      runWithPublicDataCache(
        ["public-skills-active-counts"],
        PUBLIC_STATS_CACHE_TTL_SECONDS,
        () => listSkillsWithActiveCounts()
      ),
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

  const stackPulseBuckets = buildStackPulseData(
    featuredJobsResult.items,
    allSkills,
    locale,
    t,
  );

  // Build single-row Neo-Craft tech marquee: active DB skills first, topped up
  // with canonical search fallbacks so the ribbon stays rich even on fresh DBs.
  const marqueeSkills: NeoMarqueeSkillLink[] = allSkills
    .filter((skill) => skill.activeJobsCount > 0)
    .slice(0, 14)
    .map((skill) => ({
      label: skill.name,
      href: `/viec-lam-it/${skill.canonicalSlug}`,
      category: skill.category,
      jobsCount: skill.activeJobsCount,
    }));
  const seenMarqueeLabels = new Set(marqueeSkills.map((s) => s.label.toLowerCase()));
  for (const label of FALLBACK_MARQUEE_STACK) {
    if (marqueeSkills.length >= 14) {
      break;
    }
    if (!seenMarqueeLabels.has(label.toLowerCase())) {
      seenMarqueeLabels.add(label.toLowerCase());
      marqueeSkills.push({
        label,
        href: `/search?q=${encodeURIComponent(label)}`,
      });
    }
  }

  const newestJobs = featuredJobsResult.items.slice(0, 6);
  const salaryJobs = [...featuredJobsResult.items]
    .sort(
      (a, b) =>
        (b.salaryMaxVndGrossEquiv ?? b.salaryMinVndGrossEquiv ?? -1) -
        (a.salaryMaxVndGrossEquiv ?? a.salaryMinVndGrossEquiv ?? -1),
    )
    .slice(0, 6);
  const remoteJobs = featuredJobsResult.items
    .filter((job) => job.workingForm === "remote")
    .slice(0, 6);

  const hasLiveJobs = stats.activeJobsCount > 0;
  const hasShowcaseData = featuredJobsResult.items.some((job) =>
    isShowcaseOrg(job.organization.slug),
  );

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
      {/* 1. Tactile Neo-Craft Hero + Live Stack Pulse Switchboard      */}
      {/* ------------------------------------------------------------ */}
      <div className="vn-neo-hero relative isolate overflow-hidden border-b border-[var(--border-default)] text-[var(--text-primary)]">
        <div
          aria-hidden="true"
          className="vn-neo-dotgrid pointer-events-none absolute inset-0 -z-10"
        />

        <section className="mx-auto grid w-full max-w-[1200px] grid-cols-[minmax(0,1fr)] items-center gap-10 px-4 pb-12 pt-10 sm:px-6 sm:pb-14 sm:pt-12 lg:grid-cols-[minmax(0,1.04fr)_minmax(0,0.96fr)] lg:gap-12 lg:px-8 lg:pt-14">
          {/* Left column: Neo-Craft headline + Command Search + chips + HR doorway */}
          <div className="min-w-0 text-left">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-[#a7f3d0] bg-white px-3.5 py-1.5 text-xs font-semibold text-[var(--status-success-text)] shadow-[0_2px_10px_-4px_rgba(5,150,105,0.22)]">
              <span
                className="h-2 w-2 rounded-full bg-[var(--accent-signal)]"
                aria-hidden="true"
              />
              <span>{t("homeUi.heroBadge")}</span>
            </div>

            <NeoHeroHeadline lead={heroTitleLead} />

            <p className="mt-5 max-w-[52ch] text-base leading-relaxed text-[var(--text-secondary)] sm:text-[17px]">
              {t("home.heroSubtitle")}
            </p>

            <form
              action="/search"
              method="get"
              role="search"
              className="mt-7 flex min-w-0 max-w-full flex-col gap-1.5 rounded-2xl border border-[#cbd5e1]/90 bg-white p-1.5 shadow-[0_18px_40px_-16px_rgba(15,23,42,0.16),0_4px_14px_-4px_rgba(5,150,105,0.12)] transition-colors duration-150 focus-within:border-[#10b981] sm:flex-row sm:items-center"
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

              <div className="relative min-w-0 sm:w-44">
                <MapPin
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <select
                  name="city"
                  aria-label={t("jobs.cityLabel")}
                  defaultValue=""
                  className="flex h-12 w-full cursor-pointer items-center truncate whitespace-nowrap rounded-xl border-t border-[var(--border-default)] bg-transparent pl-9 pr-3 text-sm leading-normal text-[var(--text-primary)] transition-colors duration-150 hover:bg-[var(--bg-subtle)]/60 sm:rounded-l-none sm:border-l sm:border-t-0 [&>option]:bg-white [&>option]:text-[var(--text-primary)]"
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

            <nav
              aria-label={t("homeUi.quickExploreAria")}
              className="mt-4 flex flex-wrap items-center gap-2"
            >
              {QUICK_CHIPS.map(({ href, labelKey, icon: Icon, toneClass }) => (
                <Link
                  key={href}
                  href={href}
                  prefetch={false}
                  className={cn(
                    "vn-spring-lift inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold shadow-[0_2px_6px_-2px_rgba(15,23,42,0.06)] hover:shadow-sm",
                    toneClass,
                  )}
                >
                  <Icon className="h-4 w-4" />
                  <span>{t(labelKey)}</span>
                </Link>
              ))}
            </nav>

            <p className="mt-5 flex flex-wrap items-center gap-1.5 text-sm text-[var(--text-secondary)]">
              <span>{t("homeUi.heroEmployerHint")}</span>
              <Link
                href="/employers"
                prefetch={false}
                className="inline-flex items-center gap-1 font-semibold text-[var(--accent-coral-text)] underline-offset-4 hover:underline"
              >
                <span>{t("homeUi.heroEmployerLink")}</span>
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
              </Link>
            </p>
          </div>

          {/* Right column: Live Stack Pulse switchboard */}
          <LiveStackPulse buckets={stackPulseBuckets} />
        </section>

        {/* Single-row Tactile Neo-Craft Tech-Keycap Marquee */}
        <div className="border-t border-[#e2e8f0]/80 bg-white/65">
          <div className="mx-auto w-full max-w-[1200px] px-4 py-3 sm:px-6 lg:px-8">
            <NeoTechMarquee label={t("home.skillsMarquee")} skills={marqueeSkills} />
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------------ */}
      {/* Main Architectural Zinc Canvas                               */}
      {/* ------------------------------------------------------------ */}
      <div className="bg-[var(--bg-canvas)]">
        <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-16 px-4 py-12 sm:px-6 lg:px-8">
          {/* 2. Compact 1-Row Live Telemetry Bar + 3. Jobs Showcase / Fallback */}
          {hasLiveJobs ? (
            <>
              <section
                aria-label={t("homeUi.transparencyAria")}
                className="vn-reveal grid divide-y divide-[var(--border-default)] overflow-hidden rounded-2xl border border-[#e2e8f0] bg-white shadow-[0_12px_30px_-18px_rgba(15,23,42,0.14)] sm:grid-cols-3 sm:divide-x sm:divide-y-0"
              >
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 bg-gradient-to-br from-[#ecfdf5]/85 via-white to-white px-5 py-4">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--accent-signal)] ring-4 ring-[#d1fae5]"
                    aria-hidden="true"
                  />
                  <span className="whitespace-nowrap text-2xl font-extrabold tracking-[-0.01em] tabular-nums text-[var(--accent-primary)]">
                    {stats.activeJobsCount}
                  </span>
                  <span className="text-sm font-medium text-[var(--text-secondary)]">
                    {t("homeUi.kpiActiveJobs")}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 bg-gradient-to-br from-[#f0f9ff]/85 via-white to-white px-5 py-4">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--accent-sky)] ring-4 ring-[#e0f2fe]"
                    aria-hidden="true"
                  />
                  <span className="whitespace-nowrap text-2xl font-extrabold tracking-[-0.01em] tabular-nums text-[var(--accent-sky-text)]">
                    {stats.verifiedOrgsCount}
                  </span>
                  <span className="text-sm font-medium text-[var(--text-secondary)]">
                    {t("homeUi.kpiVerifiedOrgs")}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 bg-gradient-to-br from-[#fff7ed]/85 via-white to-white px-5 py-4">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--accent-coral)] ring-4 ring-[#ffedd5]"
                    aria-hidden="true"
                  />
                  <span className="whitespace-nowrap text-xl font-extrabold tracking-[-0.01em] tabular-nums text-[var(--accent-coral-text)] lg:text-2xl">
                    {slaDisplay}
                  </span>
                  <span className="whitespace-nowrap text-sm font-medium text-[var(--text-secondary)]">
                    {t("homeUi.kpiResponse90d")}
                  </span>
                </div>
              </section>

              {personalizedJobs &&
              personalizedJobs.hasProfileSignal &&
              personalizedJobs.items.length > 0 ? (
                <RecommendedJobsSection
                  items={personalizedJobs.items}
                  hasProfileSignal={personalizedJobs.hasProfileSignal}
                  variant="home"
                  className="vn-reveal"
                />
              ) : null}

              <HomeJobsShowcase
                newestJobs={newestJobs}
                salaryJobs={salaryJobs}
                remoteJobs={remoteJobs}
                hasShowcaseData={hasShowcaseData}
              />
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
                      <FileText
                        className="h-4 w-4 text-[var(--accent-sky)]"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      {t("homeUi.forCandidatesBullet1")}
                    </li>
                    <li className="flex items-center gap-2.5">
                      <Bell
                        className="h-4 w-4 text-[var(--accent-sky)]"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      {t("homeUi.forCandidatesBullet2")}
                    </li>
                    <li className="flex items-center gap-2.5">
                      <Calculator
                        className="h-4 w-4 text-[var(--accent-primary)]"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <Link
                        href="/salary"
                        prefetch={false}
                        className="underline-offset-4 hover:text-[var(--accent-primary)] hover:underline"
                      >
                        {t("homeUi.forCandidatesBullet3")}
                      </Link>
                    </li>
                  </ul>
                  <Link
                    href="/auth/sign-up?next=%2Fcandidate"
                    prefetch={false}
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
                      <Clock
                        className="h-4 w-4 text-[var(--accent-coral)]"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      {t("homeUi.forEmployersBullet2")}
                    </li>
                    <li className="flex items-center gap-2.5">
                      <Building2
                        className="h-4 w-4 text-[var(--accent-coral)]"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>
                        <span className="font-mono tabular-nums">{FREE_ACTIVE_JOB_LIMIT}</span>{" "}
                        {t("homeUi.forEmployersBullet3Suffix")}
                      </span>
                    </li>
                  </ul>
                  <Link
                    href="/auth/sign-up?next=%2Fworkspace"
                    prefetch={false}
                    className={cn(
                      buttonVariants({ variant: "mono", size: "lg" }),
                      "mt-auto self-start",
                    )}
                  >
                    {t("homeUi.forEmployersCta")}
                    <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </Link>
                </article>
              </div>
            </section>
          )}

          {/* 4. Verified Tech Companies (2x2 grid; hide SLA placeholder when unqualified) */}
          {verifiedCompaniesResult.items.length > 0 ? (
            <section aria-label={t("homeUi.verifiedCompaniesAria")} className="vn-reveal">
              <SectionHeading
                title={t("homeUi.verifiedCompaniesTitle")}
                description={t("companies.subtitle")}
                action={
                  <Link
                    href="/companies"
                    prefetch={false}
                    className={buttonVariants({ variant: "outline", size: "sm" })}
                  >
                    <Building2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    <span>{t("homeUi.companyDirectory")}</span>
                  </Link>
                }
              />
              <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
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
                      className="vn-spring-lift group flex min-w-0 flex-col justify-between gap-3 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-crisp)] hover:border-[#bae6fd] hover:shadow-[var(--shadow-raised)]"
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
                              <MapPin
                                className="h-3.5 w-3.5 shrink-0"
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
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
                            <Clock
                              className="h-3.5 w-3.5 text-[var(--accent-coral)]"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            <span>
                              {formatNumberTrimmed(trust!.responseRate90d!)}% · ~
                              {formatNumberTrimmed(trust!.medianResponseHours90d!)}h
                            </span>
                          </span>
                        ) : null}
                      </div>
                    </Link>
                  );
                })}
              </div>
            </section>
          ) : null}

          {/* 5. Candidate Toolkit Section (2 Dev Cards) */}
          <CandidateToolkitSection />

          {/* 6. Employer Handoff Band (High-Contrast Obsidian with Soft Tri-Tone Glow) */}
          <section
            aria-label={t("homeUi.hrBandEyebrow")}
            className="vn-stage relative isolate overflow-hidden rounded-[28px] border border-[#1e293b] bg-[#0b101b] px-6 py-12 text-[#fafafa] shadow-[0_24px_60px_-28px_rgba(11,16,27,0.55)] sm:px-10 sm:py-14"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 -z-10"
              style={{
                background:
                  "radial-gradient(ellipse 42% 65% at 8% 12%, rgba(251, 146, 60, 0.22), transparent 68%), radial-gradient(ellipse 44% 68% at 92% 88%, rgba(16, 185, 129, 0.2), transparent 68%), radial-gradient(ellipse 36% 52% at 62% 10%, rgba(56, 189, 248, 0.14), transparent 70%)",
              }}
            />
            <div className="mx-auto flex max-w-[960px] flex-col items-start justify-between gap-8 lg:flex-row lg:items-center">
              <div className="max-w-[54ch] space-y-3.5">
                <span className="inline-flex items-center gap-2 rounded-full border border-[#fb923c]/35 bg-[#431407]/70 px-3 py-1 text-xs font-semibold text-[#fdba74]">
                  <Building2 className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                  <span>{t("homeUi.hrBandEyebrow")}</span>
                </span>
                <h2 className="font-display text-[26px] font-extrabold leading-[1.22] tracking-[-0.015em] text-white sm:text-[34px]">
                  {t("homeUi.hrBandTitle")}
                </h2>
                <p className="text-[15px] leading-relaxed text-[#cbd5e1] sm:text-base">
                  {t("homeUi.hrBandDesc", { limit: FREE_ACTIVE_JOB_LIMIT })}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 lg:shrink-0">
                <Link
                  href="/employers"
                  prefetch={false}
                  className={cn(
                    buttonVariants({ size: "lg" }),
                    "vn-spring-lift rounded-xl px-5",
                  )}
                >
                  <span>{t("homeUi.hrBandPrimaryCta")}</span>
                  <ArrowRight className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                </Link>
                <Link
                  href="/auth/sign-up?next=%2Fworkspace"
                  prefetch={false}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/10 px-5 text-sm font-semibold text-white transition-colors duration-150 hover:border-white/40 hover:bg-white/15"
                >
                  <span>{t("homeUi.hrBandSecondaryCta")}</span>
                </Link>
              </div>
            </div>
          </section>
        </div>
      </div>
    </PublicShellServer>
  );
}
