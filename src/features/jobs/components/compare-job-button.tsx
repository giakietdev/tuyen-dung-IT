"use client";

import * as React from "react";
import { Check, Scale } from "lucide-react";
import { useT } from "@/components/i18n/locale-provider";
import {
  useJobCompare,
  type CompareJobPreview,
} from "@/features/jobs/components/job-compare-context";
import { cn } from "@/lib/utils";

export interface CompareJobButtonProps {
  job: CompareJobPreview;
  variant?: "compact" | "full";
  className?: string;
}

export function CompareJobButton({
  job,
  variant = "compact",
  className,
}: CompareJobButtonProps) {
  const t = useT();
  const { isSelected, toggleJob } = useJobCompare();
  const selected = isSelected(job.id);

  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    toggleJob(job);
  };

  if (variant === "full") {
    return (
      <button
        type="button"
        aria-pressed={selected}
        onClick={handleClick}
        className={cn(
          "inline-flex min-h-[40px] w-full cursor-pointer items-center justify-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]",
          selected
            ? "border-[#7dd3fc] bg-[var(--accent-sky-soft)] text-[var(--accent-sky-text)]"
            : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]",
          className
        )}
      >
        {selected ? (
          <Check className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden="true" />
        ) : (
          <Scale className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        )}
        <span>{selected ? t("compare.addedAction") : t("compare.addAction")}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={handleClick}
      className={cn(
        "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]",
        selected
          ? "border-[#7dd3fc] bg-[var(--accent-sky-soft)] text-[var(--accent-sky-text)]"
          : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]",
        className
      )}
    >
      {selected ? (
        <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
      ) : (
        <Scale className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      )}
      <span>{selected ? t("compare.addedAction") : t("compare.addAction")}</span>
    </button>
  );
}
