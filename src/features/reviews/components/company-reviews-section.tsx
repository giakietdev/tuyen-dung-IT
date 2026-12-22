"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  Info,
  Lock,
  MessageSquarePlus,
  Pencil,
  ShieldCheck,
  Star,
} from "lucide-react";
import { useI18n } from "@/components/i18n/locale-provider";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { ReviewTrack } from "@/db/schema/reviews";
import { ReviewCard } from "@/features/reviews/components/review-card";
import { ReviewComposerDialog } from "@/features/reviews/components/review-composer-dialog";
import type {
  CompanyReviewSortOption,
  CompanyReviewsPageData,
} from "@/features/reviews/queries";
import type { CommunityGateStatus, MyUnburnedReviewItem } from "@/features/reviews/types";
import type { Translator } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface CompanyReviewsSectionProps {
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  data: CompanyReviewsPageData;
  activeTrack: ReviewTrack | "all";
  verifiedOnly: boolean;
  activeSort: CompanyReviewSortOption;
  isSignedIn: boolean;
  canEmployerReply: boolean;
  authorName?: string | null;
  authorEmail?: string | null;
}

function SubRatingBar({
  label,
  score,
  tone = "emerald",
}: {
  label: string;
  score: number;
  tone?: "emerald" | "sky";
}) {
  const pct = Math.min(100, Math.max(0, (score / 5) * 100));
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-[var(--text-secondary)]">{label}</span>
        <span className="font-semibold tabular-nums text-[var(--text-primary)]">
          {score.toFixed(1)}
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-300",
            tone === "sky" ? "bg-[var(--accent-sky)]" : "bg-[var(--accent-primary)]"
          )}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function formatLocalizedDateTime(
  iso: string | null | undefined,
  intlLocale: "vi-VN" | "en-US"
): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Intl.DateTimeFormat(intlLocale, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(parsed);
}

