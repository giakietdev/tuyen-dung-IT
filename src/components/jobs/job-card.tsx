"use client";

import Link from "next/link";
import { MapPin, Clock, Briefcase, ArrowUpRight } from "lucide-react";
import { CompanyLogo } from "@/components/companies/company-logo";
import { useI18n } from "@/components/i18n/locale-provider";
import { VerifiedSealIcon } from "@/components/icons/craft-icons";
import { TechLogo } from "@/components/icons/tech-logos";
import { Badge } from "@/components/ui/badge";
import { SaveJobButton } from "@/features/candidate/engagement/components/save-job-button";
import { CompareJobButton } from "@/features/jobs/components/compare-job-button";
import { formatSalaryDisplay } from "@/features/salary/calculator-2026";
import type { PublicJobCardItem } from "@/features/jobs/queries";
import { getSkillCategoryTone } from "@/lib/brand-color";
import { getPortfolioDemoBadgeLabel, isPortfolioDemoOrg } from "@/lib/demo-showcase";
import { formatCityLabel } from "@/lib/locations";
import { cn } from "@/lib/utils";

export interface JobCardProps {
  job: PublicJobCardItem;
  className?: string;
  layout?: "row" | "grid";
  isSaved?: boolean;
  isSignedIn?: boolean;
  showSaveButton?: boolean;
  showCompareButton?: boolean;
  returnPath?: string;
}

const MAX_VISIBLE_SKILLS = 4;

