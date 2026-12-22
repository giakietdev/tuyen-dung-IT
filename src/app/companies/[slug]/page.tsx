import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ShieldCheck,
  MapPin,
  Globe,
  Clock,
  Users,
  Briefcase,
  ChevronRight,
  ExternalLink,
  Info,
} from "lucide-react";
import { and, eq, inArray } from "drizzle-orm";
import { CompanyLogo } from "@/components/companies/company-logo";
import { CompanyMapCard } from "@/components/companies/company-map-card";
import { PublicShellServer } from "@/components/jobs/public-shell-server";
import { JobCard } from "@/components/jobs/job-card";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { db } from "@/db";
import { members, type ReviewTrack } from "@/db/schema";
import { FollowCompanyButton } from "@/features/candidate/engagement/components/follow-company-button";
import {
  getSavedJobIds,
  isFollowingCompany,
} from "@/features/candidate/engagement/queries";
import { getPublicCompanyBySlug } from "@/features/companies/queries";
import { CompanyReviewsSection } from "@/features/reviews/components/company-reviews-section";
import {
  getCompanyReviewsPageData,
  type CompanyReviewSortOption,
} from "@/features/reviews/queries";
import { buildOrganizationJsonLd, serializeJsonLdSafe } from "@/features/seo/json-ld";
import { auth } from "@/lib/auth";
import { APP_URL_DEFAULT } from "@/lib/constants";
import { getPortfolioDemoBadgeLabel, isPortfolioDemoOrg } from "@/lib/demo-showcase";
import { resolveCompanyMapLocation } from "@/lib/google-maps";
import { formatCityLabel } from "@/lib/locations";
import { toSafeHttpUrl } from "@/lib/safe-url";
import { sanitizeRichHtml, stripHtmlToPlainText } from "@/lib/sanitize-html";
import { getServerI18n } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

type CompanyDetailParams = Promise<{ slug: string }>;
type CompanyDetailSearchParams = Promise<Record<string, string | string[] | undefined>>;

function pickFirstParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) {
    return value[0]?.trim() ?? "";
  }
  return value?.trim() ?? "";
}

function parseReviewTrackParam(raw: string): ReviewTrack | "all" {
  if (raw === "workplace" || raw === "interview") {
    return raw;
  }
  return "all";
}

function parseReviewSortParam(raw: string): CompanyReviewSortOption {
  if (raw === "helpful" || raw === "highest" || raw === "lowest") {
    return raw;
  }
  return "newest";
}

export async function generateMetadata({
  params,
}: {
  params: CompanyDetailParams;
}): Promise<Metadata> {
  const [{ t }, { slug }] = await Promise.all([getServerI18n(), params]);
  const company = await getPublicCompanyBySlug(slug);

  if (!company) {
    return {
      title: t("publicUi.companyNotFoundTitle"),
      robots: { index: false, follow: false },
    };
  }

  const excerpt = company.descriptionHtml
    ? stripHtmlToPlainText(company.descriptionHtml).slice(0, 155)
    : t("publicUi.companyFallbackDesc", {
        count: company.activeJobsCount,
        name: company.name,
      });

  return {
    title: t("publicUi.companyMetaTitle", { name: company.name }),
    description: excerpt,
    alternates: {
      canonical: `${APP_URL_DEFAULT}/companies/${company.slug}`,
    },
    ...(isPortfolioDemoOrg(company.slug)
      ? { robots: { index: false, follow: false } }
      : {}),
  };
}

