"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Bot,
  Building2,
  CalendarClock,
  CheckCircle2,
  EyeOff,
  Flag,
  Info,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Star,
  ThumbsDown,
  ThumbsUp,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { ReviewProofTier, ReviewStatus, ReviewTrack } from "@/db/schema";
import {
  AdminDrawerNavControls,
  AdminFeedbackBanner,
} from "@/features/admin/components/admin-queue-primitives";
import { AdminReasonAssistBar } from "@/features/admin/components/admin-reason-assist-bar";
import {
  getReviewModerationCategoryLabel,
  getReviewModerationDecisionLabel,
  getReviewRiskFlagLabel,
} from "@/features/admin/ai-types";
import type { AdminReviewDecision } from "@/features/admin/reviews-service";
import type { AdminCompanyReviewItem } from "@/features/reviews/types";
import { REVIEW_STRIKE_COOLDOWN_DAYS, REVIEW_STRIKE_LOCK_THRESHOLD } from "@/lib/constants";
import { formatVnDate, formatVnDateTime } from "@/lib/datetime";
import { useLocale, useT } from "@/components/i18n/locale-provider";
import type { Locale, Translator } from "@/lib/i18n";

export interface ReviewRescanOverride {
  riskFlags: string[];
  moderationSummaryJson: Record<string, unknown>;
}

export interface ReviewRowFeedback {
  type: "success" | "error";
  message: string;
}

interface ActionDraft {
  reviewId: string;
  decision: AdminReviewDecision;
  reason: string;
  issueStrike: boolean;
  error: string | null;
}

interface ParsedModerationSummary {
  decision: string | null;
  category: string | null;
  provider: string | null;
  modelName: string | null;
  reasons: string[];
}

export function getProofTierBadge(
  tier: ReviewProofTier,
  t: Translator,
): { label: string; shortLabel: string; variant: "success" | "sky" | "outline" } {
  const variant: "success" | "sky" | "outline" =
    tier === "verified_employee"
      ? "success"
      : tier === "verified_interviewee"
        ? "sky"
        : "outline";
  return {
    label: t(`adminFull.review.proofTiers.${tier}.label`),
    shortLabel: t(`adminFull.review.proofTiers.${tier}.shortLabel`),
    variant,
  };
}

export function getTrackLabel(
  track: ReviewTrack,
  t: Translator,
): { label: string; shortLabel: string } {
  return {
    label: t(`adminFull.review.tracks.${track}.label`),
    shortLabel: t(`adminFull.review.tracks.${track}.shortLabel`),
  };
}

export function getReviewStatusBadge(
  status: ReviewStatus,
  t: Translator,
): { label: string; variant: "warning" | "success" | "danger" | "outline" | "secondary" } {
  const variant: "warning" | "success" | "danger" | "outline" | "secondary" =
    status === "pending_moderation"
      ? "warning"
      : status === "published"
        ? "success"
        : status === "hidden"
          ? "outline"
          : status === "rejected"
            ? "danger"
            : "secondary";
  return {
    label: t(`adminFull.review.statuses.${status}`),
    variant,
  };
}

export function getReviewDecisionMeta(
  decision: AdminReviewDecision,
  t: Translator,
): { title: string; confirmLabel: string; successMessage: string; placeholder: string } {
  return {
    title: t(`adminFull.review.decisions.${decision}.title`),
    confirmLabel: t(`adminFull.review.decisions.${decision}.confirmLabel`),
    successMessage: t(`adminFull.review.decisions.${decision}.successMessage`),
    placeholder: t(`adminFull.review.decisions.${decision}.placeholder`),
  };
}

export function formatRiskFlagLabel(flag: string, locale: Locale = "vi"): string {
  return getReviewRiskFlagLabel(flag, locale);
}

function parseModerationSummary(
  summaryJson: Record<string, unknown> | null,
): ParsedModerationSummary | null {
  if (!summaryJson) {
    return null;
  }

  const decision = typeof summaryJson.decision === "string" ? summaryJson.decision : null;
  const category = typeof summaryJson.category === "string" ? summaryJson.category : null;
  const provider = typeof summaryJson.provider === "string" ? summaryJson.provider : null;
  const modelName = typeof summaryJson.modelName === "string" ? summaryJson.modelName : null;
  const reasons = Array.isArray(summaryJson.reasons)
    ? summaryJson.reasons.filter(
        (entry): entry is string => typeof entry === "string" && entry.trim().length > 0,
      )
    : [];

  if (!decision && !category && reasons.length === 0) {
    return null;
  }

  return { decision, category, provider, modelName, reasons };
}