function resolveUnburnedStatusLabel(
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

const COMMUNITY_GATE_KEYS: ReadonlyArray<keyof CommunityGateStatus> = [
  "emailVerified",
  "nonDisposableEmail",
  "accountAgeMet",
  "profileCompletenessMet",
  "uniqueCvUploaded",
];

export function CompanyReviewsSection({
  organizationId,
  organizationName,
  organizationSlug,
  data,
  activeTrack,
  verifiedOnly,
  activeSort,
  isSignedIn,
  canEmployerReply,
  authorName,
  authorEmail,
}: CompanyReviewsSectionProps) {
  const router = useRouter();
  const { intlLocale, t } = useI18n();
  const [composerOpen, setComposerOpen] = React.useState(false);
  const [editingReview, setEditingReview] = React.useState<MyUnburnedReviewItem | null>(null);

  const { summary, viewerEligibility, viewerUnburnedReview } = data;

  const buildFilterHref = (next: {
    track?: ReviewTrack | "all";
    verifiedOnly?: boolean;
    sort?: CompanyReviewSortOption;
    page?: number;
  }): string => {
    const params = new URLSearchParams();
    const targetTrack = next.track ?? activeTrack;
    const targetVerified = next.verifiedOnly ?? verifiedOnly;
    const targetSort = next.sort ?? activeSort;
    const targetPage = next.page ?? 1;

    if (targetTrack !== "all") params.set("reviewTrack", targetTrack);
    if (targetVerified) params.set("verifiedOnly", "1");
    if (targetSort !== "newest") params.set("reviewSort", targetSort);
    if (targetPage > 1) params.set("reviewPage", String(targetPage));

    const qs = params.toString();
    return qs
      ? `/companies/${organizationSlug}?${qs}#reviews`
      : `/companies/${organizationSlug}#reviews`;
  };

  const openCreateComposer = () => {
    setEditingReview(null);
    setComposerOpen(true);
  };

  const openEditComposer = (review: MyUnburnedReviewItem) => {
    setEditingReview(review);
    setComposerOpen(true);
  };

  const unburnedStatus = viewerUnburnedReview
    ? resolveUnburnedStatusLabel(viewerUnburnedReview, t)
    : null;

  return (
    <section id="reviews" aria-label={t("reviews.sectionTitle")} className="flex flex-col gap-5">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
            {t("reviews.sectionTitle")}
          </h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {t("reviews.sectionSubtitle")}
          </p>
        </div>

        {viewerEligibility.eligible ? (
          <Button type="button" onClick={openCreateComposer} className="shrink-0">
            <MessageSquarePlus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("reviews.writeReviewAction")}</span>
          </Button>
        ) : null}
      </div>

      {/* Overview Card: Score + Sub-ratings + Methodology */}
      <Card className="shadow-[var(--shadow-crisp)]">
        <CardHeader className="pb-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            {summary.displayState === "official" && summary.bayesianScore !== null ? (
              <div className="flex items-center gap-4">
                <div className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-xl border border-[#a7f3d0] bg-[var(--accent-primary-soft)]">
                  <span className="font-display text-2xl font-extrabold leading-none tabular-nums text-[var(--status-success-text)]">
                    {summary.bayesianScore.toFixed(1)}
                  </span>
                  <div className="mt-1 inline-flex items-center gap-0.5 text-amber-500">
                    <Star className="h-3 w-3" fill="currentColor" strokeWidth={1.75} aria-hidden="true" />
                    <span className="text-[10px] font-semibold tabular-nums text-[var(--status-success-text)]">
                      / 5.0
                    </span>
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="success">
                      <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      <span>{t("reviews.officialBadge")}</span>
                    </Badge>
                    {summary.recommendRate !== null ? (
                      <Badge variant="outline" className="tabular-nums">
                        {t("reviews.recommendRateLabel", { rate: summary.recommendRate })}
                      </Badge>
                    ) : null}
                  </div>
                  <p className="text-xs text-[var(--text-muted)] tabular-nums">
                    {t("reviews.totalReviewsCount", { count: summary.totalCount })} ·{" "}
                    {t("reviews.verifiedReviewsCount", { count: summary.verifiedCount })}
                  </p>
                </div>
              </div>
            ) : summary.displayState === "community_reference" &&
              summary.bayesianScore !== null ? (
              <div className="flex items-center gap-4">
                <div className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-xl border border-[#fed7aa] bg-[var(--accent-coral-soft)]/70">
                  <span className="font-display text-2xl font-extrabold leading-none tabular-nums text-[var(--accent-coral-text)]">
                    {summary.bayesianScore.toFixed(1)}
                  </span>
                  <span className="mt-1 text-[10px] font-semibold text-[var(--accent-coral-text)]">
                    {t("publicUi.communityReferenceShort")}
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="coral">{t("reviews.communityReferenceBadge")}</Badge>
                    {summary.recommendRate !== null ? (
                      <Badge variant="outline" className="tabular-nums">
                        {t("reviews.recommendRateLabel", { rate: summary.recommendRate })}
                      </Badge>
                    ) : null}
                  </div>
                  <p className="text-xs text-[var(--text-muted)] tabular-nums">
                    {t("reviews.totalReviewsCount", { count: summary.totalCount })} ·{" "}
                    {t("reviews.verifiedReviewsCount", { count: summary.verifiedCount })}
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                  <Star className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                </div>
                <div>
                  <CardTitle className="text-base">{t("reviews.insufficientTitle")}</CardTitle>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                    {t("reviews.insufficientDescription")}
                  </p>
                </div>
              </div>
            )}

            {/* Track breakdown pills */}
            {summary.totalCount > 0 ? (
              <div className="flex flex-wrap gap-2 text-xs tabular-nums">
                <Badge variant="outline">
                  {t("reviews.filterTrackWorkplace")}: {summary.workplaceCount}
                </Badge>
                <Badge variant="outline">
                  {t("reviews.filterTrackInterview")}: {summary.interviewCount}
                </Badge>
              </div>
            ) : null}
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-4 pt-0">
          {/* Sub-rating bars: 5 Workplace + 3 Interview */}
          {summary.workplaceAverages || summary.interviewAverages ? (
            <div className="grid gap-5 border-t border-[var(--border-default)] pt-4 md:grid-cols-2">
              {summary.workplaceAverages ? (
                <div className="flex flex-col gap-2.5">
                  <p className="text-xs font-semibold text-[var(--text-primary)]">
                    {t("reviews.workplaceCriteriaTitle")}
                  </p>
                  <SubRatingBar
                    label={t("reviews.criteria.salary")}
                    score={summary.workplaceAverages.salary}
                  />
                  <SubRatingBar
                    label={t("reviews.criteria.training")}
                    score={summary.workplaceAverages.training}
                  />
                  <SubRatingBar
                    label={t("reviews.criteria.management")}
                    score={summary.workplaceAverages.management}
                  />
                  <SubRatingBar
                    label={t("reviews.criteria.culture")}
                    score={summary.workplaceAverages.culture}
                  />
                  <SubRatingBar
                    label={t("reviews.criteria.workspace")}
                    score={summary.workplaceAverages.workspace}
                  />
                </div>
              ) : null}

              {summary.interviewAverages ? (
                <div className="flex flex-col gap-2.5">
                  <p className="text-xs font-semibold text-[var(--text-primary)]">
                    {t("reviews.interviewCriteriaTitle")}
                  </p>
                  <SubRatingBar
                    label={t("reviews.criteria.jdAccuracy")}
                    score={summary.interviewAverages.jdAccuracy}
                    tone="sky"
                  />
                  <SubRatingBar
                    label={t("reviews.criteria.interviewerRespect")}
                    score={summary.interviewAverages.interviewerRespect}
                    tone="sky"
                  />
                  <SubRatingBar
                    label={t("reviews.criteria.processTransparency")}
                    score={summary.interviewAverages.processTransparency}
                    tone="sky"
                  />
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Anti-manipulation methodology disclosure */}
          <details className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/70 px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 font-medium text-[var(--text-primary)]">
              <Info className="h-3.5 w-3.5 text-[var(--accent-sky)]" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("reviews.methodologyToggle")}</span>
            </summary>
            <div className="mt-2.5 space-y-1.5 border-t border-[var(--border-default)] pt-2.5 leading-relaxed">
              <p className="font-semibold text-[var(--text-primary)]">
                {t("reviews.methodologyTitle")}
              </p>
              <ul className="list-disc space-y-1 pl-4">
                <li>{t("reviews.methodologyPoints.blindVault")}</li>
                <li>{t("reviews.methodologyPoints.bayesian")}</li>
                <li>{t("reviews.methodologyPoints.antiAbuse")}</li>
              </ul>
            </div>
          </details>
        </CardContent>
      </Card>

      {/* Viewer's Own Unburned Review Banner */}
      {viewerUnburnedReview && unburnedStatus ? (
        <div className="flex flex-col gap-3 rounded-xl border border-[#bae6fd] bg-[var(--accent-sky-soft)]/50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[var(--accent-sky-text)]">
                {t("publicUi.reviewYourReviewAt", { company: organizationName })}
              </span>
              <Badge variant={unburnedStatus.variant}>{unburnedStatus.label}</Badge>
            </div>
            <p className="text-sm font-medium text-[var(--text-primary)]">
              {viewerUnburnedReview.titlePlain}
            </p>
            {viewerUnburnedReview.canEdit && viewerUnburnedReview.editableUntil ? (
              <p className="text-xs text-[var(--text-muted)]">
                {t("publicUi.reviewEditableUntil", {
                  time: formatLocalizedDateTime(viewerUnburnedReview.editableUntil, intlLocale) ?? "",
                })}
              </p>
            ) : null}
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {viewerUnburnedReview.canEdit ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => openEditComposer(viewerUnburnedReview)}
                className="bg-[var(--bg-surface)]"
              >
                <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("reviews.editReviewAction")}</span>
              </Button>
            ) : null}
            <Link
              href="/candidate/reviews"
              className={cn(
                buttonVariants({ variant: "outline", size: "sm" }),
                "bg-[var(--bg-surface)]"
              )}
            >
              <span>{t("publicUi.reviewManageBtn")}</span>
            </Link>
          </div>
        </div>
      ) : null}

      {/* Eligibility Explanation Card (when user cannot write a review right now) */}
      {!viewerEligibility.eligible && !viewerUnburnedReview ? (
        <div className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-crisp)]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              {viewerEligibility.reason === "COOLING_OFF_72H" ? (
                <Clock
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-coral)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              ) : (
                <Lock
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              )}
              <div className="space-y-1 text-sm">
                <p className="font-medium text-[var(--text-primary)]">
                  {viewerEligibility.message}
                </p>
                {viewerEligibility.cooldownEndsAt ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    {t("publicUi.reviewCooldownUntil", {
                      time: formatLocalizedDateTime(viewerEligibility.cooldownEndsAt, intlLocale) ?? "",
                    })}
                  </p>
                ) : null}
              </div>
            </div>

            {viewerEligibility.reason === "UNAUTHENTICATED" ? (
              <Link
                href={`/auth/sign-in?next=${encodeURIComponent(`/companies/${organizationSlug}`)}`}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                <span>{t("reviews.signInToReview")}</span>
              </Link>
            ) : null}
          </div>

          {viewerEligibility.reason === "COMMUNITY_GATES_UNMET" &&
          viewerEligibility.communityGates ? (
            <div className="grid gap-1.5 border-t border-[var(--border-default)] pt-3 sm:grid-cols-2">
              {COMMUNITY_GATE_KEYS.map((gateKey) => {
                const passed = viewerEligibility.communityGates![gateKey];
                return (
                  <div
                    key={gateKey}
                    className={cn(
                      "flex items-center gap-2 text-xs",
                      passed ? "text-[var(--status-success-text)]" : "text-[var(--text-muted)]"
                    )}
                  >
                    {passed ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    ) : (
                      <Circle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    )}
                    <span>{t(`reviews.gates.${gateKey}`)}</span>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Filter & Sort Controls */}
      <div className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { value: "all", label: t("reviews.filterTrackAll") },
              { value: "workplace", label: t("reviews.filterTrackWorkplace") },
              { value: "interview", label: t("reviews.filterTrackInterview") },
            ] as const
          ).map((tab) => {
            const isActive = activeTrack === tab.value;
            return (
              <Link
                key={tab.value}
                href={buildFilterHref({ track: tab.value, page: 1 })}
                scroll={false}
                className={cn(
                  "inline-flex h-8 items-center rounded-lg border px-3 text-xs font-medium transition-colors",
                  isActive
                    ? "border-[#a7f3d0] bg-[var(--accent-primary-soft)] font-semibold text-[var(--status-success-text)]"
                    : "border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                )}
              >
                {tab.label}
              </Link>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={buildFilterHref({ verifiedOnly: !verifiedOnly, page: 1 })}
            scroll={false}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors",
              verifiedOnly
                ? "border-[#bae6fd] bg-[var(--accent-sky-soft)] font-semibold text-[var(--accent-sky-text)]"
                : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
            )}
          >
            <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>
              {verifiedOnly
                ? t("reviews.filterProofVerifiedOnly")
                : t("reviews.filterProofAll")}
            </span>
          </Link>

          <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
            <span className="sr-only">{t("reviews.sortLabel")}</span>
            <select
              aria-label={t("reviews.sortLabel")}
              value={activeSort}
              onChange={(event) => {
                router.push(
                  buildFilterHref({
                    sort: event.target.value as CompanyReviewSortOption,
                    page: 1,
                  }),
                  { scroll: false }
                );
              }}
              className="h-8 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] focus-visible:border-[var(--accent-primary)] focus-visible:outline-none"
            >
              <option value="newest">{t("reviews.sortNewest")}</option>
              <option value="helpful">{t("reviews.sortHelpful")}</option>
              <option value="highest">{t("reviews.sortHighest")}</option>
              <option value="lowest">{t("reviews.sortLowest")}</option>
            </select>
          </label>
        </div>
      </div>

      {/* Paginated Reviews List */}
      {data.items.length > 0 ? (
        <div className="flex flex-col gap-3.5">
          {data.items.map((review) => (
            <ReviewCard
              key={review.id}
              review={review}
              orgSlug={organizationSlug}
              organizationName={organizationName}
              isSignedIn={isSignedIn}
              canEmployerReply={canEmployerReply}
            />
          ))}
        </div>
      ) : (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-10 text-center">
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              {summary.totalCount > 0
                ? t("reviews.emptyFilteredTitle")
                : t("reviews.emptyCompanyTitle")}
            </p>
            <p className="max-w-md text-xs leading-relaxed text-[var(--text-secondary)]">
              {summary.totalCount > 0
                ? t("reviews.emptyFilteredDescription")
                : t("reviews.emptyCompanyDescription")}
            </p>
            {summary.totalCount > 0 ? (
              <Link
                href={`/companies/${organizationSlug}#reviews`}
                scroll={false}
                className={cn(buttonVariants({ variant: "outline", size: "sm" }), "mt-2")}
              >
                {t("publicUi.reviewResetFilter")}
              </Link>
            ) : null}
          </CardContent>
        </Card>
      )}

      {/* Pagination */}
      {data.totalPages > 1 ? (
        <nav
          aria-label={t("publicUi.paginationReviewsAria")}
          className="flex items-center justify-between border-t border-[var(--border-default)] pt-4"
        >
          {data.page > 1 ? (
            <Link
              href={buildFilterHref({ page: data.page - 1 })}
              scroll={false}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <ChevronLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("common.previousPage")}</span>
            </Link>
          ) : (
            <span />
          )}

          <span className="text-xs tabular-nums text-[var(--text-muted)]">
            {t("common.pageOf", { page: data.page, total: data.totalPages })}
          </span>

          {data.page < data.totalPages ? (
            <Link
              href={buildFilterHref({ page: data.page + 1 })}
              scroll={false}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <span>{t("common.nextPage")}</span>
              <ChevronRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </Link>
          ) : (
            <span />
          )}
        </nav>
      ) : null}

      {/* Review Composer Dialog (Create or 24h Edit) */}
      {viewerEligibility.eligible || editingReview ? (
        <ReviewComposerDialog
          open={composerOpen}
          onOpenChange={setComposerOpen}
          organizationId={organizationId}
          organizationName={organizationName}
          proofTier={
            editingReview?.proofTier ??
            (viewerEligibility.eligible ? viewerEligibility.proofTier : "community_declared")
          }
          reviewTrack={
            editingReview?.reviewTrack ??
            (viewerEligibility.eligible ? viewerEligibility.reviewTrack : "workplace")
          }
          authorName={authorName}
          authorEmail={authorEmail}
          editingReview={editingReview}
        />
      ) : null}
    </section>
  );
}
