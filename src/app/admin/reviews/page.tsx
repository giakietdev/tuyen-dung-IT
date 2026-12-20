import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { MessageSquareText } from "lucide-react";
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
import { t } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `Duyệt Đánh giá Công ty | ${t("nav.admin")}`,
  robots: {
    index: false,
    follow: false,
  },
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function AdminReviewsPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<{ status?: string; flag?: string; id?: string; page?: string }>;
}>) {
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
  const parsedFilter = listReviewsAdminFilterSchema.safeParse({
    status: rawParams.status,
    flag: rawParams.flag,
    page: rawParams.page,
    pageSize: 25,
  });

  const activeFilter = parsedFilter.success
    ? parsedFilter.data
    : {
        status: "pending_moderation" as const,
        flag: undefined,
        page: 1,
        pageSize: 25,
      };

  const rawId = rawParams.id?.trim() || "";
  const targetId = UUID_REGEX.test(rawId) ? rawId : null;

  const [reviewsResult, summary] = await Promise.all([
    listReviewsForAdmin(activeFilter),
    getAdminModerationSummary(),
  ]);

  let displayedItems = reviewsResult.items;
  let displayedTotal = reviewsResult.total;
  let displayedPage = reviewsResult.page;

  if (targetId) {
    let matched = reviewsResult.items.find((item) => item.id === targetId);
    if (!matched) {
      const allFallback = await listReviewsForAdmin({
        status: "all",
        page: 1,
        pageSize: 100,
      });
      matched = allFallback.items.find((item) => item.id === targetId);
    }
    displayedItems = matched ? [matched] : [];
    displayedTotal = displayedItems.length;
    displayedPage = 1;
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="flex items-start gap-2 text-balance font-display text-2xl font-bold tracking-[-0.01em] text-[var(--text-primary)]">
          <MessageSquareText
            className="mt-0.5 h-6 w-6 shrink-0 text-[var(--accent-coral)]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>Kiểm duyệt Đánh giá Công ty</span>
        </h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Rà soát các đánh giá ẩn danh bị gắn cờ rủi ro, xử lý báo cáo vi phạm và áp dụng strike
          chống lạm dụng qua Blind Vault.
        </p>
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
