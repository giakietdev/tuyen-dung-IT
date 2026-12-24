"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Clock, Loader2, Mail, ShieldCheck, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { OrgRole } from "@/db/schema/workspace";
import {
  removeOrgMemberAction,
  revokeOrgInvitationAction,
  updateOrgMemberRoleAction,
} from "@/features/workspace/actions";
import {
  WORKSPACE_ROLE_BADGE_VARIANTS,
  WORKSPACE_ROLE_LABEL_KEYS,
} from "@/features/workspace/role-meta";
import { useT } from "@/components/i18n/locale-provider";
import { formatVnDate } from "@/lib/datetime";

export interface TeamMemberRow {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: OrgRole;
  workEmail: string | null;
  joinedAt: string;
}

export interface PendingInvitationRow {
  id: string;
  email: string;
  role: OrgRole;
  expiresAt: string;
  createdAt: string;
}

export interface TeamMembersTableProps {
  orgSlug: string;
  canManageTeam: boolean;
  currentUserId?: string;
  currentUserRole?: OrgRole;
  membersList: readonly TeamMemberRow[];
  pendingInvitations: readonly PendingInvitationRow[];
}

const ASSIGNABLE_ROLES_FOR_OWNER: readonly OrgRole[] = [
  "owner",
  "company_admin",
  "recruiter",
  "hiring_manager",
];

const ASSIGNABLE_ROLES_FOR_ADMIN: readonly OrgRole[] = [
  "company_admin",
  "recruiter",
  "hiring_manager",
];

