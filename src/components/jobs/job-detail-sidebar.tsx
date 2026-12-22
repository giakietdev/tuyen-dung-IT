"use client";

import * as React from "react";
import Link from "next/link";
import {
  ShieldCheck,
  Clock,
  Calculator,
  Send,
  Users,
  Calendar,
  Building2,
  ExternalLink,
  CheckCircle2,
  ArrowUpRight,
  FileText,
} from "lucide-react";
import { CompanyMapCard } from "@/components/companies/company-map-card";
import { useI18n } from "@/components/i18n/locale-provider";
import { CopilotCompassMark } from "@/components/icons/craft-icons";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ReportJobDialog } from "@/components/jobs/report-job-dialog";
import { ApplyJobDrawer } from "@/features/applications/components/apply-job-drawer";
import { JdCvFitPanel } from "@/features/applications/components/jd-cv-fit-panel";
import type { JobApplyContext } from "@/features/applications/queries";
import { SaveJobButton } from "@/features/candidate/engagement/components/save-job-button";
import { CompareJobButton } from "@/features/jobs/components/compare-job-button";
import {
  formatSalaryDisplay,
  grossToNet2026,
  netToGross2026,
} from "@/features/salary/calculator-2026";
import type { PublicJobDetail } from "@/features/jobs/queries";
import { DEFAULT_USD_TO_VND_RATE } from "@/lib/constants";
import { formatVnDate } from "@/lib/datetime";
import { resolveJobBranchMapLocation } from "@/lib/google-maps";
import { getLocationBySlug } from "@/lib/locations";
import { toSafeHttpUrl } from "@/lib/safe-url";
import type { Translator } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface JobDetailSidebarProps {
  job: PublicJobDetail;
  isSignedIn: boolean;
  userEmail?: string | null;
  applyContext?: JobApplyContext | null;
  isSaved?: boolean;
}

