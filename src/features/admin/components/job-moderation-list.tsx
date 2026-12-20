"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  Bot,
  Briefcase,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  EyeOff,
  FileText,
  Info,
  Loader2,
  MapPin,
  PauseCircle,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  adminHideJobAction,
  adminRestoreJobAction,
  approveJobModerationAction,
  rejectJobModerationAction,
  type AdminActionResult,
} from "@/features/admin/actions";
import { rescanJobScamAction } from "@/features/admin/ai-moderation-actions";
import { AdminReasonAssistBar } from "@/features/admin/components/admin-reason-assist-bar";
import type { AdminJobListItem, AdminJobScamSummary } from "@/features/admin/queries";
import type { JdLintGrade } from "@/features/ai/jd-assistant";
import type { JobStatusFilter } from "@/features/admin/schemas";
import { formatSalaryDisplay } from "@/features/salary/calculator-2026";
import type { JobStatus, ScreeningAnswerType } from "@/db/schema";
import { formatVnDate } from "@/lib/datetime";
import { t } from "@/lib/i18n";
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

type JobReasonMode = "reject" | "hide";

interface JobReasonDraft {
  jobId: string;
  mode: JobReasonMode;
  value: string;
  error: string | null;
}

interface RowFeedback {
  type: "success" | "error";
  message: string;
}

const JOB_FILTER_TABS: ReadonlyArray<{
  value: NonNullable<JobStatusFilter>;
  label: string;
}> = [
  { value: "pending_moderation", label: "Chờ duyệt" },
  { value: "published", label: "Đang hiển thị" },
  { value: "paused", label: "Đang tạm dừng" },
  { value: "rejected_moderation", label: "Bị từ chối" },
  { value: "all", label: "Tất cả" },
];

const SCREENING_ANSWER_TYPE_LABELS: Record<ScreeningAnswerType, string> = {
  yes_no: "Có / Không",
  single_choice: "Chọn một đáp án",
  short_text: "Câu trả lời ngắn",
  number: "Số",
};

function getJobVisibilityBadge(job: AdminJobListItem): {
  variant: "warning" | "success" | "danger" | "secondary" | "outline";
  label: string;
} {
  if (job.status === "published" && job.organization.verificationStatus !== "verified") {
    return {
      variant: "warning",
      label: "Ẩn công khai (Chờ duyệt công ty)",
    };
  }
  return {
    variant: getJobStatusVariant(job.status),
    label: t(`jobs.statuses.${job.status}`),
  };
}

function getJobStatusVariant(
  status: JobStatus
): "warning" | "success" | "danger" | "secondary" | "outline" {
  switch (status) {
    case "pending_moderation":
      return "warning";
    case "published":
      return "success";
    case "rejected_moderation":
      return "danger";
    case "paused":
      return "outline";
    default:
      return "secondary";
  }
}

function getScamBadgeInfo(assessment: AdminJobScamSummary): {
  variant: "danger" | "warning" | "success" | "outline";
  label: string;
} {
  switch (assessment.riskLevel) {
    case "high":
      return { variant: "danger", label: `Rủi ro lừa đảo: ${t("moderation.scamRiskHigh")}` };
    case "medium":
      return { variant: "warning", label: `Rủi ro lừa đảo: ${t("moderation.scamRiskMedium")}` };
    case "low":
      return { variant: "success", label: `Rủi ro lừa đảo: ${t("moderation.scamRiskLow")}` };
    default:
      return { variant: "outline", label: "Chưa có điểm rủi ro" };
  }
}

