"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Filter,
  RotateCcw,
  ScrollText,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  formatAuditAction,
  formatAuditTargetType,
  formatShortUuid,
} from "@/features/admin/audit-formatters";
import type { AdminAuditLogItem } from "@/features/admin/queries";
import { formatVnDateTime } from "@/lib/datetime";
import { useLocale, useT } from "@/components/i18n/locale-provider";
import type { MessageKey, Translator } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface AuditLogsFilters {
  action: string;
  targetType: string;
  actorQuery: string;
  dateFrom: string;
  dateTo: string;
}

export interface AuditLogsTableProps {
  items: AdminAuditLogItem[];
  total: number;
  page: number;
  pageSize: number;
  filters: AuditLogsFilters;
}

const TARGET_TYPE_OPTION_KEYS: ReadonlyArray<{ value: string; labelKey: MessageKey }> = [
  { value: "", labelKey: "adminUi.auditTargetAll" },
  { value: "organization", labelKey: "adminUi.auditTargetOrganization" },
  { value: "job", labelKey: "adminUi.auditTargetJob" },
  { value: "skill", labelKey: "adminUi.auditTargetSkill" },
  { value: "review", labelKey: "adminUi.auditTargetReview" },
  { value: "report_feedback", labelKey: "adminUi.auditTargetReportFeedback" },
  { value: "member", labelKey: "adminUi.auditTargetMember" },
  { value: "user", labelKey: "adminUi.auditTargetUser" },
  { value: "application", labelKey: "adminUi.auditTargetApplication" },
  { value: "offer", labelKey: "adminUi.auditTargetOffer" },
];

function formatShortIpHash(ipHash: string | null | undefined, t: Translator): string {
  if (!ipHash) {
    return t("adminOps.forensicsEmpty");
  }
  const trimmed = ipHash.trim();
  if (trimmed.length <= 16) {
    return trimmed;
  }
  return `${trimmed.slice(0, 16)}…`;
}

const SELECT_CLASS =
  "flex h-10 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] transition-colors duration-150 focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20";

function buildAuditLogsHref(filters: AuditLogsFilters, page: number): string {
  const params = new URLSearchParams();
  if (filters.action.trim()) {
    params.set("action", filters.action.trim());
  }
  if (filters.targetType.trim()) {
    params.set("targetType", filters.targetType.trim());
  }
  if (filters.actorQuery.trim()) {
    params.set("actor", filters.actorQuery.trim());
  }
  if (filters.dateFrom.trim()) {
    params.set("dateFrom", filters.dateFrom.trim());
  }
  if (filters.dateTo.trim()) {
    params.set("dateTo", filters.dateTo.trim());
  }
  if (page > 1) {
    params.set("page", String(page));
  }
  const qs = params.toString();
  return qs ? `/admin/audit-logs?${qs}` : "/admin/audit-logs";
}

