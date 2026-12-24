"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  Briefcase,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Eye,
  Lock,
  MapPin,
  Pause,
  Pencil,
  Play,
  Search,
  Send,
  Users,
  XCircle,
} from "lucide-react";
import { Badge, type BadgeProps } from "@/components/ui/badge";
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
import { Input } from "@/components/ui/input";
import type { JobLevel, JobStatus, WorkingForm } from "@/db/schema/jobs";
import { formatSalaryDisplay } from "@/features/salary/calculator-2026";
import {
  checkDuplicateJobAction,
  closeWorkspaceJobAction,
  getWorkspaceJobPreviewAction,
  pauseWorkspaceJobAction,
  publishWorkspaceJobAction,
  resumeWorkspaceJobAction,
} from "@/features/workspace/jobs/actions";
import { JobAnalyticsSheet } from "@/features/workspace/jobs/components/job-analytics-sheet";
import {
  JobCandidatePreviewDialog,
  type JobCandidatePreviewModel,
} from "@/features/workspace/jobs/components/job-candidate-preview-dialog";
import type {
  DuplicateActiveJobSummary,
  WorkspaceJobListItem,
  WorkspaceQuotaUsage,
} from "@/features/workspace/jobs/service";
import { useI18n } from "@/components/i18n/locale-provider";
import type { MessageKey } from "@/lib/i18n";
import { formatCityLabel } from "@/lib/locations";
import { cn } from "@/lib/utils";

export interface WorkspaceJobsTableProps {
  orgSlug: string;
  jobs: readonly WorkspaceJobListItem[];
  quota: WorkspaceQuotaUsage;
  canWrite: boolean;
}

type StatusTabKey = "all" | "published" | "pending_moderation" | "draft" | "paused" | "closed";

const CLOSED_STATUSES = new Set<JobStatus>([
  "closed_filled",
  "closed_expired",
  "closed_manual",
  "rejected_moderation",
]);

const STATUS_BADGE_VARIANT: Record<JobStatus, BadgeProps["variant"]> = {
  published: "success",
  pending_moderation: "warning",
  draft: "outline",
  paused: "secondary",
  closed_filled: "secondary",
  closed_expired: "secondary",
  closed_manual: "secondary",
  rejected_moderation: "danger",
};

const STATUS_LABEL_KEYS: Record<JobStatus, MessageKey> = {
  draft: "jobs.statuses.draft",
  pending_moderation: "jobs.statuses.pending_moderation",
  published: "jobs.statuses.published",
  paused: "jobs.statuses.paused",
  closed_filled: "jobs.statuses.closed_filled",
  closed_expired: "jobs.statuses.closed_expired",
  closed_manual: "jobs.statuses.closed_manual",
  rejected_moderation: "jobs.statuses.rejected_moderation",
};

const LEVEL_LABEL_KEYS: Record<JobLevel, MessageKey> = {
  intern: "jobs.levels.intern",
  fresher: "jobs.levels.fresher",
  junior: "jobs.levels.junior",
  middle: "jobs.levels.middle",
  senior: "jobs.levels.senior",
  lead: "jobs.levels.lead",
  manager: "jobs.levels.manager",
};

const WORKING_FORM_LABEL_KEYS: Record<WorkingForm, MessageKey> = {
  onsite: "jobs.workingForms.onsite",
  hybrid: "jobs.workingForms.hybrid",
  remote: "jobs.workingForms.remote",
};

const STATUS_TABS: readonly { key: StatusTabKey; labelKey: MessageKey }[] = [
  { key: "all", labelKey: "wsFull.jobsTable.tabs.all" },
  { key: "published", labelKey: "wsFull.jobsTable.tabs.published" },
  { key: "pending_moderation", labelKey: "wsFull.jobsTable.tabs.pending_moderation" },
  { key: "draft", labelKey: "wsFull.jobsTable.tabs.draft" },
  { key: "paused", labelKey: "wsFull.jobsTable.tabs.paused" },
  { key: "closed", labelKey: "wsFull.jobsTable.tabs.closed" },
];

