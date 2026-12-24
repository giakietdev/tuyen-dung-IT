"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink, Flag, Layers } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  REPORT_FEEDBACK_TYPES,
  type ReportFeedbackStatus,
  type ReportFeedbackType,
} from "@/db/schema";
import {
  ADMIN_FILTER_SELECT_CLASS,
  AdminCompactRiskPills,
  AdminQueueFilterBar,
  AdminQueuePagination,
  AdminQueueTableRegion,
  AdminQueueTargetBanner,
  isInteractiveRowTarget,
  type AdminQueueTableHeader,
  type AdminRiskPillItem,
} from "@/features/admin/components/admin-queue-primitives";
import {
  getCompactReportTypeLabel,
  getReportStatusBadgeVariant,
  getReportStatusLabel,
  getReportTypeLabel,
  isHighPriorityReportType,
  ReportDetailDrawer,
  type ReportDraft,
  type ReportRowFeedback,
} from "@/features/admin/components/report-detail-drawer";
import { updateReportStatusAction } from "@/features/admin/ops-actions";
import type { AdminReportFeedbackItem } from "@/features/admin/ops-service";
import { formatVnDateTime } from "@/lib/datetime";
import { useT } from "@/components/i18n/locale-provider";
import type { Translator } from "@/lib/i18n";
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

