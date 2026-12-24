"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Settings } from "lucide-react";
import {
  NavAdminConsoleCraftIcon,
  NavAuditLogsCraftIcon,
  NavJobModerationCraftIcon,
  NavOrgModerationCraftIcon,
  NavReportsCraftIcon,
  NavReviewsCraftIcon,
  NavSkillsCraftIcon,
  NavUsersCraftIcon,
} from "@/components/icons/craft-icons";
import { useT } from "@/components/i18n/locale-provider";
import { cn } from "@/lib/utils";

export interface AdminNavLinksProps {
  pendingOrgsCount: number;
  pendingJobsCount: number;
  pendingReviewsCount?: number;
  openReportsCount: number;
}

type AdminNavTone = "emerald" | "sky" | "coral";

const ADMIN_ACTIVE_TONE: Record<AdminNavTone, string> = {
  emerald:
    "border-[#a7f3d0] bg-[var(--accent-primary-soft)] text-[var(--status-success-text)] shadow-[0_1px_2px_rgba(5,150,105,0.10)]",
  sky: "border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[var(--accent-sky-text)] shadow-[0_1px_2px_rgba(2,132,199,0.10)]",
  coral:
    "border-[#fed7aa] bg-[var(--accent-coral-soft)] text-[var(--accent-coral-text)] shadow-[0_1px_2px_rgba(234,88,12,0.10)]",
};

export function AdminNavLinks({
  pendingOrgsCount,
  pendingJobsCount,
  pendingReviewsCount = 0,
  openReportsCount,
}: AdminNavLinksProps) {
  const t = useT();
  const pathname = usePathname() ?? "";
  const activeTabRef = React.useRef<HTMLAnchorElement | null>(null);

  React.useEffect(() => {
    const el = activeTabRef.current;
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
    }
  }, [pathname]);

  const items = [
    {
      href: "/admin",
      label: t("adminUi.navOverview"),
      icon: NavAdminConsoleCraftIcon,
      tone: "sky" as const,
      exact: true,
      count: null,
    },
    {
      href: "/admin/organizations",
      label: t("adminUi.navOrganizations"),
      icon: NavOrgModerationCraftIcon,
      tone: "sky" as const,
      exact: false,
      count: pendingOrgsCount,
    },
    {
      href: "/admin/jobs",
      label: t("adminUi.navJobs"),
      icon: NavJobModerationCraftIcon,
      tone: "coral" as const,
      exact: false,
      count: pendingJobsCount,
    },
    {
      href: "/admin/reviews",
      label: t("adminOps.navReviews"),
      icon: NavReviewsCraftIcon,
      tone: "coral" as const,
      exact: false,
      count: pendingReviewsCount,
    },
    {
      href: "/admin/users",
      label: t("adminOps.navUsers"),
      icon: NavUsersCraftIcon,
      tone: "sky" as const,
      exact: false,
      count: null,
    },
    {
      href: "/admin/skills",
      label: t("adminOps.navSkills"),
      icon: NavSkillsCraftIcon,
      tone: "emerald" as const,
      exact: false,
      count: null,
    },
    {
      href: "/admin/reports",
      label: t("adminOps.navReports"),
      icon: NavReportsCraftIcon,
      tone: "coral" as const,
      exact: false,
      count: openReportsCount,
    },
    {
      href: "/admin/audit-logs",
      label: t("adminOps.navAuditLogs"),
      icon: NavAuditLogsCraftIcon,
      tone: "sky" as const,
      exact: false,
      count: null,
    },
    {
      href: "/admin/settings",
      label: t("adminOps.navSettings"),
      icon: Settings,
      tone: "coral" as const,
      exact: false,
      count: null,
    },
  ] as const;

  return (
    <nav
      aria-label={t("adminUi.navAriaLabel")}
      className="relative border-t border-[var(--border-default)] bg-[var(--bg-surface)]/90"
    >
      <div className="vn-no-scrollbar mx-auto flex w-full max-w-[1400px] items-center gap-1.5 overflow-x-auto px-4 py-2 pr-10 sm:px-6 sm:pr-6 lg:px-8">
        {items.map(({ href, label, icon: Icon, tone, exact, count }) => {
          const isActive = exact
            ? pathname === href
            : pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              ref={isActive ? activeTabRef : undefined}
              href={href}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "inline-flex h-9 shrink-0 items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors duration-150",
                isActive
                  ? ADMIN_ACTIVE_TONE[tone]
                  : "border-transparent text-[var(--text-secondary)] hover:border-[var(--border-default)] hover:bg-[var(--bg-subtle)]/80 hover:text-[var(--text-primary)]",
              )}
            >
              <Icon className="h-[18px] w-[18px] shrink-0" />
              <span>{label}</span>
              {count !== null ? (
                <span
                  className={cn(
                    "rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums",
                    count > 0
                      ? "border-[#fed7aa] bg-[var(--accent-coral-soft)] text-[var(--accent-coral-text)]"
                      : "border-transparent bg-[var(--bg-subtle)] font-medium text-[var(--text-muted)]",
                  )}
                >
                  {count}
                </span>
              ) : null}
            </Link>
          );
        })}
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-[var(--bg-surface)] via-[var(--bg-surface)]/80 to-transparent sm:hidden"
      />
    </nav>
  );
}