function getJdQualityBadgeVariant(grade: JdLintGrade): "sky" | "outline" | "warning" {
  switch (grade) {
    case "A":
      return "sky";
    case "B":
      return "outline";
    case "C":
    case "D":
      return "warning";
  }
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
  const router = useRouter();
  const [searchInput, setSearchInput] = React.useState(query);
  const [busyJobId, setBusyJobId] = React.useState<string | null>(null);
  const [rescanningJobId, setRescanningJobId] = React.useState<string | null>(null);
  const [scamOverrideByJobId, setScamOverrideByJobId] = React.useState<
    Record<string, AdminJobScamSummary>
  >({});
  const [reasonDraft, setReasonDraft] = React.useState<JobReasonDraft | null>(null);
  const [feedbackByJob, setFeedbackByJob] = React.useState<Record<string, RowFeedback>>({});
  const [previewJob, setPreviewJob] = React.useState<AdminJobListItem | null>(null);

  const effectiveTotal = total ?? jobs.length;
  const totalPages = Math.max(1, Math.ceil(effectiveTotal / pageSize));

  function handleSearchSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    router.push(buildJobsHref({ status: activeStatus, query: searchInput, page: 1 }));
  }

  function handleResetSearch() {
    setSearchInput("");
    router.push(buildJobsHref({ status: activeStatus, page: 1 }));
  }

  async function executeAction(
    jobId: string,
    runner: () => Promise<AdminActionResult>,
    successMessage: string
  ) {
    setBusyJobId(jobId);
    try {
      const result = await runner();
      if (!result.ok) {
        setFeedbackByJob((prev) => ({
          ...prev,
          [jobId]: { type: "error", message: result.error },
        }));
        return;
      }

      setReasonDraft((prev) => (prev?.jobId === jobId ? null : prev));
      setFeedbackByJob((prev) => ({
        ...prev,
        [jobId]: { type: "success", message: successMessage },
      }));
      router.refresh();
    } finally {
      setBusyJobId(null);
    }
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
      setPreviewJob((prev) =>
        prev && prev.id === jobId ? { ...prev, scamAssessment: result.data } : prev
      );
      setFeedbackByJob((prev) => ({
        ...prev,
        [jobId]: {
          type: "success",
          message:
            "Đã quét lại AI an toàn và cập nhật đánh giá rủi ro (không thay đổi trạng thái tin).",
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
        error: "Vui lòng nhập lý do tối thiểu 3 ký tự.",
      });
      return;
    }

    if (reasonDraft.mode === "reject") {
      await executeAction(
        reasonDraft.jobId,
        () => rejectJobModerationAction({ jobId: reasonDraft.jobId, reason: trimmed }),
        "Đã từ chối tin tuyển dụng và thông báo tới doanh nghiệp."
      );
      return;
    }

    await executeAction(
      reasonDraft.jobId,
      () => adminHideJobAction({ jobId: reasonDraft.jobId, reason: trimmed }),
      "Đã tạm ẩn tin tuyển dụng khỏi danh sách công khai."
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div
        role="note"
        className="flex items-start gap-2.5 rounded-xl border border-[#bae6fd] bg-[var(--accent-sky-soft)] px-4 py-3 text-sm text-[var(--accent-sky-text)]"
      >
        <Info
          className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-sky)]"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <p>
          Khôi phục tin chỉ áp dụng cho tin bị quản trị viên tạm ẩn còn hạn và chưa tuyển đủ; hệ
          thống không tự mở lại tin do doanh nghiệp tự tạm dừng.
        </p>
      </div>

      <div className="flex flex-col gap-3 border-b border-[var(--border-default)] pb-3">
        <nav
          aria-label="Lọc trạng thái tin tuyển dụng"
          className="flex flex-wrap items-center gap-2"
        >
          {JOB_FILTER_TABS.map((tab) => {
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
                    : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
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

        <form onSubmit={handleSearchSubmit} className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1 sm:max-w-md">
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
              className="pl-9"
            />
          </div>
          <Button type="submit" size="sm">
            <span>Tìm kiếm</span>
          </Button>
          {query ? (
            <Button type="button" size="sm" variant="ghost" onClick={handleResetSearch}>
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Đặt lại</span>
            </Button>
          ) : null}
          <span className="ml-auto text-xs text-[var(--text-muted)] tabular-nums">
            {t("adminOps.paginationSummary", {
              page,
              totalPages,
              total: effectiveTotal,
            })}
          </span>
        </form>
      </div>

      {targetId ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#fed7aa] bg-[var(--accent-coral-soft)]/70 px-4 py-2.5 text-sm text-[var(--accent-coral-text)]"
        >
          <span className="font-medium">
            {t("adminOps.filteredByTargetIdNotice", { id: targetId.slice(0, 8) })}
          </span>
          <Link
            href={buildJobsHref({ status: activeStatus, query })}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            {t("adminOps.clearTargetFilterAction")}
          </Link>
        </div>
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
              Chuyển sang tab trạng thái khác để kiểm tra các tin tuyển dụng khác trong hệ thống.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="flex flex-col gap-4">
          {jobs.map((job) => {
            const salary = formatSalaryDisplay({
              salaryCurrency: job.salaryCurrency,
              salaryType: job.salaryType,
              salaryMin: job.salaryMin,
              salaryMax: job.salaryMax,
              isNegotiable: job.isNegotiable,
            });
            const effectiveScamAssessment = scamOverrideByJobId[job.id] ?? job.scamAssessment;
            const scamBadge = effectiveScamAssessment
              ? getScamBadgeInfo(effectiveScamAssessment)
              : null;
            const statusBadge = getJobVisibilityBadge(job);
            const isBusy = busyJobId === job.id;
            const isRescanning = rescanningJobId === job.id;
            const activeReasonForm = reasonDraft?.jobId === job.id ? reasonDraft : null;
            const feedback = feedbackByJob[job.id];

            const isTargeted = Boolean(targetId && job.id === targetId);

            return (
              <Card
                key={job.id}
                className={cn(
                  "transition-colors duration-150 hover:border-[var(--border-strong)]",
                  isTargeted ? "border-[var(--accent-coral)] ring-2 ring-[var(--accent-coral)]/25" : undefined
                )}
              >
                <CardContent className="flex flex-col gap-4 p-5">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="flex flex-col gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-semibold text-[var(--text-primary)]">
                          {job.title}
                        </h2>
                        <Badge variant={statusBadge.variant}>
                          {statusBadge.label}
                        </Badge>
                        {job.pausedByEmployer ? (
                          <Badge variant="warning">
                            <PauseCircle className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            <span>HR chủ động tạm dừng</span>
                          </Badge>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--text-secondary)]">
                        <span className="inline-flex items-center gap-1 font-medium text-[var(--text-primary)]">
                          <Building2 className="h-3.5 w-3.5 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
                          <span>{job.organization.name}</span>
                        </span>
                        <Badge
                          variant={
                            job.organization.verificationStatus === "verified" ? "sky" : "outline"
                          }
                          className="text-[11px]"
                        >
                          {job.organization.verificationStatus === "verified" ? (
                            <ShieldCheck className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                          ) : null}
                          <span>{t(`verification.statuses.${job.organization.verificationStatus}`)}</span>
                        </Badge>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
                          <span>{formatCityLabel(job.citySlug)}</span>
                        </span>
                        <span>{t(`jobs.workingForms.${job.workingForm}`)}</span>
                        <span>{t(`jobs.levels.${job.level}`)}</span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--text-secondary)]">
                        <span className="font-semibold text-[var(--status-success-text)] tabular-nums">
                          {salary.primaryText}
                          {salary.typeLabel ? ` (${salary.typeLabel})` : ""}
                        </span>
                        <span className="tabular-nums">
                          Tuyển: {job.hiredCount}/{job.headcount}
                        </span>
                        <span className="tabular-nums">
                          Hạn nộp: {formatVnDate(job.deadlineAt, "Không giới hạn")}
                        </span>
                      </div>

                      {scamBadge ? (
                        <div
                          className="flex flex-wrap items-center gap-2 pt-0.5"
                          aria-label="Đánh giá rủi ro lừa đảo"
                        >
                          <Badge variant={scamBadge.variant}>
                            <AlertTriangle className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            <span>{scamBadge.label}</span>
                          </Badge>
                          {effectiveScamAssessment?.deterministicOverride ? (
                            <Badge variant="danger">
                              <ShieldAlert className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                              <span>{t("moderation.deterministicOverrideBadge")}</span>
                            </Badge>
                          ) : null}
                          {effectiveScamAssessment?.matchedRules.length ? (
                            <span className="text-[11px] text-[var(--status-danger-text)]">
                              Quy tắc:{" "}
                              <span className="font-mono">
                                {effectiveScamAssessment.matchedRules.join(", ")}
                              </span>
                            </span>
                          ) : null}
                        </div>
                      ) : null}

                      {job.jdQuality ? (
                        <div
                          className="flex flex-wrap items-center gap-2 pt-0.5"
                          aria-label={t("adminAi.jdQualityReferenceLabel")}
                        >
                          <Badge
                            variant={getJdQualityBadgeVariant(job.jdQuality.grade)}
                            className="tabular-nums"
                          >
                            <ClipboardCheck
                              className="h-3.5 w-3.5"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            <span>
                              {t("adminAi.jdQualityReferenceLabel")}: Hạng {job.jdQuality.grade} (
                              {job.jdQuality.qualityScore}/100)
                            </span>
                          </Badge>
                          {job.jdQuality.warnings.length > 0 ? (
                            <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                              {job.jdQuality.warnings.length} góp ý chất lượng JD (tách biệt với rủi
                              ro lừa đảo)
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setPreviewJob({
                            ...job,
                            scamAssessment: effectiveScamAssessment,
                          })
                        }
                      >
                        <FileText className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        <span>Xem toàn bộ JD</span>
                      </Button>

                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isBusy || isRescanning}
                        onClick={() => handleRescanJobAi(job.id)}
                        className="border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[#0284C7] hover:border-[#7dd3fc] hover:bg-[#e0f2fe] hover:text-[#0369a1]"
                      >
                        {isRescanning ? (
                          <Loader2
                            className="h-4 w-4 animate-spin"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        ) : (
                          <Bot className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        )}
                        <span>
                          {isRescanning
                            ? t("adminAi.rescanJobAiRunning")
                            : t("adminAi.rescanJobAiAction")}
                        </span>
                      </Button>

                      {job.status === "pending_moderation" || job.status === "rejected_moderation" ? (
                        <Button
                          size="sm"
                          disabled={isBusy}
                          onClick={() =>
                            executeAction(
                              job.id,
                              () => approveJobModerationAction({ jobId: job.id }),
                              "Đã phê duyệt tin tuyển dụng."
                            )
                          }
                        >
                          <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                          <span>{t("moderation.approve")}</span>
                        </Button>
                      ) : null}

                      {job.status === "pending_moderation" ? (
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={isBusy}
                          onClick={() => handleOpenReasonForm(job.id, "reject")}
                        >
                          <XCircle className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                          <span>{t("moderation.reject")}</span>
                        </Button>
                      ) : null}

                      {job.status === "published" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => handleOpenReasonForm(job.id, "hide")}
                        >
                          <EyeOff className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                          <span>{t("moderation.hideJob")}</span>
                        </Button>
                      ) : null}

                      {job.status === "paused" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isBusy || job.pausedByEmployer}
                          title={
                            job.pausedByEmployer
                              ? "Không thể khôi phục tin do HR chủ động tạm dừng"
                              : undefined
                          }
                          onClick={() =>
                            executeAction(
                              job.id,
                              () => adminRestoreJobAction({ jobId: job.id }),
                              "Đã khôi phục tin tuyển dụng về trạng thái đang hiển thị."
                            )
                          }
                        >
                          <RotateCcw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                          <span>{t("moderation.restoreJob")}</span>
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  {job.moderationReason || (effectiveScamAssessment?.reasons.length ?? 0) > 0 ? (
                    <div className="flex flex-col gap-1 rounded-lg border border-[var(--status-warning)]/25 bg-[var(--status-warning-soft)] px-3 py-2 text-xs text-[var(--status-warning-text)]">
                      {job.moderationReason ? (
                        <p>
                          <span className="font-semibold">Lý do kiểm duyệt: </span>
                          <span>{job.moderationReason}</span>
                        </p>
                      ) : null}
                      {effectiveScamAssessment?.reasons.length ? (
                        <p>
                          <span className="font-semibold">Phân tích an toàn: </span>
                          <span>{effectiveScamAssessment.reasons.join(" · ")}</span>
                        </p>
                      ) : null}
                    </div>
                  ) : null}

                  {activeReasonForm ? (
                    <div className="flex flex-col gap-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] p-3.5">
                      <Label htmlFor={`job-reason-${job.id}`}>
                        {t("moderation.reasonLabel")} (
                        {activeReasonForm.mode === "reject" ? "Từ chối tin" : "Tạm ẩn tin"})
                      </Label>
                      <AdminReasonAssistBar
                        targetType="job"
                        targetId={job.id}
                        decision={activeReasonForm.mode}
                        disabled={isBusy}
                        onInsertReason={(text) =>
                          setReasonDraft({
                            ...activeReasonForm,
                            value: text,
                            error: null,
                          })
                        }
                      />
                      <Input
                        id={`job-reason-${job.id}`}
                        value={activeReasonForm.value}
                        onChange={(event) =>
                          setReasonDraft({
                            ...activeReasonForm,
                            value: event.target.value,
                            error: null,
                          })
                        }
                        placeholder={t("moderation.reasonPlaceholder")}
                        aria-invalid={activeReasonForm.error !== null}
                      />
                      {activeReasonForm.error ? (
                        <p
                          role="alert"
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--status-danger)]"
                        >
                          <AlertCircle className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          <span>{activeReasonForm.error}</span>
                        </p>
                      ) : null}
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          variant={activeReasonForm.mode === "reject" ? "destructive" : "default"}
                          disabled={isBusy}
                          onClick={handleConfirmReason}
                        >
                          <span>
                            {activeReasonForm.mode === "reject"
                              ? "Xác nhận từ chối"
                              : "Xác nhận ẩn tin"}
                          </span>
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={isBusy}
                          onClick={() => setReasonDraft(null)}
                        >
                          <span>{t("common.cancel")}</span>
                        </Button>
                      </div>
                    </div>
                  ) : null}

                  {feedback ? (
                    <p
                      role={feedback.type === "error" ? "alert" : "status"}
                      className={cn(
                        "inline-flex items-center gap-1.5 text-xs font-medium",
                        feedback.type === "error"
                          ? "text-[var(--status-danger)]"
                          : "text-[var(--status-success-text)]"
                      )}
                    >
                      {feedback.type === "error" ? (
                        <AlertCircle className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      )}
                      <span>{feedback.message}</span>
                    </p>
                  ) : null}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {totalPages > 1 ? (
        <nav
          aria-label="Phân trang tin tuyển dụng"
          className="flex items-center justify-between gap-2"
        >
          <Link
            href={buildJobsHref({ status: activeStatus, query, page: Math.max(1, page - 1) })}
            aria-disabled={page <= 1}
            className={cn(
              buttonVariants({ variant: "outline", size: "sm" }),
              page <= 1 ? "pointer-events-none opacity-50" : undefined
            )}
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("adminOps.paginationPrev")}</span>
          </Link>

          <span className="text-xs text-[var(--text-secondary)] tabular-nums">
            {t("adminOps.paginationSummary", { page, totalPages, total: effectiveTotal })}
          </span>

          <Link
            href={buildJobsHref({
              status: activeStatus,
              query,
              page: Math.min(totalPages, page + 1),
            })}
            aria-disabled={page >= totalPages}
            className={cn(
              buttonVariants({ variant: "outline", size: "sm" }),
              page >= totalPages ? "pointer-events-none opacity-50" : undefined
            )}
          >
            <span>{t("adminOps.paginationNext")}</span>
            <ChevronRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </Link>
        </nav>
      ) : null}

      <Sheet
        open={previewJob !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPreviewJob(null);
          }
        }}
      >
        <SheetContent side="right" className="max-w-2xl">
          {previewJob ? (
            <>
              <SheetHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <SheetTitle>{previewJob.title}</SheetTitle>
                  <Badge variant={getJobVisibilityBadge(previewJob).variant}>
                    {getJobVisibilityBadge(previewJob).label}
                  </Badge>
                </div>
                <SheetDescription>
                  {previewJob.organization.name} · {formatCityLabel(previewJob.citySlug)} ·{" "}
                  {t(`jobs.workingForms.${previewJob.workingForm}`)} ·{" "}
                  {t(`jobs.levels.${previewJob.level}`)} · Hạn nộp:{" "}
                  {formatVnDate(previewJob.deadlineAt, "Không giới hạn")}
                </SheetDescription>
              </SheetHeader>

              <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-4 text-sm">
                {previewJob.scamAssessment &&
                (previewJob.scamAssessment.matchedRules.length > 0 ||
                  previewJob.scamAssessment.reasons.length > 0) ? (
                  <div className="flex flex-col gap-1.5 rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] p-3.5 text-xs text-[var(--status-danger-text)]">
                    <div className="flex flex-wrap items-center gap-2 font-semibold">
                      <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <span>Cảnh báo an toàn tự động</span>
                    </div>
                    {previewJob.scamAssessment.matchedRules.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {previewJob.scamAssessment.matchedRules.map((rule) => (
                          <Badge key={rule} variant="danger" className="font-mono text-[11px]">
                            {rule}
                          </Badge>
                        ))}
                      </div>
                    ) : null}
                    {previewJob.scamAssessment.reasons.length > 0 ? (
                      <ul className="list-disc space-y-1 pl-4">
                        {previewJob.scamAssessment.reasons.map((reason) => (
                          <li key={reason}>{reason}</li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ) : null}

                {previewJob.jdQuality ? (
                  <section className="flex flex-col gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-3.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                        <ClipboardCheck
                          className="h-4 w-4 shrink-0 text-[#0284C7]"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>
                          {t("adminAi.jdQualityReferenceLabel")}: Hạng {previewJob.jdQuality.grade}{" "}
                          ({previewJob.jdQuality.qualityScore}/100)
                        </span>
                      </div>
                      <Badge variant={getJdQualityBadgeVariant(previewJob.jdQuality.grade)}>
                        Chỉ tham khảo · Không phải điểm lừa đảo
                      </Badge>
                    </div>
                    {previewJob.jdQuality.warnings.length > 0 ? (
                      <ul className="list-disc space-y-1.5 pl-4 text-[var(--text-secondary)]">
                        {previewJob.jdQuality.warnings.map((warning) => (
                          <li key={warning.code}>
                            <span className="font-medium text-[var(--text-primary)]">
                              {warning.message}
                            </span>{" "}
                            <span className="text-[var(--text-muted)]">
                              ({warning.suggestion})
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[var(--text-muted)]">
                        JD đạt đầy đủ tiêu chuẩn minh bạch thông tin cơ bản.
                      </p>
                    )}
                  </section>
                ) : null}

                {(previewJob.skills?.length ?? 0) > 0 ? (
                  <section className="flex flex-col gap-2">
                    <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
                      Kỹ năng yêu cầu ({previewJob.skills?.length ?? 0})
                    </h3>
                    <div className="flex flex-wrap gap-1.5">
                      {(previewJob.skills ?? []).map((skill) => (
                        <Badge
                          key={skill.id}
                          variant={skill.requirementType === "must_have" ? "sky" : "outline"}
                        >
                          {skill.name}
                          {skill.requirementType === "must_have" ? " (Bắt buộc)" : " (Ưu tiên)"}
                        </Badge>
                      ))}
                    </div>
                  </section>
                ) : null}

                {(previewJob.benefits?.length ?? 0) > 0 ? (
                  <section className="flex flex-col gap-2">
                    <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
                      Phúc lợi ({previewJob.benefits?.length ?? 0})
                    </h3>
                    <ul className="list-disc space-y-1 pl-5 text-xs text-[var(--text-primary)]">
                      {(previewJob.benefits ?? []).map((benefit, idx) => (
                        <li key={`${benefit}-${idx}`}>{benefit}</li>
                      ))}
                    </ul>
                  </section>
                ) : null}

                <section className="flex flex-col gap-2">
                  <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
                    Nội dung mô tả công việc (JD)
                  </h3>
                  {previewJob.descriptionHtml ? (
                    <div
                      className="prose prose-sm max-w-none rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-4 text-sm leading-relaxed text-[var(--text-primary)] [&_h2]:mt-4 [&_h2]:text-base [&_h2]:font-semibold [&_h3]:mt-3 [&_h3]:text-sm [&_h3]:font-semibold [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-2 [&_ul]:list-disc [&_ul]:pl-5"
                      dangerouslySetInnerHTML={{ __html: previewJob.descriptionHtml }}
                    />
                  ) : (
                    <p className="text-xs text-[var(--text-muted)]">
                      Tin tuyển dụng chưa có nội dung mô tả chi tiết.
                    </p>
                  )}
                </section>

                {(previewJob.screeningQuestions?.length ?? 0) > 0 ? (
                  <section className="flex flex-col gap-2">
                    <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
                      Câu hỏi sàng lọc ({previewJob.screeningQuestions?.length ?? 0})
                    </h3>
                    <div className="flex flex-col gap-2">
                      {(previewJob.screeningQuestions ?? []).map((question, idx) => (
                        <div
                          key={question.id}
                          className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-3 text-xs"
                        >
                          <p className="font-medium text-[var(--text-primary)]">
                            {idx + 1}. {question.questionText}
                          </p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <Badge variant="outline" className="text-[11px]">
                              {SCREENING_ANSWER_TYPE_LABELS[question.answerType]}
                            </Badge>
                            {question.isRequired ? (
                              <Badge variant="sky" className="text-[11px]">
                                Bắt buộc
                              </Badge>
                            ) : null}
                            {question.isKnockout ? (
                              <Badge variant="danger" className="text-[11px]">
                                Câu hỏi loại trực tiếp
                                {question.knockoutExpectedAnswer
                                  ? ` (Đáp án đạt: ${question.knockoutExpectedAnswer})`
                                  : ""}
                              </Badge>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                ) : null}
              </div>

              <SheetFooter>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setPreviewJob(null)}
                >
                  <span>{t("common.close")}</span>
                </Button>
              </SheetFooter>
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
