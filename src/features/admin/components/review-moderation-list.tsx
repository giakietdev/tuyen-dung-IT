"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Flag,
  Loader2,
  MessageSquareText,
  Star,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  ADMIN_FILTER_SELECT_CLASS,
  AdminCompactRiskPills,
  AdminFeedbackBanner,
  AdminQueueFilterBar,
  AdminQueuePagination,
  AdminQueueTableRegion,
  AdminQueueTargetBanner,
  isInteractiveRowTarget,
  type AdminQueueTableHeader,
  type AdminRiskPillItem,
} from "@/features/admin/components/admin-queue-primitives";
import {
  ReviewDetailDrawer,
  formatRiskFlagLabel,
  getProofTierBadge,
  getReviewDecisionMeta,
  getReviewStatusBadge,
  getTrackLabel,
  type ReviewRescanOverride,
  type ReviewRowFeedback,
} from "@/features/admin/components/review-detail-drawer";
import {
  moderateReviewAction,
  rescanReviewAiAction,
} from "@/features/admin/reviews-actions";
import type {
  AdminReviewDecision,
  AdminReviewStatusFilter,
} from "@/features/admin/reviews-service";
import type { AdminCompanyReviewItem } from "@/features/reviews/types";
import { formatVnDate } from "@/lib/datetime";
import { useLocale, useT } from "@/components/i18n/locale-provider";
import type { Locale } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface ReviewModerationListProps {
  items: AdminCompanyReviewItem[];
  activeStatus: AdminReviewStatusFilter;
  activeFlag: string | null;
  targetId?: string | null;
  pendingCount: number;
  total: number;
  page: number;
  pageSize: number;
}

const HIGH_SEVERITY_RISK_FLAGS = new Set([
  "prompt_injection_suspected",
  "legal_allegation",
  "static_doxxing_or_legal",
  "doxxing_pii",
  "self_hr_ip_overlap",
  "competitor_hr_ip_overlap",
  "coordinated_spam",
]);

function buildReviewsHref(params: {
  status: AdminReviewStatusFilter;
  flag: string | null;
  page?: number;
}): string {
  const query = new URLSearchParams();
  query.set("status", params.status);
  if (params.flag) {
    query.set("flag", params.flag);
  }
  if (params.page && params.page > 1) {
    query.set("page", String(params.page));
  }
  return `/admin/reviews?${query.toString()}`;
}

function toCompactRiskPills(flags: ReadonlyArray<string>, locale: Locale): AdminRiskPillItem[] {
  return flags.map((flag) => {
    const label = formatRiskFlagLabel(flag, locale);
    return {
      key: flag,
      label,
      variant: HIGH_SEVERITY_RISK_FLAGS.has(flag) ? "coral" : "warning",
      title: label,
    };
  });
}

