"use client";

import * as React from "react";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Database,
  FileWarning,
  HelpCircle,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { CopilotCompassMark } from "@/components/icons/craft-icons";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type {
  InterviewKitResult,
  ScreeningSummaryResult,
  ScreeningVerdict,
} from "@/features/ai/screening-kit";
import {
  generateInterviewKitAction,
  generateScreeningSummaryAction,
  getCachedScreeningAndKitAction,
} from "@/features/ai/screening-kit-actions";
import { useT } from "@/components/i18n/locale-provider";
import type { MessageKey, Translator } from "@/lib/i18n";

export interface AtsAiScreeningCardProps {
  orgSlug: string;
  applicationId: string;
  hasCvSnapshot: boolean;
  cvVersionNo: number;
}

const VERDICT_BADGE_VARIANT: Record<ScreeningVerdict, BadgeProps["variant"]> = {
  strong_fit: "success",
  potential_fit: "sky",
  needs_clarification: "warning",
  weak_fit: "danger",
};

const VERDICT_LABEL_KEY: Record<ScreeningVerdict, MessageKey> = {
  strong_fit: "aiScreening.verdicts.strong_match",
  potential_fit: "aiScreening.verdicts.good_match",
  needs_clarification: "aiScreening.verdicts.borderline",
  weak_fit: "aiScreening.verdicts.weak_match",
};

function formatKitForClipboard(kit: InterviewKitResult, t: Translator): string {
  return kit.questions
    .map(
      (item, index) =>
        [
          `Câu ${index + 1}: ${item.question}`,
          `- ${t("aiScreening.targetProjectLabel")}: ${item.targetCvProjectOrGap}`,
          `- ${t("aiScreening.whatGoodLooksLikeLabel")}: ${item.whatGoodLooksLike}`,
          `- ${t("aiScreening.followUpProbeLabel")}: ${item.followUpProbe}`,
        ].join("\n")
    )
    .join("\n\n");
}

