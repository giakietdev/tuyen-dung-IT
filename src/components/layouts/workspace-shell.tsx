"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ChevronDown,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Check,
  ShieldCheck,
} from "lucide-react";
import { BrandMark, BrandWordmark } from "@/components/brand/brand-mark";
import {
  NavAtsCraftIcon,
  NavAvailabilityCraftIcon,
  NavJobsCraftIcon,
  NavOrgModerationCraftIcon,
  NavOverviewCraftIcon,
  NavSettingsCraftIcon,
  NavTalentPoolCraftIcon,
  NavTeamCraftIcon,
} from "@/components/icons/craft-icons";
import { SignOutButton } from "@/components/layouts/sign-out-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  WORKSPACE_ROLE_BADGE_VARIANTS,
  WORKSPACE_ROLE_LABEL_KEYS,
} from "@/features/workspace/role-meta";
import { NotificationBell } from "@/features/notifications/components/notification-bell";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { useT } from "@/components/i18n/locale-provider";
import { cn } from "@/lib/utils";

const DynamicLoginWelcomeSplash = dynamic(
  () => import("@/components/motion/login-welcome-splash").then((mod) => mod.LoginWelcomeSplash),
  { ssr: false },
);

export type WorkspaceMemberRole = "owner" | "company_admin" | "recruiter" | "hiring_manager";

export interface WorkspaceOrgSummary {
  name: string;
  slug: string;
}

export interface WorkspaceShellProps {
  children: React.ReactNode;
  org: WorkspaceOrgSummary;
  memberRole: WorkspaceMemberRole;
  userName?: string;
  userOrgs?: readonly WorkspaceOrgSummary[];
  currentPath?: string;
  initialWelcomeOpen?: boolean;
  initialUnreadNotificationsCount?: number;
}

type WorkspaceNavTone = "emerald" | "sky" | "coral";

const WORKSPACE_ACTIVE_TONE: Record<WorkspaceNavTone, string> = {
  emerald:
    "border-[#a7f3d0] bg-[var(--accent-primary-soft)] text-[var(--status-success-text)] shadow-[0_1px_2px_rgba(5,150,105,0.10)]",
  sky: "border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[var(--accent-sky-text)] shadow-[0_1px_2px_rgba(2,132,199,0.10)]",
  coral:
    "border-[#fed7aa] bg-[var(--accent-coral-soft)] text-[var(--accent-coral-text)] shadow-[0_1px_2px_rgba(234,88,12,0.10)]",
};