export function ReviewModerationList({
  items,
  activeStatus,
  activeFlag,
  targetId = null,
  pendingCount,
  total,
  page,
  pageSize,
}: ReviewModerationListProps) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const reviewStatusTabs = React.useMemo<
    ReadonlyArray<{ value: AdminReviewStatusFilter; label: string }>
  >(
    () => [
      { value: "pending_moderation", label: t("adminUi.statusPending") },
      { value: "published", label: t("adminUi.statusPublishedReview") },
      { value: "hidden", label: t("adminUi.statusHidden") },
      { value: "rejected", label: t("adminUi.statusRejectedModeration") },
      { value: "all", label: t("adminUi.statusAll") },
    ],
    [t],
  );
  const riskFlagFilters = React.useMemo<ReadonlyArray<{ value: string; label: string }>>(
    () => [
      { value: "all", label: t("adminUi.flagAll") },
      { value: "ai_flagged", label: t("adminUi.flagAiFlagged") },
      { value: "ai_unavailable_quarantine", label: t("adminUi.flagAiUnavailable") },
      { value: "self_hr_ip_overlap", label: t("adminUi.flagSelfHrIp") },
      { value: "competitor_hr_ip_overlap", label: t("adminUi.flagCompetitorHrIp") },
      { value: "trigram_duplicate", label: t("adminUi.flagTrigramDuplicate") },
      { value: "burst_quarantine", label: t("adminUi.flagBurstQuarantine") },
      { value: "legal_allegation", label: t("adminUi.flagLegalAllegation") },
      { value: "prompt_injection_suspected", label: t("adminUi.flagPromptInjection") },
    ],
    [t],
  );
  const tableHeaders = React.useMemo<ReadonlyArray<AdminQueueTableHeader>>(
    () => [
      { key: "review", label: t("adminUi.reviewColReviewOrg") },
      { key: "rating", label: t("adminUi.reviewColRatingDate") },
      { key: "status", label: t("adminUi.reviewColStatusReports") },
      { key: "flags", label: t("adminUi.reviewColFlags") },
      { key: "actions", label: t("adminUi.colActions"), align: "right" },
    ],
    [t],
  );
  const [busyReviewId, setBusyReviewId] = React.useState<string | null>(null);
  const [rescanningReviewId, setRescanningReviewId] = React.useState<string | null>(null);
  const [rescanOverrides, setRescanOverrides] = React.useState<
    Record<string, ReviewRescanOverride>
  >({});
  const [feedbackByReview, setFeedbackByReview] = React.useState<
    Record<string, ReviewRowFeedback>
  >({});
  const [queueBannerFeedback, setQueueBannerFeedback] = React.useState<ReviewRowFeedback | null>(
    null,
  );
  const initialTargetItem = targetId
    ? (items.find((item) => item.id === targetId) ?? null)
    : null;
  const [selectedReviewId, setSelectedReviewId] = React.useState<string | null>(
    () => initialTargetItem?.id ?? null,
  );
  const [completedSnapshot, setCompletedSnapshot] =
    React.useState<AdminCompanyReviewItem | null>(() => initialTargetItem);
  const [autoOpenedTargetId, setAutoOpenedTargetId] = React.useState<string | null>(
    () => initialTargetItem?.id ?? null,
  );

  // Auto-open Side Drawer once when deep-linked with ?id=<uuid> matching an item in the page.
  if (targetId && autoOpenedTargetId !== targetId) {
    const matched = items.find((item) => item.id === targetId);
    if (matched) {
      setAutoOpenedTargetId(targetId);
      setSelectedReviewId(matched.id);
      setCompletedSnapshot(matched);
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const liveSelectedItem = selectedReviewId
    ? (items.find((item) => item.id === selectedReviewId) ?? null)
    : null;
  const drawerItem =
    liveSelectedItem ??
    (completedSnapshot && completedSnapshot.id === selectedReviewId ? completedSnapshot : null);
  const isCompletedOutsideList = Boolean(
    selectedReviewId && !liveSelectedItem && completedSnapshot?.id === selectedReviewId,
  );
  const currentDrawerIndex = selectedReviewId
    ? items.findIndex((item) => item.id === selectedReviewId)
    : -1;

  function openDrawerForItem(item: AdminCompanyReviewItem) {
    setSelectedReviewId(item.id);
    setCompletedSnapshot(item);
  }

  function handleDrawerOpenChange(open: boolean) {
    if (!open) {
      setSelectedReviewId(null);
      setCompletedSnapshot(null);
    }
  }

  function handleDrawerPrev() {
    if (currentDrawerIndex > 0) {
      const prevItem = items[currentDrawerIndex - 1];
      if (prevItem) {
        openDrawerForItem(prevItem);
      }
    }
  }

  function handleDrawerNext() {
    if (currentDrawerIndex >= 0 && currentDrawerIndex < items.length - 1) {
      const nextItem = items[currentDrawerIndex + 1];
      if (nextItem) {
        openDrawerForItem(nextItem);
      }
    }
  }

  function handleAdvanceAfterCompletion() {
    const firstItem = items[0];
    if (firstItem) {
      openDrawerForItem(firstItem);
    } else {
      handleDrawerOpenChange(false);
    }
  }

  async function handleRescanAi(reviewId: string) {
    setRescanningReviewId(reviewId);
    try {
      const result = await rescanReviewAiAction({ reviewId });
      if (!result.ok) {
        setFeedbackByReview((prev) => ({
          ...prev,
          [reviewId]: { type: "error", message: result.error },
        }));
        return;
      }

      setRescanOverrides((prev) => ({
        ...prev,
        [reviewId]: {
          riskFlags: result.riskFlags,
          moderationSummaryJson: result.moderationSummaryJson,
        },
      }));
      setFeedbackByReview((prev) => ({
        ...prev,
        [reviewId]: {
          type: "success",
          message: t("adminFull.review.rescanSuccess"),
        },
      }));
      router.refresh();
    } finally {
      setRescanningReviewId(null);
    }
  }

  async function submitModerationDecision(params: {
    reviewId: string;
    decision: AdminReviewDecision;
    reason: string;
    issueStrike: boolean;
    fromQuickRow?: boolean;
  }): Promise<boolean> {
    setBusyReviewId(params.reviewId);
    try {
      const result = await moderateReviewAction({
        reviewId: params.reviewId,
        decision: params.decision,
        reason: params.reason,
        issueStrike: params.decision === "reject" ? params.issueStrike : false,
      });

      if (!result.ok) {
        const errorFeedback: ReviewRowFeedback = { type: "error", message: result.error };
        setFeedbackByReview((prev) => ({ ...prev, [params.reviewId]: errorFeedback }));
        if (params.fromQuickRow) {
          setQueueBannerFeedback(errorFeedback);
        }
        return false;
      }

      const meta = getReviewDecisionMeta(params.decision, t);
      const strikeNote = result.strikeApplied ? t("adminFull.review.strikeAppliedNote") : "";
      const successFeedback: ReviewRowFeedback = {
        type: "success",
        message: `${meta.successMessage}${strikeNote}`,
      };
      setFeedbackByReview((prev) => ({ ...prev, [params.reviewId]: successFeedback }));
      if (params.fromQuickRow) {
        setQueueBannerFeedback(successFeedback);
      }
      router.refresh();
      return true;
    } finally {
      setBusyReviewId(null);
    }
  }

  async function handleQuickApprove(item: AdminCompanyReviewItem) {
    await submitModerationDecision({
      reviewId: item.id,
      decision: "approve",
      reason: t("adminFull.review.quickApproveReason"),
      issueStrike: false,
      fromQuickRow: true,
    });
  }

  function renderRowActions(item: AdminCompanyReviewItem, effectiveRiskFlags: string[]) {
    const isBusy = busyReviewId === item.id || rescanningReviewId === item.id;
    const canQuickApprove =
      item.status === "pending_moderation" &&
      effectiveRiskFlags.length === 0 &&
      item.openReportsCount === 0;

    if (canQuickApprove) {
      return (
        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="default"
            disabled={isBusy}
            onClick={() => void handleQuickApprove(item)}
          >
            {busyReviewId === item.id ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{t("adminFull.review.approveAction")}</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isBusy}
            onClick={() => openDrawerForItem(item)}
          >
            {t("adminOps.inspectAction")}
          </Button>
        </div>
      );
    }

    if (item.status === "pending_moderation") {
      return (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isBusy}
          onClick={() => openDrawerForItem(item)}
        >
          {t("adminOps.reviewAndActAction")}
        </Button>
      );
    }

    return (
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={isBusy}
        onClick={() => openDrawerForItem(item)}
      >
        {t("adminOps.inspectAction")}
      </Button>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <AdminQueueFilterBar
        tabs={
          <nav
            aria-label={t("adminFull.review.statusFilterAria")}
            className="flex flex-wrap items-center gap-2"
          >
            {reviewStatusTabs.map((tab) => {
              const isActive = activeStatus === tab.value;
              return (
                <Link
                  key={tab.value}
                  href={buildReviewsHref({ status: tab.value, flag: activeFlag })}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors duration-150",
                    isActive
                      ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--status-success-text)]"
                      : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]",
                  )}
                >
                  <span>{tab.label}</span>
                  {tab.value === "pending_moderation" ? (
                    <span className="rounded-full border border-[#fed7aa] bg-[var(--accent-coral-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--accent-coral-text)] tabular-nums">
                      {pendingCount}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </nav>
        }
        controls={
          <select
            aria-label={t("adminFull.review.flagFilterAria")}
            value={activeFlag ?? "all"}
            onChange={(event) => {
              const nextFlag = event.target.value;
              router.push(
                buildReviewsHref({
                  status: activeStatus,
                  flag: nextFlag === "all" ? null : nextFlag,
                }),
              );
            }}
            className={ADMIN_FILTER_SELECT_CLASS}
          >
            {riskFlagFilters.map((flagFilter) => (
              <option key={flagFilter.value} value={flagFilter.value}>
                {flagFilter.label}
              </option>
            ))}
          </select>
        }
        summary={t("adminOps.paginationSummary", { page, totalPages, total })}
      />

      {targetId ? (
        <AdminQueueTargetBanner
          targetId={targetId}
          clearHref={buildReviewsHref({ status: activeStatus, flag: activeFlag })}
        />
      ) : null}

      {queueBannerFeedback && !selectedReviewId ? (
        <AdminFeedbackBanner
          type={queueBannerFeedback.type}
          message={queueBannerFeedback.message}
        />
      ) : null}

      {items.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-2 py-12 text-center">
            <MessageSquareText
              className="h-8 w-8 text-[var(--text-muted)]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <p className="text-sm font-medium text-[var(--text-primary)]">
              {t("adminFull.review.emptyTitle")}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              {t("adminFull.review.emptyDesc")}
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Desktop Compact Queue Table */}
          <AdminQueueTableRegion
            ariaLabel={t("adminFull.review.tableAria")}
            headers={tableHeaders}
          >
            {items.map((item) => {
              const statusInfo = getReviewStatusBadge(item.status, t);
              const tierInfo = getProofTierBadge(item.proofTier, t);
              const trackInfo = getTrackLabel(item.reviewTrack, t);
              const effectiveRiskFlags = rescanOverrides[item.id]?.riskFlags ?? item.riskFlags;
              const isTargeted = Boolean(targetId && item.id === targetId);
              const isSelected = selectedReviewId === item.id;

              return (
                <tr
                  key={item.id}
                  data-queue-row=""
                  data-queue-item-id={item.id}
                  onClick={(event) => {
                    if (isInteractiveRowTarget(event.target)) {
                      return;
                    }
                    openDrawerForItem(item);
                  }}
                  className={cn(
                    "cursor-pointer transition-colors duration-150 hover:bg-[var(--bg-subtle)]/70",
                    isSelected
                      ? "bg-[var(--accent-primary-soft)]/40"
                      : isTargeted
                        ? "bg-[var(--accent-coral-soft)]/35"
                        : undefined,
                  )}
                >
                  <td className="max-w-[300px] px-4 py-3 align-top">
                    <div className="flex flex-col gap-1">
                      <span className="line-clamp-1 font-medium text-[var(--text-primary)]">
                        {item.titlePlain}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                        <span className="truncate font-medium">{item.organizationName}</span>
                        <span aria-hidden="true" className="text-[var(--text-muted)]">
                          ·
                        </span>
                        <Badge variant="outline" className="text-[11px]">
                          {trackInfo.shortLabel}
                        </Badge>
                        <Badge variant={tierInfo.variant} className="text-[11px]">
                          {tierInfo.shortLabel}
                        </Badge>
                      </div>
                    </div>
                  </td>

                  <td className="whitespace-nowrap px-4 py-3 align-top">
                    <div className="flex flex-col gap-1">
                      <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)] tabular-nums">
                        <Star
                          className="h-3.5 w-3.5 fill-[#f59e0b] text-[#f59e0b]"
                          aria-hidden="true"
                        />
                        <span>{item.overallRating}/5</span>
                        {item.isRecommended ? (
                          <span
                            title={t("adminFull.review.recommended")}
                            aria-label={t("adminFull.review.recommended")}
                          >
                            <ThumbsUp
                              className="h-3.5 w-3.5 text-[var(--accent-primary)]"
                              aria-hidden="true"
                            />
                          </span>
                        ) : (
                          <span
                            title={t("adminFull.review.notRecommended")}
                            aria-label={t("adminFull.review.notRecommended")}
                          >
                            <ThumbsDown
                              className="h-3.5 w-3.5 text-[var(--status-danger)]"
                              aria-hidden="true"
                            />
                          </span>
                        )}
                      </div>
                      <span className="text-xs text-[var(--text-muted)] tabular-nums">
                        {formatVnDate(item.createdAt)}
                      </span>
                    </div>
                  </td>

                  <td className="px-4 py-3 align-top">
                    <div className="flex flex-col items-start gap-1.5">
                      <Badge variant={statusInfo.variant}>{statusInfo.label}</Badge>
                      {item.openReportsCount > 0 ? (
                        <Link
                          href={`/admin/reports?status=open&type=review_violation&targetId=${item.id}`}
                        >
                          <Badge variant="danger" className="gap-1 text-[11px] tabular-nums">
                            <Flag className="h-3 w-3" aria-hidden="true" />
                            <span>
                              {t("adminFull.review.openReportsCount", {
                                count: item.openReportsCount,
                              })}
                            </span>
                          </Badge>
                        </Link>
                      ) : null}
                    </div>
                  </td>

                  <td className="max-w-[240px] px-4 py-3 align-top">
                    <AdminCompactRiskPills
                      pills={toCompactRiskPills(effectiveRiskFlags, locale)}
                      maxVisible={2}
                      emptyLabel={t("adminFull.review.noFlagsCompact")}
                    />
                  </td>

                  <td className="whitespace-nowrap px-4 py-3 text-right align-top">
                    {renderRowActions(item, effectiveRiskFlags)}
                  </td>
                </tr>
              );
            })}
          </AdminQueueTableRegion>

          {/* Mobile Compact Queue Cards (<md, 0 horizontal overflow at 390px) */}
          <div className="flex flex-col gap-3 md:hidden">
            {items.map((item) => {
              const statusInfo = getReviewStatusBadge(item.status, t);
              const tierInfo = getProofTierBadge(item.proofTier, t);
              const trackInfo = getTrackLabel(item.reviewTrack, t);
              const effectiveRiskFlags = rescanOverrides[item.id]?.riskFlags ?? item.riskFlags;
              const isTargeted = Boolean(targetId && item.id === targetId);
              const isSelected = selectedReviewId === item.id;

              return (
                <div
                  key={item.id}
                  data-queue-row=""
                  data-queue-item-id={item.id}
                  onClick={(event) => {
                    if (isInteractiveRowTarget(event.target)) {
                      return;
                    }
                    openDrawerForItem(item);
                  }}
                  className={cn(
                    "flex min-w-0 cursor-pointer flex-col gap-2.5 rounded-xl border bg-[var(--bg-surface)] p-3.5 transition-colors duration-150",
                    isSelected
                      ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]/30"
                      : isTargeted
                        ? "border-[var(--accent-coral)] ring-2 ring-[var(--accent-coral)]/25"
                        : "border-[var(--border-default)] hover:border-[var(--border-strong)]",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 flex-1 line-clamp-2 text-sm font-semibold text-[var(--text-primary)]">
                      {item.titlePlain}
                    </p>
                    <Badge variant={statusInfo.variant} className="shrink-0">
                      {statusInfo.label}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-secondary)]">
                    <span className="max-w-full truncate font-medium text-[var(--text-primary)]">
                      {item.organizationName}
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-[var(--text-primary)] tabular-nums">
                      <Star
                        className="h-3 w-3 fill-[#f59e0b] text-[#f59e0b]"
                        aria-hidden="true"
                      />
                      <span>{item.overallRating}/5</span>
                    </span>
                    <span className="tabular-nums text-[var(--text-muted)]">
                      {formatVnDate(item.createdAt)}
                    </span>
                    <Badge variant="outline" className="text-[11px]">
                      {trackInfo.shortLabel}
                    </Badge>
                    <Badge variant={tierInfo.variant} className="text-[11px]">
                      {tierInfo.shortLabel}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-2.5">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      {item.openReportsCount > 0 ? (
                        <Link
                          href={`/admin/reports?status=open&type=review_violation&targetId=${item.id}`}
                        >
                          <Badge variant="danger" className="gap-1 text-[11px] tabular-nums">
                            <Flag className="h-3 w-3" aria-hidden="true" />
                            <span>
                              {t("adminFull.review.openReportsCount", {
                                count: item.openReportsCount,
                              })}
                            </span>
                          </Badge>
                        </Link>
                      ) : null}
                      <AdminCompactRiskPills
                        pills={toCompactRiskPills(effectiveRiskFlags, locale)}
                        maxVisible={2}
                        emptyLabel={t("adminFull.review.noFlagsCompact")}
                      />
                    </div>
                    <div className="shrink-0">{renderRowActions(item, effectiveRiskFlags)}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      <AdminQueuePagination
        ariaLabel={t("adminFull.review.paginationAria")}
        page={page}
        totalPages={totalPages}
        total={total}
        prevHref={buildReviewsHref({
          status: activeStatus,
          flag: activeFlag,
          page: Math.max(1, page - 1),
        })}
        nextHref={buildReviewsHref({
          status: activeStatus,
          flag: activeFlag,
          page: Math.min(totalPages, page + 1),
        })}
      />

      <ReviewDetailDrawer
        item={drawerItem}
        open={Boolean(drawerItem)}
        onOpenChange={handleDrawerOpenChange}
        rescanOverride={drawerItem ? rescanOverrides[drawerItem.id] : undefined}
        feedback={drawerItem ? feedbackByReview[drawerItem.id] : undefined}
        isBusy={
          drawerItem
            ? busyReviewId === drawerItem.id || rescanningReviewId === drawerItem.id
            : false
        }
        isRescanning={drawerItem ? rescanningReviewId === drawerItem.id : false}
        isCompletedOutsideList={isCompletedOutsideList}
        currentIndex={currentDrawerIndex}
        total={items.length}
        hasNextAfterCompletion={items.length > 0}
        onPrev={handleDrawerPrev}
        onNext={handleDrawerNext}
        onAdvanceAfterCompletion={handleAdvanceAfterCompletion}
        onRescanAi={handleRescanAi}
        onSubmitDecision={async (params) => submitModerationDecision(params)}
      />
    </div>
  );
}
