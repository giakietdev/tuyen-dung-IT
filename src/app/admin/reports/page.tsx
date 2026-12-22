import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Flag } from "lucide-react";
import { z } from "zod";
import {
  ReportsTriageList,
  type ReportStatusFilter,
  type ReportTypeFilter,
} from "@/features/admin/components/reports-triage-list";
import { listReportsAdminFilterSchema } from "@/features/admin/ops-schemas";
import { getOpenReportsCount, listReportsForAdmin } from "@/features/admin/ops-service";
import {
  ForbiddenError,
  requirePlatformAdmin,
  UnauthorizedError,
} from "@/features/auth/guards";
import { getServerI18n } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: `${t("adminOps.navReports")} | ${t("nav.admin")}`,
    robots: {
      index: false,
      follow: false,
    },
  };
}

export default async function AdminReportsPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<{ status?: string; type?: string; targetId?: string; page?: string }>;
}>) {
  const { t } = await getServerI18n();
  try {
    await requirePlatformAdmin({ allowRedirect: true });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      redirect("/auth/sign-in?next=%2Fadmin%2Freports");
    }
    if (error instanceof ForbiddenError) {
      return null;
    }
    throw error;
  }

  const rawParams = await searchParams;
  const parsedTargetId = rawParams.targetId
    ? z.uuid().safeParse(rawParams.targetId.trim())
    : null;
  const activeTargetId = parsedTargetId?.success ? parsedTargetId.data : undefined;

  const parsed = listReportsAdminFilterSchema.safeParse({
    status: rawParams.status ?? "open",
    type: rawParams.type ?? "all",
    targetId: activeTargetId,
    page: rawParams.page ?? 1,
    pageSize: 25,
  });

  const activeStatus: ReportStatusFilter =
    parsed.success && parsed.data.status ? parsed.data.status : "open";
  const activeType: ReportTypeFilter =
    parsed.success && parsed.data.type ? parsed.data.type : "all";
  const page = parsed.success ? parsed.data.page : 1;

  const [reportsResult, openCount] = await Promise.all([
    listReportsForAdmin({
      status: activeStatus,
      type: activeType,
      targetId: activeTargetId,
      page,
      pageSize: 25,
    }),
    getOpenReportsCount(),
  ]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h1 className="flex items-center gap-2 text-balance font-display text-2xl font-bold tracking-[-0.01em] text-[var(--text-primary)]">
          <Flag
            className="h-5 w-5 shrink-0 text-[var(--accent-coral)]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>{t("adminOps.reportsTitle")}</span>
        </h1>
        <p className="text-sm text-[var(--text-secondary)]">
          {t("adminOps.reportsSubtitle")}
        </p>
      </div>

      <ReportsTriageList
        items={reportsResult.items}
        activeStatus={activeStatus}
        activeType={activeType}
        targetId={activeTargetId ?? null}
        openCount={openCount}
        total={reportsResult.total}
        page={reportsResult.page}
        pageSize={reportsResult.pageSize}
      />
    </div>
  );
}
