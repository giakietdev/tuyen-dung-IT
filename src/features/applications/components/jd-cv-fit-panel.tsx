"use client";

import * as React from "react";
import Link from "next/link";
import {
  ShieldCheck,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Loader2,
  FileText,
  ArrowUpRight,
  Wrench,
  RefreshCw,
} from "lucide-react";
import { useT } from "@/components/i18n/locale-provider";
import { CopilotCompassMark } from "@/components/icons/craft-icons";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  analyzeJdCvFitAction,
  type AnalyzeJdCvFitActionInput,
  type AnalyzeJdCvFitActionResult,
} from "@/features/ai/jd-cv-fit-actions";
import type { JdCvFitResult } from "@/features/ai/jd-cv-fit";
import type { ApplyContextCvItem } from "@/features/applications/queries";
import type { Translator } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const PROFILE_SOURCE_VALUE = "__it_profile__";

export interface JdCvFitPanelProps {
  jobId: string;
  jobTitle: string;
  cvs: ApplyContextCvItem[];
  hasPriorAiConsent?: boolean;
  hasItProfileForFit?: boolean;
  onAnalyze?: (input: AnalyzeJdCvFitActionInput) => Promise<AnalyzeJdCvFitActionResult>;
  className?: string;
}

function getScoreToneClasses(
  score: number,
  t: Translator,
): {
  container: string;
  text: string;
  label: string;
} {
  if (score >= 75) {
    return {
      container: "border-[var(--status-success)]/30 bg-[var(--status-success-soft)]",
      text: "text-[var(--status-success-text)]",
      label: t("candidateUi.applications.fitHigh"),
    };
  }
  if (score >= 50) {
    return {
      container: "border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)]",
      text: "text-[var(--status-warning-text)]",
      label: t("candidateUi.applications.fitMedium"),
    };
  }
  return {
    container: "border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)]",
    text: "text-[var(--status-danger-text)]",
    label: t("candidateUi.applications.fitLow"),
  };
}

