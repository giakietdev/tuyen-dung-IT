"use client";

import * as React from "react";
import Image from "next/image";
import { useT } from "@/components/i18n/locale-provider";
import { cn } from "@/lib/utils";

export type MascotMood = "idle" | "cheer" | "cool" | "jetpack";

export interface BrandMascotProps {
  /** Enable 60fps 3D puppet motion, waving arm, blinking LED eyes & FX (reduced-motion safe). */
  animated?: boolean;
  /** Compact size for inline embeds, `lg` for medium stage, or `xl` for full-screen welcome stage. */
  size?: "md" | "lg" | "xl";
  /** Optional cartoon speech bubble popped above the mascot head. */
  speechBubble?: string | null;
  /** Optional externally choreographed mood (auto-driven by LoginWelcomeSplash acts). */
  mood?: MascotMood;
  /** Enable pointer 3D tilt, eye tracking inside the visor, and click-to-cheer combo. */
  interactive?: boolean;
  /** Fired whenever the user clicks the mascot (passes newly triggered mood & combo index 1..3). */
  onInteract?: (mood: Exclude<MascotMood, "idle">, comboStep: 1 | 2 | 3) => void;
  className?: string;
}

interface ConfettiPiece {
  id: string;
  shape: "pill" | "diamond" | "dot" | "ring" | "tri";
  color: string;
  tx: string;
  ty: string;
  rot: string;
  delay: string;
}

const CONFETTI_BURST: readonly ConfettiPiece[] = [
  { id: "c1", shape: "pill", color: "#10B981", tx: "-154px", ty: "-72px", rot: "-26deg", delay: "30ms" },
  { id: "c2", shape: "diamond", color: "#38BDF8", tx: "158px", ty: "-68px", rot: "40deg", delay: "60ms" },
  { id: "c3", shape: "dot", color: "#FB923C", tx: "-186px", ty: "14px", rot: "0deg", delay: "90ms" },
  { id: "c4", shape: "tri", color: "#FBBF24", tx: "190px", ty: "18px", rot: "22deg", delay: "110ms" },
  { id: "c5", shape: "ring", color: "#0284C7", tx: "-116px", ty: "76px", rot: "0deg", delay: "130ms" },
  { id: "c6", shape: "dot", color: "#059669", tx: "120px", ty: "72px", rot: "0deg", delay: "150ms" },
  { id: "c7", shape: "pill", color: "#FB923C", tx: "-68px", ty: "-96px", rot: "18deg", delay: "80ms" },
  { id: "c8", shape: "diamond", color: "#10B981", tx: "74px", ty: "-92px", rot: "-30deg", delay: "120ms" },
];

const CHEER_DURATION_MS = 920;
const SPECIAL_MOOD_DURATION_MS = 2800;
const MAX_LOOK_X = 5.2;
const MAX_LOOK_Y = 3.2;

/**
 * Animated 3D Clay Puppet VN.ITJobs Dev-Bot Mascot:
 * - Layered 3D matte-satin clay puppet (`devbot-puppet-body.webp` 23 KB + `devbot-puppet-arm.webp` 9 KB)
 * - Continuous 60fps waving 3D clay mitten arm pivoted cleanly behind the left shoulder (`origin-[82%_78%]`)
 * - Live glowing SVG LED Face mapped pixel-accurately inside the real glossy 3D Obsidian visor:
 *   blinking `> ^` LED eyes + Emerald smile (Act 1), animated dropping Sky Pixel Sunglasses (Act 2),
 *   and twinkling Star eye + open laugh + animated Tri-Tone Jetpack flame (Act 3)
 * - Supports automatic 3-act choreography via `mood` prop AND interactive click combo + 3D tilt tracking
 */
