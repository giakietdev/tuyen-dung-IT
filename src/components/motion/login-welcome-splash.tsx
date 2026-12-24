"use client";

import * as React from "react";
import { ArrowRight, Check } from "lucide-react";
import { BrandMark, BrandWordmark } from "@/components/brand/brand-mark";
import { BrandMascot, type MascotMood } from "@/components/brand/brand-mascot";
import { useI18n } from "@/components/i18n/locale-provider";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  DEFAULT_LOCALE,
  getFallbackTranslator,
  type Locale,
  type Translator,
} from "@/lib/i18n-core";
import { cn } from "@/lib/utils";
import { consumeLoginWelcome, releaseLoginWelcomeVeil } from "@/lib/welcome-splash";

export type WelcomeSplashRole = "candidate" | "workspace" | "admin" | "member";

export interface LoginWelcomeSplashProps {
  /** Signed-in user display name for personalized greeting. */
  userName?: string | null;
  /** Workspace / role context badge shown beneath the header. */
  role?: WelcomeSplashRole;
  /** Optional custom role label override (e.g. `Workspace HR · FPT Software`). */
  roleLabel?: string;
  /** Auto-dismiss duration in ms under normal motion (default 3500ms). */
  durationMs?: number;
  /** Server-derived Frame-0 SSR flag (via `proxy.ts` `x-vn-welcome`) so the dashboard never flashes. */
  initialOpen?: boolean;
}

const ROLE_CONFIG: Record<
  WelcomeSplashRole,
  {
    labelKey:
      | "shellUi.welcome.roleCandidate"
      | "shellUi.welcome.roleWorkspace"
      | "shellUi.welcome.roleAdmin"
      | "shellUi.welcome.roleMember";
    variant: "sky" | "success" | "coral";
    stepKeys: readonly [
      | "shellUi.welcome.candidateStep1"
      | "shellUi.welcome.workspaceStep1"
      | "shellUi.welcome.adminStep1"
      | "shellUi.welcome.memberStep1",
      | "shellUi.welcome.candidateStep2"
      | "shellUi.welcome.workspaceStep2"
      | "shellUi.welcome.adminStep2"
      | "shellUi.welcome.memberStep2",
      | "shellUi.welcome.candidateStep3"
      | "shellUi.welcome.workspaceStep3"
      | "shellUi.welcome.adminStep3"
      | "shellUi.welcome.memberStep3",
    ];
  }
> = {
  candidate: {
    labelKey: "shellUi.welcome.roleCandidate",
    variant: "sky",
    stepKeys: [
      "shellUi.welcome.candidateStep1",
      "shellUi.welcome.candidateStep2",
      "shellUi.welcome.candidateStep3",
    ],
  },
  workspace: {
    labelKey: "shellUi.welcome.roleWorkspace",
    variant: "success",
    stepKeys: [
      "shellUi.welcome.workspaceStep1",
      "shellUi.welcome.workspaceStep2",
      "shellUi.welcome.workspaceStep3",
    ],
  },
  admin: {
    labelKey: "shellUi.welcome.roleAdmin",
    variant: "coral",
    stepKeys: [
      "shellUi.welcome.adminStep1",
      "shellUi.welcome.adminStep2",
      "shellUi.welcome.adminStep3",
    ],
  },
  member: {
    labelKey: "shellUi.welcome.roleMember",
    variant: "success",
    stepKeys: [
      "shellUi.welcome.memberStep1",
      "shellUi.welcome.memberStep2",
      "shellUi.welcome.memberStep3",
    ],
  },
};

const COMBO_LINE_KEYS: Record<
  Exclude<MascotMood, "idle">,
  "shellUi.welcome.comboCheer" | "shellUi.welcome.comboCool" | "shellUi.welcome.comboJetpack"
> = {
  cheer: "shellUi.welcome.comboCheer",
  cool: "shellUi.welcome.comboCool",
  jetpack: "shellUi.welcome.comboJetpack",
};

