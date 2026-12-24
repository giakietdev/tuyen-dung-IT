"use client";

import * as React from "react";
import { AlertCircle, BarChart3, CheckCircle2, TrendingUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { JobLevel } from "@/db/schema/jobs";
import type { SalaryBenchmarkResult, SalaryPercentileStats } from "@/features/salary/benchmark";
import { useI18n } from "@/components/i18n/locale-provider";
import { cn } from "@/lib/utils";

function formatMillions(vnd: number | null, intlLocale: string, unit: string): string {
  if (vnd === null) return "—";
  const decimal = new Intl.NumberFormat(intlLocale, { maximumFractionDigits: 1 });
  return `${decimal.format(vnd / 1_000_000)} ${unit}`;
}

export interface SalaryBenchmarkHintProps {
  level: JobLevel;
  citySlug: string;
  primarySkillSlug: string | null;
  currentSalaryVndGrossMidpoint: number | null;
  isNegotiable: boolean;
}

export function SalaryBenchmarkHint({
  level,
  citySlug,
  primarySkillSlug,
  currentSalaryVndGrossMidpoint,
  isNegotiable,
}: SalaryBenchmarkHintProps) {
  const { t, intlLocale } = useI18n();
  const millionUnit = t("wsFull.common.millionUnit");
  const [benchmark, setBenchmark] = React.useState<SalaryBenchmarkResult | null>(null);

  React.useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams();
      params.set("level", level);
      if (citySlug) params.set("city", citySlug);
      if (primarySkillSlug) params.set("skill", primarySkillSlug);

      fetch(`/api/v1/salary/benchmark?${params.toString()}`, {
        signal: controller.signal,
      })
        .then(async (res) => {
          if (!res.ok) return;
          const json = (await res.json()) as SalaryBenchmarkResult & { success?: boolean };
          if (!controller.signal.aborted && json.success) {
            setBenchmark(json);
          }
        })
        .catch(() => {
          // Silently ignore abort / offline errors in non-blocking hint widget
        });
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [level, citySlug, primarySkillSlug]);

  if (!benchmark) {
    return null;
  }

  const effectiveStats: SalaryPercentileStats | null =
    !benchmark.stats.isLowSample
      ? benchmark.stats
      : benchmark.fallback?.stats && benchmark.fallback.stats.sampleCount > 0
        ? benchmark.fallback.stats
        : benchmark.stats.sampleCount > 0
          ? benchmark.stats
          : null;

  if (!effectiveStats || effectiveStats.medianGrossVnd === null) {
    return null;
  }

  const p25 = effectiveStats.p25GrossVnd ?? effectiveStats.medianGrossVnd;
  const p75 = effectiveStats.p75GrossVnd ?? effectiveStats.medianGrossVnd;

  let stance: "below" | "competitive" | "top25" | null = null;
  if (!isNegotiable && currentSalaryVndGrossMidpoint !== null && currentSalaryVndGrossMidpoint > 0) {
    if (currentSalaryVndGrossMidpoint < p25) {
      stance = "below";
    } else if (currentSalaryVndGrossMidpoint >= p75) {
      stance = "top25";
    } else {
      stance = "competitive";
    }
  }

  return (
    <div
      data-testid="salary-benchmark-hint"
      className="rounded-xl border border-[#bae6fd] bg-[var(--accent-sky-soft)]/40 p-3.5 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--accent-sky-text)]">
          <BarChart3 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          <span>{t("salaryBenchmark.jobFormHintTitle")}</span>
        </span>
        <span className="tabular-nums text-[var(--text-secondary)]">
          {t("salaryBenchmark.jobFormSampleNote", {
            median: formatMillions(effectiveStats.medianGrossVnd, intlLocale, millionUnit),
            count: effectiveStats.sampleCount,
          })}
        </span>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2 tabular-nums">
        <Badge variant="outline" className="bg-[var(--bg-surface)] text-[var(--text-secondary)]">
          P25: {formatMillions(p25, intlLocale, millionUnit)}
        </Badge>
        <Badge variant="sky">
          P50: {formatMillions(effectiveStats.medianGrossVnd, intlLocale, millionUnit)}
        </Badge>
        <Badge variant="outline" className="bg-[var(--bg-surface)] text-[var(--text-secondary)]">
          P75: {formatMillions(p75, intlLocale, millionUnit)}
        </Badge>
      </div>

      {stance === "below" ? (
        <p className={cn("mt-2 flex items-start gap-1.5 font-medium text-[var(--status-warning-text)]")}>
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>{t("salaryBenchmark.jobFormBelowP25", { p25: formatMillions(p25, intlLocale, millionUnit) })}</span>
        </p>
      ) : stance === "top25" ? (
        <p className="mt-2 flex items-start gap-1.5 font-medium text-[var(--status-success-text)]">
          <TrendingUp className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>{t("salaryBenchmark.jobFormTop25", { p75: formatMillions(p75, intlLocale, millionUnit) })}</span>
        </p>
      ) : stance === "competitive" ? (
        <p className="mt-2 flex items-start gap-1.5 font-medium text-[var(--accent-sky-text)]">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>
            {t("salaryBenchmark.jobFormCompetitive", {
              p25: formatMillions(p25, intlLocale, millionUnit),
              p75: formatMillions(p75, intlLocale, millionUnit),
            })}
          </span>
        </p>
      ) : null}
    </div>
  );
}
