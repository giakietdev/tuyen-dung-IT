"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { CompanyLogo } from "@/components/companies/company-logo";
import { useT } from "@/components/i18n/locale-provider";
import { VerifiedSealIcon } from "@/components/icons/craft-icons";
import { TechLogo } from "@/components/icons/tech-logos";
import type {
  StackPulseBucket,
  StackPulseId,
  StackPulseTone,
} from "@/features/home/stack-pulse";
import { cn } from "@/lib/utils";

const TONE_KEY_STYLES: Readonly<
  Record<StackPulseTone, { active: string; idle: string }>
> = {
  sky: {
    active:
      "border-[#0284c7] bg-[#e0f2fe] text-[#075985] [--vn-key-lip:#0284c7]",
    idle:
      "border-[var(--border-strong)] bg-white text-[var(--text-secondary)] [--vn-key-lip:rgba(9,9,11,0.12)] hover:border-[#7dd3fc] hover:bg-[#f0f9ff] hover:text-[#075985]",
  },
  emerald: {
    active:
      "border-[#059669] bg-[#ecfdf5] text-[#065f46] [--vn-key-lip:#059669]",
    idle:
      "border-[var(--border-strong)] bg-white text-[var(--text-secondary)] [--vn-key-lip:rgba(9,9,11,0.12)] hover:border-[#6ee7b7] hover:bg-[#ecfdf5] hover:text-[#065f46]",
  },
  amber: {
    active:
      "border-[#d97706] bg-[#fffbeb] text-[#92400e] [--vn-key-lip:#d97706]",
    idle:
      "border-[var(--border-strong)] bg-white text-[var(--text-secondary)] [--vn-key-lip:rgba(9,9,11,0.12)] hover:border-[#fcd34d] hover:bg-[#fffbeb] hover:text-[#92400e]",
  },
  coral: {
    active:
      "border-[#ea580c] bg-[#fff7ed] text-[#9a3412] [--vn-key-lip:#ea580c]",
    idle:
      "border-[var(--border-strong)] bg-white text-[var(--text-secondary)] [--vn-key-lip:rgba(9,9,11,0.12)] hover:border-[#fdba74] hover:bg-[#fff7ed] hover:text-[#9a3412]",
  },
};

export interface LiveStackPulseProps {
  buckets: readonly StackPulseBucket[];
}

/**
 * Tactile Neo-Craft Live Stack Pulse switchboard:
 * single studio card with 4 mechanical keycap tabs, real-time 2026 Gross/Net
 * readout, and top 2 live jobs from the database.
 */
