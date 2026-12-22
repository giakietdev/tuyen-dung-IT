"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowUpRight,
  Clock,
  Loader2,
  Scale,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { CompanyLogo } from "@/components/companies/company-logo";
import { VerifiedSealIcon } from "@/components/icons/craft-icons";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useI18n } from "@/components/i18n/locale-provider";
import type { CompareJobItemDto } from "@/app/api/v1/jobs/compare/route";
import { useJobCompare } from "@/features/jobs/components/job-compare-context";
import { formatCityLabel } from "@/lib/locations";
import type { MessageKey, Translator } from "@/lib/i18n";
import { cn } from "@/lib/utils";

function formatNetRange(
  net: CompareJobItemDto["net2026Estimate"],
  intlLocale: "vi-VN" | "en-US",
  t: Translator,
): string {
  if (!net || (net.minNetVnd === null && net.maxNetVnd === null)) {
    return t("compare.noData");
  }
  const formatter = new Intl.NumberFormat(intlLocale, { maximumFractionDigits: 1 });
  const formatMillions = (vnd: number) =>
    t("publicUi.millionsVnd", { amount: formatter.format(vnd / 1_000_000) });

  if (net.minNetVnd !== null && net.maxNetVnd !== null) {
    return net.minNetVnd === net.maxNetVnd
      ? formatMillions(net.minNetVnd)
      : `${formatMillions(net.minNetVnd)} – ${formatMillions(net.maxNetVnd)}`;
  }
  if (net.minNetVnd !== null) {
    return t("publicUi.fromAmount", { amount: formatMillions(net.minNetVnd) });
  }
  return t("publicUi.upToAmount", { amount: formatMillions(net.maxNetVnd!) });
}

function findBestId(
  items: readonly CompareJobItemDto[],
  selector: (item: CompareJobItemDto) => number | null
): string | null {
  let bestId: string | null = null;
  let bestVal = -Infinity;
  let validCount = 0;

  for (const item of items) {
    const val = selector(item);
    if (val === null || !Number.isFinite(val)) continue;
    validCount += 1;
    if (val > bestVal) {
      bestVal = val;
      bestId = item.id;
    }
  }
  return validCount >= 2 ? bestId : null;
}

