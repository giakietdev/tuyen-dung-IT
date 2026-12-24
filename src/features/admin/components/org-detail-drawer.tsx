"use client";

import * as React from "react";
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  ExternalLink,
  Globe,
  Info,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  XCircle,
} from "lucide-react";
import { CompanyLogo } from "@/components/companies/company-logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import {
  AdminDrawerNavControls,
  AdminFeedbackBanner,
} from "@/features/admin/components/admin-queue-primitives";
import { AdminReasonAssistBar } from "@/features/admin/components/admin-reason-assist-bar";
import { AdminStepUpDialog } from "@/features/admin/components/admin-step-up-dialog";
import { OrgKybPanel } from "@/features/admin/components/org-kyb-panel";
import { updateOrganizationQuotaAction } from "@/features/admin/ops-actions";
import type { AdminOrganizationListItem } from "@/features/admin/queries";
import type { CompanyModel, OrgVerificationStatus } from "@/db/schema";
import { ADMIN_MAX_QUOTA_LIMIT } from "@/lib/constants";
import { formatVnDateTime } from "@/lib/datetime";
import { useI18n } from "@/components/i18n/locale-provider";
import { DEFAULT_LOCALE, translate, type Locale, type Translator } from "@/lib/i18n";
import { formatCityLabel } from "@/lib/locations";
import { toSafeHttpUrl } from "@/lib/safe-url";

export interface OrgRowFeedback {
  type: "success" | "error";
  message: string;
}

export interface OrgDetailDrawerProps {
  org: AdminOrganizationListItem | null;
  isDetachedFromList: boolean;
  currentIndex: number;
  total: number;
  hasNextInQueue: boolean;
  busyOrgId: string | null;
  feedback?: OrgRowFeedback;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
  onJumpToNextAvailable: () => void;
  onExecuteAction: (
    orgId: string,
    runner: () => Promise<AdminActionResult>,
    successMessage: string
  ) => Promise<boolean>;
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

const COMPANY_MODEL_LABELS: Record<CompanyModel, string> = {
  product: "Product",
  outsourcing: "Outsourcing",
  startup: "Startup",
  enterprise: "Enterprise",
};

export function getOrgStatusBadge(
  status: OrgVerificationStatus,
  translator?: Translator,
): {
  variant: "warning" | "success" | "danger" | "outline";
  label: string;
} {
  const tr: Translator = translator ?? ((key, params) => translate(DEFAULT_LOCALE, key, params));
  switch (status) {
    case "pending":
      return { variant: "warning", label: tr("verification.statuses.pending") };
    case "verified":
      return { variant: "success", label: tr("verification.statuses.verified") };
    case "rejected":
      return { variant: "danger", label: tr("verification.statuses.rejected") };
    case "suspended":
      return { variant: "danger", label: tr("verification.statuses.suspended") };
    default:
      return { variant: "outline", label: tr("verification.statuses.unverified") };
  }
}

function normalizeLocationCompare(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\u0111/g, "d")
    .replace(/\btp\.?\s*/g, "")
    .replace(/\s+/g, " ");
}

function formatOrgAddressWithCity(
  address: string | null | undefined,
  citySlug: string | null | undefined,
  fallback: string,
  locale: Locale
): string {
  const trimmedAddress = address?.trim() || "";
  const cityLabel = citySlug ? formatCityLabel(citySlug, locale) : "";

  if (trimmedAddress && cityLabel) {
    const normalizedAddress = normalizeLocationCompare(trimmedAddress);
    const candidateLabels = [
      cityLabel,
      citySlug ? formatCityLabel(citySlug, "vi") : "",
      citySlug ? formatCityLabel(citySlug, "en") : "",
    ]
      .map(normalizeLocationCompare)
      .filter(Boolean);
    if (candidateLabels.some((label) => normalizedAddress.includes(label))) {
      return trimmedAddress;
    }
    return `${trimmedAddress}, ${cityLabel}`;
  }

  return trimmedAddress || cityLabel || fallback;
}

