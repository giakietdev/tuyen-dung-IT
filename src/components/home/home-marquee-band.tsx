"use client";

import type { ComponentType } from "react";
import Link from "next/link";
import {
  CopilotCompassMark,
  DuotoneBlindMark,
  DuotoneChatMark,
  DuotoneDnsMark,
  DuotoneKanbanMark,
  DuotoneSalaryMark,
  DuotoneSlaMark,
  PlayfulTouchIcon,
  VerifiedSealIcon,
  type CraftIconProps,
} from "@/components/icons/craft-icons";
import { useT } from "@/components/i18n/locale-provider";
import { TechLogo } from "@/components/icons/tech-logos";
import { KineticMarquee } from "@/components/motion/kinetic-marquee";
import { getSkillCategoryTone } from "@/lib/brand-color";
import type { MessageKey } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface MarqueeSkillLink {
  label: string;
  href: string;
  category?: string;
}

const TRUST_SIGNALS: ReadonlyArray<{ labelKey: MessageKey; icon: ComponentType<CraftIconProps> }> = [
  { labelKey: "homeUi.marqueeSalary", icon: DuotoneSalaryMark },
  { labelKey: "homeUi.marqueeDns", icon: DuotoneDnsMark },
  { labelKey: "homeUi.marqueeSla", icon: DuotoneSlaMark },
  { labelKey: "homeUi.marqueeAts", icon: DuotoneKanbanMark },
  { labelKey: "homeUi.marqueeBlind", icon: DuotoneBlindMark },
  { labelKey: "homeUi.marqueeChat", icon: DuotoneChatMark },
  { labelKey: "homeUi.marqueeApply", icon: PlayfulTouchIcon },
  { labelKey: "homeUi.marqueeFit", icon: CopilotCompassMark },
  { labelKey: "homeUi.marqueeVerified", icon: VerifiedSealIcon },
];

/**
 * Two counter-directional Daylight marquee rows: row 1 (skills -> filtered job
 * links) drifts left-to-right, row 2 (trust signals) right-to-left. Both pause
 * automatically on pointer hover / keyboard focus and stop under
 * prefers-reduced-motion: reduce.
 */
export function HomeMarqueeBand({ skills }: { skills: MarqueeSkillLink[] }) {
  const t = useT();
  const skillItems = skills.map((skill) => {
    const tone = getSkillCategoryTone(skill.category ?? skill.label, skill.label);
    return (
      <Link
        key={skill.href}
        href={skill.href}
        className={cn(
          "inline-flex h-10 items-center gap-2 rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 text-sm font-medium whitespace-nowrap text-[var(--text-primary)] shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-[border-color,box-shadow,transform] duration-150 hover:-translate-y-0.5 hover:shadow-sm",
          tone.hoverLight,
        )}
      >
        <TechLogo name={skill.label} category={skill.category} className="h-4 w-4" />
        {skill.label}
      </Link>
    );
  });

  const trustItems = TRUST_SIGNALS.map(({ labelKey, icon: Icon }) => (
    <span
      key={labelKey}
      className="inline-flex h-9 items-center gap-2 px-2 text-sm font-medium whitespace-nowrap text-[var(--text-secondary)]"
    >
      <Icon className="h-4 w-4" />
      {t(labelKey)}
    </span>
  ));

  return (
    <div className="flex flex-col gap-3">
      <KineticMarquee
        label={t("home.skillsMarquee")}
        items={skillItems}
        reverse
        durationSeconds={36}
        showControl={false}
        tone="light"
      />
      <KineticMarquee
        label={t("home.trustMarquee")}
        items={trustItems}
        durationSeconds={42}
        showControl={false}
        tone="light"
        listClassName="gap-6 pr-6"
      />
    </div>
  );
}
