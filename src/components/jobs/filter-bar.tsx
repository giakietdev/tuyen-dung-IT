"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Search, ShieldCheck, X, RotateCcw, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { JOB_LEVELS, WORKING_FORMS, type JobLevel, type WorkingForm } from "@/db/schema/jobs";
import {
  JOB_SEARCH_SORTS,
  normalizeJobSearchFilters,
  serializeJobSearchParams,
  type JobSearchFilters,
  type JobSearchSort,
} from "@/features/jobs/schemas";
import { useI18n } from "@/components/i18n/locale-provider";
import { VN_LOCATIONS, formatCityLabel, getLocationDisplayName } from "@/lib/locations";
import { getSkillCategoryTone } from "@/lib/brand-color";
import { cn } from "@/lib/utils";

export interface FilterSkillOption {
  name: string;
  canonicalSlug: string;
  activeJobsCount?: number;
}

export interface FilterBarProps {
  filters: JobSearchFilters;
  skillsOptions: FilterSkillOption[];
  basePath?: string;
  onFiltersChange?: (next: JobSearchFilters) => void;
}

const SALARY_MIN_PRESET_VALUES = [
  { millions: null, value: "" },
  { millions: 15, value: "15000000" },
  { millions: 25, value: "25000000" },
  { millions: 40, value: "40000000" },
  { millions: 60, value: "60000000" },
  { millions: 80, value: "80000000" },
  { millions: 100, value: "100000000" },
] as const;

interface ActiveToken {
  key: string;
  label: string;
  tone?: "default" | "sky" | "emerald" | "coral";
  dotClass?: string;
  onRemove: () => void;
}

const SELECT_CLASS =
  "h-10 min-h-[40px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] shadow-[0_1px_2px_rgba(9,9,11,0.03)] transition-colors duration-150 hover:border-[var(--text-muted)] focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20 sm:w-auto";

