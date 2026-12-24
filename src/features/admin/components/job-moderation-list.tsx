"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Briefcase,
  CheckCircle2,
  PauseCircle,
  RotateCcw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  adminHideJobAction,
  adminRestoreJobAction,
  approveJobModerationAction,
  rejectJobModerationAction,
  type AdminActionResult,
} from "@/features/admin/actions";
import { rescanJobScamAction } from "@/features/admin/ai-moderation-actions";
import {
  AdminFeedbackBanner,
  AdminQueueFilterBar,
  AdminQueuePagination,
  AdminQueueTableRegion,
  AdminQueueTargetBanner,
  isInteractiveRowTarget,
  type AdminQueueTableHeader,
} from "@/features/admin/components/admin-queue-primitives";
import {
  getJdQualityBadgeVariant,
  getJobVisibilityBadge,
  JobDetailDrawer,
  type JobReasonDraft,
  type JobReasonMode,
  type JobRowFeedback,
} from "@/features/admin/components/job-detail-drawer";
import type { AdminJobListItem, AdminJobScamSummary } from "@/features/admin/queries";
import type { JobStatusFilter } from "@/features/admin/schemas";
import { formatSalaryDisplay } from "@/features/salary/calculator-2026";
import { formatVnDate } from "@/lib/datetime";
import { useI18n } from "@/components/i18n/locale-provider";
import type { Translator } from "@/lib/i18n";
import { formatCityLabel } from "@/lib/locations";
import { cn } from "@/lib/utils";

export interface JobModerationListProps {
  jobs: AdminJobListItem[];
  activeStatus: NonNullable<JobStatusFilter>;
  pendingCount: number;
  query?: string;
  targetId?: string | null;
  total?: number;
  page?: number;
  pageSize?: number;
}

function getCompactScamBadgeInfo(
  assessment: AdminJobScamSummary | null,
  t: Translator
): {
  variant: "danger" | "warning" | "success" | "outline";
  label: string;
} {
  switch (assessment?.riskLevel) {
    case "high":
      return { variant: "danger", label: t("adminUi.riskHigh") };
    case "medium":
      return { variant: "warning", label: t("adminUi.riskMedium") };
    case "low":
      return { variant: "success", label: t("adminUi.riskSafe") };
    default:
      return { variant: "outline", label: t("adminUi.riskUnscanned") };
  }
}

function canQuickApproveJob(
  job: AdminJobListItem,
  effectiveScamAssessment: AdminJobScamSummary | null,
): boolean {
  return (
    job.status === "pending_moderation" &&
    effectiveScamAssessment?.riskLevel === "low" &&
    !effectiveScamAssessment.deterministicOverride &&
    !job.moderationReason
  );
}

function buildJobsHref(params: {
  status: NonNullable<JobStatusFilter>;
  query?: string;
  page?: number;
}): string {
  const qs = new URLSearchParams();
  qs.set("status", params.status);
  if (params.query?.trim()) {
    qs.set("q", params.query.trim());
  }
  if (params.page && params.page > 1) {
    qs.set("page", String(params.page));
  }
  return `/admin/jobs?${qs.toString()}`;
}

