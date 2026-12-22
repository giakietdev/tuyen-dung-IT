"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Bookmark,
  Check,
  Clock,
  MapPin,
} from "lucide-react";
import { CompanyLogo } from "@/components/companies/company-logo";
import {
  FitGaugeDialIcon,
  SlaPulseStampIcon,
  VerifiedSealIcon,
} from "@/components/icons/craft-icons";
import { TechLogo } from "@/components/icons/tech-logos";
import { useI18n } from "@/components/i18n/locale-provider";
import { getPortfolioDemoBadgeLabel } from "@/lib/demo-showcase";
import { cn } from "@/lib/utils";

export interface HeroDeckJob {
  id: string;
  href: string;
  title: string;
  companyName: string;
  companySlug: string;
  companyLogoUrl: string | null;
  hasVerifiedDomain: boolean;
  isPortfolioDemo: boolean;
  locationLabel: string;
  salaryPrimary: string;
  salarySubtext: string;
  skills: Array<{ name: string; category?: string }>;
}

const DEFAULT_HERO_JOB: HeroDeckJob = {
  id: "demo-vng-fullstack",
  href: "/search?q=Next.js",
  title: "Senior Fullstack Engineer (Next.js / TypeScript)",
  companyName: "VNG Corporation",
  companySlug: "vng-corporation",
  companyLogoUrl: "/logos/companies/vng-corporation.svg",
  hasVerifiedDomain: true,
  isPortfolioDemo: true,
  locationLabel: "TP. Hồ Chí Minh · Hybrid",
  salaryPrimary: "45 – 65 triệu",
  salarySubtext: "Gross / tháng · Chuẩn Luật Thuế 2026",
  skills: [
    { name: "TypeScript", category: "language" },
    { name: "Next.js 16", category: "framework" },
    { name: "PostgreSQL", category: "database" },
    { name: "Docker", category: "cloud_devops" },
  ],
};

const SKILL_PILL_TONES = [
  "border-[#bae6fd] bg-[#f0f9ff] text-[#075985]",
  "border-[#bae6fd] bg-[#f0f9ff] text-[#075985]",
  "border-[#a7f3d0] bg-[#ecfdf5] text-[#065f46]",
  "border-[#fed7aa] bg-[#fff7ed] text-[#9a3412]",
] as const;

const HERO_AUTO_ROTATE_MS = 4500;

/**
 * Right-column asymmetric playful card deck for the Daylight Hero.
 * Rotates smoothly across live active jobs (pausing on hover, focus, or under
 * prefers-reduced-motion) alongside tactile floating stickers that gently track
 * mouse position via rAF-coalesced CSS variables.
 */