export function JobCompareDrawer() {
  const { locale, intlLocale, t } = useI18n();
  const { items, isDrawerOpen, closeDrawer, removeJob, clearAll } = useJobCompare();
  const [fetchState, setFetchState] = React.useState<{
    forIds: string;
    items: CompareJobItemDto[];
    error: string | null;
  }>({ forIds: "", items: [], error: null });

  const idsParam = React.useMemo(() => items.map((item) => item.id).join(","), [items]);

  React.useEffect(() => {
    if (!isDrawerOpen || !idsParam) {
      return;
    }

    const controller = new AbortController();

    fetch(`/api/v1/jobs/compare?ids=${encodeURIComponent(idsParam)}`, {
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(t("publicUi.compareLoadError"));
        }
        const json = (await res.json()) as { success?: boolean; items?: CompareJobItemDto[] };
        if (!controller.signal.aborted) {
          setFetchState({
            forIds: idsParam,
            items: Array.isArray(json.items) ? json.items : [],
            error: null,
          });
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setFetchState({
          forIds: idsParam,
          items: [],
          error: err instanceof Error ? err.message : t("publicUi.compareGenericError"),
        });
      });

    return () => controller.abort();
  }, [isDrawerOpen, idsParam, t]);

  const loading = isDrawerOpen && Boolean(idsParam) && fetchState.forIds !== idsParam;
  const data = React.useMemo(
    () => (idsParam && fetchState.forIds === idsParam ? fetchState.items : []),
    [idsParam, fetchState]
  );
  const error = idsParam && fetchState.forIds === idsParam ? fetchState.error : null;

  const bestSalaryId = React.useMemo(
    () =>
      findBestId(
        data,
        (item) => item.salaryMaxVndGrossEquiv ?? item.salaryMinVndGrossEquiv
      ),
    [data]
  );

  const bestSlaId = React.useMemo(
    () =>
      findBestId(data, (item) =>
        item.organization.trustMetrics?.sampleQualified
          ? item.organization.trustMetrics.responseRate90d
          : null
      ),
    [data]
  );

  const bestReviewId = React.useMemo(
    () => findBestId(data, (item) => item.organization.reviewSummary.bayesianScore),
    [data]
  );

  const bestMatchId = React.useMemo(
    () => findBestId(data, (item) => item.profileMatch?.score ?? null),
    [data]
  );

  const hasAnyProfileMatch = data.some((item) => item.profileMatch !== null);

  return (
    <Sheet open={isDrawerOpen} onOpenChange={(open) => (!open ? closeDrawer() : undefined)}>
      <SheetContent
        side="right"
        layout="fixed-chrome"
        className="w-full max-w-[920px]"
        data-testid="job-compare-drawer"
      >
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <Scale className="h-4 w-4 text-[var(--accent-sky)]" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("compare.drawerTitle")}</span>
          </SheetTitle>
          <SheetDescription>{t("compare.drawerSubtitle")}</SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-[var(--text-secondary)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-primary)]" aria-hidden="true" />
              <span>{t("common.loading")}</span>
            </div>
          ) : error ? (
            <div className="flex items-center gap-2 rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] p-4 text-sm text-[var(--status-danger-text)]">
              <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : data.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
              <Scale className="h-8 w-8 text-[var(--text-muted)]" strokeWidth={1.5} aria-hidden="true" />
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {t("compare.emptyTitle")}
              </p>
              <p className="max-w-sm text-xs text-[var(--text-secondary)]">
                {t("compare.emptyDescription")}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[var(--border-default)] align-top">
                    <th className="w-40 py-3 pr-3 text-left text-xs font-medium text-[var(--text-muted)]">
                      {t("publicUi.compareCriteriaHeader")}
                    </th>
                    {data.map((job) => (
                      <th key={job.id} className="min-w-[180px] px-3 py-3 text-left font-normal">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-start gap-2.5">
                            <CompanyLogo
                              name={job.organization.name}
                              slug={job.organization.slug}
                              logoUrl={job.organization.logoUrl}
                              size="sm"
                              decorative
                            />
                            <div className="min-w-0">
                              <Link
                                href={`/jobs/${job.slug}`}
                                onClick={closeDrawer}
                                className="line-clamp-2 text-sm font-semibold text-[var(--text-primary)] hover:text-[var(--accent-primary)]"
                              >
                                {job.title}
                              </Link>
                              <div className="mt-0.5 flex items-center gap-1 text-xs text-[var(--text-secondary)]">
                                <span className="truncate">{job.organization.name}</span>
                                {job.organization.hasVerifiedDomain ? (
                                  <VerifiedSealIcon className="h-3.5 w-3.5 shrink-0" />
                                ) : null}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeJob(job.id)}
                            aria-label={`${t("compare.removeAction")} ${job.title}`}
                            className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                          >
                            <X className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                          </button>
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-default)]">
                  {/* Salary Gross/Published */}
                  <tr>
                    <td className="py-3 pr-3 text-xs font-medium text-[var(--text-muted)]">
                      {t("compare.rowSalary")}
                    </td>
                    {data.map((job) => (
                      <td key={job.id} className="px-3 py-3 align-top">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={cn(
                              "font-semibold tabular-nums",
                              job.salaryDisplay.typeLabel
                                ? "text-[var(--accent-primary)]"
                                : "text-[var(--text-secondary)]"
                            )}
                          >
                            {job.salaryDisplay.primaryText}
                          </span>
                          {bestSalaryId === job.id ? (
                            <Badge variant="success" className="text-[10px]">
                              {t("compare.bestBadge")}
                            </Badge>
                          ) : null}
                        </div>
                        {job.salaryDisplay.typeLabel ? (
                          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                            {t("publicUi.perMonth", { type: job.salaryDisplay.typeLabel })}
                          </p>
                        ) : null}
                      </td>
                    ))}
                  </tr>

                  {/* Net 2026 Estimate */}
                  <tr>
                    <td className="py-3 pr-3 text-xs font-medium text-[var(--text-muted)]">
                      {t("compare.rowNet2026")}
                    </td>
                    {data.map((job) => (
                      <td
                        key={job.id}
                        className="px-3 py-3 align-top text-sm font-medium tabular-nums text-[var(--text-primary)]"
                      >
                        {formatNetRange(job.net2026Estimate, intlLocale, t)}
                      </td>
                    ))}
                  </tr>

                  {/* Working Form & City */}
                  <tr>
                    <td className="py-3 pr-3 text-xs font-medium text-[var(--text-muted)]">
                      {t("compare.rowWorkMode")}
                    </td>
                    {data.map((job) => (
                      <td key={job.id} className="px-3 py-3 align-top text-xs text-[var(--text-secondary)]">
                        <span className="font-medium text-[var(--text-primary)]">
                          {t(`jobs.workingForms.${job.workingForm}` as MessageKey)}
                        </span>
                        <span className="mx-1 text-[var(--text-muted)]">·</span>
                        <span>{formatCityLabel(job.citySlug, locale)}</span>
                      </td>
                    ))}
                  </tr>

                  {/* Level */}
                  <tr>
                    <td className="py-3 pr-3 text-xs font-medium text-[var(--text-muted)]">
                      {t("compare.rowLevel")}
                    </td>
                    {data.map((job) => (
                      <td key={job.id} className="px-3 py-3 align-top text-xs font-medium text-[var(--text-primary)]">
                        {t(`jobs.levels.${job.level}` as MessageKey)}
                      </td>
                    ))}
                  </tr>

                  {/* Company SLA 90d */}
                  <tr>
                    <td className="py-3 pr-3 text-xs font-medium text-[var(--text-muted)]">
                      {t("compare.rowCompanySla")}
                    </td>
                    {data.map((job) => {
                      const trust = job.organization.trustMetrics;
                      const qualified =
                        Boolean(trust?.sampleQualified) &&
                        trust?.responseRate90d !== null &&
                        trust?.medianResponseHours90d !== null;
                      return (
                        <td key={job.id} className="px-3 py-3 align-top text-xs">
                          {qualified ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="inline-flex items-center gap-1 font-medium tabular-nums text-[var(--accent-coral-text)]">
                                <Clock className="h-3.5 w-3.5 text-[var(--accent-coral)]" strokeWidth={1.75} aria-hidden="true" />
                                {Math.round(trust!.responseRate90d!)}% · ~
                                {Math.round(trust!.medianResponseHours90d!)}h
                              </span>
                              {bestSlaId === job.id ? (
                                <Badge variant="success" className="text-[10px]">
                                  {t("compare.bestBadge")}
                                </Badge>
                              ) : null}
                            </div>
                          ) : (
                            <span className="text-[var(--text-muted)]">{t("compare.noData")}</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>

                  {/* Blind Vault Reviews */}
                  <tr>
                    <td className="py-3 pr-3 text-xs font-medium text-[var(--text-muted)]">
                      {t("compare.rowBlindVault")}
                    </td>
                    {data.map((job) => {
                      const review = job.organization.reviewSummary;
                      return (
                        <td key={job.id} className="px-3 py-3 align-top text-xs">
                          {review.bayesianScore !== null ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="inline-flex items-center gap-1 font-semibold tabular-nums text-[var(--text-primary)]">
                                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" aria-hidden="true" />
                                {review.bayesianScore.toFixed(1)}/5
                              </span>
                              <span className="tabular-nums text-[var(--text-muted)]">
                                ({review.totalCount})
                              </span>
                              {bestReviewId === job.id ? (
                                <Badge variant="success" className="text-[10px]">
                                  {t("compare.bestBadge")}
                                </Badge>
                              ) : null}
                            </div>
                          ) : (
                            <span className="text-[var(--text-muted)]">{t("compare.noData")}</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>

                  {/* Profile Match (when signed in with profile signal) */}
                  {hasAnyProfileMatch ? (
                    <tr>
                      <td className="py-3 pr-3 text-xs font-medium text-[var(--text-muted)]">
                        {t("compare.rowMatchScore")}
                      </td>
                      {data.map((job) => (
                        <td key={job.id} className="px-3 py-3 align-top">
                          {job.profileMatch ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge
                                variant={job.profileMatch.score >= 70 ? "success" : "sky"}
                                className="tabular-nums"
                              >
                                {t("recommendations.matchBadge", {
                                  score: job.profileMatch.score,
                                })}
                              </Badge>
                              {bestMatchId === job.id ? (
                                <Badge variant="success" className="text-[10px]">
                                  {t("compare.bestBadge")}
                                </Badge>
                              ) : null}
                            </div>
                          ) : (
                            <span className="text-xs text-[var(--text-muted)]">
                              {t("compare.noData")}
                            </span>
                          )}
                        </td>
                      ))}
                    </tr>
                  ) : null}

                  {/* Required Skills */}
                  <tr>
                    <td className="py-3 pr-3 text-xs font-medium text-[var(--text-muted)]">
                      {t("compare.rowSkills")}
                    </td>
                    {data.map((job) => (
                      <td key={job.id} className="px-3 py-3 align-top">
                        {job.skills.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {job.skills.slice(0, 6).map((skill) => (
                              <span
                                key={skill.id}
                                className={cn(
                                  "rounded-md border px-2 py-0.5 text-[11px] font-medium",
                                  skill.requirementType === "must_have"
                                    ? "border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                                    : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-muted)]"
                                )}
                              >
                                {skill.name}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-[var(--text-muted)]">
                            {t("compare.noData")}
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>

                  {/* Detail Link Row */}
                  <tr>
                    <td className="py-3 pr-3 text-xs font-medium text-[var(--text-muted)]" />
                    {data.map((job) => (
                      <td key={job.id} className="px-3 py-3 align-top">
                        <Link
                          href={`/jobs/${job.slug}`}
                          onClick={closeDrawer}
                          className={cn(buttonVariants({ variant: "outline", size: "sm" }), "w-full")}
                        >
                          <span>{t("compare.viewJobAction")}</span>
                          <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        </Link>
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>

        <SheetFooter>
          {items.length > 0 ? (
            <Button type="button" variant="outline" size="sm" onClick={clearAll}>
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("compare.trayClearAction")}</span>
            </Button>
          ) : null}
          <Button type="button" size="sm" onClick={closeDrawer}>
            {t("common.close")}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
