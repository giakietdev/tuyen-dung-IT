import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { NavUsersCraftIcon } from "@/components/icons/craft-icons";
import { AdminInfoToggletip } from "@/features/admin/components/admin-queue-primitives";
import { UserManagementList } from "@/features/admin/components/user-management-list";
import {
  userRoleFilterSchema,
  userStatusFilterSchema,
} from "@/features/admin/users-schemas";
import { listUsersForAdminPaginated } from "@/features/admin/users-service";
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
    title: `${t("adminUsers.title")} | ${t("nav.admin")}`,
    robots: {
      index: false,
      follow: false,
    },
  };
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function AdminUsersPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<{
    status?: string;
    role?: string;
    q?: string;
    id?: string;
    page?: string;
  }>;
}>) {
  const { t } = await getServerI18n();
  let session;
  try {
    session = await requirePlatformAdmin({ allowRedirect: true });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      redirect("/auth/sign-in?next=%2Fadmin%2Fusers");
    }
    if (error instanceof ForbiddenError) {
      return null;
    }
    throw error;
  }

  const rawParams = await searchParams;
  const parsedStatus = userStatusFilterSchema.safeParse(rawParams.status);
  const activeStatus = parsedStatus.success ? parsedStatus.data : "all";

  const parsedRole = userRoleFilterSchema.safeParse(rawParams.role);
  const activeRole = parsedRole.success ? parsedRole.data : "all";

  const query = rawParams.q?.trim() || "";
  const rawId = rawParams.id?.trim() || "";
  const targetId = UUID_REGEX.test(rawId) ? rawId : null;
  const parsedPage = Number(rawParams.page);
  const safePage = Number.isInteger(parsedPage) && parsedPage >= 1 ? parsedPage : 1;

  const usersResult = await listUsersForAdminPaginated({
    status: activeStatus,
    role: activeRole,
    query: query || undefined,
    targetId: targetId ?? undefined,
    page: safePage,
    pageSize: 25,
  });

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="flex items-center gap-2 text-balance font-display text-2xl font-bold tracking-[-0.01em] text-[var(--text-primary)]">
            <NavUsersCraftIcon className="h-6 w-6 shrink-0" />
            <span>{t("adminUsers.title")}</span>
          </h1>
          <AdminInfoToggletip
            triggerLabel={t("adminUsers.ruleTrigger")}
            content={t("adminUsers.ruleBody")}
          />
        </div>
        <p className="text-sm text-[var(--text-secondary)]">{t("adminUsers.subtitle")}</p>
      </div>

      <UserManagementList
        users={usersResult.items}
        counts={usersResult.counts}
        currentActorId={session.user.id}
        currentActorRole={session.user.platformRole}
        activeStatus={activeStatus}
        activeRole={activeRole}
        query={query}
        targetId={targetId}
        total={usersResult.total}
        page={usersResult.page}
        pageSize={usersResult.pageSize}
      />
    </div>
  );
}