export function LiveStackPulse({ buckets }: LiveStackPulseProps) {
  const t = useT();
  const initialId: StackPulseId =
    buckets.find((bucket) => bucket.openJobsCount > 0)?.id ??
    buckets[0]?.id ??
    "nextjs";

  const [selectedId, setSelectedId] = React.useState<StackPulseId>(initialId);
  const tabRefs = React.useRef<Array<HTMLButtonElement | null>>([]);

  if (buckets.length === 0) {
    return null;
  }

  const active =
    buckets.find((bucket) => bucket.id === selectedId) ?? buckets[0]!;

  const grossDisplay =
    active.grossMinMillions !== null && active.grossMaxMillions !== null
      ? t("homeUi.pulseSalaryMillionRange", {
          min: active.grossMinMillions,
          max: active.grossMaxMillions,
        })
      : t("homeUi.pulseSalaryNegotiable");

  const netDisplay =
    active.estNetMinMillions !== null && active.estNetMaxMillions !== null
      ? t("homeUi.pulseSalaryMillionRange", {
          min: active.estNetMinMillions,
          max: active.estNetMaxMillions,
        })
      : t("homeUi.pulseSalaryNegotiable");

  const netBarScale = Math.max(0, Math.min(1, active.netRatio));

  function handleKeyDown(
    event: React.KeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ) {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (currentIndex + 1) % buckets.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (currentIndex - 1 + buckets.length) % buckets.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = buckets.length - 1;
    }

    if (nextIndex === null) {
      return;
    }
    event.preventDefault();
    const nextBucket = buckets[nextIndex];
    if (nextBucket) {
      setSelectedId(nextBucket.id);
      tabRefs.current[nextIndex]?.focus();
    }
  }

  return (
    <section
      aria-label={t("homeUi.pulseAria")}
      className="vn-tactile-frame min-w-0 w-full max-w-full overflow-hidden rounded-2xl bg-white p-5 sm:p-6"
    >
      {/* Header row */}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="font-display text-base font-extrabold tracking-[-0.01em] text-[var(--text-primary)]">
            {t("homeUi.pulseTitle")}
          </h2>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#a7f3d0] bg-[#ecfdf5] px-2.5 py-0.5 text-[11px] font-semibold text-[#065f46]">
            <span
              className="h-1.5 w-1.5 rounded-full bg-[var(--accent-signal)]"
              aria-hidden="true"
            />
            <span>{t("homeUi.pulseLiveTag")}</span>
          </span>
        </div>

        <span className="text-xs font-semibold tabular-nums text-[var(--text-secondary)]">
          {t("homeUi.pulseOpenJobs", { count: active.openJobsCount })}
        </span>
      </div>

      {/* 4-column mechanical keycap stack switchboard */}
      <div
        role="tablist"
        aria-label={t("homeUi.pulseStackTablistAria")}
        className="mt-4 grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-4"
      >
        {buckets.map((bucket, idx) => {
          const isSelected = bucket.id === active.id;
          const toneStyle = TONE_KEY_STYLES[bucket.tone];
          return (
            <button
              key={bucket.id}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              type="button"
              role="tab"
              id={`pulse-tab-${bucket.id}`}
              aria-selected={isSelected}
              aria-controls={`pulse-panel-${bucket.id}`}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => setSelectedId(bucket.id)}
              onKeyDown={(event) => handleKeyDown(event, idx)}
              className={cn(
                "vn-tactile-key flex min-h-[44px] min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-left text-xs font-bold",
                isSelected ? toneStyle.active : toneStyle.idle,
              )}
            >
              <TechLogo name={bucket.iconName} className="h-4 w-4 shrink-0" />
              <span className="truncate">{bucket.label}</span>
            </button>
          );
        })}
      </div>

      {/* Active stack salary readout & live jobs panel */}
      <div
        key={active.id}
        role="tabpanel"
        id={`pulse-panel-${active.id}`}
        aria-labelledby={`pulse-tab-${active.id}`}
        className="vn-panel-in mt-4 min-w-0 space-y-4"
      >
        {/* 2-column Gross & 2026 Net readout */}
        <div className="min-w-0 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-4">
          <div className="grid min-w-0 grid-cols-2 gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--text-muted)]">
                {t("homeUi.pulseGrossLabel")}
              </p>
              <p className="mt-1 text-xl font-extrabold tabular-nums text-[var(--text-primary)] sm:text-2xl">
                {grossDisplay}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--text-muted)]">
                {t("homeUi.pulseNetLabel")}
              </p>
              <p className="mt-1 text-lg font-bold tabular-nums text-[var(--accent-primary)] sm:text-xl">
                {netDisplay}
              </p>
            </div>
          </div>

          <div
            className="relative mt-3 h-2 w-full overflow-hidden rounded-full bg-[#e2e8f0]"
            aria-hidden="true"
          >
            <div
              className="absolute inset-0 origin-left bg-[#bae6fd]"
              style={{ transform: "scaleX(1)" }}
            />
            <div
              className="absolute inset-0 origin-left bg-[var(--accent-signal)] transition-transform duration-200"
              style={{ transform: `scaleX(${netBarScale.toFixed(4)})` }}
            />
          </div>
        </div>

        {/* Top 2 live matched roles */}
        <div className="min-w-0 space-y-2">
          <p className="text-xs font-semibold text-[var(--text-muted)]">
            {t("homeUi.pulseTopJobsLabel")}
          </p>

          {active.topJobs.length > 0 ? (
            <div className="min-w-0 space-y-2">
              {active.topJobs.map((job) => (
                <Link
                  key={job.id}
                  href={job.href}
                  prefetch={false}
                  className="group flex min-w-0 items-center justify-between gap-3 rounded-xl border border-[var(--border-default)] bg-white px-3.5 py-2.5 transition-colors duration-150 hover:border-[#a7f3d0] hover:bg-[#ecfdf5]/40"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <CompanyLogo
                      name={job.companyName}
                      slug={job.companySlug}
                      logoUrl={job.companyLogoUrl}
                      size="sm"
                      decorative
                    />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[var(--text-primary)] transition-colors duration-150 group-hover:text-[var(--accent-primary)]">
                        {job.title}
                      </p>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                        <span className="truncate font-medium">
                          {job.companyName}
                        </span>
                        {job.hasVerifiedDomain ? (
                          <VerifiedSealIcon className="h-3.5 w-3.5 shrink-0" />
                        ) : null}
                        {job.isPortfolioDemo ? (
                          <span className="shrink-0 rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-semibold leading-none text-[var(--text-muted)]">
                            Demo
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="text-xs font-extrabold tabular-nums text-[var(--accent-primary)] sm:text-sm">
                      {job.salaryPrimary}
                    </span>
                    <ArrowUpRight
                      className="h-4 w-4 text-[var(--text-muted)] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[var(--accent-primary)] motion-reduce:transform-none"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] px-4 py-4 text-xs leading-relaxed text-[var(--text-secondary)]">
              {t("homeUi.pulseEmptyStack")}
            </div>
          )}
        </div>

        {/* Footer stack CTA */}
        <Link
          href={active.searchHref}
          prefetch={false}
          className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/80 px-4 py-2 text-xs font-bold text-[var(--text-primary)] transition-colors duration-150 hover:border-[#a7f3d0] hover:bg-[#ecfdf5] hover:text-[#065f46]"
        >
          <span>{t("homeUi.pulseViewAllStack", { stack: active.label })}</span>
          <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
