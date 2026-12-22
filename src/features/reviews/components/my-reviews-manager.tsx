"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Building2,
  Clock,
  ExternalLink,
  Flame,
  Pencil,
  ShieldCheck,
  Star,
  Trash2,
  Undo2,
} from "lucide-react";
import { toast } from "sonner";
import { useI18n } from "@/components/i18n/locale-provider";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  burnReviewReceiptAction,
  retractPublishedReviewAction,
  withdrawMyReviewAction,
} from "@/features/reviews/actions";
import { ReviewComposerDialog } from "@/features/reviews/components/review-composer-dialog";
import type { MyUnburnedReviewItem } from "@/features/reviews/types";
import type { Translator } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface MyReviewsManagerProps {
  initialReviews: MyUnburnedReviewItem[];
  authorName: string;
  authorEmail: string;
}

type ConfirmActionKind = "withdraw" | "burn" | "retract";

function resolveStatusBadge(
  review: MyUnburnedReviewItem,
  t: Translator
): {
  label: string;
  variant: "success" | "sky" | "warning" | "danger" | "secondary" | "outline";
} {
  if (review.canEdit) {
    return { label: t("reviews.myReviews.statuses.grace_24h"), variant: "sky" };
  }
  if (review.status === "published" && !review.isPubliclyVisible) {
    return { label: t("reviews.myReviews.statuses.batch_queue"), variant: "warning" };
  }
  if (review.status === "published") {
    return { label: t("reviews.myReviews.statuses.published"), variant: "success" };
  }
  if (review.status === "pending_moderation") {
    return { label: t("reviews.myReviews.statuses.pending_moderation"), variant: "warning" };
  }
  if (review.status === "rejected") {
    return { label: t("reviews.myReviews.statuses.rejected"), variant: "danger" };
  }
  if (review.status === "hidden") {
    return { label: t("reviews.myReviews.statuses.hidden"), variant: "secondary" };
  }
  return { label: t("reviews.myReviews.statuses.retracted_by_author"), variant: "outline" };
}

function formatLocalizedDateTime(
  iso: string | null,
  intlLocale: "vi-VN" | "en-US"
): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(intlLocale, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(date);
}

