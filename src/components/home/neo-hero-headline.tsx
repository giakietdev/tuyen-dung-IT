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
  "border-2 border-[#059669] bg-[#ecfdf5] text-[#065f46] shadow-[0_3px_0_0_#059669]",
  "border-2 border-[#0284c7] bg-[#e0f2fe] text-[#075985] shadow-[0_3px_0_0_#0284c7]",
  "border-2 border-[#ea580c] bg-[#fff7ed] text-[#9a3412] shadow-[0_3px_0_0_#ea580c]",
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