const EXIT_ANIMATION_MS = 420;
const REDUCED_MOTION_DURATION_MS = 900;
const MIN_RESUME_MS = 950;
const TAP_EXTEND_MS = 1800;

export interface TimeOfDayGreeting {
  /** Period-aware Vietnamese greeting shown in the main headline. */
  salutation: string;
  /** Playful companion line displayed in Dev-Bot's speech bubble for Act 1. */
  bubble: string;
}

/**
 * Maps an hour of the day (0–23) to a Vietnamese time-of-day salutation
 * and Dev-Bot opening line:
 * - 05:00–10:59: Chào buổi sáng
 * - 11:00–13:59: Chào buổi trưa
 * - 14:00–17:59: Chào buổi chiều
 * - 18:00–21:59: Chào buổi tối
 * - 22:00–04:59: Chào buổi tối (cú đêm)
 */
export function getTimeOfDayGreeting(
  hour: number,
  localeOrTranslator: Locale | Translator = DEFAULT_LOCALE
): TimeOfDayGreeting {
  const tr: Translator =
    typeof localeOrTranslator === "function"
      ? localeOrTranslator
      : getFallbackTranslator(localeOrTranslator);
  const normalized = ((Math.floor(hour) % 24) + 24) % 24;
  if (normalized >= 5 && normalized < 11) {
    return {
      salutation: tr("shellUi.welcome.salutationMorning"),
      bubble: tr("shellUi.welcome.bubbleMorning"),
    };
  }
  if (normalized >= 11 && normalized < 14) {
    return {
      salutation: tr("shellUi.welcome.salutationNoon"),
      bubble: tr("shellUi.welcome.bubbleNoon"),
    };
  }
  if (normalized >= 14 && normalized < 18) {
    return {
      salutation: tr("shellUi.welcome.salutationAfternoon"),
      bubble: tr("shellUi.welcome.bubbleAfternoon"),
    };
  }
  if (normalized >= 18 && normalized < 22) {
    return {
      salutation: tr("shellUi.welcome.salutationEvening"),
      bubble: tr("shellUi.welcome.bubbleEvening"),
    };
  }
  return {
    salutation: tr("shellUi.welcome.salutationEvening"),
    bubble: tr("shellUi.welcome.bubbleNight"),
  };
}

function getVietnamHour(): number {
  try {
    const formatted = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Ho_Chi_Minh",
      hour: "numeric",
      hourCycle: "h23",
    }).format(new Date());
    const parsed = Number.parseInt(formatted, 10);
    if (!Number.isNaN(parsed)) {
      return parsed % 24;
    }
  } catch {
    // Fallback to runtime local clock when ICU timezone data is unavailable
  }
  return new Date().getHours();
}

/**
 * Clean, zero-flash post-login welcome splash overlay (~3.5s, 3-act self-animation):
 *
 * - Supports `initialOpen` from SSR (`proxy.ts` `x-vn-welcome` header) AND instant
 *   `data-vn-welcome-pending="1"` Daylight veil so the underlying dashboard NEVER flashes.
 * - Automatically choreographs our 3D Clay Puppet Dev-Bot across 3 lively acts without clicking:
 *   Act 1 (continuous waving arm + blinking `> ^` LED eyes) -> Act 2 (dropping Sky Pixel Shades)
 *   -> Act 3 (Star eyes + animated Jetpack ignition + confetti), then smoothly lifts the curtain.
 * - Pauses auto-dismiss while hovering the center stage; always dismissible immediately via "Vào ngay" or `Esc`.
 * - Strips `?welcome=1` and clears storage/cookie so F5 never replays it; respects `prefers-reduced-motion`.
 */