export function FilterBar({
  filters,
  skillsOptions,
  basePath = "/search",
  onFiltersChange,
}: FilterBarProps) {
  const router = useRouter();
  const { locale, t } = useI18n();

  const sortLabels: Record<JobSearchSort, string> = {
    relevance: t("jobs.sortRelevance"),
    newest: t("jobs.sortNewest"),
    salary_desc: t("jobs.sortSalaryDesc"),
  };

  const skillNameBySlug = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const option of skillsOptions) {
      map.set(option.canonicalSlug, option.name);
    }
    return map;
  }, [skillsOptions]);

  const applyFilters = React.useCallback(
    (patch: Partial<JobSearchFilters>) => {
      const next = normalizeJobSearchFilters({
        ...filters,
        ...patch,
        page: 1,
      });

      if (onFiltersChange) {
        onFiltersChange(next);
        return;
      }

      const qs = serializeJobSearchParams(next);
      router.push(qs ? `${basePath}?${qs}` : basePath);
    },
    [filters, onFiltersChange, router, basePath],
  );

  const handleReset = React.useCallback(() => {
    const reset = normalizeJobSearchFilters({
      page: 1,
      pageSize: filters.pageSize,
    });
    if (onFiltersChange) {
      onFiltersChange(reset);
      return;
    }
    router.push(basePath);
  }, [filters.pageSize, onFiltersChange, router, basePath]);

  const handleSearchSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const rawQ = formData.get("q");
    applyFilters({ q: typeof rawQ === "string" ? rawQ : "" });
  };

  const activeTokens: ActiveToken[] = [];

  if (filters.q) {
    activeTokens.push({
      key: "q",
      label: t("publicUi.filterTokenQuery", { value: filters.q }),
      onRemove: () => {
        applyFilters({ q: "" });
      },
    });
  }

  for (const skillSlug of filters.skills) {
    const displayName = skillNameBySlug.get(skillSlug) ?? skillSlug;
    activeTokens.push({
      key: `skill:${skillSlug}`,
      label: t("publicUi.filterTokenSkill", { value: displayName }),
      dotClass: getSkillCategoryTone(displayName).dotLight,
      onRemove: () =>
        applyFilters({
          skills: filters.skills.filter((s) => s !== skillSlug),
        }),
    });
  }

  for (const level of filters.level) {
    activeTokens.push({
      key: `level:${level}`,
      label: t("publicUi.filterTokenLevel", { value: t(`jobs.levels.${level}`) }),
      onRemove: () =>
        applyFilters({
          level: filters.level.filter((l) => l !== level),
        }),
    });
  }

  for (const form of filters.workingForm) {
    activeTokens.push({
      key: `workingForm:${form}`,
      label: t("publicUi.filterTokenWorkingForm", { value: t(`jobs.workingForms.${form}`) }),
      tone: form === "remote" ? "sky" : "default",
      onRemove: () =>
        applyFilters({
          workingForm: filters.workingForm.filter((wf) => wf !== form),
        }),
    });
  }

  if (filters.city) {
    activeTokens.push({
      key: "city",
      label: t("publicUi.filterTokenCity", { value: formatCityLabel(filters.city, locale) }),
      tone: "coral",
      onRemove: () => applyFilters({ city: null }),
    });
  }

  if (filters.salaryMinVnd !== null) {
    const millions = Math.round(filters.salaryMinVnd / 1_000_000);
    activeTokens.push({
      key: "salaryMinVnd",
      label: t("publicUi.filterTokenSalaryMin", { millions }),
      tone: "emerald",
      onRemove: () => applyFilters({ salaryMinVnd: null }),
    });
  }

  if (filters.verifiedDomainOnly) {
    activeTokens.push({
      key: "verifiedDomainOnly",
      label: "Verified Domain",
      tone: "sky",
      onRemove: () => applyFilters({ verifiedDomainOnly: false }),
    });
  }

  if (filters.companySlug) {
    activeTokens.push({
      key: "companySlug",
      label: t("publicUi.filterTokenCompany", { value: filters.companySlug }),
      onRemove: () => applyFilters({ companySlug: null }),
    });
  }

  return (
    <section
      aria-label={t("jobs.filtersTitle")}
      className="relative rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-crisp)]"
    >
      {/* Row 1: Keyword search */}
      <form onSubmit={handleSearchSubmit} className="flex flex-col gap-2.5 sm:flex-row">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <Input
            key={filters.q}
            type="search"
            name="q"
            defaultValue={filters.q}
            placeholder={t("jobs.searchPlaceholder")}
            aria-label={t("jobs.searchTitle")}
            className="min-h-[40px] pl-9"
          />
        </div>
        <Button type="submit" className="min-h-[40px] shrink-0">
          <Search className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          <span>{t("jobs.searchButton")}</span>
        </Button>
      </form>

      {/* Row 2: Horizontal multi-facet controls */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="hidden items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] lg:inline-flex">
          <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          <span>{t("publicUi.filterPrefix")}</span>
        </span>

        {/* Skill picker */}
        <select
          aria-label={t("publicUi.filterSelectSkillAria")}
          value=""
          onChange={(event) => {
            const slug = event.target.value;
            if (slug && !filters.skills.includes(slug)) {
              applyFilters({ skills: [...filters.skills, slug] });
            }
          }}
          className={SELECT_CLASS}
        >
          <option value="">{t("publicUi.filterAddSkill")}</option>
          {skillsOptions.map((skill) => (
            <option
              key={skill.canonicalSlug}
              value={skill.canonicalSlug}
              disabled={filters.skills.includes(skill.canonicalSlug)}
            >
              {skill.name}
              {skill.activeJobsCount !== undefined ? ` (${skill.activeJobsCount})` : ""}
            </option>
          ))}
        </select>

        {/* Level */}
        <select
          aria-label={t("jobs.levelLabel")}
          value={filters.level[0] ?? ""}
          onChange={(event) => {
            const val = event.target.value as JobLevel | "";
            applyFilters({ level: val ? [val] : [] });
          }}
          className={SELECT_CLASS}
        >
          <option value="">{t("publicUi.filterAllLevels")}</option>
          {JOB_LEVELS.map((lvl) => (
            <option key={lvl} value={lvl}>
              {t(`jobs.levels.${lvl}`)}
            </option>
          ))}
        </select>

        {/* Working Form */}
        <select
          aria-label={t("jobs.workingFormLabel")}
          value={filters.workingForm[0] ?? ""}
          onChange={(event) => {
            const val = event.target.value as WorkingForm | "";
            applyFilters({ workingForm: val ? [val] : [] });
          }}
          className={SELECT_CLASS}
        >
          <option value="">{t("publicUi.filterAllWorkingForms")}</option>
          {WORKING_FORMS.map((wf) => (
            <option key={wf} value={wf}>
              {t(`jobs.workingForms.${wf}`)}
            </option>
          ))}
        </select>

        {/* City */}
        <select
          aria-label={t("jobs.cityLabel")}
          value={filters.city ?? ""}
          onChange={(event) => {
            applyFilters({ city: event.target.value || null });
          }}
          className={SELECT_CLASS}
        >
          <option value="">{t("jobs.allCities")}</option>
          {VN_LOCATIONS.map((loc) => (
            <option key={loc.slug} value={loc.slug}>
              {getLocationDisplayName(loc, locale)}
            </option>
          ))}
        </select>

        {/* Min Gross VND Salary */}
        <select
          aria-label={t("jobs.salaryMinLabel")}
          value={filters.salaryMinVnd !== null ? String(filters.salaryMinVnd) : ""}
          onChange={(event) => {
            const val = event.target.value;
            applyFilters({ salaryMinVnd: val ? Number.parseInt(val, 10) : null });
          }}
          className={SELECT_CLASS}
        >
          {SALARY_MIN_PRESET_VALUES.map((preset) => (
            <option key={preset.value || "all"} value={preset.value}>
              {preset.millions === null
                ? t("publicUi.filterAllSalaries")
                : t("publicUi.filterFromMillionsGross", { millions: preset.millions })}
            </option>
          ))}
        </select>

        {/* Verified Domain Toggle */}
        <button
          type="button"
          aria-pressed={filters.verifiedDomainOnly}
          onClick={() => applyFilters({ verifiedDomainOnly: !filters.verifiedDomainOnly })}
          className={cn(
            "inline-flex min-h-[40px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 text-sm font-medium transition-colors duration-150 sm:w-auto sm:justify-start",
            filters.verifiedDomainOnly
              ? "border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[var(--accent-sky-text)]"
              : "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--accent-sky)]/50 hover:bg-[var(--accent-sky-soft)]/40 hover:text-[var(--accent-sky-text)]",
          )}
        >
          <ShieldCheck
            className={cn(
              "h-4 w-4",
              filters.verifiedDomainOnly ? "text-[var(--accent-sky)]" : "text-[var(--accent-sky)]/80",
            )}
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>Verified Domain</span>
        </button>

        {/* Sort */}
        <select
          aria-label={t("jobs.sortLabel")}
          value={filters.sort}
          onChange={(event) => {
            applyFilters({ sort: event.target.value as JobSearchSort });
          }}
          className={cn(SELECT_CLASS, "sm:ml-auto")}
        >
          {JOB_SEARCH_SORTS.map((sortKey) => (
            <option key={sortKey} value={sortKey}>
              {sortLabels[sortKey]}
            </option>
          ))}
        </select>
      </div>

      {/* Row 3: Active Filter Tokens */}
      {activeTokens.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--border-default)] pt-3">
          {activeTokens.map((token) => (
            <span
              key={token.key}
              className={cn(
                "inline-flex min-h-[40px] items-center gap-1.5 rounded-full border pl-3 pr-1 text-xs font-medium",
                token.tone === "sky"
                  ? "border-[#bae6fd] bg-[var(--accent-sky-soft)]/70 text-[var(--accent-sky-text)]"
                  : token.tone === "emerald"
                    ? "border-[var(--accent-primary)]/25 bg-[var(--accent-primary-soft)] text-[var(--status-success-text)]"
                    : token.tone === "coral"
                      ? "border-[#fed7aa] bg-[var(--accent-coral-soft)] text-[var(--accent-coral-text)]"
                      : "border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-primary)]",
              )}
            >
              {token.dotClass ? (
                <span className={cn("h-1.5 w-1.5 rounded-full", token.dotClass)} aria-hidden="true" />
              ) : null}
              <span>{token.label}</span>
              <button
                type="button"
                aria-label={t("publicUi.filterRemoveAria", { label: token.label })}
                onClick={token.onRemove}
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-current opacity-70 transition-[opacity,background-color] duration-150 hover:bg-black/5 hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </span>
          ))}

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleReset}
            className="min-h-[40px] text-xs font-medium text-[var(--text-secondary)]"
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("publicUi.filterResetShort")}</span>
          </Button>
        </div>
      ) : null}
    </section>
  );
}
