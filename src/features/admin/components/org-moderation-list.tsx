"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Building2,
  CheckCircle2,
  RotateCcw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { CompanyLogo } from "@/components/companies/company-logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  approveOrganizationAction,
  type AdminActionResult,
} from "@/features/admin/actions";
import type { OrgKybFlagSeverity } from "@/features/admin/ai-types";
import {
  AdminCompactRiskPills,
  AdminFeedbackBanner,
  AdminQueueFilterBar,
  AdminQueuePagination,
  AdminQueueTableRegion,
  AdminQueueTargetBanner,
  isInteractiveRowTarget,
  type AdminQueueTableHeader,
  type AdminRiskPillItem,
} from "@/features/admin/components/admin-queue-primitives";
import {
  getOrgStatusBadge,
  OrgDetailDrawer,
  type OrgRowFeedback,
} from "@/features/admin/components/org-detail-drawer";
import type { AdminOrganizationListItem } from "@/features/admin/queries";
import type { OrgStatusFilter } from "@/features/admin/schemas";
import {
  DAILY_TALENT_INVITE_CAP,
  FREE_ACTIVE_JOB_LIMIT,
  FREE_MONTHLY_PUBLISH_CAP,
} from "@/lib/constants";
import { formatVnDateTime } from "@/lib/datetime";
import { useI18n } from "@/components/i18n/locale-provider";
import type { Translator } from "@/lib/i18n";
import { formatCityLabel } from "@/lib/locations";
import { toSafeHttpUrl } from "@/lib/safe-url";
import { cn } from "@/lib/utils";

export interface OrgModerationListProps {
  organizations: AdminOrganizationListItem[];
  activeStatus: NonNullable<OrgStatusFilter>;
  pendingCount: number;
  query?: string;
  targetId?: string | null;
  total?: number;
  page?: number;
  pageSize?: number;
}

const KYB_SEVERITY_ORDER: Record<OrgKybFlagSeverity, number> = {
  critical: 0,
  high: 1,
  warning: 2,
  info: 3,
};

function getKybPillVariant(severity: OrgKybFlagSeverity): AdminRiskPillItem["variant"] {
  switch (severity) {
    case "critical":
      return "danger";
    case "high":
      return "coral";
    case "warning":
      return "warning";
    case "info":
      return "outline";
  }
}

function buildOrgRiskPills(
  org: AdminOrganizationListItem,
  hasUnsafeWebsiteUrl: boolean,
  t: Translator
): AdminRiskPillItem[] {
  const sortedFlags = [...(org.kybTier0?.flags ?? [])].sort(
    (a, b) => KYB_SEVERITY_ORDER[a.severity] - KYB_SEVERITY_ORDER[b.severity]
  );

  const pills: AdminRiskPillItem[] = sortedFlags.map((flag) => ({
    key: flag.code,
    label: flag.label,
    variant: getKybPillVariant(flag.severity),
    title: flag.detail,
  }));

  if (hasUnsafeWebsiteUrl) {
    const firstNonCriticalIndex = pills.findIndex(
      (pill) => pill.variant !== "danger" && pill.variant !== "coral"
    );
    const unsafePill: AdminRiskPillItem = {
      key: "unsafe_website_url",
      label: t("securityWarnings.unsafeWebsiteUrl"),
      variant: "danger",
      title: t("securityWarnings.unsafeWebsiteUrl"),
    };
    if (firstNonCriticalIndex === -1) {
      pills.push(unsafePill);
    } else {
      pills.splice(firstNonCriticalIndex, 0, unsafePill);
    }
  }

  return pills;
}

function hasCustomQuota(org: AdminOrganizationListItem): boolean {
  return (
    org.freeActiveJobLimit !== FREE_ACTIVE_JOB_LIMIT ||
    org.freeMonthlyPublishCap !== FREE_MONTHLY_PUBLISH_CAP ||
    org.dailyTalentInviteCap !== DAILY_TALENT_INVITE_CAP
  );
}

