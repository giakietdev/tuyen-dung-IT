"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Flag,
  MessageSquareReply,
  ShieldCheck,
  Star,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { toast } from "sonner";
import { useT } from "@/components/i18n/locale-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  reportCompanyReviewAction,
  submitEmployerReviewReplyAction,
  toggleReviewHelpfulAction,
} from "@/features/reviews/actions";
import {
  REVIEW_REPORT_REASON_CODES,
  type ReviewReportReasonCode,
} from "@/features/reviews/schemas";
import type { PublicCompanyReviewItem } from "@/features/reviews/types";
import { REVIEW_EMPLOYER_REPLY_MAX_CHARS } from "@/lib/constants";
import type { Translator } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface ReviewCardProps {
  review: PublicCompanyReviewItem;
  orgSlug: string;
  organizationName: string;
  isSignedIn: boolean;
  canEmployerReply: boolean;
}

function renderStarsRow(rating: number, t: Translator) {
  return (
    <div
      className="inline-flex items-center gap-0.5"
      aria-label={t("publicUi.reviewStarsAria", { rating })}
    >
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          className={cn("h-3.5 w-3.5", star <= rating ? "text-amber-500" : "text-zinc-200")}
          fill={star <= rating ? "currentColor" : "none"}
          strokeWidth={1.75}
          aria-hidden="true"
        />
      ))}
    </div>
  );
}

