"use client";

import * as React from "react";
import { AlertCircle, BarChart3, Eye, RefreshCw, TrendingUp, Users } from "lucide-react";
import { useI18n } from "@/components/i18n/locale-provider";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { getWorkspaceJobAnalyticsAction } from "@/features/workspace/jobs/analytics-actions";
import type {
  JobAnalyticsDaysRange,
  WorkspaceJobAnalyticsResult,
} from "@/features/workspace/jobs/analytics-service";
import { cn } from "@/lib/utils";

export interface JobAnalyticsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgSlug: string;
  jobId: string | null;
  jobTitle?: string | null;
}

function formatShortDate(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) {
    return isoDate;
  }
  return `${parts[2]}/${parts[1]}`;
}

export function JobAnalyticsSheet({
  open,
  onOpenChange,
  orgSlug,
  jobId,
  jobTitle,
}: JobAnalyticsSheetProps) {
  const { t, intlLocale } = useI18n();
  const numberFormatter = React.useMemo(() => new Intl.NumberFormat(intlLocale), [intlLocale]);

  const [days, setDays] = React.useState<JobAnalyticsDaysRange>(7);
  const [state, setState] = React.useState<{
    key: string | null;
    data: WorkspaceJobAnalyticsResult | null;
    error: string | null;
  }>({ key: null, data: null, error: null });
  const [hoveredIndex, setHoveredIndex] = React.useState<number | null>(null);
  const [reloadNonce, setReloadNonce] = React.useState(0);

  const requestKey = open && jobId ? `${orgSlug}:${jobId}:${days}:${reloadNonce}` : null;
  const loading = requestKey !== null && state.key !== requestKey;
  const analytics = state.data;
  const errorMessage = state.key === requestKey ? state.error : null;

  React.useEffect(() => {
    if (!requestKey || !jobId) {
      return;
    }

    let cancelled = false;

    void getWorkspaceJobAnalyticsAction({ orgSlug, jobId, days })
      .then((res) => {
        if (cancelled) {
          return;
        }
        if (!res.ok) {
          setState((prev) => ({
            key: requestKey,
            data: prev.data,
            error: res.error || t("jobAnalytics.chartLoadError"),
          }));
          return;
        }
        setState({ key: requestKey, data: res.data, error: null });
        setHoveredIndex(null);
      })
      .catch(() => {
        if (!cancelled) {
          setState((prev) => ({
            key: requestKey,
            data: prev.data,
            error: t("jobAnalytics.chartLoadError"),
          }));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [requestKey, orgSlug, jobId, days, t]);

  const displayTitle = analytics?.title ?? jobTitle ?? "";
  const hasAnyData =
    analytics !== null &&
    (analytics.totalViewsInRange > 0 || analytics.totalApplicationsInRange > 0);

  const maxViews = React.useMemo(() => {
    if (!analytics || analytics.series.length === 0) {
      return 1;
    }
    return Math.max(1, ...analytics.series.map((p) => p.views));
  }, [analytics]);

  const maxApps = React.useMemo(() => {
    if (!analytics || analytics.series.length === 0) {
      return 1;
    }
    return Math.max(1, ...analytics.series.map((p) => p.applications));
  }, [analytics]);

  const maxBarScale = Math.max(maxViews, maxApps, 1);
  const activePoint =
    analytics && hoveredIndex !== null ? (analytics.series[hoveredIndex] ?? null) : null;

  const conversionText =
    analytics?.conversionRatePct != null
      ? t("jobAnalytics.conversionRateValue", { rate: analytics.conversionRatePct.toFixed(1) })
      : t("jobAnalytics.conversionNoData");

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full max-w-[540px] overscroll-contain"
        data-testid="job-analytics-sheet"
      >
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <BarChart3
              className="h-4 w-4 shrink-0 text-[var(--accent-sky)]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>{t("jobAnalytics.sheetTitle")}</span>
          </SheetTitle>
          <SheetDescription>
            {displayTitle ? (
              <span className="block font-medium text-[var(--text-primary)]">{displayTitle}</span>
            ) : null}
            <span className="mt-0.5 block">{t("jobAnalytics.sheetSubtitle")}</span>
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-5 py-4">
          <div className="flex items-center justify-between gap-2">
            <div
              role="group"
              aria-label={t("jobAnalytics.chartTitle")}
              className="inline-flex rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-0.5"
            >
              {([7, 30] as const).map((rangeOption) => {
                const isActive = days === rangeOption;
                return (
                  <button
                    key={rangeOption}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setDays(rangeOption)}
                    className={cn(
                      "cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-150",
                      isActive
                        ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-crisp)]"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    )}
                  >
                    {rangeOption === 7 ? t("jobAnalytics.range7Days") : t("jobAnalytics.range30Days")}
                  </button>
                );
              })}
            </div>

            {analytics ? (
              <div className="flex items-center gap-3 text-xs text-[var(--text-muted)] tabular-nums">
                <span>
                  {t("jobAnalytics.kpiLifetimeViews")}:{" "}
                  <strong className="text-[var(--text-primary)]">
                    {numberFormatter.format(analytics.lifetimeViews)}
                  </strong>
                </span>
                <span>·</span>
                <span>
                  {t("jobAnalytics.kpiLifetimeApplications")}:{" "}
                  <strong className="text-[var(--text-primary)]">
                    {numberFormatter.format(analytics.lifetimeApplications)}
                  </strong>
                </span>
              </div>
            ) : null}
          </div>

          {errorMessage ? (
            <div
              role="alert"
              className="flex flex-col items-start gap-3 rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] p-4 text-sm text-[var(--status-danger-text)]"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setReloadNonce((n) => n + 1)}
              >
                <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("jobAnalytics.chartRetryButton")}</span>
              </Button>
            </div>
          ) : null}

          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)]">
                <Eye className="h-3.5 w-3.5 text-[var(--accent-sky)]" strokeWidth={1.75} aria-hidden="true" />
                <span className="truncate">{t("jobAnalytics.kpiViewsInRange", { days })}</span>
              </div>
              <p className="mt-1.5 text-xl font-bold text-[var(--text-primary)] tabular-nums">
                {loading && !analytics
                  ? "…"
                  : numberFormatter.format(analytics?.totalViewsInRange ?? 0)}
              </p>
            </div>

            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)]">
                <Users className="h-3.5 w-3.5 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
                <span className="truncate">{t("jobAnalytics.kpiApplicationsInRange", { days })}</span>
              </div>
              <p className="mt-1.5 text-xl font-bold text-[var(--text-primary)] tabular-nums">
                {loading && !analytics
                  ? "…"
                  : numberFormatter.format(analytics?.totalApplicationsInRange ?? 0)}
              </p>
            </div>

            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)]">
                <TrendingUp className="h-3.5 w-3.5 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
                <span className="truncate">{t("jobAnalytics.kpiConversionRate")}</span>
              </div>
              <p className="mt-1.5 text-xl font-bold text-[var(--accent-primary)] tabular-nums">
                {loading && !analytics ? "…" : conversionText}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                {t("jobAnalytics.chartTitle")}
              </h3>
              <div className="flex items-center gap-3 text-xs text-[var(--text-secondary)]">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-sm bg-[#0284C7]"
                    aria-hidden="true"
                  />
                  <span>{t("jobAnalytics.chartLegendViews")}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-sm bg-[#059669]"
                    aria-hidden="true"
                  />
                  <span>{t("jobAnalytics.chartLegendApplications")}</span>
                </span>
              </div>
            </div>

            {loading && !analytics ? (
              <div className="mt-4 flex h-44 items-end gap-2">
                {Array.from({ length: 7 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="flex-1 animate-pulse rounded-t-md bg-[var(--bg-subtle)]"
                    style={{ height: `${30 + ((idx * 17) % 60)}%` }}
                  />
                ))}
              </div>
            ) : !hasAnyData ? (
              <div className="mt-4 flex flex-col items-center justify-center rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)]/40 px-4 py-10 text-center">
                <BarChart3
                  className="h-7 w-7 text-[var(--text-muted)]"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <p className="mt-2 text-sm font-semibold text-[var(--text-primary)]">
                  {t("jobAnalytics.chartEmptyTitle")}
                </p>
                <p className="mt-1 max-w-xs text-xs leading-relaxed text-[var(--text-muted)]">
                  {t("jobAnalytics.chartEmptyDescription")}
                </p>
              </div>
            ) : analytics ? (
              <div className="mt-4 flex flex-col gap-3">
                <div className="flex h-6 items-center justify-between text-xs text-[var(--text-muted)] tabular-nums">
                  {activePoint ? (
                    <>
                      <span className="font-medium text-[var(--text-primary)]">
                        {formatShortDate(activePoint.date)}
                      </span>
                      <span className="flex items-center gap-3">
                        <span className="text-[#0284C7]">
                          {t("jobAnalytics.chartViewsLabel")}:{" "}
                          <strong>{numberFormatter.format(activePoint.views)}</strong>
                        </span>
                        <span className="text-[#059669]">
                          {t("jobAnalytics.chartApplicationsLabel")}:{" "}
                          <strong>{numberFormatter.format(activePoint.applications)}</strong>
                        </span>
                      </span>
                    </>
                  ) : (
                    <span>
                      {formatShortDate(analytics.series[0]?.date ?? "")} –{" "}
                      {formatShortDate(analytics.series[analytics.series.length - 1]?.date ?? "")}
                    </span>
                  )}
                </div>

                <div className="relative">
                  <svg
                    viewBox="0 0 460 180"
                    role="img"
                    aria-label={t("jobAnalytics.chartSrSummary", {
                      days: analytics.days,
                      title: analytics.title,
                      views: analytics.totalViewsInRange,
                      applications: analytics.totalApplicationsInRange,
                    })}
                    className="h-48 w-full overflow-visible"
                  >
                    {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                      const y = 152 - ratio * 136;
                      return (
                        <line
                          key={ratio}
                          x1={0}
                          y1={y}
                          x2={460}
                          y2={y}
                          stroke="var(--border-default)"
                          strokeDasharray={ratio === 0 ? undefined : "3 3"}
                          strokeWidth={1}
                        />
                      );
                    })}

                    {analytics.series.map((point, index) => {
                      const slotWidth = 460 / analytics.series.length;
                      const xStart = index * slotWidth;
                      const barGap = analytics.days === 7 ? 3 : 1;
                      const pairWidth = Math.max(4, slotWidth - (analytics.days === 7 ? 12 : 3));
                      const singleBarWidth = Math.max(2, (pairWidth - barGap) / 2);
                      const pairX = xStart + (slotWidth - pairWidth) / 2;

                      const viewsHeight =
                        point.views > 0 ? Math.max(3, (point.views / maxBarScale) * 136) : 0;
                      const appsHeight =
                        point.applications > 0
                          ? Math.max(3, (point.applications / maxBarScale) * 136)
                          : 0;

                      const isHovered = hoveredIndex === index;
                      const showTickLabel =
                        analytics.days === 7 ||
                        index === 0 ||
                        index === analytics.series.length - 1 ||
                        index % 5 === 0;

                      return (
                        <g
                          key={point.date}
                          tabIndex={0}
                          role="button"
                          aria-label={`${formatShortDate(point.date)}: ${point.views} ${t("jobAnalytics.chartViewsLabel")}, ${point.applications} ${t("jobAnalytics.chartApplicationsLabel")}`}
                          onMouseEnter={() => setHoveredIndex(index)}
                          onMouseLeave={() => setHoveredIndex(null)}
                          onFocus={() => setHoveredIndex(index)}
                          onBlur={() => setHoveredIndex(null)}
                          className="cursor-pointer outline-none"
                        >
                          <rect
                            x={xStart}
                            y={12}
                            width={slotWidth}
                            height={144}
                            fill={isHovered ? "var(--bg-subtle)" : "transparent"}
                            rx={4}
                          />
                          {viewsHeight > 0 ? (
                            <rect
                              x={pairX}
                              y={152 - viewsHeight}
                              width={singleBarWidth}
                              height={viewsHeight}
                              rx={2}
                              fill="#0284C7"
                              opacity={isHovered ? 1 : 0.88}
                            />
                          ) : null}
                          {appsHeight > 0 ? (
                            <rect
                              x={pairX + singleBarWidth + barGap}
                              y={152 - appsHeight}
                              width={singleBarWidth}
                              height={appsHeight}
                              rx={2}
                              fill="#059669"
                              opacity={isHovered ? 1 : 0.92}
                            />
                          ) : null}
                          {showTickLabel ? (
                            <text
                              x={xStart + slotWidth / 2}
                              y={170}
                              textAnchor="middle"
                              fontSize={10}
                              fill="var(--text-muted)"
                              style={{ fontVariantNumeric: "tabular-nums" }}
                            >
                              {formatShortDate(point.date)}
                            </text>
                          ) : null}
                        </g>
                      );
                    })}
                  </svg>
                </div>

                <table className="sr-only">
                  <caption>
                    {t("jobAnalytics.chartSrSummary", {
                      days: analytics.days,
                      title: analytics.title,
                      views: analytics.totalViewsInRange,
                      applications: analytics.totalApplicationsInRange,
                    })}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">{t("jobAnalytics.chartDateLabel")}</th>
                      <th scope="col">{t("jobAnalytics.chartViewsLabel")}</th>
                      <th scope="col">{t("jobAnalytics.chartApplicationsLabel")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics.series.map((point) => (
                      <tr key={point.date}>
                        <td>{point.date}</td>
                        <td>{point.views}</td>
                        <td>{point.applications}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        </div>

        <SheetFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("jobAnalytics.closeButton")}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
