"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  FileText,
  Layers,
  Loader2,
  RefreshCw,
  ShieldAlert,
  UserCheck,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { analyzeReportTriageAction } from "@/features/admin/ai-report-actions";
import {
  getReportCredibilityLabel,
  getReportPriorityLabel,
  type AdminAiRiskLevel,
  type AdminAiSource,
  type ReportTriageCredibility,
  type ReportTriageResult,
} from "@/features/admin/ai-types";
import { bulkUpdateReportsByTargetAction } from "@/features/admin/ops-actions";
import type { AdminReportFeedbackItem } from "@/features/admin/ops-service";
import { useLocale, useT } from "@/components/i18n/locale-provider";
import type { MessageKey, Translator } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface ReportAiTriagePanelProps {
  item: AdminReportFeedbackItem;
  currentNote: string;
  activeTargetId?: string | null;
  disabled?: boolean;
  onInsertResolutionNote: (note: string) => void;
  onBulkClosed?: () => void;
}

const PRIORITY_BADGE_VARIANT: Record<
  AdminAiRiskLevel,
  "outline" | "warning" | "coral" | "danger"
> = {
  low: "outline",
  medium: "warning",
  high: "coral",
  critical: "danger",
};

const CREDIBILITY_BADGE_VARIANT: Record<
  ReportTriageCredibility,
  "success" | "warning" | "outline" | "coral"
> = {
  high_confidence: "success",
  needs_verification: "warning",
  likely_false_or_spam: "outline",
  conflict_of_interest: "coral",
};

const SUGGESTED_CATEGORY_KEYS: Record<string, MessageKey> = {
  scam_job: "adminFull.report.types.scam_job",
  spam_company: "adminFull.report.types.spam_company",
  abuse_message: "adminFull.report.types.abuse_message",
  bug_report: "adminFull.report.types.bug_report",
  feature_feedback: "adminFull.report.types.feature_feedback",
  review_violation: "adminFull.report.types.review_violation",
  wrong_company_location: "adminFull.report.types.wrong_company_location",
};

function getSourceBadgeLabel(source: AdminAiSource, t: Translator): string {
  switch (source) {
    case "gemini":
      return t("adminAi.sourceGemini");
    case "cache":
      return t("adminAi.sourceCache");
    case "deterministic_fallback":
      return t("adminAi.sourceFallback");
  }
}

/**
 * Tier-0 signals + on-demand Electric Sky AI Triage + inline Bulk Close for `/admin/reports`.
 * Strictly human-in-the-loop: AI suggestions only insert into the resolution note input
 * when the admin explicitly clicks "Chèn ghi chú xử lý".
 */
