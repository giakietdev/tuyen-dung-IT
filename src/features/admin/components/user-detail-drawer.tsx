"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  Ban,
  Building2,
  Clock,
  ExternalLink,
  Info,
  Lock,
  MailCheck,
  MailX,
  RotateCcw,
  ScrollText,
  ShieldAlert,
  ShieldBan,
  ShieldCheck,
  UserCog,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { formatShortUuid } from "@/features/admin/audit-formatters";
import {
  ADMIN_FILTER_SELECT_CLASS,
  AdminDrawerNavControls,
  AdminFeedbackBanner,
} from "@/features/admin/components/admin-queue-primitives";
import {
  applyUserSanctionAction,
  revokeUserSanctionAction,
} from "@/features/admin/sanctions-actions";
import {
  banUserAction,
  unbanUserAction,
  updateUserPlatformRoleAction,
} from "@/features/admin/users-actions";
import type {
  AdminUserListItem,
  AdminUserServiceResult,
} from "@/features/admin/users-service";
import {
  PLATFORM_ROLES,
  USER_SANCTION_SCOPES,
  type OrgRole,
  type PlatformRole,
  type UserSanctionScope,
} from "@/db/schema";
import {
  SANCTION_DURATION_PRESETS,
  type SanctionDurationPreset,
} from "@/lib/constants";
import { formatVnDateTime } from "@/lib/datetime";
import { useT } from "@/components/i18n/locale-provider";
import { DEFAULT_LOCALE, translate, type Translator } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface UserRowFeedback {
  type: "success" | "error";
  message: string;
}

export interface ExecuteAdminUserActionOptions {
  stepUpActionLabel?: string;
  onSuccess?: () => void;
}

export interface UserDetailDrawerProps {
  user: AdminUserListItem | null;
  currentActorId: string;
  currentActorRole: PlatformRole;
  isDetachedFromList: boolean;
  currentIndex: number;
  total: number;
  hasNextInQueue: boolean;
  busyUserId: string | null;
  feedback?: UserRowFeedback;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
  onJumpToNextAvailable: () => void;
  onExecuteAction: <T extends object>(
    userId: string,
    runner: () => Promise<AdminUserServiceResult<T>>,
    successMessage: string,
    options?: ExecuteAdminUserActionOptions
  ) => Promise<boolean>;
}

interface BanDraft {
  userId: string;
  duration: SanctionDurationPreset;
  reason: string;
  confirmed: boolean;
  error: string | null;
}

interface UnbanDraft {
  userId: string;
  reason: string;
  error: string | null;
}

interface RoleDraft {
  userId: string;
  nextRole: PlatformRole;
  reason: string;
  confirmed: boolean;
  error: string | null;
}

interface SanctionDraft {
  userId: string;
  scope: UserSanctionScope;
  duration: SanctionDurationPreset;
  reason: string;
  error: string | null;
}

const PLATFORM_ROLE_RANK: Record<PlatformRole, number> = {
  user: 0,
  admin: 1,
  superadmin: 2,
};

const ORG_ROLE_LABELS: Record<OrgRole, string> = {
  owner: "Owner",
  company_admin: "Company Admin",
  recruiter: "Recruiter",
  hiring_manager: "Hiring Manager",
};

const TEXTAREA_CLASS =
  "flex min-h-[84px] w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors duration-150 focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20 disabled:cursor-not-allowed disabled:opacity-50";

const BAN_PRESET_ITEMS = [
  {
    key: "spamAbuse",
    labelKey: "adminFull.user.presetLabels.spamAbuse",
    messageKey: "adminUsers.presetBanReasons.spamAbuse",
  },
  {
    key: "scamImpersonation",
    labelKey: "adminFull.user.presetLabels.scamImpersonation",
    messageKey: "adminUsers.presetBanReasons.scamImpersonation",
  },
  {
    key: "harassmentViolation",
    labelKey: "adminFull.user.presetLabels.harassmentViolation",
    messageKey: "adminUsers.presetBanReasons.harassmentViolation",
  },
  {
    key: "securityCompromise",
    labelKey: "adminFull.user.presetLabels.securityCompromise",
    messageKey: "adminUsers.presetBanReasons.securityCompromise",
  },
] as const;