function formatNumberTrimmed(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function computeConvertedEstimate(
  job: PublicJobDetail,
  intlLocale: "vi-VN" | "en-US",
  t: Translator,
): {
  label: string;
  rangeText: string;
} | null {
  if (job.isNegotiable) {
    return null;
  }

  const minVal = job.salaryMin !== null && job.salaryMin > 0 ? job.salaryMin : null;
  const maxVal = job.salaryMax !== null && job.salaryMax > 0 ? job.salaryMax : null;
  if (minVal === null && maxVal === null) {
    return null;
  }

  const decimalFormatter = new Intl.NumberFormat(intlLocale, { maximumFractionDigits: 1 });
  const formatVndMillions = (amount: number): string =>
    t("publicUi.millionsVnd", { amount: decimalFormatter.format(amount / 1_000_000) });

  const region = getLocationBySlug(job.citySlug)?.region ?? 1;
  const toVnd = (val: number) =>
    job.salaryCurrency === "USD" ? Math.round(val * DEFAULT_USD_TO_VND_RATE) : val;

  const convert = (rawAmount: number): number => {
    const vnd = toVnd(rawAmount);
    if (job.salaryType === "gross") {
      return grossToNet2026({ grossVnd: vnd, region, dependents: 0 }).netVnd;
    }
    return netToGross2026({ netVnd: vnd, region, dependents: 0 }).grossVnd;
  };

  const label =
    job.salaryType === "gross"
      ? t("publicUi.estimateNet2026", { label: t("jobs.salaryEstimateNet") })
      : t("publicUi.estimateGross2026", { label: t("jobs.salaryEstimateGross") });

  if (minVal !== null && maxVal !== null) {
    const convertedMin = convert(minVal);
    const convertedMax = convert(maxVal);
    return {
      label,
      rangeText:
        convertedMin === convertedMax
          ? formatVndMillions(convertedMin)
          : `${formatVndMillions(convertedMin)} – ${formatVndMillions(convertedMax)}`,
    };
  }

  if (minVal !== null) {
    return {
      label,
      rangeText: t("publicUi.fromAmount", { amount: formatVndMillions(convert(minVal)) }),
    };
  }

  return {
    label,
    rangeText: t("publicUi.upToAmount", { amount: formatVndMillions(convert(maxVal!)) }),
  };
}

export function JobDetailSidebar({
  job,
  isSignedIn,
  userEmail,
  applyContext,
  isSaved = false,
}: JobDetailSidebarProps) {
  const { locale, intlLocale, t } = useI18n();
  const [applyDrawerOpen, setApplyDrawerOpen] = React.useState(false);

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

  const estimate = computeConvertedEstimate(job, intlLocale, t);
  const trust = job.organization.trustMetrics;
  const hasQualifiedSla =
    Boolean(trust?.sampleQualified) &&
    trust?.responseRate90d !== null &&
    trust?.responseRate90d !== undefined &&
    trust?.medianResponseHours90d !== null &&
    trust?.medianResponseHours90d !== undefined;

  const jobPath = `/jobs/${job.slug}`;
  const signInHref = `/auth/sign-in?next=${encodeURIComponent(jobPath)}`;
  const activeApplicationId = applyContext?.existingActiveApplicationId ?? null;
  const cooldownDate = applyContext?.cooldownUntil ? new Date(applyContext.cooldownUntil) : null;
  const isCooldownActive = Boolean(cooldownDate);
  const safeWebsiteUrl = toSafeHttpUrl(job.organization.websiteUrl);
  const branchMapLocation = resolveJobBranchMapLocation({
    workingForm: job.workingForm,
    citySlug: job.citySlug,
    address: job.address,
    organization: {
      name: job.organization.name,
      address: job.organization.address,
      citySlug: job.organization.citySlug,
      googleMapsUrl: job.organization.googleMapsUrl,
    },
  });

  return (
    <aside className="flex flex-col gap-4 lg:sticky lg:top-24">
      {/* Primary Salary & Apply Card */}
      <Card className="shadow-[var(--shadow-crisp)]">
        <CardContent className="flex flex-col gap-4 p-5">
          <div>
            <p className="text-xs font-medium text-[var(--text-muted)]">
              {t("publicUi.publishedSalaryLabel")}
            </p>
            <p
              className={cn(
                "mt-1 font-display text-2xl font-bold tabular-nums tracking-[-0.01em]",
                salary.typeLabel
                  ? "text-[var(--accent-primary)]"
                  : "text-[var(--text-primary)]",
              )}
            >
              {salary.primaryText}
            </p>
            {salary.typeLabel ? (
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                {t("publicUi.perMonthCurrency", {
                  type: salary.typeLabel,
                  currency: job.salaryCurrency,
                })}
              </p>
            ) : null}
          </div>

          {estimate ? (
            <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                <Calculator className="h-3.5 w-3.5 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
                <span>{estimate.label}</span>
              </div>
              <p className="mt-1 text-base font-semibold tabular-nums text-[var(--text-primary)]">
                {estimate.rangeText}
              </p>
              <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
                {t("jobs.salaryEstimateNote")}
              </p>
            </div>
          ) : null}

          <div className="flex flex-col gap-2 border-t border-[var(--border-default)] pt-4 text-sm text-[var(--text-secondary)]">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
                <Users className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("jobs.headcountLabel")}</span>
              </span>
              <span className="font-medium tabular-nums text-[var(--text-primary)]">
                {t("publicUi.headcountPositions", { count: job.headcount })}
              </span>
            </div>
            {job.deadlineAt ? (
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
                  <Calendar className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("jobs.deadlineLabel")}</span>
                </span>
                <span className="text-xs font-medium tabular-nums text-[var(--text-primary)]">
                  {formatVnDate(job.deadlineAt)}
                </span>
              </div>
            ) : null}
          </div>

          {/* Apply CTA */}
          {!job.isAcceptingApplications ? (
            <Button type="button" disabled className="min-h-[44px] w-full">
              {t("publicUi.jobClosedButton")}
            </Button>
          ) : !isSignedIn ? (
            <Link
              href={signInHref}
              className={cn(buttonVariants({ variant: "default", size: "lg" }), "min-h-[44px] w-full")}
            >
              <Send className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("jobs.applyNow")}</span>
            </Link>
          ) : activeApplicationId ? (
            <div className="flex flex-col gap-2 rounded-lg border border-[var(--status-success)]/30 bg-[var(--status-success-soft)] p-3 text-xs text-[var(--status-success-text)]">
              <div className="flex items-center gap-1.5 font-semibold">
                <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("apply.alreadyAppliedBanner")}</span>
              </div>
              <Link
                href={`/candidate/applications/${activeApplicationId}`}
                className={cn(buttonVariants({ variant: "outline", size: "sm" }), "min-h-[40px] w-full bg-[var(--bg-surface)]")}
              >
                <span>{t("publicUi.trackApplicationCta")}</span>
                <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              </Link>
            </div>
          ) : isCooldownActive && cooldownDate ? (
            <div className="flex flex-col gap-2 rounded-lg border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] p-3 text-xs text-[var(--status-warning-text)]">
              <div className="flex items-start gap-1.5 font-semibold">
                <Clock className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("apply.cooldownBanner")}</span>
              </div>
              <p className="text-[11px] tabular-nums">
                {t("publicUi.cooldownReopensOn", { date: formatVnDate(cooldownDate) })}
              </p>
              <Button type="button" disabled className="min-h-[40px] w-full">
                {t("jobs.applyNow")}
              </Button>
            </div>
          ) : applyContext ? (
            <Button
              type="button"
              size="lg"
              onClick={() => setApplyDrawerOpen(true)}
              className="min-h-[44px] w-full"
            >
              <Send className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("jobs.applyNow")}</span>
            </Button>
          ) : (
            <Link
              href={signInHref}
              className={cn(buttonVariants({ variant: "default", size: "lg" }), "min-h-[44px] w-full")}
            >
              <Send className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("jobs.applyNow")}</span>
            </Link>
          )}

          {/* Keep ApplyJobDrawer mounted while open so post-submit router.refresh() does not dismiss its success state */}
          {isSignedIn && applyContext ? (
            <ApplyJobDrawer
              jobId={job.id}
              jobSlug={job.slug}
              jobTitle={job.title}
              organizationName={job.organization.name}
              screeningQuestions={job.screeningQuestions}
              applyContext={applyContext}
              open={applyDrawerOpen}
              onOpenChange={setApplyDrawerOpen}
            />
          ) : null}

          <SaveJobButton
            jobId={job.id}
            initialSaved={isSaved}
            isSignedIn={isSignedIn}
            returnPath={jobPath}
            className="w-full"
          />

          <CompareJobButton
            job={{
              id: job.id,
              slug: job.slug,
              title: job.title,
              companyName: job.organization.name,
            }}
            variant="full"
          />

          {job.isAcceptingApplications && isSignedIn ? (
            <Link
              href={`/candidate/cvs/builder?jobSlug=${encodeURIComponent(job.slug)}`}
              data-testid="job-sidebar-tailor-cv-link"
              className={cn(buttonVariants({ variant: "outline", size: "sm" }), "min-h-[40px] w-full")}
            >
              <FileText className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("cvBuilder.tailorForJobAction")}</span>
            </Link>
          ) : null}

          <ReportJobDialog jobId={job.id} jobTitle={job.title} defaultEmail={userEmail} />
        </CardContent>
      </Card>

      {/* Pre-Apply JD–CV Fit Analyzer */}
      {job.isAcceptingApplications ? (
        isSignedIn && applyContext ? (
          <JdCvFitPanel
            jobId={job.id}
            jobTitle={job.title}
            cvs={applyContext.cvs}
            hasPriorAiConsent={applyContext.hasAiConsent}
            hasItProfileForFit={applyContext.hasItProfileForFit}
          />
        ) : (
          <Card className="border-[#bae6fd] bg-gradient-to-b from-[var(--accent-sky-soft)]/35 to-[var(--bg-surface)] shadow-[var(--shadow-crisp)]">
            <CardContent className="flex flex-col gap-3 p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--accent-sky-text)]">
                <CopilotCompassMark className="h-4 w-4" />
                <span>{t("jdCvFit.title")}</span>
              </div>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                {t("jdCvFit.subtitle")}
              </p>
              <Link
                href={signInHref}
                className={cn(buttonVariants({ variant: "outline", size: "sm" }), "min-h-[40px] w-full")}
              >
                <span>{t("publicUi.signInForFitCta")}</span>
              </Link>
            </CardContent>
          </Card>
        )
      ) : null}

      {/* Company 90d Trust Metrics Card */}
      <Card className="shadow-[var(--shadow-crisp)]">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Building2 className="h-4 w-4 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
              <Link
                href={`/companies/${job.organization.slug}`}
                className="transition-colors duration-150 hover:text-[var(--accent-primary)]"
              >
                {job.organization.name}
              </Link>
            </CardTitle>
            {job.organization.hasVerifiedDomain ? (
              <Badge variant="sky">
                <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                Verified Domain
              </Badge>
            ) : null}
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-3">
          <p className="text-xs font-medium text-[var(--text-muted)]">
            {t("companies.trustMetricsTitle")}
          </p>

          {hasQualifiedSla ? (
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3">
                <p className="text-[11px] text-[var(--text-muted)]">{t("publicUi.responseRate14d")}</p>
                <p className="mt-1 font-display text-lg font-bold tabular-nums text-[var(--accent-primary)]">
                  {formatNumberTrimmed(trust!.responseRate90d!)}%
                </p>
              </div>
              <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3">
                <p className="text-[11px] text-[var(--text-muted)]">{t("publicUi.medianResponseTime")}</p>
                <p className="mt-1 font-display text-lg font-bold tabular-nums text-[var(--accent-coral-text)]">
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

          <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
            <Link
              href={`/companies/${job.organization.slug}`}
              className="font-medium text-[var(--accent-primary)] hover:underline"
            >
              {t("publicUi.viewCompanyProfile")}
            </Link>
            {safeWebsiteUrl ? (
              <a
                href={safeWebsiteUrl}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--accent-primary)]"
              >
                <span>Website</span>
                <ExternalLink className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
              </a>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* Branch-aware Company Map Card (Click-to-Load Facade) */}
      <CompanyMapCard
        organizationId={job.organization.id}
        organizationName={job.organization.name}
        location={branchMapLocation}
        defaultEmail={userEmail}
      />
    </aside>
  );
}
