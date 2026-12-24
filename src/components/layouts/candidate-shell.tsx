"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CopilotCompassMark,
  NavApplicationsCraftIcon,
  NavCvVaultCraftIcon,
  NavInvitesCraftIcon,
  NavOverviewCraftIcon,
  NavPrivacyCraftIcon,
  NavProfileCraftIcon,
  NavReviewsCraftIcon,
  NavSavedCraftIcon,
  NavSecurityCraftIcon,
} from "@/components/icons/craft-icons";
import { BrandMark, BrandWordmark } from "@/components/brand/brand-mark";
import { SignOutButton } from "@/components/layouts/sign-out-button";
import { Badge } from "@/components/ui/badge";
import {
  LazyCopilotDrawer,
  preloadCopilotDrawer,
} from "@/features/ai/components/lazy-copilot-drawer";
import { NotificationBell } from "@/features/notifications/components/notification-bell";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { useT } from "@/components/i18n/locale-provider";
import { cn } from "@/lib/utils";

const DynamicLoginWelcomeSplash = dynamic(
  () => import("@/components/motion/login-welcome-splash").then((mod) => mod.LoginWelcomeSplash),
  { ssr: false },
);

export interface CandidateShellUser {
  name: string;
  email: string;
}

export interface CandidateShellProps {
  children: React.ReactNode;
  user: CandidateShellUser;
  currentPath?: string;
  initialWelcomeOpen?: boolean;
  initialUnreadNotificationsCount?: number;
}

type NavTone = "emerald" | "sky" | "coral";

const NAV_ACTIVE_TONE_CLASSES: Record<NavTone, string> = {
  emerald:
    "border-[#a7f3d0] bg-[var(--accent-primary-soft)] text-[var(--status-success-text)] shadow-[0_1px_2px_rgba(5,150,105,0.10)]",
  sky: "border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[var(--accent-sky-text)] shadow-[0_1px_2px_rgba(2,132,199,0.10)]",
  coral:
    "border-[#fed7aa] bg-[var(--accent-coral-soft)] text-[var(--accent-coral-text)] shadow-[0_1px_2px_rgba(234,88,12,0.10)]",
};

interface CandidateNavItem {
  href: string;
  labelKey:
    | "candidate.overview"
    | "candidate.profileAndCv"
    | "candidate.cvVault"
    | "candidate.applications"
    | "candidate.invites"
    | "candidate.saved"
    | "candidate.reviews"
    | "candidate.privacy"
    | "candidate.security";
  icon: React.ComponentType<{ className?: string }>;
  tone: NavTone;
  exact?: boolean;
  matchPrefixes?: readonly string[];
}

const CANDIDATE_NAV_ITEMS: readonly CandidateNavItem[] = [
  {
    href: "/candidate",
    labelKey: "candidate.overview",
    icon: NavOverviewCraftIcon,
    tone: "emerald",
    exact: true,
  },
  {
    href: "/candidate/profile",
    labelKey: "candidate.profileAndCv",
    icon: NavProfileCraftIcon,
    tone: "emerald",
  },
  {
    href: "/candidate/cvs",
    labelKey: "candidate.cvVault",
    icon: NavCvVaultCraftIcon,
    tone: "sky",
  },
  {
    href: "/candidate/applications",
    labelKey: "candidate.applications",
    icon: NavApplicationsCraftIcon,
    tone: "coral",
  },
  {
    href: "/candidate/invites",
    labelKey: "candidate.invites",
    icon: NavInvitesCraftIcon,
    tone: "sky",
  },
  {
    href: "/candidate/saved",
    labelKey: "candidate.saved",
    icon: NavSavedCraftIcon,
    tone: "coral",
    matchPrefixes: ["/candidate/saved", "/candidate/following", "/candidate/alerts"],
  },
  {
    href: "/candidate/reviews",
    labelKey: "candidate.reviews",
    icon: NavReviewsCraftIcon,
    tone: "emerald",
  },
  {
    href: "/candidate/settings/privacy",
    labelKey: "candidate.privacy",
    icon: NavPrivacyCraftIcon,
    tone: "coral",
  },
  {
    href: "/candidate/settings/security",
    labelKey: "candidate.security",
    icon: NavSecurityCraftIcon,
    tone: "emerald",
  },
];

export function isCandidateNavActive(
  activePath: string,
  item: Pick<CandidateNavItem, "href" | "exact" | "matchPrefixes">,
): boolean {
  if (item.exact) {
    return activePath === item.href;
  }
  const prefixes = item.matchPrefixes ?? [item.href];
  return prefixes.some((prefix) => activePath === prefix || activePath.startsWith(`${prefix}/`));
}