export function ReportAiTriagePanel({
  item,
  currentNote,
  activeTargetId = null,
  disabled = false,
  onInsertResolutionNote,
  onBulkClosed,
}: ReportAiTriagePanelProps) {
  const t = useT();
  const locale = useLocale();
  const [isAnalyzing, startAnalyzeTransition] = React.useTransition();
  const [triageResult, setTriageResult] = React.useState<ReportTriageResult | null>(null);
  const [triageError, setTriageError] = React.useState<string | null>(null);

  const [bulkStatus, setBulkStatus] = React.useState<"resolved" | "dismissed">("resolved");
  const [isBulkClosing, startBulkTransition] = React.useTransition();
  const [bulkFeedback, setBulkFeedback] = React.useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const signals = item.preRedactionSignals;
  const clusterCount = item.targetGroupOpenCount ?? 0;
  const isOpenOrInReview = item.status === "open" || item.status === "in_review";
  const canBulkClose =
    clusterCount >= 2 &&
    isOpenOrInReview &&
    Boolean(item.targetType) &&
    Boolean(item.targetId);

  const hasTier0Signals = Boolean(
    clusterCount >= 2 ||
      item.reporterAffiliation ||
      item.promptInjectionSuspected ||
      signals?.hasUpfrontFeeKeyword ||
      signals?.hasBankAccountPrompt ||
      signals?.hasTelegramLink ||
      signals?.hasZaloLink
  );

  const handleAnalyze = (forceRefresh = false) => {
    setTriageError(null);
    startAnalyzeTransition(async () => {
      const response = await analyzeReportTriageAction({
        reportId: item.id,
        forceRefresh,
      });
      if (!response.ok) {
        setTriageError(response.error);
        return;
      }
      setTriageResult(response.data);
    });
  };

  const handleBulkClose = () => {
    if (!item.targetType || !item.targetId) {
      return;
    }
    setBulkFeedback(null);
    const targetType = item.targetType;
    const targetId = item.targetId;
    startBulkTransition(async () => {
      const response = await bulkUpdateReportsByTargetAction({
        targetType,
        targetId,
        status: bulkStatus,
        resolutionNotePlain: currentNote.trim() || undefined,
      });
      if (!response.ok) {
        setBulkFeedback({ type: "error", message: response.error });
        return;
      }
      setBulkFeedback({
        type: "success",
        message: t("adminFull.reportTriage.bulkCloseSuccess", { count: response.count }),
      });
      onBulkClosed?.();
    });
  };

  return (
    <div className="flex flex-col gap-3">
      {hasTier0Signals ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {clusterCount >= 2 ? (
            item.targetId && activeTargetId !== item.targetId ? (
              <Link
                href={`/admin/reports?status=open&targetId=${encodeURIComponent(item.targetId)}`}
                className="inline-flex items-center gap-1 rounded-full border border-[#fed7aa] bg-[var(--accent-coral-soft)] px-2.5 py-0.5 text-xs font-semibold text-[#EA580C] transition-colors hover:bg-[#ffedd5]"
              >
                <Layers className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                <span className="tabular-nums">
                  {t("adminFull.reportTriage.clusterOpenCount", { count: clusterCount })}
                </span>
              </Link>
            ) : (
              <Badge variant="coral" className="gap-1">
                <Layers className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                <span className="tabular-nums">
                  {t("adminFull.reportTriage.clusterOpenCount", { count: clusterCount })}
                </span>
              </Badge>
            )
          ) : null}

          {item.reporterAffiliation === "current_org_member" ? (
            <Badge variant="coral" className="gap-1">
              <UserCheck className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("adminFull.reportTriage.currentOrgMember")}</span>
            </Badge>
          ) : null}

          {item.reporterAffiliation === "former_org_member" ? (
            <Badge variant="coral" className="gap-1">
              <UserCheck className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("adminFull.reportTriage.formerOrgMember")}</span>
            </Badge>
          ) : null}

          {item.promptInjectionSuspected ? (
            <Badge variant="danger" className="gap-1">
              <ShieldAlert className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("adminAi.promptInjectionWarning")}</span>
            </Badge>
          ) : null}

          {signals?.hasUpfrontFeeKeyword ? (
            <Badge variant="coral" className="gap-1">
              <AlertTriangle className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("adminFull.reportTriage.upfrontFeeSignal")}</span>
            </Badge>
          ) : null}

          {signals?.hasBankAccountPrompt ? (
            <Badge variant="coral" className="gap-1">
              <AlertTriangle className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("adminFull.reportTriage.bankAccountSignal")}</span>
            </Badge>
          ) : null}

          {signals?.hasTelegramLink ? (
            <Badge variant="warning" className="gap-1">
              <span>{t("adminFull.reportTriage.telegramSignal")}</span>
            </Badge>
          ) : null}

          {signals?.hasZaloLink ? (
            <Badge variant="warning" className="gap-1">
              <span>{t("adminFull.reportTriage.zaloSignal")}</span>
            </Badge>
          ) : null}
        </div>
      ) : null}

      {item.targetPreviewPlain ? (
        <details className="group rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-xs">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
            <span className="inline-flex items-center gap-1.5">
              <FileText className="h-3.5 w-3.5 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("adminFull.reportTriage.targetPreviewToggle")}</span>
            </span>
            <ChevronDown
              className="h-3.5 w-3.5 text-[var(--text-muted)] transition-transform duration-150 group-open:rotate-180"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </summary>
          <p className="mt-2 border-t border-[var(--border-default)] pt-2 leading-relaxed text-[var(--text-secondary)]">
            {item.targetPreviewPlain}
          </p>
        </details>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled || isAnalyzing}
            onClick={() => handleAnalyze(false)}
            className="border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[#0284C7] hover:border-[#7dd3fc] hover:bg-[#e0f2fe] hover:text-[#0369a1]"
          >
            {isAnalyzing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Bot className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>
              {isAnalyzing ? t("adminAi.reportTriageRunning") : t("adminAi.reportTriageAction")}
            </span>
          </Button>

          {triageResult ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={disabled || isAnalyzing}
              onClick={() => handleAnalyze(true)}
              className="text-xs text-[var(--text-secondary)]"
            >
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("adminFull.reportTriage.reanalyzeAction")}</span>
            </Button>
          ) : null}
        </div>

        {canBulkClose ? (
          <div className="flex max-w-full flex-wrap items-center gap-2">
            <select
              aria-label={t("adminFull.reportTriage.bulkStatusAria")}
              value={bulkStatus}
              disabled={disabled || isBulkClosing}
              onChange={(event) =>
                setBulkStatus(event.target.value as "resolved" | "dismissed")
              }
              className="block h-8 max-w-full rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1 text-xs leading-normal text-[var(--text-primary)] focus-visible:border-[var(--accent-primary)] focus-visible:outline-none"
            >
              <option value="resolved">{t("adminOps.reportStatuses.resolved")}</option>
              <option value="dismissed">{t("adminOps.reportStatuses.dismissed")}</option>
            </select>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={disabled || isBulkClosing}
              onClick={handleBulkClose}
              className="max-w-full border-[#fed7aa] bg-[var(--accent-coral-soft)] text-[#EA580C] hover:border-[#fdba74] hover:bg-[#ffedd5] hover:text-[#c2410c]"
            >
              {isBulkClosing ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Layers className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              )}
              <span className="truncate">
                {t("adminAi.bulkCloseReportsAction", { count: clusterCount })}
              </span>
            </Button>
          </div>
        ) : null}
      </div>

      {bulkFeedback ? (
        <p
          role={bulkFeedback.type === "error" ? "alert" : "status"}
          className={cn(
            "inline-flex items-center gap-1.5 text-xs font-medium",
            bulkFeedback.type === "error"
              ? "text-[var(--status-danger)]"
              : "text-[var(--status-success-text)]"
          )}
        >
          {bulkFeedback.type === "error" ? (
            <AlertCircle className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          )}
          <span>{bulkFeedback.message}</span>
        </p>
      ) : null}

      {triageError ? (
        <p
          role="alert"
          className="flex items-start gap-1.5 rounded-md border border-[#fed7aa] bg-[var(--accent-coral-soft)] px-2.5 py-2 text-xs text-[#EA580C]"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>{triageError}</span>
        </p>
      ) : null}

      {triageResult ? (
        <div className="flex flex-col gap-2.5 rounded-lg border border-[#bae6fd] bg-[var(--accent-sky-soft)]/60 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Bot className="h-4 w-4 text-[#0284C7]" strokeWidth={1.75} aria-hidden="true" />
              <span className="text-xs font-semibold text-[#0369a1]">
                {triageResult.mode === "targeted"
                  ? t("adminFull.reportTriage.targetedResultTitle")
                  : t("adminFull.reportTriage.untargetedResultTitle")}
              </span>
              <Badge variant="sky">{getSourceBadgeLabel(triageResult.source, t)}</Badge>
              <Badge variant={PRIORITY_BADGE_VARIANT[triageResult.priority]}>
                {getReportPriorityLabel(triageResult.priority, locale)}
              </Badge>
              <Badge variant={CREDIBILITY_BADGE_VARIANT[triageResult.credibility]}>
                {getReportCredibilityLabel(triageResult.credibility, locale)}
              </Badge>
            </div>
            <button
              type="button"
              onClick={() => setTriageResult(null)}
              aria-label={t("common.close")}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] transition-colors hover:bg-white/70 hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>

          {triageResult.promptInjectionSuspected ? (
            <p className="flex items-center gap-1.5 rounded-md border border-[#fed7aa] bg-[var(--accent-coral-soft)] px-2.5 py-1.5 text-xs font-medium text-[#EA580C]">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("adminAi.promptInjectionWarning")}</span>
            </p>
          ) : null}

          {triageResult.suggestedCategory ? (
            <p className="text-xs text-[var(--text-secondary)]">
              {t("adminFull.reportTriage.suggestedCategoryLabel")}{" "}
              <span className="font-semibold text-[#0369a1]">
                {SUGGESTED_CATEGORY_KEYS[triageResult.suggestedCategory]
                  ? t(SUGGESTED_CATEGORY_KEYS[triageResult.suggestedCategory]!)
                  : triageResult.suggestedCategory}
              </span>
            </p>
          ) : null}

          <p className="text-xs leading-relaxed text-[var(--text-primary)]">
            {triageResult.summary}
          </p>

          {triageResult.evidencePoints.length > 0 ? (
            <ul className="list-disc space-y-1 pl-4 text-xs text-[var(--text-secondary)]">
              {triageResult.evidencePoints.map((point, index) => (
                <li key={index}>{point}</li>
              ))}
            </ul>
          ) : null}

          <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-xs">
            <p className="font-medium text-[var(--text-secondary)]">
              {t("adminFull.reportTriage.nextStepTitle")}
            </p>
            <p className="mt-0.5 text-[var(--text-primary)]">{triageResult.recommendedNextStep}</p>
          </div>

          <div className="flex flex-col gap-2 rounded-md border border-[#bae6fd] bg-white/80 px-3 py-2 text-xs">
            <p className="font-medium text-[#0369a1]">
              {t("adminFull.reportTriage.draftNoteTitle")}
            </p>
            <p className="leading-relaxed text-[var(--text-primary)]">
              {triageResult.draftResolutionNote}
            </p>
            <div>
              <Button
                type="button"
                size="sm"
                disabled={disabled}
                onClick={() => onInsertResolutionNote(triageResult.draftResolutionNote)}
                className="bg-[#0284C7] text-white hover:bg-[#0369a1]"
              >
                <Check className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("adminAi.insertResolutionNoteAction")}</span>
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
