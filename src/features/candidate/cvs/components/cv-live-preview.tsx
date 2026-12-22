"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, ChevronDown, ChevronUp, FileCheck2 } from "lucide-react";
import { useT } from "@/components/i18n/locale-provider";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type {
  AtsPageFitStatus,
  AtsReadabilityReport,
  CvDocumentModel,
} from "@/features/candidate/cvs/builder-types";
import type { CvTemplateId } from "@/lib/constants";
import { cn } from "@/lib/utils";

export interface CvLivePreviewProps {
  model: CvDocumentModel;
  atsReport: AtsReadabilityReport;
}

function getPageFitVariant(status: AtsPageFitStatus): "success" | "warning" | "danger" {
  if (status === "ideal_1_page") {
    return "success";
  }
  if (status === "tight_1_page") {
    return "warning";
  }
  return "danger";
}

function getTemplateStyles(templateId: CvTemplateId) {
  if (templateId === "classic_jake") {
    return {
      paperPadding: "p-6 sm:p-8",
      sectionSpacing: "space-y-3.5",
      sectionHeading:
        "border-b border-[#18181b] pb-0.5 text-[11px] font-bold uppercase tracking-[0.06em] text-[#18181b]",
      bodyText: "text-[11px] leading-[1.45] text-[#27272a]",
      itemTitle: "text-[11.5px] font-bold text-[#09090b]",
      itemSub: "text-[10.5px] font-medium text-[#52525b]",
      techAccent: "text-[10.5px] font-medium text-[#3f3f46]",
    };
  }

  if (templateId === "compact_senior") {
    return {
      paperPadding: "p-5 sm:p-6",
      sectionSpacing: "space-y-2.5",
      sectionHeading:
        "border-b border-[#bae6fd] pb-0.5 text-[10.5px] font-bold uppercase tracking-[0.05em] text-[#0284c7]",
      bodyText: "text-[10.5px] leading-[1.38] text-[#27272a]",
      itemTitle: "text-[11px] font-bold text-[#09090b]",
      itemSub: "text-[10px] font-medium text-[#52525b]",
      techAccent: "text-[10px] font-medium text-[#0284c7]",
    };
  }

  return {
    paperPadding: "p-6 sm:p-8",
    sectionSpacing: "space-y-3.5",
    sectionHeading:
      "border-b border-[#e4e4e7] pb-1 text-[11px] font-bold uppercase tracking-[0.06em] text-[#059669]",
    bodyText: "text-[11px] leading-[1.48] text-[#27272a]",
    itemTitle: "text-[11.5px] font-bold text-[#09090b]",
    itemSub: "text-[10.5px] font-medium text-[#52525b]",
    techAccent: "text-[10.5px] font-medium text-[#059669]",
  };
}

function MultilineText({ text, className }: { text: string; className: string }) {
  const lines = text.split("\n");
  return (
    <div className="space-y-0.5">
      {lines.map((line, index) => (
        <p key={index} className={cn("break-words", className)}>
          {line}
        </p>
      ))}
    </div>
  );
}