function buildOrganizationsHref(params: {
  status: NonNullable<OrgStatusFilter>;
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
  return `/admin/organizations?${qs.toString()}`;
}

export function OrgModerationList({
  organizations,
  activeStatus,
  pendingCount,
  query = "",
  targetId = null,
  total,
  page = 1,
  pageSize = 20,
}: OrgModerationListProps) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const orgFilterTabs = React.useMemo<
    ReadonlyArray<{ value: NonNullable<OrgStatusFilter>; label: string }>
  >(
    () => [
      { value: "pending", label: t("adminUi.statusPending") },
      { value: "verified", label: t("adminUi.statusVerified") },
      { value: "rejected", label: t("adminUi.statusRejected") },
      { value: "suspended", label: t("adminUi.statusSuspended") },
      { value: "all", label: t("adminUi.statusAll") },
    ],
    [t]
  );
  const orgTableHeaders = React.useMemo<ReadonlyArray<AdminQueueTableHeader>>(
    () => [
      { key: "org", label: t("adminUi.orgColName") },
      { key: "legal", label: t("adminUi.orgColLegal") },
      { key: "status", label: t("adminUi.orgColStatusKyb") },
      { key: "updated", label: t("adminUi.orgColUpdated") },
      { key: "actions", label: t("adminUi.colActions"), align: "right" },
    ],
    [t]
  );
  const [searchInput, setSearchInput] = React.useState(query);
  const [busyOrgId, setBusyOrgId] = React.useState<string | null>(null);
  const [feedbackByOrg, setFeedbackByOrg] = React.useState<Record<string, OrgRowFeedback>>({});
  const initialTargetOrg = targetId
    ? organizations.find((org) => org.id === targetId) ?? null
    : null;
  const [selectedOrgId, setSelectedOrgId] = React.useState<string | null>(
    initialTargetOrg?.id ?? null
  );
  const [completedSnapshot, setCompletedSnapshot] =
    React.useState<AdminOrganizationListItem | null>(initialTargetOrg);
  const [lastAutoTargetId, setLastAutoTargetId] = React.useState<string | null>(
    initialTargetOrg ? targetId : null
  );

  if (targetId && targetId !== lastAutoTargetId) {
    const matched = organizations.find((org) => org.id === targetId);
    if (matched) {
      setLastAutoTargetId(targetId);
      setSelectedOrgId(matched.id);
      setCompletedSnapshot(matched);
    }
  }

  const effectiveTotal = total ?? organizations.length;
  const totalPages = Math.max(1, Math.ceil(effectiveTotal / pageSize));

  const liveSelectedIndex = selectedOrgId
    ? organizations.findIndex((item) => item.id === selectedOrgId)
    : -1;
  const liveSelectedOrg = liveSelectedIndex >= 0 ? organizations[liveSelectedIndex]! : null;

  const activeDrawerOrg =
    liveSelectedOrg ??
    (completedSnapshot && completedSnapshot.id === selectedOrgId ? completedSnapshot : null);
  const isDetachedFromList = Boolean(selectedOrgId && !liveSelectedOrg && activeDrawerOrg);

  function handleSearchSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    router.push(buildOrganizationsHref({ status: activeStatus, query: searchInput, page: 1 }));
  }

  function handleResetSearch() {
    setSearchInput("");
    router.push(buildOrganizationsHref({ status: activeStatus, page: 1 }));
  }

  function handleOpenDrawer(org: AdminOrganizationListItem) {
    setSelectedOrgId(org.id);
    setCompletedSnapshot(org);
  }

  function handleCloseDrawer() {
    setSelectedOrgId(null);
    setCompletedSnapshot(null);
  }

  function handleRowClick(event: React.MouseEvent, org: AdminOrganizationListItem) {
    if (isInteractiveRowTarget(event.target)) {
      return;
    }
    handleOpenDrawer(org);
  }

  function handleDrawerPrev() {
    if (liveSelectedIndex > 0) {
      const prevOrg = organizations[liveSelectedIndex - 1];
      if (prevOrg) {
        handleOpenDrawer(prevOrg);
      }
    }
  }

  function handleDrawerNext() {
    if (liveSelectedIndex >= 0 && liveSelectedIndex < organizations.length - 1) {
      const nextOrg = organizations[liveSelectedIndex + 1];
      if (nextOrg) {
        handleOpenDrawer(nextOrg);
      }
    }
  }

  function handleJumpToNextAvailable() {
    const nextOrg = organizations[0];
    if (nextOrg) {
      handleOpenDrawer(nextOrg);
      return;
    }
    handleCloseDrawer();
  }

  async function executeAction(
    orgId: string,
    runner: () => Promise<AdminActionResult>,
    successMessage: string
  ): Promise<boolean> {
    setBusyOrgId(orgId);
    try {
      const result = await runner();
      if (!result.ok) {
        setFeedbackByOrg((prev) => ({
          ...prev,
          [orgId]: { type: "error", message: result.error },
        }));
        return false;
      }

      if (selectedOrgId === orgId) {
        const latestOrg = organizations.find((item) => item.id === orgId);
        if (latestOrg) {
          setCompletedSnapshot(latestOrg);
        }
      }

      setFeedbackByOrg((prev) => ({
        ...prev,
        [orgId]: { type: "success", message: successMessage },
      }));
      router.refresh();
      return true;
    } finally {
      setBusyOrgId(null);
    }
  }

  function renderRowActions(org: AdminOrganizationListItem) {
    const isBusy = busyOrgId === org.id;
    const isSuspended = org.verificationStatus === "suspended" || org.bannedAt !== null;
    const hasUnsafeWebsiteUrl =
      Boolean(org.websiteUrl?.trim()) && toSafeHttpUrl(org.websiteUrl) === null;
    const hasHighRiskKyb = (org.kybTier0?.flags ?? []).some(
      (flag) => flag.severity === "critical" || flag.severity === "high"
    );
    const canQuickApprove =
      !isSuspended &&
      org.verificationStatus !== "verified" &&
      !hasHighRiskKyb &&
      !hasUnsafeWebsiteUrl;

    if (canQuickApprove) {
      return (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <Button
            type="button"
            size="sm"
            disabled={isBusy}
            onClick={() =>
              executeAction(
                org.id,
                () => approveOrganizationAction({ organizationId: org.id }),
                t("adminFull.org.approveSuccess")
              )
            }
          >
            <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("moderation.approve")}</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => handleOpenDrawer(org)}
          >
            <span>{t("adminOps.inspectAction")}</span>
          </Button>
        </div>
      );
    }

    if (!isSuspended && org.verificationStatus === "verified") {
      return (
        <div className="flex items-center justify-end">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => handleOpenDrawer(org)}
          >
            <span>{t("adminOps.inspectAction")}</span>
          </Button>
        </div>
      );
    }

    return (
      <div className="flex items-center justify-end">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => handleOpenDrawer(org)}
        >
          <span>{t("adminOps.reviewAndActAction")}</span>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <AdminQueueFilterBar
        tabs={
          <nav
            aria-label={t("adminFull.org.statusFilterAria")}
            className="flex flex-wrap items-center gap-2"
          >
            {orgFilterTabs.map((tab) => {
              const isActive = activeStatus === tab.value;
              return (
                <Link
                  key={tab.value}
                  href={buildOrganizationsHref({ status: tab.value, query })}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors duration-150",
                    isActive
                      ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--status-success-text)]"
                      : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  )}
                >
                  <span>{tab.label}</span>
                  {tab.value === "pending" ? (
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
                aria-label={t("adminOps.searchOrgsPlaceholder")}
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder={t("adminOps.searchOrgsPlaceholder")}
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
          clearHref={buildOrganizationsHref({ status: activeStatus, query })}
        />
      ) : null}

      {organizations.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-2 py-12 text-center">
            <Building2
              className="h-8 w-8 text-[var(--text-muted)]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <p className="text-sm font-medium text-[var(--text-primary)]">
              {t("moderation.emptyQueue")}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              {t("adminFull.org.emptyHint")}
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          <AdminQueueTableRegion
            ariaLabel={t("adminFull.org.tableAria")}
            headers={orgTableHeaders}
          >
            {organizations.map((org) => {
              const statusBadge = getOrgStatusBadge(org.verificationStatus, t);
              const hasUnsafeWebsiteUrl =
                Boolean(org.websiteUrl?.trim()) && toSafeHttpUrl(org.websiteUrl) === null;
              const riskPills = buildOrgRiskPills(org, hasUnsafeWebsiteUrl, t);
              const customQuota = hasCustomQuota(org);
              const isTargeted = Boolean(targetId && org.id === targetId);
              const isSelected = selectedOrgId === org.id;
              const feedback = feedbackByOrg[org.id];
              const primaryDomain = org.verifiedEmailDomains[0];
              const extraDomainsCount = Math.max(0, org.verifiedEmailDomains.length - 1);

              return (
                <tr
                  key={org.id}
                  data-queue-row=""
                  data-queue-item-id={org.id}
                  onClick={(event) => handleRowClick(event, org)}
                  className={cn(
                    "cursor-pointer align-top transition-colors duration-150 hover:bg-[var(--bg-subtle)]/70",
                    isTargeted ? "bg-[var(--accent-coral-soft)]/30" : undefined,
                    isSelected ? "bg-[var(--accent-sky-soft)]/30" : undefined
                  )}
                >
                  <td className="px-4 py-3">
                    <div className="flex items-start gap-2.5">
                      <CompanyLogo
                        name={org.name}
                        slug={org.slug}
                        logoUrl={org.logoUrl}
                        size="sm"
                        className="mt-0.5 shrink-0"
                      />
                      <div className="flex min-w-0 flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate font-semibold text-[var(--text-primary)]">
                            {org.name}
                          </span>
                          <span className="font-mono text-[11px] text-[var(--text-muted)]">
                            /{org.slug}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {primaryDomain ? (
                            <Badge variant="sky" className="font-mono text-[11px]">
                              <ShieldCheck className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                              <span>@{primaryDomain}</span>
                              {extraDomainsCount > 0 ? <span>+{extraDomainsCount}</span> : null}
                            </Badge>
                          ) : (
                            <span className="text-xs text-[var(--text-muted)]">
                              {t("adminFull.org.domainUnverifiedCompact")}
                            </span>
                          )}
                        </div>
                        {feedback && !isSelected ? (
                          <AdminFeedbackBanner
                            type={feedback.type}
                            message={feedback.message}
                            className="mt-1"
                          />
                        ) : null}
                      </div>
                    </div>
                  </td>

                  <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">
                    <div className="flex flex-col gap-1">
                      <span className="font-medium text-[var(--text-primary)] tabular-nums">
                        {t("adminFull.org.taxCodeShort")}:{" "}
                        {org.taxCode ?? t("adminFull.common.notProvided")}
                      </span>
                      <span className="tabular-nums">
                        {org.citySlug ? `${formatCityLabel(org.citySlug, locale)} · ` : ""}
                        {t("adminFull.org.membersAndJobsCount", {
                          members: org.membersCount,
                          jobs: org.jobsCount,
                        })}
                      </span>
                      {customQuota ? (
                        <div>
                          <Badge variant="secondary" className="text-[11px]">
                            {t("adminOps.customQuotaBadge")}
                          </Badge>
                        </div>
                      ) : null}
                    </div>
                  </td>

                  <td className="px-4 py-3">
                    <div className="flex flex-col items-start gap-1.5">
                      <Badge variant={statusBadge.variant}>{statusBadge.label}</Badge>
                      <AdminCompactRiskPills pills={riskPills} maxVisible={2} />
                    </div>
                  </td>

                  <td className="whitespace-nowrap px-4 py-3 text-xs text-[var(--text-secondary)] tabular-nums">
                    {formatVnDateTime(org.updatedAt)}
                  </td>

                  <td className="px-4 py-3 text-right">{renderRowActions(org)}</td>
                </tr>
              );
            })}
          </AdminQueueTableRegion>

          <div className="flex flex-col gap-2.5 md:hidden">
            {organizations.map((org) => {
              const statusBadge = getOrgStatusBadge(org.verificationStatus, t);
              const hasUnsafeWebsiteUrl =
                Boolean(org.websiteUrl?.trim()) && toSafeHttpUrl(org.websiteUrl) === null;
              const riskPills = buildOrgRiskPills(org, hasUnsafeWebsiteUrl, t);
              const customQuota = hasCustomQuota(org);
              const isTargeted = Boolean(targetId && org.id === targetId);
              const isSelected = selectedOrgId === org.id;
              const feedback = feedbackByOrg[org.id];
              const primaryDomain = org.verifiedEmailDomains[0];

              return (
                <div
                  key={org.id}
                  data-queue-row=""
                  data-queue-item-id={org.id}
                  onClick={(event) => handleRowClick(event, org)}
                  className={cn(
                    "flex cursor-pointer flex-col gap-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 transition-colors duration-150 hover:border-[var(--border-strong)]",
                    isTargeted ? "border-[var(--accent-coral)] ring-2 ring-[var(--accent-coral)]/20" : undefined,
                    isSelected ? "border-[var(--accent-sky)]" : undefined
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <CompanyLogo
                        name={org.name}
                        slug={org.slug}
                        logoUrl={org.logoUrl}
                        size="sm"
                        className="mt-0.5 shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                          {org.name}
                        </p>
                        <p className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                          /{org.slug}
                          {primaryDomain ? ` · @${primaryDomain}` : ""}
                        </p>
                      </div>
                    </div>
                    <Badge variant={statusBadge.variant} className="shrink-0">
                      {statusBadge.label}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-secondary)] tabular-nums">
                    <span>
                      {t("adminFull.org.taxCodeShort")}:{" "}
                      {org.taxCode ?? t("adminFull.common.notProvided")}
                    </span>
                    <span>·</span>
                    <span>
                      {t("adminFull.org.membersAndJobsCount", {
                        members: org.membersCount,
                        jobs: org.jobsCount,
                      })}
                    </span>
                    {customQuota ? (
                      <Badge variant="secondary" className="text-[11px]">
                        {t("adminOps.customQuotaBadge")}
                      </Badge>
                    ) : null}
                  </div>

                  {riskPills.length > 0 ? (
                    <AdminCompactRiskPills pills={riskPills} maxVisible={2} />
                  ) : null}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-2">
                    <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                      {formatVnDateTime(org.updatedAt)}
                    </span>
                    {renderRowActions(org)}
                  </div>

                  {feedback && !isSelected ? (
                    <AdminFeedbackBanner type={feedback.type} message={feedback.message} />
                  ) : null}
                </div>
              );
            })}
          </div>
        </>
      )}

      <AdminQueuePagination
        ariaLabel={t("adminFull.org.paginationAria")}
        page={page}
        totalPages={totalPages}
        total={effectiveTotal}
        prevHref={buildOrganizationsHref({
          status: activeStatus,
          query,
          page: Math.max(1, page - 1),
        })}
        nextHref={buildOrganizationsHref({
          status: activeStatus,
          query,
          page: Math.min(totalPages, page + 1),
        })}
      />

      <OrgDetailDrawer
        org={activeDrawerOrg}
        isDetachedFromList={isDetachedFromList}
        currentIndex={liveSelectedIndex}
        total={organizations.length}
        hasNextInQueue={organizations.length > 0}
        busyOrgId={busyOrgId}
        feedback={activeDrawerOrg ? feedbackByOrg[activeDrawerOrg.id] : undefined}
        onClose={handleCloseDrawer}
        onPrev={handleDrawerPrev}
        onNext={handleDrawerNext}
        onJumpToNextAvailable={handleJumpToNextAvailable}
        onExecuteAction={executeAction}
      />
    </div>
  );
}
