import type { Metadata } from "next";
import Link from "next/link";
import {
  MapPin,
  Clock,
  Building2,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Star,
} from "lucide-react";
import { CompaniesFilterForm } from "@/app/companies/companies-filter-form";
import { CompanyLogo } from "@/components/companies/company-logo";
import { VerifiedSealIcon } from "@/components/icons/craft-icons";
import { PublicShellServer } from "@/components/jobs/public-shell-server";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { COMPANY_MODELS, type CompanyModel } from "@/db/schema";
import { listVerifiedCompanies } from "@/features/companies/queries";
import { getPortfolioDemoBadgeLabel, isPortfolioDemoOrg } from "@/lib/demo-showcase";
import { formatCityLabel } from "@/lib/locations";
import {
  APP_URL_DEFAULT,
  MAX_COMPANY_SEARCH_QUERY_LENGTH,
  MAX_PUBLIC_COMPANIES_PAGE,
} from "@/lib/constants";
import { getServerI18n } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("seo.companiesMetaTitle"),
    description: t("seo.companiesMetaDescription"),
    alternates: {
      canonical: `${APP_URL_DEFAULT}/companies`,
    },
  };
}

type CompaniesSearchParams = Promise<Record<string, string | string[] | undefined>>;

function pickFirst(value: string | string[] | undefined): string {
  if (Array.isArray(value)) {
    return value[0]?.trim() ?? "";
  }
  return value?.trim() ?? "";
}

