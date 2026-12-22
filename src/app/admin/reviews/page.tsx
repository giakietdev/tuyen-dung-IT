import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { MessageSquareText } from "lucide-react";
import { AdminInfoToggletip } from "@/features/admin/components/admin-queue-primitives";
import { ReviewModerationList } from "@/features/admin/components/review-moderation-list";
import { getAdminModerationSummary } from "@/features/admin/queries";
import {
  listReviewsAdminFilterSchema,
  listReviewsForAdmin,
} from "@/features/admin/reviews-service";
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
    title: `${t("adminUi.reviewsMetaTitle")} | ${t("nav.admin")}`,
    robots: {
      index: false,
      follow: false,
    },
  };
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function AdminReviewsPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<{ status?: string; flag?: string; id?: string; page?: string }>;
}>) {
  const { t } = await getServerI18n();
  try {
    await requirePlatformAdmin({ allowRedirect: true });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      redirect("/auth/sign-in?next=%2Fadmin%2Freviews");
    }
    if (error instanceof ForbiddenError) {
      return null;
    }
    throw error;
  }

  const rawParams = await searchParams;
  const rawId = rawParams.id?.trim() || "";
  const targetId = UUID_REGEX.test(rawId) ? rawId : null;

  const parsedFilter = listReviewsAdminFilterSchema.safeParse({
    status: rawParams.status,
    flag: rawParams.flag,
    targetId: targetId ?? undefined,
    page: rawParams.page,
    pageSize: 25,
  });

  const activeFilter = parsedFilter.success
    ? parsedFilter.data
    : {
        status: "pending_moderation" as const,
        flag: undefined,
        targetId: targetId ?? undefined,
        page: 1,
        pageSize: 25,
      };

  const [reviewsResult, summary] = await Promise.all([
    listReviewsForAdmin({
      ...activeFilter,
      targetId: targetId ?? undefined,
    }),
    getAdminModerationSummary(),
  ]);

  const displayedItems = reviewsResult.items;
  const displayedTotal = reviewsResult.total;
  const displayedPage = reviewsResult.page;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex items-center gap-2 text-balance font-display text-2xl font-bold tracking-[-0.01em] text-[var(--text-primary)]">
          <MessageSquareText
            className="h-6 w-6 shrink-0 text-[var(--accent-coral)]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>{t("adminUi.reviewsPageTitle")}</span>
        </h1>
        <AdminInfoToggletip
          triggerLabel={t("adminOps.reviewBlindVaultTrigger")}
          content={t("adminUi.reviewBlindVaultBody")}
        />
      </div>

      <ReviewModerationList
        items={displayedItems}
        activeStatus={activeFilter.status}
        activeFlag={activeFilter.flag ?? null}
        targetId={targetId}
        pendingCount={summary.pendingReviewsCount}
        total={displayedTotal}
        page={displayedPage}
        pageSize={reviewsResult.pageSize}
      />
    </div>
  );
}