function PaperHeader({ model }: { model: CvDocumentModel }) {
  const { pdfInput, templateId } = model;
  const contactParts = [pdfInput.email, pdfInput.phone, pdfInput.location].filter(Boolean);
  const linkParts = [pdfInput.githubUrl, pdfInput.linkedinUrl, pdfInput.portfolioUrl].filter(Boolean);

  if (templateId === "classic_jake") {
    return (
      <header className="border-b border-[#18181b] pb-3 text-center">
        <h2 className="break-words text-lg font-bold tracking-[-0.01em] text-[#09090b] sm:text-xl">
          {pdfInput.fullName}
        </h2>
        {pdfInput.headline ? (
          <p className="mt-0.5 break-words text-xs font-medium text-[#3f3f46]">
            {pdfInput.headline}
          </p>
        ) : null}
        {contactParts.length > 0 ? (
          <p className="mt-1 break-words text-[10.5px] text-[#52525b]">
            {contactParts.join("  |  ")}
          </p>
        ) : null}
        {linkParts.length > 0 ? (
          <p className="mt-0.5 break-all text-[10px] text-[#52525b]">
            {linkParts.join("  |  ")}
          </p>
        ) : null}
      </header>
    );
  }

  if (templateId === "compact_senior") {
    return (
      <header className="border-t-[3px] border-[#0284c7] pt-2.5 pb-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <div className="min-w-0">
            <h2 className="break-words text-base font-bold tracking-[-0.01em] text-[#09090b] sm:text-lg">
              {pdfInput.fullName}
            </h2>
            {pdfInput.headline ? (
              <p className="break-words text-[11px] font-semibold text-[#0284c7]">
                {pdfInput.headline}
              </p>
            ) : null}
          </div>
          {contactParts.length > 0 ? (
            <p className="break-words text-right text-[10px] text-[#52525b]">
              {contactParts.join(" · ")}
            </p>
          ) : null}
        </div>
        {linkParts.length > 0 ? (
          <p className="mt-1 break-all border-t border-[#e4e4e7] pt-1 text-[9.5px] text-[#52525b]">
            {linkParts.join("  |  ")}
          </p>
        ) : null}
      </header>
    );
  }

  return (
    <header className="border-l-[3px] border-[#059669] pl-3.5">
      <h2 className="break-words text-lg font-bold tracking-[-0.01em] text-[#09090b] sm:text-xl">
        {pdfInput.fullName}
      </h2>
      {pdfInput.headline ? (
        <p className="mt-0.5 break-words text-xs font-semibold text-[#059669]">
          {pdfInput.headline}
        </p>
      ) : null}
      {contactParts.length > 0 ? (
        <p className="mt-1.5 break-words text-[10.5px] text-[#52525b]">
          {contactParts.join("  |  ")}
        </p>
      ) : null}
      {linkParts.length > 0 ? (
        <p className="mt-0.5 break-all text-[10px] text-[#52525b]">
          {linkParts.join("  |  ")}
        </p>
      ) : null}
    </header>
  );
}

