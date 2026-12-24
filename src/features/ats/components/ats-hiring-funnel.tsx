"use client";

import * as React from "react";
import { BarChart3, Eye, MessageSquareReply } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  computeJobHiringFunnel,
  type HiringFunnelStepKey,
} from "@/features/ats/applicants/funnel";
import type {
  JobPipelineStageWithCount,
  WorkspaceApplicantListItem,
} from "@/features/ats/applicants/queries";
import { useT } from "@/components/i18n/locale-provider";
import type { MessageKey } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface AtsHiringFunnelProps {
  stagesWithCounts: readonly JobPipelineStageWithCount[];
  applicants: readonly WorkspaceApplicantListItem[];
  selectedStageId: string | null;
  onSelectStage: (stageId: string | null) => void;
}

const STEP_LABEL_KEYS: Record<HiringFunnelStepKey, MessageKey> = {
  total: "ats.funnelTotal",
  screening: "ats.funnelScreening",
  interview: "ats.funnelInterview",
  offer: "ats.funnelOffer",
  hired: "ats.funnelHired",
};

const STEP_BAR_CLASS: Record<HiringFunnelStepKey, string> = {
  total: "bg-[var(--text-primary)]",
  screening: "bg-[var(--accent-sky)]",
  interview: "bg-[var(--accent-sky)]",
  offer: "bg-[var(--accent-coral)]",
  hired: "bg-[var(--accent-primary)]",
};

export function AtsHiringFunnel({
  stagesWithCounts,
  applicants,
  selectedStageId,
  onSelectStage,
}: AtsHiringFunnelProps) {
  const t = useT();
  const funnel = React.useMemo(
    () => computeJobHiringFunnel(stagesWithCounts, applicants),
    [stagesWithCounts, applicants]
  );

  return (
    <section
      aria-label={t("ats.funnelTitle")}
      data-testid="ats-hiring-funnel"
      className="shrink-0 border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/65 px-4 py-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
        <div className="flex items-center gap-2">
          <BarChart3
            className="h-4 w-4 shrink-0 text-[var(--accent-sky)]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <h2 className="text-xs font-semibold text-[var(--text-primary)]">
            {t("ats.funnelTitle")}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Badge
            variant="sky"
            data-testid="funnel-viewed-rate"
            className="gap-1 text-[11px] tabular-nums"
          >
            <Eye className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("ats.funnelViewedRate", { rate: funnel.viewedRatePct })}</span>
          </Badge>
          <Badge
            variant="success"
            data-testid="funnel-responded-rate"
            className="gap-1 text-[11px] tabular-nums"
          >
            <MessageSquareReply className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("ats.funnelRespondedRate", { rate: funnel.respondedRatePct })}</span>
          </Badge>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {funnel.steps.map((step) => {
          const isTotal = step.key === "total";
          const isActive = isTotal
            ? selectedStageId === null
            : Boolean(step.stageId && selectedStageId === step.stageId);
          const isClickable = isTotal || step.stageId !== null;

          return (
            <button
              key={step.key}
              type="button"
              disabled={!isClickable}
              data-testid={`funnel-step-${step.key}`}
              aria-pressed={isActive}
              onClick={() => {
                if (isTotal) {
                  onSelectStage(null);
                  return;
                }
                if (step.stageId) {
                  onSelectStage(selectedStageId === step.stageId ? null : step.stageId);
                }
              }}
              className={cn(
                "flex flex-col gap-1.5 rounded-lg border bg-[var(--bg-surface)] px-3 py-2 text-left transition-colors duration-150",
                isClickable
                  ? "cursor-pointer hover:border-[var(--border-strong)]"
                  : "cursor-default opacity-70",
                isActive
                  ? "border-[var(--accent-primary)] ring-1 ring-[var(--accent-primary)]/25"
                  : "border-[var(--border-default)]"
              )}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="truncate text-[11px] font-medium text-[var(--text-secondary)]">
                  {t(STEP_LABEL_KEYS[step.key])}
                </span>
                <span className="shrink-0 text-[11px] font-semibold text-[var(--text-muted)] tabular-nums">
                  {step.conversionPct}%
                </span>
              </div>

              <div className="flex items-baseline justify-between gap-1">
                <span className="text-base font-bold text-[var(--text-primary)] tabular-nums">
                  {step.count}
                </span>
                {!isTotal && step.currentCount !== step.count ? (
                  <span className="text-[10px] text-[var(--text-muted)] tabular-nums">
                    {t("wsFull.funnel.currentInStage", { count: step.currentCount })}
                  </span>
                ) : null}
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                <div
                  className={cn("h-full rounded-full", STEP_BAR_CLASS[step.key])}
                  style={{ width: `${step.conversionPct}%` }}
                />
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
