"use client";

import Link from "next/link";
import { ArrowRight, ArrowUpRight, Briefcase, MapPin, Target } from "lucide-react";
import { CompanyLogo } from "@/components/companies/company-logo";
import { useI18n } from "@/components/i18n/locale-provider";
import { VerifiedSealIcon } from "@/components/icons/craft-icons";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { CompareJobButton } from "@/features/jobs/components/compare-job-button";
import type { RecommendedJobItem } from "@/features/jobs/recommendations";
import { formatSalaryDisplay } from "@/features/salary/calculator-2026";
import type { MessageKey } from "@/lib/i18n";
import { formatCityLabel } from "@/lib/locations";
import { cn } from "@/lib/utils";

export interface RecommendedJobsSectionProps {
  items: readonly RecommendedJobItem[];
  hasProfileSignal: boolean;
  showColdStart?: boolean;
  variant?: "dashboard" | "home";
  className?: string;
}

export function RecommendedJobsSection({
  items,
  hasProfileSignal,
  showColdStart = false,
  variant = "dashboard",
  className,
}: RecommendedJobsSectionProps) {
  const { locale, t } = useI18n();
  if (!hasProfileSignal) {
    if (!showColdStart) {
      return null;
    }

    return (
      <section
        aria-label={t("recommendations.title")}
        className={cn(
          "rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-crisp)]",
          className
        )}
      >
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3.5">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[var(--accent-sky-text)]">
              <Target className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <div className="max-w-[60ch]">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                {t("recommendations.coldStartTitle")}
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-[var(--text-secondary)]">
                {t("recommendations.coldStartDescription")}
              </p>
            </div>
          </div>
          <Link
            href="/candidate/profile"
            className={cn(buttonVariants({ variant: "default", size: "sm" }), "shrink-0")}
          >
            <span>{t("recommendations.coldStartCta")}</span>
            <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </Link>
        </div>
      </section>
    );
  }

  if (items.length === 0) {
    return null;
  }

  const isHome = variant === "home";

  return (
    <section
      aria-label={t("recommendations.title")}
      data-testid="recommended-jobs-section"
      className={cn("space-y-4", className)}
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="max-w-[62ch]">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#a7f3d0] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]">
              <Target className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <h2
              className={cn(
                "font-display font-bold tracking-[-0.012em] text-[var(--text-primary)]",
                isHome ? "text-[26px] leading-[1.25] sm:text-[31px]" : "text-xl"
              )}
            >
              {t("recommendations.title")}
            </h2>
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-secondary)]">
            {t("recommendations.subtitle")}
          </p>
        </div>

        <Link
          href="/search"
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          <span>{t("recommendations.viewAllJobs")}</span>
          <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        </Link>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {items.map((job) => {
          const salary = formatSalaryDisplay(
            {
              salaryCurrency: job.salaryCurrency,
              salaryType: job.salaryType,
              salaryMin: job.salaryMin,
              salaryMax: job.salaryMax,
              isNegotiable: job.isNegotiable,
            },
            locale
          );
          const matchedSkills = job.match.matchedSkills.slice(0, 3);

          return (
            <article
              key={job.id}
              className="vn-spring-lift group flex h-full flex-col justify-between gap-4 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-crisp)] hover:border-[#a7f3d0] hover:shadow-[var(--shadow-raised)]"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <Link
                      href={`/companies/${job.organization.slug}`}
                      aria-hidden="true"
                      tabIndex={-1}
                      className="shrink-0"
                    >
                      <CompanyLogo
                        name={job.organization.name}
                        slug={job.organization.slug}
                        logoUrl={job.organization.logoUrl}
                        size="sm"
                        interactive
                        decorative
                      />
                    </Link>
                    <div className="min-w-0">
                      <h3 className="text-base font-semibold leading-snug text-[var(--text-primary)]">
                        <Link
                          href={`/jobs/${job.slug}`}
                          className="transition-colors duration-150 group-hover:text-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
                        >
                          {job.title}
                        </Link>
                      </h3>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                        <Link
                          href={`/companies/${job.organization.slug}`}
                          className="font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)]"
                        >
                          {job.organization.name}
                        </Link>
                        {job.organization.hasVerifiedDomain ? (
                          <VerifiedSealIcon className="h-3.5 w-3.5 shrink-0" />
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <Badge
                    variant={job.match.score >= 70 ? "success" : "sky"}
                    className="shrink-0 tabular-nums"
                  >
                    {t("recommendations.matchBadge", { score: job.match.score })}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>
                      {formatCityLabel(job.citySlug, locale)} ·{" "}
                      {t(`jobs.workingForms.${job.workingForm}` as MessageKey)}
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Briefcase className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>{t(`jobs.levels.${job.level}` as MessageKey)}</span>
                  </span>
                </div>

                {matchedSkills.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-medium text-[var(--text-muted)]">
                      {t("recommendations.matchedSkillsLabel")}:
                    </span>
                    {matchedSkills.map((skillName) => (
                      <span
                        key={skillName}
                        className="rounded-md border border-[#a7f3d0] bg-[var(--accent-primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--status-success-text)]"
                      >
                        {skillName}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-default)] pt-3">
                <div>
                  <p
                    className={cn(
                      "text-sm font-bold tabular-nums",
                      salary.typeLabel
                        ? "text-[var(--accent-primary)]"
                        : "text-[var(--text-secondary)]"
                    )}
                  >
                    {salary.primaryText}
                  </p>
                  {salary.typeLabel ? (
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {t("publicUi.perMonth", { type: salary.typeLabel })}
                    </p>
                  ) : null}
                </div>

                <div className="flex items-center gap-2">
                  <CompareJobButton
                    job={{
                      id: job.id,
                      slug: job.slug,
                      title: job.title,
                      companyName: job.organization.name,
                    }}
                    variant="compact"
                  />
                  <Link
                    href={`/jobs/${job.slug}`}
                    className={cn(buttonVariants({ variant: "outline", size: "sm" }), "h-8 text-xs")}
                  >
                    <span>{t("recommendations.viewDetailAction")}</span>
                    <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
