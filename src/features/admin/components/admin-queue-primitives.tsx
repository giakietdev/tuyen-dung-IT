"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Info,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { useT } from "@/components/i18n/locale-provider";
import { cn } from "@/lib/utils";

const INTERACTIVE_ROW_SELECTOR =
  "a, button, input, select, textarea, summary, label, [data-row-interactive='true']";

const FORM_CONTROL_SELECTOR = "input, textarea, select, [contenteditable]";

export const ADMIN_FILTER_SELECT_CLASS =
  "flex h-9 w-full items-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm leading-normal text-[var(--text-primary)] transition-colors duration-150 hover:border-[var(--border-strong)] focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20 sm:w-56";

export function isInteractiveRowTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }
  return Boolean(target.closest(INTERACTIVE_ROW_SELECTOR));
}

export interface AdminInfoToggletipProps {
  triggerLabel: string;
  content: string;
  className?: string;
}

export function AdminInfoToggletip({
  triggerLabel,
  content,
  className,
}: AdminInfoToggletipProps) {
  const [open, setOpen] = React.useState(false);
  const popoverId = React.useId();
  const containerRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    if (!open) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    };

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (target instanceof Node && containerRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };

    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className={cn("relative inline-flex items-center", className)}>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={popoverId}
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border border-[#bae6fd] bg-[var(--accent-sky-soft)]/70 px-2.5 text-xs font-medium text-[var(--accent-sky-text)] transition-colors duration-150 hover:bg-[var(--accent-sky-soft)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-sky)]"
      >
        <Info className="h-3.5 w-3.5 shrink-0 text-[var(--accent-sky)]" strokeWidth={1.75} aria-hidden="true" />
        <span>{triggerLabel}</span>
      </button>

      {open ? (
        <div
          id={popoverId}
          role="note"
          className="absolute left-0 top-full z-30 mt-2 w-[min(28rem,calc(100vw-2rem))] rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 text-xs leading-relaxed text-[var(--text-secondary)] shadow-[0_12px_32px_-12px_rgba(9,9,11,0.18)]"
        >
          {content}
        </div>
      ) : null}
    </div>
  );
}

export interface AdminQueueFilterBarProps {
  tabs: React.ReactNode;
  controls?: React.ReactNode;
  summary?: React.ReactNode;
  className?: string;
}

export function AdminQueueFilterBar({
  tabs,
  controls,
  summary,
  className,
}: AdminQueueFilterBarProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-3 border-b border-[var(--border-default)] pb-3",
        className,
      )}
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 flex-1">{tabs}</div>
        {controls ? (
          <div className="flex flex-wrap items-center gap-2">{controls}</div>
        ) : null}
      </div>
      {summary ? (
        <div className="text-xs text-[var(--text-muted)] tabular-nums">{summary}</div>
      ) : null}
    </div>
  );
}

export interface AdminQueueTargetBannerProps {
  targetId: string;
  clearHref: string;
  className?: string;
}

export function AdminQueueTargetBanner({
  targetId,
  clearHref,
  className,
}: AdminQueueTargetBannerProps) {
  const t = useT();
  return (
    <div
      role="status"
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#fed7aa] bg-[var(--accent-coral-soft)]/70 px-4 py-2.5 text-sm text-[var(--accent-coral-text)]",
        className,
      )}
    >
      <span className="font-medium tabular-nums">
        {t("adminOps.filteredByTargetIdNotice", { id: targetId.slice(0, 8) })}
      </span>
      <Link href={clearHref} className={buttonVariants({ variant: "outline", size: "sm" })}>
        {t("adminOps.clearTargetFilterAction")}
      </Link>
    </div>
  );
}

export interface AdminQueueTableHeader {
  key: string;
  label: string;
  align?: "left" | "right" | "center";
  className?: string;
}

export interface AdminQueueTableRegionProps {
  ariaLabel: string;
  headers: ReadonlyArray<AdminQueueTableHeader>;
  children: React.ReactNode;
  className?: string;
}

export function AdminQueueTableRegion({
  ariaLabel,
  headers,
  children,
  className,
}: AdminQueueTableRegionProps) {
  return (
    <div
      role="region"
      tabIndex={0}
      aria-label={ariaLabel}
      className={cn(
        "hidden overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] md:block",
        className,
      )}
    >
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-secondary)]">
              {headers.map((header) => (
                <th
                  key={header.key}
                  scope="col"
                  className={cn(
                    "px-4 py-3",
                    header.align === "right"
                      ? "text-right"
                      : header.align === "center"
                        ? "text-center"
                        : "text-left",
                    header.className,
                  )}
                >
                  {header.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-default)]">{children}</tbody>
        </table>
      </div>
    </div>
  );
}

export type AdminRiskPillVariant =
  | "danger"
  | "coral"
  | "warning"
  | "outline"
  | "sky"
  | "success"
  | "secondary";

export interface AdminRiskPillItem {
  key: string;
  label: string;
  variant: AdminRiskPillVariant;
  title?: string;
}

export interface AdminCompactRiskPillsProps {
  pills: ReadonlyArray<AdminRiskPillItem>;
  maxVisible?: number;
  emptyLabel?: string;
  className?: string;
}

