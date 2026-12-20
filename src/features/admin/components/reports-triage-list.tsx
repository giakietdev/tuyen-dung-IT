"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Briefcase,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Flag,
  Mail,
  MessageSquareText,
  User,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  REPORT_FEEDBACK_STATUSES,
  REPORT_FEEDBACK_TYPES,
  type ReportFeedbackStatus,
  type ReportFeedbackType,
} from "@/db/schema";
import { formatAuditTargetType, formatShortUuid } from "@/features/admin/audit-formatters";
import { ReportAiTriagePanel } from "@/features/admin/components/report-ai-triage-panel";
import { updateReportStatusAction } from "@/features/admin/ops-actions";
import type { AdminReportFeedbackItem } from "@/features/admin/ops-service";
import { formatVnDateTime } from "@/lib/datetime";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export type ReportStatusFilter = ReportFeedbackStatus | "all";
export type ReportTypeFilter = ReportFeedbackType | "all";

export interface ReportsTriageListProps {
  items: AdminReportFeedbackItem[];
  activeStatus: ReportStatusFilter;
  activeType?: ReportTypeFilter;
  targetId?: string | null;
  openCount: number;
  total: number;
  page: number;
  pageSize: number;
}

interface ReportDraft {
  status: ReportFeedbackStatus;
  resolutionNotePlain: string;
}

interface RowFeedback {
  type: "success" | "error";
  message: string;
}

const REPORT_FILTER_TABS: ReadonlyArray<{
  value: ReportStatusFilter;
  label: string;
}> = [
  { value: "open", label: t("adminOps.reportStatuses.open") },
  { value: "in_review", label: t("adminOps.reportStatuses.in_review") },
  { value: "resolved", label: t("adminOps.reportStatuses.resolved") },
  { value: "dismissed", label: t("adminOps.reportStatuses.dismissed") },
  { value: "all", label: "Tất cả" },
];

const REPORT_TYPE_LABELS: Record<ReportFeedbackType, string> = {
  scam_job: "Báo cáo tin lừa đảo",
  spam_company: "Công ty spam / giả mạo",
  abuse_message: "Tin nhắn quấy rối",
  bug_report: "Báo lỗi kỹ thuật",
  feature_feedback: "Góp ý tính năng",
  review_violation: "Báo cáo đánh giá vi phạm",
  wrong_company_location: "Báo vị trí bản đồ công ty sai",
};

const SELECT_CLASS =
  "flex h-10 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] transition-colors duration-150 focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20";

const JOB_STATUS_LABELS: Record<string, string> = {
  draft: t("jobs.statuses.draft"),
  pending_moderation: t("jobs.statuses.pending_moderation"),
  published: t("jobs.statuses.published"),
  paused: t("jobs.statuses.paused"),
  closed_filled: t("jobs.statuses.closed_filled"),
  closed_expired: t("jobs.statuses.closed_expired"),
  closed_manual: t("jobs.statuses.closed_manual"),
  rejected_moderation: t("jobs.statuses.rejected_moderation"),
};

const ORG_VERIFICATION_LABELS: Record<string, string> = {
  unverified: t("verification.statuses.unverified"),
  pending: t("verification.statuses.pending"),
  verified: t("verification.statuses.verified"),
  rejected: t("verification.statuses.rejected"),
  suspended: t("verification.statuses.suspended"),
};

const REVIEW_STATUS_LABELS: Record<string, string> = {
  published: "Đang hiển thị",
  pending_moderation: "Chờ kiểm duyệt",
  rejected: "Đã từ chối",
  hidden: "Đã ẩn",
  hidden_by_admin: "Đã ẩn",
  retracted_by_author: "Tác giả tự rút",
  withdrawn: "Đã thu hồi",
};

function formatTargetStatusLabel(targetType: string | null, status: string | null): string | null {
  if (!status) {
    return null;
  }
  if (targetType === "job") {
    return JOB_STATUS_LABELS[status] ?? "Không xác định";
  }
  if (targetType === "organization") {
    return ORG_VERIFICATION_LABELS[status] ?? "Không xác định";
  }
  if (targetType === "review") {
    return REVIEW_STATUS_LABELS[status] ?? "Không xác định";
  }
  return "Không xác định";
}

