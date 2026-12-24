import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Settings } from "lucide-react";
import { FilterRulesManager } from "@/features/admin/components/filter-rules-manager";
import { MaintenanceModeCard } from "@/features/admin/components/maintenance-mode-card";
import { getMaintenanceStateFromDb } from "@/features/admin/maintenance-service";
import {
  ForbiddenError,
  requirePlatformAdmin,
  UnauthorizedError,
} from "@/features/auth/guards";
import { listModerationFilterRules } from "@/features/moderation/filter-rules-service";
import { getFirstNJobsRequireReview } from "@/features/moderation/trust-graduation";
import { getServerI18n } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: `${t("adminSettings.metaTitle")} | ${t("nav.admin")}`,
    robots: {
      index: false,
      follow: false,
    },
  };
}

export default async function AdminSettingsPage() {
  const { t } = await getServerI18n();
  let session;
  try {
    session = await requirePlatformAdmin({ allowRedirect: true });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      redirect("/auth/sign-in?next=%2Fadmin%2Fsettings");
    }
    if (error instanceof ForbiddenError) {
      return null;
    }
    throw error;
  }

  // Run sequentially to preserve PM-011 (<= 4 concurrent DB queries on Supavisor pooler)
  const maintenanceState = await getMaintenanceStateFromDb();
  const initialRules = await listModerationFilterRules();
  const initialFirstNJobsRequireReview = await getFirstNJobsRequireReview();
  const isSuperAdmin = session.user.platformRole === "superadmin";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="flex items-start gap-2 text-balance font-display text-2xl font-bold tracking-[-0.01em] text-[var(--text-primary)]">
          <Settings
            className="mt-0.5 h-6 w-6 shrink-0 text-[var(--accent-coral)]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>{t("adminSettings.pageTitle")}</span>
        </h1>
        <p className="text-sm text-[var(--text-secondary)]">
          {t("adminSettings.pageSubtitle")}
        </p>
      </div>

      <MaintenanceModeCard initialState={maintenanceState} isSuperAdmin={isSuperAdmin} />

      <FilterRulesManager
        initialRules={initialRules}
        initialFirstNJobsRequireReview={initialFirstNJobsRequireReview}
      />
    </div>
  );
}
