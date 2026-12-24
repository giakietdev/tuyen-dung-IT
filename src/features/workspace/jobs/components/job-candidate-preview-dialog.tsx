"use client";

import * as React from "react";
import {
  AlertTriangle,
  BadgeCheck,
  Briefcase,
  Calculator,
  CheckCircle2,
  Eye,
  MapPin,
  Users,
} from "lucide-react";
import { CompanyLogo } from "@/components/companies/company-logo";
import { useI18n } from "@/components/i18n/locale-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type {
  JobLevel,
  SalaryCurrency,
  SalaryType,
  ScreeningAnswerType,
  WorkingForm,
} from "@/db/schema/jobs";
import {
  formatSalaryDisplay,
  grossToNet2026,
  netToGross2026,
} from "@/features/salary/calculator-2026";
import { plainTextToSafeHtml } from "@/features/workspace/components/rich-text-toolbar-textarea";
import { DEFAULT_USD_TO_VND_RATE } from "@/lib/constants";
import type { MessageKey } from "@/lib/i18n";
import { formatCityLabel, getLocationBySlug } from "@/lib/locations";

const PREVIEW_ALLOWED_TAGS = new Set([
  "p",
  "br",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "ul",
  "ol",
  "li",
  "h2",
  "h3",
  "h4",
  "blockquote",
  "code",
  "pre",
  "a",
]);

const SAFE_PREVIEW_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

const LEVEL_LABEL_KEYS: Record<JobLevel, MessageKey> = {
  intern: "jobs.levels.intern",
  fresher: "jobs.levels.fresher",
  junior: "jobs.levels.junior",
  middle: "jobs.levels.middle",
  senior: "jobs.levels.senior",
  lead: "jobs.levels.lead",
  manager: "jobs.levels.manager",
};

const WORKING_FORM_LABEL_KEYS: Record<WorkingForm, MessageKey> = {
  onsite: "jobs.workingForms.onsite",
  hybrid: "jobs.workingForms.hybrid",
  remote: "jobs.workingForms.remote",
};

export interface JobCandidatePreviewModel {
  title: string;
  level: JobLevel;
  workingForm: WorkingForm;
  citySlug: string;
  address?: string | null;
  headcount: number;
  salaryCurrency: SalaryCurrency;
  salaryType: SalaryType;
  salaryMin: number | null;
  salaryMax: number | null;
  isNegotiable: boolean;
  descriptionHtml: string;
  benefits: readonly string[];
  mustHaveSkillNames: readonly string[];
  niceToHaveSkillNames: readonly string[];
  screeningQuestions: ReadonlyArray<{
    questionText: string;
    answerType: ScreeningAnswerType;
    options?: readonly string[] | null;
    isRequired: boolean;
    isKnockout: boolean;
  }>;
  organization: {
    name: string;
    slug: string;
    logoUrl?: string | null;
    hasVerifiedDomain?: boolean;
  };
}

export interface JobCandidatePreviewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  preview: JobCandidatePreviewModel | null;
  loading?: boolean;
  errorMessage?: string | null;
  usdToVndRate?: number;
}

function buildSanitizedDomNode(sourceNode: Node, targetDoc: Document): Node | null {
  if (sourceNode.nodeType === Node.TEXT_NODE) {
    return targetDoc.createTextNode(sourceNode.textContent ?? "");
  }
  if (sourceNode.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }

  const el = sourceNode as HTMLElement;
  const tag = el.tagName.toLowerCase();
  if (!PREVIEW_ALLOWED_TAGS.has(tag)) {
    return null;
  }

  const cleanEl = targetDoc.createElement(tag);
  if (tag === "a") {
    const rawHref = el.getAttribute("href")?.trim() ?? "";
    try {
      const parsed = new URL(rawHref, "https://vnitjobs.me");
      if (SAFE_PREVIEW_PROTOCOLS.has(parsed.protocol)) {
        cleanEl.setAttribute("href", rawHref);
        cleanEl.setAttribute("rel", "noopener noreferrer nofollow");
        cleanEl.setAttribute("target", "_blank");
      }
    } catch {
      // Omit invalid URLs
    }
  }

  for (const child of Array.from(el.childNodes)) {
    const cleanChild = buildSanitizedDomNode(child, targetDoc);
    if (cleanChild) {
      cleanEl.appendChild(cleanChild);
    }
  }

  return cleanEl;
}

