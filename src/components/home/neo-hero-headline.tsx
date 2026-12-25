"use client";

import * as React from "react";
import { useT } from "@/components/i18n/locale-provider";
import { cn } from "@/lib/utils";

const HERO_PHRASE_KEYS = [
  "homeUi.heroPhrase1",
  "homeUi.heroPhrase2",
  "homeUi.heroPhrase3",
] as const;

const STAMP_STYLES = [
  "bg-gradient-to-r from-[#059669] to-[#10b981] text-white shadow-[0_10px_24px_-8px_rgba(5,150,105,0.5)]",
  "bg-gradient-to-r from-[#0284c7] to-[#0ea5e9] text-white shadow-[0_10px_24px_-8px_rgba(2,132,199,0.5)]",
  "bg-gradient-to-r from-[#ea580c] to-[#f97316] text-white shadow-[0_10px_24px_-8px_rgba(234,88,12,0.48)]",
] as const;

const ROTATE_INTERVAL_MS = 3400;

/**
 * Tactile Neo-Craft Hero Headline: static lead line paired with a rotating
 * high-contrast solid stamp pill (Emerald -> Sky -> Coral).
 * Pauses automatically on hover/focus and remains static when
 * prefers-reduced-motion is not set to no-preference.
 */
export function NeoHeroHeadline({ lead }: { lead: string }) {
  const t = useT();
  const [index, setIndex] = React.useState(0);
  const [paused, setPaused] = React.useState(false);

  React.useEffect(() => {
    if (paused || typeof window.matchMedia !== "function") {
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

  const safeIndex = index % HERO_PHRASE_KEYS.length;
  const activeKey = HERO_PHRASE_KEYS[safeIndex] ?? HERO_PHRASE_KEYS[0];
  const activePhrase = t(activeKey);
  const activeStampClass = STAMP_STYLES[safeIndex] ?? STAMP_STYLES[0];

  return (
    <h1
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="font-display text-[clamp(2.2rem,4.3vw,3.55rem)] font-extrabold leading-[1.15] tracking-[-0.02em] text-[var(--text-primary)]"
    >
      <span className="block">{lead}</span>
      <span className="mt-2.5 inline-flex flex-wrap items-center">
        <span
          key={activeKey}
          className={cn(
            "vn-stamp-swap inline-flex items-center rounded-xl px-3.5 py-1 leading-[1.12]",
            activeStampClass,
          )}
        >
          {activePhrase}
        </span>
      </span>
    </h1>
  );
}