export function JobModerationList({
  jobs,
  activeStatus,
  pendingCount,
  query = "",
  targetId = null,
  total,
  page = 1,
  pageSize = 20,
}: JobModerationListProps) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const jobFilterTabs = React.useMemo<
    ReadonlyArray<{ value: NonNullable<JobStatusFilter>; label: string }>
  >(
    () => [
      { value: "pending_moderation", label: t("adminUi.statusPending") },
      { value: "published", label: t("adminUi.statusPublished") },
      { value: "paused", label: t("adminUi.statusPaused") },
      { value: "rejected_moderation", label: t("adminUi.statusRejectedModeration") },
      { value: "all", label: t("adminUi.statusAll") },
    ],
    [t]
  );
  const jobTableHeaders = React.useMemo<ReadonlyArray<AdminQueueTableHeader>>(
    () => [
      { key: "job", label: t("adminUi.jobColTitle") },
      { key: "compensation", label: t("adminUi.jobColCompensation") },
      { key: "status", label: t("adminUi.jobColStatus") },
      { key: "safety", label: t("adminUi.jobColSafety") },
      { key: "actions", label: t("adminUi.colActions"), align: "right" },
    ],
    [t]
  );
  const [searchInput, setSearchInput] = React.useState(query);
  const [busyJobId, setBusyJobId] = React.useState<string | null>(null);
  const [rescanningJobId, setRescanningJobId] = React.useState<string | null>(null);
  const [scamOverrideByJobId, setScamOverrideByJobId] = React.useState<
    Record<string, AdminJobScamSummary>
  >({});
  const [reasonDraft, setReasonDraft] = React.useState<JobReasonDraft | null>(null);
  const [feedbackByJob, setFeedbackByJob] = React.useState<Record<string, JobRowFeedback>>({});
  const initialMatchedTargetId =
    targetId && jobs.some((item) => item.id === targetId) ? targetId : null;
  const [selectedJobId, setSelectedJobId] = React.useState<string | null>(initialMatchedTargetId);
  const [completedSnapshot, setCompletedSnapshot] = React.useState<AdminJobListItem | null>(null);
  const autoOpenedTargetIdRef = React.useRef<string | null>(initialMatchedTargetId);

  const effectiveTotal = total ?? jobs.length;
  const totalPages = Math.max(1, Math.ceil(effectiveTotal / pageSize));

  React.useEffect(() => {
    if (!targetId || autoOpenedTargetIdRef.current === targetId) {
      return;
    }
    const matched = jobs.find((item) => item.id === targetId);
    if (!matched) {
      return;
    }
    let cancelled = false;
    autoOpenedTargetIdRef.current = targetId;
    queueMicrotask(() => {
      if (!cancelled) {
        setSelectedJobId(matched.id);
        setCompletedSnapshot(null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [jobs, targetId]);

  const liveSelectedJob = selectedJobId
    ? (jobs.find((item) => item.id === selectedJobId) ?? null)
    : null;
  const activeDrawerJob =
    liveSelectedJob ??
    (selectedJobId && completedSnapshot?.id === selectedJobId ? completedSnapshot : null);
  const isDrawerItemRemovedFromQueue = Boolean(
    selectedJobId && !liveSelectedJob && completedSnapshot?.id === selectedJobId,
  );
  const selectedIndex = selectedJobId ? jobs.findIndex((item) => item.id === selectedJobId) : -1;

  function handleOpenDrawer(jobId: string) {
    setSelectedJobId(jobId);
    setCompletedSnapshot(null);
    setReasonDraft((prev) => (prev?.jobId === jobId ? prev : null));
  }

  function handleCloseDrawer() {
    setSelectedJobId(null);
    setCompletedSnapshot(null);
    setReasonDraft(null);
  }

  function handleSearchSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    router.push(buildJobsHref({ status: activeStatus, query: searchInput, page: 1 }));
  }

  function handleResetSearch() {
    setSearchInput("");
    router.push(buildJobsHref({ status: activeStatus, page: 1 }));
  }

  async function executeAction(
    job: AdminJobListItem,
    runner: () => Promise<AdminActionResult>,
    successMessage: string,
  ) {
    setBusyJobId(job.id);
    try {
      const result = await runner();
      if (!result.ok) {
        setFeedbackByJob((prev) => ({
          ...prev,
          [job.id]: { type: "error", message: result.error },
        }));
        return;
      }

      if (selectedJobId === job.id) {
        setCompletedSnapshot({
          ...job,
          scamAssessment: scamOverrideByJobId[job.id] ?? job.scamAssessment,
        });
      }
      setReasonDraft((prev) => (prev?.jobId === job.id ? null : prev));
      setFeedbackByJob((prev) => ({
        ...prev,
        [job.id]: { type: "success", message: successMessage },
      }));
      router.refresh();
    } finally {
      setBusyJobId(null);
    }
  }

  function handleApproveJob(job: AdminJobListItem) {
    void executeAction(
      job,
      () => approveJobModerationAction({ jobId: job.id }),
      t("adminFull.job.approveSuccess"),
    );
  }

  function handleRestoreJob(job: AdminJobListItem) {
    void executeAction(
      job,
      () => adminRestoreJobAction({ jobId: job.id }),
      t("adminFull.job.restoreSuccess"),
    );
  }

  function handleOpenReasonForm(jobId: string, mode: JobReasonMode) {
    setReasonDraft({ jobId, mode, value: "", error: null });
  }

  async function handleRescanJobAi(jobId: string) {
    setRescanningJobId(jobId);
    try {
      const result = await rescanJobScamAction({ jobId });
      if (!result.ok) {
        setFeedbackByJob((prev) => ({
          ...prev,
          [jobId]: { type: "error", message: result.error },
        }));
        return;
      }

      setScamOverrideByJobId((prev) => ({
        ...prev,
        [jobId]: result.data,
      }));
      setCompletedSnapshot((prev) =>
        prev && prev.id === jobId ? { ...prev, scamAssessment: result.data } : prev,
      );
      setFeedbackByJob((prev) => ({
        ...prev,
        [jobId]: {
          type: "success",
          message: t("adminFull.job.rescanSuccess"),
        },
      }));
      router.refresh();
    } finally {
      setRescanningJobId(null);
    }
  }

  async function handleConfirmReason() {
    if (!reasonDraft) {
      return;
    }
    const trimmed = reasonDraft.value.trim();
    if (trimmed.length < 3) {
      setReasonDraft({
        ...reasonDraft,
        error: t("adminFull.common.reasonMin3"),
      });
      return;
    }

    const targetJob =
      jobs.find((item) => item.id === reasonDraft.jobId) ??
      (completedSnapshot?.id === reasonDraft.jobId ? completedSnapshot : null);
    if (!targetJob) {
      return;
    }

    if (reasonDraft.mode === "reject") {
      await executeAction(
        targetJob,
        () => rejectJobModerationAction({ jobId: reasonDraft.jobId, reason: trimmed }),
        t("adminFull.job.rejectSuccess"),
      );
      return;
    }

    await executeAction(
      targetJob,
      () => adminHideJobAction({ jobId: reasonDraft.jobId, reason: trimmed }),
      t("adminFull.job.hideSuccess"),
    );
  }

  function renderRowActions(
    job: AdminJobListItem,
    effectiveScamAssessment: AdminJobScamSummary | null,
    isBusy: boolean,
  ) {
    if (canQuickApproveJob(job, effectiveScamAssessment)) {
      return (
        <>
          <Button type="button" size="sm" disabled={isBusy} onClick={() => handleApproveJob(job)}>
            <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("moderation.approve")}</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => handleOpenDrawer(job.id)}
          >
            <span>{t("adminOps.inspectAction")}</span>
          </Button>
        </>
      );
    }

    if (job.status === "pending_moderation") {
      return (
        <Button type="button" size="sm" variant="outline" onClick={() => handleOpenDrawer(job.id)}>
          <span>{t("adminOps.reviewAndActAction")}</span>
        </Button>
      );
    }

    if (job.status === "paused" && !job.pausedByEmployer) {
      return (
        <>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isBusy}
            onClick={() => handleRestoreJob(job)}
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("moderation.restoreJob")}</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => handleOpenDrawer(job.id)}
          >
            <span>{t("adminOps.inspectAction")}</span>
          </Button>
        </>
      );
    }

    return (
      <Button type="button" size="sm" variant="outline" onClick={() => handleOpenDrawer(job.id)}>
        <span>{t("adminOps.inspectAction")}</span>
      </Button>
    );
  }

  function renderSafetyQualityCell(
    job: AdminJobListItem,
    effectiveScamAssessment: AdminJobScamSummary | null,
  ) {
    const compactScam = getCompactScamBadgeInfo(effectiveScamAssessment, t);
    return (
      <div className="flex flex-col gap-1.5">
        <div
          className="flex flex-wrap items-center gap-1"
          aria-label={t("adminFull.job.scamSectionAria")}
        >
          <Badge variant={compactScam.variant} className="text-[11px]">
            {compactScam.label}
          </Badge>
          {effectiveScamAssessment?.deterministicOverride ? (
            <Badge variant="danger" className="text-[11px]">
              {t("adminFull.job.keywordBadge")}
            </Badge>
          ) : null}
        </div>
        {job.jdQuality ? (
          <div
            className="flex flex-wrap items-center gap-1"
            aria-label={t("adminAi.jdQualityReferenceLabel")}
          >
            <Badge
              variant={getJdQualityBadgeVariant(job.jdQuality.grade)}
              className="text-[11px] tabular-nums"
            >
              {t("adminFull.job.jdGradeCompact", {
                grade: job.jdQuality.grade,
                score: job.jdQuality.qualityScore,
              })}
            </Badge>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5 overflow-x-clip">
      <AdminQueueFilterBar
        tabs={
          <nav
            aria-label={t("adminFull.job.statusFilterAria")}
            className="flex flex-wrap items-center gap-2"
          >
            {jobFilterTabs.map((tab) => {
              const isActive = activeStatus === tab.value;
              return (
                <Link
                  key={tab.value}
                  href={buildJobsHref({ status: tab.value, query })}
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
          <form onSubmit={handleSearchSubmit} className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1 sm:w-64 sm:flex-none">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <Input
                type="search"
                aria-label={t("adminOps.searchJobsPlaceholder")}
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder={t("adminOps.searchJobsPlaceholder")}
                className="h-9 pl-9"
              />
            </div>
            <Button type="submit" size="sm">
              <span>{t("adminFull.common.search")}</span>
            </Button>
            {query ? (
              <Button type="button" size="sm" variant="ghost" onClick={handleResetSearch}>
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("adminFull.common.reset")}</span>
              </Button>
            ) : null}
          </form>
        }
        summary={t("adminOps.paginationSummary", {
          page,
          totalPages,
          total: effectiveTotal,
        })}
      />

      {targetId ? (
        <AdminQueueTargetBanner
          targetId={targetId}
          clearHref={buildJobsHref({ status: activeStatus, query })}
        />
      ) : null}

      {jobs.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-2 py-12 text-center">
            <Briefcase
              className="h-8 w-8 text-[var(--text-muted)]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <p className="text-sm font-medium text-[var(--text-primary)]">
              {t("moderation.emptyQueue")}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              {t("adminFull.job.emptyHint")}
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          <AdminQueueTableRegion
            ariaLabel={t("adminFull.job.tableAria")}
            headers={jobTableHeaders}
          >
            {jobs.map((job) => {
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
              const effectiveScamAssessment = scamOverrideByJobId[job.id] ?? job.scamAssessment;
              const statusBadge = getJobVisibilityBadge(job, t);
              const isBusy = busyJobId === job.id;
              const feedback = feedbackByJob[job.id];
              const isTargeted = Boolean(targetId && job.id === targetId);
              const isSelected = selectedJobId === job.id;

              return (
                <tr
                  key={job.id}
                  data-queue-row=""
                  data-queue-item-id={job.id}
                  onClick={(event) => {
                    if (!isInteractiveRowTarget(event.target)) {
                      handleOpenDrawer(job.id);
                    }
                  }}
                  className={cn(
                    "cursor-pointer align-top transition-colors duration-150 hover:bg-[var(--bg-subtle)]/60",
                    isTargeted ? "bg-[var(--accent-coral-soft)]/35" : undefined,
                    isSelected ? "bg-[var(--accent-sky-soft)]/35" : undefined,
                  )}
                >
                  <td className="max-w-[300px] px-4 py-3">
                    <div className="flex flex-col gap-1">
                      <p className="line-clamp-1 font-semibold text-[var(--text-primary)]">
                        {job.title}
                      </p>
                      <div className="flex items-center gap-1 text-xs text-[var(--text-secondary)]">
                        <span className="truncate font-medium text-[var(--text-primary)]">
                          {job.organization.name}
                        </span>
                        {job.organization.verificationStatus === "verified" ? (
                          <ShieldCheck
                            className="h-3.5 w-3.5 shrink-0 text-[var(--accent-sky)]"
                            strokeWidth={1.75}
                            aria-label={t("verification.statuses.verified")}
                          />
                        ) : null}
                      </div>
                      <p className="line-clamp-1 text-xs text-[var(--text-muted)]">
                        {formatCityLabel(job.citySlug, locale)} · {t(`jobs.workingForms.${job.workingForm}`)}{" "}
                        · {t(`jobs.levels.${job.level}`)}
                      </p>
                      {feedback ? (
                        <AdminFeedbackBanner
                          type={feedback.type}
                          message={feedback.message}
                          className="mt-1"
                        />
                      ) : null}
                    </div>
                  </td>

                  <td className="whitespace-nowrap px-4 py-3">
                    <div className="flex flex-col gap-1">
                      <span className="text-xs font-semibold text-[var(--status-success-text)] tabular-nums">
                        {salary.primaryText}
                        {salary.typeLabel ? ` (${salary.typeLabel})` : ""}
                      </span>
                      <span className="text-xs text-[var(--text-secondary)] tabular-nums">
                        {t("adminFull.job.hiredColon", {
                          hired: job.hiredCount,
                          headcount: job.headcount,
                        })}
                      </span>
                      <span className="text-xs text-[var(--text-muted)] tabular-nums">
                        {t("adminFull.job.deadlineShort", {
                          date: formatVnDate(job.deadlineAt, t("adminFull.job.noDeadline")),
                        })}
                      </span>
                    </div>
                  </td>

                  <td className="px-4 py-3">
                    <div className="flex flex-col items-start gap-1.5">
                      <Badge variant={statusBadge.variant}>{statusBadge.label}</Badge>
                      {job.pausedByEmployer ? (
                        <Badge variant="warning" className="text-[11px]">
                          <PauseCircle className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                          <span>{t("adminFull.job.pausedByEmployer")}</span>
                        </Badge>
                      ) : null}
                    </div>
                  </td>

                  <td className="px-4 py-3">
                    {renderSafetyQualityCell(job, effectiveScamAssessment)}
                  </td>

                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      {renderRowActions(job, effectiveScamAssessment, isBusy)}
                    </div>
                  </td>
                </tr>
              );
            })}
          </AdminQueueTableRegion>

          <div className="flex flex-col gap-3 md:hidden">
            {jobs.map((job) => {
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
              const effectiveScamAssessment = scamOverrideByJobId[job.id] ?? job.scamAssessment;
              const statusBadge = getJobVisibilityBadge(job, t);
              const isBusy = busyJobId === job.id;
              const feedback = feedbackByJob[job.id];
              const isTargeted = Boolean(targetId && job.id === targetId);
              const isSelected = selectedJobId === job.id;

              return (
                <div
                  key={job.id}
                  data-queue-row=""
                  data-queue-item-id={job.id}
                  onClick={(event) => {
                    if (!isInteractiveRowTarget(event.target)) {
                      handleOpenDrawer(job.id);
                    }
                  }}
                  className={cn(
                    "flex cursor-pointer flex-col gap-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 transition-colors duration-150 hover:border-[var(--border-strong)]",
                    isTargeted ? "border-[var(--accent-coral)] ring-2 ring-[var(--accent-coral)]/20" : undefined,
                    isSelected ? "border-[var(--accent-sky)]" : undefined,
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 flex-1 line-clamp-2 text-sm font-semibold text-[var(--text-primary)]">
                      {job.title}
                    </p>
                    <Badge variant={statusBadge.variant} className="shrink-0">
                      {statusBadge.label}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-secondary)]">
                    <span className="inline-flex min-w-0 items-center gap-1 font-medium text-[var(--text-primary)]">
                      <span className="truncate">{job.organization.name}</span>
                      {job.organization.verificationStatus === "verified" ? (
                        <ShieldCheck
                          className="h-3.5 w-3.5 shrink-0 text-[var(--accent-sky)]"
                          strokeWidth={1.75}
                          aria-label={t("verification.statuses.verified")}
                        />
                      ) : null}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatCityLabel(job.citySlug, locale)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-[var(--status-success-text)] tabular-nums">
                      {salary.primaryText}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {job.hiredCount}/{job.headcount}
                    </span>
                    {job.pausedByEmployer ? (
                      <Badge variant="warning" className="text-[11px]">
                        <PauseCircle className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                        <span>{t("adminFull.job.pausedByEmployer")}</span>
                      </Badge>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    {renderSafetyQualityCell(job, effectiveScamAssessment)}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {renderRowActions(job, effectiveScamAssessment, isBusy)}
                    </div>
                  </div>

                  {feedback ? (
                    <AdminFeedbackBanner type={feedback.type} message={feedback.message} />
                  ) : null}
                </div>
              );
            })}
          </div>
        </>
      )}

      <AdminQueuePagination
        ariaLabel={t("adminFull.job.paginationAria")}
        page={page}
        totalPages={totalPages}
        total={effectiveTotal}
        prevHref={buildJobsHref({ status: activeStatus, query, page: Math.max(1, page - 1) })}
        nextHref={buildJobsHref({
          status: activeStatus,
          query,
          page: Math.min(totalPages, page + 1),
        })}
      />

      <JobDetailDrawer
        job={activeDrawerJob}
        effectiveScamAssessment={
          activeDrawerJob
            ? (scamOverrideByJobId[activeDrawerJob.id] ?? activeDrawerJob.scamAssessment)
            : null
        }
        isRemovedFromQueue={isDrawerItemRemovedFromQueue}
        currentIndex={selectedIndex}
        total={jobs.length}
        hasNextQueueItem={jobs.length > 0}
        isBusy={activeDrawerJob !== null && busyJobId === activeDrawerJob.id}
        isRescanning={activeDrawerJob !== null && rescanningJobId === activeDrawerJob.id}
        reasonDraft={reasonDraft}
        feedback={activeDrawerJob ? (feedbackByJob[activeDrawerJob.id] ?? null) : null}
        onClose={handleCloseDrawer}
        onPrev={() => {
          if (selectedIndex > 0) {
            handleOpenDrawer(jobs[selectedIndex - 1]!.id);
          }
        }}
        onNext={() => {
          if (selectedIndex >= 0 && selectedIndex < jobs.length - 1) {
            handleOpenDrawer(jobs[selectedIndex + 1]!.id);
          }
        }}
        onNextQueueItem={() => {
          if (jobs.length > 0) {
            handleOpenDrawer(jobs[0]!.id);
          }
        }}
        onApprove={handleApproveJob}
        onRestore={handleRestoreJob}
        onRescanAi={(jobId) => {
          void handleRescanJobAi(jobId);
        }}
        onOpenReasonForm={handleOpenReasonForm}
        onChangeReasonDraft={setReasonDraft}
        onConfirmReason={() => {
          void handleConfirmReason();
        }}
      />
    </div>
  );
}