export function BrandMascot({
  animated = true,
  size = "lg",
  speechBubble,
  mood: controlledMood,
  interactive = false,
  onInteract,
  className,
}: BrandMascotProps) {
  const t = useT();
  const isXl = size === "xl";
  const isLarge = size === "lg" || isXl;

  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const stageRef = React.useRef<HTMLDivElement | null>(null);
  const moodTimerRef = React.useRef<number | null>(null);
  const rafIdRef = React.useRef<number | null>(null);

  const [burstKey, setBurstKey] = React.useState(0);
  const [overrideMood, setOverrideMood] = React.useState<MascotMood | null>(null);
  const [comboCount, setComboCount] = React.useState(0);

  const effectiveMood: MascotMood = overrideMood ?? controlledMood ?? "idle";
  const fxKey = `${effectiveMood}-${burstKey}`;

  const setLookOffset = React.useCallback((x: number, y: number) => {
    const el = rootRef.current;
    if (!el) {
      return;
    }
    const tiltY = (x / MAX_LOOK_X) * 13;
    const tiltX = -(y / MAX_LOOK_Y) * 9;
    el.style.setProperty("--vn-look-x", `${x.toFixed(2)}px`);
    el.style.setProperty("--vn-look-y", `${y.toFixed(2)}px`);
    el.style.setProperty("--vn-tilt-x", `${tiltX.toFixed(2)}deg`);
    el.style.setProperty("--vn-tilt-y", `${tiltY.toFixed(2)}deg`);
  }, []);

  React.useEffect(() => {
    return () => {
      if (moodTimerRef.current !== null) {
        window.clearTimeout(moodTimerRef.current);
      }
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
      }
    };
  }, []);

  // 60fps compositor-only 3D tilt + visor eye tracking via CSS custom properties (zero React re-renders)
  React.useEffect(() => {
    if (!interactive || !animated) {
      setLookOffset(0, 0);
      return;
    }

    const prefersReduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReduced) {
      setLookOffset(0, 0);
      return;
    }

    let pendingX = 0;
    let pendingY = 0;

    const flushLook = () => {
      rafIdRef.current = null;
      const stage = stageRef.current;
      if (!stage) {
        return;
      }
      const rect = stage.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) {
        return;
      }
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = pendingX - cx;
      const dy = pendingY - cy;
      const nx = Math.max(-1, Math.min(1, dx / 260));
      const ny = Math.max(-1, Math.min(1, dy / 220));
      setLookOffset(nx * MAX_LOOK_X, ny * MAX_LOOK_Y);
    };

    const onPointerMove = (event: PointerEvent) => {
      pendingX = event.clientX;
      pendingY = event.clientY;
      if (rafIdRef.current === null) {
        rafIdRef.current = window.requestAnimationFrame(flushLook);
      }
    };

    const onPointerLeave = () => {
      setLookOffset(0, 0);
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("blur", onPointerLeave);
    document.addEventListener("mouseleave", onPointerLeave);

    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("blur", onPointerLeave);
      document.removeEventListener("mouseleave", onPointerLeave);
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [interactive, animated, setLookOffset]);

  function handleCheer() {
    const nextCombo = ((comboCount % 3) + 1) as 1 | 2 | 3;
    const nextMood: Exclude<MascotMood, "idle"> =
      nextCombo === 1 ? "cheer" : nextCombo === 2 ? "cool" : "jetpack";

    setComboCount(nextCombo);
    setOverrideMood(nextMood);
    setBurstKey((prev) => prev + 1);

    if (moodTimerRef.current !== null) {
      window.clearTimeout(moodTimerRef.current);
    }
    moodTimerRef.current = window.setTimeout(() => {
      setOverrideMood(null);
      moodTimerRef.current = null;
    }, nextMood === "cheer" ? CHEER_DURATION_MS : SPECIAL_MOOD_DURATION_MS);

    onInteract?.(nextMood, nextCombo);
  }

  const isCheering = effectiveMood !== "idle";
  const isCool = effectiveMood === "cool";
  const isJetpack = effectiveMood === "jetpack";

  const characterBoxClass = isXl
    ? "h-[236px] w-[236px] sm:h-[296px] sm:w-[296px]"
    : isLarge
      ? "h-[184px] w-[184px] sm:h-[204px] sm:w-[204px]"
      : "h-[132px] w-[132px]";

  const mascotCharacter = (
    <div
      ref={stageRef}
      data-testid="brand-mascot-3d-stage"
      className={cn(
        "relative z-10 inline-flex shrink-0 items-center justify-center overflow-visible",
        characterBoxClass,
      )}
    >
      {/* Re-triggerable cartoon shockwave ring & puff ("poof!") clouds on mood shift */}
      <div
        key={`fx-${fxKey}`}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-visible"
      >
        <span
          className={cn(
            "vn-mascot-shockwave absolute h-36 w-36 rounded-full border-2 sm:h-44 sm:w-44",
            isCool
              ? "border-[#38BDF8]/65"
              : isJetpack
                ? "border-[#FB923C]/70"
                : "border-[#10B981]/55",
          )}
        />
        <svg
          viewBox="0 0 48 30"
          fill="none"
          className="vn-mascot-poof-left absolute bottom-6 left-4 h-7 w-11 sm:bottom-7 sm:left-6 sm:h-8 sm:w-12"
        >
          <path
            d="M12 24H37C41.4 24 45 20.6 45 16.4C45 12.5 42 9.3 38.2 8.9C36.9 4.4 32.7 1 27.6 1C22.2 1 17.8 4.9 16.9 10.1C15.8 9.6 14.5 9.3 13.2 9.3C8.7 9.3 5 12.7 5 16.9C5 20.8 8.1 24 12 24Z"
            fill="#FFFFFF"
            fillOpacity="0.92"
            stroke="#BAE6FD"
            strokeWidth="1.8"
          />
        </svg>
        <svg
          viewBox="0 0 48 30"
          fill="none"
          className="vn-mascot-poof-right absolute bottom-6 right-4 h-7 w-11 sm:bottom-7 sm:right-6 sm:h-8 sm:w-12"
        >
          <path
            d="M12 24H37C41.4 24 45 20.6 45 16.4C45 12.5 42 9.3 38.2 8.9C36.9 4.4 32.7 1 27.6 1C22.2 1 17.8 4.9 16.9 10.1C15.8 9.6 14.5 9.3 13.2 9.3C8.7 9.3 5 12.7 5 16.9C5 20.8 8.1 24 12 24Z"
            fill="#FFFFFF"
            fillOpacity="0.92"
            stroke="#A7F3D0"
            strokeWidth="1.8"
          />
        </svg>
      </div>

      {/* Comic vertical speedlines flanking Dev-Bot in Act 3 / Combo 3 Turbo Jetpack */}
      {isJetpack ? (
        <svg
          aria-hidden="true"
          data-testid="brand-mascot-jetpack"
          viewBox="0 0 220 220"
          fill="none"
          className="vn-mascot-speedlines pointer-events-none absolute inset-0 h-full w-full overflow-visible"
        >
          <path
            d="M16 42V94M28 118V166M204 38V92M192 114V162"
            stroke="#38BDF8"
            strokeOpacity="0.72"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <path
            d="M8 96V132M212 92V128"
            stroke="#FB923C"
            strokeOpacity="0.65"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
        </svg>
      ) : null}

      {/* Soft Tri-Tone pedestal reflection + dynamic oval ground shadow synced 1:1 (2.4s) with float */}
      <div
        aria-hidden="true"
        data-testid="brand-mascot-floor-glow"
        className={cn(
          "vn-mascot-floor-glow pointer-events-none absolute bottom-1 h-6 w-40 rounded-full blur-md sm:bottom-1.5 sm:h-7 sm:w-48",
          isCool
            ? "bg-[#38BDF8]/30"
            : isJetpack
              ? "bg-[#FB923C]/35"
              : "bg-[#10B981]/28",
        )}
      />
      <div
        aria-hidden="true"
        className="vn-mascot-shadow pointer-events-none absolute bottom-2 h-3.5 w-28 rounded-full bg-[#09090B]/12 blur-[2px] sm:bottom-2.5 sm:h-4 sm:w-36"
      />

      {/* Floating + 3D perspective-tilted Multi-Part 3D Clay Puppet */}
      <div className="vn-mascot-body relative z-10 h-full w-full">
        <div
          className="vn-mascot-3d-tilt relative h-full w-full"
          data-testid={isCool ? "brand-mascot-sunglasses" : "brand-mascot-headphones"}
        >
          {/* Back Layer (z-[4]): Animated Tri-Tone Jetpack Flame beneath floating capsule in Act 3 */}
          {isJetpack ? (
            <div
              aria-hidden="true"
              data-testid="brand-mascot-thruster-aura"
              className="pointer-events-none absolute bottom-[2%] left-1/2 z-[4] flex -translate-x-1/2 flex-col items-center"
            >
              <span className="vn-mascot-jetpack-aura absolute top-1 h-12 w-20 rounded-full bg-[radial-gradient(circle,rgba(251,146,60,0.52)_0%,rgba(251,191,36,0.28)_50%,transparent_75%)] blur-[4px]" />
              <svg
                viewBox="0 0 64 72"
                fill="none"
                className="vn-mascot-thruster-flame relative h-14 w-12 sm:h-16 sm:w-14"
              >
                <defs>
                  <linearGradient id="vn-puppet-flame-outer" x1="32" y1="2" x2="32" y2="68" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#10B981" />
                    <stop offset="38%" stopColor="#FBBF24" />
                    <stop offset="100%" stopColor="#EA580C" />
                  </linearGradient>
                  <linearGradient id="vn-puppet-flame-core" x1="32" y1="6" x2="32" y2="48" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#FFFFFF" />
                    <stop offset="60%" stopColor="#FEF08A" />
                    <stop offset="100%" stopColor="#FB923C" stopOpacity="0.2" />
                  </linearGradient>
                </defs>
                <path
                  d="M32 68C16 52 10 34 15 16C18 8 24 4 32 4C40 4 46 8 49 16C54 34 48 52 32 68Z"
                  fill="url(#vn-puppet-flame-outer)"
                />
                <path
                  d="M32 50C23 40 20 28 23 17C25 11 28 8 32 8C36 8 39 11 41 17C44 28 41 40 32 50Z"
                  fill="url(#vn-puppet-flame-core)"
                />
              </svg>
            </div>
          ) : null}

          {/* Mid-Back Layer (z-[5]): Detached 3D Clay Waving Arm pivoted smoothly behind left shoulder */}
          <div
            data-testid="brand-mascot-waving-arm"
            className="vn-puppet-arm-wrap pointer-events-none absolute left-[14.5%] top-[47%] z-[5] h-[26%] w-[26%] origin-[82%_78%]"
          >
            <Image
              src="/images/mascot/devbot-puppet-arm.webp"
              alt=""
              width={256}
              height={256}
              priority
              unoptimized
              draggable={false}
              className="h-full w-full select-none object-contain drop-shadow-[0_6px_10px_rgba(9,9,11,0.10)]"
            />
          </div>

          {/* Core Layer (z-10): 3D Clay Base Body with Blank Glossy Obsidian Visor */}
          <div
            data-testid="brand-mascot-puppet-body"
            className="relative z-10 h-full w-full"
          >
            <Image
              src="/images/mascot/devbot-puppet-body.webp"
              alt=""
              width={512}
              height={512}
              priority
              unoptimized
              draggable={false}
              className="h-full w-full select-none object-contain drop-shadow-[0_14px_22px_rgba(9,9,11,0.12)]"
            />
          </div>

          {/* Front Visor Layer (z-20): Pixel-measured glossy glass window with Live Animated SVG LED Face */}
          <div
            aria-hidden="true"
            data-testid="brand-mascot-visor-face"
            className="pointer-events-none absolute left-[29.5%] top-[26.2%] z-20 h-[26.4%] w-[40.8%] overflow-hidden rounded-[38%]"
          >
            {/* Subtle breathing LED backlight inside visor */}
            <span
              className={cn(
                "vn-mascot-visor-aura absolute inset-0 rounded-[38%]",
                isCool
                  ? "bg-[radial-gradient(ellipse_at_center,rgba(56,189,248,0.24),transparent_72%)]"
                  : isJetpack
                    ? "bg-[radial-gradient(ellipse_at_center,rgba(16,185,129,0.24),transparent_72%)]"
                    : "bg-[radial-gradient(ellipse_at_center,rgba(56,189,248,0.18),transparent_72%)]",
              )}
            />

            {/* Live animated glowing SVG LED Eyes & Expressions (pointer-tracked & auto-blinking) */}
            <svg
              viewBox="0 0 120 78"
              fill="none"
              className="vn-mascot-face-track relative h-full w-full"
            >
              <defs>
                <filter id="vn-led-glow" x="-30%" y="-30%" width="160%" height="160%">
                  <feGaussianBlur stdDeviation="2.1" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              {isCool ? (
                /* Act 2 / Combo 2: Dropping glowing Sky Pixel Sunglasses + confident Emerald smirk */
                <g className="vn-mascot-shades" filter="url(#vn-led-glow)">
                  {/* Left pixel lens */}
                  <rect x="16" y="19" width="38" height="24" rx="6" fill="#082F49" stroke="#38BDF8" strokeWidth="3.5" />
                  <path d="M23 36L31 24M33 36L41 24" stroke="#E0F2FE" strokeWidth="2.8" strokeLinecap="round" opacity="0.9" />
                  {/* Bridge */}
                  <path d="M54 27H66" stroke="#38BDF8" strokeWidth="4" strokeLinecap="round" />
                  {/* Right pixel lens */}
                  <rect x="66" y="19" width="38" height="24" rx="6" fill="#082F49" stroke="#38BDF8" strokeWidth="3.5" />
                  <path d="M73 36L81 24M83 36L91 24" stroke="#E0F2FE" strokeWidth="2.8" strokeLinecap="round" opacity="0.9" />
                  {/* Confident cool Emerald smirk */}
                  <path
                    d="M49 56C56 61.5 67 60 73 53.5"
                    stroke="#34D399"
                    strokeWidth="4.6"
                    strokeLinecap="round"
                  />
                </g>
              ) : isJetpack ? (
                /* Act 3 / Combo 3: Glowing `>` eye + sparkling Sky 4-point Star eye + wide Emerald laugh */
                <g filter="url(#vn-led-glow)">
                  <g className="vn-mascot-eyes">
                    <path
                      d="M27 22L44 32L27 42"
                      stroke="#E0F2FE"
                      strokeWidth="6.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M84 18L88.2 28.2L98.5 32L88.2 35.8L84 46L79.8 35.8L69.5 32L79.8 28.2L84 18Z"
                      fill="#7DD3FC"
                      stroke="#E0F2FE"
                      strokeWidth="1.4"
                      strokeLinejoin="round"
                    />
                  </g>
                  {/* Wide joyful open Emerald laugh */}
                  <path
                    d="M45 50H75C75 61 68 67 60 67C52 67 45 61 45 50Z"
                    fill="#34D399"
                  />
                  <path
                    d="M52 57C55 61 65 61 68 57"
                    stroke="#064E3B"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                  />
                </g>
              ) : (
                /* Act 1 / Idle & Cheer: Brand signature glowing `> ^` blinking LED eyes + Emerald smile */
                <g filter="url(#vn-led-glow)">
                  <g className="vn-mascot-eyes">
                    {/* Left `>` dev chevron eye */}
                    <path
                      d="M27 23L44 33L27 43"
                      stroke="#E0F2FE"
                      strokeWidth="6.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {/* Right happy curved `^` eye */}
                    <path
                      d="M73 39C73 28 94 28 94 39"
                      stroke="#E0F2FE"
                      strokeWidth="6.2"
                      strokeLinecap="round"
                    />
                  </g>
                  {/* Glowing Signal Emerald welcoming smile */}
                  <path
                    d="M46 54C52 62.5 68 62.5 74 54"
                    stroke="#34D399"
                    strokeWidth="5.2"
                    strokeLinecap="round"
                  />
                </g>
              )}
            </svg>

            {/* Studio glass reflection sheen sweeping across the glossy 3D visor */}
            <span
              data-testid="brand-mascot-visor-sheen"
              className="vn-mascot-visor-sheen-bar absolute -inset-y-2 left-0 w-9 bg-gradient-to-r from-transparent via-white/45 to-transparent"
            />
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div
      ref={rootRef}
      data-testid="brand-mascot"
      data-animate={animated ? "true" : "false"}
      data-cheering={isCheering ? "true" : "false"}
      data-mood={effectiveMood}
      data-combo={String(comboCount)}
      className={cn(
        "vn-mascot relative inline-flex select-none flex-col items-center justify-center",
        isXl
          ? "min-h-[280px] w-full max-w-[360px] sm:min-h-[346px] sm:max-w-[420px]"
          : isLarge
            ? "min-h-[214px] w-[260px] sm:min-h-[236px] sm:w-[290px]"
            : "min-h-[144px] w-[190px]",
        className,
      )}
    >
      {/* Animated cartoon speech bubble */}
      {speechBubble ? (
        <div
          key={speechBubble}
          data-testid="brand-mascot-bubble"
          className={cn(
            "vn-mascot-bubble relative z-20 mb-3 inline-flex items-center rounded-2xl border bg-white font-semibold shadow-[0_10px_26px_-10px_rgba(5,150,105,0.34)]",
            isCool
              ? "border-[#bae6fd] text-[#075985]"
              : isJetpack
                ? "border-[#fed7aa] text-[#9a3412]"
                : "border-[#a7f3d0] text-[#065f46]",
            isXl ? "px-4 py-2 text-sm sm:px-5 sm:py-2.5 sm:text-[15px]" : "px-3.5 py-1.5 text-xs",
          )}
        >
          <span>{speechBubble}</span>
          <span
            aria-hidden="true"
            className={cn(
              "absolute -bottom-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rotate-45 border-b border-r bg-white",
              isCool
                ? "border-[#bae6fd]"
                : isJetpack
                  ? "border-[#fed7aa]"
                  : "border-[#a7f3d0]",
            )}
          />
        </div>
      ) : null}

      <div
        className={cn(
          "relative inline-flex items-center justify-center",
          isXl
            ? "h-[244px] w-full sm:h-[304px]"
            : isLarge
              ? "h-[192px] w-full sm:h-[212px]"
              : "h-[138px] w-full",
        )}
      >
        {/* Celebratory Tri-Tone confetti burst (only pops on Act 3 / click cheer) */}
        {isCheering ? (
          <div
            key={`confetti-${fxKey}`}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-visible"
          >
            {CONFETTI_BURST.map((piece) => (
              <span
                key={piece.id}
                className="vn-mascot-confetti-piece absolute"
                style={
                  {
                    "--vn-tx": piece.tx,
                    "--vn-ty": piece.ty,
                    "--vn-rot": piece.rot,
                    "--vn-delay": piece.delay,
                  } as React.CSSProperties
                }
              >
                {piece.shape === "pill" ? (
                  <span
                    className="block h-1.5 w-3.5 rounded-full"
                    style={{ backgroundColor: piece.color }}
                  />
                ) : null}
                {piece.shape === "diamond" ? (
                  <span
                    className="block h-2.5 w-2.5 rounded-[2px]"
                    style={{ backgroundColor: piece.color }}
                  />
                ) : null}
                {piece.shape === "dot" ? (
                  <span
                    className="block h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: piece.color }}
                  />
                ) : null}
                {piece.shape === "ring" ? (
                  <span
                    className="block h-2.5 w-2.5 rounded-full border-2"
                    style={{ borderColor: piece.color }}
                  />
                ) : null}
                {piece.shape === "tri" ? (
                  <svg viewBox="0 0 12 12" className="h-3 w-3" fill="none">
                    <path d="M6 1L11 10H1L6 1Z" fill={piece.color} />
                  </svg>
                ) : null}
              </span>
            ))}
          </div>
        ) : null}

        {/* Core 3D Puppet Character (clickable bonus bounce & mood cycle when interactive) */}
        {interactive ? (
          <button
            type="button"
            onClick={handleCheer}
            aria-label={t("miscFull.mascotCheerAria")}
            title={t("miscFull.mascotCheerTitle")}
            className="group relative z-10 inline-flex cursor-pointer items-center justify-center rounded-3xl p-1 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent-primary)]"
          >
            {mascotCharacter}
          </button>
        ) : (
          mascotCharacter
        )}
      </div>
    </div>
  );
}
