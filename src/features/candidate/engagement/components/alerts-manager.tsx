"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Bell, Pause, Play, Trash2, Loader2, Mail, Clock } from "lucide-react";
import { useI18n } from "@/components/i18n/locale-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  deleteJobAlertAction,
  toggleJobAlertAction,
} from "@/features/candidate/engagement/actions";
import { JobAlertForm } from "@/features/candidate/engagement/components/job-alert-form";
import type { UserJobAlertItem } from "@/features/candidate/engagement/queries";
import { formatVnDateTime } from "@/lib/datetime";
import type { Locale, Translator } from "@/lib/i18n";
import { formatCityLabel } from "@/lib/locations";

export interface AlertsManagerProps {
  initialAlerts: UserJobAlertItem[];
  userEmail: string;
}

function describeAlertFilters(
  alert: UserJobAlertItem,
  locale: Locale,
  t: Translator,
): string[] {
  const chips: string[] = [];
  const f = alert.filters;
  if (f.q) chips.push(t("candidateUi.alerts.chipKeyword", { q: f.q }));
  if (f.skills.length > 0) {
    chips.push(t("candidateUi.alerts.chipSkills", { skills: f.skills.join(", ") }));
  }
  if (f.city) chips.push(formatCityLabel(f.city, locale));
  if (f.workingForm.length > 0) {
    chips.push(f.workingForm.map((wf) => t(`jobs.workingForms.${wf}`)).join(", "));
  }
  if (f.level.length > 0) {
    chips.push(f.level.map((lv) => t(`jobs.levels.${lv}`)).join(", "));
  }
  if (f.salaryMinVnd !== null) {
    chips.push(
      t("candidateUi.alerts.chipSalaryMin", {
        amount: Math.round(f.salaryMinVnd / 1_000_000),
      }),
    );
  }
  if (f.verifiedDomainOnly) {
    chips.push("Verified Domain");
  }
  if (chips.length === 0) {
    chips.push(t("candidateUi.alerts.chipAllNewJobs"));
  }
  return chips;
}

export function AlertsManager({ initialAlerts, userEmail }: AlertsManagerProps) {
  const { locale, t } = useI18n();
  const router = useRouter();
  const [alerts, setAlerts] = React.useState(initialAlerts);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const activeCount = alerts.filter((a) => a.isActive).length;

  async function handleToggle(alertId: string) {
    setErrorMessage(null);
    setBusyId(alertId);
    const result = await toggleJobAlertAction(alertId);
    setBusyId(null);

    if (!result.ok) {
      setErrorMessage(result.error);
      return;
    }

    setAlerts((prev) =>
      prev.map((item) =>
        item.id === alertId ? { ...item, isActive: result.data.isActive } : item,
      ),
    );
    router.refresh();
  }

  async function handleDelete(alertId: string) {
    setErrorMessage(null);
    setBusyId(alertId);
    const result = await deleteJobAlertAction(alertId);
    setBusyId(null);

    if (!result.ok) {
      setErrorMessage(result.error);
      return;
    }

    setAlerts((prev) => prev.filter((item) => item.id !== alertId));
    router.refresh();
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
      <div className="flex flex-col gap-4 lg:col-span-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            {t("candidateUi.alerts.sectionTitle")}
          </h2>
          <Badge variant="outline" className="tabular-nums">
            {t("candidateUi.alerts.activeQuota", { active: activeCount })}
          </Badge>
        </div>

        {errorMessage ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] px-4 py-3 text-sm text-[var(--status-danger-text)]"
          >
            {errorMessage}
          </div>
        ) : null}

        {alerts.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
              <Bell className="h-8 w-8 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {t("candidateUi.alerts.emptyTitle")}
              </p>
              <p className="max-w-md text-xs text-[var(--text-secondary)]">
                {t("candidateUi.alerts.emptyDesc")}
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="flex flex-col gap-3">
            {alerts.map((alert) => {
              const chips = describeAlertFilters(alert, locale, t);
              const isBusy = busyId === alert.id;
              return (
                <Card key={alert.id}>
                  <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={alert.isActive ? "success" : "secondary"}>
                          {alert.isActive
                            ? t("candidateUi.alerts.statusActive")
                            : t("candidateUi.alerts.statusPaused")}
                        </Badge>
                        <Badge variant="outline">
                          {alert.frequency === "daily"
                            ? t("engagement.frequencyDaily")
                            : t("engagement.frequencyWeekly")}
                        </Badge>
                      </div>

                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {chips.map((chip) => (
                          <span
                            key={chip}
                            className="rounded-md bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)]"
                          >
                            {chip}
                          </span>
                        ))}
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-muted)]">
                        <span className="inline-flex items-center gap-1">
                          <Mail className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          <span>{alert.email}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Clock className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          <span>
                            {alert.lastSentAt
                              ? t("candidateUi.alerts.lastSentAt", {
                                  time: formatVnDateTime(alert.lastSentAt),
                                })
                              : t("candidateUi.alerts.neverSent")}
                          </span>
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleToggle(alert.id)}
                        disabled={isBusy}
                        className="min-h-[40px]"
                      >
                        {isBusy ? (
                          <Loader2
                            className="h-4 w-4 animate-spin motion-reduce:animate-none"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        ) : alert.isActive ? (
                          <Pause className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        ) : (
                          <Play className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        )}
                        <span>
                          {alert.isActive
                            ? t("candidateUi.alerts.pauseAction")
                            : t("candidateUi.alerts.resumeAction")}
                        </span>
                      </Button>

                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDelete(alert.id)}
                        disabled={isBusy}
                        aria-label={t("candidateUi.alerts.deleteAria")}
                        className="min-h-[40px] min-w-[40px] text-[var(--status-danger-text)] hover:bg-[var(--status-danger-soft)]"
                      >
                        <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      <div className="lg:col-span-4">
        <JobAlertForm
          defaultEmail={userEmail}
          isSignedIn
          onCreated={() => router.refresh()}
        />
      </div>
    </div>
  );
}