export function MyReviewsManager({
  initialReviews,
  authorName,
  authorEmail,
}: MyReviewsManagerProps) {
  const router = useRouter();
  const { intlLocale, t } = useI18n();
  const [removedIds, setRemovedIds] = React.useState<ReadonlySet<string>>(() => new Set());
  const [retractedIds, setRetractedIds] = React.useState<ReadonlySet<string>>(() => new Set());
  const [editingReview, setEditingReview] = React.useState<MyUnburnedReviewItem | null>(null);
  const [confirmTarget, setConfirmTarget] = React.useState<{
    review: MyUnburnedReviewItem;
    kind: ConfirmActionKind;
  } | null>(null);
  const [isPending, startTransition] = React.useTransition();

  const reviews = React.useMemo(
    () =>
      initialReviews
        .filter((item) => !removedIds.has(item.id))
        .map((item) =>
          retractedIds.has(item.id)
            ? {
                ...item,
                status: "retracted_by_author" as const,
                canEdit: false,
                canWithdraw: false,
                canRetract: false,
                isPubliclyVisible: false,
              }
            : item
        ),
    [initialReviews, removedIds, retractedIds]
  );

  const handleConfirmAction = () => {
    if (!confirmTarget) return;
    const { review, kind } = confirmTarget;

    startTransition(async () => {
      if (kind === "withdraw") {
        const res = await withdrawMyReviewAction({ reviewId: review.id });
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        setRemovedIds((prev) => new Set(prev).add(review.id));
        toast.success(t("publicUi.reviewWithdrawToast"));
        setConfirmTarget(null);
        router.refresh();
        return;
      }

      if (kind === "burn") {
        const res = await burnReviewReceiptAction({ reviewId: review.id });
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        setRemovedIds((prev) => new Set(prev).add(review.id));
        toast.success(t("publicUi.reviewBurnToast"));
        setConfirmTarget(null);
        router.refresh();
        return;
      }

      const res = await retractPublishedReviewAction({ reviewId: review.id });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setRetractedIds((prev) => new Set(prev).add(review.id));
      toast.success(t("publicUi.reviewRetractToast"));
      setConfirmTarget(null);
      router.refresh();
    });
  };

  if (reviews.length === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
          <Building2 className="h-9 w-9 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            {t("reviews.myReviews.emptyTitle")}
          </h2>
          <p className="max-w-md text-sm text-[var(--text-secondary)]">
            {t("reviews.myReviews.emptyDescription")}
          </p>
          <Link
            href="/companies"
            className={cn(buttonVariants({ variant: "default", size: "default" }), "mt-2 min-h-[40px]")}
          >
            <span>{t("reviews.myReviews.exploreCompanies")}</span>
          </Link>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {reviews.map((review) => {
        const statusMeta = resolveStatusBadge(review, t);
        return (
          <article
            key={review.id}
            className="flex flex-col gap-4 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-crisp)]"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/companies/${review.organizationSlug}#reviews`}
                    className="inline-flex items-center gap-1.5 text-base font-semibold text-[var(--text-primary)] hover:text-[var(--accent-primary)]"
                  >
                    <span>{review.organizationName}</span>
                    <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </Link>
                  <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
                  <Badge
                    variant={
                      review.proofTier === "verified_employee"
                        ? "success"
                        : review.proofTier === "verified_interviewee"
                          ? "sky"
                          : "outline"
                    }
                  >
                    <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    <span>{t(`reviews.proofTiers.${review.proofTier}`)}</span>
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
                  <span className="inline-flex items-center gap-1 font-semibold tabular-nums text-[var(--text-primary)]">
                    <Star
                      className="h-3.5 w-3.5 text-amber-500"
                      fill="currentColor"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    {review.overallRating}.0 / 5
                  </span>
                  <span>· {t(`reviews.tracks.${review.reviewTrack}`)}</span>
                  {review.displayPeriodLabel ? <span>· {review.displayPeriodLabel}</span> : null}
                  {review.canEdit && review.editableUntil ? (
                    <span className="inline-flex items-center gap-1 text-[var(--accent-sky-text)]">
                      <Clock className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      {t("publicUi.reviewEditDeadline", {
                        time: formatLocalizedDateTime(review.editableUntil, intlLocale) ?? "",
                      })}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                {review.titlePlain}
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-3">
                  <p className="text-xs font-semibold text-[var(--status-success-text)]">
                    {t("reviews.prosLabel")}
                  </p>
                  <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-[var(--text-secondary)]">
                    {review.prosPlain}
                  </p>
                </div>
                <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-3">
                  <p className="text-xs font-semibold text-[var(--accent-coral-text)]">
                    {t("reviews.consLabel")}
                  </p>
                  <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-[var(--text-secondary)]">
                    {review.consPlain}
                  </p>
                </div>
              </div>
              {review.moderationNotePlain ? (
                <p className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                  {t("publicUi.reviewModerationNote", { note: review.moderationNotePlain })}
                </p>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-3">
              <div className="flex flex-wrap items-center gap-2">
                {review.canEdit ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setEditingReview(review)}
                  >
                    <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    <span>{t("reviews.editReviewAction")}</span>
                  </Button>
                ) : null}

                {review.canWithdraw ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setConfirmTarget({ review, kind: "withdraw" })}
                  >
                    <Undo2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    <span>{t("reviews.myReviews.withdrawAction")}</span>
                  </Button>
                ) : null}

                {review.canRetract ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="text-[var(--status-danger-text)] hover:border-[var(--status-danger)]/40 hover:bg-[var(--status-danger-soft)]"
                    onClick={() => setConfirmTarget({ review, kind: "retract" })}
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    <span>{t("reviews.myReviews.retractAction")}</span>
                  </Button>
                ) : null}
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                className="text-[var(--accent-coral-text)] hover:border-[#fed7aa] hover:bg-[var(--accent-coral-soft)]/70"
                onClick={() => setConfirmTarget({ review, kind: "burn" })}
              >
                <Flame className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("reviews.myReviews.burnReceiptAction")}</span>
              </Button>
            </div>
          </article>
        );
      })}

      {/* Edit Dialog */}
      {editingReview ? (
        <ReviewComposerDialog
          open={Boolean(editingReview)}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setEditingReview(null);
          }}
          organizationId={editingReview.organizationId}
          organizationName={editingReview.organizationName}
          proofTier={editingReview.proofTier}
          reviewTrack={editingReview.reviewTrack}
          authorName={authorName}
          authorEmail={authorEmail}
          editingReview={editingReview}
          onSuccess={() => setEditingReview(null)}
        />
      ) : null}

      {/* Confirmation Dialog for Withdraw / Burn Receipt / Retract */}
      <Dialog
        open={Boolean(confirmTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setConfirmTarget(null);
        }}
      >
        <DialogContent>
          {confirmTarget ? (
            <>
              <DialogHeader>
                <DialogTitle>
                  {confirmTarget.kind === "burn"
                    ? t("reviews.myReviews.burnDialogTitle")
                    : confirmTarget.kind === "retract"
                      ? t("reviews.myReviews.retractDialogTitle")
                      : t("reviews.myReviews.withdrawDialogTitle")}
                </DialogTitle>
                <DialogDescription>
                  {confirmTarget.kind === "burn"
                    ? t("reviews.myReviews.burnDialogDescription")
                    : confirmTarget.kind === "retract"
                      ? t("reviews.myReviews.retractDialogDescription")
                      : t("reviews.myReviews.withdrawDialogDescription")}
                </DialogDescription>
              </DialogHeader>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setConfirmTarget(null)}
                  disabled={isPending}
                >
                  {t("common.cancel")}
                </Button>
                <Button
                  type="button"
                  variant={confirmTarget.kind === "withdraw" ? "default" : "destructive"}
                  onClick={handleConfirmAction}
                  disabled={isPending}
                >
                  {isPending
                    ? t("common.loading")
                    : confirmTarget.kind === "burn"
                      ? t("reviews.myReviews.burnConfirmAction")
                      : confirmTarget.kind === "retract"
                        ? t("reviews.myReviews.retractConfirmAction")
                        : t("reviews.myReviews.withdrawAction")}
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
