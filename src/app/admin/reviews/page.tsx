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

export default async function AdminReviewsPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<{ status?: string; flag?: string; page?: string }>;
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

  const [reviewsResult, summary] = await Promise.all([
    listReviewsForAdmin(activeFilter),
    getAdminModerationSummary(),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="inline-flex items-center gap-2 font-display text-2xl font-bold tracking-[-0.01em] text-[var(--text-primary)]">
          <MessageSquareText
            className="h-6 w-6 text-[var(--accent-coral)]"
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
        items={reviewsResult.items}
        activeStatus={activeFilter.status}
        activeFlag={activeFilter.flag ?? null}
        pendingCount={summary.pendingReviewsCount}
        total={reviewsResult.total}
        page={reviewsResult.page}
        pageSize={reviewsResult.pageSize}
      />
    </div>
  );
}