export function CvLivePreview({ model, atsReport }: CvLivePreviewProps) {
  const t = useT();
  const [checksOpen, setChecksOpen] = React.useState(true);
  const styles = getTemplateStyles(model.templateId);
  const { pdfInput } = model;

  const hasAnySection =
    Boolean(pdfInput.summary) ||
    (pdfInput.skills?.length ?? 0) > 0 ||
    (pdfInput.workExperience?.length ?? 0) > 0 ||
    (pdfInput.projects?.length ?? 0) > 0 ||
    (pdfInput.education?.length ?? 0) > 0 ||
    (pdfInput.certificates?.length ?? 0) > 0 ||
    (pdfInput.languages?.length ?? 0) > 0;

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {/* ATS & Page Fit Status Bar */}
      <Card className="shadow-[var(--shadow-crisp)]">
        <CardContent className="flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
                <FileCheck2
                  className="h-4 w-4 shrink-0 text-[var(--accent-primary)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>{t("cvBuilder.preview.title")}</span>
              </div>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                {t("cvBuilder.preview.subtitle")}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Badge
                variant={atsReport.passedCount >= 4 ? "success" : "sky"}
                className="tabular-nums"
                data-testid="cv-ats-score-badge"
              >
                {t("cvBuilder.ats.scoreLabel", {
                  passed: atsReport.passedCount,
                  total: atsReport.totalCount,
                })}
              </Badge>
              <Badge
                variant={getPageFitVariant(atsReport.pageFitStatus)}
                data-testid="cv-page-fit-badge"
              >
                {t(`cvBuilder.ats.status.${atsReport.pageFitStatus}`)}
              </Badge>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-2.5 text-xs text-[var(--text-secondary)]">
            <span className="tabular-nums">
              {t("cvBuilder.ats.pageEstimate", {
                pages: atsReport.estimatedPages,
                fill: atsReport.fillPercent,
              })}
            </span>
            <button
              type="button"
              onClick={() => setChecksOpen((prev) => !prev)}
              aria-expanded={checksOpen}
              className="inline-flex cursor-pointer items-center gap-1 font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)]"
            >
              <span>{t("cvBuilder.ats.title")}</span>
              {checksOpen ? (
                <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              )}
            </button>
          </div>

          {checksOpen ? (
            <ul className="grid gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3">
              {atsReport.checks.map((check) => (
                <li key={check.key} className="flex items-start gap-2 text-xs">
                  {check.passed ? (
                    <CheckCircle2
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                  ) : (
                    <AlertCircle
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-coral)]"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p
                      className={cn(
                        "font-medium",
                        check.passed
                          ? "text-[var(--text-primary)]"
                          : "text-[var(--text-secondary)]"
                      )}
                    >
                      {t(check.labelKey)}
                    </p>
                    {!check.passed ? (
                      <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
                        {t(check.hintKey)}
                      </p>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </CardContent>
      </Card>

      {/* Fluid A4 Paper Sheet */}
      <div
        data-testid="cv-live-preview-sheet"
        data-template={model.templateId}
        className={cn(
          "aspect-[210/297] w-full min-w-0 overflow-hidden rounded-lg border border-[var(--border-default)] bg-white shadow-[0_6px_24px_rgba(9,9,11,0.08)]",
          styles.paperPadding
        )}
      >
        <div className={cn("flex min-w-0 flex-col", styles.sectionSpacing)}>
          <PaperHeader model={model} />

          {!hasAnySection ? (
            <p className="py-8 text-center text-xs text-[#71717a]">
              {t("cvBuilder.preview.emptyState")}
            </p>
          ) : null}

          {pdfInput.summary ? (
            <section className="min-w-0 space-y-1">
              <h3 className={styles.sectionHeading}>{t("cvBuilder.editor.sections.summary")}</h3>
              <MultilineText text={pdfInput.summary} className={styles.bodyText} />
            </section>
          ) : null}

          {pdfInput.skills && pdfInput.skills.length > 0 ? (
            <section className="min-w-0 space-y-1">
              <h3 className={styles.sectionHeading}>{t("cvBuilder.editor.sections.skills")}</h3>
              <p className={cn("break-words", styles.bodyText)}>{pdfInput.skills.join(", ")}</p>
            </section>
          ) : null}

          {pdfInput.workExperience && pdfInput.workExperience.length > 0 ? (
            <section className="min-w-0 space-y-2">
              <h3 className={styles.sectionHeading}>
                {t("cvBuilder.editor.sections.workExperience")}
              </h3>
              <div className="space-y-2">
                {pdfInput.workExperience.map((work, idx) => (
                  <div key={`${work.company}-${idx}`} className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                      <p className={cn("break-words", styles.itemTitle)}>
                        {work.role} — {work.company}
                      </p>
                      {work.period ? (
                        <span className={cn("shrink-0 tabular-nums", styles.itemSub)}>
                          {work.period}
                        </span>
                      ) : null}
                    </div>
                    {work.summary ? (
                      <MultilineText text={work.summary} className={styles.bodyText} />
                    ) : null}
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {pdfInput.projects && pdfInput.projects.length > 0 ? (
            <section className="min-w-0 space-y-2">
              <h3 className={styles.sectionHeading}>{t("cvBuilder.editor.sections.projects")}</h3>
              <div className="space-y-2">
                {pdfInput.projects.map((proj, idx) => (
                  <div key={`${proj.name}-${idx}`} className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                      <p className={cn("break-words", styles.itemTitle)}>
                        {proj.role ? `${proj.name} (${proj.role})` : proj.name}
                      </p>
                      {proj.url ? (
                        <span className="max-w-full truncate font-mono text-[9.5px] text-[#52525b]">
                          {proj.url}
                        </span>
                      ) : null}
                    </div>
                    {proj.techStack ? (
                      <p className={cn("break-words", styles.techAccent)}>
                        {t("cvBuilder.editor.fields.projectTechStack")}: {proj.techStack}
                      </p>
                    ) : null}
                    {proj.summary ? (
                      <MultilineText text={proj.summary} className={styles.bodyText} />
                    ) : null}
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {pdfInput.education && pdfInput.education.length > 0 ? (
            <section className="min-w-0 space-y-1.5">
              <h3 className={styles.sectionHeading}>{t("cvBuilder.editor.sections.education")}</h3>
              <ul className="space-y-1">
                {pdfInput.education.map((edu, idx) => {
                  const parts = [edu.school, edu.degree, edu.period].filter(Boolean);
                  return (
                    <li key={`${edu.school}-${idx}`} className={cn("break-words", styles.bodyText)}>
                      • {parts.join(" — ")}
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          {pdfInput.certificates && pdfInput.certificates.length > 0 ? (
            <section className="min-w-0 space-y-1">
              <h3 className={styles.sectionHeading}>
                {t("cvBuilder.editor.sections.certificates")}
              </h3>
              <ul className="space-y-0.5">
                {pdfInput.certificates.map((cert, idx) => (
                  <li key={`${cert}-${idx}`} className={cn("break-words", styles.bodyText)}>
                    • {cert}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {pdfInput.languages && pdfInput.languages.length > 0 ? (
            <section className="min-w-0 space-y-1">
              <h3 className={styles.sectionHeading}>{t("cvBuilder.editor.sections.languages")}</h3>
              <p className={cn("break-words", styles.bodyText)}>
                {pdfInput.languages.join(" · ")}
              </p>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