export function AdminCompactRiskPills({
  pills,
  maxVisible = 2,
  emptyLabel,
  className,
}: AdminCompactRiskPillsProps) {
  if (pills.length === 0) {
    return emptyLabel ? (
      <span className={cn("text-xs text-[var(--text-muted)]", className)}>{emptyLabel}</span>
    ) : null;
  }

  const visiblePills = pills.slice(0, maxVisible);
  const hiddenPills = pills.slice(maxVisible);

  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {visiblePills.map((pill) => (
        <Badge key={pill.key} variant={pill.variant} title={pill.title} className="text-[11px]">
          {pill.label}
        </Badge>
      ))}
      {hiddenPills.length > 0 ? (
        <Badge
          variant="outline"
          title={hiddenPills.map((pill) => pill.label).join(", ")}
          className="text-[11px] tabular-nums"
        >
          +{hiddenPills.length}
        </Badge>
      ) : null}
    </div>
  );
}

export interface AdminDrawerNavControlsProps {
  currentIndex: number;
  total: number;
  onPrev: () => void;
  onNext: () => void;
}

export function AdminDrawerNavControls({
  currentIndex,
  total,
  onPrev,
  onNext,
}: AdminDrawerNavControlsProps) {
  const t = useT();
  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex >= 0 && currentIndex < total - 1;

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!event.altKey) {
        return;
      }
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") {
        return;
      }
      const target = event.target;
      if (target instanceof Element && target.closest(FORM_CONTROL_SELECTOR)) {
        return;
      }
      const activeEl = document.activeElement;
      if (activeEl instanceof Element && activeEl.closest(FORM_CONTROL_SELECTOR)) {
        return;
      }
      if (event.key === "ArrowUp" && hasPrev) {
        event.preventDefault();
        onPrev();
      } else if (event.key === "ArrowDown" && hasNext) {
        event.preventDefault();
        onNext();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [hasNext, hasPrev, onNext, onPrev]);

  const displayIndex = total > 0 && currentIndex >= 0 ? currentIndex + 1 : 0;

  return (
    <div className="inline-flex items-center gap-1">
      <Button
        type="button"
        variant="outline"
        size="icon"
        disabled={!hasPrev}
        onClick={onPrev}
        aria-label={t("adminOps.drawerPrevItem")}
        title={`${t("adminOps.drawerPrevItem")} (Alt+↑)`}
        className="h-7 w-7"
      >
        <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
      </Button>
      <span className="min-w-[3.25rem] text-center text-xs font-medium text-[var(--text-secondary)] tabular-nums">
        {displayIndex} / {total}
      </span>
      <Button
        type="button"
        variant="outline"
        size="icon"
        disabled={!hasNext}
        onClick={onNext}
        aria-label={t("adminOps.drawerNextItem")}
        title={`${t("adminOps.drawerNextItem")} (Alt+↓)`}
        className="h-7 w-7"
      >
        <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
      </Button>
    </div>
  );
}

export interface AdminQueuePaginationProps {
  ariaLabel: string;
  page: number;
  totalPages: number;
  total: number;
  prevHref: string;
  nextHref: string;
}

export function AdminQueuePagination({
  ariaLabel,
  page,
  totalPages,
  total,
  prevHref,
  nextHref,
}: AdminQueuePaginationProps) {
  const t = useT();
  if (totalPages <= 1) {
    return null;
  }

  return (
    <nav aria-label={ariaLabel} className="flex flex-wrap items-center justify-between gap-2">
      <Link
        href={prevHref}
        aria-disabled={page <= 1}
        tabIndex={page <= 1 ? -1 : undefined}
        className={cn(
          buttonVariants({ variant: "outline", size: "sm" }),
          page <= 1 ? "pointer-events-none opacity-50" : undefined,
        )}
      >
        <ChevronLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        <span>{t("adminOps.paginationPrev")}</span>
      </Link>

      <span className="text-xs text-[var(--text-secondary)] tabular-nums">
        {t("adminOps.paginationSummary", { page, totalPages, total })}
      </span>

      <Link
        href={nextHref}
        aria-disabled={page >= totalPages}
        tabIndex={page >= totalPages ? -1 : undefined}
        className={cn(
          buttonVariants({ variant: "outline", size: "sm" }),
          page >= totalPages ? "pointer-events-none opacity-50" : undefined,
        )}
      >
        <span>{t("adminOps.paginationNext")}</span>
        <ChevronRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
      </Link>
    </nav>
  );
}

export interface AdminFeedbackBannerProps {
  type: "success" | "error";
  message: string;
  className?: string;
}

export function AdminFeedbackBanner({
  type,
  message,
  className,
}: AdminFeedbackBannerProps) {
  const isError = type === "error";

  return (
    <div
      role={isError ? "alert" : "status"}
      className={cn(
        "flex items-start gap-2 rounded-lg border px-3 py-2 text-xs font-medium",
        isError
          ? "border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] text-[var(--status-danger-text)]"
          : "border-[var(--status-success)]/25 bg-[var(--status-success-soft)] text-[var(--status-success-text)]",
        className,
      )}
    >
      {isError ? (
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      ) : (
        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      )}
      <span>{message}</span>
    </div>
  );
}
