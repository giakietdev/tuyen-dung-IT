import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ScrollText } from "lucide-react";
import { AuditLogsTable } from "@/features/admin/components/audit-logs-table";
import { queryAuditLogs } from "@/features/admin/ops-service";
import {
  ForbiddenError,
  requirePlatformAdmin,
  UnauthorizedError,
} from "@/features/auth/guards";
import { getServerI18n } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: `${t("adminOps.navAuditLogs")} | ${t("nav.admin")}`,
    robots: {
      index: false,
      follow: false,
    },
  };
}

export default async function AdminAuditLogsPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<{
    action?: string;
    targetType?: string;
    actor?: string;
    dateFrom?: string;
    dateTo?: string;
    page?: string;
  }>;
}>) {
  const { t } = await getServerI18n();
  try {
    await requirePlatformAdmin({ allowRedirect: true });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      redirect("/auth/sign-in?next=%2Fadmin%2Faudit-logs");
    }
    if (error instanceof ForbiddenError) {
      return null;
    }
    throw error;
  }

  const rawParams = await searchParams;
  const pageNumber = Number(rawParams.page);
  const safePage = Number.isInteger(pageNumber) && pageNumber >= 1 ? pageNumber : 1;

  const trimmedDateFrom = rawParams.dateFrom?.trim();
  const trimmedDateTo = rawParams.dateTo?.trim();
  const dateFromStartOfDay = trimmedDateFrom
    ? /^\d{4}-\d{2}-\d{2}$/.test(trimmedDateFrom)
      ? `${trimmedDateFrom}T00:00:00.000+07:00`
      : trimmedDateFrom
    : undefined;
  const dateToEndOfDay = trimmedDateTo
    ? /^\d{4}-\d{2}-\d{2}$/.test(trimmedDateTo)
      ? `${trimmedDateTo}T23:59:59.999+07:00`
      : trimmedDateTo
    : undefined;

  const result = await queryAuditLogs({
    action: rawParams.action,
    targetType: rawParams.targetType,
    actorQuery: rawParams.actor,
    dateFrom: dateFromStartOfDay,
    dateTo: dateToEndOfDay,
    page: safePage,
    pageSize: 25,
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="flex items-start gap-2 text-balance font-display text-2xl font-bold tracking-[-0.01em] text-[var(--text-primary)]">
          <ScrollText
            className="mt-0.5 h-6 w-6 shrink-0 text-[var(--accent-sky)]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>{t("adminOps.auditLogsTitle")}</span>
        </h1>
        <p className="text-sm text-[var(--text-secondary)]">
          {t("adminOps.auditLogsSubtitle")}
        </p>
      </div>

      <AuditLogsTable
        items={result.items}
        total={result.total}
        page={result.page}
        pageSize={result.pageSize}
        filters={{
          action: rawParams.action ?? "",
          targetType: rawParams.targetType ?? "",
          actorQuery: rawParams.actor ?? "",
          dateFrom: rawParams.dateFrom ?? "",
          dateTo: rawParams.dateTo ?? "",
        }}
      />
    </div>
  );
}