export function CandidateShell({
  children,
  user,
  currentPath,
  initialWelcomeOpen = false,
  initialUnreadNotificationsCount = 0,
}: CandidateShellProps) {
  const t = useT();
  const pathname = usePathname();
  const activePath = currentPath ?? pathname ?? "";
  const [copilotOpen, setCopilotOpen] = React.useState(false);
  const navRef = React.useRef<HTMLElement | null>(null);

  React.useEffect(() => {
    const onOpenCopilot = () => setCopilotOpen(true);
    window.addEventListener("vnitjobs:open-copilot", onOpenCopilot);
    return () => window.removeEventListener("vnitjobs:open-copilot", onOpenCopilot);
  }, []);

  React.useEffect(() => {
    const activeLink = navRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (activeLink && typeof activeLink.scrollIntoView === "function") {
      activeLink.scrollIntoView({ inline: "center", block: "nearest" });
    }
  }, [activePath]);

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header className="sticky top-0 z-20 border-b border-[var(--border-default)] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 w-full max-w-[1200px] items-center justify-between gap-2 px-4 sm:gap-3 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2.5">
            <Link
              href="/"
              aria-label={t("common.brand")}
              className="inline-flex shrink-0 items-center gap-2.5 text-[var(--text-primary)] hover:text-[var(--accent-primary)]"
            >
              <BrandMark variant="light" size={30} animated={false} />
              <BrandWordmark className="hidden text-[17px] sm:inline" />
            </Link>
            <span className="text-[var(--border-strong)]" aria-hidden="true">
              /
            </span>
            <Link href="/candidate" className="inline-flex min-w-0 items-center">
              <Badge
                variant="sky"
                className="max-w-full whitespace-nowrap px-2 text-[11px] font-medium transition-colors hover:border-[#7dd3fc] sm:px-2.5 sm:text-xs"
              >
                <span className="truncate">{t("nav.candidate")}</span>
              </Badge>
            </Link>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-3 text-right">
            <button
              type="button"
              onClick={() => setCopilotOpen(true)}
              onMouseEnter={preloadCopilotDrawer}
              onFocus={preloadCopilotDrawer}
              className="inline-flex h-9 w-9 cursor-pointer items-center justify-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-0 text-[13px] font-medium text-[var(--text-primary)] shadow-[0_1px_2px_rgba(9,9,11,0.05)] transition-colors duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] sm:w-auto sm:px-3"
            >
              <CopilotCompassMark className="h-4 w-4 shrink-0" />
              <span className="sr-only sm:not-sr-only">{t("nav.aiCopilot")}</span>
              <kbd className="hidden min-w-[28px] items-center justify-center rounded-[5px] border border-[var(--border-default)] border-b-2 border-b-[var(--border-strong)] bg-[var(--bg-subtle)] px-1.5 py-px text-[11px] font-medium leading-4 text-[var(--text-muted)] sm:inline-flex">
                {t("nav.aiShortcut")}
              </kbd>
            </button>
            <LanguageSwitcher size="sm" />
            <NotificationBell initialUnreadCount={initialUnreadNotificationsCount} />
            <div className="hidden sm:block">
              <div className="text-sm font-medium leading-tight text-[var(--text-primary)]">
                {user.name}
              </div>
              <div className="text-xs text-[var(--text-muted)]">{user.email}</div>
            </div>
            <SignOutButton compact />
          </div>
        </div>

        <div className="relative border-t border-[var(--border-default)] bg-[var(--bg-surface)]/90">
          <nav
            ref={navRef}
            aria-label={t("shellUi.candidateNavAria")}
            className="vn-no-scrollbar mx-auto flex w-full max-w-[1200px] items-center gap-1.5 overflow-x-auto px-4 py-2 pr-10 sm:px-6 md:pr-6 lg:px-8"
          >
            {CANDIDATE_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = isCandidateNavActive(activePath, item);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "inline-flex h-9 shrink-0 items-center gap-2 rounded-lg border px-3 text-sm transition-colors duration-150",
                    isActive
                      ? cn(NAV_ACTIVE_TONE_CLASSES[item.tone], "font-semibold")
                      : "border-transparent font-medium text-[var(--text-secondary)] hover:border-[var(--border-default)] hover:bg-[var(--bg-subtle)]/80 hover:text-[var(--text-primary)]",
                  )}
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" />
                  <span>{t(item.labelKey)}</span>
                </Link>
              );
            })}
          </nav>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-[var(--bg-surface)] to-transparent md:hidden"
          />
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
        {children}
      </main>
      <LazyCopilotDrawer open={copilotOpen} onOpenChange={setCopilotOpen} />
      <DynamicLoginWelcomeSplash
        userName={user.name}
        role="candidate"
        initialOpen={initialWelcomeOpen}
      />
    </div>
  );
}