export function AuditLogsTable({
  items,
  total,
  page,
  pageSize,
  filters,
}: AuditLogsTableProps) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const [action, setAction] = React.useState(filters.action);
  const [targetType, setTargetType] = React.useState(filters.targetType);
  const [actorQuery, setActorQuery] = React.useState(filters.actorQuery);
  const [dateFrom, setDateFrom] = React.useState(filters.dateFrom);
  const [dateTo, setDateTo] = React.useState(filters.dateTo);
  const [expandedIds, setExpandedIds] = React.useState<Record<string, boolean>>({});

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  function handleApplyFilters(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    router.push(
      buildAuditLogsHref(
        { action, targetType, actorQuery, dateFrom, dateTo },
        1
      )
    );
  }

  function handleResetFilters() {
    setAction("");
    setTargetType("");
    setActorQuery("");
    setDateFrom("");
    setDateTo("");
    router.push("/admin/audit-logs");
  }

  function toggleExpanded(id: string) {
    setExpandedIds((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  }

  return (
    <div className="flex flex-col gap-5">
      <form
        onSubmit={handleApplyFilters}
        className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="flex flex-col gap-1">
            <Label htmlFor="audit-filter-action">{t("adminFull.audit.filterActionLabel")}</Label>
            <Input
              id="audit-filter-action"
              value={action}
              onChange={(event) => setAction(event.target.value)}
              placeholder={t("adminOps.filterActionPlaceholder")}
            />
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="audit-filter-target-type">
              {t("adminFull.audit.filterTargetTypeLabel")}
            </Label>
            <select
              id="audit-filter-target-type"
              value={targetType}
              onChange={(event) => setTargetType(event.target.value)}
              className={SELECT_CLASS}
            >
              {TARGET_TYPE_OPTION_KEYS.map((option) => (
                <option key={option.value} value={option.value}>
                  {t(option.labelKey)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="audit-filter-actor">{t("adminFull.audit.filterActorLabel")}</Label>
            <Input
              id="audit-filter-actor"
              value={actorQuery}
              onChange={(event) => setActorQuery(event.target.value)}
              placeholder={t("adminOps.filterActorPlaceholder")}
            />
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="audit-filter-date-from">
              {t("adminFull.audit.filterDateFromLabel")}
            </Label>
            <Input
              id="audit-filter-date-from"
              type="date"
              value={dateFrom}
              onChange={(event) => setDateFrom(event.target.value)}
              className="tabular-nums"
            />
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="audit-filter-date-to">{t("adminFull.audit.filterDateToLabel")}</Label>
            <Input
              id="audit-filter-date-to"
              type="date"
              value={dateTo}
              onChange={(event) => setDateTo(event.target.value)}
              className="tabular-nums"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-3">
          <span className="text-xs text-[var(--text-muted)] tabular-nums">
            {t("adminFull.audit.totalRecordsSummary", { total, page, totalPages })}
          </span>
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={handleResetFilters}>
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("adminFull.common.reset")}</span>
            </Button>
            <Button type="submit" size="sm">
              <Filter className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("adminFull.audit.applyFiltersAction")}</span>
            </Button>
          </div>
        </div>
      </form>

      {items.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-2 py-12 text-center">
            <ScrollText
              className="h-8 w-8 text-[var(--text-muted)]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <p className="text-sm font-medium text-[var(--text-primary)]">
              {t("adminOps.emptyAuditLogs")}
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="flex flex-col gap-3 md:hidden">
            {items.map((item) => {
              const isExpanded = Boolean(expandedIds[item.id]);
              const hasMetadata =
                item.metadataJson !== null && Object.keys(item.metadataJson).length > 0;
              const hasForensics = Boolean(item.ipHash || item.userAgent);
              const hasDetails = hasMetadata || hasForensics;
              const actionDisplay = formatAuditAction(item.action, locale);
              const targetLabel = formatAuditTargetType(item.targetType, locale);
              const shortId = formatShortUuid(item.targetId);

              return (
                <Card key={item.id} className="overflow-hidden">
                  <CardContent className="flex flex-col gap-2.5 p-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge variant={actionDisplay.variant} className="text-[11px]">
                        {actionDisplay.label}
                      </Badge>
                      <span className="text-[var(--text-muted)] tabular-nums">
                        {formatVnDateTime(item.createdAt)}
                      </span>
                    </div>

                    <div className="flex flex-col gap-0.5">
                      <span className="font-medium text-[var(--text-primary)]">
                        {targetLabel}
                        {shortId ? (
                          <span
                            title={item.targetId ?? undefined}
                            className="ml-1.5 font-mono font-normal text-[var(--text-muted)]"
                          >
                            {shortId}
                          </span>
                        ) : null}
                      </span>
                      {item.organizationName ? (
                        <span className="text-[var(--text-secondary)]">
                          {t("adminFull.common.companyPrefix", { name: item.organizationName })}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-2">
                      <div className="min-w-0">
                        <span className="font-medium text-[var(--text-primary)]">
                          {item.actorName ?? t("adminFull.common.system")}
                        </span>
                        {item.actorEmail ? (
                          <span className="ml-1.5 break-all font-mono text-[11px] text-[var(--text-muted)]">
                            ({item.actorEmail})
                          </span>
                        ) : null}
                      </div>

                      {hasDetails ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          aria-expanded={isExpanded}
                          onClick={() => toggleExpanded(item.id)}
                          className="h-7 px-2 text-xs"
                        >
                          <span>
                            {isExpanded
                              ? t("adminFull.audit.hideDetails")
                              : t("adminFull.audit.showDetails")}
                          </span>
                          {isExpanded ? (
                            <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          )}
                        </Button>
                      ) : null}
                    </div>

                    {isExpanded && hasDetails ? (
                      <div className="flex flex-col gap-2">
                        <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-3 text-[11px]">
                          <p className="mb-1.5 font-semibold text-[var(--text-primary)]">
                            {t("adminOps.forensicsSectionTitle")}
                          </p>
                          <dl className="grid grid-cols-1 gap-1.5">
                            <div>
                              <dt className="text-[var(--text-muted)]">
                                {t("adminOps.forensicsIpHashLabel")}
                              </dt>
                              <dd
                                title={item.ipHash ?? undefined}
                                className="font-mono text-[var(--text-primary)]"
                              >
                                {formatShortIpHash(item.ipHash, t)}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-[var(--text-muted)]">
                                {t("adminOps.forensicsUserAgentLabel")}
                              </dt>
                              <dd className="break-all font-mono text-[var(--text-secondary)]">
                                {item.userAgent ?? t("adminOps.forensicsEmpty")}
                              </dd>
                            </div>
                          </dl>
                        </div>
                        {hasMetadata ? (
                          <pre className="max-h-64 overflow-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-3 font-mono text-[11px] leading-relaxed text-[var(--text-primary)]">
                            {JSON.stringify(item.metadataJson, null, 2)}
                          </pre>
                        ) : null}
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              );
            })}
          </div>

          <div className="hidden overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] md:block">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-secondary)]">
                    <th className="px-4 py-3">{t("adminFull.audit.colTime")}</th>
                    <th className="px-4 py-3">{t("adminFull.audit.colAction")}</th>
                    <th className="px-4 py-3">{t("adminFull.audit.colTarget")}</th>
                    <th className="px-4 py-3">{t("adminFull.audit.colActor")}</th>
                    <th className="px-4 py-3 text-right">Metadata</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-default)]">
                  {items.map((item) => {
                    const isExpanded = Boolean(expandedIds[item.id]);
                    const hasMetadata =
                      item.metadataJson !== null && Object.keys(item.metadataJson).length > 0;
                    const hasForensics = Boolean(item.ipHash || item.userAgent);
                    const hasDetails = hasMetadata || hasForensics;
                    const actionDisplay = formatAuditAction(item.action, locale);
                    const targetLabel = formatAuditTargetType(item.targetType, locale);
                    const shortId = formatShortUuid(item.targetId);

                    return (
                      <React.Fragment key={item.id}>
                        <tr className="align-top transition-colors duration-150 hover:bg-[var(--bg-subtle)]/50">
                          <td className="whitespace-nowrap px-4 py-3 text-xs text-[var(--text-secondary)] tabular-nums">
                            {formatVnDateTime(item.createdAt)}
                          </td>
                          <td className="px-4 py-3">
                            <Badge variant={actionDisplay.variant} className="text-[11px]">
                              {actionDisplay.label}
                            </Badge>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-col gap-0.5">
                              <span className="text-xs font-medium text-[var(--text-primary)]">
                                {targetLabel}
                              </span>
                              {shortId ? (
                                <span
                                  title={item.targetId ?? undefined}
                                  className="font-mono text-[11px] text-[var(--text-muted)]"
                                >
                                  {shortId}
                                </span>
                              ) : null}
                              {item.organizationName ? (
                                <span className="text-xs text-[var(--text-secondary)]">
                                  {t("adminFull.common.companyPrefix", {
                                    name: item.organizationName,
                                  })}
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-col gap-0.5">
                              <span className="text-xs font-medium text-[var(--text-primary)]">
                                {item.actorName ?? t("adminFull.common.system")}
                              </span>
                              {item.actorEmail ? (
                                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                                  {item.actorEmail}
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right">
                            {hasDetails ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                aria-expanded={isExpanded}
                                onClick={() => toggleExpanded(item.id)}
                              >
                                <span>
                                  {isExpanded
                                    ? t("adminFull.audit.hideJson")
                                    : t("adminFull.audit.showJson")}
                                </span>
                                {isExpanded ? (
                                  <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                ) : (
                                  <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                )}
                              </Button>
                            ) : (
                              <span className="text-xs text-[var(--text-muted)]">—</span>
                            )}
                          </td>
                        </tr>

                        {isExpanded && hasDetails ? (
                          <tr className="bg-[var(--bg-subtle)]/60">
                            <td colSpan={5} className="px-4 py-3">
                              <div className="flex flex-col gap-3">
                                <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 text-xs">
                                  <p className="mb-2 font-semibold text-[var(--text-primary)]">
                                    {t("adminOps.forensicsSectionTitle")}
                                  </p>
                                  <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                    <div>
                                      <dt className="text-[11px] text-[var(--text-muted)]">
                                        {t("adminOps.forensicsIpHashLabel")}
                                      </dt>
                                      <dd
                                        title={item.ipHash ?? undefined}
                                        className="mt-0.5 font-mono text-xs text-[var(--text-primary)]"
                                      >
                                        {formatShortIpHash(item.ipHash, t)}
                                      </dd>
                                    </div>
                                    <div>
                                      <dt className="text-[11px] text-[var(--text-muted)]">
                                        {t("adminOps.forensicsUserAgentLabel")}
                                      </dt>
                                      <dd className="mt-0.5 break-all font-mono text-xs text-[var(--text-secondary)]">
                                        {item.userAgent ?? t("adminOps.forensicsEmpty")}
                                      </dd>
                                    </div>
                                  </dl>
                                </div>

                                {hasMetadata ? (
                                  <pre className="max-h-72 overflow-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 font-mono text-xs leading-relaxed text-[var(--text-primary)]">
                                    {JSON.stringify(item.metadataJson, null, 2)}
                                  </pre>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        ) : null}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {totalPages > 1 ? (
        <nav
          aria-label={t("adminFull.audit.paginationAria")}
          className="flex items-center justify-between gap-2"
        >
          <Link
            href={buildAuditLogsHref(filters, Math.max(1, page - 1))}
            aria-disabled={page <= 1}
            className={cn(
              buttonVariants({ variant: "outline", size: "sm" }),
              page <= 1 ? "pointer-events-none opacity-50" : undefined
            )}
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("adminFull.common.prevPage")}</span>
          </Link>

          <span className="text-xs text-[var(--text-secondary)] tabular-nums">
            {t("adminFull.common.pageOf", { page, totalPages })}
          </span>

          <Link
            href={buildAuditLogsHref(filters, Math.min(totalPages, page + 1))}
            aria-disabled={page >= totalPages}
            className={cn(
              buttonVariants({ variant: "outline", size: "sm" }),
              page >= totalPages ? "pointer-events-none opacity-50" : undefined
            )}
          >
            <span>{t("adminFull.common.nextPage")}</span>
            <ChevronRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </Link>
        </nav>
      ) : null}
    </div>
  );
}