export function WorkspaceShell({
  children,
  org,
  memberRole,
  userName,
  userOrgs = [],
  currentPath,
  initialWelcomeOpen = false,
  initialUnreadNotificationsCount = 0,
}: WorkspaceShellProps) {
  const t = useT();
  const pathname = usePathname();
  const activePath = currentPath ?? pathname ?? "";
  const isFullBleedAts =
    /(?:^|\/)applicants(?:\/|$)/.test(activePath) || /(?:^|\/)ats(?:\/|$)/.test(activePath);

  const [collapseOverride, setCollapseOverride] = React.useState<{
    forAts: boolean;
    value: boolean;
  } | null>(null);
  const [isBelowWideDesktop, setIsBelowWideDesktop] = React.useState(false);
  const activeMobileTabRef = React.useRef<HTMLAnchorElement | null>(null);

  React.useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia("(max-width: 1439px)");
    const sync = () => setIsBelowWideDesktop(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  React.useEffect(() => {
    const el = activeMobileTabRef.current;
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ inline: "center", block: "nearest" });
    }
  }, [activePath]);

  const manualCollapsed =
    collapseOverride && collapseOverride.forAts === isFullBleedAts
      ? collapseOverride.value
      : null;
  const collapsed = manualCollapsed ?? (isFullBleedAts && isBelowWideDesktop);

  const basePath = `/workspace/${org.slug}`;
  const isJobAtsRoute =
    activePath.startsWith(`${basePath}/jobs/`) && /(?:^|\/)ats(?:\/|$)/.test(activePath);

  const navItems = [
    {
      href: basePath,
      labelKey: "workspace.overview" as const,
      icon: NavOverviewCraftIcon,
      tone: "emerald" as const,
      matches: (path: string) => path === basePath,
    },
    {
      href: `${basePath}/jobs`,
      labelKey: "workspace.jobs" as const,
      icon: NavJobsCraftIcon,
      tone: "emerald" as const,
      matches: (path: string) =>
        (path === `${basePath}/jobs` || path.startsWith(`${basePath}/jobs/`)) && !isJobAtsRoute,
    },
    {
      href: `${basePath}/applicants`,
      labelKey: "workspace.applicants" as const,
      icon: NavAtsCraftIcon,
      tone: "coral" as const,
      matches: (path: string) =>
        path === `${basePath}/applicants` ||
        path.startsWith(`${basePath}/applicants/`) ||
        isJobAtsRoute,
    },
    {
      href: `${basePath}/availability`,
      labelKey: "workspace.availability" as const,
      icon: NavAvailabilityCraftIcon,
      tone: "coral" as const,
      matches: (path: string) =>
        path === `${basePath}/availability` || path.startsWith(`${basePath}/availability/`),
    },
    ...(memberRole !== "hiring_manager"
      ? [
          {
            href: `${basePath}/talent`,
            labelKey: "workspace.talentPool" as const,
            icon: NavTalentPoolCraftIcon,
            tone: "sky" as const,
            matches: (path: string) =>
              path === `${basePath}/talent` || path.startsWith(`${basePath}/talent/`),
          },
        ]
      : []),
    {
      href: `${basePath}/team`,
      labelKey: "workspace.team" as const,
      icon: NavTeamCraftIcon,
      tone: "sky" as const,
      matches: (path: string) => path === `${basePath}/team` || path.startsWith(`${basePath}/team/`),
    },
    {
      href: `${basePath}/settings`,
      labelKey: "workspace.settings" as const,
      icon: NavSettingsCraftIcon,
      tone: "emerald" as const,
      matches: (path: string) =>
        path === `${basePath}/settings` || path.startsWith(`${basePath}/settings/`),
    },
  ];

  const roleLabel = t(WORKSPACE_ROLE_LABEL_KEYS[memberRole]);
  const orgList = userOrgs.length > 0 ? userOrgs : [org];

  return (
    <div className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <div className="mx-auto flex min-h-dvh w-full max-w-[1600px] border-x border-[var(--border-default)] bg-[var(--bg-canvas)]">
        <aside
          aria-label={t("workspaceUi.navAriaLabel")}
          data-collapsed={collapsed ? "true" : "false"}
          className={cn(
            "hidden shrink-0 flex-col border-r border-[var(--border-default)] bg-[var(--bg-surface)] md:flex",
            collapsed ? "w-[64px]" : "w-[220px]",
          )}
        >
          <div
            className={cn(
              "flex border-b border-[var(--border-default)]",
              collapsed
                ? "flex-col items-center justify-center gap-1.5 px-2 py-2.5"
                : "h-14 items-center justify-between px-3",
            )}
          >
            {!collapsed ? (
              <Link
                href="/"
                className="flex items-center gap-2.5 truncate text-[var(--text-primary)]"
              >
                <BrandMark variant="light" size={30} animated={false} />
                <BrandWordmark className="truncate text-[17px]" />
              </Link>
            ) : (
              <Link
                href="/"
                aria-label={t("common.brand")}
                className="inline-flex items-center justify-center text-[var(--text-primary)]"
              >
                <BrandMark variant="light" size={28} animated={false} />
              </Link>
            )}

            <Button
              variant="ghost"
              size="icon"
              aria-label={
                collapsed ? t("workspaceUi.expandSidebar") : t("workspaceUi.collapseSidebar")
              }
              onClick={() => setCollapseOverride({ forAts: isFullBleedAts, value: !collapsed })}
              className="h-8 w-8"
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <PanelLeftClose className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              )}
            </Button>
          </div>

          <nav className="flex flex-1 flex-col gap-1 p-2">
            {navItems.map(({ href, labelKey, icon: Icon, tone, matches }) => {
              const isActive = matches(activePath);
              return (
                <Link
                  key={href}
                  href={href}
                  title={collapsed ? t(labelKey) : undefined}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "flex h-9 items-center gap-2.5 rounded-lg border px-2.5 text-sm font-medium transition-colors duration-150",
                    collapsed && "justify-center px-0",
                    isActive
                      ? WORKSPACE_ACTIVE_TONE[tone]
                      : "border-transparent text-[var(--text-secondary)] hover:border-[var(--border-default)] hover:bg-[var(--bg-subtle)]/80 hover:text-[var(--text-primary)]",
                  )}
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" />
                  {!collapsed ? <span className="truncate">{t(labelKey)}</span> : null}
                </Link>
              );
            })}
          </nav>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 border-b border-[var(--border-default)] bg-white/95 backdrop-blur-md">
            <div className="flex h-14 items-center justify-between gap-2.5 px-4 sm:gap-3 sm:px-6">
              <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
                <Link
                  href="/"
                  aria-label={t("common.brand")}
                  className="inline-flex shrink-0 items-center md:hidden"
                >
                  <BrandMark variant="light" size={28} animated={false} />
                </Link>

                <DropdownMenu>
                  <DropdownMenuTrigger className="inline-flex h-9 min-w-0 max-w-full items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-sm font-semibold text-[var(--text-primary)] shadow-[0_1px_2px_rgba(9,9,11,0.04)] transition-colors duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]">
                    <NavOrgModerationCraftIcon className="h-[18px] w-[18px] shrink-0" />
                    <span className="max-w-[155px] truncate sm:max-w-[220px]">{org.name}</span>
                    <ChevronDown
                      className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-[260px]">
                    <DropdownMenuLabel>{t("workspace.switchWorkspace")}</DropdownMenuLabel>
                    {orgList.map((item) => {
                      const isCurrent = item.slug === org.slug;
                      return (
                        <DropdownMenuItem key={item.slug} asChild>
                          <Link
                            href={`/workspace/${item.slug}`}
                            className="justify-between"
                          >
                            <span className="min-w-0 truncate text-sm font-medium text-[var(--text-primary)]">
                              {item.name}
                            </span>
                            {isCurrent ? (
                              <Check
                                className="h-4 w-4 shrink-0 text-[var(--accent-primary)]"
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                            ) : null}
                          </Link>
                        </DropdownMenuItem>
                      );
                    })}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem asChild>
                      <Link href="/candidate/settings/security">
                        <ShieldCheck
                          className="h-4 w-4 text-[var(--accent-primary)]"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>{t("securityHub.workspaceQuickLinkLabel")}</span>
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <Link
                        href="/workspace"
                        className="text-[var(--accent-primary)] hover:text-[var(--accent-primary-hover)]"
                      >
                        <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        <span>{t("workspace.createOrganization")}</span>
                      </Link>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                <LanguageSwitcher size="sm" />
                <NotificationBell initialUnreadCount={initialUnreadNotificationsCount} />
                <Badge
                  variant={WORKSPACE_ROLE_BADGE_VARIANTS[memberRole]}
                  className="hidden sm:inline-flex"
                >
                  {roleLabel}
                </Badge>
                <SignOutButton compact />
              </div>
            </div>

            <div className="relative border-t border-[var(--border-default)] md:hidden">
              <nav
                aria-label={t("workspaceUi.mobileNavAriaLabel")}
                className="vn-no-scrollbar flex items-center gap-1.5 overflow-x-auto px-4 py-1.5 pr-8"
              >
                {navItems.map(({ href, labelKey, icon: Icon, tone, matches }) => {
                  const isActive = matches(activePath);
                  return (
                    <Link
                      key={href}
                      ref={isActive ? activeMobileTabRef : undefined}
                      href={href}
                      aria-current={isActive ? "page" : undefined}
                      className={cn(
                        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors duration-150",
                        isActive
                          ? WORKSPACE_ACTIVE_TONE[tone]
                          : "border-transparent text-[var(--text-secondary)] hover:border-[var(--border-default)] hover:bg-[var(--bg-subtle)]/80 hover:text-[var(--text-primary)]",
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{t(labelKey)}</span>
                    </Link>
                  );
                })}
              </nav>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-white via-white/80 to-transparent"
              />
            </div>
          </header>

          <main className={cn("flex-1", isFullBleedAts ? "p-0" : "p-4 sm:p-6")}>{children}</main>
        </div>
      </div>
      <DynamicLoginWelcomeSplash
        userName={userName}
        role="workspace"
        roleLabel={t("workspaceUi.welcomeRoleLabel", { orgName: org.name })}
        initialOpen={initialWelcomeOpen}
      />
    </div>
  );
}
