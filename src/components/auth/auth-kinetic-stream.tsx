"use client";

import * as React from "react";
import {
  DuotoneBlindMark,
  DuotoneCalendarMark,
  DuotoneChatMark,
  DuotoneHourglassMark,
  DuotoneSalaryMark,
  DuotoneSlaMark,
  FitGaugeDialIcon,
  VerifiedSealIcon,
  type CraftIconProps,
} from "@/components/icons/craft-icons";
import { useI18n } from "@/components/i18n/locale-provider";
import { KineticMarquee } from "@/components/motion/kinetic-marquee";
import { grossToNet2026 } from "@/features/salary/calculator-2026";
import { cn } from "@/lib/utils";

/* ---------------------------------------------------------------------- */
/* Pointer spotlight (desktop only, transform-driven)                       */
/* ---------------------------------------------------------------------- */

export interface AuthSpotlightProps {
  children: React.ReactNode;
  className?: string;
}

/**
 * Soft emerald spotlight following the mouse. Writes --mx/--my on the
 * spotlight node ONLY (not the pane), so each pointermove restyles one
 * element instead of the whole subtree; rAF coalesces events to 1 per frame.
 * Touch/pen input keeps the static resting position.
 */
export function AuthSpotlight({ children, className }: AuthSpotlightProps) {
  const rootRef = React.useRef<HTMLDivElement>(null);
  const spotRef = React.useRef<HTMLDivElement>(null);
  const frameRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    return () => {
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
      }
    };
  }, []);

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse" || frameRef.current !== null) {
      return;
    }
    const { clientX, clientY } = event;
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = null;
      const root = rootRef.current;
      const spot = spotRef.current;
      if (!root || !spot) {
        return;
      }
      const rect = root.getBoundingClientRect();
      spot.style.setProperty("--mx", `${Math.round(clientX - rect.left)}px`);
      spot.style.setProperty("--my", `${Math.round(clientY - rect.top)}px`);
    });
  }

  return (
    <div
      ref={rootRef}
      onPointerMove={handlePointerMove}
      className={cn("relative isolate overflow-hidden", className)}
    >
      <div
        ref={spotRef}
        aria-hidden="true"
        className="vn-daylight-spotlight pointer-events-none absolute left-0 top-0 -z-10"
      />
      {children}
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* Vertical product stream (2 counter-directional columns)                  */
/* ---------------------------------------------------------------------- */

function StreamCard({
  icon: Icon,
  title,
  children,
}: {
  icon: React.ComponentType<CraftIconProps>;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2.5 rounded-xl border border-[#e2e8f0] bg-white/95 p-4 shadow-[0_8px_24px_-14px_rgba(15,23,42,0.12)] backdrop-blur-sm">
      <p className="flex items-center gap-2 text-[13px] font-medium text-[var(--text-muted)]">
        <Icon className="h-4 w-4" />
        {title}
      </p>
      {children}
    </div>
  );
}

export function AuthKineticStream() {
  const { intlLocale, t } = useI18n();
  // Real 2026 engine for the salary card, not a hard-coded number.
  const salary = React.useMemo(() => grossToNet2026({ grossVnd: 35_000_000 }), []);
  const netMillions = React.useMemo(
    () =>
      new Intl.NumberFormat(intlLocale, { maximumFractionDigits: 1 }).format(
        salary.netVnd / 1_000_000
      ),
    [intlLocale, salary.netVnd]
  );

  const columnA = [
    <StreamCard key="job" icon={VerifiedSealIcon} title={t("authUi.stream.verifiedJobTitle")}>
      <p className="text-sm font-semibold text-[var(--text-primary)]">
        {t("authUi.stream.verifiedJobRole")}
      </p>
      <p className="text-[13px] font-bold tabular-nums text-[var(--accent-primary)]">
        {t("authUi.stream.verifiedJobSalary")}
      </p>
    </StreamCard>,
    <StreamCard key="fit" icon={FitGaugeDialIcon} title={t("authUi.stream.jdCvFitTitle")}>
      <div className="flex items-center gap-3">
        <span className="text-2xl font-bold tracking-[-0.01em] tabular-nums text-[var(--accent-sky)]">
          88%
        </span>
        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
          <span
            className="vn-meter block h-full rounded-full bg-gradient-to-r from-[var(--accent-sky)] to-[var(--accent-primary)]"
            style={{ "--vn-meter": 0.88 } as React.CSSProperties}
          />
        </span>
      </div>
    </StreamCard>,
    <StreamCard key="offer" icon={DuotoneHourglassMark} title={t("authUi.stream.pendingOfferTitle")}>
      <p className="text-lg font-bold tracking-[-0.015em] tabular-nums text-[var(--status-warning-text)]">
        {t("authUi.stream.pendingOfferCountdown")}
      </p>
    </StreamCard>,
    <StreamCard key="sla" icon={DuotoneSlaMark} title={t("authUi.stream.slaTitle")}>
      <p className="text-sm font-bold tabular-nums text-[var(--accent-primary)]">
        94% · ~18h
      </p>
    </StreamCard>,
  ];

  const columnB = [
    <StreamCard key="schedule" icon={DuotoneCalendarMark} title={t("authUi.stream.scheduleTitle")}>
      <p className="text-sm font-medium text-[var(--text-primary)]">
        {t("authUi.stream.scheduleTime")}
      </p>
      <p className="text-[13px] font-medium text-[var(--accent-sky-text)]">
        {t("authUi.stream.scheduleConfirmed")}
      </p>
    </StreamCard>,
    <StreamCard key="score" icon={DuotoneBlindMark} title={t("authUi.stream.scorecardTitle")}>
      <div className="flex gap-1.5" aria-label={t("authUi.stream.scorecardAria")}>
        {Array.from({ length: 5 }, (_, i) => (
          <span
            key={i}
            className={cn(
              "h-2 w-6 rounded-full",
              i < 4 ? "bg-[var(--accent-coral)]" : "bg-[var(--border-default)]"
            )}
          />
        ))}
      </div>
    </StreamCard>,
    <StreamCard key="salary" icon={DuotoneSalaryMark} title={t("authUi.stream.salaryTitle")}>
      <p className="text-sm font-medium tabular-nums text-[var(--text-primary)]">
        {t("authUi.stream.salarySample")}{" "}
        <span className="font-bold text-[var(--accent-primary)]">
          {t("authUi.stream.salaryNetSuffix", { amount: netMillions })}
        </span>
      </p>
    </StreamCard>,
    <StreamCard key="chat" icon={DuotoneChatMark} title={t("authUi.stream.chatTitle")}>
      <p className="text-sm text-[var(--text-secondary)]">{t("authUi.stream.chatQuote")}</p>
    </StreamCard>,
  ];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="grid min-h-0 flex-1 grid-cols-2 grid-rows-1 gap-4">
        <KineticMarquee
          label={t("authUi.stream.candidateFeaturesAria")}
          axis="y"
          items={columnA}
          durationSeconds={38}
          showControl={false}
          tone="light"
          className="h-full min-h-0"
        />
        <KineticMarquee
          label={t("authUi.stream.employerFeaturesAria")}
          axis="y"
          reverse
          items={columnB}
          durationSeconds={44}
          showControl={false}
          tone="light"
          className="h-full min-h-0"
        />
      </div>
    </div>
  );
}
