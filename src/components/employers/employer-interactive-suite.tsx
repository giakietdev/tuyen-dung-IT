"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Lock, Unlock } from "lucide-react";
import { useT } from "@/components/i18n/locale-provider";
import {
  CalendarPinIcon,
  ScorecardBoardIcon,
} from "@/components/icons/craft-icons";
import { cn } from "@/lib/utils";

const SCORE_SCALE = [1, 2, 3, 4, 5] as const;

const INTERVIEW_SLOTS = [
  { id: "wed", dayKey: "employersPage.slotWed" as const, time: "10:00" },
  { id: "thu", dayKey: "employersPage.slotThu" as const, time: "14:30" },
  { id: "fri", dayKey: "employersPage.slotFri" as const, time: "16:00" },
] as const;

type SlotId = (typeof INTERVIEW_SLOTS)[number]["id"];

export function EmployerInteractiveSuite() {
  const t = useT();
  const [score1, setScore1] = React.useState<number>(4);
  const [score2, setScore2] = React.useState<number>(5);
  const [unlocked, setUnlocked] = React.useState<boolean>(false);
  const [selectedSlotId, setSelectedSlotId] = React.useState<SlotId>("thu");

  const avgScore = ((score1 + score2) / 2).toFixed(1);
  const selectedSlot =
    INTERVIEW_SLOTS.find((slot) => slot.id === selectedSlotId) ?? INTERVIEW_SLOTS[1];

  return (
    <section
      id="ats-demo"
      aria-label={t("employersPage.suiteAria")}
      className="mx-auto w-full max-w-[1200px] px-4 py-14 sm:px-6 lg:px-8 lg:py-16"
    >
      <div className="mb-8 max-w-2xl">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#fed7aa] bg-[#fff7ed] px-3 py-1 text-xs font-semibold text-[var(--accent-coral-text)]">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-coral)]" aria-hidden="true" />
          <span>{t("employersPage.suiteEyebrow")}</span>
        </span>
        <h2 className="mt-3 font-display text-2xl font-extrabold tracking-[-0.02em] text-[var(--text-primary)] sm:text-3xl">
          {t("employersPage.suiteHeading")}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
          {t("employersPage.suiteSubtitle")}
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: Deep Slate Obsidian Anchor — Mini-ATS & Blind Scorecard */}
        <div className="flex flex-col justify-between rounded-2xl border-2 border-[#0f172a] bg-[#111827] p-6 text-[#f8fafc] shadow-[6px_6px_0_0_rgba(15,23,42,0.14)] lg:col-span-7">
          <div>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3.5">
                <ScorecardBoardIcon className="h-11 w-11 shrink-0" />
                <div>
                  <h3 className="font-display text-lg font-bold tracking-[-0.01em] text-white sm:text-xl">
                    {t("employersPage.atsTitle")}
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-slate-300">
                    {t("employersPage.atsSubtitle")}
                  </p>
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center rounded-full border border-emerald-400/35 bg-emerald-500/15 px-3 py-1 text-xs font-bold tabular-nums text-emerald-300">
                {t("employersPage.atsAvg", { score: avgScore })}
              </span>
            </div>

            <div className="mt-6 space-y-4">
              <div className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-sm font-semibold text-slate-100">
                    {t("employersPage.atsCriterion1")}
                  </span>
                  <div
                    role="group"
                    aria-label={t("employersPage.atsCriterion1Aria")}
                    className="flex items-center gap-1.5"
                  >
                    {SCORE_SCALE.map((value) => {
                      const active = score1 === value;
                      return (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={active}
                          aria-label={t("employersPage.atsCriterion1ScoreAria", { value })}
                          onClick={() => setScore1(value)}
                          className={cn(
                            "vn-tactile-key inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border text-xs font-bold tabular-nums",
                            active
                              ? "border-emerald-400 bg-emerald-500 text-slate-950"
                              : "border-slate-700 bg-slate-800 text-slate-200 hover:border-slate-500 hover:bg-slate-700",
                          )}
                        >
                          {value}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-sm font-semibold text-slate-100">
                    {t("employersPage.atsCriterion2")}
                  </span>
                  <div
                    role="group"
                    aria-label={t("employersPage.atsCriterion2Aria")}
                    className="flex items-center gap-1.5"
                  >
                    {SCORE_SCALE.map((value) => {
                      const active = score2 === value;
                      return (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={active}
                          aria-label={t("employersPage.atsCriterion2ScoreAria", { value })}
                          onClick={() => setScore2(value)}
                          className={cn(
                            "vn-tactile-key inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border text-xs font-bold tabular-nums",
                            active
                              ? "border-sky-400 bg-sky-400 text-slate-950"
                              : "border-slate-700 bg-slate-800 text-slate-200 hover:border-slate-500 hover:bg-slate-700",
                          )}
                        >
                          {value}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <button
              type="button"
              aria-pressed={unlocked}
              onClick={() => setUnlocked((prev) => !prev)}
              className={cn(
                "vn-tactile-key inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-left text-xs font-semibold sm:text-sm",
                unlocked
                  ? "vn-pop-confirm border-emerald-400 bg-emerald-500/20 text-emerald-200"
                  : "border-amber-400/50 bg-amber-400/15 text-amber-200 hover:border-amber-300 hover:bg-amber-400/25",
              )}
            >
              {unlocked ? (
                <Unlock className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Lock className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              )}
              <span>
                {unlocked
                  ? t("employersPage.atsUnlocked")
                  : t("employersPage.atsSubmit")}
              </span>
            </button>

            <Link
              href="/auth/sign-up?next=%2Fworkspace"
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-slate-950 transition-colors duration-150 hover:bg-emerald-50"
            >
              <span>{t("employersPage.atsCta")}</span>
              <ArrowRight className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            </Link>
          </div>
        </div>

        {/* Right: Warm Coral Tactile Card — 1-Tap .ics Interview Slot Picker */}
        <div className="flex flex-col justify-between rounded-2xl border-2 border-[#fdba74] bg-[#fff7ed] p-6 text-[var(--text-primary)] shadow-[6px_6px_0_0_rgba(234,88,12,0.12)] lg:col-span-5">
          <div>
            <div className="flex items-start gap-3.5">
              <CalendarPinIcon className="h-11 w-11 shrink-0" />
              <div>
                <h3 className="font-display text-lg font-bold tracking-[-0.01em] text-[var(--text-primary)] sm:text-xl">
                  {t("employersPage.slotTitle")}
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-[var(--text-secondary)]">
                  {t("employersPage.slotSubtitle")}
                </p>
              </div>
            </div>

            <div
              role="radiogroup"
              aria-label={t("employersPage.slotGroupAria")}
              className="mt-6 grid grid-cols-3 gap-2.5"
            >
              {INTERVIEW_SLOTS.map((slot) => {
                const isSelected = slot.id === selectedSlotId;
                return (
                  <button
                    key={slot.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => setSelectedSlotId(slot.id)}
                    className={cn(
                      "vn-tactile-key flex min-h-[68px] cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2.5 text-center",
                      isSelected
                        ? "border-[#ea580c] bg-[#ea580c] text-white"
                        : "border-[#fed7aa] bg-white text-[var(--text-primary)] hover:border-[#fb923c] hover:bg-[#ffedd5]/60",
                    )}
                  >
                    <span className="text-xs font-semibold">{t(slot.dayKey)}</span>
                    <span
                      className={cn(
                        "font-mono text-sm font-bold tabular-nums",
                        isSelected ? "text-white" : "text-[var(--accent-coral-text)]",
                      )}
                    >
                      {slot.time}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div
            role="status"
            aria-live="polite"
            className="mt-6 rounded-xl border border-[#a7f3d0] bg-white p-4 shadow-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#065f46]">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#059669]" strokeWidth={1.75} aria-hidden="true" />
                <span>
                  {t("employersPage.slotConfirmed", {
                    day: t(selectedSlot.dayKey),
                    time: selectedSlot.time,
                  })}
                </span>
              </span>
              <span className="shrink-0 rounded-md border border-[#bae6fd] bg-[#f0f9ff] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#0369a1]">
                .ics ready
              </span>
            </div>
            <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
              {t("employersPage.slotIcsReady")}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
