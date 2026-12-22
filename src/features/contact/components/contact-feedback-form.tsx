"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, Loader2, Send } from "lucide-react";
import { useT } from "@/components/i18n/locale-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ReportFeedbackType } from "@/db/schema";
import { submitContactFeedbackAction } from "@/features/admin/ops-actions";
import type { MessageKey } from "@/lib/i18n";

const FEEDBACK_TYPE_OPTIONS: ReadonlyArray<{
  value: ReportFeedbackType;
  labelKey: MessageKey;
}> = [
  { value: "feature_feedback", labelKey: "staticUi.contactTypeFeature" },
  { value: "bug_report", labelKey: "staticUi.contactTypeBug" },
  { value: "scam_job", labelKey: "staticUi.contactTypeScam" },
  { value: "spam_company", labelKey: "staticUi.contactTypeSpam" },
  { value: "abuse_message", labelKey: "staticUi.contactTypeAbuse" },
];

export interface ContactFeedbackFormProps {
  initialEmail?: string | null;
  isAuthenticated?: boolean;
}

/**
 * Shortens a raw receipt UUID into a human-friendly 8-character ticket reference (`#XXXXXXXX`).
 */
export function formatShortReceiptCode(reportId: string): string {
  const compact = reportId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toUpperCase();
  return `#${compact || reportId.slice(0, 8).toUpperCase()}`;
}

export function ContactFeedbackForm({
  initialEmail = null,
  isAuthenticated = false,
}: ContactFeedbackFormProps) {
  const t = useT();
  const [type, setType] = React.useState<ReportFeedbackType>("feature_feedback");
  const [title, setTitle] = React.useState("");
  const [descriptionPlain, setDescriptionPlain] = React.useState("");
  const [reporterEmail, setReporterEmail] = React.useState(initialEmail ?? "");
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [submittedReportId, setSubmittedReportId] = React.useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setSubmittedReportId(null);

    const trimmedDesc = descriptionPlain.trim();
    if (trimmedDesc.length < 10) {
      setErrorMessage(t("staticUi.contactDescMinError"));
      return;
    }

    const trimmedEmail = reporterEmail.trim();
    if (!isAuthenticated && trimmedEmail.length === 0) {
      setErrorMessage(t("staticUi.contactEmailRequiredError"));
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await submitContactFeedbackAction({
        type,
        title: title.trim() || undefined,
        descriptionPlain: trimmedDesc,
        reporterEmail: trimmedEmail || undefined,
      });

      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }

      setSubmittedReportId(result.reportId);
      setTitle("");
      setDescriptionPlain("");
    } catch {
      setErrorMessage(t("staticUi.contactGenericError"));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5" noValidate>
      {submittedReportId ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-[var(--status-success)]/30 bg-[var(--status-success-soft)] p-4 text-sm text-[var(--status-success-text)]"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-semibold">{t("staticPages.contactSuccess")}</p>
            <p className="text-xs">
              {t("staticUi.contactReceiptLabel")}{" "}
              <span
                className="font-mono font-semibold"
                title={submittedReportId}
                data-testid="contact-receipt-code"
              >
                {formatShortReceiptCode(submittedReportId)}
              </span>
            </p>
          </div>
        </div>
      ) : null}

      {errorMessage ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] p-4 text-sm text-[var(--status-danger-text)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <p>{errorMessage}</p>
        </div>
      ) : null}

      <div className="space-y-2">
        <Label htmlFor="contact-type">{t("staticPages.contactCategoryLabel")}</Label>
        <select
          id="contact-type"
          name="type"
          value={type}
          onChange={(event) => setType(event.target.value as ReportFeedbackType)}
          disabled={isSubmitting}
          className="flex h-10 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] transition-colors duration-150 focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20 disabled:cursor-not-allowed disabled:bg-[var(--bg-subtle)] disabled:opacity-60"
        >
          {FEEDBACK_TYPE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {t(option.labelKey)}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-2">
        <Label htmlFor="contact-title">{t("staticPages.contactTitleLabel")}</Label>
        <Input
          id="contact-title"
          name="title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={150}
          disabled={isSubmitting}
          placeholder={t("staticUi.contactTitlePlaceholder")}
        />
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="contact-description">
            {t("staticPages.contactMessageLabel")} <span className="text-[var(--status-danger)]">*</span>
          </Label>
          <span className="text-xs tabular-nums text-[var(--text-muted)]">
            {descriptionPlain.trim().length} / 4000
          </span>
        </div>
        <textarea
          id="contact-description"
          name="descriptionPlain"
          value={descriptionPlain}
          onChange={(event) => setDescriptionPlain(event.target.value)}
          required
          minLength={10}
          maxLength={4000}
          rows={5}
          disabled={isSubmitting}
          placeholder={t("staticUi.contactDescPlaceholder")}
          className="flex w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2.5 text-sm leading-relaxed text-[var(--text-primary)] transition-colors duration-150 placeholder:text-[var(--text-muted)] focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20 disabled:cursor-not-allowed disabled:bg-[var(--bg-subtle)] disabled:opacity-60"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="contact-email">
          {t("staticPages.contactEmailLabel")}
          {!isAuthenticated ? <span className="ml-1 text-[var(--status-danger)]">*</span> : null}
        </Label>
        <Input
          id="contact-email"
          name="reporterEmail"
          type="email"
          value={reporterEmail}
          onChange={(event) => setReporterEmail(event.target.value)}
          maxLength={255}
          required={!isAuthenticated}
          disabled={isSubmitting}
          placeholder={t("publicUi.emailPlaceholder")}
        />
      </div>

      <div className="pt-1">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("staticUi.contactSending")}</span>
            </>
          ) : (
            <>
              <Send className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("staticPages.contactSubmitAction")}</span>
            </>
          )}
        </Button>
      </div>
    </form>
  );
}
