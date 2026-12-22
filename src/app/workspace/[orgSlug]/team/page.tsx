import type { Metadata } from "next";
import { and, asc, desc, eq, gt } from "drizzle-orm";
import { db } from "@/db";
import { invitations, members, users } from "@/db/schema";
import { ForbiddenError, requireOrgMember } from "@/features/auth/guards";
import { InviteMemberDialog } from "@/features/workspace/components/invite-member-dialog";
import { TeamMembersTable } from "@/features/workspace/components/team-members-table";
import { getServerI18n } from "@/lib/i18n-server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("workspace.team"),
  };
}

interface WorkspaceTeamPageProps {
  params: Promise<{ orgSlug: string }>;
}

export default async function WorkspaceTeamPage({ params }: WorkspaceTeamPageProps) {
  const { t } = await getServerI18n();
  const { orgSlug } = await params;
  let ctx;
  try {
    ctx = await requireOrgMember(orgSlug);
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return null;
    }
    throw error;
  }
  const canManageTeam = ctx.member.role === "owner" || ctx.member.role === "company_admin";

  const now = new Date();

  const [memberRows, pendingInviteRows] = await Promise.all([
    db
      .select({
        id: members.id,
        userId: members.userId,
        name: users.name,
        email: users.email,
        role: members.role,
        workEmail: members.workEmail,
        joinedAt: members.createdAt,
      })
      .from(members)
      .innerJoin(users, eq(users.id, members.userId))
      .where(eq(members.organizationId, ctx.organization.id))
      .orderBy(asc(members.createdAt)),
    canManageTeam
      ? db
          .select({
            id: invitations.id,
            email: invitations.email,
            role: invitations.role,
            expiresAt: invitations.expiresAt,
            createdAt: invitations.createdAt,
          })
          .from(invitations)
          .where(
            and(
              eq(invitations.organizationId, ctx.organization.id),
              eq(invitations.status, "pending"),
              gt(invitations.expiresAt, now),
            ),
          )
          .orderBy(desc(invitations.createdAt))
      : Promise.resolve([]),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-[-0.01em] text-[var(--text-primary)]">
            {t("workspaceUi.teamPageTitle", { orgName: ctx.organization.name })}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {t("workspaceUi.teamPageSubtitle")}
          </p>
        </div>

        {canManageTeam ? (
          <InviteMemberDialog orgSlug={ctx.organization.slug} orgName={ctx.organization.name} />
        ) : null}
      </div>

      <TeamMembersTable
        orgSlug={ctx.organization.slug}
        canManageTeam={canManageTeam}
        currentUserId={ctx.session.user.id}
        currentUserRole={ctx.member.role}
        membersList={memberRows.map((row) => ({
          ...row,
          joinedAt: row.joinedAt.toISOString(),
        }))}
        pendingInvitations={
          canManageTeam
            ? pendingInviteRows.map((row) => ({
                ...row,
                expiresAt: row.expiresAt.toISOString(),
                createdAt: row.createdAt.toISOString(),
              }))
            : []
        }
      />
    </div>
  );
}
