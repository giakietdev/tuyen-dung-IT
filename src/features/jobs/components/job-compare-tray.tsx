"use client";

import { usePathname } from "next/navigation";
import { Scale, Trash2, X } from "lucide-react";
import { useT } from "@/components/i18n/locale-provider";
import { Button } from "@/components/ui/button";
import { useJobCompare } from "@/features/jobs/components/job-compare-context";

const HIDDEN_PATH_PREFIXES = ["/workspace", "/admin", "/auth"] as const;

export function isCompareTrayHiddenPath(pathname: string | null): boolean {
  if (!pathname) return false;
  return HIDDEN_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export function JobCompareTray() {
  const pathname = usePathname();
  const t = useT();
  const { items, removeJob, clearAll, openDrawer } = useJobCompare();

  if (items.length === 0 || isCompareTrayHiddenPath(pathname)) {
    return null;
  }

  return (
    <div
      role="region"
      aria-label={t("compare.drawerTitle")}
      data-testid="job-compare-tray"
      className="fixed inset-x-0 bottom-4 z-40 mx-auto w-full max-w-3xl px-4"
    >
      <div className="flex flex-col gap-3 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 p-3.5 shadow-[0_16px_40px_-12px_rgba(9,9,11,0.22)] backdrop-blur-md sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-[var(--accent-sky-soft)] text-[var(--accent-sky-text)]">
              <Scale className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <span className="tabular-nums">
              {t("compare.trayCount", { count: items.length })}
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {items.map((item) => (
              <span
                key={item.id}
                className="inline-flex max-w-[200px] items-center gap-1 rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs text-[var(--text-primary)]"
              >
                <span className="truncate font-medium">{item.title}</span>
                <button
                  type="button"
                  onClick={() => removeJob(item.id)}
                  aria-label={`${t("compare.removeAction")} ${item.title}`}
                  className="ml-0.5 inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--border-default)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={clearAll}
            className="text-[var(--text-secondary)]"
          >
            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("compare.trayClearAction")}</span>
          </Button>
          <Button type="button" size="sm" onClick={openDrawer}>
            <Scale className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("compare.trayOpenAction")}</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
