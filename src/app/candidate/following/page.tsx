import type { Metadata } from "next";
import Link from "next/link";
import {
  Bookmark,
  Bell,
  Building2,
  ShieldCheck,
  MapPin,
  Clock,
  Briefcase,
} from "lucide-react";
import { CompanyLogo } from "@/components/companies/company-logo";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { requireSession } from "@/features/auth/guards";
import { FollowCompanyButton } from "@/features/candidate/engagement/components/follow-company-button";
import { listFollowedCompanies } from "@/features/candidate/engagement/queries";
import { getServerI18n } from "@/lib/i18n-server";
import { formatCityLabel } from "@/lib/locations";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("engagement.followingTitle"),
  };
}

function formatNumberTrimmed(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export default async function CandidateFollowingCompaniesPage() {
  const [{ locale, t }, session] = await Promise.all([getServerI18n(), requireSession()]);
  const companies = await listFollowedCompanies(session.user.id);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-default)] pb-3">
        <Link
          href="/candidate/saved"
          className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "min-h-[40px]")}
        >
          <Bookmark className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          <span>{t("engagement.savedTitle")}</span>
        </Link>
        <Link
          href="/candidate/following"
          aria-current="page"
          className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "min-h-[40px] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]")}
        >
          <Building2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          <span>{t("engagement.followingTitle")}</span>
        </Link>
        <Link
          href="/candidate/alerts"
          className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "min-h-[40px]")}
        >
          <Bell className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          <span>{t("engagement.alertsTitle")}</span>
        </Link>
      </div>

      <header className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-[-0.01em] text-[var(--text-primary)]">
            {t("engagement.followingTitle")}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {t("candidateUi.pages.following.subtitle")}
          </p>
        </div>
        <Badge variant="outline" className="tabular-nums">
          {t("candidateUi.pages.following.countBadge", { count: companies.length })}
        </Badge>
      </header>

      {companies.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <Building2 className="h-9 w-9 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {t("engagement.followingEmpty")}
            </h2>
            <Link
              href="/companies"
              className={cn(buttonVariants({ variant: "default", size: "default" }), "mt-2 min-h-[40px]")}
            >
              <span>{t("candidateUi.pages.following.exploreCompaniesCta")}</span>
            </Link>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {companies.map(({ organization: org }) => {
            const trust = org.trustMetrics;
            const hasQualifiedSla =
              Boolean(trust?.sampleQualified) &&
              trust?.responseRate90d !== null &&
              trust?.responseRate90d !== undefined &&
              trust?.medianResponseHours90d !== null &&
              trust?.medianResponseHours90d !== undefined;

            return (
              <Card key={org.id}>
                <CardContent className="flex flex-col gap-4 p-5">
                  <div className="flex items-start gap-3.5">
                    <Link
                      href={`/companies/${org.slug}`}
                      aria-hidden="true"
                      tabIndex={-1}
                      className="shrink-0"
                    >
                      <CompanyLogo
                        name={org.name}
                        slug={org.slug}
                        logoUrl={org.logoUrl}
                        size="md"
                        decorative
                      />
                    </Link>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/companies/${org.slug}`}
                          className="text-base font-semibold text-[var(--text-primary)] hover:text-[var(--accent-primary)]"
                        >
                          {org.name}
                        </Link>
                        {org.hasVerifiedDomain ? (
                          <Badge variant="sky">
                            <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            Verified Domain
                          </Badge>
                        ) : null}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
                        {org.citySlug ? (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            <span>{formatCityLabel(org.citySlug, locale)}</span>
                          </span>
                        ) : null}
                        {org.companyModel ? (
                          <span className="inline-flex items-center gap-1">
                            <Briefcase className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            <span>{t(`companies.models.${org.companyModel}`)}</span>
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-3">
                    <div className="flex flex-col gap-0.5 text-xs">
                      <span className="font-semibold tabular-nums text-[var(--accent-primary)]">
                        {t("companies.openJobsCount", { count: org.activeJobsCount })}
                      </span>
                      {hasQualifiedSla ? (
                        <span className="inline-flex items-center gap-1 tabular-nums text-[var(--status-success-text)]">
                          <Clock className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                          {t("candidateUi.pages.following.responseSla", {
                            rate: formatNumberTrimmed(trust!.responseRate90d!),
                            hours: formatNumberTrimmed(trust!.medianResponseHours90d!),
                          })}
                        </span>
                      ) : null}
                    </div>

                    <FollowCompanyButton
                      organizationId={org.id}
                      companySlug={org.slug}
                      initialFollowing
                      isSignedIn
                    />
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
