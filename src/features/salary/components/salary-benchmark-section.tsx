"use client";

import * as React from "react";
import {
  AlertCircle,
  BarChart3,
  Calculator,
  Loader2,
  TrendingUp,
} from "lucide-react";
import { useI18n } from "@/components/i18n/locale-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { JOB_LEVELS, type JobLevel } from "@/db/schema/jobs";
import type { SalaryBenchmarkResult } from "@/features/salary/benchmark";
import { SalaryCalculatorClient } from "@/features/salary/components/salary-calculator-client";
import type { MessageKey } from "@/lib/i18n";
import { VN_LOCATIONS, getLocationDisplayName } from "@/lib/locations";
import { cn } from "@/lib/utils";

const SELECT_CLASS =
  "flex h-10 w-full items-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-0 text-sm text-[var(--text-primary)] transition-colors duration-150 focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20";

export interface SalaryBenchmarkSectionProps {
  initialBenchmark: SalaryBenchmarkResult;
  withCalculator?: boolean;
  onApplyMedianGross?: (grossVnd: number) => void;
}

export function SalaryBenchmarkSection({
  initialBenchmark,
  withCalculator = false,
  onApplyMedianGross,
}: SalaryBenchmarkSectionProps) {
  const { locale, intlLocale, t } = useI18n();
  const decimalFormatter = React.useMemo(
    () => new Intl.NumberFormat(intlLocale, { maximumFractionDigits: 1 }),
    [intlLocale]
  );
  const formatMillions = React.useCallback(
    (vnd: number | null): string => {
      if (vnd === null) return "—";
      return t("publicUi.millionsVnd", {
        amount: decimalFormatter.format(vnd / 1_000_000),
      });
    },
    [decimalFormatter, t]
  );
  const [benchmark, setBenchmark] = React.useState<SalaryBenchmarkResult>(initialBenchmark);
  const [level, setLevel] = React.useState<string>(initialBenchmark.filters.level ?? "");
  const [skill, setSkill] = React.useState<string>(initialBenchmark.filters.skillSlug ?? "");
  const [city, setCity] = React.useState<string>(initialBenchmark.filters.citySlug ?? "");
  const [loading, setLoading] = React.useState(false);

  const [calcAmountVnd, setCalcAmountVnd] = React.useState<number>(50_000_000);
  const [calcVersion, setCalcVersion] = React.useState<number>(0);
  const calculatorAnchorRef = React.useRef<HTMLDivElement>(null);
  const isFirstRenderRef = React.useRef(true);

  React.useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }

    const controller = new AbortController();
    const params = new URLSearchParams();
    if (level) params.set("level", level);
    if (skill) params.set("skill", skill);
    if (city) params.set("city", city);

    setLoading(true);
    const qs = params.toString();
    fetch(qs ? `/api/v1/salary/benchmark?${qs}` : "/api/v1/salary/benchmark", {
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
        // Ignore aborts and transient network failures
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [level, skill, city]);

  const effectiveStats =
    benchmark.stats.sampleCount > 0
      ? benchmark.stats
      : (benchmark.fallback?.stats ?? benchmark.stats);

  const handleApplyMedian = (grossVnd: number | null) => {
    if (!grossVnd || grossVnd <= 0) return;
    if (onApplyMedianGross) {
      onApplyMedianGross(grossVnd);
      return;
    }
    setCalcAmountVnd(grossVnd);
    setCalcVersion((v) => v + 1);
    calculatorAnchorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const maxLevelP75 = Math.max(
    1,
    ...benchmark.byLevel.map((item) => item.p75GrossVnd ?? item.medianGrossVnd ?? 0)
  );

  return (
    <div className="space-y-8">
      {withCalculator ? (
        <div ref={calculatorAnchorRef} id="salary-calculator" className="scroll-mt-24">
          <SalaryCalculatorClient key={calcVersion} initialAmountVnd={calcAmountVnd} />
        </div>
      ) : null}

      <section aria-label={t("salaryBenchmark.title")} className="space-y-6">
        <Card className="shadow-[var(--shadow-crisp)]">
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent-sky-soft)] text-[var(--accent-sky-text)]">
                    <BarChart3 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </span>
                  <CardTitle>{t("salaryBenchmark.title")}</CardTitle>
                </div>
                <CardDescription>{t("salaryBenchmark.subtitle")}</CardDescription>
              </div>

              {effectiveStats.medianGrossVnd ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleApplyMedian(effectiveStats.medianGrossVnd)}
                >
                  <Calculator className="h-4 w-4 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("salaryBenchmark.applyMedianAction")}</span>
                </Button>
              ) : null}
            </div>
          </CardHeader>

          <CardContent className="space-y-6">
            {/* Filters */}
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="benchmark-level">{t("salaryBenchmark.levelLabel")}</Label>
                <select
                  id="benchmark-level"
                  value={level}
                  onChange={(e) => setLevel(e.target.value)}
                  className={SELECT_CLASS}
                >
                  <option value="">{t("salaryBenchmark.allLevels")}</option>
                  {JOB_LEVELS.map((lv: JobLevel) => (
                    <option key={lv} value={lv}>
                      {t(`jobs.levels.${lv}` as MessageKey)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="benchmark-skill">{t("salaryBenchmark.skillLabel")}</Label>
                <select
                  id="benchmark-skill"
                  value={skill}
                  onChange={(e) => setSkill(e.target.value)}
                  className={SELECT_CLASS}
                >
                  <option value="">{t("salaryBenchmark.allSkills")}</option>
                  {benchmark.availableSkills.map((item) => (
                    <option key={item.slug} value={item.slug}>
                      {item.name} ({item.sampleCount})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="benchmark-city">{t("salaryBenchmark.cityLabel")}</Label>
                <select
                  id="benchmark-city"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className={SELECT_CLASS}
                >
                  <option value="">{t("salaryBenchmark.allCities")}</option>
                  {VN_LOCATIONS.map((loc) => (
                    <option key={loc.slug} value={loc.slug}>
                      {getLocationDisplayName(loc, locale)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {loading ? (
              <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>{t("common.loading")}</span>
              </div>
            ) : null}

            {/* Low Sample Notice */}
            {benchmark.stats.isLowSample ? (
              <div className="flex items-start gap-2.5 rounded-xl border border-[#fde68a] bg-[#fffbeb] p-3.5 text-xs text-[#92400e]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <div className="space-y-1">
                  <p className="font-medium">
                    {benchmark.stats.sampleCount === 0
                      ? t("salaryBenchmark.emptyNotice")
                      : t("salaryBenchmark.lowSampleNotice", {
                          min: benchmark.minSampleThreshold,
                        })}
                  </p>
                  {benchmark.fallback ? (
                    <p className="tabular-nums text-[var(--text-secondary)]">
                      {t("salaryBenchmark.fallbackMarketLabel", {
                        count: benchmark.fallback.stats.sampleCount,
                      })}
                      : P25 {formatMillions(benchmark.fallback.stats.p25GrossVnd)} ·{" "}
                      {t("salaryBenchmark.medianLabel")}{" "}
                      {formatMillions(benchmark.fallback.stats.medianGrossVnd)} · P75{" "}
                      {formatMillions(benchmark.fallback.stats.p75GrossVnd)}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}

            {/* Primary Percentile KPI Cards */}
            {benchmark.stats.sampleCount > 0 ? (
              <div className="space-y-2.5">
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-4">
                    <p className="text-xs font-medium text-[var(--text-muted)]">
                      {t("salaryBenchmark.p25Label")}
                    </p>
                    <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[var(--text-primary)]">
                      {formatMillions(benchmark.stats.p25GrossVnd)}
                    </p>
                    <p className="mt-1 text-xs tabular-nums text-[var(--text-secondary)]">
                      {t("salaryBenchmark.netLabel")}: {formatMillions(benchmark.stats.p25NetVnd)}
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#a7f3d0] bg-[var(--accent-primary-soft)]/60 p-4">
                    <p className="text-xs font-semibold text-[var(--status-success-text)]">
                      {t("salaryBenchmark.medianLabel")}
                    </p>
                    <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[var(--accent-primary)]">
                      {formatMillions(benchmark.stats.medianGrossVnd)}
                    </p>
                    <p className="mt-1 text-xs font-medium tabular-nums text-[var(--status-success-text)]">
                      {t("salaryBenchmark.netLabel")}: {formatMillions(benchmark.stats.medianNetVnd)}
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#bae6fd] bg-[var(--accent-sky-soft)]/50 p-4">
                    <p className="text-xs font-medium text-[var(--accent-sky-text)]">
                      {t("salaryBenchmark.p75Label")}
                    </p>
                    <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[var(--accent-sky-text)]">
                      {formatMillions(benchmark.stats.p75GrossVnd)}
                    </p>
                    <p className="mt-1 text-xs tabular-nums text-[var(--text-secondary)]">
                      {t("salaryBenchmark.netLabel")}: {formatMillions(benchmark.stats.p75NetVnd)}
                    </p>
                  </div>
                </div>
                <p className="text-xs tabular-nums text-[var(--text-muted)]">
                  {t("salaryBenchmark.sampleCount", { count: benchmark.stats.sampleCount })} ·{" "}
                  {t("publicUi.perMonth", { type: t("salaryBenchmark.grossLabel") })}
                </p>
              </div>
            ) : null}

            {/* Breakdown by Level & Top Skills */}
            {benchmark.byLevel.length > 0 || benchmark.topSkills.length > 0 ? (
              <div className="grid gap-6 border-t border-[var(--border-default)] pt-6 lg:grid-cols-2">
                {benchmark.byLevel.length > 0 ? (
                  <div className="space-y-3">
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                      <TrendingUp className="h-4 w-4 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
                      <span>{t("salaryBenchmark.byLevelTitle")}</span>
                    </h3>
                    <div className="space-y-2.5">
                      {benchmark.byLevel.map((row) => {
                        const medianPct = Math.min(
                          100,
                          Math.max(8, Math.round(((row.medianGrossVnd ?? 0) / maxLevelP75) * 100))
                        );
                        return (
                          <div key={row.level} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-medium text-[var(--text-primary)]">
                                {t(`jobs.levels.${row.level}` as MessageKey)}{" "}
                                <span className="tabular-nums text-[var(--text-muted)]">
                                  ({row.sampleCount})
                                </span>
                              </span>
                              <span className="font-semibold tabular-nums text-[var(--accent-primary)]">
                                {formatMillions(row.medianGrossVnd)}
                              </span>
                            </div>
                            <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                              <div
                                className="h-full rounded-full bg-[var(--accent-primary)]"
                                style={{ width: `${medianPct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {benchmark.topSkills.length > 0 ? (
                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      {t("salaryBenchmark.topSkillsTitle")}
                    </h3>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {benchmark.topSkills.map((item) => (
                        <button
                          key={item.slug}
                          type="button"
                          onClick={() => setSkill(skill === item.slug ? "" : item.slug)}
                          className={cn(
                            "flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2.5 text-left transition-colors duration-150",
                            skill === item.slug
                              ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]/50"
                              : "border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)]"
                          )}
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                              {item.name}
                            </p>
                            <p className="text-[11px] tabular-nums text-[var(--text-muted)]">
                              {t("publicUi.benchmarkJobsCount", { count: item.sampleCount })}
                            </p>
                          </div>
                          <Badge variant="outline" className="shrink-0 tabular-nums text-[var(--accent-primary)]">
                            {formatMillions(item.medianGrossVnd)}
                          </Badge>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
