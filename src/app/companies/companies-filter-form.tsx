"use client";

import * as React from "react";
import Link from "next/link";
import { RotateCcw, Search } from "lucide-react";
import { useI18n } from "@/components/i18n/locale-provider";
import { buttonVariants } from "@/components/ui/button";
import { COMPANY_MODELS, type CompanyModel } from "@/db/schema";
import { VN_LOCATIONS, getLocationDisplayName } from "@/lib/locations";

export interface CompaniesFilterFormProps {
  q: string;
  city: string;
  model?: CompanyModel;
}

export function CompaniesFilterForm({ q, city, model }: CompaniesFilterFormProps) {
  const { locale, t } = useI18n();
  const hasActiveFilters = Boolean(q || city || model);

  function handleSelectChange(event: React.ChangeEvent<HTMLSelectElement>) {
    event.currentTarget.form?.requestSubmit();
  }

  return (
    <form
      action="/companies"
      method="get"
      className="mb-6 flex flex-col gap-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-crisp)] sm:flex-row sm:flex-wrap sm:items-center"
    >
      <div className="relative flex-1 sm:min-w-[220px]">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder={t("companies.searchPlaceholder")}
          aria-label={t("companies.title")}
          className="h-10 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] pl-9 pr-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20"
        />
      </div>

      <select
        name="city"
        aria-label={t("jobs.cityLabel")}
        defaultValue={city}
        onChange={handleSelectChange}
        className="h-10 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)]"
      >
        <option value="">{t("jobs.allCities")}</option>
        {VN_LOCATIONS.map((loc) => (
          <option key={loc.slug} value={loc.slug}>
            {getLocationDisplayName(loc, locale)}
          </option>
        ))}
      </select>

      <select
        name="model"
        aria-label={t("companies.modelLabel")}
        defaultValue={model ?? ""}
        onChange={handleSelectChange}
        className="h-10 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)]"
      >
        <option value="">{t("publicUi.allCompanyModels")}</option>
        {COMPANY_MODELS.map((m) => (
          <option key={m} value={m}>
            {t(`companies.models.${m}`)}
          </option>
        ))}
      </select>

      <button type="submit" className={buttonVariants({ variant: "default", size: "default" })}>
        {t("publicUi.searchBtn")}
      </button>

      {hasActiveFilters ? (
        <Link
          href="/companies"
          className={buttonVariants({ variant: "outline", size: "default" })}
        >
          <RotateCcw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          <span>{t("jobs.resetFilters")}</span>
        </Link>
      ) : null}
    </form>
  );
}