function getTargetStatusVariant(
  status: string | null
): "success" | "warning" | "danger" | "outline" {
  switch (status) {
    case "published":
    case "verified":
      return "success";
    case "pending_moderation":
    case "pending":
    case "paused":
      return "warning";
    case "rejected_moderation":
    case "rejected":
    case "suspended":
      return "danger";
    default:
      return "outline";
  }
}

function getStatusBadgeVariant(
  status: ReportFeedbackStatus
): "coral" | "sky" | "success" | "outline" {
  switch (status) {
    case "open":
      return "coral";
    case "in_review":
      return "sky";
    case "resolved":
      return "success";
    case "dismissed":
      return "outline";
  }
}

function getStatusLabel(status: ReportFeedbackStatus): string {
  switch (status) {
    case "open":
      return t("adminOps.reportStatuses.open");
    case "in_review":
      return t("adminOps.reportStatuses.in_review");
    case "resolved":
      return t("adminOps.reportStatuses.resolved");
    case "dismissed":
      return t("adminOps.reportStatuses.dismissed");
  }
}

function buildReportsHref(
  status: ReportStatusFilter,
  type: ReportTypeFilter,
  page: number,
  targetId?: string | null
): string {
  const params = new URLSearchParams();
  params.set("status", status);
  if (type && type !== "all") {
    params.set("type", type);
  }
  if (targetId) {
    params.set("targetId", targetId);
  }
  if (page > 1) {
    params.set("page", String(page));
  }
  return `/admin/reports?${params.toString()}`;
}