export function getPlatformRoleBadge(
  role: PlatformRole,
  translator?: Translator,
): {
  variant: "outline" | "sky" | "coral";
  label: string;
} {
  const tr: Translator = translator ?? ((key, params) => translate(DEFAULT_LOCALE, key, params));
  switch (role) {
    case "superadmin":
      return { variant: "coral", label: tr("adminUsers.roles.superadmin") };
    case "admin":
      return { variant: "sky", label: tr("adminUsers.roles.admin") };
    default:
      return { variant: "outline", label: tr("adminUsers.roles.user") };
  }
}

export function getUserStatusBadge(
  bannedAt: Date | null,
  translator?: Translator,
): {
  variant: "success" | "danger";
  label: string;
} {
  const tr: Translator = translator ?? ((key, params) => translate(DEFAULT_LOCALE, key, params));
  if (bannedAt !== null) {
    return { variant: "danger", label: tr("adminUsers.statuses.banned") };
  }
  return { variant: "success", label: tr("adminUsers.statuses.active") };
}

export function UserDetailDrawer({
  user,
  currentActorId,
  currentActorRole,
  isDetachedFromList,
  currentIndex,
  total,
  hasNextInQueue,
  busyUserId,
  feedback,
  onClose,
  onPrev,
  onNext,
  onJumpToNextAvailable,
  onExecuteAction,
}: UserDetailDrawerProps) {
  const t = useT();
  const [banDraft, setBanDraft] = React.useState<BanDraft | null>(null);
  const [unbanDraft, setUnbanDraft] = React.useState<UnbanDraft | null>(null);
  const [roleDraft, setRoleDraft] = React.useState<RoleDraft | null>(null);
  const [sanctionDraft, setSanctionDraft] = React.useState<SanctionDraft | null>(null);
  const [revokingSanctionId, setRevokingSanctionId] = React.useState<string | null>(null);

  const isBusy = user !== null && busyUserId === user.id;
  const isSelf = user !== null && user.id === currentActorId;
  const isBanned = user !== null && user.bannedAt !== null;
  const activeSanctions = user?.activeSanctions ?? [];
  const isSuperAdmin = currentActorRole === "superadmin";
  const canModerateTarget =
    user !== null && !isSelf && (isSuperAdmin || user.platformRole === "user");
  const canChangeRole = user !== null && !isSelf && isSuperAdmin;

  const activeBanDraft: BanDraft | null = user
    ? banDraft?.userId === user.id
      ? banDraft
      : { userId: user.id, duration: "permanent", reason: "", confirmed: false, error: null }
    : null;

  const activeUnbanDraft: UnbanDraft | null = user
    ? unbanDraft?.userId === user.id
      ? unbanDraft
      : { userId: user.id, reason: "", error: null }
    : null;

  const activeRoleDraft: RoleDraft | null = user
    ? roleDraft?.userId === user.id
      ? roleDraft
      : {
          userId: user.id,
          nextRole: user.platformRole,
          reason: "",
          confirmed: false,
          error: null,
        }
    : null;

  const defaultSanctionScope: UserSanctionScope =
    USER_SANCTION_SCOPES.find(
      (scope) => !activeSanctions.some((sanction) => sanction.scope === scope)
    ) ?? "apply_block";

  const activeSanctionDraft: SanctionDraft | null = user
    ? sanctionDraft?.userId === user.id
      ? sanctionDraft
      : {
          userId: user.id,
          scope: defaultSanctionScope,
          duration: "7d",
          reason: "",
          error: null,
        }
    : null;

  const selectedRoleChanged = Boolean(
    user && activeRoleDraft && activeRoleDraft.nextRole !== user.platformRole
  );
  const isPromotingWithout2fa = Boolean(
    user &&
      activeRoleDraft &&
      selectedRoleChanged &&
      (activeRoleDraft.nextRole === "admin" || activeRoleDraft.nextRole === "superadmin") &&
      !user.twoFactorEnabled
  );
  const isRoleDowngrade = Boolean(
    user &&
      activeRoleDraft &&
      PLATFORM_ROLE_RANK[activeRoleDraft.nextRole] < PLATFORM_ROLE_RANK[user.platformRole]
  );

  async function handleSubmitBan(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || !activeBanDraft || !canModerateTarget) {
      return;
    }

    const trimmed = activeBanDraft.reason.trim();
    if (trimmed.length < 5) {
      setBanDraft({
        ...activeBanDraft,
        error: t("adminFull.user.banReasonMin5"),
      });
      return;
    }
    if (!activeBanDraft.confirmed) {
      setBanDraft({
        ...activeBanDraft,
        error: t("adminFull.user.banConfirmRequired"),
      });
      return;
    }

    const ok = await onExecuteAction(
      user.id,
      () =>
        banUserAction({
          userId: user.id,
          duration: activeBanDraft.duration,
          reason: trimmed,
        }),
      t("adminUsers.banSuccess"),
      {
        stepUpActionLabel: t("adminStepUp.actions.banUser"),
        onSuccess: () => setBanDraft(null),
      }
    );
    if (ok) {
      setBanDraft(null);
    }
  }

  async function handleSubmitUnban(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || !activeUnbanDraft || !canModerateTarget) {
      return;
    }

    const trimmed = activeUnbanDraft.reason.trim();
    if (trimmed.length > 0 && trimmed.length < 3) {
      setUnbanDraft({
        ...activeUnbanDraft,
        error: t("adminFull.user.unbanReasonMin3"),
      });
      return;
    }

    const ok = await onExecuteAction(
      user.id,
      () =>
        unbanUserAction({
          userId: user.id,
          ...(trimmed.length > 0 ? { reason: trimmed } : {}),
        }),
      t("adminUsers.unbanSuccess")
    );
    if (ok) {
      setUnbanDraft(null);
    }
  }

  async function handleSubmitRoleChange(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || !activeRoleDraft || !canChangeRole) {
      return;
    }

    if (activeRoleDraft.nextRole === user.platformRole) {
      setRoleDraft({
        ...activeRoleDraft,
        error: t("adminFull.user.roleMustDiffer"),
      });
      return;
    }

    const trimmedReason = activeRoleDraft.reason.trim();
    if (trimmedReason.length < 5) {
      setRoleDraft({
        ...activeRoleDraft,
        error: t("adminFull.user.roleReasonMin5"),
      });
      return;
    }

    if (!activeRoleDraft.confirmed) {
      setRoleDraft({
        ...activeRoleDraft,
        error: t("adminFull.user.roleConfirmRequired"),
      });
      return;
    }

    const ok = await onExecuteAction(
      user.id,
      () =>
        updateUserPlatformRoleAction({
          userId: user.id,
          nextRole: activeRoleDraft.nextRole,
          reason: trimmedReason,
        }),
      t("adminUsers.roleUpdateSuccess"),
      {
        stepUpActionLabel: t("adminStepUp.actions.updateRole"),
        onSuccess: () => setRoleDraft(null),
      }
    );
    if (ok) {
      setRoleDraft(null);
    }
  }

  async function handleSubmitApplySanction(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || !activeSanctionDraft || !canModerateTarget) {
      return;
    }

    const trimmedReason = activeSanctionDraft.reason.trim();
    if (trimmedReason.length < 5) {
      setSanctionDraft({
        ...activeSanctionDraft,
        error: t("adminFull.user.sanctionReasonMin5"),
      });
      return;
    }

    const ok = await onExecuteAction(
      user.id,
      () =>
        applyUserSanctionAction({
          userId: user.id,
          scope: activeSanctionDraft.scope,
          duration: activeSanctionDraft.duration,
          reason: trimmedReason,
        }),
      t("adminSanctions.appliedSuccess")
    );
    if (ok) {
      setSanctionDraft(null);
    }
  }

  async function handleRevokeSanction(sanctionId: string) {
    if (!user || !canModerateTarget) {
      return;
    }
    setRevokingSanctionId(sanctionId);
    try {
      await onExecuteAction(
        user.id,
        () => revokeUserSanctionAction({ sanctionId }),
        t("adminSanctions.revokedSuccess")
      );
    } finally {
      setRevokingSanctionId(null);
    }
  }

  return (
    <Sheet
      open={user !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <SheetContent side="right" layout="fixed-chrome" className="w-full max-w-2xl">
        {user ? (
          <>
            <SheetHeader>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <SheetTitle className="break-words">{user.name}</SheetTitle>
                    <Badge variant={getPlatformRoleBadge(user.platformRole, t).variant}>
                      {getPlatformRoleBadge(user.platformRole, t).label}
                    </Badge>
                    <Badge variant={getUserStatusBadge(user.bannedAt, t).variant}>
                      {getUserStatusBadge(user.bannedAt, t).label}
                    </Badge>
                    {isSelf ? (
                      <Badge variant="secondary">{t("adminUsers.badges.selfAccount")}</Badge>
                    ) : null}
                  </div>
                  <SheetDescription className="break-all">
                    <span>{user.email}</span>
                    {formatShortUuid(user.id) ? (
                      <>
                        {" "}
                        · <span className="font-mono">{formatShortUuid(user.id)}</span>
                      </>
                    ) : null}
                  </SheetDescription>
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
              {feedback ? (
                <AdminFeedbackBanner type={feedback.type} message={feedback.message} />
              ) : null}

              {isDetachedFromList ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                  <span>{t("adminFull.user.detachedNotice")}</span>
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

              {isBanned ? (
                <section className="flex flex-col gap-1.5 rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] p-3.5 text-xs text-[var(--status-danger-text)]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-semibold">
                      <Ban className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <span>{t("adminUsers.drawerBanReasonTitle")}</span>
                    </div>
                    <Badge variant="danger" className="text-[11px] tabular-nums">
                      <Clock className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                      <span>
                        {user.banExpiresAt
                          ? `${t("adminSanctions.banExpiresLabel")}: ${formatVnDateTime(user.banExpiresAt)}`
                          : t("adminSanctions.banPermanentLabel")}
                      </span>
                    </Badge>
                  </div>
                  <p className="leading-relaxed">
                    {user.banReason?.trim() || t("adminFull.user.noBanReason")}
                  </p>
                  <p className="text-[11px] opacity-85 tabular-nums">
                    {t("adminUsers.drawerBanAtLabel")}: {formatVnDateTime(user.bannedAt)}
                  </p>
                </section>
              ) : null}

              <section className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
                    {t("adminUsers.drawerAccountInfo")}
                  </h3>
                  <Link
                    href="/admin/audit-logs?targetType=user"
                    className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "h-7 px-2 text-xs")}
                  >
                    <ScrollText className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    <span>{t("adminUsers.drawerViewAuditLogs")}</span>
                  </Link>
                </div>

                <dl className="grid gap-3 text-xs sm:grid-cols-2">
                  <div>
                    <dt className="text-[var(--text-muted)]">{t("adminUsers.drawerCreatedAt")}</dt>
                    <dd className="mt-0.5 font-medium text-[var(--text-primary)] tabular-nums">
                      {formatVnDateTime(user.createdAt)}
                    </dd>
                  </div>

                  <div>
                    <dt className="text-[var(--text-muted)]">
                      {t("adminUsers.drawerApplicationsCount")}
                    </dt>
                    <dd className="mt-0.5 font-medium text-[var(--text-primary)] tabular-nums">
                      {t("adminFull.user.applicationsCount", { count: user.applicationsCount })}
                    </dd>
                  </div>

                  <div>
                    <dt className="text-[var(--text-muted)]">
                      {t("adminUsers.drawerEmailStatus")}
                    </dt>
                    <dd className="mt-1">
                      <Badge
                        variant={user.emailVerified ? "success" : "warning"}
                        className="text-[11px]"
                      >
                        {user.emailVerified ? (
                          <MailCheck className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                        ) : (
                          <MailX className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                        )}
                        <span>
                          {user.emailVerified
                            ? t("adminUsers.badges.emailVerified")
                            : t("adminUsers.badges.emailUnverified")}
                        </span>
                      </Badge>
                    </dd>
                  </div>

                  <div>
                    <dt className="text-[var(--text-muted)]">
                      {t("adminUsers.drawerTwoFactorStatus")}
                    </dt>
                    <dd className="mt-1">
                      <Badge
                        variant={user.twoFactorEnabled ? "success" : "outline"}
                        className="text-[11px]"
                      >
                        {user.twoFactorEnabled ? (
                          <ShieldCheck className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                        ) : (
                          <ShieldAlert className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                        )}
                        <span>
                          {user.twoFactorEnabled
                            ? t("adminUsers.badges.twoFactorEnabled")
                            : t("adminUsers.badges.twoFactorDisabled")}
                        </span>
                      </Badge>
                    </dd>
                  </div>
                </dl>
              </section>

              <section className="flex flex-col gap-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
                  <Building2 className="h-3.5 w-3.5 text-[var(--accent-sky)]" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("adminUsers.drawerWorkspacesTitle")}</span>
                  <span className="tabular-nums text-[var(--text-muted)]">
                    ({user.memberships.length})
                  </span>
                </h3>

                {user.memberships.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    {t("adminUsers.drawerWorkspacesEmpty")}
                  </p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {user.memberships.map((membership) => (
                      <li
                        key={membership.organizationId}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 px-3 py-2 text-xs"
                      >
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <Link
                            href={`/admin/organizations?id=${membership.organizationId}`}
                            className="inline-flex items-center gap-1 font-medium text-[var(--accent-sky-hover)] hover:text-[var(--accent-sky-text)] hover:underline"
                          >
                            <span className="truncate">{membership.name}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          </Link>
                          <span className="font-mono text-[11px] text-[var(--text-muted)]">
                            /{membership.slug}
                          </span>
                        </div>
                        <Badge variant="outline" className="text-[11px]">
                          {ORG_ROLE_LABELS[membership.role]}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {isSelf ? (
                <section
                  role="note"
                  className="flex items-start gap-2.5 rounded-xl border border-[#bae6fd] bg-[var(--accent-sky-soft)]/70 p-4 text-xs text-[var(--accent-sky-text)]"
                >
                  <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-sky)]" strokeWidth={1.75} aria-hidden="true" />
                  <p className="leading-relaxed">{t("adminUsers.selfAccountNotice")}</p>
                </section>
              ) : !canModerateTarget ? (
                <section
                  role="note"
                  className="flex items-start gap-2.5 rounded-xl border border-[#fed7aa] bg-[var(--accent-coral-soft)]/70 p-4 text-xs text-[var(--accent-coral-text)]"
                >
                  <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-coral)]" strokeWidth={1.75} aria-hidden="true" />
                  <p className="leading-relaxed">
                    {t("adminUsers.superadminOnlyModerationNotice")}
                  </p>
                </section>
              ) : (
                <>
                  {!isBanned && activeBanDraft ? (
                    <form
                      onSubmit={handleSubmitBan}
                      className="flex flex-col gap-3 rounded-xl border border-[var(--status-danger)]/25 bg-[var(--bg-surface)] p-4"
                    >
                      <div className="flex items-center gap-2">
                        <Ban
                          className="h-4 w-4 text-[var(--status-danger)]"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                          {t("adminUsers.banSectionTitle")}
                        </h3>
                      </div>

                      <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                        {t("adminUsers.banConfirmNote")}
                      </p>

                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor={`ban-duration-${user.id}`}>
                          {t("adminSanctions.banDurationLabel")}
                        </Label>
                        <select
                          id={`ban-duration-${user.id}`}
                          value={activeBanDraft.duration}
                          disabled={isBusy}
                          onChange={(event) =>
                            setBanDraft({
                              ...activeBanDraft,
                              duration: event.target.value as SanctionDurationPreset,
                              error: null,
                            })
                          }
                          className={cn(ADMIN_FILTER_SELECT_CLASS, "w-full sm:w-full")}
                        >
                          {SANCTION_DURATION_PRESETS.map((preset) => (
                            <option key={preset} value={preset}>
                              {t(`adminSanctions.durations.${preset}`)}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <span className="text-xs font-medium text-[var(--text-muted)]">
                          {t("adminUsers.presetsLabel")}
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {BAN_PRESET_ITEMS.map((preset) => (
                            <button
                              key={preset.key}
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                setBanDraft({
                                  ...activeBanDraft,
                                  reason: t(preset.messageKey),
                                  error: null,
                                })
                              }
                              className="cursor-pointer rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {t(preset.labelKey)}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor={`ban-reason-${user.id}`}>
                          {t("adminUsers.banReasonLabel")}
                        </Label>
                        <textarea
                          id={`ban-reason-${user.id}`}
                          value={activeBanDraft.reason}
                          onChange={(event) =>
                            setBanDraft({
                              ...activeBanDraft,
                              reason: event.target.value,
                              error: null,
                            })
                          }
                          placeholder={t("adminUsers.banReasonPlaceholder")}
                          maxLength={500}
                          disabled={isBusy}
                          className={TEXTAREA_CLASS}
                        />
                      </div>

                      <label className="flex cursor-pointer items-start gap-2 text-xs text-[var(--text-primary)]">
                        <input
                          type="checkbox"
                          checked={activeBanDraft.confirmed}
                          disabled={isBusy}
                          onChange={(event) =>
                            setBanDraft({
                              ...activeBanDraft,
                              confirmed: event.target.checked,
                              error: null,
                            })
                          }
                          className="mt-0.5 h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--status-danger)]"
                        />
                        <span className="leading-relaxed">
                          {t("adminUsers.banConfirmCheckbox")}
                        </span>
                      </label>

                      {activeBanDraft.error ? (
                        <p
                          role="alert"
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--status-danger)]"
                        >
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          <span>{activeBanDraft.error}</span>
                        </p>
                      ) : null}

                      <div className="flex justify-end">
                        <Button
                          type="submit"
                          size="sm"
                          variant="destructive"
                          disabled={
                            isBusy ||
                            activeBanDraft.reason.trim().length < 5 ||
                            !activeBanDraft.confirmed
                          }
                        >
                          <Ban className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          <span>
                            {isBusy ? t("adminUsers.banning") : t("adminUsers.banAction")}
                          </span>
                        </Button>
                      </div>
                    </form>
                  ) : null}

                  {isBanned && activeUnbanDraft ? (
                    <form
                      onSubmit={handleSubmitUnban}
                      className="flex flex-col gap-3 rounded-xl border border-[var(--status-success)]/25 bg-[var(--bg-surface)] p-4"
                    >
                      <div className="flex items-center gap-2">
                        <RotateCcw
                          className="h-4 w-4 text-[var(--status-success)]"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                          {t("adminUsers.unbanSectionTitle")}
                        </h3>
                      </div>

                      <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                        {t("adminUsers.unbanConfirmNote")}
                      </p>

                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor={`unban-reason-${user.id}`}>
                          {t("adminUsers.unbanReasonLabel")}
                        </Label>
                        <textarea
                          id={`unban-reason-${user.id}`}
                          value={activeUnbanDraft.reason}
                          onChange={(event) =>
                            setUnbanDraft({
                              ...activeUnbanDraft,
                              reason: event.target.value,
                              error: null,
                            })
                          }
                          placeholder={t("adminUsers.unbanReasonPlaceholder")}
                          maxLength={500}
                          disabled={isBusy}
                          className={TEXTAREA_CLASS}
                        />
                      </div>

                      {activeUnbanDraft.error ? (
                        <p
                          role="alert"
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--status-danger)]"
                        >
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          <span>{activeUnbanDraft.error}</span>
                        </p>
                      ) : null}

                      <div className="flex justify-end">
                        <Button type="submit" size="sm" disabled={isBusy}>
                          <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          <span>
                            {isBusy ? t("adminUsers.unbanning") : t("adminUsers.unbanAction")}
                          </span>
                        </Button>
                      </div>
                    </form>
                  ) : null}

                  {activeSanctionDraft ? (
                    <section className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <ShieldBan
                            className="h-4 w-4 text-[var(--accent-coral)]"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                            {t("adminSanctions.sectionTitle")}
                          </h3>
                        </div>
                        {activeSanctions.length > 0 ? (
                          <Badge variant="warning" className="text-[11px] tabular-nums">
                            {t("adminSanctions.activeCount", { count: activeSanctions.length })}
                          </Badge>
                        ) : null}
                      </div>

                      <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                        {t("adminSanctions.sectionDesc")}
                      </p>

                      {activeSanctions.length === 0 ? (
                        <p className="rounded-lg border border-dashed border-[var(--border-default)] bg-[var(--bg-subtle)]/50 px-3 py-2.5 text-xs text-[var(--text-muted)]">
                          {t("adminSanctions.emptyActive")}
                        </p>
                      ) : (
                        <ul className="flex flex-col gap-2">
                          {activeSanctions.map((sanction) => {
                            const isRevokingThis = isBusy && revokingSanctionId === sanction.id;
                            return (
                              <li
                                key={sanction.id}
                                className="flex flex-col gap-2 rounded-lg border border-[#fed7aa] bg-[var(--accent-coral-soft)]/50 p-3 text-xs"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <Badge variant="coral" className="text-[11px]">
                                      {t(`adminSanctions.scopes.${sanction.scope}`)}
                                    </Badge>
                                    <Badge variant="outline" className="text-[11px] tabular-nums">
                                      <Clock className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                                      <span>
                                        {sanction.expiresAt
                                          ? t("adminSanctions.expiresAtPrefix", {
                                              time: formatVnDateTime(sanction.expiresAt),
                                            })
                                          : t("adminSanctions.permanentBadge")}
                                      </span>
                                    </Badge>
                                  </div>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={isBusy}
                                    onClick={() => handleRevokeSanction(sanction.id)}
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                    <span>
                                      {isRevokingThis
                                        ? t("adminSanctions.revokingAction")
                                        : t("adminSanctions.revokeAction")}
                                    </span>
                                  </Button>
                                </div>
                                <p className="leading-relaxed text-[var(--text-primary)]">
                                  {sanction.reasonPlain}
                                </p>
                              </li>
                            );
                          })}
                        </ul>
                      )}

                      <form
                        onSubmit={handleSubmitApplySanction}
                        className="flex flex-col gap-3 border-t border-[var(--border-default)] pt-3"
                      >
                        <div className="grid gap-2.5 sm:grid-cols-2">
                          <div className="flex flex-col gap-1.5">
                            <Label htmlFor={`sanction-scope-${user.id}`}>
                              {t("adminSanctions.scopeLabel")}
                            </Label>
                            <select
                              id={`sanction-scope-${user.id}`}
                              value={activeSanctionDraft.scope}
                              disabled={isBusy}
                              onChange={(event) =>
                                setSanctionDraft({
                                  ...activeSanctionDraft,
                                  scope: event.target.value as UserSanctionScope,
                                  error: null,
                                })
                              }
                              className={cn(ADMIN_FILTER_SELECT_CLASS, "w-full sm:w-full")}
                            >
                              {USER_SANCTION_SCOPES.map((scopeOption) => (
                                <option key={scopeOption} value={scopeOption}>
                                  {t(`adminSanctions.scopes.${scopeOption}`)}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="flex flex-col gap-1.5">
                            <Label htmlFor={`sanction-duration-${user.id}`}>
                              {t("adminSanctions.durationLabel")}
                            </Label>
                            <select
                              id={`sanction-duration-${user.id}`}
                              value={activeSanctionDraft.duration}
                              disabled={isBusy}
                              onChange={(event) =>
                                setSanctionDraft({
                                  ...activeSanctionDraft,
                                  duration: event.target.value as SanctionDurationPreset,
                                  error: null,
                                })
                              }
                              className={cn(ADMIN_FILTER_SELECT_CLASS, "w-full sm:w-full")}
                            >
                              {SANCTION_DURATION_PRESETS.map((preset) => (
                                <option key={preset} value={preset}>
                                  {t(`adminSanctions.durations.${preset}`)}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <p className="text-[11px] text-[var(--text-muted)]">
                          {t(`adminSanctions.scopeDescriptions.${activeSanctionDraft.scope}`)}
                        </p>

                        <div className="flex flex-col gap-1.5">
                          <Label htmlFor={`sanction-reason-${user.id}`}>
                            {t("adminSanctions.reasonLabel")}
                          </Label>
                          <textarea
                            id={`sanction-reason-${user.id}`}
                            value={activeSanctionDraft.reason}
                            onChange={(event) =>
                              setSanctionDraft({
                                ...activeSanctionDraft,
                                reason: event.target.value,
                                error: null,
                              })
                            }
                            placeholder={t("adminSanctions.reasonPlaceholder")}
                            maxLength={500}
                            disabled={isBusy}
                            className={TEXTAREA_CLASS}
                          />
                        </div>

                        {activeSanctionDraft.error ? (
                          <p
                            role="alert"
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--status-danger)]"
                          >
                            <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                            <span>{activeSanctionDraft.error}</span>
                          </p>
                        ) : null}

                        <div className="flex justify-end">
                          <Button
                            type="submit"
                            size="sm"
                            variant="outline"
                            disabled={isBusy || activeSanctionDraft.reason.trim().length < 5}
                          >
                            <ShieldBan className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            <span>
                              {isBusy
                                ? t("adminSanctions.applyingAction")
                                : t("adminSanctions.applyAction")}
                            </span>
                          </Button>
                        </div>
                      </form>
                    </section>
                  ) : null}

                  {canChangeRole && activeRoleDraft ? (
                    <form
                      onSubmit={handleSubmitRoleChange}
                      className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4"
                    >
                      <div className="flex items-center gap-2">
                        <UserCog
                          className="h-4 w-4 text-[var(--accent-sky)]"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                          {t("adminUsers.roleSectionTitle")}
                        </h3>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor={`role-select-${user.id}`}>
                          {t("adminUsers.roleSelectLabel")}
                        </Label>
                        <select
                          id={`role-select-${user.id}`}
                          value={activeRoleDraft.nextRole}
                          disabled={isBusy}
                          onChange={(event) =>
                            setRoleDraft({
                              ...activeRoleDraft,
                              nextRole: event.target.value as PlatformRole,
                              confirmed: false,
                              error: null,
                            })
                          }
                          className={cn(ADMIN_FILTER_SELECT_CLASS, "w-full sm:w-full")}
                        >
                          {PLATFORM_ROLES.map((roleOption) => (
                            <option key={roleOption} value={roleOption}>
                              {t(`adminUsers.roles.${roleOption}`)}
                            </option>
                          ))}
                        </select>
                      </div>

                      {isPromotingWithout2fa ? (
                        <div
                          role="alert"
                          className="flex items-start gap-2 rounded-lg border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] px-3 py-2.5 text-xs text-[var(--status-warning-text)]"
                        >
                          <AlertTriangle
                            className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warning)]"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <p className="leading-relaxed">
                            {t("adminUsers.rolePromote2faWarning")}
                          </p>
                        </div>
                      ) : null}

                      {isRoleDowngrade ? (
                        <div
                          role="note"
                          className="flex items-start gap-2 rounded-lg border border-[#bae6fd] bg-[var(--accent-sky-soft)]/70 px-3 py-2.5 text-xs text-[var(--accent-sky-text)]"
                        >
                          <Info
                            className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-sky)]"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <p className="leading-relaxed">
                            {t("adminUsers.roleDowngradeSessionNotice")}
                          </p>
                        </div>
                      ) : null}

                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor={`role-reason-${user.id}`}>
                          {t("adminUsers.roleReasonLabel")}
                        </Label>
                        <textarea
                          id={`role-reason-${user.id}`}
                          value={activeRoleDraft.reason}
                          onChange={(event) =>
                            setRoleDraft({
                              ...activeRoleDraft,
                              reason: event.target.value,
                              error: null,
                            })
                          }
                          placeholder={t("adminUsers.roleReasonPlaceholder")}
                          maxLength={500}
                          disabled={isBusy}
                          className={TEXTAREA_CLASS}
                        />
                      </div>

                      <label className="flex cursor-pointer items-start gap-2 text-xs text-[var(--text-primary)]">
                        <input
                          type="checkbox"
                          checked={activeRoleDraft.confirmed}
                          disabled={isBusy}
                          onChange={(event) =>
                            setRoleDraft({
                              ...activeRoleDraft,
                              confirmed: event.target.checked,
                              error: null,
                            })
                          }
                          className="mt-0.5 h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent-primary)]"
                        />
                        <span className="leading-relaxed">
                          {t("adminUsers.roleConfirmCheckbox")}
                        </span>
                      </label>

                      {activeRoleDraft.error ? (
                        <p
                          role="alert"
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--status-danger)]"
                        >
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          <span>{activeRoleDraft.error}</span>
                        </p>
                      ) : null}

                      <div className="flex justify-end">
                        <Button
                          type="submit"
                          size="sm"
                          disabled={
                            isBusy ||
                            !selectedRoleChanged ||
                            activeRoleDraft.reason.trim().length < 5 ||
                            !activeRoleDraft.confirmed
                          }
                        >
                          <UserCog className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          <span>
                            {isBusy
                              ? t("adminUsers.roleUpdating")
                              : t("adminUsers.roleUpdateAction")}
                          </span>
                        </Button>
                      </div>
                    </form>
                  ) : null}
                </>
              )}
            </div>

            <SheetFooter>
              <Button type="button" size="sm" variant="outline" onClick={onClose}>
                <span>{t("common.close")}</span>
              </Button>
            </SheetFooter>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
