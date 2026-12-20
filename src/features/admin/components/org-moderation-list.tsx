"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Ban,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  Globe,
  Hash,
  Info,
  MapPin,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  User,
  Users,
  XCircle,
} from "lucide-react";
import { CompanyLogo } from "@/components/companies/company-logo";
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
  approveOrganizationAction,
  rejectOrganizationAction,
  suspendOrganizationAction,
  unbanOrganizationAction,
  type AdminActionResult,
} from "@/features/admin/actions";
import { updateOrganizationQuotaAction } from "@/features/admin/ops-actions";
import { AdminReasonAssistBar } from "@/features/admin/components/admin-reason-assist-bar";
import { OrgKybPanel } from "@/features/admin/components/org-kyb-panel";
import type { AdminOrganizationListItem } from "@/features/admin/queries";
import type { OrgStatusFilter } from "@/features/admin/schemas";
import type { CompanyModel, CompanySize, OrgVerificationStatus } from "@/db/schema";
import { ADMIN_MAX_QUOTA_LIMIT } from "@/lib/constants";
import { formatVnDateTime } from "@/lib/datetime";
import { t } from "@/lib/i18n";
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

type ReasonMode = "reject" | "suspend";

interface ReasonDraft {
  orgId: string;
  mode: ReasonMode;
  value: string;
  error: string | null;
}

interface QuotaDraft {
  orgId: string;
  freeActiveJobLimit: string;
  freeMonthlyPublishCap: string;
  dailyTalentInviteCap: string;
  reason: string;
  error: string | null;
}

interface RowFeedback {
  type: "success" | "error";
  message: string;
}

const ORG_FILTER_TABS: ReadonlyArray<{
  value: NonNullable<OrgStatusFilter>;
  label: string;
}> = [
  { value: "pending", label: "Chờ duyệt" },
  { value: "verified", label: "Đã xác thực" },
  { value: "rejected", label: "Từ chối" },
  { value: "suspended", label: "Tạm khóa" },
  { value: "all", label: "Tất cả" },
];

const COMPANY_MODEL_LABELS: Record<CompanyModel, string> = {
  product: "Product",
  outsourcing: "Outsourcing",
  startup: "Startup",
  enterprise: "Enterprise",
};

const COMPANY_SIZE_LABELS: Record<CompanySize, string> = {
  "1_49": "1 – 49 nhân sự",
  "50_149": "50 – 149 nhân sự",
  "150_499": "150 – 499 nhân sự",
  "500_999": "500 – 999 nhân sự",
  "1000_plus": "Trên 1.000 nhân sự",
};

function getOrgStatusBadge(status: OrgVerificationStatus): {
  variant: "warning" | "success" | "danger" | "outline";
  label: string;
} {
  switch (status) {
    case "pending":
      return { variant: "warning", label: t("verification.statuses.pending") };
    case "verified":
      return { variant: "success", label: t("verification.statuses.verified") };
    case "rejected":
      return { variant: "danger", label: t("verification.statuses.rejected") };
    case "suspended":
      return { variant: "danger", label: t("verification.statuses.suspended") };
    default:
      return { variant: "outline", label: t("verification.statuses.unverified") };
  }
}

function normalizeLocationCompare(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/\btp\.?\s*/g, "")
    .replace(/\s+/g, " ");
}

