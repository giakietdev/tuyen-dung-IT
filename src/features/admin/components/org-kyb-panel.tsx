"use client";

import * as React from "react";
import {
  AlertCircle,
  AlertTriangle,
  Bot,
  Building2,
  Check,
  Copy,
  Loader2,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { analyzeOrgKybAction } from "@/features/admin/ai-moderation-actions";
import { lookupAdminOrgVietQrAction } from "@/features/admin/ops-actions";
import type {
  AdminOrgVietQrComparison,
  VietQrCityMatch,
  VietQrNameMatch,
} from "@/features/admin/vietqr-admin-service";
import {
  getOrgKybItFitLabel,
  getOrgKybRiskLevelLabel,
  type AdminAiRiskLevel,
  type AdminAiSource,
  type OrgKybAiBriefResult,
  type OrgKybFlagSeverity,
  type OrgKybItFit,
  type OrgKybTier0Summary,
} from "@/features/admin/ai-types";
import { useLocale, useT } from "@/components/i18n/locale-provider";
import type { Locale, Translator } from "@/lib/i18n";

export interface OrgKybPanelProps {
  organizationId: string;
  taxCode?: string | null;
  kybTier0?: OrgKybTier0Summary;
}

function getTier0FlagBadgeVariant(
  severity: OrgKybFlagSeverity
): "danger" | "coral" | "warning" | "outline" {
  switch (severity) {
    case "critical":
      return "danger";
    case "high":
      return "coral";
    case "warning":
      return "warning";
    case "info":
      return "outline";
  }
}

function getRiskLevelBadgeInfo(
  level: AdminAiRiskLevel,
  locale: Locale
): {
  variant: "success" | "warning" | "coral" | "danger";
  label: string;
} {
  const label = getOrgKybRiskLevelLabel(level, locale);
  switch (level) {
    case "low":
      return { variant: "success", label };
    case "medium":
      return { variant: "warning", label };
    case "high":
      return { variant: "coral", label };
    case "critical":
      return { variant: "danger", label };
  }
}

function getItFitBadgeInfo(
  fit: OrgKybItFit,
  locale: Locale
): {
  variant: "success" | "sky" | "warning" | "coral";
  label: string;
} {
  const label = getOrgKybItFitLabel(fit, locale);
  switch (fit) {
    case "strong_it":
      return { variant: "success", label };
    case "partial_it":
      return { variant: "sky", label };
    case "non_it_or_unclear":
      return { variant: "warning", label };
    case "suspicious":
      return { variant: "coral", label };
  }
}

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
 * Hybrid KYB panel for `/admin/organizations`:
 * - Always displays 0-token Tier-0 deterministic risk badges (Shell Farm, duplicate MST,
 *   disposable/webmail, website apex mismatch warning, new owner account, rejected jobs, open reports).
 * - On-demand Electric Sky (`#0284C7`) Gemini Lite KYB brief with clamped risk floor,
 *   `pg_trgm` impersonation matches, inconsistencies, and copyable verification questions.
 */
function getVietQrMatchBadgeVariant(
  match: VietQrNameMatch | VietQrCityMatch
): "success" | "warning" | "danger" | "outline" {
  switch (match) {
    case "exact":
    case "match":
      return "success";
    case "partial":
      return "warning";
    case "mismatch":
      return "danger";
    case "unknown":
      return "outline";
  }
}

export function OrgKybPanel({ organizationId, taxCode, kybTier0 }: OrgKybPanelProps) {
  const t = useT();
  const locale = useLocale();
  const [isAnalyzing, startAnalyzeTransition] = React.useTransition();
  const [isCheckingVietQr, startVietQrTransition] = React.useTransition();
  const [brief, setBrief] = React.useState<OrgKybAiBriefResult | null>(null);
  const [vietQrData, setVietQrData] = React.useState<AdminOrgVietQrComparison | null>(null);
  const [vietQrError, setVietQrError] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);

  const handleCheckVietQr = () => {
    setVietQrError(null);
    startVietQrTransition(async () => {
      const result = await lookupAdminOrgVietQrAction({ organizationId });
      if (!result.ok) {
        setVietQrError(
          result.code === "RATE_LIMITED"
            ? t("vietqrAdmin.rateLimitedMessage")
            : result.error
        );
        return;
      }
      setVietQrData(result.data);
    });
  };

  const handleAnalyze = (forceRefresh = false) => {
    setError(null);
    startAnalyzeTransition(async () => {
      const result = await analyzeOrgKybAction({ organizationId, forceRefresh });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setBrief(result.data);
    });
  };

  const handleCopyQuestions = async () => {
    if (!brief || brief.verificationQuestions.length === 0) {
      return;
    }
    const text = brief.verificationQuestions
      .map((question, idx) => `${idx + 1}. ${question}`)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable in restricted browser context
    }
  };

  const tier0Flags = kybTier0?.flags ?? [];
  const riskBadge = brief ? getRiskLevelBadgeInfo(brief.riskLevel, locale) : null;
  const itFitBadge = brief ? getItFitBadgeInfo(brief.itIndustryFit, locale) : null;

  return (
    <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {tier0Flags.length > 0 ? (
            tier0Flags.map((flag) => (
              <Badge
                key={flag.code}
                variant={getTier0FlagBadgeVariant(flag.severity)}
                title={flag.detail}
                className="text-[11px]"
              >
                {flag.severity === "critical" || flag.severity === "high" ? (
                  <ShieldAlert className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <AlertTriangle className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                )}
                <span>{flag.label}</span>
              </Badge>
            ))
          ) : (
            <span className="text-xs text-[var(--text-muted)]">
              {t("adminFull.kyb.tier0NoFlags")}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isCheckingVietQr || !taxCode?.trim()}
            title={!taxCode?.trim() ? t("vietqrAdmin.missingTaxCodeHint") : undefined}
            onClick={handleCheckVietQr}
          >
            {isCheckingVietQr ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Building2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>
              {isCheckingVietQr
                ? t("vietqrAdmin.checkingButton")
                : t("vietqrAdmin.crossCheckButton")}
            </span>
          </Button>

          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isAnalyzing}
            onClick={() => handleAnalyze(false)}
            className="border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[#0284C7] hover:border-[#7dd3fc] hover:bg-[#e0f2fe] hover:text-[#0369a1]"
          >
            {isAnalyzing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Bot className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>
              {isAnalyzing ? t("adminAi.orgKybRunning") : t("adminAi.orgKybAction")}
            </span>
          </Button>

          {brief ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={isAnalyzing}
              onClick={() => handleAnalyze(true)}
              title={t("adminFull.kyb.refreshTitle")}
              className="text-xs text-[var(--text-secondary)]"
            >
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("adminFull.common.refresh")}</span>
            </Button>
          ) : null}
        </div>
      </div>

      {vietQrError ? (
        <p
          role="alert"
          className="flex items-start gap-1.5 rounded-md border border-[#fed7aa] bg-[var(--accent-coral-soft)] px-2.5 py-2 text-xs text-[#EA580C]"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>{vietQrError}</span>
        </p>
      ) : null}

      {vietQrData ? (
        <div className="flex flex-col gap-2 rounded-lg border border-[var(--border-strong)] bg-white p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
              <Building2 className="h-3.5 w-3.5 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("vietqrAdmin.cardTitle")}</span>
            </span>
            {vietQrData.status === "found" ? (
              <Badge variant="outline" className="text-[11px]">
                {vietQrData.cached
                  ? t("vietqrAdmin.sourceCached")
                  : t("vietqrAdmin.sourceLive")}
              </Badge>
            ) : null}
          </div>

          {vietQrData.status === "missing_tax_code" ? (
            <p className="text-[var(--text-muted)]">{t("vietqrAdmin.missingTaxCodeHint")}</p>
          ) : vietQrData.status === "not_found" ? (
            <p className="text-[var(--status-warning-text)]">{t("vietqrAdmin.notFoundMessage")}</p>
          ) : vietQrData.status === "unavailable" ? (
            <p className="text-[var(--text-secondary)]">{t("vietqrAdmin.unavailableMessage")}</p>
          ) : vietQrData.business ? (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {vietQrData.nameMatch ? (
                  <div className="flex items-center gap-1.5">
                    <span className="text-[var(--text-muted)]">
                      {t("vietqrAdmin.nameComparisonLabel")}:
                    </span>
                    <Badge variant={getVietQrMatchBadgeVariant(vietQrData.nameMatch)}>
                      {t(`vietqrAdmin.matchBadges.${vietQrData.nameMatch}`)}
                    </Badge>
                  </div>
                ) : null}
                {vietQrData.cityMatch ? (
                  <div className="flex items-center gap-1.5">
                    <span className="text-[var(--text-muted)]">
                      {t("vietqrAdmin.cityComparisonLabel")}:
                    </span>
                    <Badge variant={getVietQrMatchBadgeVariant(vietQrData.cityMatch)}>
                      {t(`vietqrAdmin.matchBadges.${vietQrData.cityMatch}`)}
                    </Badge>
                  </div>
                ) : null}
              </div>

              <dl className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                <div>
                  <dt className="text-[var(--text-muted)]">{t("vietqrAdmin.taxCodeLabel")}</dt>
                  <dd className="font-mono font-medium text-[var(--text-primary)] tabular-nums">
                    {vietQrData.business.taxCode}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-muted)]">{t("vietqrAdmin.legalNameLabel")}</dt>
                  <dd className="font-medium text-[var(--text-primary)]">
                    {vietQrData.business.legalName}
                  </dd>
                </div>
                {vietQrData.business.shortName ? (
                  <div>
                    <dt className="text-[var(--text-muted)]">{t("vietqrAdmin.shortNameLabel")}</dt>
                    <dd className="font-medium text-[var(--text-primary)]">
                      {vietQrData.business.shortName}
                    </dd>
                  </div>
                ) : null}
                {vietQrData.business.statusText ? (
                  <div>
                    <dt className="text-[var(--text-muted)]">{t("vietqrAdmin.statusLabel")}</dt>
                    <dd className="font-medium text-[var(--text-primary)]">
                      {vietQrData.business.statusText}
                    </dd>
                  </div>
                ) : null}
                {vietQrData.business.address ? (
                  <div className="sm:col-span-2">
                    <dt className="text-[var(--text-muted)]">{t("vietqrAdmin.addressLabel")}</dt>
                    <dd className="font-medium text-[var(--text-primary)]">
                      {vietQrData.business.address}
                    </dd>
                  </div>
                ) : null}
              </dl>
            </div>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="flex items-start gap-1.5 rounded-md border border-[#fed7aa] bg-[var(--accent-coral-soft)] px-2.5 py-2 text-xs text-[#EA580C]"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : null}

      {brief ? (
        <div className="flex flex-col gap-2.5 rounded-lg border border-[#bae6fd] bg-white p-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#0369a1]">
              <Bot className="h-3.5 w-3.5 text-[#0284C7]" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("adminFull.kyb.aiSummaryTitle")}</span>
            </span>
            {riskBadge ? <Badge variant={riskBadge.variant}>{riskBadge.label}</Badge> : null}
            {itFitBadge ? <Badge variant={itFitBadge.variant}>{itFitBadge.label}</Badge> : null}
            <Badge variant="sky">{getSourceBadgeLabel(brief.source, t)}</Badge>
          </div>

          {brief.promptInjectionSuspected ? (
            <div
              role="alert"
              className="flex items-start gap-1.5 rounded-md border border-[#fed7aa] bg-[var(--accent-coral-soft)] px-2.5 py-2 font-medium text-[#EA580C]"
            >
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("adminAi.promptInjectionWarning")}</span>
            </div>
          ) : null}

          <p className="leading-relaxed text-[var(--text-primary)]">{brief.summary}</p>

          {brief.impersonationMatches.length > 0 ? (
            <div className="flex flex-col gap-1 rounded-md border border-[#fed7aa] bg-[var(--accent-coral-soft)]/70 px-2.5 py-2 text-[#9a3412]">
              <span className="font-semibold text-[#EA580C]">
                {t("adminFull.kyb.impersonationWarning")}
              </span>
              <ul className="list-disc space-y-0.5 pl-4">
                {brief.impersonationMatches.map((match) => (
                  <li key={match.organizationId}>
                    <span className="font-medium">{match.name}</span>{" "}
                    <span className="font-mono text-[11px]">/{match.slug}</span>{" "}
                    <span className="tabular-nums">
                      {t("adminFull.kyb.similarityPercent", {
                        percent: Math.round(match.similarity * 100),
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {brief.inconsistencies.length > 0 ? (
            <div className="flex flex-col gap-1">
              <span className="font-semibold text-[var(--text-secondary)]">
                {t("adminFull.kyb.inconsistenciesTitle")}
              </span>
              <ul className="list-disc space-y-0.5 pl-4 text-[var(--text-primary)]">
                {brief.inconsistencies.map((item, idx) => (
                  <li key={`${idx}-${item}`}>{item}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {brief.verificationQuestions.length > 0 ? (
            <div className="flex flex-col gap-1.5 rounded-md border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[var(--text-secondary)]">
                  {t("adminFull.kyb.verificationQuestionsTitle")}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleCopyQuestions}
                  className="h-7 px-2 text-[11px]"
                >
                  {copied ? (
                    <Check className="h-3 w-3 text-[var(--status-success)]" strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <Copy className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                  )}
                  <span>
                    {copied ? t("adminFull.kyb.copied") : t("adminFull.kyb.copyQuestions")}
                  </span>
                </Button>
              </div>
              <ol className="list-decimal space-y-1 pl-4 text-[var(--text-primary)]">
                {brief.verificationQuestions.map((question, idx) => (
                  <li key={`${idx}-${question}`}>{question}</li>
                ))}
              </ol>
            </div>
          ) : null}

          <p className="text-[11px] text-[var(--text-muted)]">
            {t("adminFull.kyb.disclaimer")}
          </p>
        </div>
      ) : null}
    </div>
  );
}
