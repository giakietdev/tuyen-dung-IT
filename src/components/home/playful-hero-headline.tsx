"use client";

import * as React from "react";
import { useT } from "@/components/i18n/locale-provider";

const HERO_PHRASE_KEYS = [
  "homeUi.heroPhrase1",
  "homeUi.heroPhrase2",
  "homeUi.heroPhrase3",
] as const;
const ROTATE_INTERVAL_MS = 3400;

/**
 * Playful Startup Craft headline: static lead phrase + smoothly rotating
 * accent phrase underlined by a hand-drawn SVG highlighter swoosh.
 * Pauses automatically on hover/focus and stays static under
 * prefers-reduced-motion: reduce (always shows the first phrase on SSR).
 */
export function PlayfulHeroHeadline({ lead }: { lead: string }) {
  const t = useT();
  const [index, setIndex] = React.useState(0);
  const [paused, setPaused] = React.useState(false);

  React.useEffect(() => {
    if (paused) {
      return;
    }
    const motionQuery = window.matchMedia("(prefers-reduced-motion: no-preference)");
    if (!motionQuery.matches) {
      return;
    }

    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        setIndex((prev) => (prev + 1) % HERO_PHRASE_KEYS.length);
      }
    }, ROTATE_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [paused]);

  const activePhrase = t(HERO_PHRASE_KEYS[index] ?? HERO_PHRASE_KEYS[0]);

  return (
    <h1
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="font-display text-[clamp(2.15rem,4.1vw,3.45rem)] font-extrabold leading-[1.22] tracking-[-0.015em] text-[var(--text-primary)]"
    >
      <span className="block">{lead}</span>
      <span className="relative mt-1.5 inline-block">
        <span
          key={activePhrase}
          className="vn-word-swap inline-block bg-gradient-to-r from-[#059669] via-[#0284c7] to-[#0ea5e9] bg-clip-text text-transparent"
        >
          {activePhrase}
        </span>

        {/* Hand-drawn highlighter swoosh SVG (Notion / Figma craft motif) */}
        <svg
          aria-hidden="true"
          viewBox="0 0 280 18"
          fill="none"
          preserveAspectRatio="none"
          className="pointer-events-none absolute -bottom-2 left-0 h-3.5 w-full overflow-visible"
        >
          <path
            d="M4 12.5C62 4.5 148 3.5 275 10.5"
            stroke="url(#vn-hero-underline-grad)"
            strokeWidth="5"
            strokeLinecap="round"
            className="vn-scribble-path"
          />
          <defs>
            <linearGradient
              id="vn-hero-underline-grad"
              x1="4"
              y1="9"
              x2="275"
              y2="9"
              gradientUnits="userSpaceOnUse"
            >
              <stop stopColor="#34d399" stopOpacity="0.85" />
              <stop offset="0.55" stopColor="#38bdf8" stopOpacity="0.85" />
              <stop offset="1" stopColor="#fb923c" stopOpacity="0.85" />
            </linearGradient>
          </defs>
        </svg>

        {/* Tiny 4-point hand-drawn sparkle doodle */}
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          className="pointer-events-none absolute -right-6 -top-2.5 hidden h-5 w-5 text-[var(--accent-coral)] sm:block"
        >
          <path
            d="M12 2.5C12.5 8 16 11.5 21.5 12C16 12.5 12.5 16 12 21.5C11.5 16 8 12.5 2.5 12C8 11.5 11.5 8 12 2.5Z"
            fill="currentColor"
            fillOpacity="0.9"
          />
        </svg>
      </span>
    </h1>
  );
}
