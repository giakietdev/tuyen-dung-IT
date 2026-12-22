import type { Metadata } from "next";
import Link from "next/link";
import { Bookmark, Bell, Building2 } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { requireSession } from "@/features/auth/guards";
import { AlertsManager } from "@/features/candidate/engagement/components/alerts-manager";
import { listUserJobAlerts } from "@/features/candidate/engagement/queries";
import { getServerI18n } from "@/lib/i18n-server";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("engagement.alertsTitle"),
  };
}

export default async function CandidateAlertsPage() {
  const [{ t }, session] = await Promise.all([getServerI18n(), requireSession()]);
  const alerts = await listUserJobAlerts(session.user.id);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-default)] pb-3">
        <Link
          href="/candidate/saved"
          className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "min-h-[40px]")}
        >
          <Bookmark className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          <span>{t("engagement.savedTitle")}</span>
        </Link>
        <Link
          href="/candidate/following"
          className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "min-h-[40px]")}
        >
          <Building2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          <span>{t("engagement.followingTitle")}</span>
        </Link>
        <Link
          href="/candidate/alerts"
          aria-current="page"
          className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "min-h-[40px] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]")}
        >
          <Bell className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          <span>{t("engagement.alertsTitle")}</span>
        </Link>
      </div>

      <header>
        <h1 className="font-display text-2xl font-bold tracking-[-0.01em] text-[var(--text-primary)]">
          {t("engagement.alertsTitle")}
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          {t("engagement.alertsSubtitle")}
        </p>
      </header>

      <AlertsManager
        key={alerts.map((a) => `${a.id}:${a.isActive}`).join(",")}
        initialAlerts={alerts}
        userEmail={session.user.email}
      />
    </div>
  );
}