function SanitizedRichHtmlView({ html, emptyText }: { html: string; emptyText: string }) {
  const containerRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) {
      return;
    }

    const safeHtml = plainTextToSafeHtml(html);
    el.replaceChildren();
    if (!safeHtml) {
      return;
    }

    const parser = new DOMParser();
    const parsedDoc = parser.parseFromString(safeHtml, "text/html");
    const fragment = document.createDocumentFragment();
    for (const node of Array.from(parsedDoc.body.childNodes)) {
      const clean = buildSanitizedDomNode(node, document);
      if (clean) {
        fragment.appendChild(clean);
      }
    }
    el.appendChild(fragment);
  }, [html]);

  if (!html.trim()) {
    return <p className="text-sm italic text-[var(--text-muted)]">{emptyText}</p>;
  }

  return (
    <div
      ref={containerRef}
      className="prose prose-sm max-w-none text-sm leading-relaxed text-[var(--text-secondary)] [&_h2]:mt-4 [&_h2]:mb-2 [&_h2]:text-base [&_h2]:font-semibold [&_h2]:text-[var(--text-primary)] [&_h3]:mt-3 [&_h3]:mb-1.5 [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:text-[var(--text-primary)] [&_li]:my-1 [&_p]:my-2 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5"
    />
  );
}

