"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  X,
  Send,
  FileText,
  ShieldAlert,
  CheckCircle2,
  AlertCircle,
  Clock,
  Loader2,
  ArrowUpRight,
} from "lucide-react";
import { useT } from "@/components/i18n/locale-provider";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  submitDirectApplicationAction,
  type SubmitDirectApplicationActionResult,
} from "@/features/applications/actions";
import type { JobApplyContext } from "@/features/applications/queries";
import type {
  ScreeningAnswerValue,
  SubmitDirectApplicationInput,
} from "@/features/applications/schemas";
import type { PublicJobScreeningQuestion } from "@/features/jobs/queries";
import { formatVnDate } from "@/lib/datetime";
import { cn } from "@/lib/utils";

export interface ApplyJobDrawerProps {
  jobId: string;
  jobSlug?: string;
  jobTitle: string;
  organizationName: string;
  screeningQuestions: PublicJobScreeningQuestion[];
  applyContext: JobApplyContext;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmitApplication?: (
    input: SubmitDirectApplicationInput,
  ) => Promise<SubmitDirectApplicationActionResult>;
}

function formatFileSizeKb(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${Math.round(kb)} KB`;
  }
  return `${(kb / 1024).toFixed(1)} MB`;
}

export function ApplyJobDrawer({
  jobId,
  jobSlug,
  jobTitle,
  organizationName,
  screeningQuestions,
  applyContext,
  open,
  onOpenChange,
  onSubmitApplication,
}: ApplyJobDrawerProps) {
  const t = useT();
  const router = useRouter();
  const titleId = React.useId();
  const coverLetterId = React.useId();
  const pdplConsentId = React.useId();
  const retentionConsentId = React.useId();
  const aiConsentId = React.useId();
  const aiConsentDescId = React.useId();
  const blockedConfirmId = React.useId();

  const defaultCvId = React.useMemo(() => {
    const def = applyContext.cvs.find((cv) => cv.isDefault);
    return def?.id ?? applyContext.cvs[0]?.id ?? "";
  }, [applyContext.cvs]);

  const [selectedCvId, setSelectedCvId] = React.useState(defaultCvId);
  const [coverLetter, setCoverLetter] = React.useState("");
  const [screeningAnswers, setScreeningAnswers] = React.useState<
    Record<string, ScreeningAnswerValue>
  >({});
  const [pdplConsent, setPdplConsent] = React.useState(false);
  const [cvRetentionConsent, setCvRetentionConsent] = React.useState(false);
  const [aiCvProcessingConsent, setAiCvProcessingConsent] = React.useState(false);
  const [confirmBlockedCompany, setConfirmBlockedCompany] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [submittedApplicationId, setSubmittedApplicationId] = React.useState<string | null>(
    applyContext.existingActiveApplicationId,
  );
  const [hasSubmittedNow, setHasSubmittedNow] = React.useState(false);
  const [isPending, startTransition] = React.useTransition();

  const activeCvId = selectedCvId || defaultCvId;

  React.useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onOpenChange(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onOpenChange]);

  if (!open) {
    return null;
  }

  const cooldownDate = applyContext.cooldownUntil ? new Date(applyContext.cooldownUntil) : null;
  const isCooldownActive = Boolean(cooldownDate);
  const activeApplicationId = submittedApplicationId ?? applyContext.existingActiveApplicationId;

  const canSubmit =
    !isPending &&
    Boolean(activeCvId) &&
    pdplConsent &&
    (!applyContext.isBlockedCompany || confirmBlockedCompany);

  function updateAnswer(questionId: string, value: ScreeningAnswerValue | "") {
    setScreeningAnswers((prev) => {
      const next = { ...prev };
      if (value === "") {
        delete next[questionId];
      } else {
        next[questionId] = value;
      }
      return next;
    });
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    if (!activeCvId) {
      setErrorMessage(t("apply.noCvNotice"));
      return;
    }
    if (!pdplConsent) {
      setErrorMessage(t("candidateUi.applications.pdplRequiredError"));
      return;
    }
    if (applyContext.isBlockedCompany && !confirmBlockedCompany) {
      setErrorMessage(t("candidateUi.applications.blockedConfirmRequiredError"));
      return;
    }

    startTransition(async () => {
      const runner = onSubmitApplication ?? submitDirectApplicationAction;
      const result = await runner({
        jobId,
        cvId: activeCvId,
        coverLetter: coverLetter.trim() || null,
        screeningAnswers,
        pdplConsent,
        cvRetentionConsent,
        aiCvProcessingConsent: applyContext.hasAiConsent ? false : aiCvProcessingConsent,
        confirmApplyToBlockedCompany: applyContext.isBlockedCompany
          ? confirmBlockedCompany
          : false,
      });

      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }

      setSubmittedApplicationId(result.data.applicationId);
      setHasSubmittedNow(true);
      router.refresh();
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        aria-hidden="true"
        className="fixed inset-0 bg-[var(--text-primary)]/40 transition-opacity duration-200 motion-reduce:transition-none"
        onClick={() => onOpenChange(false)}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative z-10 flex h-dvh w-full max-w-xl flex-col border-l border-[var(--border-default)] bg-[var(--bg-surface)] shadow-[0_12px_32px_rgba(15,23,42,0.10)]"
      >
        {/* Drawer Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-default)] px-6 py-4">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="text-lg font-semibold leading-snug tracking-[-0.015em] text-[var(--text-primary)]"
            >
              {t("apply.drawerTitle")}
            </h2>
            <p className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">
              {jobTitle} · {organizationName}
            </p>
          </div>
          <button
            type="button"
            aria-label={t("common.close")}
            onClick={() => onOpenChange(false)}
            className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {activeApplicationId ? (
            <div className="flex flex-col gap-4 rounded-xl border border-[var(--status-success)]/30 bg-[var(--status-success-soft)] p-5 text-sm text-[var(--status-success-text)]">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <div>
                  <p className="font-semibold">
                    {hasSubmittedNow
                      ? t("apply.submitSuccess")
                      : t("apply.alreadyAppliedBanner")}
                  </p>
                  <p className="mt-1 text-xs opacity-90">
                    {t("candidateUi.applications.applySuccessSubtext")}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link
                  href={`/candidate/applications/${activeApplicationId}`}
                  className={cn(buttonVariants({ variant: "default", size: "default" }), "min-h-[40px]")}
                >
                  <span>{t("candidateUi.applications.viewApplicationTimeline")}</span>
                  <ArrowUpRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                </Link>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onOpenChange(false)}
                  className="min-h-[40px]"
                >
                  {t("common.close")}
                </Button>
              </div>
            </div>
          ) : isCooldownActive && cooldownDate ? (
            <div
              role="status"
              className="flex flex-col gap-3 rounded-xl border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] p-5 text-sm text-[var(--status-warning-text)]"
            >
              <div className="flex items-start gap-2.5">
                <Clock className="mt-0.5 h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <div>
                  <p className="font-semibold">{t("apply.cooldownBanner")}</p>
                  <p className="mt-1 text-xs">
                    {t("candidateUi.applications.reapplyFromPrefix")}{" "}
                    <span className="font-semibold tabular-nums">
                      {formatVnDate(cooldownDate)}
                    </span>
                    .
                  </p>
                </div>
              </div>
              <div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onOpenChange(false)}
                  className="min-h-[40px]"
                >
                  {t("common.close")}
                </Button>
              </div>
            </div>
          ) : (
            <form id="apply-job-form" onSubmit={handleSubmit} className="flex flex-col gap-5" noValidate>
              {/* Blocked Company Warning Banner */}
              {applyContext.isBlockedCompany ? (
                <div
                  role="alert"
                  className="flex flex-col gap-3 rounded-xl border border-[var(--status-danger)]/40 bg-[var(--status-danger-soft)] p-4 text-xs text-[var(--status-danger-text)]"
                >
                  <div className="flex items-start gap-2.5">
                    <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <div>
                      <p className="text-sm font-semibold">
                        {t("apply.blockedCompanyWarningTitle")}
                      </p>
                      <p className="mt-1 leading-relaxed">
                        {t("apply.blockedCompanyWarningBody")}
                        {applyContext.blockedMatchedDomain ? (
                          <span className="ml-1 font-mono font-semibold">
                            (@{applyContext.blockedMatchedDomain})
                          </span>
                        ) : null}
                      </p>
                    </div>
                  </div>
                  <label
                    htmlFor={blockedConfirmId}
                    className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[var(--status-danger)]/30 bg-[var(--bg-surface)] p-3 text-xs font-medium text-[var(--text-primary)]"
                  >
                    <input
                      id={blockedConfirmId}
                      type="checkbox"
                      checked={confirmBlockedCompany}
                      onChange={(event) => setConfirmBlockedCompany(event.target.checked)}
                      className="mt-0.5 h-4 w-4 shrink-0 rounded border-[var(--border-strong)] accent-[var(--status-danger)]"
                    />
                    <span>{t("apply.blockedCompanyConfirmLabel")}</span>
                  </label>
                </div>
              ) : null}

              {/* CV Picker */}
              <fieldset className="flex flex-col gap-2.5">
                <legend className="text-sm font-semibold text-[var(--text-primary)]">
                  {t("apply.selectCvLabel")}
                  <span className="ml-1 text-[var(--status-danger)]">*</span>
                </legend>

                {applyContext.cvs.length === 0 ? (
                  <div className="flex flex-col gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4 text-sm text-[var(--text-secondary)]">
                    <div className="flex items-start gap-2">
                      <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
                      <span>{t("apply.noCvNotice")}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href="/candidate/cvs"
                        className={cn(buttonVariants({ variant: "default", size: "sm" }), "min-h-[40px] w-fit")}
                      >
                        <span>{t("apply.goToCvVault")}</span>
                        <ArrowUpRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                      </Link>
                      {jobSlug ? (
                        <Link
                          href={`/candidate/cvs/builder?jobSlug=${encodeURIComponent(jobSlug)}`}
                          data-testid="apply-drawer-tailor-cv-link"
                          className={cn(buttonVariants({ variant: "outline", size: "sm" }), "min-h-[40px] w-fit")}
                        >
                          <span>{t("cvBuilder.tailorInApplyAction")}</span>
                          <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        </Link>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    {applyContext.cvs.map((cv) => {
                      const isSelected = activeCvId === cv.id;
                      return (
                        <label
                          key={cv.id}
                          className={cn(
                            "flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors duration-150",
                            isSelected
                              ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]/50"
                              : "border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]",
                          )}
                        >
                          <input
                            type="radio"
                            name="selectedCvId"
                            value={cv.id}
                            checked={isSelected}
                            onChange={() => setSelectedCvId(cv.id)}
                            className="mt-1 h-4 w-4 shrink-0 accent-[var(--accent-primary)]"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-medium text-[var(--text-primary)]">
                                {cv.label}
                              </span>
                              {cv.isDefault ? (
                                <Badge variant="default">{t("cvVault.defaultBadge")}</Badge>
                              ) : null}
                            </div>
                            <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
                              {cv.originalFilename} ·{" "}
                              <span className="tabular-nums">
                                {formatFileSizeKb(cv.fileSizeBytes)}
                              </span>
                            </p>
                          </div>
                        </label>
                      );
                    })}
                    {jobSlug ? (
                      <Link
                        href={`/candidate/cvs/builder?jobSlug=${encodeURIComponent(jobSlug)}`}
                        data-testid="apply-drawer-tailor-cv-link"
                        className="inline-flex w-fit items-center gap-1 pt-0.5 text-xs font-medium text-[var(--accent-primary)] hover:underline"
                      >
                        <span>{t("cvBuilder.tailorInApplyAction")}</span>
                        <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      </Link>
                    ) : null}
                  </div>
                )}
              </fieldset>

              {/* Dynamic Screening Questions */}
              {screeningQuestions.length > 0 ? (
                <div className="flex flex-col gap-3.5 border-t border-[var(--border-default)] pt-4">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    {t("apply.screeningQuestionsTitle")}
                  </h3>

                  {screeningQuestions.map((question, idx) => {
                    const inputId = `screening-q-${question.id}`;
                    const groupLabelId = `screening-q-label-${question.id}`;
                    const currentVal = screeningAnswers[question.id];

                    return (
                      <div key={question.id} className="flex flex-col gap-1.5">
                        {question.answerType === "yes_no" ? (
                          <span
                            id={groupLabelId}
                            className="text-sm font-medium text-[var(--text-primary)]"
                          >
                            <span className="mr-1.5 text-xs text-[var(--text-muted)]">
                              {idx + 1}.
                            </span>
                            {question.questionText}
                            {question.isRequired ? (
                              <span className="ml-1 text-[var(--status-danger)]">*</span>
                            ) : null}
                          </span>
                        ) : (
                          <label
                            htmlFor={inputId}
                            className="text-sm font-medium text-[var(--text-primary)]"
                          >
                            <span className="mr-1.5 text-xs text-[var(--text-muted)]">
                              {idx + 1}.
                            </span>
                            {question.questionText}
                            {question.isRequired ? (
                              <span className="ml-1 text-[var(--status-danger)]">*</span>
                            ) : null}
                          </label>
                        )}

                        {question.answerType === "yes_no" ? (
                          <div
                            className="flex gap-2"
                            role="radiogroup"
                            aria-labelledby={groupLabelId}
                          >
                            {[
                              { value: "yes", label: t("candidateUi.applications.answerYes") },
                              { value: "no", label: t("candidateUi.applications.answerNo") },
                            ].map((opt) => {
                              const checked = currentVal === opt.value;
                              return (
                                <label
                                  key={opt.value}
                                  className={cn(
                                    "flex min-h-[40px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors duration-150",
                                    checked
                                      ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                                      : "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]",
                                  )}
                                >
                                  <input
                                    type="radio"
                                    name={inputId}
                                    value={opt.value}
                                    checked={checked}
                                    onChange={() => updateAnswer(question.id, opt.value)}
                                    className="sr-only"
                                  />
                                  <span>{opt.label}</span>
                                </label>
                              );
                            })}
                          </div>
                        ) : question.answerType === "single_choice" ? (
                          <select
                            id={inputId}
                            value={typeof currentVal === "string" ? currentVal : ""}
                            onChange={(event) => updateAnswer(question.id, event.target.value)}
                            required={question.isRequired}
                            className="flex h-10 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20"
                          >
                            <option value="">
                              {t("candidateUi.applications.selectAnswerPlaceholder")}
                            </option>
                            {(question.optionsJson ?? []).map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : question.answerType === "number" ? (
                          <Input
                            id={inputId}
                            type="number"
                            value={currentVal !== undefined ? String(currentVal) : ""}
                            onChange={(event) => {
                              const raw = event.target.value;
                              if (raw === "") {
                                updateAnswer(question.id, "");
                              } else {
                                const parsed = Number(raw);
                                if (Number.isFinite(parsed)) {
                                  updateAnswer(question.id, parsed);
                                }
                              }
                            }}
                            required={question.isRequired}
                            placeholder={t("candidateUi.applications.numberPlaceholder")}
                          />
                        ) : (
                          <Input
                            id={inputId}
                            type="text"
                            value={typeof currentVal === "string" ? currentVal : ""}
                            onChange={(event) => updateAnswer(question.id, event.target.value)}
                            required={question.isRequired}
                            maxLength={1000}
                            placeholder={t("candidateUi.applications.textAnswerPlaceholder")}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : null}

              {/* Cover Letter */}
              <div className="flex flex-col gap-1.5 border-t border-[var(--border-default)] pt-4">
                <label htmlFor={coverLetterId} className="text-sm font-medium text-[var(--text-primary)]">
                  {t("apply.coverLetterLabel")}
                </label>
                <textarea
                  id={coverLetterId}
                  rows={3}
                  maxLength={2000}
                  value={coverLetter}
                  onChange={(event) => setCoverLetter(event.target.value)}
                  placeholder={t("apply.coverLetterPlaceholder")}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20"
                />
              </div>

              {/* PDPL Consent Checkboxes */}
              <div className="flex flex-col gap-2.5 border-t border-[var(--border-default)] pt-4">
                <label
                  htmlFor={pdplConsentId}
                  className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 text-xs leading-relaxed text-[var(--text-primary)]"
                >
                  <input
                    id={pdplConsentId}
                    type="checkbox"
                    checked={pdplConsent}
                    onChange={(event) => setPdplConsent(event.target.checked)}
                    required
                    className="mt-0.5 h-4 w-4 shrink-0 rounded border-[var(--border-strong)] accent-[var(--accent-primary)]"
                  />
                  <span>
                    {t("apply.pdplConsentLabel")}
                    <span className="ml-1 font-semibold text-[var(--status-danger)]">*</span>
                  </span>
                </label>

                <label
                  htmlFor={retentionConsentId}
                  className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[var(--border-default)] p-3 text-xs leading-relaxed text-[var(--text-secondary)]"
                >
                  <input
                    id={retentionConsentId}
                    type="checkbox"
                    checked={cvRetentionConsent}
                    onChange={(event) => setCvRetentionConsent(event.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 rounded border-[var(--border-strong)] accent-[var(--accent-primary)]"
                  />
                  <span>{t("apply.retentionConsentLabel")}</span>
                </label>

                {applyContext.hasAiConsent ? (
                  <div
                    data-testid="apply-ai-consent-granted-notice"
                    className="flex flex-col gap-1 rounded-lg border border-[var(--status-success)]/25 bg-[var(--status-success-soft)]/60 p-3 text-xs leading-relaxed text-[var(--status-success-text)]"
                  >
                    <p>{t("apply.aiConsentAlreadyGranted")}</p>
                    <Link
                      href="/candidate/settings/privacy"
                      className="w-fit font-medium underline underline-offset-4 hover:opacity-80"
                    >
                      {t("candidate.privacy")}
                    </Link>
                  </div>
                ) : (
                  <div className="flex items-start gap-2.5 rounded-lg border border-[var(--border-default)] p-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                    <input
                      id={aiConsentId}
                      type="checkbox"
                      checked={aiCvProcessingConsent}
                      onChange={(event) => setAiCvProcessingConsent(event.target.checked)}
                      aria-label={t("candidateUi.applications.aiConsentCheckboxAria")}
                      aria-describedby={aiConsentDescId}
                      className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-[var(--border-strong)] accent-[var(--accent-primary)]"
                    />
                    <span
                      id={aiConsentDescId}
                      onClick={() => setAiCvProcessingConsent((prev) => !prev)}
                      className="cursor-pointer"
                    >
                      {t("apply.aiConsentLabel")}
                    </span>
                  </div>
                )}
              </div>

              {/* Error Banner */}
              <div aria-live="polite">
                {errorMessage ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] p-3 text-xs text-[var(--status-danger-text)]"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>{errorMessage}</span>
                  </div>
                ) : null}
              </div>
            </form>
          )}
        </div>

        {/* Drawer Footer */}
        {!activeApplicationId && !isCooldownActive ? (
          <div className="flex items-center justify-end gap-2 border-t border-[var(--border-default)] bg-[var(--bg-surface)] px-6 py-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="min-h-[40px]"
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              form="apply-job-form"
              disabled={!canSubmit}
              className="min-h-[40px]"
            >
              {isPending ? (
                <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Send className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              )}
              <span>{t("apply.submitButton")}</span>
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