function formatNumberTrimmed(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

async function getOptionalAuthUser(): Promise<{
  id: string;
  email: string;
  name: string;
} | null> {
  try {
    const result = await auth.api.getSession({ headers: await headers() });
    if (!result?.user) {
      return null;
    }
    return {
      id: result.user.id,
      email: result.user.email,
      name: result.user.name,
    };
  } catch {
    return null;
  }
}

async function canUserReplyAsEmployer(
  userId: string,
  organizationId: string
): Promise<boolean> {
  const [membership] = await db
    .select({ id: members.id })
    .from(members)
    .where(
      and(
        eq(members.userId, userId),
        eq(members.organizationId, organizationId),
        inArray(members.role, ["owner", "company_admin"])
      )
    )
    .limit(1);
  return Boolean(membership);
}

export default async function CompanyDetailPage({
  params,
  searchParams,
}: {
  params: CompanyDetailParams;
  searchParams: CompanyDetailSearchParams;
}) {
  const [{ locale, t }, { slug }, rawSearchParams] = await Promise.all([
    getServerI18n(),
    params,
    searchParams,
  ]);
  const [company, sessionUser] = await Promise.all([
    getPublicCompanyBySlug(slug),
    getOptionalAuthUser(),
  ]);

  if (!company) {
    notFound();
  }

  const reviewTrack = parseReviewTrackParam(pickFirstParam(rawSearchParams.reviewTrack));
  const verifiedOnly = pickFirstParam(rawSearchParams.verifiedOnly) === "1";
  const reviewSort = parseReviewSortParam(pickFirstParam(rawSearchParams.reviewSort));
  const parsedReviewPage = Number.parseInt(pickFirstParam(rawSearchParams.reviewPage) || "1", 10);
  const reviewPage =
    Number.isFinite(parsedReviewPage) && parsedReviewPage >= 1 ? parsedReviewPage : 1;

  // PM-011 pool concurrency budget: run 3 lightweight user queries first, then
  // `getCompanyReviewsPageData` sequentially so nested Promise.all never exceeds 4.
  const [following, savedJobIdList, canEmployerReply] = await Promise.all([
    sessionUser ? isFollowingCompany(sessionUser.id, company.id) : Promise.resolve(false),
    sessionUser
      ? getSavedJobIds(
          sessionUser.id,
          company.activeJobs.map((j) => j.id)
        )
      : Promise.resolve([] as string[]),
    sessionUser ? canUserReplyAsEmployer(sessionUser.id, company.id) : Promise.resolve(false),
  ]);
  const reviewsData = await getCompanyReviewsPageData({
    organizationId: company.id,
    companySize: company.companySize,
    viewerUserId: sessionUser?.id ?? null,
    track: reviewTrack,
    verifiedOnly,
    sort: reviewSort,
    page: reviewPage,
    precomputedSummary: company.reviewSummary,
  });
  const savedJobIds = new Set(savedJobIdList);

  const trust = company.trustMetrics;
  const hasQualifiedSla =
    Boolean(trust?.sampleQualified) &&
    trust?.responseRate90d !== null &&
    trust?.responseRate90d !== undefined &&
    trust?.medianResponseHours90d !== null &&
    trust?.medianResponseHours90d !== undefined;

  const sanitizedDescription = company.descriptionHtml
    ? sanitizeRichHtml(company.descriptionHtml)
    : "";
  const safeWebsiteUrl = toSafeHttpUrl(company.websiteUrl);
  const isDemoOrg = isPortfolioDemoOrg(company.slug);
  const mapLocation = resolveCompanyMapLocation(company);
  const orgJsonLd = !isDemoOrg
    ? serializeJsonLdSafe(buildOrganizationJsonLd(company, company.reviewSummary))
    : null;

  return (
    <PublicShellServer>
      {orgJsonLd ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: orgJsonLd }}
        />
      ) : null}
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="mb-5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)]">
        <Link href="/" className="hover:text-[var(--accent-primary)]">
          {t("seo.breadcrumbHome")}
        </Link>
        <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        <Link href="/companies" className="hover:text-[var(--accent-primary)]">
          {t("seo.breadcrumbCompanies")}
        </Link>
        <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        <span className="truncate font-medium text-[var(--text-primary)]">{company.name}</span>
      </nav>

      {isDemoOrg ? (
        <div
          role="note"
          className="mb-5 flex items-start gap-2.5 rounded-xl border border-[#bae6fd] bg-[var(--accent-sky-soft)]/70 px-4 py-3 text-sm text-[var(--accent-sky-text)]"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <p className="leading-relaxed">
            <strong>{getPortfolioDemoBadgeLabel(locale)}:</strong>{" "}
            {t("publicUi.companyDemoNotice", { name: company.name })}
          </p>
        </div>
      ) : null}

      {/* Company Header */}
      <Card className="mb-6 shadow-[var(--shadow-crisp)]">
        <CardContent className="flex flex-col gap-5 p-6 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-4">
            <CompanyLogo
              name={company.name}
              slug={company.slug}
              logoUrl={company.logoUrl}
              size="xl"
            />

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-2xl font-bold tracking-[-0.01em] text-[var(--text-primary)] sm:text-[30px]">
                  {company.name}
                </h1>
                <Badge variant="success">
                  <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  {t("companies.verifiedBadge")}
                </Badge>
                {company.hasVerifiedDomain ? (
                  <Badge variant="sky">
                    <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    Verified Domain
                  </Badge>
                ) : null}
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-[var(--text-secondary)]">
                {company.citySlug ? (
                  <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                    <MapPin className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    {formatCityLabel(company.citySlug, locale)}
                  </span>
                ) : null}
                {company.companyModel ? (
                  <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                    <Briefcase className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    {t(`companies.models.${company.companyModel}`)}
                  </span>
                ) : null}
                {company.companySize ? (
                  <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                    <Users className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    {t(`companies.sizes.${company.companySize}`)}
                  </span>
                ) : null}
                {safeWebsiteUrl ? (
                  <a
                    href={safeWebsiteUrl}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="inline-flex items-center gap-1 font-medium text-[var(--accent-primary)] hover:underline"
                  >
                    <Globe className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    <span>Website</span>
                    <ExternalLink className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                  </a>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-stretch gap-2.5 sm:items-end">
            <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 py-3 text-left sm:text-right">
              <p className="text-xs text-[var(--text-muted)]">{t("publicUi.hiringNowLabel")}</p>
              <p className="mt-0.5 text-xl font-bold tabular-nums text-[var(--accent-primary)]">
                {t("companies.openJobsCount", { count: company.activeJobsCount })}
              </p>
            </div>
            <FollowCompanyButton
              organizationId={company.id}
              companySlug={company.slug}
              initialFollowing={following}
              isSignedIn={Boolean(sessionUser)}
            />
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        {/* Main Column */}
        <div className="flex flex-col gap-6 lg:col-span-8">
          {sanitizedDescription ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">{t("publicUi.aboutCompanyTitle")}</CardTitle>
              </CardHeader>
              <CardContent>
                <div
                  className="max-w-[68ch] space-y-3 text-[15px] leading-[1.65] text-[var(--text-secondary)] [&_a]:text-[var(--accent-primary)] [&_a]:underline [&_li]:ml-5 [&_ol]:list-decimal [&_strong]:font-semibold [&_strong]:text-[var(--text-primary)] [&_ul]:list-disc"
                  dangerouslySetInnerHTML={{ __html: sanitizedDescription }}
                />
              </CardContent>
            </Card>
          ) : null}

          <section aria-label={t("companies.activeJobsSection")}>
            <h2 className="mb-4 font-display text-2xl font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
              {t("companies.activeJobsSection")} ({company.activeJobsCount})
            </h2>

            {company.activeJobs.length > 0 ? (
              <div className="flex flex-col gap-3">
                {company.activeJobs.map((job) => (
                  <JobCard
                    key={job.id}
                    job={job}
                    showSaveButton
                    isSignedIn={Boolean(sessionUser)}
                    isSaved={savedJobIds.has(job.id)}
                    returnPath={`/companies/${company.slug}`}
                  />
                ))}
              </div>
            ) : (
              <Card>
                <CardContent className="py-10 text-center text-sm text-[var(--text-secondary)]">
                  {t("publicUi.noOpenJobsCompany", { name: company.name })}
                </CardContent>
              </Card>
            )}
          </section>

          <CompanyReviewsSection
            organizationId={company.id}
            organizationName={company.name}
            organizationSlug={company.slug}
            data={reviewsData}
            activeTrack={reviewTrack}
            verifiedOnly={verifiedOnly}
            activeSort={reviewSort}
            isSignedIn={Boolean(sessionUser)}
            canEmployerReply={canEmployerReply}
            authorName={sessionUser?.name}
            authorEmail={sessionUser?.email}
          />
        </div>

        {/* Sidebar: Trust Metrics + Metadata */}
        <aside className="flex flex-col gap-4 lg:col-span-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">{t("companies.trustMetricsTitle")}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {hasQualifiedSla ? (
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3">
                    <p className="text-[11px] text-[var(--text-muted)]">{t("publicUi.responseRate14d")}</p>
                    <p className="mt-1 text-lg font-bold tabular-nums text-[var(--accent-primary)]">
                      {formatNumberTrimmed(trust!.responseRate90d!)}%
                    </p>
                  </div>
                  <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3">
                    <p className="text-[11px] text-[var(--text-muted)]">{t("publicUi.medianResponseTime")}</p>
                    <p className="mt-1 text-lg font-bold tabular-nums text-[var(--accent-coral-text)]">
                      ~{formatNumberTrimmed(trust!.medianResponseHours90d!)}h
                    </p>
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 text-xs text-[var(--text-secondary)]">
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("companies.sampleInsufficient")}</span>
                </div>
              )}

              {company.verifiedEmailDomains.length > 0 ? (
                <div className="border-t border-[var(--border-default)] pt-3">
                  <p className="text-xs font-medium text-[var(--text-muted)]">
                    {t("companies.verifiedDomainBadge")}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {company.verifiedEmailDomains.map((domain) => (
                      <Badge key={domain} variant="sky" className="font-mono">
                        @{domain}
                      </Badge>
                    ))}
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">{t("companies.companyInfoTitle")}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm">
              {company.address ? (
                <div>
                  <p className="text-xs text-[var(--text-muted)]">{t("companies.addressLabel")}</p>
                  <p className="mt-0.5 text-[var(--text-primary)]">{company.address}</p>
                </div>
              ) : null}
              {company.workingTime ? (
                <div>
                  <p className="text-xs text-[var(--text-muted)]">{t("companies.workingTimeLabel")}</p>
                  <p className="mt-0.5 text-[var(--text-primary)]">{company.workingTime}</p>
                </div>
              ) : null}
              {company.overtimePolicy ? (
                <div>
                  <p className="text-xs text-[var(--text-muted)]">{t("companies.overtimePolicyLabel")}</p>
                  <p className="mt-0.5 text-[var(--text-primary)]">{company.overtimePolicy}</p>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <CompanyMapCard
            organizationId={company.id}
            organizationName={company.name}
            location={mapLocation}
            defaultEmail={sessionUser?.email ?? null}
          />
        </aside>
      </div>
    </PublicShellServer>
  );
}