function formatOrgAddressWithCity(
  address: string | null | undefined,
  citySlug: string | null | undefined
): string {
  const trimmedAddress = address?.trim() || "";
  const cityLabel = citySlug ? formatCityLabel(citySlug) : "";

  if (trimmedAddress && cityLabel) {
    const normalizedAddress = normalizeLocationCompare(trimmedAddress);
    const normalizedCity = normalizeLocationCompare(cityLabel);
    if (normalizedCity && normalizedAddress.includes(normalizedCity)) {
      return trimmedAddress;
    }
    return `${trimmedAddress}, ${cityLabel}`;
  }

  return trimmedAddress || cityLabel || "Chưa cập nhật";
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
  const router = useRouter();
  const [searchInput, setSearchInput] = React.useState(query);
  const [busyOrgId, setBusyOrgId] = React.useState<string | null>(null);
  const [reasonDraft, setReasonDraft] = React.useState<ReasonDraft | null>(null);
  const [quotaDraft, setQuotaDraft] = React.useState<QuotaDraft | null>(null);
  const [feedbackByOrg, setFeedbackByOrg] = React.useState<Record<string, RowFeedback>>({});
  const [previewOrg, setPreviewOrg] = React.useState<AdminOrganizationListItem | null>(null);

  const effectiveTotal = total ?? organizations.length;
  const totalPages = Math.max(1, Math.ceil(effectiveTotal / pageSize));

  function handleSearchSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    router.push(buildOrganizationsHref({ status: activeStatus, query: searchInput, page: 1 }));
  }

  function handleResetSearch() {
    setSearchInput("");
    router.push(buildOrganizationsHref({ status: activeStatus, page: 1 }));
  }

  async function executeAction(
    orgId: string,
    runner: () => Promise<AdminActionResult>,
    successMessage: string
  ) {
    setBusyOrgId(orgId);
    try {
      const result = await runner();
      if (!result.ok) {
        setFeedbackByOrg((prev) => ({
          ...prev,
          [orgId]: { type: "error", message: result.error },
        }));
        return;
      }

      setReasonDraft((prev) => (prev?.orgId === orgId ? null : prev));
      setFeedbackByOrg((prev) => ({
        ...prev,
        [orgId]: { type: "success", message: successMessage },
      }));
      router.refresh();
    } finally {
      setBusyOrgId(null);
    }
  }

  function handleOpenReasonForm(orgId: string, mode: ReasonMode) {
    setQuotaDraft((prev) => (prev?.orgId === orgId ? null : prev));
    setReasonDraft({ orgId, mode, value: "", error: null });
  }

  function handleOpenQuotaForm(org: AdminOrganizationListItem) {
    setReasonDraft((prev) => (prev?.orgId === org.id ? null : prev));
    setQuotaDraft({
      orgId: org.id,
      freeActiveJobLimit: String(org.freeActiveJobLimit),
      freeMonthlyPublishCap: String(org.freeMonthlyPublishCap),
      dailyTalentInviteCap: String(org.dailyTalentInviteCap),
      reason: "",
      error: null,
    });
  }

  async function handleConfirmQuota() {
    if (!quotaDraft) {
      return;
    }

    const activeLimit = Number(quotaDraft.freeActiveJobLimit);
    const monthlyCap = Number(quotaDraft.freeMonthlyPublishCap);
    const dailyInviteCap = Number(quotaDraft.dailyTalentInviteCap);
    const trimmedReason = quotaDraft.reason.trim();

    const isValidQuota = (val: number) =>
      Number.isInteger(val) && val >= 0 && val <= ADMIN_MAX_QUOTA_LIMIT;

    if (!isValidQuota(activeLimit) || !isValidQuota(monthlyCap) || !isValidQuota(dailyInviteCap)) {
      setQuotaDraft({
        ...quotaDraft,
        error: `Các hạn mức phải là số nguyên từ 0 đến ${ADMIN_MAX_QUOTA_LIMIT}.`,
      });
      return;
    }

    if (trimmedReason.length < 3) {
      setQuotaDraft({
        ...quotaDraft,
        error: "Vui lòng nhập lý do điều chỉnh tối thiểu 3 ký tự.",
      });
      return;
    }

    setBusyOrgId(quotaDraft.orgId);
    try {
      const result = await updateOrganizationQuotaAction({
        organizationId: quotaDraft.orgId,
        freeActiveJobLimit: activeLimit,
        freeMonthlyPublishCap: monthlyCap,
        dailyTalentInviteCap: dailyInviteCap,
        reason: trimmedReason,
      });

      if (!result.ok) {
        setQuotaDraft({
          ...quotaDraft,
          error: result.error,
        });
        return;
      }

      setQuotaDraft(null);
      setFeedbackByOrg((prev) => ({
        ...prev,
        [quotaDraft.orgId]: {
          type: "success",
          message: "Đã cập nhật hạn mức doanh nghiệp và ghi nhật ký kiểm toán.",
        },
      }));
      router.refresh();
    } finally {
      setBusyOrgId(null);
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
        reasonDraft.orgId,
        () => rejectOrganizationAction({ organizationId: reasonDraft.orgId, reason: trimmed }),
        "Đã từ chối hồ sơ doanh nghiệp và ghi nhật ký kiểm toán."
      );
      return;
    }

    await executeAction(
      reasonDraft.orgId,
      () => suspendOrganizationAction({ organizationId: reasonDraft.orgId, reason: trimmed }),
      "Đã tạm khóa doanh nghiệp và tạm dừng các tin đang hiển thị."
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
        <p>{t("moderation.reactivationSafetyNote")}</p>
      </div>

      <div className="flex flex-col gap-3 border-b border-[var(--border-default)] pb-3">
        <nav
          aria-label="Lọc trạng thái doanh nghiệp"
          className="flex flex-wrap items-center gap-2"
        >
          {ORG_FILTER_TABS.map((tab) => {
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

        <form onSubmit={handleSearchSubmit} className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1 sm:max-w-md">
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
            href={buildOrganizationsHref({ status: activeStatus, query })}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            {t("adminOps.clearTargetFilterAction")}
          </Link>
        </div>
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
              Chuyển sang tab trạng thái khác để xem toàn bộ danh sách doanh nghiệp.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="flex flex-col gap-4">
          {organizations.map((org) => {
            const statusBadge = getOrgStatusBadge(org.verificationStatus);
            const safeWebsiteUrl = toSafeHttpUrl(org.websiteUrl);
            const hasUnsafeWebsiteUrl = Boolean(org.websiteUrl?.trim()) && safeWebsiteUrl === null;
            const isBusy = busyOrgId === org.id;
            const isSuspended = org.verificationStatus === "suspended" || org.bannedAt !== null;
            const activeReasonForm = reasonDraft?.orgId === org.id ? reasonDraft : null;
            const activeQuotaForm = quotaDraft?.orgId === org.id ? quotaDraft : null;
            const feedback = feedbackByOrg[org.id];

            const isTargeted = Boolean(targetId && org.id === targetId);

            return (
              <Card
                key={org.id}
                className={cn(
                  "transition-colors duration-150 hover:border-[var(--border-strong)]",
                  isTargeted ? "border-[var(--accent-coral)] ring-2 ring-[var(--accent-coral)]/25" : undefined
                )}
              >
                <CardContent className="flex flex-col gap-4 p-5">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="flex items-start gap-3">
                      <CompanyLogo
                        name={org.name}
                        slug={org.slug}
                        logoUrl={org.logoUrl}
                        size="md"
                        className="mt-0.5"
                      />
                      <div className="flex min-w-0 flex-col gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-base font-semibold text-[var(--text-primary)]">
                            {org.name}
                          </h2>
                          <span className="font-mono text-xs text-[var(--text-muted)]">
                            /{org.slug}
                          </span>
                          <Badge variant={statusBadge.variant}>{statusBadge.label}</Badge>
                        </div>

                        {org.owner ? (
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--text-secondary)]">
                            <span className="inline-flex items-center gap-1">
                              <User
                                className="h-3.5 w-3.5 text-[var(--text-muted)]"
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                              <span>Chủ sở hữu:</span>
                              <span className="font-medium text-[var(--text-primary)]">
                                {org.owner.name}
                              </span>
                            </span>
                            <span className="font-mono text-[11px] text-[var(--text-muted)]">
                              ({org.owner.email})
                            </span>
                          </div>
                        ) : null}

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--text-secondary)]">
                        {org.citySlug ? (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
                            <span>{formatCityLabel(org.citySlug)}</span>
                          </span>
                        ) : null}

                        <span className="inline-flex items-center gap-1">
                          <Hash className="h-3.5 w-3.5 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
                          <span>MST:</span>
                          <span className="font-medium text-[var(--text-primary)] tabular-nums">
                            {org.taxCode ?? "Chưa cung cấp"}
                          </span>
                        </span>

                        {safeWebsiteUrl ? (
                          <a
                            href={safeWebsiteUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[var(--accent-sky-hover)] hover:text-[var(--accent-sky-text)] hover:underline"
                          >
                            <Globe className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            <span>{safeWebsiteUrl.replace(/^https?:\/\//, "")}</span>
                            <ExternalLink className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                          </a>
                        ) : hasUnsafeWebsiteUrl ? (
                          <Badge variant="danger" className="text-[11px]">
                            <AlertCircle className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            <span>{t("securityWarnings.unsafeWebsiteUrl")}</span>
                          </Badge>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                            <Globe className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            <span>Chưa có website</span>
                          </span>
                        )}

                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Users className="h-3.5 w-3.5 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
                          <span>
                            {org.membersCount} thành viên · {org.jobsCount} tin
                          </span>
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        {org.verifiedEmailDomains.length > 0 ? (
                          org.verifiedEmailDomains.map((domain) => (
                            <Badge key={domain} variant="sky" className="font-mono text-[11px]">
                              <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                              <span>@{domain}</span>
                            </Badge>
                          ))
                        ) : (
                          <Badge variant="outline" className="text-[11px] text-[var(--text-muted)]">
                            Chưa xác minh tên miền email
                          </Badge>
                        )}
                        <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                          Cập nhật: {formatVnDateTime(org.updatedAt)}
                        </span>
                      </div>

                      <div
                        className="flex flex-wrap items-center gap-1.5 pt-1"
                        aria-label="Hạn mức doanh nghiệp hiện tại"
                      >
                        <Badge variant="outline" className="text-[11px] tabular-nums">
                          Tin đang mở: {org.freeActiveJobLimit}
                        </Badge>
                        <Badge variant="outline" className="text-[11px] tabular-nums">
                          Đăng trong 30 ngày: {org.freeMonthlyPublishCap}
                        </Badge>
                        <Badge variant="outline" className="text-[11px] tabular-nums">
                          Lời mời ứng viên/ngày: {org.dailyTalentInviteCap}
                        </Badge>
                      </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setPreviewOrg(org)}
                      >
                        <FileText className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        <span>Xem hồ sơ doanh nghiệp</span>
                      </Button>

                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() => handleOpenQuotaForm(org)}
                      >
                        <SlidersHorizontal
                          className="h-4 w-4"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>Điều chỉnh hạn mức</span>
                      </Button>
                      {!isSuspended && org.verificationStatus !== "verified" ? (
                        <Button
                          size="sm"
                          disabled={isBusy}
                          onClick={() =>
                            executeAction(
                              org.id,
                              () => approveOrganizationAction({ organizationId: org.id }),
                              "Đã phê duyệt doanh nghiệp thành công."
                            )
                          }
                        >
                          <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                          <span>{t("moderation.approve")}</span>
                        </Button>
                      ) : null}

                      {!isSuspended &&
                      org.verificationStatus !== "rejected" &&
                      org.verificationStatus !== "verified" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => handleOpenReasonForm(org.id, "reject")}
                        >
                          <XCircle className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                          <span>{t("moderation.reject")}</span>
                        </Button>
                      ) : null}

                      {!isSuspended ? (
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={isBusy}
                          onClick={() => handleOpenReasonForm(org.id, "suspend")}
                        >
                          <Ban className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                          <span>{t("moderation.suspend")}</span>
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() =>
                            executeAction(
                              org.id,
                              () => unbanOrganizationAction({ organizationId: org.id }),
                              "Đã mở khóa doanh nghiệp (các tin HR tự tạm dừng, tuyển đủ hoặc hết hạn được giữ nguyên)."
                            )
                          }
                        >
                          <RotateCcw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                          <span>{t("moderation.unban")}</span>
                        </Button>
                      )}
                    </div>
                  </div>

                  <OrgKybPanel organizationId={org.id} kybTier0={org.kybTier0} />

                  {org.banReason ? (
                    <div className="rounded-lg border border-[var(--status-danger)]/20 bg-[var(--status-danger-soft)] px-3 py-2 text-xs text-[var(--status-danger-text)]">
                      <span className="font-semibold">Lý do kiểm duyệt / khóa gần nhất: </span>
                      <span>{org.banReason}</span>
                    </div>
                  ) : null}

                  {activeReasonForm ? (
                    <div className="flex flex-col gap-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] p-3.5">
                      <Label htmlFor={`org-reason-${org.id}`}>
                        {t("moderation.reasonLabel")} (
                        {activeReasonForm.mode === "reject" ? "Từ chối" : "Tạm khóa"})
                      </Label>
                      <AdminReasonAssistBar
                        targetType="organization"
                        targetId={org.id}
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
                        id={`org-reason-${org.id}`}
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
                          variant={activeReasonForm.mode === "suspend" ? "destructive" : "default"}
                          disabled={isBusy}
                          onClick={handleConfirmReason}
                        >
                          <span>
                            {activeReasonForm.mode === "reject"
                              ? "Xác nhận từ chối"
                              : "Xác nhận tạm khóa"}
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

                  {activeQuotaForm ? (
                    <div className="flex flex-col gap-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] p-4">
                      <div className="flex flex-col gap-0.5">
                        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                          {t("adminOps.quotaDialogTitle")}
                        </h3>
                        <p className="text-xs text-[var(--text-secondary)]">
                          Mọi thay đổi hạn mức được áp dụng ngay lập tức và lưu vết trong Nhật ký kiểm toán.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div className="flex flex-col gap-1.5">
                          <Label htmlFor={`quota-active-${org.id}`}>
                            {t("adminOps.quotaActiveJobsLabel")}
                          </Label>
                          <Input
                            id={`quota-active-${org.id}`}
                            type="number"
                            min={0}
                            max={ADMIN_MAX_QUOTA_LIMIT}
                            value={activeQuotaForm.freeActiveJobLimit}
                            onChange={(event) =>
                              setQuotaDraft({
                                ...activeQuotaForm,
                                freeActiveJobLimit: event.target.value,
                                error: null,
                              })
                            }
                            className="tabular-nums"
                          />
                        </div>

                        <div className="flex flex-col gap-1.5">
                          <Label htmlFor={`quota-monthly-${org.id}`}>
                            {t("adminOps.quotaMonthlyPublishLabel")}
                          </Label>
                          <Input
                            id={`quota-monthly-${org.id}`}
                            type="number"
                            min={0}
                            max={ADMIN_MAX_QUOTA_LIMIT}
                            value={activeQuotaForm.freeMonthlyPublishCap}
                            onChange={(event) =>
                              setQuotaDraft({
                                ...activeQuotaForm,
                                freeMonthlyPublishCap: event.target.value,
                                error: null,
                              })
                            }
                            className="tabular-nums"
                          />
                        </div>

                        <div className="flex flex-col gap-1.5">
                          <Label htmlFor={`quota-invites-${org.id}`}>
                            {t("adminOps.quotaDailyInvitesLabel")}
                          </Label>
                          <Input
                            id={`quota-invites-${org.id}`}
                            type="number"
                            min={0}
                            max={ADMIN_MAX_QUOTA_LIMIT}
                            value={activeQuotaForm.dailyTalentInviteCap}
                            onChange={(event) =>
                              setQuotaDraft({
                                ...activeQuotaForm,
                                dailyTalentInviteCap: event.target.value,
                                error: null,
                              })
                            }
                            className="tabular-nums"
                          />
                        </div>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor={`quota-reason-${org.id}`}>
                          {t("adminOps.quotaReasonLabel")}
                        </Label>
                        <Input
                          id={`quota-reason-${org.id}`}
                          value={activeQuotaForm.reason}
                          onChange={(event) =>
                            setQuotaDraft({
                              ...activeQuotaForm,
                              reason: event.target.value,
                              error: null,
                            })
                          }
                          placeholder="VD: Đối tác tuyển dụng đợt Fresher Q3, tăng hạn mức tin mở"
                          aria-invalid={activeQuotaForm.error !== null}
                        />
                      </div>

                      {activeQuotaForm.error ? (
                        <p
                          role="alert"
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--status-danger)]"
                        >
                          <AlertCircle className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          <span>{activeQuotaForm.error}</span>
                        </p>
                      ) : null}

                      <div className="flex flex-wrap items-center gap-2">
                        <Button size="sm" disabled={isBusy} onClick={handleConfirmQuota}>
                          <span>{t("adminOps.quotaSaveAction")}</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={isBusy}
                          onClick={() => setQuotaDraft(null)}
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
          aria-label="Phân trang doanh nghiệp"
          className="flex items-center justify-between gap-2"
        >
          <Link
            href={buildOrganizationsHref({ status: activeStatus, query, page: Math.max(1, page - 1) })}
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
            href={buildOrganizationsHref({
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
        open={previewOrg !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPreviewOrg(null);
          }
        }}
      >
        <SheetContent side="right" className="max-w-2xl">
          {previewOrg ? (
            <>
              <SheetHeader>
                <div className="flex items-start gap-3">
                  <CompanyLogo
                    name={previewOrg.name}
                    slug={previewOrg.slug}
                    logoUrl={previewOrg.logoUrl}
                    size="lg"
                  />
                  <div className="flex min-w-0 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <SheetTitle>{previewOrg.name}</SheetTitle>
                      <Badge variant={getOrgStatusBadge(previewOrg.verificationStatus).variant}>
                        {getOrgStatusBadge(previewOrg.verificationStatus).label}
                      </Badge>
                    </div>
                    <SheetDescription>
                      /{previewOrg.slug} · MST: {previewOrg.taxCode ?? "Chưa cung cấp"} · Cập nhật:{" "}
                      {formatVnDateTime(previewOrg.updatedAt)}
                    </SheetDescription>
                  </div>
                </div>
              </SheetHeader>

              <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-4 text-sm">
                <dl className="grid grid-cols-1 gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-4 text-xs sm:grid-cols-2">
                  <div>
                    <dt className="text-[var(--text-muted)]">Chủ sở hữu (Owner)</dt>
                    <dd className="mt-0.5 font-medium text-[var(--text-primary)]">
                      {previewOrg.owner
                        ? `${previewOrg.owner.name} (${previewOrg.owner.email})`
                        : "Chưa gán chủ sở hữu"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-muted)]">Mô hình / Quy mô</dt>
                    <dd className="mt-0.5 font-medium text-[var(--text-primary)]">
                      {previewOrg.companyModel
                        ? COMPANY_MODEL_LABELS[previewOrg.companyModel]
                        : "Chưa cập nhật"}{" "}
                      ·{" "}
                      {previewOrg.companySize
                        ? COMPANY_SIZE_LABELS[previewOrg.companySize]
                        : "Chưa cập nhật"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-muted)]">Địa chỉ văn phòng</dt>
                    <dd className="mt-0.5 font-medium text-[var(--text-primary)]">
                      {formatOrgAddressWithCity(previewOrg.address, previewOrg.citySlug)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-muted)]">Giờ làm việc / Chính sách OT</dt>
                    <dd className="mt-0.5 font-medium text-[var(--text-primary)]">
                      {[previewOrg.workingTime, previewOrg.overtimePolicy]
                        .filter(Boolean)
                        .join(" · ") || "Chưa cập nhật"}
                    </dd>
                  </div>
                </dl>

                <section className="flex flex-col gap-2">
                  <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
                    Tên miền email đã xác minh
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {previewOrg.verifiedEmailDomains.length > 0 ? (
                      previewOrg.verifiedEmailDomains.map((domain) => (
                        <Badge key={domain} variant="sky" className="font-mono text-[11px]">
                          <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          <span>@{domain}</span>
                        </Badge>
                      ))
                    ) : (
                      <span className="text-xs text-[var(--text-muted)]">
                        Chưa xác minh tên miền email doanh nghiệp.
                      </span>
                    )}
                  </div>
                </section>

                <section className="flex flex-col gap-2">
                  <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
                    Giới thiệu doanh nghiệp
                  </h3>
                  {previewOrg.descriptionHtml ? (
                    <div
                      className="prose prose-sm max-w-none rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-4 text-sm leading-relaxed text-[var(--text-primary)] [&_h2]:mt-4 [&_h2]:text-base [&_h2]:font-semibold [&_h3]:mt-3 [&_h3]:text-sm [&_h3]:font-semibold [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-2 [&_ul]:list-disc [&_ul]:pl-5"
                      dangerouslySetInnerHTML={{ __html: previewOrg.descriptionHtml }}
                    />
                  ) : (
                    <p className="text-xs text-[var(--text-muted)]">
                      Doanh nghiệp chưa cập nhật mô tả giới thiệu.
                    </p>
                  )}
                </section>
              </div>

              <SheetFooter>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setPreviewOrg(null)}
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
