import * as React from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { BrandMark, BrandWordmark } from "@/components/brand/brand-mark";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { LocaleNamespaceProvider } from "@/components/i18n/locale-provider";
import { NavAdminConsoleCraftIcon } from "@/components/icons/craft-icons";
import { AdminNavLinks } from "./admin-nav-links";
import { LoginWelcomeSplash } from "@/components/motion/login-welcome-splash";
import { SignOutButton } from "@/components/layouts/sign-out-button";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { getMaintenanceStateFromDb } from "@/features/admin/maintenance-service";
import { getAdminModerationSummary } from "@/features/admin/queries";
import { NotificationBell } from "@/features/notifications/components/notification-bell";
import { getUnreadNotificationsCount } from "@/features/notifications/service";
import {
  ForbiddenError,
  requirePlatformAdmin,
  UnauthorizedError,
} from "@/features/auth/guards";
import { ADMIN_CLIENT_NAMESPACES } from "@/lib/i18n-namespaces";
import { getClientMessages, getServerI18n } from "@/lib/i18n-server";
import { WELCOME_HEADER_NAME } from "@/lib/welcome-splash";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: {
      default: t("nav.admin"),
      template: `%s | ${t("common.brand")}`,
    },
    robots: {
      index: false,
      follow: false,
    },
  };
}

export default async function AdminLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const { t } = await getServerI18n();
  let session;
  try {
    session = await requirePlatformAdmin({ allowRedirect: true });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      redirect("/auth/sign-in?next=%2Fadmin");
    }
    if (error instanceof ForbiddenError) {
      return (
        <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center gap-4 px-4 text-center">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] text-[var(--status-danger)]">
            <ShieldAlert className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[var(--text-primary)]">
              {t("adminUi.forbiddenTitle")}
            </h1>
            <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
              {t("adminUi.forbiddenDesc")}
            </p>
          </div>
          <Link href="/candidate" className={buttonVariants({ variant: "outline", size: "sm" })}>
            <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("adminUi.backToAccount")}</span>
          </Link>
        </main>
      );
    }
    throw error;
  }

  const summary = await getAdminModerationSummary();
  // Run sequentially after getAdminModerationSummary() to preserve PM-011 (<= 4 concurrent queries)
  const unreadNotificationsCount = await getUnreadNotificationsCount(session.user.id);
  const maintenanceState = await getMaintenanceStateFromDb();
  const initialWelcomeOpen = (await headers()).get(WELCOME_HEADER_NAME) === "1";
  const adminMessages = await getClientMessages(ADMIN_CLIENT_NAMESPACES);

  const roleDisplayLabel =
    session.user.platformRole === "superadmin"
      ? t("adminUi.roleSuperAdmin")
      : t("adminUi.roleAdmin");

  return (
    <LocaleNamespaceProvider messages={adminMessages}>
      <div className="flex min-h-dvh flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header className="sticky top-0 z-20 border-b border-[var(--border-default)] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 w-full max-w-[1400px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link
              href="/"
              className="inline-flex shrink-0 items-center gap-2.5 text-[var(--text-primary)] hover:text-[var(--accent-primary)]"
            >
              <BrandMark variant="light" size={30} animated={false} />
              <BrandWordmark className="hidden text-[17px] sm:inline" />
            </Link>
            <span className="text-[var(--border-strong)]" aria-hidden="true">
              /
            </span>
            <Link
              href="/admin"
              className="inline-flex min-w-0 items-center gap-1.5 truncate text-sm font-semibold text-[var(--text-primary)] hover:text-[var(--accent-sky)]"
            >
              <NavAdminConsoleCraftIcon className="h-[18px] w-[18px] shrink-0" />
              <span className="truncate">{t("nav.admin")}</span>
            </Link>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <Link
              href="/candidate/settings/security"
              title={t("securityHub.quickLinkTooltip")}
              aria-label={t("securityHub.adminQuickLinkLabel")}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--status-success)]/30 bg-[var(--status-success-soft)] px-2.5 text-xs font-medium text-[var(--status-success-text)] transition-colors duration-150 hover:border-[var(--status-success)]/50 hover:bg-[var(--accent-primary-soft)]"
            >
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="hidden sm:inline">{t("securityHub.adminQuickLinkLabel")}</span>
            </Link>
            <Badge variant="sky" className="hidden font-medium sm:inline-flex">
              {roleDisplayLabel}
            </Badge>
            <LanguageSwitcher size="sm" />
            <NotificationBell initialUnreadCount={unreadNotificationsCount} />
            <SignOutButton compact />
          </div>
        </div>

        <AdminNavLinks
          pendingOrgsCount={summary.pendingOrgsCount}
          pendingJobsCount={summary.pendingJobsCount}
          pendingReviewsCount={summary.pendingReviewsCount}
          openReportsCount={summary.openReportsCount}
        />
      </header>

      {maintenanceState.enabled ? (
        <div
          role="alert"
          className="border-b border-[#fdba74] bg-[var(--accent-coral-soft)] text-[var(--accent-coral-text)]"
        >
          <div className="mx-auto flex w-full max-w-[1400px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-start gap-2.5">
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-coral)]"
                strokeWidth={2}
                aria-hidden="true"
              />
              <div className="min-w-0 text-sm">
                <span className="font-semibold">{t("maintenance.adminBannerTitle")}</span>
                <span className="mx-1.5 hidden text-[var(--accent-coral)]/70 sm:inline">·</span>
                <span className="block text-xs text-[var(--accent-coral-text)]/90 sm:inline sm:text-sm">
                  {t("maintenance.adminBannerDesc")}
                </span>
              </div>
            </div>
            <Link
              href="/admin/settings"
              className="inline-flex shrink-0 items-center rounded-lg border border-[#fdba74] bg-white/90 px-3 py-1 text-xs font-semibold text-[var(--accent-coral-text)] transition-colors hover:bg-white"
            >
              {t("maintenance.adminBannerManageLink")}
            </Link>
          </div>
        </div>
      ) : null}

      <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
        {children}
      </main>
      <LoginWelcomeSplash
        userName={session.user.name}
        role="admin"
        initialOpen={initialWelcomeOpen}
      />
      </div>
    </LocaleNamespaceProvider>
  );
}
