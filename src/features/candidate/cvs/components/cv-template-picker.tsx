"use client";

import * as React from "react";
import { Check, LayoutTemplate } from "lucide-react";
import { useT } from "@/components/i18n/locale-provider";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CV_TEMPLATE_CATALOG } from "@/features/candidate/cvs/builder-model";
import type { CvTemplateId } from "@/lib/constants";
import { cn } from "@/lib/utils";

export interface CvTemplatePickerProps {
  value: CvTemplateId;
  onChange: (templateId: CvTemplateId) => void;
}

function TemplateWireframe({ templateId }: { templateId: CvTemplateId }) {
  if (templateId === "classic_jake") {
    return (
      <div
        aria-hidden="true"
        className="flex h-20 w-full flex-col justify-between rounded-md border border-[var(--border-default)] bg-white p-2.5"
      >
        <div className="flex flex-col items-center gap-1">
          <div className="h-2 w-16 rounded-sm bg-[#18181b]" />
          <div className="h-1 w-24 rounded-sm bg-[#a1a1aa]" />
        </div>
        <div className="space-y-1.5">
          <div className="h-px w-full bg-[#18181b]" />
          <div className="h-1 w-4/5 rounded-sm bg-[#d4d4d8]" />
          <div className="h-1 w-3/5 rounded-sm bg-[#e4e4e7]" />
        </div>
        <div className="space-y-1">
          <div className="h-px w-full bg-[#18181b]" />
          <div className="h-1 w-5/6 rounded-sm bg-[#d4d4d8]" />
        </div>
      </div>
    );
  }

  if (templateId === "modern_tech") {
    return (
      <div
        aria-hidden="true"
        className="flex h-20 w-full flex-col justify-between rounded-md border border-[var(--border-default)] bg-white p-2.5"
      >
        <div className="border-l-[3px] border-[#059669] pl-2">
          <div className="h-2 w-16 rounded-sm bg-[#09090b]" />
          <div className="mt-1 h-1 w-20 rounded-sm bg-[#059669]/70" />
        </div>
        <div className="space-y-1">
          <div className="h-1.5 w-12 rounded-sm bg-[#059669]" />
          <div className="h-1 w-full rounded-sm bg-[#e4e4e7]" />
          <div className="h-1 w-4/5 rounded-sm bg-[#d4d4d8]" />
        </div>
        <div className="flex gap-1">
          <div className="h-1.5 w-8 rounded-full bg-[#d1fae5]" />
          <div className="h-1.5 w-10 rounded-full bg-[#d1fae5]" />
          <div className="h-1.5 w-7 rounded-full bg-[#d1fae5]" />
        </div>
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className="flex h-20 w-full flex-col justify-between rounded-md border border-[var(--border-default)] bg-white p-2"
    >
      <div className="border-t-2 border-[#0284c7] pt-1">
        <div className="flex items-center justify-between gap-2">
          <div className="h-1.5 w-14 rounded-sm bg-[#09090b]" />
          <div className="h-1 w-10 rounded-sm bg-[#71717a]" />
        </div>
        <div className="mt-1 h-1 w-24 rounded-sm bg-[#0284c7]/70" />
      </div>
      <div className="space-y-1">
        <div className="h-1 w-10 rounded-sm bg-[#0284c7]" />
        <div className="h-1 w-full rounded-sm bg-[#d4d4d8]" />
        <div className="h-1 w-11/12 rounded-sm bg-[#e4e4e7]" />
        <div className="h-1 w-4/5 rounded-sm bg-[#d4d4d8]" />
      </div>
      <div className="space-y-1">
        <div className="h-1 w-10 rounded-sm bg-[#0284c7]" />
        <div className="h-1 w-5/6 rounded-sm bg-[#e4e4e7]" />
      </div>
    </div>
  );
}

export function CvTemplatePicker({ value, onChange }: CvTemplatePickerProps) {
  const t = useT();
  function handleKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key !== "ArrowRight" && event.key !== "ArrowDown" && event.key !== "ArrowLeft" && event.key !== "ArrowUp") {
      return;
    }
    event.preventDefault();
    const direction = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
    const nextIndex = (index + direction + CV_TEMPLATE_CATALOG.length) % CV_TEMPLATE_CATALOG.length;
    const nextTemplate = CV_TEMPLATE_CATALOG[nextIndex];
    if (nextTemplate) {
      onChange(nextTemplate.id);
    }
  }

  return (
    <Card className="shadow-[var(--shadow-crisp)]">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <LayoutTemplate
            className="h-4 w-4 text-[var(--accent-primary)]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>{t("cvBuilder.templatePickerTitle")}</span>
        </CardTitle>
        <CardDescription className="text-xs leading-relaxed">
          {t("cvBuilder.templatePickerSubtitle")}
        </CardDescription>
      </CardHeader>

      <CardContent>
        <div
          role="radiogroup"
          aria-label={t("cvBuilder.templatePickerTitle")}
          className="grid grid-cols-1 gap-3 sm:grid-cols-3"
        >
          {CV_TEMPLATE_CATALOG.map((meta, index) => {
            const isSelected = value === meta.id;
            return (
              <button
                key={meta.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                data-testid={`cv-template-option-${meta.id}`}
                onClick={() => onChange(meta.id)}
                onKeyDown={(event) => handleKeyDown(event, index)}
                className={cn(
                  "group flex flex-col gap-2.5 rounded-xl border p-3 text-left transition-[border-color,background-color,box-shadow] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]",
                  isSelected
                    ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]/35 ring-1 ring-[var(--accent-primary)]/20"
                    : "border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]/50"
                )}
              >
                <TemplateWireframe templateId={meta.id} />

                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-semibold text-[var(--text-primary)]">
                    {t(meta.nameKey)}
                  </span>
                  <span
                    className={cn(
                      "mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
                      isSelected
                        ? "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white"
                        : "border-[var(--border-strong)] bg-white"
                    )}
                    aria-hidden="true"
                  >
                    {isSelected ? <Check className="h-3 w-3" strokeWidth={2.5} /> : null}
                  </span>
                </div>

                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  {t(meta.subtitleKey)}
                </p>

                <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                  {t(meta.bestForKey)}
                </p>

                <div className="mt-auto pt-1">
                  <span className="inline-flex items-center rounded-md border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[var(--text-secondary)]">
                    {t("cvBuilder.templateLinesHint", { lines: meta.linesPerPage })}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