export function OrgDetailDrawer({
  org,
  isDetachedFromList,
  currentIndex,
  total,
  hasNextInQueue,
  busyOrgId,
  feedback,
  onClose,
  onPrev,
  onNext,
  onJumpToNextAvailable,
  onExecuteAction,
}: OrgDetailDrawerProps) {
  const { t, locale } = useI18n();
  const [reasonDraft, setReasonDraft] = React.useState<ReasonDraft | null>(null);
  const [quotaDraft, setQuotaDraft] = React.useState<QuotaDraft | null>(null);
  const [stepUpOpen, setStepUpOpen] = React.useState(false);
  const [pendingSuspend, setPendingSuspend] = React.useState<{
    orgId: string;
    reason: string;
  } | null>(null);

  const activeReasonDraft = org && reasonDraft?.orgId === org.id ? reasonDraft : null;
  const activeQuotaDraft = org && quotaDraft?.orgId === org.id ? quotaDraft : null;

  const isBusy = org !== null && busyOrgId === org.id;
  const isSuspended = org !== null && (org.verificationStatus === "suspended" || org.bannedAt !== null);
  const safeWebsiteUrl = org ? toSafeHttpUrl(org.websiteUrl) : null;
  const hasUnsafeWebsiteUrl = Boolean(org?.websiteUrl?.trim()) && safeWebsiteUrl === null;

  function handleOpenReasonForm(targetOrgId: string, mode: ReasonMode) {
    setQuotaDraft(null);
    setReasonDraft({ orgId: targetOrgId, mode, value: "", error: null });
  }

  function handleOpenQuotaForm(targetOrg: AdminOrganizationListItem) {
    setReasonDraft(null);
    setQuotaDraft({
      orgId: targetOrg.id,
      freeActiveJobLimit: String(targetOrg.freeActiveJobLimit),
      freeMonthlyPublishCap: String(targetOrg.freeMonthlyPublishCap),
      dailyTalentInviteCap: String(targetOrg.dailyTalentInviteCap),
      reason: "",
      error: null,
    });
  }

  async function handleConfirmReason() {
    if (!org || !activeReasonDraft) {
      return;
    }
    const trimmed = activeReasonDraft.value.trim();
    if (trimmed.length < 3) {
      setReasonDraft({
        ...activeReasonDraft,
        error: t("adminFull.common.reasonMin3"),
      });
      return;
    }

    if (activeReasonDraft.mode === "reject") {
      const ok = await onExecuteAction(
        org.id,
        () => rejectOrganizationAction({ organizationId: org.id, reason: trimmed }),
        t("adminFull.org.rejectSuccess")
      );
      if (ok) {
        setReasonDraft(null);
      }
      return;
    }

    let stepUpRequired = false;
    const ok = await onExecuteAction(
      org.id,
      async () => {
        const res = await suspendOrganizationAction({ organizationId: org.id, reason: trimmed });
        if (!res.ok && res.code === "ADMIN_STEP_UP_REQUIRED") {
          stepUpRequired = true;
        }
        return res;
      },
      t("adminFull.org.suspendSuccess")
    );

    if (stepUpRequired) {
      setPendingSuspend({ orgId: org.id, reason: trimmed });
      setStepUpOpen(true);
      return;
    }

    if (ok) {
      setReasonDraft(null);
    }
  }

  async function handleStepUpVerified() {
    if (!pendingSuspend) {
      return;
    }
    const target = pendingSuspend;
    setPendingSuspend(null);
    const ok = await onExecuteAction(
      target.orgId,
      () => suspendOrganizationAction({ organizationId: target.orgId, reason: target.reason }),
      t("adminFull.org.suspendSuccess")
    );
    if (ok) {
      setReasonDraft(null);
    }
  }

  async function handleConfirmQuota() {
    if (!org || !activeQuotaDraft) {
      return;
    }

    const activeLimit = Number(activeQuotaDraft.freeActiveJobLimit);
    const monthlyCap = Number(activeQuotaDraft.freeMonthlyPublishCap);
    const dailyInviteCap = Number(activeQuotaDraft.dailyTalentInviteCap);
    const trimmedReason = activeQuotaDraft.reason.trim();

    const isValidQuota = (val: number) =>
      Number.isInteger(val) && val >= 0 && val <= ADMIN_MAX_QUOTA_LIMIT;

    if (!isValidQuota(activeLimit) || !isValidQuota(monthlyCap) || !isValidQuota(dailyInviteCap)) {
      setQuotaDraft({
        ...activeQuotaDraft,
        error: t("adminFull.org.quotaInvalid", { max: ADMIN_MAX_QUOTA_LIMIT }),
      });
      return;
    }

    if (trimmedReason.length < 3) {
      setQuotaDraft({
        ...activeQuotaDraft,
        error: t("adminFull.org.quotaReasonMin3"),
      });
      return;
    }

    const ok = await onExecuteAction(
      org.id,
      () =>
        updateOrganizationQuotaAction({
          organizationId: org.id,
          freeActiveJobLimit: activeLimit,
          freeMonthlyPublishCap: monthlyCap,
          dailyTalentInviteCap: dailyInviteCap,
          reason: trimmedReason,
        }),
      t("adminFull.org.quotaUpdateSuccess")
    );

    if (ok) {
      setQuotaDraft(null);
    }
  }

  return (
    <Sheet
      open={org !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <SheetContent side="right" layout="fixed-chrome" className="w-full max-w-2xl">
        {org ? (
          <>
            <SheetHeader>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <CompanyLogo
                    name={org.name}
                    slug={org.slug}
                    logoUrl={org.logoUrl}
                    size="md"
                    className="mt-0.5 shrink-0"
                  />
                  <div className="flex min-w-0 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <SheetTitle className="break-words">{org.name}</SheetTitle>
                      <Badge variant={getOrgStatusBadge(org.verificationStatus, t).variant}>
                        {getOrgStatusBadge(org.verificationStatus, t).label}
                      </Badge>
                    </div>
                    <SheetDescription className="break-words tabular-nums">
                      <span className="font-mono">/{org.slug}</span> · {t("adminFull.org.taxCodeShort")}:{" "}
                      {org.taxCode ?? t("adminFull.common.notProvided")} ·{" "}
                      {t("adminFull.org.updatedPrefix")}: {formatVnDateTime(org.updatedAt)}
                    </SheetDescription>
                  </div>
                </div>
                <AdminDrawerNavControls
                  currentIndex={currentIndex}
                  total={total}
                  onPrev={onPrev}
                  onNext={onNext}
                />
              </div>
            </SheetHeader>

            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4 text-sm">
              <section className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  {!isSuspended && org.verificationStatus !== "verified" ? (
                    <Button
                      type="button"
                      size="sm"
                      disabled={isBusy}
                      onClick={() =>
                        onExecuteAction(
                          org.id,
                          () => approveOrganizationAction({ organizationId: org.id }),
                          t("adminFull.org.approveSuccess")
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
                      type="button"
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
                      type="button"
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
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isBusy}
                      onClick={() =>
                        onExecuteAction(
                          org.id,
                          () => unbanOrganizationAction({ organizationId: org.id }),
                          t("adminFull.org.unbanSuccess")
                        )
                      }
                    >
                      <RotateCcw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                      <span>{t("moderation.unban")}</span>
                    </Button>
                  )}

                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isBusy}
                    onClick={() => handleOpenQuotaForm(org)}
                  >
                    <SlidersHorizontal className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    <span>{t("adminFull.org.adjustQuotaAction")}</span>
                  </Button>
                </div>

                <div
                  className="flex flex-wrap items-center gap-1.5"
                  aria-label={t("adminFull.org.currentQuotaAria")}
                >
                  <Badge variant="outline" className="text-[11px] tabular-nums">
                    {t("adminFull.org.activeJobsQuota", { count: org.freeActiveJobLimit })}
                  </Badge>
                  <Badge variant="outline" className="text-[11px] tabular-nums">
                    {t("adminFull.org.monthlyPublishQuota", { count: org.freeMonthlyPublishCap })}
                  </Badge>
                  <Badge variant="outline" className="text-[11px] tabular-nums">
                    {t("adminFull.org.dailyInvitesQuota", { count: org.dailyTalentInviteCap })}
                  </Badge>
                </div>

                {feedback ? (
                  <AdminFeedbackBanner type={feedback.type} message={feedback.message} />
                ) : null}

                {isDetachedFromList ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                    <span>{t("adminFull.org.detachedNotice")}</span>
                    <div className="flex items-center gap-2">
                      {hasNextInQueue ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={onJumpToNextAvailable}
                        >
                          <span>{t("adminOps.drawerNextItem")}</span>
                        </Button>
                      ) : null}
                      <Button type="button" size="sm" variant="ghost" onClick={onClose}>
                        <span>{t("common.close")}</span>
                      </Button>
                    </div>
                  </div>
                ) : null}

                {org.banReason ? (
                  <div className="rounded-lg border border-[var(--status-danger)]/20 bg-[var(--status-danger-soft)] px-3 py-2 text-xs text-[var(--status-danger-text)]">
                    <span className="font-semibold">{t("adminFull.org.latestBanReason")} </span>
                    <span>{org.banReason}</span>
                  </div>
                ) : null}

                {isSuspended ? (
                  <p className="flex items-start gap-1.5 rounded-lg border border-[#bae6fd] bg-[var(--accent-sky-soft)]/60 px-3 py-2 text-xs text-[var(--accent-sky-text)]">
                    <Info
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-sky)]"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>{t("moderation.reactivationSafetyNote")}</span>
                  </p>
                ) : null}

                {activeReasonDraft ? (
                  <div className="flex flex-col gap-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] p-3.5">
                    <Label htmlFor={`org-reason-${org.id}`}>
                      {t("moderation.reasonLabel")} (
                      {activeReasonDraft.mode === "reject"
                        ? t("adminFull.org.modeReject")
                        : t("adminFull.org.modeSuspend")}
                      )
                    </Label>
                    <AdminReasonAssistBar
                      targetType="organization"
                      targetId={org.id}
                      decision={activeReasonDraft.mode}
                      disabled={isBusy}
                      onInsertReason={(text) =>
                        setReasonDraft({
                          ...activeReasonDraft,
                          value: text,
                          error: null,
                        })
                      }
                    />
                    <Input
                      id={`org-reason-${org.id}`}
                      value={activeReasonDraft.value}
                      onChange={(event) =>
                        setReasonDraft({
                          ...activeReasonDraft,
                          value: event.target.value,
                          error: null,
                        })
                      }
                      placeholder={t("moderation.reasonPlaceholder")}
                      aria-invalid={activeReasonDraft.error !== null}
                    />
                    {activeReasonDraft.error ? (
                      <p
                        role="alert"
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--status-danger)]"
                      >
                        <AlertCircle className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        <span>{activeReasonDraft.error}</span>
                      </p>
                    ) : null}
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant={activeReasonDraft.mode === "suspend" ? "destructive" : "default"}
                        disabled={isBusy}
                        onClick={handleConfirmReason}
                      >
                        <span>
                          {activeReasonDraft.mode === "reject"
                            ? t("adminFull.org.confirmReject")
                            : t("adminFull.org.confirmSuspend")}
                        </span>
                      </Button>
                      <Button
                        type="button"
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

                {activeQuotaDraft ? (
                  <div className="flex flex-col gap-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] p-3.5">
                    <div className="flex flex-col gap-0.5">
                      <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                        {t("adminOps.quotaDialogTitle")}
                      </h3>
                      <p className="text-xs text-[var(--text-secondary)]">
                        {t("adminFull.org.quotaAuditNote")}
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
                          value={activeQuotaDraft.freeActiveJobLimit}
                          onChange={(event) =>
                            setQuotaDraft({
                              ...activeQuotaDraft,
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
                          value={activeQuotaDraft.freeMonthlyPublishCap}
                          onChange={(event) =>
                            setQuotaDraft({
                              ...activeQuotaDraft,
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
                          value={activeQuotaDraft.dailyTalentInviteCap}
                          onChange={(event) =>
                            setQuotaDraft({
                              ...activeQuotaDraft,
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
                        value={activeQuotaDraft.reason}
                        onChange={(event) =>
                          setQuotaDraft({
                            ...activeQuotaDraft,
                            reason: event.target.value,
                            error: null,
                          })
                        }
                        placeholder={t("adminFull.org.quotaReasonPlaceholder")}
                        aria-invalid={activeQuotaDraft.error !== null}
                      />
                    </div>

                    {activeQuotaDraft.error ? (
                      <p
                        role="alert"
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--status-danger)]"
                      >
                        <AlertCircle className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        <span>{activeQuotaDraft.error}</span>
                      </p>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-2">
                      <Button type="button" size="sm" disabled={isBusy} onClick={handleConfirmQuota}>
                        <span>{t("adminOps.quotaSaveAction")}</span>
                      </Button>
                      <Button
                        type="button"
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
              </section>

              <OrgKybPanel
                key={org.id}
                organizationId={org.id}
                taxCode={org.taxCode}
                kybTier0={org.kybTier0}
              />

              <dl className="grid grid-cols-1 gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-4 text-xs sm:grid-cols-2">
                <div>
                  <dt className="text-[var(--text-muted)]">{t("adminFull.org.ownerLabel")}</dt>
                  <dd className="mt-0.5 break-words font-medium text-[var(--text-primary)]">
                    {org.owner ? (
                      <>
                        <span>{org.owner.name}</span>{" "}
                        <span className="font-mono text-[11px] font-normal text-[var(--text-muted)]">
                          ({org.owner.email})
                        </span>
                      </>
                    ) : (
                      t("adminFull.org.noOwner")
                    )}
                  </dd>
                </div>

                <div>
                  <dt className="text-[var(--text-muted)]">{t("adminFull.org.websiteLabel")}</dt>
                  <dd className="mt-0.5 break-words font-medium text-[var(--text-primary)]">
                    {safeWebsiteUrl ? (
                      <a
                        href={safeWebsiteUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[var(--accent-sky-hover)] hover:text-[var(--accent-sky-text)] hover:underline"
                      >
                        <Globe className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        <span>{safeWebsiteUrl.replace(/^https?:\/\//, "")}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      </a>
                    ) : hasUnsafeWebsiteUrl ? (
                      <Badge variant="danger" className="text-[11px]">
                        <AlertCircle className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        <span>{t("securityWarnings.unsafeWebsiteUrl")}</span>
                      </Badge>
                    ) : (
                      <span className="text-[var(--text-muted)]">{t("adminFull.org.noWebsite")}</span>
                    )}
                  </dd>
                </div>

                <div>
                  <dt className="text-[var(--text-muted)]">{t("adminFull.org.modelSizeLabel")}</dt>
                  <dd className="mt-0.5 font-medium text-[var(--text-primary)]">
                    {org.companyModel
                      ? COMPANY_MODEL_LABELS[org.companyModel]
                      : t("adminFull.common.notUpdated")}{" "}
                    ·{" "}
                    {org.companySize
                      ? t(`adminFull.org.sizes.${org.companySize}`)
                      : t("adminFull.common.notUpdated")}
                  </dd>
                </div>

                <div>
                  <dt className="text-[var(--text-muted)]">{t("adminFull.org.addressLabel")}</dt>
                  <dd className="mt-0.5 font-medium text-[var(--text-primary)]">
                    {formatOrgAddressWithCity(
                      org.address,
                      org.citySlug,
                      t("adminFull.common.notUpdated"),
                      locale
                    )}
                  </dd>
                </div>

                <div className="sm:col-span-2">
                  <dt className="text-[var(--text-muted)]">
                    {t("adminFull.org.workingTimeOtLabel")}
                  </dt>
                  <dd className="mt-0.5 font-medium text-[var(--text-primary)]">
                    {[org.workingTime, org.overtimePolicy].filter(Boolean).join(" · ") ||
                      t("adminFull.common.notUpdated")}
                  </dd>
                </div>
              </dl>

              <section className="flex flex-col gap-2">
                <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
                  {t("adminFull.org.verifiedDomainsTitle")}
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {org.verifiedEmailDomains.length > 0 ? (
                    org.verifiedEmailDomains.map((domain) => (
                      <Badge key={domain} variant="sky" className="font-mono text-[11px]">
                        <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        <span>@{domain}</span>
                      </Badge>
                    ))
                  ) : (
                    <span className="text-xs text-[var(--text-muted)]">
                      {t("adminFull.org.noVerifiedDomains")}
                    </span>
                  )}
                </div>
              </section>

              <section className="flex flex-col gap-2">
                <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
                  {t("adminFull.org.aboutOrgTitle")}
                </h3>
                {org.descriptionHtml ? (
                  <div
                    className="prose prose-sm max-w-none rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-4 text-sm leading-relaxed text-[var(--text-primary)] [&_h2]:mt-4 [&_h2]:text-base [&_h2]:font-semibold [&_h3]:mt-3 [&_h3]:text-sm [&_h3]:font-semibold [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-2 [&_ul]:list-disc [&_ul]:pl-5"
                    dangerouslySetInnerHTML={{ __html: org.descriptionHtml }}
                  />
                ) : (
                  <p className="text-xs text-[var(--text-muted)]">
                    {t("adminFull.org.noDescription")}
                  </p>
                )}
              </section>
            </div>

            <SheetFooter>
              <Button type="button" size="sm" variant="outline" onClick={onClose}>
                <span>{t("common.close")}</span>
              </Button>
            </SheetFooter>
          </>
        ) : null}
      </SheetContent>
      <AdminStepUpDialog
        open={stepUpOpen}
        onOpenChange={(open) => {
          setStepUpOpen(open);
          if (!open) {
            setPendingSuspend(null);
          }
        }}
        actionLabel={t("adminStepUp.actions.suspendOrg")}
        onVerified={handleStepUpVerified}
      />
    </Sheet>
  );
}
