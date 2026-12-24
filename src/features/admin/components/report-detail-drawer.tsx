"use client";

import * as React from "react";
import Link from "next/link";
import {
  Briefcase,
  Building2,
  Clock,
  ExternalLink,
  Mail,
  MessageSquareText,
  User,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  REPORT_FEEDBACK_STATUSES,
  type ReportFeedbackStatus,
  type ReportFeedbackType,
} from "@/db/schema";
import { formatAuditTargetType, formatShortUuid } from "@/features/admin/audit-formatters";
import {
  AdminDrawerNavControls,
  AdminFeedbackBanner,
} from "@/features/admin/components/admin-queue-primitives";
import { ReportAiTriagePanel } from "@/features/admin/components/report-ai-triage-panel";
import type { AdminReportFeedbackItem } from "@/features/admin/ops-service";
import { formatVnDateTime } from "@/lib/datetime";
import { useLocale, useT } from "@/components/i18n/locale-provider";
import { DEFAULT_LOCALE, translate, type MessageKey, type Translator } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface ReportDraft {
  status: ReportFeedbackStatus;
  resolutionNotePlain: string;
}

export interface ReportRowFeedback {
  type: "success" | "error";
  message: string;
}

export function getReportTypeLabel(type: ReportFeedbackType, t: Translator): string {
  return t(`adminFull.report.types.${type}`);
}

export function getCompactReportTypeLabel(type: ReportFeedbackType, t: Translator): string {
  return t(`adminFull.report.compactTypes.${type}`);
}

const SELECT_CLASS =
  "flex h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm text-[var(--text-primary)] transition-colors duration-150 focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20";

const JOB_STATUS_KEYS: Record<string, MessageKey> = {
  draft: "jobs.statuses.draft",
  pending_moderation: "jobs.statuses.pending_moderation",
  published: "jobs.statuses.published",
  paused: "jobs.statuses.paused",
  closed_filled: "jobs.statuses.closed_filled",
  closed_expired: "jobs.statuses.closed_expired",
  closed_manual: "jobs.statuses.closed_manual",
  rejected_moderation: "jobs.statuses.rejected_moderation",
};

const ORG_VERIFICATION_KEYS: Record<string, MessageKey> = {
  unverified: "verification.statuses.unverified",
  pending: "verification.statuses.pending",
  verified: "verification.statuses.verified",
  rejected: "verification.statuses.rejected",
  suspended: "verification.statuses.suspended",
};

const REVIEW_STATUS_KEYS: Record<string, MessageKey> = {
  published: "adminFull.report.reviewStatuses.published",
  pending_moderation: "adminFull.report.reviewStatuses.pending_moderation",
  rejected: "adminFull.report.reviewStatuses.rejected",
  hidden: "adminFull.report.reviewStatuses.hidden",
  hidden_by_admin: "adminFull.report.reviewStatuses.hidden_by_admin",
  retracted_by_author: "adminFull.report.reviewStatuses.retracted_by_author",
  withdrawn: "adminFull.report.reviewStatuses.withdrawn",
};

export function isHighPriorityReportType(type: ReportFeedbackType): boolean {
  return type === "scam_job" || type === "spam_company" || type === "abuse_message";
}