function buildReportsHref(
  status: ReportStatusFilter,
  type: ReportTypeFilter,
  page: number,
  targetId?: string | null,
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

function buildPriorityPills(
  item: AdminReportFeedbackItem,
  includeClusterBadge: boolean,
  t: Translator,
): AdminRiskPillItem[] {
  const pills: AdminRiskPillItem[] = [];
  const clusterCount = item.targetGroupOpenCount ?? 0;

  if (includeClusterBadge && clusterCount >= 2) {
    pills.push({
      key: "cluster",
      label: t("adminUi.reportClusterCount", { count: clusterCount }),
      variant: "coral",
      title: t("adminUi.reportClusterTitle", { count: clusterCount }),
    });
  }

  if (item.reporterAffiliation === "current_org_member") {
    pills.push({
      key: "hr-current",
      label: t("adminUi.reportInternalHr"),
      variant: "coral",
      title: t("adminUi.reportInternalHrTitle"),
    });
  } else if (item.reporterAffiliation === "former_org_member") {
    pills.push({
      key: "hr-former",
      label: t("adminUi.reportFormerHr"),
      variant: "coral",
      title: t("adminUi.reportFormerHrTitle"),
    });
  }

  if (item.promptInjectionSuspected) {
    pills.push({
      key: "prompt-injection",
      label: "Prompt Injection",
      variant: "danger",
      title: t("adminAi.promptInjectionWarning"),
    });
  }

  const signals = item.preRedactionSignals;
  if (signals?.hasUpfrontFeeKeyword) {
    pills.push({ key: "fee", label: t("adminUi.reportFeeTag"), variant: "coral" });
  }
  if (signals?.hasBankAccountPrompt) {
    pills.push({ key: "bank", label: "STK", variant: "coral" });
  }
  if (signals?.hasTelegramLink) {
    pills.push({ key: "telegram", label: "Telegram", variant: "warning" });
  }
  if (signals?.hasZaloLink) {
    pills.push({ key: "zalo", label: "Zalo", variant: "warning" });
  }

  return pills;
}

function ReportPrioritySignalsCell({
  item,
  activeTargetId,
}: {
  item: AdminReportFeedbackItem;
  activeTargetId: string | null;
}) {
  const t = useT();
  const clusterCount = item.targetGroupOpenCount ?? 0;
  const hasClusterLink = Boolean(
    clusterCount >= 2 && item.targetId && activeTargetId !== item.targetId,
  );
  const pills = buildPriorityPills(item, !hasClusterLink, t);

  if (!hasClusterLink) {
    return <AdminCompactRiskPills pills={pills} maxVisible={2} emptyLabel="—" />;
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Link
        href={`/admin/reports?status=open&targetId=${encodeURIComponent(item.targetId!)}`}
        className="inline-flex items-center gap-1 rounded-full border border-[#fed7aa] bg-[var(--accent-coral-soft)] px-2 py-0.5 text-[11px] font-semibold text-[#EA580C] transition-colors duration-150 hover:bg-[#ffedd5]"
        title={t("adminUi.reportClusterTitle", { count: clusterCount })}
      >
        <Layers className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        <span className="tabular-nums">{t("adminUi.reportClusterCount", { count: clusterCount })}</span>
      </Link>
      {pills.length > 0 ? <AdminCompactRiskPills pills={pills} maxVisible={1} /> : null}
    </div>
  );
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
  const t = useT();
  const router = useRouter();
  const reportFilterTabs = React.useMemo<
    ReadonlyArray<{ value: ReportStatusFilter; label: string }>
  >(
    () => [
      { value: "open", label: t("adminOps.reportStatuses.open") },
      { value: "in_review", label: t("adminOps.reportStatuses.in_review") },
      { value: "resolved", label: t("adminOps.reportStatuses.resolved") },
      { value: "dismissed", label: t("adminOps.reportStatuses.dismissed") },
      { value: "all", label: t("adminUi.statusAll") },
    ],
    [t],
  );
  const tableHeaders = React.useMemo<ReadonlyArray<AdminQueueTableHeader>>(
    () => [
      { key: "content", label: t("adminUi.reportColContent") },
      { key: "signals", label: t("adminUi.reportColSignals") },
      { key: "reporter", label: t("adminUi.reportColReporter") },
      { key: "status", label: t("adminUi.reportColStatus") },
      { key: "actions", label: t("adminUi.colActions"), align: "right" },
    ],
    [t],
  );
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [draftsById, setDraftsById] = React.useState<Record<string, ReportDraft>>({});
  const [feedbackById, setFeedbackById] = React.useState<Record<string, ReportRowFeedback>>({});
  const [selectedReportId, setSelectedReportId] = React.useState<string | null>(null);
  const [completedSnapshot, setCompletedSnapshot] = React.useState<AdminReportFeedbackItem | null>(
    null,
  );

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const liveSelectedItem = selectedReportId
    ? (items.find((entry) => entry.id === selectedReportId) ?? null)
    : null;
  const activeItem =
    liveSelectedItem ??
    (selectedReportId && completedSnapshot?.id === selectedReportId ? completedSnapshot : null);
  const isCompletedFallback = Boolean(
    selectedReportId && !liveSelectedItem && completedSnapshot?.id === selectedReportId,
  );
  const currentIndex = selectedReportId
    ? items.findIndex((entry) => entry.id === selectedReportId)
    : -1;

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

  function openDrawerFor(item: AdminReportFeedbackItem) {
    setSelectedReportId(item.id);
    setCompletedSnapshot(null);
  }

  function handleDrawerOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      setSelectedReportId(null);
      setCompletedSnapshot(null);
    }
  }

  function handleRowClick(
    event: React.MouseEvent<HTMLElement>,
    item: AdminReportFeedbackItem,
  ) {
    if (isInteractiveRowTarget(event.target)) {
      return;
    }
    openDrawerFor(item);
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

      setCompletedSnapshot({
        ...item,
        status: result.status,
        resolutionNotePlain: draft.resolutionNotePlain.trim() || null,
      });
      setFeedbackById((prev) => ({
        ...prev,
        [item.id]: {
          type: "success",
          message: t("adminFull.report.statusUpdatedSuccess", {
            status: getReportStatusLabel(result.status, t),
          }),
        },
      }));
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  function handleBulkClosed(item: AdminReportFeedbackItem) {
    setCompletedSnapshot(item);
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-4">
      <AdminQueueFilterBar
        tabs={
          <nav
            aria-label={t("adminFull.report.statusFilterAria")}
            className="flex flex-wrap items-center gap-2"
          >
            {reportFilterTabs.map((tab) => {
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
                      : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]",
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
        }
        controls={
          <select
            aria-label={t("adminOps.filterTypeLabel")}
            value={activeType}
            onChange={(event) => {
              const nextType = event.target.value as ReportTypeFilter;
              router.push(buildReportsHref(activeStatus, nextType, 1, targetId));
            }}
            className={ADMIN_FILTER_SELECT_CLASS}
          >
            <option value="all">{t("adminOps.filterTypeAll")}</option>
            {REPORT_FEEDBACK_TYPES.map((reportType) => (
              <option key={reportType} value={reportType}>
                {getReportTypeLabel(reportType, t)}
              </option>
            ))}
          </select>
        }
        summary={t("adminOps.paginationSummary", { page, totalPages, total })}
      />

      {targetId ? (
        <AdminQueueTargetBanner
          targetId={targetId}
          clearHref={buildReportsHref(activeStatus, activeType, 1, null)}
        />
      ) : null}

      {items.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-2 py-12 text-center">
            <Flag className="h-8 w-8 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
            <p className="text-sm font-medium text-[var(--text-primary)]">
              {t("adminFull.report.emptyTitle")}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              {t("adminFull.report.emptyDesc")}
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          <AdminQueueTableRegion
            ariaLabel={t("adminFull.report.tableAria")}
            headers={tableHeaders}
          >
            {items.map((item) => {
              const isHighPriority = isHighPriorityReportType(item.type);
              const isSelected = selectedReportId === item.id;

              return (
                <tr
                  key={item.id}
                  data-queue-row=""
                  data-queue-item-id={item.id}
                  onClick={(event) => handleRowClick(event, item)}
                  className={cn(
                    "cursor-pointer align-middle transition-colors duration-150 hover:bg-[var(--bg-subtle)]/70",
                    isSelected ? "bg-[var(--accent-sky-soft)]/30" : undefined,
                  )}
                >
                  <td className="max-w-sm px-4 py-3">
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center gap-1.5">
                        <Badge
                          variant={isHighPriority ? "danger" : "sky"}
                          className="shrink-0 text-[11px]"
                        >
                          {getCompactReportTypeLabel(item.type, t)}
                        </Badge>
                      </div>
                      {item.targetTitle ? (
                        <p className="line-clamp-1 text-sm font-medium text-[var(--text-primary)]">
                          <span>{item.targetTitle}</span>
                          {(item.targetType === "job" || item.targetType === "review") &&
                          item.targetOrganizationName ? (
                            <span className="font-normal text-[var(--text-secondary)]">
                              {" "}
                              · {item.targetOrganizationName}
                            </span>
                          ) : null}
                        </p>
                      ) : (
                        <p className="line-clamp-1 text-xs text-[var(--text-secondary)]">
                          {item.descriptionPlain}
                        </p>
                      )}
                    </div>
                  </td>

                  <td className="px-4 py-3">
                    <ReportPrioritySignalsCell item={item} activeTargetId={targetId} />
                  </td>

                  <td className="whitespace-nowrap px-4 py-3">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-sm font-medium text-[var(--text-primary)]">
                        {item.reporterName ?? t("adminFull.report.guestShort")}
                      </span>
                      <span className="text-xs text-[var(--text-muted)] tabular-nums">
                        {formatVnDateTime(item.createdAt)}
                      </span>
                    </div>
                  </td>

                  <td className="whitespace-nowrap px-4 py-3">
                    <Badge variant={getReportStatusBadgeVariant(item.status)}>
                      {getReportStatusLabel(item.status, t)}
                    </Badge>
                  </td>

                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => openDrawerFor(item)}
                      >
                        {t("adminOps.triageAction")}
                      </Button>
                      {item.moderationHref ? (
                        <Link
                          href={item.moderationHref}
                          aria-label={t("adminFull.report.openInModeration")}
                          title={t("adminFull.report.openInModeration")}
                          className={cn(
                            buttonVariants({ variant: "ghost", size: "icon" }),
                            "h-8 w-8 text-[var(--text-secondary)]",
                          )}
                        >
                          <ExternalLink className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        </Link>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </AdminQueueTableRegion>

          <div className="flex flex-col gap-2.5 md:hidden">
            {items.map((item) => {
              const isHighPriority = isHighPriorityReportType(item.type);
              const isSelected = selectedReportId === item.id;

              return (
                <div
                  key={item.id}
                  data-queue-row=""
                  data-queue-item-id={item.id}
                  onClick={(event) => handleRowClick(event, item)}
                  className={cn(
                    "cursor-pointer rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 transition-colors duration-150 hover:border-[var(--border-strong)]",
                    isSelected ? "border-[var(--accent-sky)] bg-[var(--accent-sky-soft)]/20" : undefined,
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge
                      variant={isHighPriority ? "danger" : "sky"}
                      className="text-[11px]"
                    >
                      {getCompactReportTypeLabel(item.type, t)}
                    </Badge>
                    <Badge variant={getReportStatusBadgeVariant(item.status)} className="text-[11px]">
                      {getReportStatusLabel(item.status, t)}
                    </Badge>
                  </div>

                  <div className="mt-2 min-w-0">
                    {item.targetTitle ? (
                      <p className="line-clamp-1 text-sm font-medium text-[var(--text-primary)]">
                        <span>{item.targetTitle}</span>
                        {(item.targetType === "job" || item.targetType === "review") &&
                        item.targetOrganizationName ? (
                          <span className="font-normal text-[var(--text-secondary)]">
                            {" "}
                            · {item.targetOrganizationName}
                          </span>
                        ) : null}
                      </p>
                    ) : (
                      <p className="line-clamp-1 text-xs text-[var(--text-secondary)]">
                        {item.descriptionPlain}
                      </p>
                    )}
                  </div>

                  <div className="mt-2">
                    <ReportPrioritySignalsCell item={item} activeTargetId={targetId} />
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-2.5">
                    <div className="min-w-0 text-xs text-[var(--text-muted)]">
                      <span className="font-medium text-[var(--text-secondary)]">
                        {item.reporterName ?? t("adminFull.report.guestShort")}
                      </span>
                      <span className="tabular-nums"> · {formatVnDateTime(item.createdAt)}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => openDrawerFor(item)}
                      >
                        {t("adminOps.triageAction")}
                      </Button>
                      {item.moderationHref ? (
                        <Link
                          href={item.moderationHref}
                          aria-label={t("adminFull.report.openInModeration")}
                          title={t("adminFull.report.openInModeration")}
                          className={cn(
                            buttonVariants({ variant: "ghost", size: "icon" }),
                            "h-8 w-8 text-[var(--text-secondary)]",
                          )}
                        >
                          <ExternalLink className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        </Link>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      <AdminQueuePagination
        ariaLabel={t("adminFull.report.paginationAria")}
        page={page}
        totalPages={totalPages}
        total={total}
        prevHref={buildReportsHref(activeStatus, activeType, Math.max(1, page - 1), targetId)}
        nextHref={buildReportsHref(
          activeStatus,
          activeType,
          Math.min(totalPages, page + 1),
          targetId,
        )}
      />

      <ReportDetailDrawer
        item={activeItem}
        open={Boolean(activeItem)}
        onOpenChange={handleDrawerOpenChange}
        draft={activeItem ? getDraft(activeItem) : null}
        isBusy={activeItem ? busyId === activeItem.id : false}
        feedback={activeItem ? feedbackById[activeItem.id] : undefined}
        targetId={targetId}
        currentIndex={currentIndex}
        total={items.length}
        isCompletedFallback={isCompletedFallback}
        hasNextAvailable={items.length > 0}
        onPrev={() => {
          if (currentIndex > 0) {
            const prevItem = items[currentIndex - 1];
            if (prevItem) {
              openDrawerFor(prevItem);
            }
          }
        }}
        onNext={() => {
          if (currentIndex >= 0 && currentIndex < items.length - 1) {
            const nextItem = items[currentIndex + 1];
            if (nextItem) {
              openDrawerFor(nextItem);
            }
          }
        }}
        onSelectNextAfterComplete={() => {
          const firstItem = items[0];
          if (firstItem) {
            openDrawerFor(firstItem);
          }
        }}
        onUpdateDraft={(patch) => {
          if (activeItem) {
            updateDraft(activeItem, patch);
          }
        }}
        onSaveReport={() => {
          if (activeItem) {
            void handleSaveReport(activeItem);
          }
        }}
        onBulkClosed={() => {
          if (activeItem) {
            handleBulkClosed(activeItem);
          }
        }}
      />
    </div>
  );
}