export function AtsAiScreeningCard({
  orgSlug,
  applicationId,
  hasCvSnapshot,
  cvVersionNo,
}: AtsAiScreeningCardProps) {
  const t = useT();
  const [summaryState, setSummaryState] = React.useState<{
    appId: string;
    data: ScreeningSummaryResult;
  } | null>(null);
  const [kitState, setKitState] = React.useState<{
    appId: string;
    data: InterviewKitResult;
  } | null>(null);
  const [purgedAppId, setPurgedAppId] = React.useState<string | null>(null);
  const [consentRestrictedState, setConsentRestrictedState] = React.useState<{
    appId: string;
    restricted: boolean;
  } | null>(null);
  const [loadedCacheAppId, setLoadedCacheAppId] = React.useState<string | null>(null);
  const [summaryBusy, setSummaryBusy] = React.useState(false);
  const [kitBusy, setKitBusy] = React.useState(false);
  const [errorState, setErrorState] = React.useState<{
    appId: string;
    message: string;
  } | null>(null);
  const [copied, setCopied] = React.useState(false);

  const summary = summaryState?.appId === applicationId ? summaryState.data : null;
  const interviewKit = kitState?.appId === applicationId ? kitState.data : null;
  const cvPurged = !hasCvSnapshot || purgedAppId === applicationId;
  const consentRestricted =
    (consentRestrictedState?.appId === applicationId && consentRestrictedState.restricted) ||
    Boolean(summary?.consentRestricted) ||
    Boolean(interviewKit?.consentRestricted);
  const loadingCache = hasCvSnapshot && !cvPurged && loadedCacheAppId !== applicationId;
  const errorMessage = errorState?.appId === applicationId ? errorState.message : null;

  React.useEffect(() => {
    if (!hasCvSnapshot) {
      return;
    }

    let active = true;
    void getCachedScreeningAndKitAction(orgSlug, applicationId)
      .then((res) => {
        if (!active) return;
        if (!res.ok) {
          if (res.code === "CV_PURGED") {
            setPurgedAppId(applicationId);
          }
          return;
        }
        if (res.data.cvPurged) {
          setPurgedAppId(applicationId);
        }
        setConsentRestrictedState({
          appId: applicationId,
          restricted: Boolean(res.data.consentRestricted),
        });
        if (res.data.summary) {
          setSummaryState({ appId: applicationId, data: res.data.summary });
        }
        if (res.data.interviewKit) {
          setKitState({ appId: applicationId, data: res.data.interviewKit });
        }
      })
      .catch(() => {
        // Non-blocking cache lookup; user can still trigger generation manually
      })
      .finally(() => {
        if (active) {
          setLoadedCacheAppId(applicationId);
        }
      });

    return () => {
      active = false;
    };
  }, [orgSlug, applicationId, hasCvSnapshot]);

  const handleGenerateSummary = async () => {
    if (cvPurged || summaryBusy) return;
    setErrorState(null);
    setSummaryBusy(true);
    try {
      const res = await generateScreeningSummaryAction(orgSlug, applicationId);
      if (!res.ok) {
        if (res.code === "CV_PURGED") {
          setPurgedAppId(applicationId);
        } else {
          setErrorState({ appId: applicationId, message: res.error });
        }
        return;
      }
      setSummaryState({ appId: applicationId, data: res.data });
      if (typeof res.data.consentRestricted === "boolean") {
        setConsentRestrictedState({
          appId: applicationId,
          restricted: res.data.consentRestricted,
        });
      }
    } catch {
      setErrorState({
        appId: applicationId,
        message: "Không thể tạo tóm tắt AI lúc này. Vui lòng thử lại.",
      });
    } finally {
      setSummaryBusy(false);
    }
  };

  const handleGenerateKit = async () => {
    if (cvPurged || kitBusy) return;
    setErrorState(null);
    setKitBusy(true);
    try {
      const res = await generateInterviewKitAction(orgSlug, applicationId);
      if (!res.ok) {
        if (res.code === "CV_PURGED") {
          setPurgedAppId(applicationId);
        } else {
          setErrorState({ appId: applicationId, message: res.error });
        }
        return;
      }
      setKitState({ appId: applicationId, data: res.data });
      if (typeof res.data.consentRestricted === "boolean") {
        setConsentRestrictedState({
          appId: applicationId,
          restricted: res.data.consentRestricted,
        });
      }
    } catch {
      setErrorState({
        appId: applicationId,
        message: "Không thể tạo bộ 5 câu hỏi phỏng vấn lúc này. Vui lòng thử lại.",
      });
    } finally {
      setKitBusy(false);
    }
  };

  const handleCopyKit = async () => {
    if (!interviewKit) return;
    const text = formatKitForClipboard(interviewKit, t);
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setErrorState({
        appId: applicationId,
        message: "Không thể sao chép vào khay nhớ tạm trên trình duyệt này.",
      });
    }
  };

  const isCached = summary?.source === "cache" || interviewKit?.source === "cache";
  const isDeterministic =
    summary?.source === "deterministic_fallback" ||
    interviewKit?.source === "deterministic_fallback";

  return (
    <Card
      data-testid="ats-ai-screening-card"
      className="border-[var(--border-default)] bg-[var(--bg-surface)]"
    >
      <CardHeader className="flex flex-col gap-2 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CopilotCompassMark className="h-4 w-4" />
            <CardTitle className="text-sm">{t("aiScreening.title")}</CardTitle>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="sky" className="text-[11px]">
              <ShieldCheck className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("aiScreening.piiRedactedBadge")}</span>
            </Badge>
            <Badge variant="outline" className="text-[11px] tabular-nums">
              CV v{cvVersionNo}
            </Badge>
            {isCached ? (
              <Badge variant="secondary" className="text-[11px]">
                <Database className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("aiScreening.cachedBadge")}</span>
              </Badge>
            ) : null}
            {isDeterministic ? (
              <Badge variant="outline" className="text-[11px]">
                <span>{t("aiScreening.deterministicBadge")}</span>
              </Badge>
            ) : null}
          </div>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4 pt-0">
        {cvPurged ? (
          <div
            role="status"
            data-testid="ai-screening-cv-purged"
            className="flex items-start gap-2.5 rounded-lg border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] p-3 text-xs leading-relaxed text-[var(--status-warning-text)]"
          >
            <FileWarning
              className="mt-0.5 h-4 w-4 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>{t("aiScreening.cvPurgedNotice")}</span>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={summaryBusy || loadingCache}
              onClick={() => void handleGenerateSummary()}
              className="min-h-[44px] sm:min-h-[36px]"
            >
              {summaryBusy ? (
                <Loader2
                  className="h-3.5 w-3.5 motion-safe:animate-spin"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              ) : (
                <CopilotCompassMark className="h-4 w-4" />
              )}
              <span>
                {summaryBusy
                  ? t("aiScreening.generatingSummary")
                  : t("aiScreening.generateSummaryAction")}
              </span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={kitBusy || loadingCache}
              onClick={() => void handleGenerateKit()}
              className="min-h-[44px] sm:min-h-[36px]"
            >
              {kitBusy ? (
                <Loader2
                  className="h-3.5 w-3.5 motion-safe:animate-spin"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              ) : (
                <HelpCircle
                  className="h-3.5 w-3.5 text-[var(--accent-sky)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              )}
              <span>
                {kitBusy
                  ? t("aiScreening.generatingKit")
                  : t("aiScreening.generateKitAction")}
              </span>
            </Button>
          </div>
        )}

        {!cvPurged && consentRestricted ? (
          <div
            role="status"
            data-testid="ai-screening-consent-restricted"
            className="flex items-start gap-2.5 rounded-lg border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] p-3 text-xs leading-relaxed text-[var(--status-warning-text)]"
          >
            <ShieldAlert
              className="mt-0.5 h-4 w-4 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>{t("aiScreening.consentRestrictedNotice")}</span>
          </div>
        ) : null}

        {errorMessage ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] p-3 text-xs text-[var(--status-danger-text)]"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>{errorMessage}</span>
          </div>
        ) : null}

        {summary ? (
          <div
            data-testid="ai-screening-summary-result"
            className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-[0.02em] text-[var(--text-primary)]">
                {t("aiScreening.summaryTitle")}
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={VERDICT_BADGE_VARIANT[summary.verdict]}>
                  {t(VERDICT_LABEL_KEY[summary.verdict])}
                </Badge>
                {summary.estimatedYears !== null ? (
                  <span
                    data-testid="ai-screening-estimated-years"
                    className="rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-xs font-medium tabular-nums text-[var(--text-primary)]"
                  >
                    {t("aiScreening.estimatedYearsLabel")}:{" "}
                    {t("aiScreening.yearsUnit", { years: summary.estimatedYears })}
                  </span>
                ) : null}
                {summary.source === "deterministic_fallback" && !consentRestricted ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={summaryBusy}
                    data-testid="ai-screening-retry-summary"
                    onClick={() => void handleGenerateSummary()}
                    className="min-h-[32px] text-xs"
                  >
                    <RefreshCw
                      className="h-3.5 w-3.5"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>{t("aiScreening.retryAiAction")}</span>
                  </Button>
                ) : null}
              </div>
            </div>

            <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
              {summary.executiveSummary}
            </p>

            <div className="grid gap-3 md:grid-cols-2">
              {summary.matchedHighlights.length > 0 ? (
                <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-3">
                  <p className="mb-2 text-xs font-semibold text-[var(--status-success-text)]">
                    {t("aiScreening.matchedHighlightsTitle")}
                  </p>
                  <ul className="flex flex-col gap-1.5">
                    {summary.matchedHighlights.map((item, idx) => (
                      <li
                        key={`${idx}-${item}`}
                        className="flex items-start gap-1.5 text-xs leading-relaxed text-[var(--text-secondary)]"
                      >
                        <CheckCircle2
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-success)]"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {summary.redFlags.length > 0 ? (
                <div className="rounded-lg border border-[var(--status-warning)]/25 bg-[var(--status-warning-soft)]/50 p-3">
                  <p className="mb-2 text-xs font-semibold text-[var(--status-warning-text)]">
                    {t("aiScreening.redFlagsTitle")}
                  </p>
                  <ul className="flex flex-col gap-1.5">
                    {summary.redFlags.map((flag, idx) => (
                      <li
                        key={`${idx}-${flag}`}
                        className="flex items-start gap-1.5 text-xs leading-relaxed text-[var(--status-warning-text)]"
                      >
                        <AlertTriangle
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-warning)]"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>{flag}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {interviewKit ? (
          <div
            data-testid="ai-interview-kit-result"
            className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-[0.02em] text-[var(--text-primary)]">
                {t("aiScreening.interviewKitTitle")}
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                {interviewKit.source === "deterministic_fallback" && !consentRestricted ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={kitBusy}
                    data-testid="ai-screening-retry-kit"
                    onClick={() => void handleGenerateKit()}
                    className="min-h-[36px] text-xs"
                  >
                    <RefreshCw
                      className="h-3.5 w-3.5"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>{t("aiScreening.retryAiAction")}</span>
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleCopyKit()}
                  className="min-h-[36px] text-xs"
                >
                  {copied ? (
                    <Check
                      className="h-3.5 w-3.5 text-[var(--status-success)]"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  ) : (
                    <ClipboardCopy className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  )}
                  <span>
                    {copied ? t("aiScreening.copiedKit") : t("aiScreening.copyKitAction")}
                  </span>
                </Button>
              </div>
            </div>

            <ol className="flex flex-col gap-3">
              {interviewKit.questions.map((item, idx) => (
                <li
                  key={`${idx}-${item.question}`}
                  data-testid={`interview-kit-question-${idx + 1}`}
                  className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5"
                >
                  <div className="flex items-start gap-2.5">
                    <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[var(--accent-sky-soft)] text-xs font-semibold tabular-nums text-[var(--accent-sky-text)]">
                      {idx + 1}
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col gap-2">
                      <p className="text-sm font-semibold leading-snug text-[var(--text-primary)]">
                        {item.question}
                      </p>

                      <div className="grid gap-1.5 text-xs text-[var(--text-secondary)]">
                        <p>
                          <span className="font-semibold text-[var(--text-primary)]">
                            {t("aiScreening.targetProjectLabel")}:{" "}
                          </span>
                          {item.targetCvProjectOrGap}
                        </p>
                        <p>
                          <span className="font-semibold text-[var(--status-success-text)]">
                            {t("aiScreening.whatGoodLooksLikeLabel")}:{" "}
                          </span>
                          {item.whatGoodLooksLike}
                        </p>
                        <p>
                          <span className="font-semibold text-[var(--accent-sky-text)]">
                            {t("aiScreening.followUpProbeLabel")}:{" "}
                          </span>
                          {item.followUpProbe}
                        </p>
                      </div>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
