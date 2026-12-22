import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { requireSession } from "@/features/auth/guards";
import { MyReviewsManager } from "@/features/reviews/components/my-reviews-manager";
import { listMyUnburnedReviews } from "@/features/reviews/queries";
import { getServerI18n } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("reviews.myReviews.title"),
  };
}

export default async function CandidateReviewsPage() {
  const [{ t }, session] = await Promise.all([getServerI18n(), requireSession()]);
  const reviews = await listMyUnburnedReviews(session.user.id);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-[-0.01em] text-[var(--text-primary)]">
            {t("reviews.myReviews.title")}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {t("reviews.myReviews.subtitle")}
          </p>
        </div>
        <Badge variant="outline" className="tabular-nums">
          {t("candidateUi.pages.reviews.linkedCountBadge", { count: reviews.length })}
        </Badge>
      </header>

      <div
        role="note"
        className="flex items-start gap-2.5 rounded-xl border border-[#a7f3d0] bg-[var(--accent-primary-soft)]/50 px-4 py-3 text-xs leading-relaxed text-[var(--status-success-text)]"
      >
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        <p>{t("reviews.myReviews.vaultPrivacyNote")}</p>
      </div>

      <MyReviewsManager
        initialReviews={reviews}
        authorName={session.user.name}
        authorEmail={session.user.email}
      />
    </div>
  );
}