export function JdCvFitPanel({
  jobId,
  jobTitle,
  cvs,
  hasPriorAiConsent = false,
  hasItProfileForFit = false,
  onAnalyze,
  className,
}: JdCvFitPanelProps) {
  const t = useT();
  const selectId = React.useId();
  const consentId = React.useId();

  const defaultSelection = React.useMemo(() => {
    const def = cvs.find((cv) => cv.isDefault);
    if (def?.id) return def.id;
    if (cvs[0]?.id) return cvs[0].id;
    return hasItProfileForFit ? PROFILE_SOURCE_VALUE : "";
  }, [cvs, hasItProfileForFit]);

  const [selectedSource, setSelectedSource] = React.useState(defaultSelection);
  const [aiConsentChecked, setAiConsentChecked] = React.useState(hasPriorAiConsent);
  const [result, setResult] = React.useState<JdCvFitResult | null>(null);
  const [lastAnalyzedSourceType, setLastAnalyzedSourceType] = React.useState<"cv" | "profile">("cv");
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [isPending, startTransition] = React.useTransition();

  const activeSelection = selectedSource || defaultSelection;
  const isProfileSelected = activeSelection === PROFILE_SOURCE_VALUE;
  const hasAnySource = cvs.length > 0 || hasItProfileForFit;
  const canAnalyze = Boolean(activeSelection) && aiConsentChecked && !isPending;

  function handleAnalyze() {
    if (!canAnalyze) {
      return;
    }
    setErrorMessage(null);
    const currentIsProfile = activeSelection === PROFILE_SOURCE_VALUE;

    startTransition(async () => {
      const runner = onAnalyze ?? analyzeJdCvFitAction;
      const response = await runner(
        currentIsProfile
          ? {
              jobId,
              sourceType: "profile",
              aiConsentGranted: aiConsentChecked,
            }
          : {
              jobId,
              cvId: activeSelection,
              aiConsentGranted: aiConsentChecked,
            }
      );

      if (!response.ok) {
        setErrorMessage(response.error);
        return;
      }

      setLastAnalyzedSourceType(currentIsProfile ? "profile" : "cv");
      setResult(response.data);
    });
  }

  return (
    <Card className={cn("border-[var(--border-default)] bg-[var(--bg-surface)]", className)}>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
            <CopilotCompassMark className="h-4 w-4" />
            <span>{t("jdCvFit.title")}</span>
          </CardTitle>
          <Badge variant="success" className="text-[11px]">
            <ShieldCheck className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
            {t("candidateUi.applications.piiRedactedBadge")}
          </Badge>
        </div>
        <p className="text-xs leading-relaxed text-[var(--text-muted)]">
          {t("jdCvFit.subtitle")}
        </p>
      </CardHeader>

      <CardContent className="flex flex-col gap-3.5">
        {/* Phase 1 Free Tier Privacy Disclosure */}
        <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 text-xs leading-relaxed text-[var(--text-secondary)]">
          <p>{t("jdCvFit.privacyNotice")}</p>
        </div>

        {!hasAnySource ? (
          <div className="flex flex-col gap-2.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 text-xs text-[var(--text-secondary)]">
            <div className="flex items-start gap-2">
              <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("apply.noCvNotice")}</span>
            </div>
            <Link
              href="/candidate/cvs"
              className={cn(buttonVariants({ variant: "outline", size: "sm" }), "min-h-[40px] w-full")}
            >
              <span>{t("apply.goToCvVault")}</span>
              <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            </Link>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={selectId} className="text-xs font-medium text-[var(--text-primary)]">
                {isProfileSelected ? t("jdCvFit.sourceProfileLabel") : t("apply.selectCvLabel")}
              </label>
              <select
                id={selectId}
                value={activeSelection}
                onChange={(event) => {
                  setSelectedSource(event.target.value);
                  setResult(null);
                  setErrorMessage(null);
                }}
                aria-label={t("candidateUi.applications.selectCvForJobAria", {
                  label: t("apply.selectCvLabel"),
                  jobTitle,
                })}
                className="flex h-10 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] transition-colors duration-150 focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20"
              >
                {cvs.map((cv) => (
                  <option key={cv.id} value={cv.id}>
                    {cv.label}
                    {cv.isDefault ? ` (${t("cvVault.defaultBadge")})` : ""}
                  </option>
                ))}
                {hasItProfileForFit ? (
                  <option value={PROFILE_SOURCE_VALUE}>
                    {t("jdCvFit.profileOptionLabel")}
                  </option>
                ) : null}
              </select>
            </div>

            <label
              htmlFor={consentId}
              className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[var(--border-default)] p-2.5 text-xs leading-relaxed text-[var(--text-secondary)] transition-colors duration-150 hover:border-[var(--border-strong)]"
            >
              <input
                id={consentId}
                type="checkbox"
                checked={aiConsentChecked}
                onChange={(event) => setAiConsentChecked(event.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-[var(--border-strong)] accent-[var(--accent-primary)]"
              />
              <span>{t("jdCvFit.optInLabel")}</span>
            </label>

            <Button
              type="button"
              variant="outline"
              onClick={handleAnalyze}
              disabled={!canAnalyze}
              className="min-h-[40px] w-full"
            >
              {isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("jdCvFit.analyzing")}</span>
                </>
              ) : (
                <>
                  <CopilotCompassMark className="h-4 w-4" />
                  <span>{t("jdCvFit.analyzeButton")}</span>
                </>
              )}
            </Button>
          </>
        )}

        <div aria-live="polite">
          {errorMessage ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] p-3 text-xs text-[var(--status-danger-text)]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          ) : null}

          {result ? (
            <div className="flex flex-col gap-3.5 border-t border-[var(--border-default)] pt-3.5">
              {/* Score Header */}
              {(() => {
                const tone = getScoreToneClasses(result.overallScore, t);
                return (
                  <div
                    className={cn(
                      "flex items-center justify-between gap-3 rounded-lg border p-3.5",
                      tone.container,
                    )}
                  >
                    <div>
                      <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                        {t("jdCvFit.scoreLabel")}
                      </p>
                      <p className={cn("mt-0.5 text-xs font-semibold", tone.text)}>
                        {tone.label}
                      </p>
                      <p className="mt-1 text-[10px] text-[var(--text-muted)]">
                        {lastAnalyzedSourceType === "profile"
                          ? t("jdCvFit.sourceProfileLabel")
                          : t("jdCvFit.sourceCvLabel")}
                      </p>
                    </div>
                    <div className="text-right">
                      <span
                        data-testid="jd-cv-fit-score"
                        className={cn(
                          "font-display text-2xl font-bold tabular-nums",
                          tone.text,
                        )}
                      >
                        {result.overallScore}%
                      </span>
                      <div className="mt-0.5 flex justify-end">
                        {result.source === "cache" ? (
                          <Badge variant="outline" className="text-[10px]">
                            {t("jdCvFit.cachedBadge")}
                          </Badge>
                        ) : result.source === "deterministic_only" ||
                          result.source === "deterministic_guardrail" ? (
                          <Badge variant="outline" className="text-[10px]">
                            {t("jdCvFit.deterministicBadge")}
                          </Badge>
                        ) : (
                          <Badge variant="default" className="text-[10px]">
                            Gemini AI
                          </Badge>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()}

              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                {result.summary}
              </p>

              {result.source === "deterministic_only" ? (
                <div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!canAnalyze}
                    onClick={handleAnalyze}
                    className="min-h-[36px] w-full"
                  >
                    <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    <span>{t("jdCvFit.retryAiAction")}</span>
                  </Button>
                </div>
              ) : null}

              {/* Must-have Skills */}
              {(result.mustHaveMatched.length > 0 || result.mustHaveMissing.length > 0) ? (
                <div>
                  <p className="mb-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    {t("jdCvFit.mustHaveTitle")}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {result.mustHaveMatched.map((skill) => (
                      <Badge key={`mh-match-${skill}`} variant="success">
                        <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                        <span>{skill}</span>
                      </Badge>
                    ))}
                    {result.mustHaveMissing.map((skill) => (
                      <Badge key={`mh-miss-${skill}`} variant="danger">
                        <XCircle className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                        <span>{skill}</span>
                      </Badge>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Nice-to-have Skills */}
              {(result.niceToHaveMatched.length > 0 || result.niceToHaveMissing.length > 0) ? (
                <div>
                  <p className="mb-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    {t("jdCvFit.niceToHaveTitle")}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {result.niceToHaveMatched.map((skill) => (
                      <Badge key={`nh-match-${skill}`} variant="success">
                        <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                        <span>{skill}</span>
                      </Badge>
                    ))}
                    {result.niceToHaveMissing.map((skill) => (
                      <Badge key={`nh-miss-${skill}`} variant="outline">
                        <AlertCircle className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                        <span>{skill}</span>
                      </Badge>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Top 3 Actionable Fixes */}
              <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3">
                <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                  <Wrench className="h-3.5 w-3.5 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("jdCvFit.topFixesTitle")}</span>
                </p>
                <ol className="flex flex-col gap-2">
                  {result.top3ActionableFixes.map((fix, index) => (
                    <li
                      key={`${index}-${fix.slice(0, 24)}`}
                      className="flex items-start gap-2 text-xs leading-relaxed text-[var(--text-secondary)]"
                    >
                      <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--accent-primary-soft)] text-[11px] font-semibold tabular-nums text-[var(--accent-primary)]">
                        {index + 1}
                      </span>
                      <span>{fix}</span>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
