"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, FileText } from "lucide-react";
import {
  CopilotCompassMark,
  CopilotPrismIcon,
  SalaryCoinsIcon,
} from "@/components/icons/craft-icons";
import { useI18n } from "@/components/i18n/locale-provider";
import { grossToNet2026 } from "@/features/salary/calculator-2026";
import { cn } from "@/lib/utils";

const SALARY_PRESETS = [20, 35, 55, 80] as const;

const COPILOT_STARTER_KEYS = [
  "homeUi.bentoCopilotStarter1",
  "homeUi.bentoCopilotStarter2",
] as const;

/**
 * Candidate-focused 2-card Tactile Neo-Craft Toolkit on `/`:
 * Card 1 (Mint): Interactive 2026 Gross -> Net calculator slider.
 * Card 2 (Sky): Free IT CV Builder + AI Copilot ⌘K launcher.
 * Employer tools (Mini-ATS Blind Scorecard & .ics slot picker) live on `/employers`.
 */
export function CandidateToolkitSection() {
  const { intlLocale, t } = useI18n();
  const vndFormatter = React.useMemo(
    () => new Intl.NumberFormat(intlLocale),
    [intlLocale],
  );
  const formatVnd = React.useCallback(
    (amount: number) => `${vndFormatter.format(Math.round(amount))} ₫`,
    [vndFormatter],
  );

  const [grossMillions, setGrossMillions] = React.useState(40);
  const salary = React.useMemo(
    () =>
      grossToNet2026({
        grossVnd: grossMillions * 1_000_000,
        region: 1,
        dependents: 0,
      }),
    [grossMillions],
  );

  const netScale = Math.max(
    0,
    Math.min(1, salary.netVnd / Math.max(1, salary.grossVnd)),
  );
  const netPlusInsScale = Math.max(
    netScale,
    Math.min(
      1,
      (salary.netVnd + salary.totalInsuranceVnd) / Math.max(1, salary.grossVnd),
    ),
  );

  function openCopilotDrawer(prompt?: string) {
    window.dispatchEvent(
      new CustomEvent("vnitjobs:open-copilot", {
        detail: prompt ? { prompt } : undefined,
      }),
    );
  }

  return (
    <section aria-label={t("homeUi.toolkitHeading")} className="vn-reveal">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-[60ch]">
          <h2 className="font-display text-[26px] font-bold leading-[1.25] tracking-[-0.012em] text-[var(--text-primary)] sm:text-[31px]">
            {t("homeUi.toolkitHeading")}
          </h2>
          <p className="mt-2 text-[15px] leading-relaxed text-[var(--text-secondary)]">
            {t("homeUi.toolkitSubtitle")}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Card 1 (lg:col-span-7 · Mint Tactile): Interactive 2026 Gross -> Net */}
        <article className="group flex flex-col justify-between gap-5 rounded-2xl border-2 border-[#059669]/35 bg-gradient-to-br from-[#ecfdf5] via-[#f6fefb] to-white p-6 shadow-[4px_4px_0_0_rgba(5,150,105,0.1)] lg:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3.5">
              <SalaryCoinsIcon className="h-11 w-11" />
              <div className="space-y-1">
                <h3 className="font-display text-lg font-bold leading-snug tracking-[-0.008em] text-[var(--text-primary)]">
                  {t("homeUi.bentoSalaryTitle")}
                </h3>
                <p className="text-xs font-medium leading-relaxed text-[#065f46]/85">
                  {t("homeUi.bentoSalarySubtitle")}
                </p>
              </div>
            </div>

            <Link
              href="/salary"
              prefetch={false}
              className="inline-flex min-h-9 items-center gap-1 rounded-full border border-[#a7f3d0] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#065f46] transition-colors duration-150 hover:bg-[#d1fae5]"
            >
              <span>{t("homeUi.bentoSalaryLink")}</span>
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
            </Link>
          </div>

          <div className="rounded-xl border border-[#a7f3d0]/90 bg-white p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <label
                htmlFor="toolkit-gross-slider"
                className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]"
              >
                {t("homeUi.bentoSalaryLabel")}
              </label>
              <span className="text-xl font-bold tracking-[-0.01em] tabular-nums text-[var(--text-primary)]">
                {t("homeUi.bentoSalaryUnit", { amount: grossMillions })}
              </span>
            </div>

            <input
              id="toolkit-gross-slider"
              type="range"
              min={15}
              max={100}
              step={1}
              value={grossMillions}
              onChange={(event) => setGrossMillions(Number(event.target.value))}
              className="mt-3 h-2 w-full cursor-pointer accent-[var(--accent-primary)]"
            />

            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {SALARY_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setGrossMillions(preset)}
                  className={cn(
                    "inline-flex min-h-9 min-w-9 cursor-pointer items-center justify-center rounded-full border px-3 text-xs font-semibold tabular-nums transition-colors duration-150",
                    grossMillions === preset
                      ? "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white"
                      : "border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:border-[#6ee7b7] hover:bg-[#ecfdf5]",
                  )}
                >
                  {t("homeUi.bentoSalaryPreset", { amount: preset })}
                </button>
              ))}
            </div>

            <div className="mt-4 grid gap-3.5 border-t border-[var(--border-default)]/70 pt-4 sm:grid-cols-3">
              <div className="space-y-1">
                <p className="text-xs font-medium text-[var(--text-muted)]">
                  {t("homeUi.bentoSalaryNet")}
                </p>
                <p className="text-lg font-bold tabular-nums text-[var(--accent-primary)]">
                  {formatVnd(salary.netVnd)}
                </p>
              </div>
              <div className="space-y-1">
                <p className="text-xs font-medium text-[var(--text-muted)]">
                  {t("homeUi.bentoSalaryInsurance")}
                </p>
                <p className="text-sm font-semibold tabular-nums text-[var(--accent-sky-text)]">
                  -{formatVnd(salary.totalInsuranceVnd)}
                </p>
              </div>
              <div className="space-y-1">
                <p className="text-xs font-medium text-[var(--text-muted)]">
                  {t("homeUi.bentoSalaryPit")}
                </p>
                <p className="text-sm font-semibold tabular-nums text-[var(--accent-coral-text)]">
                  -{formatVnd(salary.pitVnd)}
                </p>
              </div>
            </div>

            {/* Stacked proportion bar (GPU-only scaleX transforms) */}
            <div
              className="relative mt-3 h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]"
              aria-hidden="true"
            >
              <div
                className="absolute inset-0 origin-left bg-[var(--accent-coral)] transition-transform duration-200"
                style={{ transform: "scaleX(1)" }}
              />
              <div
                className="absolute inset-0 origin-left bg-[var(--accent-sky)] transition-transform duration-200"
                style={{ transform: `scaleX(${netPlusInsScale.toFixed(4)})` }}
              />
              <div
                className="absolute inset-0 origin-left bg-[var(--accent-signal)] transition-transform duration-200"
                style={{ transform: `scaleX(${netScale.toFixed(4)})` }}
              />
            </div>
          </div>
        </article>

        {/* Card 2 (lg:col-span-5 · Sky Tactile): CV Builder + AI Copilot */}
        <article className="group flex flex-col justify-between gap-4 rounded-2xl border-2 border-[#0284c7]/35 bg-gradient-to-br from-[#f0f9ff] via-[#f8fcff] to-white p-6 shadow-[4px_4px_0_0_rgba(2,132,199,0.1)] lg:col-span-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3.5">
              <CopilotPrismIcon className="h-11 w-11" />
              <div className="space-y-1">
                <h3 className="font-display text-lg font-bold leading-snug tracking-[-0.008em] text-[var(--text-primary)]">
                  {t("homeUi.toolkitCvTitle")}
                </h3>
                <p className="text-xs font-medium leading-relaxed text-[var(--accent-sky-text)]/90">
                  {t("homeUi.toolkitCvSubtitle")}
                </p>
              </div>
            </div>
            <kbd className="rounded-lg border border-[#bae6fd] bg-white px-2 py-1 font-mono text-xs font-semibold text-[var(--accent-sky-text)] shadow-2xs">
              ⌘K
            </kbd>
          </div>

          <div className="flex flex-col gap-2">
            {COPILOT_STARTER_KEYS.map((starterKey) => {
              const prompt = t(starterKey);
              return (
                <button
                  key={starterKey}
                  type="button"
                  onClick={() => openCopilotDrawer(prompt)}
                  className="group/prompt flex min-h-10 cursor-pointer items-center justify-between gap-2 rounded-xl border border-[#bae6fd] bg-white px-3.5 py-2.5 text-left text-xs font-medium text-[var(--text-primary)] transition-colors duration-150 hover:border-[var(--accent-sky)] hover:bg-[#e0f2fe]/50"
                >
                  <span>“{prompt}”</span>
                  <ArrowRight
                    className="h-3.5 w-3.5 shrink-0 text-[var(--accent-sky)] transition-transform duration-150 group-hover/prompt:translate-x-0.5 motion-reduce:transform-none"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                </button>
              );
            })}
          </div>

          <div className="flex flex-col gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => openCopilotDrawer()}
              className="inline-flex min-h-[42px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--accent-sky)] px-4 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[var(--accent-sky-hover)]"
            >
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-white/95">
                <CopilotCompassMark className="h-3.5 w-3.5" />
              </span>
              <span>{t("homeUi.bentoCopilotCta")}</span>
            </button>

            <Link
              href="/candidate/cvs/builder"
              prefetch={false}
              className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-[#7dd3fc] bg-white px-4 text-sm font-semibold text-[var(--accent-sky-text)] transition-colors duration-150 hover:border-[var(--accent-sky)] hover:bg-[#e0f2fe]/60"
            >
              <FileText className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("homeUi.toolkitCvBuilderCta")}</span>
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
            </Link>
          </div>
        </article>
      </div>
    </section>
  );
}