export function ReviewCard({
  review,
  orgSlug,
  organizationName,
  isSignedIn,
  canEmployerReply,
}: ReviewCardProps) {
  const router = useRouter();
  const t = useT();
  const [voted, setVoted] = React.useState(review.viewerHasVotedHelpful);
  const [helpfulCount, setHelpfulCount] = React.useState(review.helpfulCount);
  const [isVoting, startVoteTransition] = React.useTransition();

  // Official Employer Reply state
  const [replyOpen, setReplyOpen] = React.useState(false);
  const [replyPlain, setReplyPlain] = React.useState("");
  const [replyError, setReplyError] = React.useState<string | null>(null);
  const [localReply, setLocalReply] = React.useState<string | null>(review.employerReplyPlain);
  const [localRepliedLabel, setLocalRepliedLabel] = React.useState<string | null>(
    review.employerRepliedPeriodLabel
  );
  const [isReplying, startReplyTransition] = React.useTransition();

  // Report Review dialog state
  const [reportOpen, setReportOpen] = React.useState(false);
  const [reasonCode, setReasonCode] = React.useState<ReviewReportReasonCode>("doxxing_pii");
  const [reportDetails, setReportDetails] = React.useState("");
  const [reportError, setReportError] = React.useState<string | null>(null);
  const [reportSubmitted, setReportSubmitted] = React.useState(false);
  const [isReporting, startReportTransition] = React.useTransition();

  const handleToggleHelpful = () => {
    if (!isSignedIn) {
      toast.info(t("publicUi.reviewSignInVoteToast"));
      return;
    }

    startVoteTransition(async () => {
      const res = await toggleReviewHelpfulAction({ reviewId: review.id });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setVoted(res.voted);
      setHelpfulCount(res.helpfulCount);
    });
  };

  const handleSubmitEmployerReply = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setReplyError(null);
    const trimmed = replyPlain.trim();
    if (trimmed.length < 10 || trimmed.length > REVIEW_EMPLOYER_REPLY_MAX_CHARS) {
      setReplyError(
        t("publicUi.reviewReplyLengthError", { max: REVIEW_EMPLOYER_REPLY_MAX_CHARS })
      );
      return;
    }

    startReplyTransition(async () => {
      const res = await submitEmployerReviewReplyAction({
        orgSlug,
        reviewId: review.id,
        replyPlain: trimmed,
      });
      if (!res.ok) {
        setReplyError(res.error);
        return;
      }
      setLocalReply(trimmed);
      setLocalRepliedLabel(t("publicUi.reviewJustReplied"));
      setReplyOpen(false);
      setReplyPlain("");
      toast.success(t("publicUi.reviewReplySuccessToast"));
      router.refresh();
    });
  };

  const handleReportSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setReportError(null);
    const trimmed = reportDetails.trim();
    if (trimmed.length < 15 || trimmed.length > 1_000) {
      setReportError(t("publicUi.reviewReportLengthError"));
      return;
    }

    startReportTransition(async () => {
      const res = await reportCompanyReviewAction({
        reviewId: review.id,
        reasonCode,
        descriptionPlain: trimmed,
      });
      if (!res.ok) {
        setReportError(res.error);
        return;
      }
      setReportSubmitted(true);
      toast.success(t("publicUi.reviewReportSuccessToast"));
    });
  };

  const subRatingChips: Array<{ label: string; score: number }> = [];
  if (review.workplaceRatings) {
    subRatingChips.push(
      { label: t("reviews.criteria.salary"), score: review.workplaceRatings.salary },
      { label: t("reviews.criteria.training"), score: review.workplaceRatings.training },
      { label: t("reviews.criteria.management"), score: review.workplaceRatings.management },
      { label: t("reviews.criteria.culture"), score: review.workplaceRatings.culture },
      { label: t("reviews.criteria.workspace"), score: review.workplaceRatings.workspace }
    );
  } else if (review.interviewRatings) {
    subRatingChips.push(
      { label: t("reviews.criteria.jdAccuracy"), score: review.interviewRatings.jdAccuracy },
      {
        label: t("reviews.criteria.interviewerRespect"),
        score: review.interviewRatings.interviewerRespect,
      },
      {
        label: t("reviews.criteria.processTransparency"),
        score: review.interviewRatings.processTransparency,
      }
    );
  }

  return (
    <article className="flex flex-col gap-4 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-crisp)]">
      {/* Header: Badges + Rating + Coarse Period */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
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

          <Badge variant="secondary">{t(`reviews.tracks.${review.reviewTrack}`)}</Badge>

          <Badge variant={review.isRecommended ? "default" : "coral"}>
            {review.isRecommended ? (
              <ThumbsUp className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <ThumbsDown className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>
              {review.isRecommended
                ? t("reviews.recommendedBadge")
                : t("reviews.notRecommendedBadge")}
            </span>
          </Badge>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="inline-flex items-center gap-1.5">
            {renderStarsRow(review.overallRating, t)}
            <span className="text-xs font-bold tabular-nums text-[var(--text-primary)]">
              {review.overallRating}.0
            </span>
          </div>
          <span className="text-xs text-[var(--text-muted)]">· {review.displayPeriodLabel}</span>
        </div>
      </div>

      {/* Title & Plain-text Pros / Cons (100% React text nodes, NEVER dangerouslySetInnerHTML) */}
      <div className="flex flex-col gap-3">
        <h3 className="text-base font-semibold leading-snug text-[var(--text-primary)]">
          {review.titlePlain}
        </h3>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-[#a7f3d0]/70 bg-[var(--accent-primary-soft)]/35 p-3.5">
            <p className="text-xs font-semibold text-[var(--status-success-text)]">
              {t("reviews.prosLabel")}
            </p>
            <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-[var(--text-secondary)]">
              {review.prosPlain}
            </p>
          </div>

          <div className="rounded-lg border border-[#fed7aa]/70 bg-[var(--accent-coral-soft)]/35 p-3.5">
            <p className="text-xs font-semibold text-[var(--accent-coral-text)]">
              {t("reviews.consLabel")}
            </p>
            <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-[var(--text-secondary)]">
              {review.consPlain}
            </p>
          </div>
        </div>
      </div>

      {/* Sub-ratings breakdown */}
      {subRatingChips.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {subRatingChips.map((chip) => (
            <span
              key={chip.label}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs text-[var(--text-secondary)]"
            >
              <span>{chip.label}:</span>
              <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                {chip.score}/5
              </span>
            </span>
          ))}
        </div>
      ) : null}

      {/* Official Employer Reply */}
      {localReply ? (
        <div className="rounded-xl border border-[#bae6fd] bg-[var(--accent-sky-soft)]/50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-sky-text)]">
              <Building2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>
                {t("reviews.employerReplyTitle")} — {organizationName}
              </span>
            </div>
            {localRepliedLabel ? (
              <span className="text-[11px] text-[var(--text-muted)]">{localRepliedLabel}</span>
            ) : null}
          </div>
          <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-[var(--text-secondary)]">
            {localReply}
          </p>
        </div>
      ) : null}

      {/* Inline 1-time Employer Reply Composer */}
      {canEmployerReply && !localReply && replyOpen ? (
        <form
          onSubmit={handleSubmitEmployerReply}
          className="flex flex-col gap-3 rounded-xl border border-[#bae6fd] bg-[var(--bg-subtle)] p-4"
          noValidate
        >
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor={`employer-reply-${review.id}`}>
              {t("reviews.employerReplyTitle")}
            </Label>
            <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
              {replyPlain.trim().length}/{REVIEW_EMPLOYER_REPLY_MAX_CHARS}
            </span>
          </div>
          <p id={`employer-reply-hint-${review.id}`} className="text-xs text-[var(--text-muted)]">
            {t("reviews.employerReplyOnceNote")}
          </p>
          <textarea
            id={`employer-reply-${review.id}`}
            rows={3}
            required
            minLength={10}
            maxLength={REVIEW_EMPLOYER_REPLY_MAX_CHARS}
            value={replyPlain}
            onChange={(event) => {
              setReplyPlain(event.target.value);
              if (replyError) setReplyError(null);
            }}
            aria-invalid={replyError ? true : undefined}
            aria-describedby={
              replyError
                ? `employer-reply-hint-${review.id} employer-reply-error-${review.id}`
                : `employer-reply-hint-${review.id}`
            }
            placeholder={t("reviews.employerReplyPlaceholder")}
            className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20"
          />
          {replyError ? (
            <p
              id={`employer-reply-error-${review.id}`}
              role="alert"
              className="text-xs font-medium text-[var(--status-danger-text)]"
            >
              {replyError}
            </p>
          ) : null}
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setReplyOpen(false);
                setReplyError(null);
              }}
              disabled={isReplying}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={isReplying}>
              {isReplying ? t("common.loading") : t("reviews.employerReplySubmit")}
            </Button>
          </div>
        </form>
      ) : null}

      {/* Footer Actions: Helpful + Employer Reply Toggle + Report */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={voted ? "secondary" : "outline"}
            size="sm"
            disabled={isVoting}
            aria-pressed={voted}
            onClick={handleToggleHelpful}
            className={cn(
              "h-8 gap-1.5 text-xs",
              voted &&
                "border-[#a7f3d0] bg-[var(--accent-primary-soft)] text-[var(--status-success-text)]"
            )}
          >
            <ThumbsUp className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("reviews.helpfulAction")}</span>
            <span className="tabular-nums">({helpfulCount})</span>
          </Button>

          {canEmployerReply && !localReply && !replyOpen ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setReplyOpen(true)}
              className="h-8 gap-1.5 text-xs text-[var(--accent-sky-text)]"
            >
              <MessageSquareReply className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("reviews.employerReplyAction")}</span>
            </Button>
          ) : null}
        </div>

        <Dialog
          open={reportOpen}
          onOpenChange={(nextOpen) => {
            setReportOpen(nextOpen);
            if (!nextOpen) {
              setReportError(null);
              if (reportSubmitted) {
                setReportDetails("");
                setReportSubmitted(false);
              }
            }
          }}
        >
          <DialogTrigger
            className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] transition-colors duration-150 hover:text-[var(--accent-coral-text)]"
            onClick={(event) => {
              if (!isSignedIn) {
                event.preventDefault();
                toast.info(t("publicUi.reviewSignInReportToast"));
              }
            }}
          >
            <Flag className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("reviews.reportAction")}</span>
          </DialogTrigger>

          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("reviews.reportDialog.title")}</DialogTitle>
              <DialogDescription>{t("reviews.reportDialog.description")}</DialogDescription>
            </DialogHeader>

            {reportSubmitted ? (
              <div className="mt-4 flex flex-col gap-3 rounded-lg border border-[var(--status-success)]/30 bg-[var(--status-success-soft)] p-4 text-sm text-[var(--status-success-text)]">
                <div className="flex items-center gap-2 font-semibold">
                  <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("publicUi.reviewReportAcceptedTitle")}</span>
                </div>
                <p>{t("publicUi.reviewReportAcceptedBody")}</p>
                <DialogFooter className="mt-2">
                  <Button type="button" onClick={() => setReportOpen(false)}>
                    {t("common.close")}
                  </Button>
                </DialogFooter>
              </div>
            ) : (
              <form onSubmit={handleReportSubmit} className="mt-4 flex flex-col gap-4" noValidate>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`report-reason-${review.id}`}>
                    {t("reviews.reportDialog.reasonLabel")}
                  </Label>
                  <select
                    id={`report-reason-${review.id}`}
                    value={reasonCode}
                    onChange={(event) =>
                      setReasonCode(event.target.value as ReviewReportReasonCode)
                    }
                    className="h-10 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20"
                  >
                    {REVIEW_REPORT_REASON_CODES.map((code) => (
                      <option key={code} value={code}>
                        {t(`reviews.reportDialog.reasons.${code}`)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`report-details-${review.id}`}>
                    {t("reviews.reportDialog.detailsLabel")}
                  </Label>
                  <p id={`report-details-hint-${review.id}`} className="text-xs text-[var(--text-muted)]">
                    {t("reviews.reportDialog.detailsHint")}
                  </p>
                  <textarea
                    id={`report-details-${review.id}`}
                    rows={3}
                    required
                    minLength={15}
                    maxLength={1000}
                    value={reportDetails}
                    onChange={(event) => {
                      setReportDetails(event.target.value);
                      if (reportError) setReportError(null);
                    }}
                    aria-invalid={reportError ? true : undefined}
                    aria-describedby={
                      reportError
                        ? `report-details-hint-${review.id} report-details-error-${review.id}`
                        : `report-details-hint-${review.id}`
                    }
                    placeholder={t("reviews.reportDialog.detailsPlaceholder")}
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20"
                  />
                </div>

                {reportError ? (
                  <p
                    id={`report-details-error-${review.id}`}
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] p-3 text-sm text-[var(--status-danger-text)]"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>{reportError}</span>
                  </p>
                ) : null}

                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setReportOpen(false)}
                    disabled={isReporting}
                  >
                    {t("common.cancel")}
                  </Button>
                  <Button type="submit" disabled={isReporting}>
                    {isReporting ? t("common.loading") : t("reviews.reportDialog.submitAction")}
                  </Button>
                </DialogFooter>
              </form>
            )}
          </DialogContent>
        </Dialog>
      </div>
    </article>
  );
}
