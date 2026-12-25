"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  User,
  LayoutDashboard,
  Shield,
  ChevronDown,
  LogOut,
  Menu,
  Building2,
  Briefcase,
} from "lucide-react";
import { toast } from "sonner";
import { BrandMark, BrandWordmark } from "@/components/brand/brand-mark";
import { CopilotCompassMark } from "@/components/icons/craft-icons";
import { buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  LazyCopilotDrawer,
  preloadCopilotDrawer,
} from "@/features/ai/components/lazy-copilot-drawer";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { useT } from "@/components/i18n/locale-provider";
import { cn } from "@/lib/utils";

const DynamicLoginWelcomeSplash = dynamic(
  () => import("@/components/motion/login-welcome-splash").then((mod) => mod.LoginWelcomeSplash),
  { ssr: false },
);

export interface PublicShellUser {
  name: string;
  email: string;
  platformRole?: "user" | "admin" | "superadmin";
}

export interface PublicShellProps {
  children: React.ReactNode;
  user?: PublicShellUser | null;
  /**
   * `dark`: the page opens on an Obsidian hero (homepage). The header blends
   * into the stage at y = 0, then turns into crisp light glass once scrolled,
   * and <main> becomes full-bleed so sections own their own containers.
   */
  heroTone?: "dark" | "light";
  /** Render <main> full-bleed without max-w container padding (used by homepage). */
  fullBleed?: boolean;
}

const PUBLIC_NAV_ITEMS = [
  {
    href: "/search",
    labelKey: "nav.jobs" as const,
    matchPrefixes: ["/search", "/jobs", "/viec-lam-it"] as const,
  },
  {
    href: "/companies",
    labelKey: "nav.companies" as const,
    matchPrefixes: ["/companies"] as const,
  },
  {
    href: "/salary",
    labelKey: "nav.salary" as const,
    matchPrefixes: ["/salary"] as const,
  },
  {
    href: "/blog",
    labelKey: "nav.blog" as const,
    matchPrefixes: ["/blog"] as const,
  },
];