export function ReportsTriageList({
  items,
  activeStatus,
  activeType = "all",
  targetId = null,
  openCount,
  total,
  page,
  pageSize,
}: ReportsTriageListProps) {
  const router = useRouter();
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [draftsById, setDraftsById] = React.useState<Record<string, ReportDraft>>({});
  const [feedbackById, setFeedbackById] = React.useState<Record<string, RowFeedback>>({});

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  function getDraft(item: AdminReportFeedbackItem): ReportDraft {
    return (
      draftsById[item.id] ?? {
        status: item.status,
        resolutionNotePlain: item.resolutionNotePlain ?? "",
      }
    );
  }

  function updateDraft(item: AdminReportFeedbackItem, patch: Partial<ReportDraft>) {
    setDraftsById((prev) => ({
      ...prev,
      [item.id]: {
        ...getDraft(item),
        ...patch,
      },
    }));
  }

  async function handleSaveReport(item: AdminReportFeedbackItem) {
    const draft = getDraft(item);
    setBusyId(item.id);
    try {
      const result = await updateReportStatusAction({
        reportId: item.id,
        status: draft.status,
        resolutionNotePlain: draft.resolutionNotePlain.trim() || undefined,
      });

      if (!result.ok) {
        setFeedbackById((prev) => ({
          ...prev,
          [item.id]: { type: "error", message: result.error },
        }));
        return;
      }

      setFeedbackById((prev) => ({
        ...prev,
        [item.id]: {
          type: "success",
          message: `Đã cập nhật trạng thái thành "${getStatusLabel(result.status)}".`,
        },
      }));
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 border-b border-[var(--border-default)] pb-3 sm:flex-row sm:items-center sm:justify-between">
        <nav
          aria-label="Lọc trạng thái báo cáo và góp ý"
          className="flex flex-wrap items-center gap-2"
        >
          {REPORT_FILTER_TABS.map((tab) => {
            const isActive = activeStatus === tab.value;
            return (
              <Link
                key={tab.value}
                href={buildReportsHref(tab.value, activeType, 1, targetId)}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors duration-150",
                  isActive
                    ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--status-success-text)]"
                    : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                )}
              >
                <span>{tab.label}</span>
                {tab.value === "open" ? (
                  <span className="rounded-full border border-[#fed7aa] bg-[var(--accent-coral-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--accent-coral-text)] tabular-nums">
                    {openCount}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>

        <div className="w-full sm:w-64">
          <select
            aria-label={t("adminOps.filterTypeLabel")}
            value={activeType}
            onChange={(event) => {
              const nextType = event.target.value as ReportTypeFilter;
              router.push(buildReportsHref(activeStatus, nextType, 1, targetId));
            }}
            className={SELECT_CLASS}
          >
            <option value="all">{t("adminOps.filterTypeAll")}</option>
            {REPORT_FEEDBACK_TYPES.map((reportType) => (
              <option key={reportType} value={reportType}>
                {REPORT_TYPE_LABELS[reportType]}
              </option>
            ))}
          </select>
        </div>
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
            href={buildReportsHref(activeStatus, activeType, 1, null)}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            {t("adminOps.clearTargetFilterAction")}
          </Link>
        </div>
      ) : null}

      {items.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-2 py-12 text-center">
            <Flag className="h-8 w-8 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
            <p className="text-sm font-medium text-[var(--text-primary)]">
              Không có báo cáo hoặc góp ý nào ở trạng thái này.
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              Chuyển sang tab khác để kiểm tra toàn bộ lịch sử phản hồi từ người dùng.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="flex flex-col gap-4">
          {items.map((item) => {
            const draft = getDraft(item);
            const isBusy = busyId === item.id;
            const feedback = feedbackById[item.id];
            const isHighPriority =
              item.type === "scam_job" ||
              item.type === "spam_company" ||
              item.type === "abuse_message";

            return (
              <Card
                key={item.id}
                className="transition-colors duration-150 hover:border-[var(--border-strong)]"
              >
                <CardContent className="flex flex-col gap-4 p-5">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={isHighPriority ? "danger" : "sky"}>
                        {REPORT_TYPE_LABELS[item.type]}
                      </Badge>
                      <Badge variant={getStatusBadgeVariant(item.status)}>
                        {getStatusLabel(item.status)}
                      </Badge>
                      {!item.targetTitle && item.targetType ? (
                        <span className="text-xs text-[var(--text-muted)]">
                          {formatAuditTargetType(item.targetType)}
                          {item.targetId ? ` ${formatShortUuid(item.targetId)}` : ""}
                        </span>
                      ) : null}
                    </div>

                    <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)] tabular-nums">
                      <Clock className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      <span>{formatVnDateTime(item.createdAt)}</span>
                    </span>
                  </div>

                  {item.targetTitle ? (
                    <div className="flex flex-col gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
                        {item.targetType === "job" ? (
                          <Briefcase
                            className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        ) : item.targetType === "review" ? (
                          <MessageSquareText
                            className="h-3.5 w-3.5 shrink-0 text-[var(--accent-coral)]"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        ) : (
                          <Building2
                            className="h-3.5 w-3.5 shrink-0 text-[var(--accent-sky)]"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        )}
                        <span className="font-semibold text-[var(--text-primary)]">
                          {item.targetTitle}
                        </span>
                        {(item.targetType === "job" || item.targetType === "review") &&
                        item.targetOrganizationName ? (
                          <span className="text-[var(--text-secondary)]">
                            · {item.targetOrganizationName}
                          </span>
                        ) : null}
                        {item.targetStatus ? (
                          <Badge
                            variant={getTargetStatusVariant(item.targetStatus)}
                            className="text-[11px]"
                          >
                            {formatTargetStatusLabel(item.targetType, item.targetStatus)}
                          </Badge>
                        ) : null}
                      </div>
                      {item.moderationHref ? (
                        <Link
                          href={item.moderationHref}
                          className={cn(
                            buttonVariants({ variant: "outline", size: "sm" }),
                            "h-8 shrink-0 text-xs"
                          )}
                        >
                          <span>Mở trong Kiểm duyệt</span>
                          <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        </Link>
                      ) : null}
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
                    <span className="inline-flex items-center gap-1">
                      <User className="h-3.5 w-3.5 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
                      <span>{item.reporterName ?? "Khách (chưa đăng nhập)"}</span>
                    </span>
                    {item.reporterEmail ? (
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Mail className="h-3.5 w-3.5 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
                        <span>{item.reporterEmail}</span>
                      </span>
                    ) : null}
                  </div>

                  <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-3.5 text-sm leading-relaxed text-[var(--text-primary)] whitespace-pre-wrap">
                    {item.descriptionPlain}
                  </div>

                  <ReportAiTriagePanel
                    item={item}
                    currentNote={draft.resolutionNotePlain}
                    activeTargetId={targetId}
                    disabled={isBusy}
                    onInsertResolutionNote={(note) =>
                      updateDraft(item, { resolutionNotePlain: note })
                    }
                    onBulkClosed={() => router.refresh()}
                  />

                  {item.resolvedAt ? (
                    <p className="text-xs text-[var(--text-muted)]">
                      Xử lý bởi{" "}
                      <span className="font-medium text-[var(--text-secondary)]">
                        {item.resolvedByName ?? item.resolvedByEmail ?? "Admin"}
                      </span>{" "}
                      lúc{" "}
                      <span className="tabular-nums">{formatVnDateTime(item.resolvedAt)}</span>
                    </p>
                  ) : null}

                  <div className="grid grid-cols-1 gap-3 border-t border-[var(--border-default)] pt-3.5 sm:grid-cols-12 sm:items-end">
                    <div className="flex flex-col gap-1.5 sm:col-span-4">
                      <Label htmlFor={`report-status-${item.id}`}>Trạng thái xử lý</Label>
                      <select
                        id={`report-status-${item.id}`}
                        value={draft.status}
                        onChange={(event) =>
                          updateDraft(item, {
                            status: event.target.value as ReportFeedbackStatus,
                          })
                        }
                        className={SELECT_CLASS}
                      >
                        {REPORT_FEEDBACK_STATUSES.map((status) => (
                          <option key={status} value={status}>
                            {getStatusLabel(status)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-col gap-1.5 sm:col-span-5">
                      <Label htmlFor={`report-note-${item.id}`}>
                        {t("adminOps.resolutionNoteLabel")}
                      </Label>
                      <Input
                        id={`report-note-${item.id}`}
                        value={draft.resolutionNotePlain}
                        onChange={(event) =>
                          updateDraft(item, {
                            resolutionNotePlain: event.target.value,
                          })
                        }
                        placeholder="Ghi chú hướng xử lý hoặc kết quả xác minh..."
                      />
                    </div>

                    <div className="sm:col-span-3">
                      <Button
                        type="button"
                        size="sm"
                        className="w-full"
                        disabled={isBusy}
                        onClick={() => handleSaveReport(item)}
                      >
                        <span>{t("adminOps.updateReportAction")}</span>
                      </Button>
                    </div>
                  </div>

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
          aria-label="Phân trang báo cáo và góp ý"
          className="flex items-center justify-between gap-2"
        >
          <Link
            href={buildReportsHref(activeStatus, activeType, Math.max(1, page - 1), targetId)}
            aria-disabled={page <= 1}
            className={cn(
              buttonVariants({ variant: "outline", size: "sm" }),
              page <= 1 ? "pointer-events-none opacity-50" : undefined
            )}
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>Trang trước</span>
          </Link>

          <span className="text-xs text-[var(--text-secondary)] tabular-nums">
            Trang {page} / {totalPages}
          </span>

          <Link
            href={buildReportsHref(activeStatus, activeType, Math.min(totalPages, page + 1), targetId)}
            aria-disabled={page >= totalPages}
            className={cn(
              buttonVariants({ variant: "outline", size: "sm" }),
              page >= totalPages ? "pointer-events-none opacity-50" : undefined
            )}
          >
            <span>Trang sau</span>
            <ChevronRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </Link>
        </nav>
      ) : null}
    </div>
  );
}
