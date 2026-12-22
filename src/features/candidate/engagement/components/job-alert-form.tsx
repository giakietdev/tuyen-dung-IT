"use client";

import * as React from "react";
import { BellPlus, CheckCircle2, AlertCircle, Loader2 } from "lucide-react";
import { useI18n } from "@/components/i18n/locale-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { JobAlertFrequency } from "@/db/schema/candidate";
import {
  createJobAlertAction,
  type CreateJobAlertActionResult,
} from "@/features/candidate/engagement/actions";
import type { JobAlertFiltersInput } from "@/features/candidate/engagement/schemas";
import type { Locale, Translator } from "@/lib/i18n";
import { formatCityLabel } from "@/lib/locations";
import { cn } from "@/lib/utils";

export interface JobAlertFormProps {
  filters?: JobAlertFiltersInput;
  defaultEmail?: string | null;
  isSignedIn?: boolean;
  compact?: boolean;
  onCreated?: () => void;
  onSubmitAlert?: (input: {
    email?: string;
    frequency: JobAlertFrequency;
    filters: JobAlertFiltersInput;
  }) => Promise<CreateJobAlertActionResult>;
  className?: string;
}

function buildFilterSummaryChips(
  filters: JobAlertFiltersInput | undefined,
  locale: Locale,
  t: Translator,
): string[] {
  if (!filters) {
    return [];
  }
  const chips: string[] = [];
  if (filters.q && filters.q.trim().length > 0) {
    chips.push(t("candidateUi.alerts.chipKeywordPlain", { q: filters.q.trim() }));
  }
  if (filters.skills && filters.skills.length > 0) {
    chips.push(t("candidateUi.alerts.chipSkills", { skills: filters.skills.join(", ") }));
  }
  if (filters.city) {
    chips.push(formatCityLabel(filters.city, locale));
  }
  if (filters.workingForm && filters.workingForm.length > 0) {
    chips.push(filters.workingForm.map((wf) => t(`jobs.workingForms.${wf}`)).join(", "));
  }
  if (filters.level && filters.level.length > 0) {
    chips.push(filters.level.map((lv) => t(`jobs.levels.${lv}`)).join(", "));
  }
  if (filters.verifiedDomainOnly) {
    chips.push("Verified Domain");
  }
  return chips;
}

export function JobAlertForm({
  filters,
  defaultEmail,
  isSignedIn = false,
  compact = false,
  onCreated,
  onSubmitAlert,
  className,
}: JobAlertFormProps) {
  const { locale, t } = useI18n();
  const emailId = React.useId();
  const keywordId = React.useId();
  const frequencyId = React.useId();

  const [email, setEmail] = React.useState(defaultEmail ?? "");
  const [keyword, setKeyword] = React.useState(filters?.q ?? "");
  const [frequency, setFrequency] = React.useState<JobAlertFrequency>("daily");
  const [statusMessage, setStatusMessage] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [isPending, startTransition] = React.useTransition();

  const filterChips = compact ? buildFilterSummaryChips(filters, locale, t) : [];

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatusMessage(null);

    const trimmedEmail = email.trim();
    if (!isSignedIn && !trimmedEmail) {
      setStatusMessage({
        type: "error",
        text: t("candidateUi.alerts.emailRequiredError"),
      });
      return;
    }

    const effectiveFilters: JobAlertFiltersInput = compact
      ? (filters ?? {})
      : {
          ...(filters ?? {}),
          q: keyword.trim(),
        };

    startTransition(async () => {
      const submitFn = onSubmitAlert ?? createJobAlertAction;
      const result = await submitFn({
        email: trimmedEmail || undefined,
        frequency,
        filters: effectiveFilters,
      });

      if (!result.ok) {
        setStatusMessage({ type: "error", text: result.error });
        return;
      }

      setStatusMessage({
        type: "success",
        text: result.data.requiresEmailConfirmation
          ? t("jobAlerts.guestConfirmationSent")
          : t("engagement.createAlertSuccess"),
      });
      if (!compact) {
        setKeyword("");
      }
      if (!isSignedIn) {
        setEmail("");
      }
      onCreated?.();
    });
  }

  return (
    <Card className={cn("border-[var(--border-default)] bg-[var(--bg-surface)]", className)}>
      <CardHeader className={cn(compact ? "p-4 pb-2" : "pb-3")}>
        <CardTitle className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
          <BellPlus className="h-4 w-4 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
          <span>{t("engagement.createAlertTitle")}</span>
        </CardTitle>
        <p className="text-xs leading-relaxed text-[var(--text-muted)]">
          {compact
            ? t("candidateUi.alerts.compactSubtitle")
            : t("engagement.alertsSubtitle")}
        </p>
      </CardHeader>

      <CardContent className={cn(compact ? "p-4 pt-2" : undefined)}>
        {filterChips.length > 0 ? (
          <div className="mb-3 flex flex-wrap gap-1.5">
            {filterChips.map((chip) => (
              <span
                key={chip}
                className="rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]"
              >
                {chip}
              </span>
            ))}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="flex flex-col gap-3" noValidate>
          {!compact ? (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={keywordId} className="text-xs font-medium text-[var(--text-primary)]">
                {t("candidateUi.alerts.keywordLabel")}
              </label>
              <Input
                id={keywordId}
                type="text"
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
                placeholder={t("candidateUi.alerts.keywordPlaceholder")}
                maxLength={120}
              />
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <label htmlFor={emailId} className="text-xs font-medium text-[var(--text-primary)]">
              {t("engagement.alertEmailLabel")}
              {!isSignedIn ? <span className="ml-0.5 text-[var(--status-danger)]">*</span> : null}
            </label>
            <Input
              id={emailId}
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder={t("candidateUi.alerts.emailPlaceholder")}
              required={!isSignedIn}
              autoComplete="email"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor={frequencyId} className="text-xs font-medium text-[var(--text-primary)]">
              {t("engagement.alertFrequencyLabel")}
            </label>
            <select
              id={frequencyId}
              value={frequency}
              onChange={(event) => setFrequency(event.target.value as JobAlertFrequency)}
              className="flex h-10 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] transition-colors duration-150 focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20"
            >
              <option value="daily">{t("engagement.frequencyDaily")}</option>
              <option value="weekly">{t("engagement.frequencyWeekly")}</option>
            </select>
          </div>

          <Button type="submit" disabled={isPending} className="min-h-[40px] w-full">
            {isPending ? (
              <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <BellPlus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>{t("engagement.createAlertButton")}</span>
          </Button>

          <div aria-live="polite">
            {statusMessage ? (
              <div
                role={statusMessage.type === "error" ? "alert" : "status"}
                className={cn(
                  "flex items-start gap-2 rounded-lg border p-2.5 text-xs leading-relaxed",
                  statusMessage.type === "success"
                    ? "border-[var(--status-success)]/30 bg-[var(--status-success-soft)] text-[var(--status-success-text)]"
                    : "border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] text-[var(--status-danger-text)]",
                )}
              >
                {statusMessage.type === "success" ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                )}
                <span>{statusMessage.text}</span>
              </div>
            ) : null}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
