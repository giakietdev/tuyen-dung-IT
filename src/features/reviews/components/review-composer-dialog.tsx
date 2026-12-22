"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Flame,
  ShieldAlert,
  ShieldCheck,
  Star,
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
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ReviewProofTier, ReviewTrack } from "@/db/schema/reviews";
import {
  submitCompanyReviewAction,
  updateMyReviewAction,
} from "@/features/reviews/actions";
import {
  analyzeReviewTextQuality,
  checkSelfDoxxingWarnings,
  type ReviewContentFieldErrors,
} from "@/features/reviews/content-guard";
import type { MyUnburnedReviewItem } from "@/features/reviews/types";
import {
  REVIEW_CONTENT_MAX_CHARS,
  REVIEW_CONTENT_MIN_CHARS,
  REVIEW_MIN_WORDS,
  REVIEW_TITLE_MAX_CHARS,
  REVIEW_TITLE_MIN_CHARS,
} from "@/lib/constants";
import { cn } from "@/lib/utils";

export interface ReviewComposerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  organizationName: string;
  proofTier: ReviewProofTier;
  reviewTrack: ReviewTrack;
  authorName?: string | null;
  authorEmail?: string | null;
  editingReview?: MyUnburnedReviewItem | null;
  onSuccess?: () => void;
}

interface StarRatingInputProps {
  id: string;
  label: string;
  value: number;
  onChange: (value: number) => void;
  size?: "md" | "sm";
}

function StarRatingInput({
  id,
  label,
  value,
  onChange,
  size = "sm",
}: StarRatingInputProps) {
  const t = useT();
  return (
    <div className="flex items-center justify-between gap-3">
      <span id={id} className="text-sm font-medium text-[var(--text-primary)]">
        {label}
      </span>
      <div
        role="group"
        aria-labelledby={id}
        className="inline-flex items-center gap-1"
      >
        {[1, 2, 3, 4, 5].map((star) => {
          const active = star <= value;
          return (
            <button
              key={star}
              type="button"
              aria-label={t("publicUi.reviewStarOptionAria", { label, star })}
              aria-pressed={star === value}
              onClick={() => onChange(star)}
              className={cn(
                "inline-flex cursor-pointer items-center justify-center rounded-md p-1 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/40",
                active
                  ? "text-amber-500 hover:text-amber-600"
                  : "text-zinc-300 hover:text-amber-400"
              )}
            >
              <Star
                className={cn(size === "md" ? "h-6 w-6" : "h-4 w-4")}
                fill={active ? "currentColor" : "none"}
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </button>
          );
        })}
        <span className="ml-1 w-6 text-right text-xs font-semibold tabular-nums text-[var(--text-secondary)]">
          {value}/5
        </span>
      </div>
    </div>
  );
}

