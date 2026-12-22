"use client";

import * as React from "react";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  HelpCircle,
  ListChecks,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Target,
} from "lucide-react";
import { useT } from "@/components/i18n/locale-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { CandidateInterviewPrepResult } from "@/features/ai/interview-prep";
import {
  generateCandidateInterviewPrepAction,
  type GenerateCandidateInterviewPrepActionInput,
  type GenerateCandidateInterviewPrepActionResult,
} from "@/features/ai/interview-prep-actions";
import { cn } from "@/lib/utils";

export interface CandidateInterviewPrepCardProps {
  applicationId: string;
  initialPrep?: CandidateInterviewPrepResult | null;
  initialHasAiConsent?: boolean;
  onGeneratePrep?: (
    input: GenerateCandidateInterviewPrepActionInput,
  ) => Promise<GenerateCandidateInterviewPrepActionResult>;
}

function getSourceBadgeVariant(
  source: CandidateInterviewPrepResult["source"],
): "default" | "secondary" | "outline" {
  switch (source) {
    case "gemini":
      return "default";
    case "cache":
      return "secondary";
    default:
      return "outline";
  }
}

export function CandidateInterviewPrepCard({
  applicationId,
  initialPrep = null,
  initialHasAiConsent = false,
  onGeneratePrep,
}: CandidateInterviewPrepCardProps) {
  const t = useT();
  const [prep, setPrep] = React.useState<CandidateInterviewPrepResult | null>(initialPrep);
  const [hasAiConsent, setHasAiConsent] = React.useState<boolean>(initialHasAiConsent);
  const [consentChecked, setConsentChecked] = React.useState<boolean>(false);
  const [errorText, setErrorText] = React.useState<string | null>(null);
  const [isPending, startTransition] = React.useTransition();

  const canGenerate = hasAiConsent || consentChecked;

  function handleGenerate() {
    if (!canGenerate || isPending) {
      return;
    }
    setErrorText(null);
    startTransition(async () => {
      const runner = onGeneratePrep ?? generateCandidateInterviewPrepAction;
      const result = await runner({
        applicationId,
        grantAiConsentNow: !hasAiConsent && consentChecked,
      });

      if (!result.ok) {
        setErrorText(result.error);
        return;
      }

      setPrep(result.data);
      if (!hasAiConsent && consentChecked) {
        setHasAiConsent(true);
      }
    });
  }

  return (
    <Card className="border-[var(--border-default)]">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <CardTitle className="flex items-center gap-2 text-base">
              <BookOpen
                className="h-4 w-4 shrink-0 text-sky-600"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{t("interviewPrep.cardTitle")}</span>
            </CardTitle>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
              {t("interviewPrep.cardSubtitle")}
            </p>
          </div>

          {prep ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant={getSourceBadgeVariant(prep.source)}>
                {t(`interviewPrep.sourceBadges.${prep.source}`)}
              </Badge>
              <Badge variant="outline" className="text-[11px]">
                {prep.roundTitle}
              </Badge>
            </div>
          ) : null}
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {errorText ? (
          <div
            role="alert"
            aria-live="polite"
            className="flex items-start gap-2 rounded-lg border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] p-3 text-xs text-[var(--status-danger-text)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{errorText}</span>
          </div>
        ) : null}

        {!prep ? (
          <div className="flex flex-col gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4">
            {!hasAiConsent ? (
              <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={consentChecked}
                  onChange={(event) => setConsentChecked(event.target.checked)}
                  disabled={isPending}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent-primary)]"
                />
                <span>{t("interviewPrep.consentCheckboxLabel")}</span>
              </label>
            ) : (
              <p className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                <ShieldCheck
                  className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>{t("apply.aiConsentAlreadyGranted")}</span>
              </p>
            )}

            <div>
              <Button
                type="button"
                onClick={handleGenerate}
                disabled={!canGenerate || isPending}
                className="min-h-[40px]"
              >
                {isPending ? (
                  <Loader2
                    className="h-4 w-4 animate-spin motion-reduce:animate-none"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                ) : (
                  <BookOpen className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                )}
                <span>
                  {isPending ? t("interviewPrep.generating") : t("interviewPrep.generateAction")}
                </span>
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            {/* Deterministic fallback retry bar */}
            {prep.source === "deterministic_fallback" ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-200 bg-sky-50/70 px-3.5 py-2.5 text-xs text-sky-900">
                <span>{t("candidateUi.applications.interviewPrepFallbackNotice")}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleGenerate}
                  disabled={isPending}
                  className="min-h-[34px] bg-white"
                >
                  {isPending ? (
                    <Loader2
                      className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  )}
                  <span>{t("interviewPrep.retryAiAction")}</span>
                </Button>
              </div>
            ) : null}

            {/* Round Summary */}
            <section className="rounded-lg border border-sky-200/80 bg-sky-50/50 p-4">
              <p className="text-xs font-semibold text-sky-900">
                {t("interviewPrep.roundSummaryTitle")}
              </p>
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-primary)]">
                {prep.roundSummary}
              </p>
            </section>

            {/* Priority Focus Areas */}
            <section className="flex flex-col gap-2.5">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
                <Target
                  className="h-4 w-4 shrink-0 text-[var(--accent-primary)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>{t("interviewPrep.focusAreasTitle")}</span>
              </p>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {prep.focusAreas.map((area, index) => (
                  <div
                    key={`${area.topic}-${index}`}
                    className="flex flex-col gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <span className="text-sm font-medium text-[var(--text-primary)]">
                        {area.topic}
                      </span>
                      <Badge
                        variant={area.tag === "strength" ? "success" : "warning"}
                        className="shrink-0 text-[11px]"
                      >
                        {area.tag === "strength"
                          ? t("interviewPrep.strengthTag")
                          : t("interviewPrep.gapTag")}
                      </Badge>
                    </div>
                    <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                      {area.rationale}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {/* 5 Practice Questions — Native non-exclusive <details>/<summary> accordion */}
            <section className="flex flex-col gap-2.5">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {t("interviewPrep.practiceQuestionsTitle")}
              </p>
              <div className="flex flex-col gap-2">
                {prep.practiceQuestions.map((item, index) => (
                  <details
                    key={`pq-${index}`}
                    className="group rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] open:border-[var(--border-strong)]"
                  >
                    <summary className="flex cursor-pointer list-none items-start gap-2.5 px-3.5 py-3 text-left text-sm font-medium text-[var(--text-primary)] transition-colors duration-150 hover:bg-[var(--bg-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/30 [&::-webkit-details-marker]:hidden">
                      <ChevronRight
                        className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform duration-150 group-open:rotate-90 motion-reduce:transition-none"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1 leading-snug">
                        <span className="mr-1.5 tabular-nums text-xs font-semibold text-[var(--text-muted)]">
                          {index + 1}.
                        </span>
                        {item.question}
                      </span>
                    </summary>

                    <div className="flex flex-col gap-2.5 border-t border-[var(--border-default)] px-4 py-3 text-xs leading-relaxed">
                      <div>
                        <p className="font-semibold text-[var(--text-primary)]">
                          {t("interviewPrep.whyAskedLabel")}
                        </p>
                        <p className="mt-0.5 text-[var(--text-secondary)]">{item.whyAsked}</p>
                      </div>
                      <div>
                        <p className="font-semibold text-[var(--accent-primary)]">
                          {t("interviewPrep.answerFrameworkLabel")}
                        </p>
                        <p className="mt-0.5 text-[var(--text-secondary)]">
                          {item.answerFramework}
                        </p>
                      </div>
                      <div>
                        <p className="font-semibold text-[var(--status-danger-text)]">
                          {t("interviewPrep.pitfallLabel")}
                        </p>
                        <p className="mt-0.5 text-[var(--text-secondary)]">{item.pitfallToAvoid}</p>
                      </div>
                    </div>
                  </details>
                ))}
              </div>
            </section>

            {/* 3 Questions to Ask Interviewer */}
            <section className="flex flex-col gap-2">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
                <HelpCircle
                  className="h-4 w-4 shrink-0 text-sky-600"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>{t("interviewPrep.questionsToAskTitle")}</span>
              </p>
              <ul className="flex flex-col gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                {prep.questionsToAskInterviewer.map((q, index) => (
                  <li key={`ask-${index}`} className="flex items-start gap-2">
                    <span className="mt-0.5 tabular-nums font-semibold text-sky-700">
                      {index + 1}.
                    </span>
                    <span>{q}</span>
                  </li>
                ))}
              </ul>
            </section>

            {/* Preparation Checklist */}
            <section className="flex flex-col gap-2">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
                <ListChecks
                  className="h-4 w-4 shrink-0 text-[var(--accent-primary)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>{t("interviewPrep.checklistTitle")}</span>
              </p>
              <ul className="flex flex-col gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                {prep.preparationChecklist.map((step, index) => (
                  <li key={`chk-${index}`} className="flex items-start gap-2">
                    <CheckCircle2
                      className={cn(
                        "mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]",
                      )}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>{step}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
