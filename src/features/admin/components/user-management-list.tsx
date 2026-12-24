"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Clock,
  MailCheck,
  MailX,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  ADMIN_FILTER_SELECT_CLASS,
  AdminFeedbackBanner,
  AdminQueueFilterBar,
  AdminQueuePagination,
  AdminQueueTableRegion,
  AdminQueueTargetBanner,
  isInteractiveRowTarget,
  type AdminQueueTableHeader,
} from "@/features/admin/components/admin-queue-primitives";
import { AdminStepUpDialog } from "@/features/admin/components/admin-step-up-dialog";
import {
  getPlatformRoleBadge,
  getUserStatusBadge,
  UserDetailDrawer,
  type ExecuteAdminUserActionOptions,
  type UserRowFeedback,
} from "@/features/admin/components/user-detail-drawer";
import {
  USER_ROLE_FILTERS,
  USER_STATUS_FILTERS,
  type UserRoleFilter,
  type UserStatusFilter,
} from "@/features/admin/users-schemas";
import type {
  AdminUserListItem,
  AdminUsersCounts,
  AdminUserServiceResult,
} from "@/features/admin/users-service";
import type { PlatformRole } from "@/db/schema";
import { formatVnDateTime } from "@/lib/datetime";
import { useT } from "@/components/i18n/locale-provider";
import { cn } from "@/lib/utils";

export interface UserManagementListProps {
  users: AdminUserListItem[];
  counts: AdminUsersCounts;
  currentActorId: string;
  currentActorRole: PlatformRole;
  activeStatus: UserStatusFilter;
  activeRole: UserRoleFilter;
  query?: string;
  targetId?: string | null;
  total?: number;
  page?: number;
  pageSize?: number;
}

function buildUsersHref(params: {
  status: UserStatusFilter;
  role: UserRoleFilter;
  query?: string;
  page?: number;
}): string {
  const qs = new URLSearchParams();
  if (params.status !== "all") {
    qs.set("status", params.status);
  }
  if (params.role !== "all") {
    qs.set("role", params.role);
  }
  if (params.query?.trim()) {
    qs.set("q", params.query.trim());
  }
  if (params.page && params.page > 1) {
    qs.set("page", String(params.page));
  }
  const str = qs.toString();
  return str ? `/admin/users?${str}` : "/admin/users";
}

function getStatusTabCount(status: UserStatusFilter, counts: AdminUsersCounts): number {
  switch (status) {
    case "active":
      return counts.active;
    case "banned":
      return counts.banned;
    default:
      return counts.all;
  }
}