export function PlayfulHeroStage({ jobs }: { jobs?: HeroDeckJob[] }) {
  const { locale, t } = useI18n();
  const deckRef = React.useRef<HTMLDivElement>(null);
  const frameRef = React.useRef<number | null>(null);

  const defaultJob = React.useMemo<HeroDeckJob>(
    () => ({
      ...DEFAULT_HERO_JOB,
      locationLabel: t("homeUi.heroDefaultLocation"),
      salaryPrimary: t("homeUi.heroDefaultSalary"),
      salarySubtext: t("homeUi.heroDefaultSalarySub"),
    }),
    [t],
  );

  const slides = jobs && jobs.length > 0 ? jobs : [defaultJob];
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [isPaused, setIsPaused] = React.useState(false);
  const [savedIds, setSavedIds] = React.useState<Record<string, boolean>>({});

  const safeIndex = activeIndex % slides.length;
  const current: HeroDeckJob = slides[safeIndex] ?? defaultJob;
  const isCurrentSaved = Boolean(savedIds[current.id]);

  React.useEffect(() => {
    return () => {
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
      }
    };
  }, []);

  React.useEffect(() => {
    if (slides.length <= 1 || isPaused) {
      return;
    }
    if (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      !window.matchMedia("(prefers-reduced-motion: no-preference)").matches
    ) {
      return;
    }

    const timerId = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % slides.length);
    }, HERO_AUTO_ROTATE_MS);

    return () => {
      window.clearInterval(timerId);
    };
  }, [slides.length, isPaused]);

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse" || frameRef.current !== null) {
      return;
    }
    if (!window.matchMedia("(prefers-reduced-motion: no-preference)").matches) {
      return;
    }
    const { clientX, clientY } = event;
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = null;
      const deck = deckRef.current;
      if (!deck) {
        return;
      }
      const rect = deck.getBoundingClientRect();
      const nx = (clientX - rect.left) / Math.max(rect.width, 1) - 0.5;
      const ny = (clientY - rect.top) / Math.max(rect.height, 1) - 0.5;
      deck.style.setProperty("--px", `${Math.round(nx * 14)}px`);
      deck.style.setProperty("--py", `${Math.round(ny * 10)}px`);
    });
  }

  function handlePointerLeave() {
    setIsPaused(false);
    const deck = deckRef.current;
    if (deck) {
      deck.style.setProperty("--px", "0px");
      deck.style.setProperty("--py", "0px");
    }
  }

  function toggleSaveCurrent() {
    setSavedIds((prev) => ({
      ...prev,
      [current.id]: !prev[current.id],
    }));
  }

  return (
    <div
      ref={deckRef}
      onPointerMove={handlePointerMove}
      onPointerEnter={() => setIsPaused(true)}
      onPointerLeave={handlePointerLeave}
      onFocus={() => setIsPaused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setIsPaused(false);
        }
      }}
      aria-label={t("homeUi.heroStageAria")}
      className="vn-hero-deck relative mx-auto w-full max-w-[520px] pb-6 pt-5 sm:px-4 sm:pb-10 sm:pt-10"
    >
      {/* Subtle hand-drawn curved dashed arrow pointing toward focal card */}
      <svg
        aria-hidden="true"
        viewBox="0 0 76 52"
        fill="none"
        className="pointer-events-none absolute -left-4 top-2 hidden h-12 w-16 text-[var(--accent-sky)]/70 xl:block"
      >
        <path
          d="M6 10C22 6 42 12 58 34"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray="4 5"
        />
        <path
          d="M52 35L60 36L59 27"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      {/* Top-Right floating sticker: 90d SLA (Coral-Peach playful tilt) */}
      <div className="vn-parallax-near relative z-20 mb-3 flex justify-end sm:absolute sm:-right-3 sm:-top-3 sm:mb-0">
        <Link
          href="/companies"
          className="vn-float-a inline-flex items-center gap-2 rounded-2xl border border-[#fed7aa] bg-[#fff7ed]/95 px-3.5 py-2 text-xs font-semibold text-[var(--accent-coral-text)] shadow-[0_12px_28px_-14px_rgba(234,88,12,0.35)] backdrop-blur-sm transition-transform duration-300 hover:rotate-0 sm:rotate-[3deg]"
        >
          <SlaPulseStampIcon className="h-7 w-7" />
          <span className="flex flex-col gap-0.5 leading-snug">
            <span className="text-[13px] font-bold tabular-nums">94% · ~18h</span>
            <span className="text-xs font-medium text-[var(--accent-coral-text)]/85">
              {t("homeUi.heroSlaLabel")}
            </span>
          </span>
        </Link>
      </div>

      {/* Stacked card backdrop hinting at multiple rotating jobs */}
      <div className="relative z-10">
        {slides.length > 1 ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-3 -bottom-2.5 top-3 -z-10 hidden rounded-[22px] border border-[#e2e8f0]/80 bg-white/75 shadow-[0_14px_32px_-20px_rgba(15,23,42,0.14)] sm:block sm:rotate-[1.5deg]"
          />
        ) : null}

        {/* Main Focal Card: Auto-rotating Featured IT Opening with tactile Bookmark toy */}
        <div className="rounded-[22px] border border-[#e2e8f0] bg-white p-5 shadow-[0_28px_64px_-28px_rgba(15,23,42,0.18),0_0_0_1px_rgba(15,23,42,0.03)] transition-transform duration-300 sm:-rotate-[1.25deg] sm:hover:rotate-0">
          <div key={current.id} className="vn-hero-card-swap">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <CompanyLogo
                  name={current.companyName}
                  slug={current.companySlug}
                  logoUrl={current.companyLogoUrl}
                  size="md"
                  decorative
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
                      {current.companyName}
                    </span>
                    {current.hasVerifiedDomain ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#bae6fd] bg-[var(--accent-sky-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--accent-sky-text)]">
                        <VerifiedSealIcon className="h-3.5 w-3.5" />
                        Verified
                      </span>
                    ) : null}
                    {current.isPortfolioDemo ? (
                      <span className="rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                        {getPortfolioDemoBadgeLabel(locale)}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 flex items-center gap-1 text-xs text-[var(--text-muted)]">
                    <MapPin className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span className="truncate">{current.locationLabel}</span>
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={toggleSaveCurrent}
                aria-label={
                  isCurrentSaved ? t("homeUi.heroUnsaveDemoAria") : t("homeUi.heroSaveDemoAria")
                }
                className={cn(
                  "inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-colors duration-150",
                  isCurrentSaved
                    ? "vn-pop-confirm border-[#a7f3d0] bg-[#ecfdf5] text-[#065f46]"
                    : "border-[var(--border-default)] bg-[var(--bg-subtle)]/70 text-[var(--text-secondary)] hover:border-[#fdba74] hover:bg-[#fff7ed] hover:text-[var(--accent-coral-text)]"
                )}
              >
                {isCurrentSaved ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[var(--accent-primary)]" strokeWidth={2.25} aria-hidden="true" />
                    <span>{t("homeUi.heroSavedLabel")}</span>
                  </>
                ) : (
                  <>
                    <Bookmark className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    <span>{t("homeUi.heroSaveLabel")}</span>
                  </>
                )}
              </button>
            </div>

            <h2 className="mt-4 line-clamp-2 min-h-[3.25rem] font-display text-lg font-bold leading-relaxed tracking-[-0.008em] text-[var(--text-primary)]">
              {current.title}
            </h2>

            {/* Vivid Emerald Salary Pill */}
            <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#a7f3d0]/80 bg-[#ecfdf5]/70 px-4 py-3">
              <div className="space-y-0.5">
                <p className="text-lg font-bold tabular-nums text-[var(--accent-primary)]">
                  {current.salaryPrimary}
                </p>
                <p className="text-xs font-medium text-[#065f46]/85">
                  {current.salarySubtext}
                </p>
              </div>
              <Link
                href={current.href}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-semibold text-white transition-colors duration-150 hover:bg-[var(--accent-primary-hover)]"
              >
                <span>{t("homeUi.heroViewNow")}</span>
                <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
              </Link>
            </div>

            {/* Playful tech tags with real Tech Brand SVG Marks */}
            <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
              {current.skills.slice(0, 4).map((skill, idx) => (
                <span
                  key={skill.name}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium",
                    SKILL_PILL_TONES[idx % SKILL_PILL_TONES.length],
                  )}
                >
                  <TechLogo name={skill.name} category={skill.category} className="h-3.5 w-3.5" />
                  {skill.name}
                </span>
              ))}
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between gap-2 border-t border-[var(--border-default)]/80 pt-3 text-xs text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
              <Clock className="h-3.5 w-3.5 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
              {t("homeUi.heroOneClickFooter")}
            </span>
            {slides.length > 1 ? (
              <div className="flex items-center" role="group" aria-label={t("homeUi.heroCarouselAria")}>
                {slides.map((slide, idx) => {
                  const isActive = idx === safeIndex;
                  return (
                    <button
                      key={slide.id}
                      type="button"
                      onClick={() => setActiveIndex(idx)}
                      aria-label={t("homeUi.heroSlideAria", {
                        index: idx + 1,
                        title: slide.title,
                        company: slide.companyName,
                      })}
                      aria-current={isActive ? "true" : undefined}
                      className="inline-flex min-h-9 min-w-9 cursor-pointer items-center justify-center rounded-full"
                    >
                      <span
                        className={cn(
                          "block h-1.5 w-4 origin-center rounded-full transition-[transform,background-color] duration-200",
                          isActive
                            ? "scale-x-100 bg-[var(--accent-primary)]"
                            : "scale-x-[0.375] bg-[var(--border-strong)] hover:bg-[var(--text-muted)]",
                        )}
                      />
                    </button>
                  );
                })}
              </div>
            ) : (
              <span className="text-xs font-semibold tabular-nums text-[var(--accent-sky-text)]">
                {t("homeUi.heroTransparentBadge")}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Floating Stickers Row */}
      <div className="mt-3 grid grid-cols-1 gap-2.5 sm:mt-0 sm:block">
        {/* Bottom-Left Floating Sticker: AI JD-CV Fit (Sky tilt) */}
        <div className="vn-parallax-far relative z-20 sm:absolute sm:-bottom-2 sm:-left-3">
          <div className="vn-float-b flex items-center gap-2.5 rounded-2xl border border-[#bae6fd] bg-white/95 px-3.5 py-2.5 shadow-[0_14px_30px_-16px_rgba(2,132,199,0.32)] backdrop-blur-sm transition-transform duration-300 hover:rotate-0 sm:-rotate-[3deg]">
            <FitGaugeDialIcon className="h-9 w-9" />
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-bold tabular-nums text-[var(--accent-sky-text)]">
                  {t("homeUi.heroFitStickerTitle")}
                </span>
              </div>
              <p className="text-xs font-medium leading-snug text-[var(--text-muted)]">
                {t("homeUi.heroFitStickerSub")}
              </p>
            </div>
          </div>
        </div>

        {/* Bottom-Right Tiny Pill Sticker: Zero Ghost CV (Mint tilt) */}
        <div className="vn-parallax-near relative z-20 sm:absolute sm:-bottom-1 sm:right-2">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[#a7f3d0] bg-[#ecfdf5]/95 px-3 py-1.5 text-xs font-semibold text-[#065f46] shadow-[0_10px_24px_-14px_rgba(5,150,105,0.35)] transition-transform duration-300 hover:rotate-0 sm:rotate-[2.5deg]">
            <span className="h-2 w-2 rounded-full bg-[var(--accent-signal)]" aria-hidden="true" />
            <span>{t("homeUi.heroZeroGhostSticker")}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