function formatNumberTrimmed(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export default async function CompaniesPage({
  searchParams,
}: {
  searchParams: CompaniesSearchParams;
}) {
  const [{ locale, t }, raw] = await Promise.all([getServerI18n(), searchParams]);
  const q = pickFirst(raw.q)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_COMPANY_SEARCH_QUERY_LENGTH);
  const city = pickFirst(raw.city);
  const rawModel = pickFirst(raw.model);
  const model = (COMPANY_MODELS as readonly string[]).includes(rawModel)
    ? (rawModel as CompanyModel)
    : undefined;
  const parsedPage = Number.parseInt(pickFirst(raw.page) || "1", 10);
  const page =
    Number.isFinite(parsedPage) && parsedPage >= 1
      ? Math.min(MAX_PUBLIC_COMPANIES_PAGE, parsedPage)
      : 1;

  const result = await listVerifiedCompanies({
    q: q || undefined,
    city: city || undefined,
    model,
    page,
    pageSize: 12,
  });

  const buildPageHref = (targetPage: number): string => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (city) params.set("city", city);
    if (model) params.set("model", model);
    if (targetPage > 1) params.set("page", String(targetPage));
    const qs = params.toString();
    return qs ? `/companies?${qs}` : "/companies";
  };

  return (
    <PublicShellServer heroTone="light" fullBleed>
      {/* Compact Bright Kinetic Daylight Header Band */}
      <section className="vn-daylight-hero relative isolate overflow-hidden border-b border-[var(--border-default)] text-[var(--text-primary)]">
        <div aria-hidden="true" className="vn-daylight-mesh pointer-events-none absolute inset-0 -z-10" />
        <div className="mx-auto w-full max-w-[1100px] px-4 py-11 sm:px-6 sm:py-14 lg:px-8">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-[#bae6fd] bg-white/95 px-3.5 py-1 text-xs font-semibold text-[var(--accent-sky-text)] shadow-2xs">
            <VerifiedSealIcon className="h-4 w-4" />
            <span>{t("publicUi.companiesHeroBadge")}</span>
          </div>
          <h1 className="font-display text-[28px] font-extrabold leading-[1.24] tracking-[-0.015em] text-[var(--text-primary)] sm:text-[38px]">
            {t("companies.title")}
          </h1>
          <p className="mt-2.5 max-w-[64ch] text-[15px] leading-relaxed text-[var(--text-secondary)]">
            {t("companies.subtitle")}
          </p>
        </div>
      </section>

      <div className="bg-[var(--bg-canvas)] py-8 sm:py-10">
        <div className="mx-auto w-full max-w-[1100px] px-4 sm:px-6 lg:px-8">
          {/* Filter Form */}
          <CompaniesFilterForm
            key={`${q}|${city}|${model ?? ""}`}
            q={q}
            city={city}
            model={model}
          />

        {/* Results */}
        {result.items.length > 0 ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {result.items.map((company) => {
              const trust = company.trustMetrics;
              const qualified =
                Boolean(trust?.sampleQualified) &&
                trust?.responseRate90d !== null &&
                trust?.medianResponseHours90d !== null;

              return (
                <article
                  key={company.id}
                  className="group flex flex-col justify-between gap-4 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-crisp)] transition-[border-color,box-shadow] duration-150 hover:border-[var(--border-strong)] hover:shadow-[var(--shadow-raised)]"
                >
                  <div className="flex items-start gap-3.5">
                    <Link
                      href={`/companies/${company.slug}`}
                      aria-hidden="true"
                      tabIndex={-1}
                      className="shrink-0"
                    >
                      <CompanyLogo
                        name={company.name}
                        slug={company.slug}
                        logoUrl={company.logoUrl}
                        size="md"
                        interactive
                        decorative
                      />
                    </Link>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="truncate text-base font-semibold text-[var(--text-primary)]">
                          <Link
                            href={`/companies/${company.slug}`}
                            className="transition-colors duration-150 hover:text-[var(--accent-primary)]"
                          >
                            {company.name}
                          </Link>
                        </h2>
                        {company.hasVerifiedDomain ? (
                          <Badge variant="sky">
                            <VerifiedSealIcon className="h-3.5 w-3.5" />
                            Verified Domain
                          </Badge>
                        ) : null}
                        {isPortfolioDemoOrg(company.slug) ? (
                          <Badge variant="outline" className="text-[var(--text-muted)]">
                            {getPortfolioDemoBadgeLabel(locale)}
                          </Badge>
                        ) : null}
                        {company.reviewSummary.displayState === "official" &&
                        company.reviewSummary.bayesianScore !== null ? (
                          <Badge variant="success" className="tabular-nums">
                            <Star
                              className="h-3 w-3 text-amber-500"
                              fill="currentColor"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            <span>
                              {company.reviewSummary.bayesianScore.toFixed(1)}★ (
                              {company.reviewSummary.totalCount})
                            </span>
                          </Badge>
                        ) : company.reviewSummary.displayState === "community_reference" &&
                          company.reviewSummary.bayesianScore !== null ? (
                          <Badge variant="coral" className="tabular-nums">
                            <span>
                              {t("publicUi.communityReferenceBadgeInline", {
                                score: company.reviewSummary.bayesianScore.toFixed(1),
                              })}
                            </span>
                          </Badge>
                        ) : null}
                      </div>

                      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-muted)]">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          {company.citySlug
                            ? formatCityLabel(company.citySlug, locale)
                            : t("homeUi.vietnamLabel")}
                        </span>
                        {company.companyModel ? (
                          <span>· {t(`companies.models.${company.companyModel}`)}</span>
                        ) : null}
                        {company.companySize ? (
                          <span>· {t(`companies.sizes.${company.companySize}`)}</span>
                        ) : null}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-t border-[var(--border-default)] pt-3 text-xs">
                    <Link
                      href={`/companies/${company.slug}`}
                      className="font-semibold tabular-nums text-[var(--accent-primary)] hover:underline"
                    >
                      {t("companies.openJobsCount", { count: company.activeJobsCount })}
                    </Link>

                    {qualified ? (
                      <span className="inline-flex items-center gap-1 font-medium tabular-nums text-[var(--accent-coral-text)]">
                        <Clock className="h-3.5 w-3.5 text-[var(--accent-coral)]" strokeWidth={1.75} aria-hidden="true" />
                        <span>
                          {t("publicUi.slaResponseFormat", {
                            rate: formatNumberTrimmed(trust!.responseRate90d!),
                            hours: formatNumberTrimmed(trust!.medianResponseHours90d!),
                          })}
                        </span>
                      </span>
                    ) : (
                      <span className="text-[var(--text-muted)]">{t("publicUi.slaCollecting")}</span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <Card>
            <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
              <Building2 className="h-9 w-9 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                {t("companies.emptyTitle")}
              </h2>
              <p className="max-w-md text-sm text-[var(--text-secondary)]">
                {t("companies.emptyDescription")}
              </p>
              <Link
                href="/companies"
                className={buttonVariants({ variant: "outline", size: "default" })}
              >
                <RotateCcw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("publicUi.viewAllCompanies")}</span>
              </Link>
            </CardContent>
          </Card>
        )}

        {/* Pagination */}
        {result.totalPages > 1 ? (
          <nav
            aria-label={t("publicUi.paginationCompaniesAria")}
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
      </div>
    </PublicShellServer>
  );
}
