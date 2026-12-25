"use client";

import Link from "next/link";
import { TechLogo } from "@/components/icons/tech-logos";
import { KineticMarquee } from "@/components/motion/kinetic-marquee";
import { getSkillCategoryTone } from "@/lib/brand-color";
import { cn } from "@/lib/utils";

export interface NeoMarqueeSkillLink {
  label: string;
  href: string;
  category?: string;
  jobsCount?: number;
}

/**
 * Single-row Tactile Neo-Craft tech-keycap marquee pinned at the base of the
 * homepage hero. Uses GPU-only CSS transform via KineticMarquee, pauses on
 * hover/focus-within, collapses to a static wrap under prefers-reduced-motion,
 * and disables Next.js prefetch to prevent viewport prefetch storms.
 */
export function NeoTechMarquee({
  label,
  skills,
}: {
  label: string;
  skills: NeoMarqueeSkillLink[];
}) {
  if (skills.length === 0) {
    return null;
  }

  const skillItems = skills.map((skill) => {
    const tone = getSkillCategoryTone(skill.category ?? skill.label, skill.label);
    return (
      <Link
        key={skill.href}
        href={skill.href}
        prefetch={false}
        className={cn(
          "inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-xl border-[1.5px] border-[#09090b]/18 bg-white px-3.5 text-sm font-semibold text-[var(--text-primary)] shadow-[0_2px_0_0_rgba(9,9,11,0.12)] transition-[transform,border-color,background-color,box-shadow] duration-150 hover:-translate-y-0.5 hover:border-[#09090b]/45 hover:shadow-[0_3px_0_0_rgba(9,9,11,0.16)] active:translate-y-0.5 active:shadow-[0_1px_0_0_rgba(9,9,11,0.12)]",
          tone.hoverLight,
        )}
      >
        <TechLogo name={skill.label} category={skill.category} className="h-4 w-4 shrink-0" />
        <span>{skill.label}</span>
        {skill.jobsCount && skill.jobsCount > 0 ? (
          <span className="rounded-md bg-[var(--bg-subtle)] px-1.5 py-0.5 text-xs font-semibold tabular-nums text-[var(--text-secondary)]">
            {skill.jobsCount}
          </span>
        ) : null}
      </Link>
    );
  });

  return (
    <KineticMarquee
      label={label}
      items={skillItems}
      durationSeconds={38}
      showControl={false}
      tone="light"
      listClassName="gap-2.5 pr-2.5 py-1.5"
    />
  );
}