const CLOSED_READ_ONLY_STATUSES = new Set<JobStatus>([
  "closed_filled",
  "closed_expired",
  "closed_manual",
]);

function computeQuotaProgress(used: number, limit: number): {
  pct: number;
  isExceeded: boolean;
  ariaNow: number;
  ariaMax: number;
} {
  const isExceeded = (limit === 0 && used > 0) || (limit > 0 && used > limit);
  const pct =
    limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : used > 0 ? 100 : 0;
  const ariaMax = Math.max(1, limit);
  const ariaNow = limit === 0 && used > 0 ? ariaMax : Math.min(used, ariaMax);
  return { pct, isExceeded, ariaNow, ariaMax };
}

function matchesTab(status: JobStatus, tab: StatusTabKey): boolean {
  if (tab === "all") {
    return true;
  }
  if (tab === "closed") {
    return CLOSED_STATUSES.has(status);
  }
  return status === tab;
}

export function WorkspaceJobsTable({
  orgSlug,
  jobs: initialJobs,
  quota,
  canWrite,
}: WorkspaceJobsTableProps) {
  const { t, locale, intlLocale } = useI18n();
  const numberFormatter = React.useMemo(() => new Intl.NumberFormat(intlLocale), [intlLocale]);
  const router = useRouter();
  const [statusOverrides, setStatusOverrides] = React.useState<
    Record<
      string,
      { status: JobStatus; pausedByEmployer: boolean; moderationReason?: string | null }
    >
  >({});
  const [activeTab, setActiveTab] = React.useState<StatusTabKey>("all");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [pendingJobId, setPendingJobId] = React.useState<string | null>(null);
  const [jobPendingClose, setJobPendingClose] = React.useState<WorkspaceJobListItem | null>(null);
  const [analyticsTarget, setAnalyticsTarget] = React.useState<{
    id: string;
    title: string;
  } | null>(null);
  const [previewOpen, setPreviewOpen] = React.useState(false);
  const [previewLoading, setPreviewLoading] = React.useState(false);
  const [previewError, setPreviewError] = React.useState<string | null>(null);
  const [previewModel, setPreviewModel] = React.useState<JobCandidatePreviewModel | null>(null);
  const [duplicatePublishState, setDuplicatePublishState] = React.useState<{
    job: WorkspaceJobListItem;
    duplicates: DuplicateActiveJobSummary[];
  } | null>(null);
  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const jobsList = React.useMemo(
    () =>
      initialJobs.map((item) => {
        const override = statusOverrides[item.id];
        if (!override) {
          return item;
        }
        return {
          ...item,
          status: override.status,
          pausedByEmployer: override.pausedByEmployer,
          moderationReason:
            override.moderationReason !== undefined
              ? override.moderationReason
              : item.moderationReason,
        };
      }),
    [initialJobs, statusOverrides]
  );

  const tabCounts = React.useMemo(() => {
    const counts: Record<StatusTabKey, number> = {
      all: jobsList.length,
      published: 0,
      pending_moderation: 0,
      draft: 0,
      paused: 0,
      closed: 0,
    };
    for (const job of jobsList) {
      if (job.status === "published") counts.published += 1;
      else if (job.status === "pending_moderation") counts.pending_moderation += 1;
      else if (job.status === "draft") counts.draft += 1;
      else if (job.status === "paused") counts.paused += 1;
      else if (CLOSED_STATUSES.has(job.status)) counts.closed += 1;
    }
    return counts;
  }, [jobsList]);

  const visibleJobs = React.useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return jobsList.filter((job) => {
      if (!matchesTab(job.status, activeTab)) {
        return false;
      }
      if (query && !job.title.toLowerCase().includes(query)) {
        return false;
      }
      return true;
    });
  }, [jobsList, activeTab, searchQuery]);

  const activeProgress = computeQuotaProgress(quota.activeJobsUsed, quota.activeJobsLimit);
  const monthlyProgress = computeQuotaProgress(
    quota.monthlyPublishesUsed,
    quota.monthlyPublishesCap
  );

  const updateJobStatusLocal = (
    jobId: string,
    nextStatus: JobStatus,
    pausedByEmployer: boolean,
    moderationReason?: string | null
  ) => {
    setStatusOverrides((prev) => ({
      ...prev,
      [jobId]: {
        status: nextStatus,
        pausedByEmployer,
        moderationReason,
      },
    }));
  };

  const handleOpenPreview = async (job: WorkspaceJobListItem) => {
    setPreviewOpen(true);
    setPreviewLoading(true);
    setPreviewError(null);
    setPreviewModel(null);

    try {
      const res = await getWorkspaceJobPreviewAction({ orgSlug, jobId: job.id });
      if (!res.ok) {
        setPreviewError(res.error || t("jobQuality.previewLoadError"));
        return;
      }
      const { job: detail, organization, mustHaveSkills, niceToHaveSkills } = res.preview;
      setPreviewModel({
        title: detail.title,
        level: detail.level,
        workingForm: detail.workingForm,
        citySlug: detail.citySlug,
        address: detail.address,
        headcount: detail.headcount,
        salaryCurrency: detail.salaryCurrency,
        salaryType: detail.salaryType,
        salaryMin: detail.salaryMin,
        salaryMax: detail.salaryMax,
        isNegotiable: detail.isNegotiable,
        descriptionHtml: detail.descriptionHtml,
        benefits: detail.benefits,
        mustHaveSkillNames: mustHaveSkills.map((s) => s.name),
        niceToHaveSkillNames: niceToHaveSkills.map((s) => s.name),
        screeningQuestions: detail.screeningQuestions.map((q) => ({
          questionText: q.questionText,
          answerType: q.answerType,
          options: q.options,
          isRequired: q.isRequired,
          isKnockout: q.isKnockout,
        })),
        organization,
      });
    } catch {
      setPreviewError(t("jobQuality.previewLoadError"));
    } finally {
      setPreviewLoading(false);
    }
  };

  const executePublish = async (job: WorkspaceJobListItem) => {
    setFeedback(null);
    setPendingJobId(job.id);
    try {
      const res = await publishWorkspaceJobAction(orgSlug, job.id);
      if (!res.ok) {
        setFeedback({ type: "error", message: res.error });
        return;
      }
      updateJobStatusLocal(job.id, res.result.status, false, res.result.moderationReason);
      setFeedback({
        type: "success",
        message:
          res.result.status === "published"
            ? t("wsFull.jobsTable.publishedSuccess", { title: job.title })
            : t("wsFull.jobsTable.moderationQueuedSuccess", { title: job.title }),
      });
      router.refresh();
    } finally {
      setPendingJobId(null);
    }
  };

  const handlePublish = async (job: WorkspaceJobListItem) => {
    setFeedback(null);
    setPendingJobId(job.id);
    try {
      const dupRes = await checkDuplicateJobAction({
        orgSlug,
        title: job.title,
        citySlug: job.citySlug,
        excludeJobId: job.id,
      });
      if (dupRes.ok && dupRes.duplicates.length > 0) {
        setDuplicatePublishState({ job, duplicates: dupRes.duplicates });
        return;
      }
    } finally {
      setPendingJobId(null);
    }
    await executePublish(job);
  };

  const handlePause = async (job: WorkspaceJobListItem) => {
    setFeedback(null);
    setPendingJobId(job.id);
    try {
      const res = await pauseWorkspaceJobAction(orgSlug, job.id);
      if (!res.ok) {
        setFeedback({ type: "error", message: res.error });
        return;
      }
      updateJobStatusLocal(job.id, res.result.status, res.result.pausedByEmployer);
      setFeedback({
        type: "success",
        message: t("wsFull.jobsTable.pausedSuccess", { title: job.title }),
      });
      router.refresh();
    } finally {
      setPendingJobId(null);
    }
  };

  const handleResume = async (job: WorkspaceJobListItem) => {
    setFeedback(null);
    setPendingJobId(job.id);
    try {
      const res = await resumeWorkspaceJobAction(orgSlug, job.id);
      if (!res.ok) {
        setFeedback({ type: "error", message: res.error });
        return;
      }
      updateJobStatusLocal(job.id, res.result.status, res.result.pausedByEmployer);
      const extendedDays = res.result.deadlineExtendedDays ?? 0;
      if (extendedDays > 0 && res.result.deadlineAt) {
        const deadlineDate =
          res.result.deadlineAt instanceof Date
            ? res.result.deadlineAt
            : new Date(res.result.deadlineAt);
        const formattedDeadline = new Intl.DateTimeFormat(intlLocale, {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
        }).format(deadlineDate);
        setFeedback({
          type: "success",
          message: t("jobQuality.resumeExtendedToast", {
            days: extendedDays,
            deadline: formattedDeadline,
          }),
        });
      } else {
        setFeedback({ type: "success", message: t("jobQuality.resumeSuccessToast") });
      }
      router.refresh();
    } finally {
      setPendingJobId(null);
    }
  };

  const handleClose = async (job: WorkspaceJobListItem) => {
    setFeedback(null);
    setPendingJobId(job.id);
    try {
      const res = await closeWorkspaceJobAction(orgSlug, job.id);
      if (!res.ok) {
        setFeedback({ type: "error", message: res.error });
        return;
      }
      updateJobStatusLocal(job.id, res.result.status, res.result.pausedByEmployer);
      setFeedback({
        type: "success",
        message: t("wsFull.jobsTable.closedSuccess", { title: job.title }),
      });
      router.refresh();
    } finally {
      setPendingJobId(null);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <Card>
        <CardContent className="flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <Briefcase
                className="h-4 w-4 text-[var(--accent-primary)]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{t("jobs.quotaTitle")}</span>
            </div>
            <p className="text-sm font-semibold text-[var(--text-primary)] tabular-nums">
              {t("wsFull.jobsTable.quotaSummary", {
                activeUsed: quota.activeJobsUsed,
                activeLimit: quota.activeJobsLimit,
                monthlyUsed: quota.monthlyPublishesUsed,
                monthlyCap: quota.monthlyPublishesCap,
              })}
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>{t("wsFull.jobsTable.activeJobsLabel")}</span>
                <span className="tabular-nums">
                  {quota.activeJobsUsed}/{quota.activeJobsLimit}
                </span>
              </div>
              <div
                role="progressbar"
                aria-label={t("wsFull.jobsTable.activeJobsAria")}
                aria-valuenow={activeProgress.ariaNow}
                aria-valuemin={0}
                aria-valuemax={activeProgress.ariaMax}
                className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]"
              >
                <div
                  className={cn(
                    "h-full rounded-full transition-colors duration-200",
                    activeProgress.isExceeded
                      ? "bg-[var(--status-danger)]"
                      : activeProgress.pct >= 100
                        ? "bg-[var(--status-warning)]"
                        : "bg-[var(--accent-primary)]"
                  )}
                  style={{ width: `${activeProgress.pct}%` }}
                />
              </div>
              {activeProgress.isExceeded ? (
                <p className="text-xs font-medium text-[var(--status-danger-text)]">
                  {t("workspace.quotaExceededNotice")}
                </p>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span className="inline-flex items-center gap-1">
                  <CalendarClock className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  {t("wsFull.jobsTable.monthlyPublishesLabel")}
                </span>
                <span className="tabular-nums">
                  {quota.monthlyPublishesUsed}/{quota.monthlyPublishesCap}
                </span>
              </div>
              <div
                role="progressbar"
                aria-label={t("wsFull.jobsTable.monthlyPublishesAria")}
                aria-valuenow={monthlyProgress.ariaNow}
                aria-valuemin={0}
                aria-valuemax={monthlyProgress.ariaMax}
                className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]"
              >
                <div
                  className={cn(
                    "h-full rounded-full transition-colors duration-200",
                    monthlyProgress.isExceeded
                      ? "bg-[var(--status-danger)]"
                      : monthlyProgress.pct >= 100
                        ? "bg-[var(--status-warning)]"
                        : "bg-[var(--accent-primary)]"
                  )}
                  style={{ width: `${monthlyProgress.pct}%` }}
                />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {feedback ? (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={cn(
            "flex items-start gap-2.5 rounded-xl border p-3.5 text-sm",
            feedback.type === "error"
              ? "border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] text-[var(--status-danger-text)]"
              : "border-[var(--status-success)]/30 bg-[var(--status-success-soft)] text-[var(--status-success-text)]"
          )}
        >
          {feedback.type === "error" ? (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          )}
          <span>{feedback.message}</span>
        </div>
      ) : null}

      <div className="flex flex-col gap-3 border-b border-[var(--border-default)] pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label={t("wsFull.jobsTable.statusTablistAria")}
          className="flex flex-wrap items-center gap-1.5"
        >
          {STATUS_TABS.map((tab) => {
            const isSelected = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setActiveTab(tab.key)}
                className={cn(
                  "inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors duration-150",
                  isSelected
                    ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                    : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                )}
              >
                <span>{t(tab.labelKey)}</span>
                <span className="rounded-full bg-[var(--bg-surface)] px-1.5 py-0.5 text-xs tabular-nums text-[var(--text-primary)]">
                  {tabCounts[tab.key]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <Input
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder={t("wsFull.jobsTable.searchPlaceholder")}
            aria-label={t("wsFull.jobsTable.searchAria")}
            className="h-9 pl-9 text-sm"
          />
        </div>
      </div>

      {visibleJobs.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-2 py-12 text-center">
            <Briefcase className="h-8 w-8 text-[var(--text-muted)]" strokeWidth={1.5} aria-hidden="true" />
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              {searchQuery.trim()
                ? t("wsFull.jobsTable.emptySearchTitle")
                : t("wsFull.jobsTable.emptyTabTitle")}
            </p>
            <p className="max-w-md text-xs text-[var(--text-muted)]">
              {searchQuery.trim()
                ? t("wsFull.jobsTable.emptySearchHint")
                : canWrite
                  ? t("wsFull.jobsTable.emptyWriteHint")
                  : t("wsFull.jobsTable.emptyReadOnlyHint")}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-label={t("wsFull.jobsTable.tableRegionAria")}
          className="overflow-x-auto md:rounded-xl md:border md:border-[var(--border-default)] md:bg-[var(--bg-surface)]"
        >
          <table className="block w-full border-collapse text-left text-sm md:table md:min-w-[720px]">
            <thead className="hidden md:table-header-group">
              <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs font-semibold text-[var(--text-muted)]">
                <th scope="col" className="px-4 py-3">{t("workspaceUi.colJobTitle")}</th>
                <th scope="col" className="px-4 py-3">{t("workspaceUi.colStatus")}</th>
                <th scope="col" className="px-4 py-3">{t("workspaceUi.colSalary")}</th>
                <th scope="col" className="px-4 py-3">{t("jobAnalytics.colViews")}</th>
                <th scope="col" className="px-4 py-3">{t("workspaceUi.colApplicantsHired")}</th>
                {canWrite ? (
                  <th scope="col" className="px-4 py-3 text-right">{t("workspaceUi.colActions")}</th>
                ) : null}
              </tr>
            </thead>
            <tbody className="flex flex-col gap-3 md:table-row-group md:divide-y md:divide-[var(--border-default)]">
              {visibleJobs.map((job) => {
                const salary = formatSalaryDisplay(
                  {
                    salaryCurrency: job.salaryCurrency,
                    salaryType: job.salaryType,
                    salaryMin: job.salaryMin,
                    salaryMax: job.salaryMax,
                    isNegotiable: job.isNegotiable,
                  },
                  locale
                );
                const isBusy = pendingJobId === job.id;
                const isAdminHidden = job.status === "paused" && !job.pausedByEmployer;
                const isClosedReadOnly = CLOSED_READ_ONLY_STATUSES.has(job.status);
                const canPublish = job.status === "draft" || job.status === "rejected_moderation";
                const canResubmitAfterHide = isAdminHidden;
                const canPause = job.status === "published";
                const canResume = job.status === "paused" && job.pausedByEmployer;
                const canClose =
                  job.status === "published" ||
                  job.status === "paused" ||
                  job.status === "pending_moderation";
                const canPreviewDraft =
                  job.status === "draft" || job.status === "pending_moderation";
                const conversionRateText =
                  job.viewsCount > 0
                    ? t("jobAnalytics.conversionRateValue", {
                        rate: ((job.applicationsCount / job.viewsCount) * 100).toFixed(1),
                      })
                    : t("jobAnalytics.conversionNoData");

                return (
                  <tr
                    key={job.id}
                    data-testid={`workspace-job-row-${job.id}`}
                    className="block rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-crisp)] transition-colors duration-150 md:table-row md:rounded-none md:border-0 md:bg-transparent md:p-0 md:shadow-none md:hover:bg-[var(--bg-subtle)]/40"
                  >
                    <td className="block md:table-cell md:px-4 md:py-3.5 md:align-top">
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-[var(--text-primary)]">
                            {job.title}
                          </span>
                          {job.roleEditLocked ? (
                            <span
                              title={t("jobs.roleLockNotice")}
                              className="inline-flex items-center text-[var(--status-warning)]"
                            >
                              <Lock className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                              <span className="sr-only">{t("wsFull.jobsTable.roleLockedSrOnly")}</span>
                            </span>
                          ) : null}
                          {job.status === "published" ? (
                            <Link
                              href={`/jobs/${job.slug}`}
                              className="inline-flex items-center text-xs text-[var(--accent-primary)] hover:underline"
                              aria-label={t("wsFull.jobsTable.viewPublicJobAria", {
                                title: job.title,
                              })}
                            >
                              <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            </Link>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                          <span>{t(LEVEL_LABEL_KEYS[job.level])}</span>
                          <span>·</span>
                          <span>{t(WORKING_FORM_LABEL_KEYS[job.workingForm])}</span>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                            {formatCityLabel(job.citySlug, locale)}
                          </span>
                        </div>
                        {isAdminHidden ? (
                          <p className="mt-0.5 text-xs font-medium text-[var(--status-warning-text)]">
                            {t("jobs.adminHiddenNotice")}
                          </p>
                        ) : null}
                        {job.moderationReason ? (
                          <p className="mt-0.5 text-xs text-[var(--status-warning-text)]">
                            {t("wsFull.jobsTable.moderationNote", {
                              reason: job.moderationReason,
                            })}
                          </p>
                        ) : null}
                      </div>
                    </td>

                    <td className="mt-2.5 flex items-center justify-between gap-2 md:mt-0 md:table-cell md:px-4 md:py-3.5 md:align-top">
                      <span className="text-xs font-medium text-[var(--text-muted)] md:hidden">
                        {t("wsFull.jobsTable.mobileStatusLabel")}
                      </span>
                      <Badge
                        variant={isAdminHidden ? "warning" : STATUS_BADGE_VARIANT[job.status]}
                        className="whitespace-nowrap"
                      >
                        {isAdminHidden ? t("jobs.adminHiddenBadge") : t(STATUS_LABEL_KEYS[job.status])}
                      </Badge>
                    </td>

                    <td className="mt-2 flex items-baseline justify-between gap-2 md:mt-0 md:table-cell md:px-4 md:py-3.5 md:align-top">
                      <span className="text-xs font-medium text-[var(--text-muted)] md:hidden">
                        {t("wsFull.jobsTable.mobileSalaryLabel")}
                      </span>
                      <div className="text-right md:text-left">
                        <div className="text-sm font-medium text-[var(--text-primary)] tabular-nums">
                          {salary.primaryText}
                        </div>
                        {salary.typeLabel ? (
                          <div className="text-xs text-[var(--text-muted)]">{salary.typeLabel}</div>
                        ) : null}
                      </div>
                    </td>

                    <td className="mt-2 flex items-baseline justify-between gap-2 md:mt-0 md:table-cell md:px-4 md:py-3.5 md:align-top">
                      <span className="text-xs font-medium text-[var(--text-muted)] md:hidden">
                        {t("jobAnalytics.colViews")}
                      </span>
                      <div className="flex flex-col items-end gap-1 md:items-start">
                        <div className="text-sm font-medium text-[var(--text-primary)] tabular-nums">
                          {t("jobAnalytics.viewsCountShort", {
                            count: numberFormatter.format(job.viewsCount),
                          })}
                        </div>
                        <div className="text-xs text-[var(--text-muted)] tabular-nums">
                          {t("jobAnalytics.colConversion")}: {conversionRateText}
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setAnalyticsTarget({ id: job.id, title: job.title })}
                          aria-label={t("jobAnalytics.openAnalyticsAria", { title: job.title })}
                          className="h-7 px-2 text-xs text-[var(--accent-sky)] hover:bg-[var(--accent-sky-soft)]"
                        >
                          <BarChart3 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          <span>{t("jobAnalytics.openAnalyticsButton")}</span>
                        </Button>
                      </div>
                    </td>

                    <td className="mt-2.5 block md:mt-0 md:table-cell md:px-4 md:py-3.5 md:align-top">
                      <div className="flex items-center justify-between gap-2 md:block">
                        <div className="text-sm text-[var(--text-primary)] tabular-nums">
                          {t("wsFull.common.applicantsCount", { count: job.applicationsCount })}
                        </div>
                        <div className="text-xs text-[var(--text-muted)] tabular-nums">
                          {t("wsFull.common.hiredRatio", {
                            hired: job.hiredCount,
                            headcount: job.headcount,
                          })}
                        </div>
                      </div>
                      <Link
                        href={`/workspace/${orgSlug}/jobs/${job.id}/ats`}
                        className={cn(
                          buttonVariants({ variant: "default", size: "sm" }),
                          "mt-2.5 min-h-[38px] w-full justify-center text-xs md:mt-2 md:min-h-0 md:h-7 md:w-auto md:border md:border-[var(--border-strong)] md:bg-[var(--bg-surface)] md:px-2.5 md:text-[var(--text-primary)] md:shadow-none md:hover:bg-[var(--bg-subtle)]"
                        )}
                      >
                        <Users className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        <span>{t("ats.openAtsAction")}</span>
                      </Link>
                    </td>

                    {canWrite ? (
                      <td className="mt-3 block border-t border-[var(--border-default)] pt-3 md:mt-0 md:table-cell md:border-0 md:px-4 md:py-3.5 md:align-top md:text-right">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          {canPreviewDraft ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isBusy}
                              onClick={() => void handleOpenPreview(job)}
                            >
                              <Eye className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                              <span>{t("jobQuality.previewAction")}</span>
                            </Button>
                          ) : null}

                          {!isClosedReadOnly ? (
                            <Link
                              href={`/workspace/${orgSlug}/jobs/${job.id}/edit`}
                              className={buttonVariants({ variant: "outline", size: "sm" })}
                            >
                              <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                              <span>{t("wsFull.common.edit")}</span>
                            </Link>
                          ) : null}

                          {canPublish ? (
                            <Button
                              size="sm"
                              disabled={isBusy}
                              onClick={() => void handlePublish(job)}
                            >
                              <Send className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                              <span>{t("jobs.publishJob")}</span>
                            </Button>
                          ) : null}

                          {canResubmitAfterHide ? (
                            <Button
                              size="sm"
                              disabled={isBusy}
                              onClick={() => void handlePublish(job)}
                            >
                              <Send className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                              <span>{t("jobs.resubmitJob")}</span>
                            </Button>
                          ) : null}

                          {canPause ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={isBusy}
                              onClick={() => void handlePause(job)}
                            >
                              <Pause className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                              <span>{t("jobs.pauseJob")}</span>
                            </Button>
                          ) : null}

                          {canResume ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={isBusy}
                              onClick={() => void handleResume(job)}
                            >
                              <Play className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                              <span>{t("jobs.resumeJob")}</span>
                            </Button>
                          ) : null}

                          {canClose ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={isBusy}
                              onClick={() => setJobPendingClose(job)}
                              className="text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)] hover:text-[var(--status-danger-text)]"
                            >
                              <XCircle className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                              <span>{t("jobs.closeJob")}</span>
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Dialog
        open={Boolean(jobPendingClose)}
        onOpenChange={(open) => {
          if (!open && pendingJobId === null) {
            setJobPendingClose(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("wsFull.jobsTable.closeDialogTitle")}</DialogTitle>
            <DialogDescription>
              {t("wsFull.jobsTable.closeDialogDescPrefix")}{" "}
              <span className="font-semibold text-[var(--text-primary)]">
                {jobPendingClose?.title}
              </span>{" "}
              {t("wsFull.jobsTable.closeDialogDescSuffix")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              autoFocus
              disabled={pendingJobId !== null}
              onClick={() => setJobPendingClose(null)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={pendingJobId !== null || !jobPendingClose}
              onClick={async () => {
                if (!jobPendingClose) return;
                const target = jobPendingClose;
                await handleClose(target);
                setJobPendingClose(null);
              }}
            >
              {t("wsFull.jobsTable.confirmCloseButton")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(duplicatePublishState)}
        onOpenChange={(open) => {
          if (!open && pendingJobId === null) {
            setDuplicatePublishState(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle
                className="h-4 w-4 text-[var(--status-warning)]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{t("jobQuality.duplicateDialogTitle")}</span>
            </DialogTitle>
            <DialogDescription>{t("jobQuality.duplicateDialogDescription")}</DialogDescription>
          </DialogHeader>

          {duplicatePublishState ? (
            <div className="flex flex-col gap-2 py-2">
              <p className="text-xs font-semibold text-[var(--text-secondary)]">
                {t("jobQuality.duplicateDialogListLabel")}
              </p>
              <ul className="flex flex-col gap-1.5">
                {duplicatePublishState.duplicates.map((dup) => (
                  <li
                    key={dup.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 px-3 py-2 text-xs"
                  >
                    <span className="truncate font-medium text-[var(--text-primary)]">
                      {dup.title}
                    </span>
                    <Badge
                      variant={dup.status === "published" ? "success" : "warning"}
                      className="shrink-0"
                    >
                      {dup.status === "published"
                        ? t("jobQuality.duplicateStatusPublished")
                        : t("jobQuality.duplicateStatusPending")}
                    </Badge>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              autoFocus
              disabled={pendingJobId !== null}
              onClick={() => setDuplicatePublishState(null)}
            >
              {t("jobQuality.duplicateBackButton")}
            </Button>
            <Button
              type="button"
              disabled={pendingJobId !== null || !duplicatePublishState}
              onClick={async () => {
                if (!duplicatePublishState) return;
                const target = duplicatePublishState.job;
                setDuplicatePublishState(null);
                await executePublish(target);
              }}
            >
              {t("jobQuality.duplicateProceedButton")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <JobAnalyticsSheet
        open={Boolean(analyticsTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setAnalyticsTarget(null);
          }
        }}
        orgSlug={orgSlug}
        jobId={analyticsTarget?.id ?? null}
        jobTitle={analyticsTarget?.title ?? null}
      />

      <JobCandidatePreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        preview={previewModel}
        loading={previewLoading}
        errorMessage={previewError}
      />
    </div>
  );
}