export function getReportStatusBadgeVariant(
  status: ReportFeedbackStatus,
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

export function getReportStatusLabel(
  status: ReportFeedbackStatus,
  translator?: Translator,
): string {
  const tr: Translator = translator ?? ((key, params) => translate(DEFAULT_LOCALE, key, params));
  switch (status) {
    case "open":
      return tr("adminOps.reportStatuses.open");
    case "in_review":
      return tr("adminOps.reportStatuses.in_review");
    case "resolved":
      return tr("adminOps.reportStatuses.resolved");
    case "dismissed":
      return tr("adminOps.reportStatuses.dismissed");
  }
}

function formatTargetStatusLabel(
  targetType: string | null,
  status: string | null,
  t: Translator,
): string | null {
  if (!status) {
    return null;
  }
  if (targetType === "job") {
    return JOB_STATUS_KEYS[status] ? t(JOB_STATUS_KEYS[status]) : t("adminFull.common.unknown");
  }
  if (targetType === "organization") {
    return ORG_VERIFICATION_KEYS[status]
      ? t(ORG_VERIFICATION_KEYS[status])
      : t("adminFull.common.unknown");
  }
  if (targetType === "review") {
    return REVIEW_STATUS_KEYS[status]
      ? t(REVIEW_STATUS_KEYS[status])
      : t("adminFull.common.unknown");
  }
  return t("adminFull.common.unknown");
}

function getTargetStatusVariant(
  status: string | null,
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

export interface ReportDetailDrawerProps {
  item: AdminReportFeedbackItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  draft: ReportDraft | null;
  isBusy: boolean;
  feedback?: ReportRowFeedback;
  targetId?: string | null;
  currentIndex: number;
  total: number;
  isCompletedFallback: boolean;
  hasNextAvailable: boolean;
  onPrev: () => void;
  onNext: () => void;
  onSelectNextAfterComplete: () => void;
  onUpdateDraft: (patch: Partial<ReportDraft>) => void;
  onSaveReport: () => void;
  onBulkClosed: () => void;
}

export function ReportDetailDrawer({
  item,
  open,
  onOpenChange,
  draft,
  isBusy,
  feedback,
  targetId = null,
  currentIndex,
  total,
  isCompletedFallback,
  hasNextAvailable,
  onPrev,
  onNext,
  onSelectNextAfterComplete,
  onUpdateDraft,
  onSaveReport,
  onBulkClosed,
}: ReportDetailDrawerProps) {
  const t = useT();
  const locale = useLocale();
  if (!item || !draft) {
    return null;
  }

  const isHighPriority = isHighPriorityReportType(item.type);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" layout="fixed-chrome" className="w-full max-w-2xl">
        <SheetHeader className="gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant={isHighPriority ? "danger" : "sky"}>
                {getReportTypeLabel(item.type, t)}
              </Badge>
              <Badge variant={getReportStatusBadgeVariant(item.status)}>
                {getReportStatusLabel(item.status, t)}
              </Badge>
            </div>
            <AdminDrawerNavControls
              currentIndex={currentIndex}
              total={total}
              onPrev={onPrev}
              onNext={onNext}
            />
          </div>

          <SheetTitle className="line-clamp-2">
            {item.targetTitle ?? getReportTypeLabel(item.type, t)}
          </SheetTitle>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1">
              <User
                className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{item.reporterName ?? t("adminFull.report.guestReporter")}</span>
            </span>
            {item.reporterEmail ? (
              <span className="inline-flex items-center gap-1 font-mono text-[var(--text-secondary)]">
                <Mail
                  className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="break-all">{item.reporterEmail}</span>
              </span>
            ) : null}
            <span className="inline-flex items-center gap-1 text-[var(--text-muted)] tabular-nums">
              <Clock className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{formatVnDateTime(item.createdAt)}</span>
            </span>
          </div>
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="flex flex-col gap-4">
            {isCompletedFallback ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--status-success)]/25 bg-[var(--status-success-soft)] px-3 py-2 text-xs text-[var(--status-success-text)]">
                <span className="font-medium">
                  {t("adminFull.report.completedFallback")}
                </span>
                <div className="flex items-center gap-2">
                  {hasNextAvailable ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={onSelectNextAfterComplete}
                    >
                      {t("adminOps.drawerNextItem")}
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => onOpenChange(false)}
                  >
                    {t("common.close")}
                  </Button>
                </div>
              </div>
            ) : null}

            {item.targetTitle ? (
              <div className="flex flex-col gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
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
                      {formatTargetStatusLabel(item.targetType, item.targetStatus, t)}
                    </Badge>
                  ) : null}
                </div>
                {item.moderationHref ? (
                  <Link
                    href={item.moderationHref}
                    className={cn(
                      buttonVariants({ variant: "outline", size: "sm" }),
                      "h-8 shrink-0 text-xs",
                    )}
                  >
                    <span>{t("adminFull.report.openInModeration")}</span>
                    <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </Link>
                ) : null}
              </div>
            ) : item.targetType ? (
              <p className="text-xs text-[var(--text-muted)]">
                {t("adminFull.report.targetPrefix")}{" "}
                {formatAuditTargetType(item.targetType, locale)}
                {item.targetId ? ` ${formatShortUuid(item.targetId)}` : ""}
              </p>
            ) : null}

            <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-3.5 text-sm leading-relaxed text-[var(--text-primary)] whitespace-pre-wrap break-words">
              {item.descriptionPlain}
            </div>

            <ReportAiTriagePanel
              key={item.id}
              item={item}
              currentNote={draft.resolutionNotePlain}
              activeTargetId={targetId}
              disabled={isBusy}
              onInsertResolutionNote={(note) => onUpdateDraft({ resolutionNotePlain: note })}
              onBulkClosed={onBulkClosed}
            />

            {item.resolvedAt ? (
              <p className="text-xs text-[var(--text-muted)]">
                {t("adminFull.report.resolvedByPrefix")}{" "}
                <span className="font-medium text-[var(--text-secondary)]">
                  {item.resolvedByName ?? item.resolvedByEmail ?? "Admin"}
                </span>{" "}
                {t("adminFull.report.resolvedAtPrefix")}{" "}
                <span className="tabular-nums">{formatVnDateTime(item.resolvedAt)}</span>
              </p>
            ) : null}

            <div className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
                <div className="flex flex-col gap-1.5 sm:col-span-5">
                  <Label htmlFor={`report-status-${item.id}`}>
                    {t("adminFull.report.handlingStatusLabel")}
                  </Label>
                  <select
                    id={`report-status-${item.id}`}
                    value={draft.status}
                    disabled={isBusy}
                    onChange={(event) =>
                      onUpdateDraft({
                        status: event.target.value as ReportFeedbackStatus,
                      })
                    }
                    className={SELECT_CLASS}
                  >
                    {REPORT_FEEDBACK_STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {getReportStatusLabel(status, t)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5 sm:col-span-7">
                  <Label htmlFor={`report-note-${item.id}`}>
                    {t("adminOps.resolutionNoteLabel")}
                  </Label>
                  <Input
                    id={`report-note-${item.id}`}
                    value={draft.resolutionNotePlain}
                    disabled={isBusy}
                    onChange={(event) =>
                      onUpdateDraft({
                        resolutionNotePlain: event.target.value,
                      })
                    }
                    placeholder={t("adminFull.report.resolutionPlaceholder")}
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <Button type="button" size="sm" disabled={isBusy} onClick={onSaveReport}>
                  <span>{t("adminOps.updateReportAction")}</span>
                </Button>
              </div>

              {feedback ? (
                <AdminFeedbackBanner type={feedback.type} message={feedback.message} />
              ) : null}
            </div>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