export function TeamMembersTable({
  orgSlug,
  canManageTeam,
  currentUserId,
  currentUserRole,
  membersList,
  pendingInvitations,
}: TeamMembersTableProps) {
  const t = useT();
  const router = useRouter();
  const [revokingId, setRevokingId] = React.useState<string | null>(null);
  const [updatingMemberId, setUpdatingMemberId] = React.useState<string | null>(null);
  const [removingMemberId, setRemovingMemberId] = React.useState<string | null>(null);
  const [memberPendingRemoval, setMemberPendingRemoval] = React.useState<TeamMemberRow | null>(
    null,
  );
  const [roleOverrides, setRoleOverrides] = React.useState<Record<string, OrgRole>>({});
  const [removedMemberIds, setRemovedMemberIds] = React.useState<Record<string, true>>({});

  const visibleMembers = React.useMemo(
    () =>
      membersList
        .filter((member) => !removedMemberIds[member.id])
        .map((member) => ({
          ...member,
          role: roleOverrides[member.id] ?? member.role,
        })),
    [membersList, removedMemberIds, roleOverrides],
  );

  const ownerCount = React.useMemo(
    () => visibleMembers.filter((member) => member.role === "owner").length,
    [visibleMembers],
  );

  const assignableRoles =
    currentUserRole === "owner" ? ASSIGNABLE_ROLES_FOR_OWNER : ASSIGNABLE_ROLES_FOR_ADMIN;

  function canModifyMember(member: TeamMemberRow): boolean {
    if (!canManageTeam) {
      return false;
    }
    if (currentUserId && member.userId === currentUserId) {
      return false;
    }
    if (currentUserRole === "company_admin" && member.role === "owner") {
      return false;
    }
    if (member.role === "owner" && ownerCount <= 1) {
      return false;
    }
    return true;
  }

  async function handleRoleChange(member: TeamMemberRow, nextRole: OrgRole) {
    if (nextRole === member.role) {
      return;
    }
    setUpdatingMemberId(member.id);
    try {
      const result = await updateOrgMemberRoleAction({
        orgSlug,
        memberId: member.id,
        role: nextRole,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setRoleOverrides((prev) => ({ ...prev, [member.id]: nextRole }));
      toast.success(
        t("wsFull.teamMembers.roleUpdatedToast", {
          name: member.name,
          role: t(WORKSPACE_ROLE_LABEL_KEYS[nextRole]),
        }),
      );
      router.refresh();
    } catch {
      toast.error(t("wsFull.teamMembers.roleUpdateError"));
    } finally {
      setUpdatingMemberId(null);
    }
  }

  async function handleConfirmRemoveMember(member: TeamMemberRow) {
    setRemovingMemberId(member.id);
    try {
      const result = await removeOrgMemberAction({
        orgSlug,
        memberId: member.id,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setRemovedMemberIds((prev) => ({ ...prev, [member.id]: true }));
      setMemberPendingRemoval(null);
      toast.success(t("wsFull.teamMembers.memberRemovedToast", { name: member.name }));
      router.refresh();
    } catch {
      toast.error(t("wsFull.teamMembers.memberRemoveError"));
    } finally {
      setRemovingMemberId(null);
    }
  }

  async function handleRevoke(invitationId: string, email: string) {
    setRevokingId(invitationId);
    try {
      const result = await revokeOrgInvitationAction({ orgSlug, invitationId });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(t("wsFull.teamMembers.inviteRevokedToast", { email }));
      router.refresh();
    } catch {
      toast.error(t("wsFull.teamMembers.inviteRevokeError"));
    } finally {
      setRevokingId(null);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Users
                className="h-4 w-4 text-[var(--accent-primary)]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{t("wsFull.teamMembers.activeMembersTitle")}</span>
            </CardTitle>
            <CardDescription>
              {t("wsFull.teamMembers.activeMembersDescription")}
            </CardDescription>
          </div>
          <Badge variant="secondary" className="tabular-nums">
            {t("wsFull.teamMembers.membersCountBadge", { count: visibleMembers.length })}
          </Badge>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-muted)]">
                  <th scope="col" className="px-3 py-2.5">{t("workspaceUi.colMember")}</th>
                  <th scope="col" className="px-3 py-2.5">{t("workspaceUi.colRole")}</th>
                  <th scope="col" className="px-3 py-2.5">{t("workspaceUi.colWorkEmail")}</th>
                  <th scope="col" className="px-3 py-2.5 text-right">{t("workspaceUi.colJoinedAt")}</th>
                  {canManageTeam ? (
                    <th scope="col" className="px-3 py-2.5 text-right">{t("workspaceUi.colActions")}</th>
                  ) : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {visibleMembers.map((member) => {
                  const canEditRow = canModifyMember(member);
                  const isUpdating = updatingMemberId === member.id;
                  const isRemoving = removingMemberId === member.id;
                  const isSelf = Boolean(currentUserId && member.userId === currentUserId);

                  return (
                    <tr
                      key={member.id}
                      data-testid={`team-member-row-${member.id}`}
                      className="transition-colors duration-150 hover:bg-[var(--bg-subtle)]/60"
                    >
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                          <span>{member.name}</span>
                          {isSelf ? (
                            <span className="text-[11px] font-normal text-[var(--text-muted)]">
                              {t("wsFull.common.youSuffix")}
                            </span>
                          ) : null}
                        </div>
                        <div className="text-xs text-[var(--text-muted)]">{member.email}</div>
                      </td>
                      <td className="px-3 py-3">
                        {canEditRow ? (
                          <div className="flex items-center gap-2">
                            <Badge variant={WORKSPACE_ROLE_BADGE_VARIANTS[member.role]}>
                              {t(WORKSPACE_ROLE_LABEL_KEYS[member.role])}
                            </Badge>
                            <select
                              aria-label={t("wsFull.teamMembers.changeRoleAria", {
                                name: member.name,
                              })}
                              value={member.role}
                              disabled={isUpdating || isRemoving}
                              onChange={(event) =>
                                void handleRoleChange(member, event.target.value as OrgRole)
                              }
                              className="h-8 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-xs font-medium text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {assignableRoles.map((roleOption) => (
                                <option key={roleOption} value={roleOption}>
                                  {t(WORKSPACE_ROLE_LABEL_KEYS[roleOption])}
                                </option>
                              ))}
                            </select>
                          </div>
                        ) : (
                          <Badge variant={WORKSPACE_ROLE_BADGE_VARIANTS[member.role]}>
                            {t(WORKSPACE_ROLE_LABEL_KEYS[member.role])}
                          </Badge>
                        )}
                      </td>
                      <td className="px-3 py-3 text-xs text-[var(--text-secondary)]">
                        {member.workEmail ? (
                          <span className="inline-flex items-center gap-1 font-mono">
                            <ShieldCheck
                              className="h-3.5 w-3.5 text-[var(--status-success)]"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            {member.workEmail}
                          </span>
                        ) : (
                          <span className="text-[var(--text-muted)]">
                            {t("wsFull.teamMembers.workEmailUnset")}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right text-xs text-[var(--text-muted)] tabular-nums">
                        {formatVnDate(member.joinedAt)}
                      </td>
                      {canManageTeam ? (
                        <td className="px-3 py-3 text-right">
                          {canEditRow ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={isUpdating || isRemoving}
                              onClick={() => setMemberPendingRemoval(member)}
                              className="text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)] hover:text-[var(--status-danger-text)]"
                            >
                              {isRemoving ? (
                                <Loader2
                                  className="h-3.5 w-3.5 animate-spin"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                              ) : (
                                <Trash2
                                  className="h-3.5 w-3.5"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                              )}
                              <span>{t("wsFull.common.delete")}</span>
                            </Button>
                          ) : (
                            <span className="text-xs text-[var(--text-muted)]">—</span>
                          )}
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Mail
                className="h-4 w-4 text-[var(--accent-primary)]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{t("wsFull.teamMembers.pendingInvitesTitle")}</span>
            </CardTitle>
            <CardDescription>
              {t("wsFull.teamMembers.pendingInvitesDescription")}
            </CardDescription>
          </div>
          <Badge variant="outline" className="tabular-nums">
            {t("wsFull.teamMembers.pendingCountBadge", { count: pendingInvitations.length })}
          </Badge>
        </CardHeader>
        <CardContent>
          {pendingInvitations.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--border-default)] bg-[var(--bg-subtle)]/50 px-4 py-8 text-center text-sm text-[var(--text-muted)]">
              {t("wsFull.teamMembers.noPendingInvites")}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-muted)]">
                    <th className="px-3 py-2.5">{t("workspaceUi.colInvitedEmail")}</th>
                    <th className="px-3 py-2.5">{t("workspaceUi.colRole")}</th>
                    <th className="px-3 py-2.5">{t("workspaceUi.colExpiresAt")}</th>
                    {canManageTeam ? (
                      <th className="px-3 py-2.5 text-right">{t("workspaceUi.colActions")}</th>
                    ) : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-default)]">
                  {pendingInvitations.map((invite) => {
                    const isRevoking = revokingId === invite.id;
                    return (
                      <tr
                        key={invite.id}
                        className="transition-colors duration-150 hover:bg-[var(--bg-subtle)]/60"
                      >
                        <td className="px-3 py-3 font-medium text-[var(--text-primary)]">
                          {invite.email}
                        </td>
                        <td className="px-3 py-3">
                          <Badge variant={WORKSPACE_ROLE_BADGE_VARIANTS[invite.role]}>
                            {t(WORKSPACE_ROLE_LABEL_KEYS[invite.role])}
                          </Badge>
                        </td>
                        <td className="px-3 py-3">
                          <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)] tabular-nums">
                            <Clock className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            {formatVnDate(invite.expiresAt)}
                          </span>
                        </td>
                        {canManageTeam ? (
                          <td className="px-3 py-3 text-right">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={isRevoking}
                              onClick={() => handleRevoke(invite.id, invite.email)}
                              className="text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)] hover:text-[var(--status-danger-text)]"
                            >
                              {isRevoking ? (
                                <Loader2
                                  className="h-3.5 w-3.5 animate-spin"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                              ) : (
                                <Trash2
                                  className="h-3.5 w-3.5"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                              )}
                              <span>{t("wsFull.teamMembers.revokeButton")}</span>
                            </Button>
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(memberPendingRemoval)}
        onOpenChange={(open) => {
          if (!open && removingMemberId === null) {
            setMemberPendingRemoval(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("wsFull.teamMembers.removeDialogTitle")}</DialogTitle>
            <DialogDescription>
              {t("wsFull.teamMembers.removeDialogDescPrefix")}{" "}
              <span className="font-semibold text-[var(--text-primary)]">
                {memberPendingRemoval?.name}
              </span>{" "}
              ({memberPendingRemoval?.email}) {t("wsFull.teamMembers.removeDialogDescSuffix")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              autoFocus
              disabled={removingMemberId !== null}
              onClick={() => setMemberPendingRemoval(null)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={removingMemberId !== null || !memberPendingRemoval}
              onClick={() => {
                if (memberPendingRemoval) {
                  void handleConfirmRemoveMember(memberPendingRemoval);
                }
              }}
            >
              {removingMemberId !== null
                ? t("wsFull.common.deleting")
                : t("wsFull.teamMembers.confirmRemoveButton")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