function formatNumberTrimmed(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export function JobCard({
  job,
  className,
  layout = "row",
  isSaved = false,
  isSignedIn = false,
  showSaveButton = false,
  showCompareButton = false,
  returnPath = "/search",
}: JobCardProps) {
  const { locale, t } = useI18n();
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

  const isGrid = layout === "grid";
  const isDemoListing = isPortfolioDemoOrg(job.organization.slug);
  const maxVisibleSkills = isGrid ? 3 : MAX_VISIBLE_SKILLS;

  const mustHaveSkills = job.skills.filter((skill) => skill.requirementType === "must_have");
  const skillPool = mustHaveSkills.length > 0 ? mustHaveSkills : job.skills;
  const visibleSkills = skillPool.slice(0, maxVisibleSkills);
  const extraSkillsCount = Math.max(0, skillPool.length - maxVisibleSkills);

  const trust = job.organization.trustMetrics;
  const hasQualifiedSla =
    Boolean(trust?.sampleQualified) &&
    trust?.responseRate90d !== null &&
    trust?.responseRate90d !== undefined &&
    trust?.medianResponseHours90d !== null &&
    trust?.medianResponseHours90d !== undefined;

  const cityLabel = formatCityLabel(job.citySlug, locale);
  const workingFormLabel = t(`jobs.workingForms.${job.workingForm}`);
  const levelLabel = t(`jobs.levels.${job.level}`);

  return (
    <article
      className={cn(
        "vn-spring-lift group flex flex-col gap-4 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-crisp)] hover:border-[#a7f3d0] hover:shadow-[var(--shadow-raised)]",
        isGrid ? "h-full justify-between" : "sm:flex-row sm:items-start sm:justify-between",
        className,
      )}
    >
      {/* Zone 1 & Zone 2: Logo + Core Signal */}
      <div className="flex min-w-0 flex-1 items-start gap-4">
        <Link
          href={`/companies/${job.organization.slug}`}
          prefetch={false}
          aria-hidden="true"
          tabIndex={-1}
          className="shrink-0"
        >
          <CompanyLogo
            name={job.organization.name}
            slug={job.organization.slug}
            logoUrl={job.organization.logoUrl}
            size="md"
            interactive
            decorative
          />
        </Link>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold leading-relaxed text-[var(--text-primary)]">
              <Link
                href={`/jobs/${job.slug}`}
                prefetch={false}
                className="inline-flex items-center gap-1 transition-colors duration-150 group-hover:text-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
              >
                <span>{job.title}</span>
                <ArrowUpRight
                  className="h-3.5 w-3.5 shrink-0 opacity-0 transition-[opacity,transform] duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100 motion-reduce:transform-none"
                  strokeWidth={2}
                  aria-hidden="true"
                />
              </Link>
            </h3>
            {job.organization.hasVerifiedDomain ? (
              isGrid ? (
                <span
                  title="Verified Domain"
                  aria-label="Verified Domain"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#bae6fd] bg-[var(--accent-sky-soft)]"
                >
                  <VerifiedSealIcon className="h-3.5 w-3.5" />
                </span>
              ) : (
                <Badge variant="sky">
                  <VerifiedSealIcon className="h-3.5 w-3.5" />
                  Verified Domain
                </Badge>
              )
            ) : null}
            {isDemoListing ? (
              <Badge variant="outline" className="text-[var(--text-muted)]">
                {isGrid ? "Demo" : getPortfolioDemoBadgeLabel(locale)}
              </Badge>
            ) : null}
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-sm leading-relaxed text-[var(--text-secondary)]">
            <Link
              href={`/companies/${job.organization.slug}`}
              prefetch={false}
              className="font-medium text-[var(--text-primary)] transition-colors duration-150 hover:text-[var(--accent-primary)]"
            >
              {job.organization.name}
            </Link>

            <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
              <MapPin className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              {job.workingForm === "remote" ? (
                <span className="inline-flex items-center gap-1.5">
                  <span>{cityLabel}</span>
                  <span className="rounded-full border border-[#bae6fd] bg-[var(--accent-sky-soft)] px-2 py-0.5 text-xs font-medium text-[var(--accent-sky-text)]">
                    {workingFormLabel}
                  </span>
                </span>
              ) : (
                <span>
                  {cityLabel} · {workingFormLabel}
                </span>
              )}
            </span>

            <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)]">
              <Briefcase className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{levelLabel}</span>
            </span>

            {hasQualifiedSla ? (
              <span className="inline-flex items-center gap-1 text-xs font-medium tabular-nums text-[var(--accent-coral-text)]">
                <Clock
                  className="h-3.5 w-3.5 shrink-0 text-[var(--accent-coral)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>
                  {t("publicUi.slaResponseFormat", {
                    rate: formatNumberTrimmed(trust!.responseRate90d!),
                    hours: formatNumberTrimmed(trust!.medianResponseHours90d!),
                  })}
                </span>
              </span>
            ) : !isGrid ? (
              <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)]">
                <Clock className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("publicUi.slaCollecting")}</span>
              </span>
            ) : null}
          </div>

          {visibleSkills.length > 0 ? (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {visibleSkills.map((skill) => {
                const skillTone = getSkillCategoryTone(skill.category, skill.name);
                return (
                  <Link
                    key={skill.id}
                    href={`/viec-lam-it/${skill.canonicalSlug}`}
                    prefetch={false}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md border border-[var(--border-default)] bg-[var(--bg-subtle)]/70 px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--bg-surface)]",
                      skillTone.hoverLight,
                    )}
                  >
                    <TechLogo name={skill.name} category={skill.category} className="h-3.5 w-3.5" />
                    {skill.name}
                  </Link>
                );
              })}
              {extraSkillsCount > 0 ? (
                <span className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1 text-xs tabular-nums text-[var(--text-muted)]">
                  +{extraSkillsCount}
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {/* Zone 3: Salary Signal */}
      <div
        className={cn(
          "flex shrink-0 flex-row items-center justify-between gap-3 border-t border-[var(--border-default)] pt-3",
          isGrid ? "w-full" : "sm:flex-col sm:items-end sm:border-t-0 sm:pt-0",
        )}
      >
        <div className={cn("space-y-0.5", isGrid ? "text-left" : "sm:text-right")}>
          <p
            className={cn(
              "tabular-nums",
              isGrid ? "text-[17px] font-extrabold sm:text-lg" : "text-base font-bold",
              salary.typeLabel
                ? "text-[var(--accent-primary)]"
                : "text-[var(--text-secondary)]",
            )}
          >
            {salary.primaryText}
          </p>
          {salary.typeLabel ? (
            <p className="text-xs text-[var(--text-muted)]">
              {t("publicUi.perMonth", { type: salary.typeLabel })}
            </p>
          ) : (
            <p className="text-xs text-[var(--text-muted)]">
              {t("publicUi.salaryDiscussInInterview")}
            </p>
          )}
        </div>
        {isGrid && !showSaveButton && !showCompareButton ? (
          <Link
            href={`/jobs/${job.slug}`}
            prefetch={false}
            className="inline-flex items-center gap-1 rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)]/70 px-3 py-1.5 text-xs font-semibold text-[var(--text-secondary)] transition-colors duration-150 group-hover:border-[#a7f3d0] group-hover:bg-[#ecfdf5] group-hover:text-[#065f46]"
          >
            <span>{t("publicUi.detailsCta")}</span>
            <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
          </Link>
        ) : null}
        {showSaveButton || showCompareButton ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {showCompareButton ? (
              <CompareJobButton
                job={{
                  id: job.id,
                  slug: job.slug,
                  title: job.title,
                  companyName: job.organization.name,
                }}
                variant="compact"
              />
            ) : null}
            {showSaveButton ? (
              <SaveJobButton
                jobId={job.id}
                initialSaved={isSaved}
                isSignedIn={isSignedIn}
                returnPath={returnPath}
                variant="compact"
              />
            ) : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}