function ReviewComposerForm({
  onOpenChange,
  organizationId,
  organizationName,
  proofTier,
  reviewTrack,
  authorName,
  authorEmail,
  editingReview,
  onSuccess,
}: Omit<ReviewComposerDialogProps, "open">) {
  const router = useRouter();
  const t = useT();
  const isEditing = Boolean(editingReview);
  const effectiveTier = editingReview?.proofTier ?? proofTier;
  const effectiveTrack: ReviewTrack =
    editingReview?.reviewTrack ??
    (effectiveTier === "verified_interviewee" ? "interview" : reviewTrack);
  const isInterviewTrack =
    effectiveTier === "verified_interviewee" || effectiveTrack === "interview";

  const [overallRating, setOverallRating] = React.useState(
    editingReview?.overallRating ?? 4
  );
  const [isRecommended, setIsRecommended] = React.useState(
    editingReview?.isRecommended ?? true
  );

  // 5 Workplace sub-ratings
  const [ratingSalary, setRatingSalary] = React.useState(
    editingReview?.workplaceRatings?.salary ?? 4
  );
  const [ratingTraining, setRatingTraining] = React.useState(
    editingReview?.workplaceRatings?.training ?? 4
  );
  const [ratingManagement, setRatingManagement] = React.useState(
    editingReview?.workplaceRatings?.management ?? 4
  );
  const [ratingCulture, setRatingCulture] = React.useState(
    editingReview?.workplaceRatings?.culture ?? 4
  );
  const [ratingWorkspace, setRatingWorkspace] = React.useState(
    editingReview?.workplaceRatings?.workspace ?? 4
  );

  // 3 Interview sub-ratings
  const [ratingJdAccuracy, setRatingJdAccuracy] = React.useState(
    editingReview?.interviewRatings?.jdAccuracy ?? 4
  );
  const [ratingInterviewerRespect, setRatingInterviewerRespect] = React.useState(
    editingReview?.interviewRatings?.interviewerRespect ?? 4
  );
  const [ratingProcessTransparency, setRatingProcessTransparency] = React.useState(
    editingReview?.interviewRatings?.processTransparency ?? 4
  );

  const [titlePlain, setTitlePlain] = React.useState(editingReview?.titlePlain ?? "");
  const [prosPlain, setProsPlain] = React.useState(editingReview?.prosPlain ?? "");
  const [consPlain, setConsPlain] = React.useState(editingReview?.consPlain ?? "");
  const [burnReceiptOnSubmit, setBurnReceiptOnSubmit] = React.useState(false);

  const [touched, setTouched] = React.useState<{
    titlePlain?: boolean;
    prosPlain?: boolean;
    consPlain?: boolean;
  }>({});
  const [submittedOnce, setSubmittedOnce] = React.useState(false);
  const [fieldErrors, setFieldErrors] = React.useState<ReviewContentFieldErrors>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [isPending, startTransition] = React.useTransition();

  const prosStats = React.useMemo(() => analyzeReviewTextQuality(prosPlain), [prosPlain]);
  const consStats = React.useMemo(() => analyzeReviewTextQuality(consPlain), [consPlain]);

  const privacyWarnings = React.useMemo(
    () =>
      checkSelfDoxxingWarnings({
        titlePlain,
        prosPlain,
        consPlain,
        authorName,
        authorEmail,
      }),
    [titlePlain, prosPlain, consPlain, authorName, authorEmail]
  );

  const clientTitleError = React.useMemo(() => {
    if (!touched.titlePlain && !submittedOnce) return undefined;
    const trimmed = titlePlain.trim();
    if (trimmed.length < REVIEW_TITLE_MIN_CHARS || trimmed.length > REVIEW_TITLE_MAX_CHARS) {
      return t("publicUi.reviewTitleLengthError", {
        min: REVIEW_TITLE_MIN_CHARS,
        max: REVIEW_TITLE_MAX_CHARS,
      });
    }
    return undefined;
  }, [titlePlain, touched.titlePlain, submittedOnce, t]);

  const clientProsError = React.useMemo(() => {
    if (!touched.prosPlain && !submittedOnce) return undefined;
    if (prosStats.charCount < REVIEW_CONTENT_MIN_CHARS) {
      return t("publicUi.reviewProsMinCharsError", { min: REVIEW_CONTENT_MIN_CHARS });
    }
    if (prosStats.wordCount < REVIEW_MIN_WORDS) {
      return t("publicUi.reviewProsMinWordsError", { min: REVIEW_MIN_WORDS });
    }
    return undefined;
  }, [prosStats, touched.prosPlain, submittedOnce, t]);

  const clientConsError = React.useMemo(() => {
    if (!touched.consPlain && !submittedOnce) return undefined;
    if (consStats.charCount < REVIEW_CONTENT_MIN_CHARS) {
      return t("publicUi.reviewConsMinCharsError", { min: REVIEW_CONTENT_MIN_CHARS });
    }
    if (consStats.wordCount < REVIEW_MIN_WORDS) {
      return t("publicUi.reviewConsMinWordsError", { min: REVIEW_MIN_WORDS });
    }
    return undefined;
  }, [consStats, touched.consPlain, submittedOnce, t]);

  const activeTitleError = fieldErrors.titlePlain ?? clientTitleError;
  const activeProsError = fieldErrors.prosPlain ?? clientProsError;
  const activeConsError = fieldErrors.consPlain ?? clientConsError;

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmittedOnce(true);
    setFormError(null);
    setFieldErrors({});

    const trimmedTitle = titlePlain.trim();
    const trimmedPros = prosPlain.trim();
    const trimmedCons = consPlain.trim();
    const localErrors: ReviewContentFieldErrors = {};

    if (
      trimmedTitle.length < REVIEW_TITLE_MIN_CHARS ||
      trimmedTitle.length > REVIEW_TITLE_MAX_CHARS
    ) {
      localErrors.titlePlain = t("publicUi.reviewTitleLengthError", {
        min: REVIEW_TITLE_MIN_CHARS,
        max: REVIEW_TITLE_MAX_CHARS,
      });
    }
    if (
      prosStats.charCount < REVIEW_CONTENT_MIN_CHARS ||
      prosStats.wordCount < REVIEW_MIN_WORDS
    ) {
      localErrors.prosPlain = t("publicUi.reviewProsBothError", {
        minChars: REVIEW_CONTENT_MIN_CHARS,
        minWords: REVIEW_MIN_WORDS,
      });
    }
    if (
      consStats.charCount < REVIEW_CONTENT_MIN_CHARS ||
      consStats.wordCount < REVIEW_MIN_WORDS
    ) {
      localErrors.consPlain = t("publicUi.reviewConsBothError", {
        minChars: REVIEW_CONTENT_MIN_CHARS,
        minWords: REVIEW_MIN_WORDS,
      });
    }

    if (Object.keys(localErrors).length > 0) {
      setFieldErrors(localErrors);
      setFormError(t("publicUi.reviewFormIncompleteError"));
      return;
    }

    const subRatingPayload = isInterviewTrack
      ? {
          ratingJdAccuracy,
          ratingInterviewerRespect,
          ratingProcessTransparency,
        }
      : {
          ratingSalary,
          ratingTraining,
          ratingManagement,
          ratingCulture,
          ratingWorkspace,
        };

    startTransition(async () => {
      if (editingReview) {
        const res = await updateMyReviewAction({
          reviewId: editingReview.id,
          overallRating,
          isRecommended,
          ...subRatingPayload,
          titlePlain: trimmedTitle,
          prosPlain: trimmedPros,
          consPlain: trimmedCons,
        });

        if (!res.ok) {
          setFormError(res.error);
          if (res.fieldErrors) setFieldErrors(res.fieldErrors);
          return;
        }

        toast.success(
          res.status === "pending_moderation"
            ? t("publicUi.reviewUpdateModerationToast")
            : t("publicUi.reviewUpdateSuccessToast")
        );
        onOpenChange(false);
        onSuccess?.();
        router.refresh();
        return;
      }

      const res = await submitCompanyReviewAction({
        organizationId,
        overallRating,
        isRecommended,
        ...subRatingPayload,
        titlePlain: trimmedTitle,
        prosPlain: trimmedPros,
        consPlain: trimmedCons,
        burnReceiptOnSubmit,
      });

      if (!res.ok) {
        setFormError(res.error);
        if (res.fieldErrors) setFieldErrors(res.fieldErrors);
        return;
      }

      toast.success(
        res.status === "pending_moderation"
          ? t("publicUi.reviewSubmitModerationToast")
          : res.receiptBurned
            ? t("publicUi.reviewSubmitBurnedToast")
            : t("publicUi.reviewSubmitSuccessToast")
      );
      onOpenChange(false);
      onSuccess?.();
      router.refresh();
    });
  };

  return (
    <DialogContent className="max-w-2xl">
      <DialogHeader>
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <Badge
              variant={
                effectiveTier === "verified_employee"
                  ? "success"
                  : effectiveTier === "verified_interviewee"
                    ? "sky"
                    : "outline"
              }
            >
              <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              {t(`reviews.proofTiers.${effectiveTier}`)}
            </Badge>
            <Badge variant="secondary">
              {t(`reviews.tracks.${isInterviewTrack ? "interview" : "workplace"}`)}
            </Badge>
          </div>
          <DialogTitle>
            {isEditing
              ? t("reviews.composer.editTitle", { company: organizationName })
              : t("reviews.composer.createTitle", { company: organizationName })}
          </DialogTitle>
          <DialogDescription>{t("reviews.composer.subtitle")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-5" noValidate>
          {/* Overall Rating & Recommend */}
          <div className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/70 p-4">
            <StarRatingInput
              id="review-overall-rating"
              label={t("reviews.composer.overallRatingLabel")}
              value={overallRating}
              onChange={setOverallRating}
              size="md"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-3">
              <span className="text-sm font-medium text-[var(--text-primary)]">
                {t("reviews.composer.recommendQuestion")}
              </span>
              <div className="inline-flex items-center gap-2">
                <button
                  type="button"
                  aria-pressed={isRecommended}
                  onClick={() => setIsRecommended(true)}
                  className={cn(
                    "cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors",
                    isRecommended
                      ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--status-success-text)]"
                      : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                  )}
                >
                  {t("reviews.composer.recommendYes")}
                </button>
                <button
                  type="button"
                  aria-pressed={!isRecommended}
                  onClick={() => setIsRecommended(false)}
                  className={cn(
                    "cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors",
                    !isRecommended
                      ? "border-[var(--accent-coral)] bg-[var(--accent-coral-soft)] text-[var(--accent-coral-text)]"
                      : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                  )}
                >
                  {t("reviews.composer.recommendNo")}
                </button>
              </div>
            </div>
          </div>

          {/* Track-specific Sub-Ratings: hide 5 Workplace ratings when verified_interviewee */}
          <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
            <p className="text-xs font-semibold text-[var(--text-muted)]">
              {isInterviewTrack
                ? t("reviews.interviewCriteriaTitle")
                : t("reviews.workplaceCriteriaTitle")}
            </p>
            {isInterviewTrack ? (
              <div className="flex flex-col gap-2.5">
                <StarRatingInput
                  id="sub-rating-jd"
                  label={t("reviews.criteria.jdAccuracy")}
                  value={ratingJdAccuracy}
                  onChange={setRatingJdAccuracy}
                />
                <StarRatingInput
                  id="sub-rating-respect"
                  label={t("reviews.criteria.interviewerRespect")}
                  value={ratingInterviewerRespect}
                  onChange={setRatingInterviewerRespect}
                />
                <StarRatingInput
                  id="sub-rating-transparency"
                  label={t("reviews.criteria.processTransparency")}
                  value={ratingProcessTransparency}
                  onChange={setRatingProcessTransparency}
                />
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                <StarRatingInput
                  id="sub-rating-salary"
                  label={t("reviews.criteria.salary")}
                  value={ratingSalary}
                  onChange={setRatingSalary}
                />
                <StarRatingInput
                  id="sub-rating-training"
                  label={t("reviews.criteria.training")}
                  value={ratingTraining}
                  onChange={setRatingTraining}
                />
                <StarRatingInput
                  id="sub-rating-management"
                  label={t("reviews.criteria.management")}
                  value={ratingManagement}
                  onChange={setRatingManagement}
                />
                <StarRatingInput
                  id="sub-rating-culture"
                  label={t("reviews.criteria.culture")}
                  value={ratingCulture}
                  onChange={setRatingCulture}
                />
                <StarRatingInput
                  id="sub-rating-workspace"
                  label={t("reviews.criteria.workspace")}
                  value={ratingWorkspace}
                  onChange={setRatingWorkspace}
                />
              </div>
            )}
          </div>

          {/* Title Input (Hint ABOVE input per Modern Web Guidance) */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="review-title">{t("reviews.composer.titleLabel")}</Label>
              <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
                {titlePlain.trim().length}/{REVIEW_TITLE_MAX_CHARS}
              </span>
            </div>
            <p id="review-title-hint" className="text-xs text-[var(--text-muted)]">
              {t("reviews.composer.titleHint")}
            </p>
            <Input
              id="review-title"
              type="text"
              required
              minLength={REVIEW_TITLE_MIN_CHARS}
              maxLength={REVIEW_TITLE_MAX_CHARS}
              value={titlePlain}
              onChange={(event) => {
                setTitlePlain(event.target.value);
                if (fieldErrors.titlePlain) {
                  setFieldErrors((prev) => ({ ...prev, titlePlain: undefined }));
                }
              }}
              onBlur={() => setTouched((prev) => ({ ...prev, titlePlain: true }))}
              aria-invalid={activeTitleError ? true : undefined}
              aria-describedby={
                activeTitleError ? "review-title-hint review-title-error" : "review-title-hint"
              }
              placeholder={t("reviews.composer.titlePlaceholder")}
              className="user-invalid:border-[var(--status-danger)]"
            />
            {activeTitleError ? (
              <p
                id="review-title-error"
                role="alert"
                className="text-xs font-medium text-[var(--status-danger-text)]"
              >
                {activeTitleError}
              </p>
            ) : null}
          </div>

          {/* Pros Textarea */}
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="review-pros">{t("reviews.prosLabel")}</Label>
              <span
                className={cn(
                  "text-[11px] tabular-nums",
                  prosStats.charCount >= REVIEW_CONTENT_MIN_CHARS &&
                    prosStats.wordCount >= REVIEW_MIN_WORDS
                    ? "text-[var(--accent-primary)]"
                    : "text-[var(--text-muted)]"
                )}
              >
                {t("publicUi.reviewCharWordCount", {
                  chars: prosStats.charCount,
                  max: REVIEW_CONTENT_MAX_CHARS,
                  words: prosStats.wordCount,
                })}
              </span>
            </div>
            <p id="review-pros-hint" className="text-xs text-[var(--text-muted)]">
              {t("reviews.composer.prosHint")}
            </p>
            <textarea
              id="review-pros"
              rows={3}
              required
              minLength={REVIEW_CONTENT_MIN_CHARS}
              maxLength={REVIEW_CONTENT_MAX_CHARS}
              value={prosPlain}
              onChange={(event) => {
                setProsPlain(event.target.value);
                if (fieldErrors.prosPlain) {
                  setFieldErrors((prev) => ({ ...prev, prosPlain: undefined }));
                }
              }}
              onBlur={() => setTouched((prev) => ({ ...prev, prosPlain: true }))}
              aria-invalid={activeProsError ? true : undefined}
              aria-describedby={
                activeProsError ? "review-pros-hint review-pros-error" : "review-pros-hint"
              }
              placeholder={t("reviews.composer.prosPlaceholder")}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20 user-invalid:border-[var(--status-danger)]"
            />
            {activeProsError ? (
              <p
                id="review-pros-error"
                role="alert"
                className="text-xs font-medium text-[var(--status-danger-text)]"
              >
                {activeProsError}
              </p>
            ) : null}
          </div>

          {/* Cons Textarea */}
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="review-cons">{t("reviews.consLabel")}</Label>
              <span
                className={cn(
                  "text-[11px] tabular-nums",
                  consStats.charCount >= REVIEW_CONTENT_MIN_CHARS &&
                    consStats.wordCount >= REVIEW_MIN_WORDS
                    ? "text-[var(--accent-primary)]"
                    : "text-[var(--text-muted)]"
                )}
              >
                {t("publicUi.reviewCharWordCount", {
                  chars: consStats.charCount,
                  max: REVIEW_CONTENT_MAX_CHARS,
                  words: consStats.wordCount,
                })}
              </span>
            </div>
            <p id="review-cons-hint" className="text-xs text-[var(--text-muted)]">
              {t("reviews.composer.consHint")}
            </p>
            <textarea
              id="review-cons"
              rows={3}
              required
              minLength={REVIEW_CONTENT_MIN_CHARS}
              maxLength={REVIEW_CONTENT_MAX_CHARS}
              value={consPlain}
              onChange={(event) => {
                setConsPlain(event.target.value);
                if (fieldErrors.consPlain) {
                  setFieldErrors((prev) => ({ ...prev, consPlain: undefined }));
                }
              }}
              onBlur={() => setTouched((prev) => ({ ...prev, consPlain: true }))}
              aria-invalid={activeConsError ? true : undefined}
              aria-describedby={
                activeConsError ? "review-cons-hint review-cons-error" : "review-cons-hint"
              }
              placeholder={t("reviews.composer.consPlaceholder")}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20 user-invalid:border-[var(--status-danger)]"
            />
            {activeConsError ? (
              <p
                id="review-cons-error"
                role="alert"
                className="text-xs font-medium text-[var(--status-danger-text)]"
              >
                {activeConsError}
              </p>
            ) : null}
          </div>

          {/* Non-blocking Privacy Shield Self-Doxxing Warning Banner */}
          {privacyWarnings.length > 0 ? (
            <div
              role="status"
              className="flex flex-col gap-1.5 rounded-xl border border-[#fed7aa] bg-[var(--accent-coral-soft)]/70 p-3.5 text-xs text-[var(--accent-coral-text)]"
            >
              <div className="flex items-center gap-2 font-semibold">
                <ShieldAlert className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("reviews.composer.privacyShieldTitle")}</span>
              </div>
              <ul className="list-disc space-y-1 pl-5 leading-relaxed">
                {privacyWarnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {/* Q3 Burn Receipt Checkbox (create mode only) */}
          {!isEditing ? (
            <label
              htmlFor="review-burn-receipt"
              className="flex cursor-pointer items-start gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-3.5 transition-colors hover:border-[var(--border-strong)]"
            >
              <input
                id="review-burn-receipt"
                type="checkbox"
                checked={burnReceiptOnSubmit}
                onChange={(event) => setBurnReceiptOnSubmit(event.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent-coral)]"
              />
              <div className="flex flex-col gap-0.5 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                  <Flame
                    className="h-3.5 w-3.5 text-[var(--accent-coral)]"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>{t("reviews.composer.burnReceiptLabel")}</span>
                </span>
                <span className="leading-relaxed text-[var(--text-muted)]">
                  {t("reviews.composer.burnReceiptHint")}
                </span>
              </div>
            </label>
          ) : null}

          {formError ? (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] p-3 text-sm text-[var(--status-danger-text)]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{formError}</span>
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isPending}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending
                ? t("common.loading")
                : isEditing
                  ? t("reviews.composer.updateAction")
                  : t("reviews.composer.submitAction")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
  );
}

export function ReviewComposerDialog({
  open,
  onOpenChange,
  ...rest
}: ReviewComposerDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <ReviewComposerForm
          key={rest.editingReview?.id ?? "new-review"}
          onOpenChange={onOpenChange}
          {...rest}
        />
      ) : null}
    </Dialog>
  );
}