export function LoginWelcomeSplash({
  userName,
  role = "candidate",
  roleLabel,
  durationMs = 3500,
  initialOpen = false,
}: LoginWelcomeSplashProps) {
  const { t } = useI18n();
  const [splashState, setSplashState] = React.useState<{
    phase: "hidden" | "visible" | "exiting";
    reducedMotion: boolean;
    salutation: string;
    bubbleText: string;
    manualBubble: boolean;
  }>(() => {
    const initialGreeting = getTimeOfDayGreeting(getVietnamHour(), t);
    return {
      phase: initialOpen ? "visible" : "hidden",
      reducedMotion: false,
      salutation: initialGreeting.salutation,
      bubbleText: initialGreeting.bubble,
      manualBubble: false,
    };
  });
  const [completedSteps, setCompletedSteps] = React.useState(0);
  const [isPaused, setIsPaused] = React.useState(false);

  const titleId = React.useId();
  const skipBtnRef = React.useRef<HTMLButtonElement | null>(null);
  const consumedRef = React.useRef(initialOpen);
  const dismissedRef = React.useRef(false);

  const remainingMsRef = React.useRef(durationMs);
  const startedAtRef = React.useRef<number | null>(null);
  const holdTimerRef = React.useRef<number | null>(null);
  const reducedMotionRef = React.useRef(false);

  const clearHoldTimer = React.useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  const dismiss = React.useCallback(
    (immediate = false) => {
      dismissedRef.current = true;
      clearHoldTimer();
      releaseLoginWelcomeVeil();
      setSplashState((current) => {
        if (current.phase === "hidden") {
          return current;
        }
        if (immediate || current.reducedMotion) {
          return { ...current, phase: "hidden" };
        }
        return current.phase === "visible" ? { ...current, phase: "exiting" } : current;
      });
    },
    [clearHoldTimer],
  );

  const startHoldTimer = React.useCallback(
    (ms: number) => {
      clearHoldTimer();
      if (dismissedRef.current) {
        return;
      }
      remainingMsRef.current = Math.max(200, ms);
      startedAtRef.current = Date.now();
      holdTimerRef.current = window.setTimeout(() => {
        holdTimerRef.current = null;
        startedAtRef.current = null;
        if (dismissedRef.current) {
          return;
        }
        if (reducedMotionRef.current) {
          dismissedRef.current = true;
          setSplashState((current) => ({ ...current, phase: "hidden" }));
        } else {
          setSplashState((current) =>
            current.phase === "visible" ? { ...current, phase: "exiting" } : current,
          );
        }
      }, remainingMsRef.current);
    },
    [clearHoldTimer],
  );

  // Initial one-shot consume + timer arm + clean veil release
  React.useEffect(() => {
    if (dismissedRef.current) {
      releaseLoginWelcomeVeil();
      return;
    }

    const clientTriggered = consumeLoginWelcome();
    if (clientTriggered) {
      consumedRef.current = true;
    }

    if (!consumedRef.current) {
      releaseLoginWelcomeVeil();
      return;
    }

    const prefersReduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    reducedMotionRef.current = prefersReduced;

    const autoHoldMs = prefersReduced
      ? Math.min(durationMs, REDUCED_MOTION_DURATION_MS)
      : durationMs;
    remainingMsRef.current = autoHoldMs;

    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled || dismissedRef.current) {
        return;
      }
      const clientGreeting = getTimeOfDayGreeting(new Date().getHours(), t);
      setSplashState((current) => ({
        phase: "visible",
        reducedMotion: prefersReduced,
        salutation: clientGreeting.salutation,
        bubbleText: current.manualBubble ? current.bubbleText : clientGreeting.bubble,
        manualBubble: current.manualBubble,
      }));
      if (prefersReduced) {
        setCompletedSteps(3);
      }
      startHoldTimer(autoHoldMs);
    });

    return () => {
      cancelled = true;
      clearHoldTimer();
    };
  }, [durationMs, startHoldTimer, clearHoldTimer, t]);

  // Release the root Daylight transition veil only once the real splash overlay is mounted
  React.useEffect(() => {
    if (splashState.phase === "visible") {
      releaseLoginWelcomeVeil();
    }
  }, [splashState.phase]);

  // Automatic 3-act choreography: advances checklist & puppet expressions without clicking
  React.useEffect(() => {
    if (splashState.phase !== "visible" || splashState.reducedMotion) {
      return;
    }

    const t1 = window.setTimeout(() => setCompletedSteps(1), 360);
    const t2 = window.setTimeout(() => setCompletedSteps(2), 1250);
    const t3 = window.setTimeout(() => setCompletedSteps(3), 2250);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [splashState.phase, splashState.reducedMotion]);

  // Unmount cleanly after curtain exit finishes
  React.useEffect(() => {
    if (splashState.phase !== "exiting") {
      return;
    }
    const timer = window.setTimeout(() => {
      dismissedRef.current = true;
      setSplashState((current) => ({ ...current, phase: "hidden" }));
    }, EXIT_ANIMATION_MS);
    return () => window.clearTimeout(timer);
  }, [splashState.phase]);

  // Keyboard accessibility: focus primary skip button & allow Escape to close immediately
  React.useEffect(() => {
    if (splashState.phase === "hidden") {
      return;
    }

    skipBtnRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        dismiss(true);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [splashState.phase, dismiss]);

  function handlePointerEnter() {
    if (splashState.phase !== "visible" || splashState.reducedMotion || dismissedRef.current) {
      return;
    }
    if (startedAtRef.current !== null) {
      const elapsed = Date.now() - startedAtRef.current;
      remainingMsRef.current = Math.max(MIN_RESUME_MS, remainingMsRef.current - elapsed);
      startedAtRef.current = null;
    }
    clearHoldTimer();
    setIsPaused(true);
  }

  function handlePointerLeave() {
    if (splashState.phase !== "visible" || splashState.reducedMotion || dismissedRef.current) {
      return;
    }
    setIsPaused(false);
    startHoldTimer(Math.max(MIN_RESUME_MS, remainingMsRef.current));
  }

  function handleMascotInteract(mood: Exclude<MascotMood, "idle">) {
    if (splashState.phase !== "visible" || dismissedRef.current) {
      return;
    }
    setSplashState((current) => ({
      ...current,
      bubbleText: t(COMBO_LINE_KEYS[mood]),
      manualBubble: true,
    }));
    if (!isPaused) {
      const elapsed = startedAtRef.current !== null ? Date.now() - startedAtRef.current : 0;
      const nextRemaining = Math.max(
        MIN_RESUME_MS,
        remainingMsRef.current - elapsed + TAP_EXTEND_MS,
      );
      startHoldTimer(nextRemaining);
    } else {
      remainingMsRef.current = Math.max(remainingMsRef.current, TAP_EXTEND_MS);
    }
  }

  if (splashState.phase === "hidden") {
    return null;
  }

  const { phase, reducedMotion, salutation, bubbleText, manualBubble } = splashState;
  const trimmedName = userName?.trim() ?? "";
  const greeting = trimmedName ? `${salutation}, ${trimmedName}!` : `${salutation}!`;
  const roleMeta = ROLE_CONFIG[role];

  // Self-animating 3-act puppet mood synchronized with progress ticks (no click required)
  const autoMood: MascotMood = reducedMotion
    ? "idle"
    : completedSteps >= 3
      ? "jetpack"
      : completedSteps >= 2
        ? "cool"
        : "idle";

  const displayBubble = manualBubble
    ? bubbleText
    : autoMood === "jetpack"
      ? t("shellUi.welcome.autoBubbleJetpack")
      : autoMood === "cool"
        ? t("shellUi.welcome.autoBubbleCool")
        : bubbleText;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid="login-welcome-splash"
      data-state={phase}
      data-paused={isPaused ? "true" : "false"}
      className={cn(
        "vn-splash-overlay fixed inset-0 z-50 flex flex-col items-center justify-between overflow-x-clip overflow-y-auto overscroll-contain bg-[#fafaf9] px-5 py-7 sm:px-10 sm:py-9",
        phase === "exiting" && "vn-splash-exiting",
      )}
    >
      {/* Clean, minimalist Daylight studio backdrop (zero visual clutter) */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="vn-splash-backdrop absolute -inset-10" />
        <div className="vn-splash-dots absolute inset-0 opacity-45" />
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="h-[420px] w-[420px] rounded-full border border-[#10B981]/14 bg-white/35 sm:h-[520px] sm:w-[520px]" />
        </div>
      </div>

      {/* Top Bar: Clean brand mark + role badge */}
      <header className="relative z-10 flex w-full max-w-[1120px] items-center justify-between gap-4">
        <div className="inline-flex items-center gap-2.5 rounded-full border border-[var(--border-default)] bg-white/90 px-4 py-1.5 shadow-[var(--shadow-crisp)]">
          <BrandMark variant="light" size={26} animated={false} />
          <BrandWordmark className="text-[17px] text-[var(--text-primary)]" />
        </div>

        <Badge variant={roleMeta.variant} className="px-3.5 py-1 text-xs font-semibold">
          {roleLabel ?? t(roleMeta.labelKey)}
        </Badge>
      </header>

      {/* Center Minimalist Stage */}
      <div
        onPointerEnter={handlePointerEnter}
        onPointerLeave={handlePointerLeave}
        className="vn-splash-card relative z-10 my-auto flex w-full max-w-[840px] flex-col items-center py-6 text-center"
      >
        <BrandMascot
          animated={!reducedMotion}
          size="xl"
          mood={autoMood}
          speechBubble={displayBubble}
          interactive
          onInteract={handleMascotInteract}
          className="mb-1"
        />

        <h2
          id={titleId}
          suppressHydrationWarning
          className="mt-2 max-w-[22ch] font-display text-3xl font-extrabold leading-[1.16] tracking-[-0.015em] text-[var(--text-primary)] sm:max-w-none sm:text-5xl"
        >
          {greeting}
        </h2>

        {/* 3 Clean Horizontal Readiness Pills */}
        <ul
          aria-label={t("shellUi.welcome.readinessAria")}
          className="mt-6 flex w-full max-w-[820px] flex-wrap items-center justify-center gap-2.5 sm:gap-3"
        >
          {roleMeta.stepKeys.map((stepKey, idx) => {
            const stepText = t(stepKey);
            const done = completedSteps > idx;
            return (
              <li
                key={stepText}
                data-done={done ? "true" : "false"}
                className={cn(
                  "inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs shadow-[var(--shadow-crisp)] transition-colors duration-200 sm:text-sm",
                  done
                    ? "border-[#a7f3d0] bg-white font-semibold text-[var(--text-primary)]"
                    : "border-[var(--border-default)] bg-white/75 text-[var(--text-muted)]",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors duration-200",
                    done
                      ? "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white"
                      : "border-[var(--border-strong)] bg-white",
                  )}
                >
                  {done ? <Check className="h-2.5 w-2.5" strokeWidth={3} /> : null}
                </span>
                <span>{stepText}</span>
              </li>
            );
          })}
        </ul>

        <div className="mt-7 flex flex-col items-center gap-2.5">
          <button
            ref={skipBtnRef}
            type="button"
            onClick={() => dismiss(true)}
            className={cn(
              buttonVariants({ variant: "default", size: "lg" }),
              "h-11 gap-2 rounded-full px-7 text-sm font-semibold shadow-[0_12px_28px_-10px_rgba(5,150,105,0.45)]",
            )}
          >
            <span>{t("shellUi.welcome.enterNow")}</span>
            <ArrowRight className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          </button>

          <p className="text-xs font-medium text-[var(--text-muted)]">
            {isPaused
              ? t("shellUi.welcome.pausedHint")
              : t("shellUi.welcome.openingHint")}
          </p>
        </div>
      </div>

      {/* Bottom Edge: Slim Tri-Tone Progress Track */}
      <footer className="relative z-10 flex w-full max-w-[480px] flex-col items-center pt-2">
        <div
          aria-hidden="true"
          className="h-1.5 w-full overflow-hidden rounded-full bg-black/[0.06]"
        >
          <div
            data-paused={isPaused ? "true" : "false"}
            className="vn-splash-progress h-full w-full rounded-full"
            style={
              {
                "--vn-splash-duration": `${durationMs}ms`,
              } as React.CSSProperties
            }
          />
        </div>
      </footer>
    </div>
  );
}