export interface ReviewDetailDrawerProps {
  item: AdminCompanyReviewItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rescanOverride?: ReviewRescanOverride;
  feedback?: ReviewRowFeedback;
  isBusy: boolean;
  isRescanning: boolean;
  isCompletedOutsideList: boolean;
  currentIndex: number;
  total: number;
  hasNextAfterCompletion: boolean;
  onPrev: () => void;
  onNext: () => void;
  onAdvanceAfterCompletion: () => void;
  onRescanAi: (reviewId: string) => Promise<void>;
  onSubmitDecision: (params: {
    reviewId: string;
    decision: AdminReviewDecision;
    reason: string;
    issueStrike: boolean;
  }) => Promise<boolean>;
}

export function ReviewDetailDrawer({
  item,
  open,
  onOpenChange,
  rescanOverride,
  feedback,
  isBusy,
  isRescanning,
  isCompletedOutsideList,
  currentIndex,
  total,
  hasNextAfterCompletion,
  onPrev,
  onNext,
  onAdvanceAfterCompletion,
  onRescanAi,
  onSubmitDecision,
}: ReviewDetailDrawerProps) {
  const t = useT();
  const locale = useLocale();
  const [draft, setDraft] = React.useState<ActionDraft | null>(null);

  if (!item) {
    return null;
  }

  const activeDraft = draft && draft.reviewId === item.id ? draft : null;

  const statusInfo = getReviewStatusBadge(item.status, t);
  const tierInfo = getProofTierBadge(item.proofTier, t);
  const trackInfo = getTrackLabel(item.reviewTrack, t);
  const effectiveRiskFlags = rescanOverride?.riskFlags ?? item.riskFlags;
  const modSummary = parseModerationSummary(
    rescanOverride?.moderationSummaryJson ?? item.moderationSummaryJson,
  );
  const canRescanAi =
    !isCompletedOutsideList &&
    (item.status === "pending_moderation" ||
      item.status === "published" ||
      item.status === "hidden");
  const hasAiUnavailableQuarantine = effectiveRiskFlags.includes("ai_unavailable_quarantine");

  function openActionForm(decision: AdminReviewDecision) {
    if (!item) {
      return;
    }
    // Safety invariant: issueStrike ALWAYS initializes to false and requires explicit admin opt-in.
    setDraft({
      reviewId: item.id,
      decision,
      reason: "",
      issueStrike: false,
      error: null,
    });
  }

  async function handleConfirmAction() {
    if (!activeDraft || !item) {
      return;
    }

    const trimmedReason = activeDraft.reason.trim();
    if (trimmedReason.length < 3) {
      setDraft({
        ...activeDraft,
        error: t("adminFull.review.reasonMin3"),
      });
      return;
    }

    const ok = await onSubmitDecision({
      reviewId: item.id,
      decision: activeDraft.decision,
      reason: trimmedReason,
      issueStrike: activeDraft.decision === "reject" ? activeDraft.issueStrike : false,
    });
    if (ok) {
      setDraft(null);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" layout="fixed-chrome" className="w-full max-w-2xl">
        <SheetHeader className="gap-2.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <SheetTitle className="min-w-0 flex-1 break-words">{item.titlePlain}</SheetTitle>
            <AdminDrawerNavControls
              currentIndex={currentIndex}
              total={total}
              onPrev={onPrev}
              onNext={onNext}
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={statusInfo.variant}>{statusInfo.label}</Badge>
            <Badge variant={tierInfo.variant}>{tierInfo.label}</Badge>
            <Badge variant="outline">{trackInfo.label}</Badge>
          </div>

          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-[var(--text-secondary)]">
            <Link
              href={`/companies/${item.organizationSlug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] hover:underline"
            >
              <Building2 className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
              <span>{item.organizationName}</span>
            </Link>
            <span className="inline-flex items-center gap-1 font-semibold text-[var(--text-primary)] tabular-nums">
              <Star
                className="h-3.5 w-3.5 fill-[#f59e0b] text-[#f59e0b]"
                aria-hidden="true"
              />
              <span>{item.overallRating}/5</span>
            </span>
            <span className="inline-flex items-center gap-1">
              {item.isRecommended ? (
                <>
                  <ThumbsUp className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                  <span className="text-[var(--status-success-text)]">
                    {t("adminFull.review.recommended")}
                  </span>
                </>
              ) : (
                <>
                  <ThumbsDown className="h-3.5 w-3.5 text-[var(--status-danger)]" aria-hidden="true" />
                  <span className="text-[var(--status-danger)]">
                    {t("adminFull.review.notRecommended")}
                  </span>
                </>
              )}
            </span>
            <span className="inline-flex items-center gap-1 tabular-nums">
              <CalendarClock className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
              <span>
                {t("adminFull.review.submittedDate", { date: formatVnDate(item.createdAt) })}
              </span>
            </span>
            {item.visibleAt ? (
              <span className="tabular-nums text-[var(--text-muted)]">
                {t("adminFull.review.visibleAt", { date: formatVnDateTime(item.visibleAt) })}
              </span>
            ) : null}
            <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
              #{item.id.slice(0, 8)} · {t("adminFull.review.helpfulCount", { count: item.helpfulCount })}
            </span>
          </div>
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="flex flex-col gap-5">
            {/* 1. Signals, Risk Flags & AI Analysis */}
            <section className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {item.openReportsCount > 0 ? (
                    <Link
                      href={`/admin/reports?status=open&type=review_violation&targetId=${item.id}`}
                    >
                      <Badge variant="danger" className="gap-1 tabular-nums">
                        <Flag className="h-3 w-3" aria-hidden="true" />
                        <span>
                          {t("adminFull.review.openReportsCount", { count: item.openReportsCount })}
                        </span>
                      </Badge>
                    </Link>
                  ) : null}
                  {item.hasAbuseEscrowToken ? (
                    <Badge variant="outline" className="gap-1 text-xs">
                      <ShieldAlert
                        className="h-3 w-3 text-[var(--accent-coral)]"
                        aria-hidden="true"
                      />
                      <span>{t("adminFull.review.hasEscrowStrike")}</span>
                    </Badge>
                  ) : null}
                  {item.openReportsCount === 0 && !item.hasAbuseEscrowToken ? (
                    <span className="text-xs text-[var(--text-muted)]">
                      {t("adminFull.review.noOpenReportsOrEscrow")}
                    </span>
                  ) : null}
                </div>

                {canRescanAi ? (
                  <Button
                    type="button"
                    size="sm"
                    variant={hasAiUnavailableQuarantine ? "default" : "outline"}
                    disabled={isBusy}
                    onClick={() => void onRescanAi(item.id)}
                    title={t("adminFull.review.rescanAiTitle")}
                    className={
                      hasAiUnavailableQuarantine
                        ? "bg-[#0284C7] text-white hover:bg-[#0369a1]"
                        : "border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[#0284C7] hover:border-[#7dd3fc] hover:bg-[#e0f2fe] hover:text-[#0369a1]"
                    }
                  >
                    {isRescanning ? (
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    ) : (
                      <RefreshCw
                        className="h-3.5 w-3.5"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    )}
                    <span>
                      {isRescanning
                        ? t("adminAi.rescanReviewAiRunning")
                        : t("adminAi.rescanReviewAiAction")}
                    </span>
                  </Button>
                ) : null}
              </div>

              {effectiveRiskFlags.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent-coral-text)]">
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("adminFull.review.riskFlagsLabel")}</span>
                  </span>
                  {effectiveRiskFlags.map((flag) => (
                    <Badge key={flag} variant="warning" className="text-xs">
                      {formatRiskFlagLabel(flag, locale)}
                    </Badge>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[var(--text-muted)]">
                  {t("adminFull.review.noRiskFlags")}
                </p>
              )}

              {modSummary ? (
                <div className="rounded-lg border border-[#bae6fd] bg-[var(--accent-sky-soft)]/70 p-3.5 text-xs">
                  <div className="mb-1.5 flex flex-wrap items-center gap-2 font-semibold text-[var(--accent-sky-text)]">
                    <Bot className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t("adminFull.review.autoModerationTitle")}</span>
                    {modSummary.category ? (
                      <Badge variant="sky" className="text-[11px]">
                        {getReviewModerationCategoryLabel(modSummary.category, locale)}
                      </Badge>
                    ) : null}
                    {modSummary.modelName ? (
                      <span className="font-mono text-[11px] font-normal text-[var(--text-muted)]">
                        {modSummary.modelName}
                      </span>
                    ) : null}
                  </div>
                  {modSummary.reasons.length > 0 ? (
                    <ul className="list-disc space-y-1 pl-5 text-[var(--text-secondary)]">
                      {modSummary.reasons.map((reasonText, index) => (
                        <li key={index}>{reasonText}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[var(--text-secondary)]">
                      {t("adminFull.review.autoConclusion", {
                        decision: getReviewModerationDecisionLabel(modSummary.decision, locale),
                      })}
                    </p>
                  )}
                </div>
              ) : null}

              {canRescanAi ? (
                <p className="text-[11px] text-[var(--text-muted)]">
                  {t("adminFull.review.rescanAiNote")}
                </p>
              ) : null}
            </section>

            {/* 2. Review Content & Sub-ratings */}
            <section className="flex flex-col gap-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-3.5">
                  <p className="mb-1 text-xs font-semibold text-[var(--status-success-text)]">
                    {t("adminFull.review.prosLabel")}
                  </p>
                  <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--text-primary)]">
                    {item.prosPlain}
                  </p>
                </div>
                <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-3.5">
                  <p className="mb-1 text-xs font-semibold text-[var(--accent-coral-text)]">
                    {t("adminFull.review.consLabel")}
                  </p>
                  <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--text-primary)]">
                    {item.consPlain}
                  </p>
                </div>
              </div>

              {item.workplaceRatings ? (
                <div className="flex flex-wrap gap-2 text-xs text-[var(--text-secondary)] tabular-nums">
                  <span className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1">
                    {t("adminFull.review.ratingSalary")}{" "}
                    <strong>{item.workplaceRatings.salary}/5</strong>
                  </span>
                  <span className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1">
                    {t("adminFull.review.ratingTraining")}{" "}
                    <strong>{item.workplaceRatings.training}/5</strong>
                  </span>
                  <span className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1">
                    {t("adminFull.review.ratingManagement")}{" "}
                    <strong>{item.workplaceRatings.management}/5</strong>
                  </span>
                  <span className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1">
                    {t("adminFull.review.ratingCulture")}{" "}
                    <strong>{item.workplaceRatings.culture}/5</strong>
                  </span>
                  <span className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1">
                    {t("adminFull.review.ratingWorkspace")}{" "}
                    <strong>{item.workplaceRatings.workspace}/5</strong>
                  </span>
                </div>
              ) : null}

              {item.interviewRatings ? (
                <div className="flex flex-wrap gap-2 text-xs text-[var(--text-secondary)] tabular-nums">
                  <span className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1">
                    {t("adminFull.review.ratingJdAccuracy")}{" "}
                    <strong>{item.interviewRatings.jdAccuracy}/5</strong>
                  </span>
                  <span className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1">
                    {t("adminFull.review.ratingInterviewerRespect")}{" "}
                    <strong>{item.interviewRatings.interviewerRespect}/5</strong>
                  </span>
                  <span className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1">
                    {t("adminFull.review.ratingProcessTransparency")}{" "}
                    <strong>{item.interviewRatings.processTransparency}/5</strong>
                  </span>
                </div>
              ) : null}

              {item.employerReplyPlain ? (
                <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 text-xs">
                  <p className="mb-1 font-semibold text-[var(--text-primary)]">
                    {t("adminFull.review.employerReplyTitle")}
                    {item.employerRepliedAt ? ` · ${formatVnDateTime(item.employerRepliedAt)}` : ""}
                  </p>
                  <p className="whitespace-pre-line text-[var(--text-secondary)]">
                    {item.employerReplyPlain}
                  </p>
                </div>
              ) : null}

              {item.moderationNotePlain ? (
                <div className="flex items-start gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 px-3 py-2 text-xs text-[var(--text-secondary)]">
                  <ShieldCheck
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]"
                    aria-hidden="true"
                  />
                  <div>
                    <span className="font-medium text-[var(--text-primary)]">
                      {t("adminFull.review.latestModerationNote")}
                      {item.moderatedByName ? ` (${item.moderatedByName})` : ""}
                      {item.moderatedAt ? ` · ${formatVnDateTime(item.moderatedAt)}` : ""}:
                    </span>{" "}
                    {item.moderationNotePlain}
                  </div>
                </div>
              ) : null}
            </section>

            {/* 3. Moderation Actions & Decision Form */}
            <section className="flex flex-col gap-3 border-t border-[var(--border-default)] pt-4">
              {feedback ? (
                <AdminFeedbackBanner type={feedback.type} message={feedback.message} />
              ) : null}

              {isCompletedOutsideList ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 px-3 py-2.5 text-xs text-[var(--text-secondary)]">
                  <span>{t("adminFull.review.completedOutsideList")}</span>
                  <div className="flex items-center gap-2">
                    {hasNextAfterCompletion ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="default"
                        onClick={onAdvanceAfterCompletion}
                      >
                        {t("adminOps.drawerNextItem")}
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => onOpenChange(false)}
                    >
                      {t("common.close")}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  {item.status === "pending_moderation" ? (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="default"
                        disabled={isBusy}
                        onClick={() => openActionForm("approve")}
                      >
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        <span>{t("adminFull.review.approveAction")}</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={isBusy}
                        onClick={() => openActionForm("reject")}
                      >
                        <XCircle className="h-4 w-4" aria-hidden="true" />
                        <span>{t("adminFull.review.rejectAction")}</span>
                      </Button>
                    </>
                  ) : null}

                  {item.status === "published" ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isBusy}
                      onClick={() => openActionForm("hide")}
                    >
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                      <span>{t("adminFull.review.hideAction")}</span>
                    </Button>
                  ) : null}

                  {item.status === "hidden" ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="default"
                      disabled={isBusy}
                      onClick={() => openActionForm("restore")}
                    >
                      <RotateCcw className="h-4 w-4" aria-hidden="true" />
                      <span>{t("adminFull.review.restoreAction")}</span>
                    </Button>
                  ) : null}
                </div>
              )}

              {activeDraft ? (
                <div className="flex flex-col gap-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)]/70 p-4">
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    {getReviewDecisionMeta(activeDraft.decision, t).title}
                  </p>

                  <AdminReasonAssistBar
                    targetType="review"
                    targetId={item.id}
                    decision={activeDraft.decision}
                    disabled={isBusy}
                    onInsertReason={(text) =>
                      setDraft((current) =>
                        current && current.reviewId === item.id
                          ? {
                              ...current,
                              reason: text,
                              error: null,
                            }
                          : current,
                      )
                    }
                  />

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`review-reason-${item.id}`}>
                      {t("adminFull.review.reasonLabelRequired")}
                    </Label>
                    <Input
                      id={`review-reason-${item.id}`}
                      value={activeDraft.reason}
                      onChange={(event) =>
                        setDraft({
                          ...activeDraft,
                          reason: event.target.value,
                          error: null,
                        })
                      }
                      placeholder={getReviewDecisionMeta(activeDraft.decision, t).placeholder}
                      aria-invalid={activeDraft.error ? true : undefined}
                      disabled={isBusy}
                    />
                    {activeDraft.error ? (
                      <p className="text-xs font-medium text-[var(--status-danger)]">
                        {activeDraft.error}
                      </p>
                    ) : null}
                  </div>

                  {activeDraft.decision === "reject" && item.hasAbuseEscrowToken ? (
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[#fed7aa] bg-[var(--accent-coral-soft)]/60 p-3 text-xs text-[var(--text-primary)]">
                      <input
                        type="checkbox"
                        className="mt-0.5 h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent-coral)]"
                        checked={activeDraft.issueStrike}
                        onChange={(event) =>
                          setDraft({
                            ...activeDraft,
                            issueStrike: event.target.checked,
                          })
                        }
                        disabled={isBusy}
                      />
                      <span>
                        <strong className="block text-[var(--accent-coral-text)]">
                          {t("adminFull.review.issueStrikeTitle")}
                        </strong>
                        {t("adminFull.review.issueStrikeDesc", {
                          threshold: REVIEW_STRIKE_LOCK_THRESHOLD,
                          days: REVIEW_STRIKE_COOLDOWN_DAYS,
                        })}
                      </span>
                    </label>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={isBusy}
                      onClick={() => setDraft(null)}
                    >
                      {t("common.cancel")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={activeDraft.decision === "reject" ? "destructive" : "default"}
                      disabled={isBusy}
                      onClick={() => void handleConfirmAction()}
                    >
                      {isBusy
                        ? t("adminFull.common.processing")
                        : getReviewDecisionMeta(activeDraft.decision, t).confirmLabel}
                    </Button>
                  </div>
                </div>
              ) : null}

              <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
                <Info
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-sky)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>{t("adminFull.review.blindVaultNote")}</span>
              </p>
            </section>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
