import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Building2 } from "lucide-react";
import { AdminInfoToggletip } from "@/features/admin/components/admin-queue-primitives";
import { OrgModerationList } from "@/features/admin/components/org-moderation-list";
import {
  getAdminModerationSummary,
  listOrganizationsForAdminPaginated,
} from "@/features/admin/queries";
import { orgStatusFilterSchema } from "@/features/admin/schemas";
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
    title: `${t("moderation.organizationsQueue")} | ${t("nav.admin")}`,
    robots: {
      index: false,
      follow: false,
    },
  };
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function AdminOrganizationsPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<{ status?: string; q?: string; id?: string; page?: string }>;
}>) {
  const { t } = await getServerI18n();
  try {
    await requirePlatformAdmin({ allowRedirect: true });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      redirect("/auth/sign-in?next=%2Fadmin%2Forganizations");
    }
    if (error instanceof ForbiddenError) {
      return null;
    }
    throw error;
  }

  const rawParams = await searchParams;
  const parsedStatus = orgStatusFilterSchema.safeParse(rawParams.status);
  const activeStatus = parsedStatus.success && parsedStatus.data ? parsedStatus.data : "pending";
  const query = rawParams.q?.trim() || "";
  const rawId = rawParams.id?.trim() || "";
  const targetId = UUID_REGEX.test(rawId) ? rawId : null;
  const parsedPage = Number(rawParams.page);
  const safePage = Number.isInteger(parsedPage) && parsedPage >= 1 ? parsedPage : 1;

  const [orgsResult, summary] = await Promise.all([
    listOrganizationsForAdminPaginated({
      status: activeStatus,
      query: query || undefined,
      targetId: targetId ?? undefined,
      page: safePage,
      pageSize: 20,
    }),
    getAdminModerationSummary(),
  ]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex items-center gap-2 text-balance font-display text-2xl font-bold tracking-[-0.01em] text-[var(--text-primary)]">
          <Building2
            className="h-6 w-6 shrink-0 text-[var(--accent-sky)]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>{t("moderation.organizationsQueue")}</span>
        </h1>
        <AdminInfoToggletip
          triggerLabel={t("adminOps.orgUnlockRuleTrigger")}
          content={t("moderation.reactivationSafetyNote")}
        />
      </div>

      <OrgModerationList
        organizations={orgsResult.items}
        activeStatus={activeStatus}
        pendingCount={summary.pendingOrgsCount}
        query={query}
        targetId={targetId}
        total={orgsResult.total}
        page={orgsResult.page}
        pageSize={orgsResult.pageSize}
      />
    </div>
  );
}