export function UserManagementList({
  users,
  counts,
  currentActorId,
  currentActorRole,
  activeStatus,
  activeRole,
  query = "",
  targetId = null,
  total,
  page = 1,
  pageSize = 25,
}: UserManagementListProps) {
  const t = useT();
  const router = useRouter();
  const userTableHeaders = React.useMemo<ReadonlyArray<AdminQueueTableHeader>>(
    () => [
      { key: "user", label: t("adminUsers.columns.user") },
      { key: "role", label: t("adminUsers.columns.role") },
      { key: "security", label: t("adminUsers.columns.security") },
      { key: "status", label: t("adminUsers.columns.status") },
      { key: "actions", label: t("adminUsers.columns.actions"), align: "right" },
    ],
    [t],
  );
  const [searchInput, setSearchInput] = React.useState(query);
  const [busyUserId, setBusyUserId] = React.useState<string | null>(null);
  const [feedbackByUser, setFeedbackByUser] = React.useState<Record<string, UserRowFeedback>>({});
  const [pendingStepUp, setPendingStepUp] = React.useState<{
    userId: string;
    actionLabel: string;
    runner: () => Promise<AdminUserServiceResult<object>>;
    successMessage: string;
    onSuccess?: () => void;
  } | null>(null);

  const initialTargetUser = targetId
    ? users.find((user) => user.id === targetId) ?? null
    : null;
  const [selectedUserId, setSelectedUserId] = React.useState<string | null>(
    initialTargetUser?.id ?? null
  );
  const [completedSnapshot, setCompletedSnapshot] = React.useState<AdminUserListItem | null>(
    initialTargetUser
  );
  const [lastAutoTargetId, setLastAutoTargetId] = React.useState<string | null>(
    initialTargetUser ? targetId : null
  );

  if (targetId && targetId !== lastAutoTargetId) {
    const matched = users.find((user) => user.id === targetId);
    if (matched) {
      setLastAutoTargetId(targetId);
      setSelectedUserId(matched.id);
      setCompletedSnapshot(matched);
    }
  }

  const effectiveTotal = total ?? users.length;
  const totalPages = Math.max(1, Math.ceil(effectiveTotal / pageSize));

  const liveSelectedIndex = selectedUserId
    ? users.findIndex((item) => item.id === selectedUserId)
    : -1;
  const liveSelectedUser = liveSelectedIndex >= 0 ? users[liveSelectedIndex]! : null;

  const activeDrawerUser =
    liveSelectedUser ??
    (completedSnapshot && completedSnapshot.id === selectedUserId ? completedSnapshot : null);
  const isDetachedFromList = Boolean(selectedUserId && !liveSelectedUser && activeDrawerUser);

  function handleSearchSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    router.push(
      buildUsersHref({
        status: activeStatus,
        role: activeRole,
        query: searchInput,
        page: 1,
      })
    );
  }

  function handleRoleChange(nextRole: UserRoleFilter) {
    router.push(
      buildUsersHref({
        status: activeStatus,
        role: nextRole,
        query,
        page: 1,
      })
    );
  }

  function handleResetFilters() {
    setSearchInput("");
    router.push("/admin/users");
  }

  function handleOpenDrawer(user: AdminUserListItem) {
    setSelectedUserId(user.id);
    setCompletedSnapshot(user);
  }

  function handleCloseDrawer() {
    setSelectedUserId(null);
    setCompletedSnapshot(null);
  }

  function handleRowClick(event: React.MouseEvent, user: AdminUserListItem) {
    if (isInteractiveRowTarget(event.target)) {
      return;
    }
    handleOpenDrawer(user);
  }

  function handleDrawerPrev() {
    if (liveSelectedIndex > 0) {
      const prevUser = users[liveSelectedIndex - 1];
      if (prevUser) {
        handleOpenDrawer(prevUser);
      }
    }
  }

  function handleDrawerNext() {
    if (liveSelectedIndex >= 0 && liveSelectedIndex < users.length - 1) {
      const nextUser = users[liveSelectedIndex + 1];
      if (nextUser) {
        handleOpenDrawer(nextUser);
      }
    }
  }

  function handleJumpToNextAvailable() {
    const nextUser = users[0];
    if (nextUser) {
      handleOpenDrawer(nextUser);
      return;
    }
    handleCloseDrawer();
  }

  async function executeAction<T extends object>(
    userId: string,
    runner: () => Promise<AdminUserServiceResult<T>>,
    successMessage: string,
    options?: ExecuteAdminUserActionOptions
  ): Promise<boolean> {
    setBusyUserId(userId);
    try {
      const result = await runner();
      if (!result.ok) {
        if (result.code === "ADMIN_STEP_UP_REQUIRED") {
          setPendingStepUp({
            userId,
            actionLabel: options?.stepUpActionLabel ?? t("adminStepUp.actions.banUser"),
            runner: runner as () => Promise<AdminUserServiceResult<object>>,
            successMessage,
            onSuccess: options?.onSuccess,
          });
          return false;
        }
        setFeedbackByUser((prev) => ({
          ...prev,
          [userId]: { type: "error", message: result.error },
        }));
        return false;
      }

      if (selectedUserId === userId) {
        const latestUser = users.find((item) => item.id === userId);
        if (latestUser) {
          setCompletedSnapshot(latestUser);
        }
      }

      setFeedbackByUser((prev) => ({
        ...prev,
        [userId]: { type: "success", message: successMessage },
      }));
      options?.onSuccess?.();
      router.refresh();
      return true;
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleStepUpVerified() {
    if (!pendingStepUp) {
      return;
    }
    const pending = pendingStepUp;
    setPendingStepUp(null);
    await executeAction(pending.userId, pending.runner, pending.successMessage, {
      stepUpActionLabel: pending.actionLabel,
      onSuccess: pending.onSuccess,
    });
  }

  const hasActiveFilters =
    activeStatus !== "all" || activeRole !== "all" || query.trim().length > 0;

  return (
    <div className="flex flex-col gap-4">
      <AdminQueueFilterBar
        tabs={
          <nav
            aria-label={t("adminUsers.statusFilterLabel")}
            className="flex flex-wrap items-center gap-2"
          >
            {USER_STATUS_FILTERS.map((statusValue) => {
              const isActive = activeStatus === statusValue;
              const tabCount = getStatusTabCount(statusValue, counts);
              return (
                <Link
                  key={statusValue}
                  href={buildUsersHref({
                    status: statusValue,
                    role: activeRole,
                    query,
                    page: 1,
                  })}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors duration-150",
                    isActive
                      ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--status-success-text)]"
                      : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  )}
                >
                  <span>{t(`adminUsers.statusFilters.${statusValue}`)}</span>
                  <span
                    className={cn(
                      "rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums",
                      statusValue === "banned" && tabCount > 0
                        ? "border-[#fecaca] bg-[var(--status-danger-soft)] text-[var(--status-danger-text)]"
                        : "border-transparent bg-[var(--bg-subtle)] font-medium text-[var(--text-muted)]"
                    )}
                  >
                    {tabCount}
                  </span>
                </Link>
              );
            })}
          </nav>
        }
        controls={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={t("adminUsers.roleFilterLabel")}
              value={activeRole}
              onChange={(event) => handleRoleChange(event.target.value as UserRoleFilter)}
              className={cn(ADMIN_FILTER_SELECT_CLASS, "sm:w-48")}
            >
              {USER_ROLE_FILTERS.map((roleValue) => (
                <option key={roleValue} value={roleValue}>
                  {t(`adminUsers.roleFilters.${roleValue}`)}
                </option>
              ))}
            </select>

            <form onSubmit={handleSearchSubmit} className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px] flex-1 sm:w-64 sm:flex-none">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <Input
                  type="search"
                  aria-label={t("adminUsers.searchPlaceholder")}
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder={t("adminUsers.searchPlaceholder")}
                  className="h-9 pl-9"
                />
              </div>
              <Button type="submit" size="sm">
                <span>{t("adminFull.common.search")}</span>
              </Button>
              {hasActiveFilters ? (
                <Button type="button" size="sm" variant="ghost" onClick={handleResetFilters}>
                  <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("adminFull.common.reset")}</span>
                </Button>
              ) : null}
            </form>
          </div>
        }
        summary={
          <span>
            {t("adminOps.paginationSummary", {
              page,
              totalPages,
              total: effectiveTotal,
            })}{" "}
            · {t("adminFull.user.systemAdminsCount", { count: counts.admins })}
          </span>
        }
      />

      {targetId ? (
        <AdminQueueTargetBanner
          targetId={targetId}
          clearHref={buildUsersHref({ status: activeStatus, role: activeRole, query })}
        />
      ) : null}

      {users.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-2 py-12 text-center">
            <Users className="h-8 w-8 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
            <p className="text-sm font-medium text-[var(--text-primary)]">
              {t("adminUsers.emptyTitle")}
            </p>
            <p className="text-xs text-[var(--text-muted)]">{t("adminUsers.emptyDescription")}</p>
          </CardContent>
        </Card>
      ) : (
        <>
          <AdminQueueTableRegion
            ariaLabel={t("adminFull.user.tableAria")}
            headers={userTableHeaders}
          >
            {users.map((user) => {
              const roleBadge = getPlatformRoleBadge(user.platformRole, t);
              const statusBadge = getUserStatusBadge(user.bannedAt, t);
              const isSelf = user.id === currentActorId;
              const isTargeted = Boolean(targetId && user.id === targetId);
              const isSelected = selectedUserId === user.id;
              const feedback = feedbackByUser[user.id];

              return (
                <tr
                  key={user.id}
                  data-queue-row=""
                  data-queue-item-id={user.id}
                  onClick={(event) => handleRowClick(event, user)}
                  className={cn(
                    "cursor-pointer align-top transition-colors duration-150 hover:bg-[var(--bg-subtle)]/70",
                    isTargeted ? "bg-[var(--accent-coral-soft)]/30" : undefined,
                    isSelected ? "bg-[var(--accent-sky-soft)]/30" : undefined
                  )}
                >
                  <td className="px-4 py-3">
                    <div className="flex min-w-0 flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate font-semibold text-[var(--text-primary)]">
                          {user.name}
                        </span>
                        {isSelf ? (
                          <Badge variant="secondary" className="text-[11px]">
                            {t("adminUsers.badges.selfAccount")}
                          </Badge>
                        ) : null}
                      </div>
                      <span className="truncate text-xs text-[var(--text-secondary)]">
                        {user.email}
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                        {t("adminFull.user.workspacesAndApps", {
                          workspaces: user.memberships.length,
                          apps: user.applicationsCount,
                        })}
                      </span>
                      {feedback && !isSelected ? (
                        <AdminFeedbackBanner
                          type={feedback.type}
                          message={feedback.message}
                          className="mt-1"
                        />
                      ) : null}
                    </div>
                  </td>

                  <td className="whitespace-nowrap px-4 py-3">
                    <Badge variant={roleBadge.variant}>{roleBadge.label}</Badge>
                  </td>

                  <td className="px-4 py-3">
                    <div className="flex flex-col items-start gap-1.5">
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
                      <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                        {user.emailVerified ? (
                          <MailCheck
                            className="h-3 w-3 text-[var(--status-success)]"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        ) : (
                          <MailX
                            className="h-3 w-3 text-[var(--status-warning)]"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        )}
                        <span>
                          {user.emailVerified
                            ? t("adminUsers.badges.emailVerified")
                            : t("adminUsers.badges.emailUnverified")}
                        </span>
                      </span>
                    </div>
                  </td>

                  <td className="whitespace-nowrap px-4 py-3">
                    <div className="flex flex-col items-start gap-1">
                      <Badge variant={statusBadge.variant}>{statusBadge.label}</Badge>
                      {user.bannedAt && user.banExpiresAt ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--status-danger-text)] tabular-nums">
                          <Clock className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          <span>
                            {t("adminSanctions.banExpiresLabel")}: {formatVnDateTime(user.banExpiresAt)}
                          </span>
                        </span>
                      ) : null}
                      {(user.activeSanctions?.length ?? 0) > 0 ? (
                        <Badge variant="warning" className="text-[11px] tabular-nums">
                          {t("adminSanctions.activeCount", {
                            count: user.activeSanctions?.length ?? 0,
                          })}
                        </Badge>
                      ) : null}
                      <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                        {user.bannedAt
                          ? formatVnDateTime(user.bannedAt)
                          : formatVnDateTime(user.createdAt)}
                      </span>
                    </div>
                  </td>

                  <td className="px-4 py-3 text-right">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleOpenDrawer(user)}
                    >
                      <span>{t("adminOps.inspectAction")}</span>
                    </Button>
                  </td>
                </tr>
              );
            })}
          </AdminQueueTableRegion>

          <div className="flex flex-col gap-2.5 md:hidden">
            {users.map((user) => {
              const roleBadge = getPlatformRoleBadge(user.platformRole, t);
              const statusBadge = getUserStatusBadge(user.bannedAt, t);
              const isSelf = user.id === currentActorId;
              const isTargeted = Boolean(targetId && user.id === targetId);
              const isSelected = selectedUserId === user.id;
              const feedback = feedbackByUser[user.id];

              return (
                <div
                  key={user.id}
                  data-queue-row=""
                  data-queue-item-id={user.id}
                  onClick={(event) => handleRowClick(event, user)}
                  className={cn(
                    "flex cursor-pointer flex-col gap-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 transition-colors duration-150 hover:border-[var(--border-strong)]",
                    isTargeted
                      ? "border-[var(--accent-coral)] ring-2 ring-[var(--accent-coral)]/20"
                      : undefined,
                    isSelected ? "border-[var(--accent-sky)]" : undefined
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                          {user.name}
                        </p>
                        {isSelf ? (
                          <Badge variant="secondary" className="text-[11px]">
                            {t("adminUsers.badges.selfAccount")}
                          </Badge>
                        ) : null}
                      </div>
                      <p className="truncate text-xs text-[var(--text-secondary)]">{user.email}</p>
                    </div>
                    <Badge variant={statusBadge.variant} className="shrink-0">
                      {statusBadge.label}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant={roleBadge.variant} className="text-[11px]">
                      {roleBadge.label}
                    </Badge>
                    <Badge
                      variant={user.twoFactorEnabled ? "success" : "outline"}
                      className="text-[11px]"
                    >
                      {user.twoFactorEnabled
                        ? t("adminUsers.badges.twoFactorEnabled")
                        : t("adminUsers.badges.twoFactorDisabled")}
                    </Badge>
                    {user.bannedAt && user.banExpiresAt ? (
                      <Badge variant="danger" className="text-[11px] tabular-nums">
                        {t("adminSanctions.banExpiresLabel")}: {formatVnDateTime(user.banExpiresAt)}
                      </Badge>
                    ) : null}
                    {(user.activeSanctions?.length ?? 0) > 0 ? (
                      <Badge variant="warning" className="text-[11px] tabular-nums">
                        {t("adminSanctions.activeCount", {
                          count: user.activeSanctions?.length ?? 0,
                        })}
                      </Badge>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-2">
                    <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                      {t("adminFull.user.workspacesAndAppsShort", {
                        workspaces: user.memberships.length,
                        apps: user.applicationsCount,
                      })}{" "}
                      · {formatVnDateTime(user.bannedAt ?? user.createdAt)}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleOpenDrawer(user)}
                    >
                      <span>{t("adminOps.inspectAction")}</span>
                    </Button>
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
        ariaLabel={t("adminFull.user.paginationAria")}
        page={page}
        totalPages={totalPages}
        total={effectiveTotal}
        prevHref={buildUsersHref({
          status: activeStatus,
          role: activeRole,
          query,
          page: Math.max(1, page - 1),
        })}
        nextHref={buildUsersHref({
          status: activeStatus,
          role: activeRole,
          query,
          page: Math.min(totalPages, page + 1),
        })}
      />

      <UserDetailDrawer
        user={activeDrawerUser}
        currentActorId={currentActorId}
        currentActorRole={currentActorRole}
        isDetachedFromList={isDetachedFromList}
        currentIndex={liveSelectedIndex}
        total={users.length}
        hasNextInQueue={users.length > 0}
        busyUserId={busyUserId}
        feedback={activeDrawerUser ? feedbackByUser[activeDrawerUser.id] : undefined}
        onClose={handleCloseDrawer}
        onPrev={handleDrawerPrev}
        onNext={handleDrawerNext}
        onJumpToNextAvailable={handleJumpToNextAvailable}
        onExecuteAction={executeAction}
      />

      <AdminStepUpDialog
        open={pendingStepUp !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingStepUp(null);
          }
        }}
        actionLabel={pendingStepUp?.actionLabel}
        onVerified={handleStepUpVerified}
      />
    </div>
  );
}