export function JobCandidatePreviewDialog({
  open,
  onOpenChange,
  preview,
  loading = false,
  errorMessage = null,
  usdToVndRate = DEFAULT_USD_TO_VND_RATE,
}: JobCandidatePreviewDialogProps) {
  const { t, locale, intlLocale } = useI18n();
  const numberFormatter = React.useMemo(() => new Intl.NumberFormat(intlLocale), [intlLocale]);

  const salaryDisplay = React.useMemo(() => {
    if (!preview) {
      return null;
    }
    return formatSalaryDisplay(
      {
        salaryCurrency: preview.salaryCurrency,
        salaryType: preview.salaryType,
        salaryMin: preview.salaryMin,
        salaryMax: preview.salaryMax,
        isNegotiable: preview.isNegotiable,
      },
      locale
    );
  }, [preview, locale]);

  const salary2026Estimate = React.useMemo(() => {
    if (!preview || preview.isNegotiable || (preview.salaryMin == null && preview.salaryMax == null)) {
      return null;
    }
    const region = getLocationBySlug(preview.citySlug)?.region ?? 1;
    const toVnd = (amount: number) =>
      preview.salaryCurrency === "USD" ? Math.round(amount * usdToVndRate) : amount;
    const convert = (vnd: number) =>
      preview.salaryType === "gross"
        ? grossToNet2026({ grossVnd: vnd, dependents: 0, region }).netVnd
        : netToGross2026({ netVnd: vnd, dependents: 0, region }).grossVnd;

    const minVal = preview.salaryMin != null ? convert(toVnd(preview.salaryMin)) : null;
    const maxVal = preview.salaryMax != null ? convert(toVnd(preview.salaryMax)) : null;

    return {
      isGrossToNet: preview.salaryType === "gross",
      minVal,
      maxVal,
    };
  }, [preview, usdToVndRate]);

  const formatVnd = (amount: number) => `${numberFormatter.format(Math.round(amount))} ₫`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[90dvh] max-w-3xl flex-col overflow-hidden overscroll-contain p-0"
        data-testid="job-candidate-preview-dialog"
      >
        <DialogHeader className="shrink-0 border-b border-[var(--border-default)] px-6 py-4">
          <DialogTitle className="flex items-center gap-2">
            <Eye className="h-4 w-4 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("jobQuality.previewDialogTitle")}</span>
          </DialogTitle>
          <DialogDescription className="sr-only">
            {t("jobQuality.previewDraftBanner")}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-6 py-4">
          <div
            role="status"
            className="flex items-center gap-2 rounded-lg border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--status-warning-text)]"
          >
            <Eye className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("jobQuality.previewDraftBanner")}</span>
          </div>

          {loading ? (
            <div className="py-12 text-center text-sm text-[var(--text-muted)]">
              {t("jobQuality.previewLoading")}
            </div>
          ) : errorMessage ? (
            <div
              role="alert"
              className="rounded-lg border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] p-4 text-sm text-[var(--status-danger-text)]"
            >
              {errorMessage}
            </div>
          ) : preview ? (
            <>
              <div className="flex flex-col gap-4 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
                <div className="flex items-start gap-3.5">
                  <CompanyLogo
                    name={preview.organization.name}
                    slug={preview.organization.slug}
                    logoUrl={preview.organization.logoUrl}
                    size="lg"
                  />
                  <div className="min-w-0 flex-1">
                    <h3 className="font-display text-lg font-bold tracking-[-0.01em] text-[var(--text-primary)]">
                      {preview.title || "—"}
                    </h3>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-[var(--text-secondary)]">
                      <span className="font-medium">{preview.organization.name}</span>
                      {preview.organization.hasVerifiedDomain ? (
                        <Badge variant="sky" className="gap-1">
                          <BadgeCheck className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          <span>Verified Domain</span>
                        </Badge>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <Badge variant="outline" className="gap-1">
                    <Briefcase className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                    <span>{t(LEVEL_LABEL_KEYS[preview.level])}</span>
                  </Badge>
                  <Badge variant="outline">{t(WORKING_FORM_LABEL_KEYS[preview.workingForm])}</Badge>
                  <Badge variant="outline" className="gap-1">
                    <MapPin className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                    <span>{formatCityLabel(preview.citySlug, locale)}</span>
                  </Badge>
                  <Badge variant="outline" className="gap-1 tabular-nums">
                    <Users className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                    <span>{t("jobQuality.previewHeadcount", { count: preview.headcount })}</span>
                  </Badge>
                </div>

                {preview.address ? (
                  <p className="text-xs text-[var(--text-muted)]">{preview.address}</p>
                ) : null}

                <div className="rounded-lg border border-[var(--accent-primary)]/25 bg-[var(--accent-primary-soft)]/50 p-3.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-base font-bold text-[var(--accent-primary)] tabular-nums">
                      {preview.isNegotiable
                        ? t("jobQuality.previewSalaryNegotiable")
                        : salaryDisplay?.primaryText}
                    </span>
                    {salaryDisplay?.typeLabel ? (
                      <span className="text-xs font-medium text-[var(--text-secondary)]">
                        {salaryDisplay.typeLabel}
                      </span>
                    ) : null}
                  </div>
                  {salary2026Estimate ? (
                    <p className="mt-1.5 flex items-center gap-1.5 text-xs text-[var(--text-secondary)] tabular-nums">
                      <Calculator className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
                      <span>
                        {salary2026Estimate.isGrossToNet ? "Net 2026 ≈ " : "Gross 2026 ≈ "}
                        {salary2026Estimate.minVal != null ? formatVnd(salary2026Estimate.minVal) : "—"}
                        {salary2026Estimate.maxVal != null
                          ? ` – ${formatVnd(salary2026Estimate.maxVal)}`
                          : ""}
                      </span>
                    </p>
                  ) : null}
                </div>
              </div>

              {preview.mustHaveSkillNames.length > 0 || preview.niceToHaveSkillNames.length > 0 ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  {preview.mustHaveSkillNames.length > 0 ? (
                    <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
                      <h4 className="text-xs font-semibold text-[var(--text-primary)]">
                        {t("jobQuality.previewMustHaveTitle")}
                      </h4>
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {preview.mustHaveSkillNames.map((name) => (
                          <Badge key={name} variant="default">
                            {name}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {preview.niceToHaveSkillNames.length > 0 ? (
                    <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
                      <h4 className="text-xs font-semibold text-[var(--text-primary)]">
                        {t("jobQuality.previewNiceToHaveTitle")}
                      </h4>
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {preview.niceToHaveSkillNames.map((name) => (
                          <Badge key={name} variant="secondary">
                            {name}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
                <h4 className="mb-3 text-sm font-semibold text-[var(--text-primary)]">
                  {t("jobs.descriptionTitle")}
                </h4>
                <SanitizedRichHtmlView
                  html={preview.descriptionHtml}
                  emptyText={t("jobQuality.previewNoDescription")}
                />
              </div>

              {preview.benefits.length > 0 ? (
                <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
                  <h4 className="mb-2.5 text-sm font-semibold text-[var(--text-primary)]">
                    {t("jobQuality.previewBenefitsTitle")}
                  </h4>
                  <ul className="flex flex-col gap-2 text-sm text-[var(--text-secondary)]">
                    {preview.benefits.map((benefit, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <CheckCircle2
                          className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-primary)]"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>{benefit}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {preview.screeningQuestions.length > 0 ? (
                <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
                  <h4 className="mb-3 text-sm font-semibold text-[var(--text-primary)]">
                    {t("jobQuality.previewScreeningTitle")}
                  </h4>
                  <ol className="flex flex-col gap-2.5">
                    {preview.screeningQuestions.map((q, idx) => (
                      <li
                        key={idx}
                        className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-3 text-sm"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-[var(--text-primary)]">
                            {idx + 1}. {q.questionText}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {q.isRequired ? (
                              <Badge variant="outline">{t("jobQuality.previewRequiredBadge")}</Badge>
                            ) : null}
                            {q.isKnockout ? (
                              <Badge variant="danger" className="gap-1">
                                <AlertTriangle className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                                <span>{t("jobQuality.previewKnockoutBadge")}</span>
                              </Badge>
                            ) : null}
                          </div>
                        </div>
                        {q.answerType === "single_choice" && q.options && q.options.length > 0 ? (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {q.options.map((opt) => (
                              <span
                                key={opt}
                                className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs text-[var(--text-secondary)]"
                              >
                                {opt}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </li>
                    ))}
                  </ol>
                </div>
              ) : null}
            </>
          ) : null}
        </div>

        <DialogFooter className="shrink-0 border-t border-[var(--border-default)] px-6 py-3">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("jobQuality.previewCloseButton")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