export function isPublicNavActive(
  pathname: string | null | undefined,
  matchPrefixes: readonly string[],
): boolean {
  if (!pathname) {
    return false;
  }
  return matchPrefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

const SCROLL_THRESHOLD_PX = 12;

function subscribeToScroll(onChange: () => void) {
  window.addEventListener("scroll", onChange, { passive: true });
  return () => window.removeEventListener("scroll", onChange);
}

/**
 * useSyncExternalStore instead of useEffect+setState: no tearing, no extra
 * render on mount, and the server snapshot (false) keeps SSR markup stable.
 * The boolean snapshot means React only re-renders when the threshold flips.
 */
function useIsScrolled(): boolean {
  return React.useSyncExternalStore(
    subscribeToScroll,
    () => window.scrollY > SCROLL_THRESHOLD_PX,
    () => false,
  );
}

/** Isolated so `useRouter` is only required when a signed-in user is rendered. */
function SignOutMenuItem() {
  const router = useRouter();
  const t = useT();

  async function handleSignOut() {
    try {
      const { authClient } = await import("@/lib/auth-client");
      await authClient.signOut();
    } catch {
      toast.error(t("common.signOutError"));
      return;
    }
    router.push("/");
    router.refresh();
  }

  return (
    <DropdownMenuItem
      onClick={handleSignOut}
      className="text-[var(--status-danger-text)] hover:bg-[var(--status-danger-soft)] focus-visible:bg-[var(--status-danger-soft)]"
    >
      <LogOut className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
      <span>{t("common.signOut")}</span>
    </DropdownMenuItem>
  );
}

/** Isolated so `useRouter` is only required when a signed-in user is rendered. */
function SignOutActionButton({
  onAfterSignOut,
  className,
}: {
  onAfterSignOut?: () => void;
  className?: string;
}) {
  const router = useRouter();
  const t = useT();

  async function handleSignOut() {
    try {
      const { authClient } = await import("@/lib/auth-client");
      await authClient.signOut();
    } catch {
      toast.error(t("common.signOutError"));
      return;
    }
    onAfterSignOut?.();
    router.push("/");
    router.refresh();
  }

  return (
    <button
      type="button"
      onClick={handleSignOut}
      className={cn(
        "flex min-h-[44px] w-full cursor-pointer items-center gap-2 rounded-lg px-3 text-sm font-medium text-[var(--status-danger-text)] transition-colors hover:bg-[var(--status-danger-soft)]",
        className,
      )}
    >
      <LogOut className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
      <span>{t("common.signOut")}</span>
    </button>
  );
}

export function PublicShell({
  children,
  user,
  heroTone = "light",
  fullBleed = false,
}: PublicShellProps) {
  const pathname = usePathname();
  const t = useT();
  const [copilotOpen, setCopilotOpen] = React.useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const isScrolled = useIsScrolled();
  const isDark = heroTone === "dark" && !isScrolled;
  const isEmployersRoute = isPublicNavActive(pathname, ["/employers"]);

  React.useEffect(() => {
    const onOpenCopilot = () => setCopilotOpen(true);
    window.addEventListener("vnitjobs:open-copilot", onOpenCopilot);
    return () => window.removeEventListener("vnitjobs:open-copilot", onOpenCopilot);
  }, []);

  const getNavLinkClass = (isActive: boolean) =>
    cn(
      "inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-sm transition-colors duration-150",
      isActive
        ? isDark
          ? "border-white/20 bg-white/[0.12] font-semibold text-[var(--stage-text)]"
          : "border-[#a7f3d0] bg-[var(--accent-primary-soft)] font-semibold text-[var(--status-success-text)]"
        : isDark
          ? "border-transparent font-medium text-[var(--stage-text-muted)] hover:bg-white/[0.06] hover:text-[var(--stage-text)]"
          : "border-transparent font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]",
    );

  const chromeButtonClass = cn(
    "inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 text-[13px] font-medium transition-[color,background-color,border-color,transform] duration-150 active:scale-[0.985] motion-reduce:active:scale-100",
    isDark
      ? "border-[var(--stage-border)] bg-[var(--stage-surface)] text-[var(--stage-text)] hover:border-[var(--stage-border-strong)] hover:bg-[var(--stage-elevated)]"
      : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(9,9,11,0.05)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]",
  );

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header
        data-tone={isDark ? "dark" : "light"}
        className={cn(
          "vn-header sticky top-0 z-30 border-b",
          isDark
            ? "vn-stage border-white/[0.08] bg-[var(--stage-bg)] text-[var(--stage-text)]"
            : "border-[var(--border-default)] bg-white/90 text-[var(--text-primary)] backdrop-blur-md",
        )}
      >
        <div className="mx-auto flex h-16 w-full max-w-[1200px] items-center justify-between gap-2 px-4 sm:gap-3 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-4 xl:gap-6">
            <Link
              href="/"
              className={cn(
                "flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-md",
                isDark ? "text-[var(--stage-text)]" : "text-[var(--text-primary)]",
              )}
            >
              <BrandMark variant={isDark ? "dark" : "light"} size={34} viewTransitionName />
              <BrandWordmark className="text-[20px] sm:text-[21px]" />
            </Link>

            <nav aria-label={t("common.mainNav")} className="hidden items-center gap-0.5 lg:flex">
              {PUBLIC_NAV_ITEMS.map(({ href, labelKey, matchPrefixes }) => {
                const isActive = isPublicNavActive(pathname, matchPrefixes);
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-current={isActive ? "page" : undefined}
                    className={getNavLinkClass(isActive)}
                  >
                    <span>{t(labelKey)}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            <span
              aria-hidden="true"
              className={cn(
                "hidden h-5 w-px lg:block",
                isDark ? "bg-white/15" : "bg-[var(--border-default)]",
              )}
            />
            {isEmployersRoute ? (
              <Link
                href="/"
                className={cn(
                  "hidden h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-semibold transition-colors duration-150 lg:inline-flex xl:px-3 xl:text-[13px]",
                  isDark
                    ? "border-[#34d399]/40 bg-[#10b981]/15 text-[#a7f3d0] hover:border-[#34d399] hover:bg-[#10b981]/25"
                    : "border-[#a7f3d0] bg-[#ecfdf5] text-[#065f46] hover:border-[#34d399] hover:bg-[#d1fae5]",
                )}
              >
                <Briefcase className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("nav.forCandidates")}</span>
              </Link>
            ) : (
              <Link
                href="/employers"
                className={cn(
                  "hidden h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-semibold transition-colors duration-150 lg:inline-flex xl:px-3 xl:text-[13px]",
                  isDark
                    ? "border-[#fb923c]/40 bg-[#ea580c]/15 text-[#fed7aa] hover:border-[#fb923c] hover:bg-[#ea580c]/25"
                    : "border-[#fed7aa] bg-[#fff7ed] text-[var(--accent-coral-text)] hover:border-[#fb923c] hover:bg-[#ffedd5]",
                )}
              >
                <Building2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("nav.employers")}</span>
              </Link>
            )}
            <LanguageSwitcher
              tone={isDark ? "dark" : "light"}
              size="sm"
              className="hidden sm:inline-flex"
            />
            <button
              type="button"
              onClick={() => setCopilotOpen(true)}
              onMouseEnter={preloadCopilotDrawer}
              onFocus={preloadCopilotDrawer}
              className={cn(chromeButtonClass, "h-9 w-9 justify-center px-0 sm:w-auto sm:px-3")}
            >
              <CopilotCompassMark className="h-4 w-4 shrink-0" />
              <span className="sr-only sm:not-sr-only">{t("nav.aiCopilot")}</span>
              {/* Thin 3D keycap: heavier bottom border reads as key depth. */}
              <kbd
                className={cn(
                  "hidden min-w-[30px] items-center justify-center rounded-[5px] border border-b-2 px-1.5 py-px font-mono text-[11px] font-medium leading-4 sm:inline-flex",
                  isDark
                    ? "border-white/15 border-b-white/25 bg-[var(--stage-elevated)] text-[var(--stage-text-muted)]"
                    : "border-[var(--border-default)] border-b-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-muted)]",
                )}
              >
                {t("nav.aiShortcut")}
              </kbd>
            </button>

            {user ? (
              <DropdownMenu>
                <DropdownMenuTrigger className={chromeButtonClass}>
                  <User className="h-4 w-4 shrink-0 opacity-70" strokeWidth={1.75} aria-hidden="true" />
                  <span className="max-w-[96px] truncate sm:max-w-[120px]">{user.name}</span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" strokeWidth={1.75} aria-hidden="true" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel>
                    <div className="truncate font-medium text-[var(--text-primary)]">{user.name}</div>
                    <div className="truncate text-xs font-normal text-[var(--text-muted)]">{user.email}</div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <Link href="/candidate">
                      <User className="h-4 w-4 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
                      <span>{t("nav.candidate")}</span>
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href="/workspace">
                      <LayoutDashboard className="h-4 w-4 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
                      <span>{t("nav.workspace")}</span>
                    </Link>
                  </DropdownMenuItem>
                  {user.platformRole === "admin" || user.platformRole === "superadmin" ? (
                    <DropdownMenuItem asChild>
                      <Link href="/admin">
                        <Shield className="h-4 w-4 text-[var(--accent-sky)]" strokeWidth={1.75} aria-hidden="true" />
                        <span>{t("nav.admin")}</span>
                      </Link>
                    </DropdownMenuItem>
                  ) : null}
                  <DropdownMenuSeparator />
                  <SignOutMenuItem />
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <div className="hidden items-center gap-1.5 lg:flex">
                <Link
                  href="/auth/sign-in"
                  className={cn(
                    buttonVariants({ variant: "ghost", size: "sm" }),
                    isDark &&
                      "text-[var(--stage-text-muted)] hover:bg-white/[0.06] hover:text-[var(--stage-text)]",
                  )}
                >
                  {t("common.signIn")}
                </Link>
                <Link href="/auth/sign-up" className={buttonVariants({ variant: "default", size: "sm" })}>
                  {t("common.signUp")}
                </Link>
              </div>
            )}

            <button
              type="button"
              aria-label={t("publicUi.openNavMenu")}
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen(true)}
              className={cn(chromeButtonClass, "h-9 w-9 justify-center px-0 lg:hidden")}
            >
              <Menu className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <SheetContent side="right" className="w-full max-w-[320px] p-0">
          <SheetHeader>
            <div className="flex items-center gap-2.5">
              <BrandMark variant="light" size={28} animated={false} />
              <SheetTitle className="font-display">VN.ITJobs</SheetTitle>
            </div>
            <SheetDescription>{t("publicUi.mobileSheetDesc")}</SheetDescription>
          </SheetHeader>

          <nav aria-label={t("common.mobileNav")} className="flex flex-1 flex-col gap-1.5 p-4">
            {PUBLIC_NAV_ITEMS.map(({ href, labelKey, matchPrefixes }) => {
              const isActive = isPublicNavActive(pathname, matchPrefixes);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => setMobileMenuOpen(false)}
                  className={cn(
                    "flex min-h-[44px] items-center justify-between rounded-lg border px-3.5 text-sm transition-colors",
                    isActive
                      ? "border-[#a7f3d0] bg-[var(--accent-primary-soft)] font-semibold text-[var(--status-success-text)]"
                      : "border-transparent font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]",
                  )}
                >
                  <span>{t(labelKey)}</span>
                  {isActive ? (
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 rounded-full bg-[var(--accent-primary)]"
                    />
                  ) : null}
                </Link>
              );
            })}

            {isEmployersRoute ? (
              <Link
                href="/"
                onClick={() => setMobileMenuOpen(false)}
                className="mt-1 flex min-h-[44px] items-center gap-2 rounded-lg border border-[#a7f3d0] bg-[#ecfdf5] px-3.5 text-sm font-semibold text-[#065f46] transition-colors hover:border-[#34d399] hover:bg-[#d1fae5]"
              >
                <Briefcase className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("nav.forCandidates")}</span>
              </Link>
            ) : (
              <Link
                href="/employers"
                onClick={() => setMobileMenuOpen(false)}
                className="mt-1 flex min-h-[44px] items-center gap-2 rounded-lg border border-[#fed7aa] bg-[#fff7ed] px-3.5 text-sm font-semibold text-[var(--accent-coral-text)] transition-colors hover:border-[#fb923c] hover:bg-[#ffedd5]"
              >
                <Building2 className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("nav.employers")}</span>
              </Link>
            )}

            <div className="my-2 border-t border-[var(--border-default)]" />

            <div className="flex items-center justify-between gap-2 px-3 py-1.5">
              <span className="text-xs font-medium text-[var(--text-muted)]">
                {t("common.switchLanguage")}
              </span>
              <LanguageSwitcher tone="light" size="default" />
            </div>

            <div className="my-1 border-t border-[var(--border-default)]" />

            {user ? (
              <div className="flex flex-col gap-1">
                <div className="px-3 py-1.5">
                  <div className="truncate text-sm font-semibold text-[var(--text-primary)]">
                    {user.name}
                  </div>
                  <div className="truncate text-xs text-[var(--text-muted)]">{user.email}</div>
                </div>
                <Link
                  href="/candidate"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-[44px] items-center gap-2 rounded-lg px-3 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                >
                  <User className="h-4 w-4 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("nav.candidate")}</span>
                </Link>
                <Link
                  href="/workspace"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-[44px] items-center gap-2 rounded-lg px-3 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                >
                  <LayoutDashboard className="h-4 w-4 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("nav.workspace")}</span>
                </Link>
                {user.platformRole === "admin" || user.platformRole === "superadmin" ? (
                  <Link
                    href="/admin"
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex min-h-[44px] items-center gap-2 rounded-lg px-3 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                  >
                    <Shield className="h-4 w-4 text-[var(--accent-sky)]" strokeWidth={1.75} aria-hidden="true" />
                    <span>{t("nav.admin")}</span>
                  </Link>
                ) : null}
                <SignOutActionButton onAfterSignOut={() => setMobileMenuOpen(false)} />
              </div>
            ) : (
              <div className="flex flex-col gap-2 pt-1">
                <Link
                  href="/auth/sign-in"
                  onClick={() => setMobileMenuOpen(false)}
                  className={cn(buttonVariants({ variant: "outline", size: "default" }), "w-full justify-center")}
                >
                  {t("common.signIn")}
                </Link>
                <Link
                  href="/auth/sign-up"
                  onClick={() => setMobileMenuOpen(false)}
                  className={cn(buttonVariants({ variant: "default", size: "default" }), "w-full justify-center")}
                >
                  {t("common.signUp")}
                </Link>
              </div>
            )}
          </nav>
        </SheetContent>
      </Sheet>

      <main
        className={cn(
          "w-full flex-1",
          heroTone === "dark" || fullBleed
            ? null
            : "mx-auto max-w-[1200px] px-4 py-8 sm:px-6 lg:px-8",
        )}
      >
        {children}
      </main>

      <footer className="border-t border-[var(--border-default)] bg-[var(--bg-surface)]">
        <div className="mx-auto grid w-full max-w-[1200px] gap-8 px-4 py-10 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr] lg:px-8">
          <div className="flex max-w-sm flex-col gap-3">
            <div className="flex items-center gap-2.5">
              <BrandMark size={32} animated={false} />
              <BrandWordmark className="text-[19px] text-[var(--text-primary)]" />
            </div>
            <p className="text-sm leading-relaxed text-[var(--text-secondary)]">{t("footer.tagline")}</p>
            <Badge variant="success" className="self-start">
              {t("common.freeBeta")}
            </Badge>
          </div>

          <nav aria-label={t("publicUi.footerProductAria")} className="flex flex-col gap-2.5 text-sm">
            <span className="font-semibold text-[var(--text-primary)]">{t("footer.groupProduct")}</span>
            {PUBLIC_NAV_ITEMS.map(({ href, labelKey }) => (
              <Link
                key={href}
                href={href}
                className="self-start text-[var(--text-secondary)] transition-colors duration-150 hover:text-[var(--accent-primary)]"
              >
                {t(labelKey)}
              </Link>
            ))}
            <Link
              href="/employers"
              className="self-start text-[var(--text-secondary)] transition-colors duration-150 hover:text-[var(--accent-primary)]"
            >
              {t("nav.employers")}
            </Link>
          </nav>

          <nav aria-label={t("publicUi.footerCompanyAria")} className="flex flex-col gap-2.5 text-sm">
            <span className="font-semibold text-[var(--text-primary)]">{t("footer.groupCompany")}</span>
            <Link
              href="/about"
              className="self-start text-[var(--text-secondary)] transition-colors duration-150 hover:text-[var(--accent-primary)]"
            >
              {t("footer.about")}
            </Link>
            <Link
              href="/contact"
              className="self-start text-[var(--text-secondary)] transition-colors duration-150 hover:text-[var(--accent-primary)]"
            >
              {t("footer.contact")}
            </Link>
            <Link
              href="/docs"
              className="self-start text-[var(--text-secondary)] transition-colors duration-150 hover:text-[var(--accent-primary)]"
            >
              {t("footer.docs")}
            </Link>
            <Link
              href="/privacy"
              className="self-start text-[var(--text-secondary)] transition-colors duration-150 hover:text-[var(--accent-primary)]"
            >
              {t("footer.privacy")}
            </Link>
          </nav>
        </div>
        <div className="border-t border-[var(--border-default)]">
          <p className="mx-auto w-full max-w-[1200px] px-4 py-4 text-[13px] text-[var(--text-muted)] sm:px-6 lg:px-8">
            {t("footer.copyright")}
          </p>
        </div>
      </footer>

      <LazyCopilotDrawer open={copilotOpen} onOpenChange={setCopilotOpen} />
      {user ? (
        <DynamicLoginWelcomeSplash
          userName={user.name}
          role={
            user.platformRole === "admin" || user.platformRole === "superadmin"
              ? "admin"
              : "candidate"
          }
        />
      ) : null}
    </div>
  );
}
