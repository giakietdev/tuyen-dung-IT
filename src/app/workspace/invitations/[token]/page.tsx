import { createHash } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { and, eq, isNull } from "drizzle-orm";
import { AlertCircle, Building2, CheckCircle2, ShieldAlert } from "lucide-react";
import { BrandMark, BrandWordmark } from "@/components/brand/brand-mark";
import { SignOutButton } from "@/components/layouts/sign-out-button";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { db } from "@/db";
import { invitations, organizations, type InvitationStatus } from "@/db/schema";
import { ForbiddenError, requireSession, UnauthorizedError } from "@/features/auth/guards";
import { acceptOrgInvitationAction } from "@/features/workspace/actions";
import {
  WORKSPACE_ROLE_BADGE_VARIANTS,
  WORKSPACE_ROLE_LABEL_KEYS,
} from "@/features/workspace/role-meta";
import type { MessageKey } from "@/lib/i18n";
import { getServerI18n } from "@/lib/i18n-server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("workspaceUi.acceptInviteMetaTitle"),
    robots: {
      index: false,
      follow: false,
    },
  };
}

const INVITATION_STATUS_LABELS: Record<InvitationStatus, MessageKey> = {
  pending: "workspaceUi.inviteStatuses.pending",
  accepted: "workspaceUi.inviteStatuses.accepted",
  revoked: "workspaceUi.inviteStatuses.revoked",
  expired: "workspaceUi.inviteStatuses.expired",
};

interface AcceptInvitationPageProps {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ error?: string | string[] }>;
}

export default async function AcceptInvitationPage({
  params,
  searchParams,
}: AcceptInvitationPageProps) {
  const { t } = await getServerI18n();
  const [{ token }, query] = await Promise.all([params, searchParams]);
  const errorMessage = Array.isArray(query.error) ? query.error[0] : query.error;

  let session;
  try {
    session = await requireSession();
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      redirect(`/auth/sign-in?next=${encodeURIComponent(`/workspace/invitations/${token}`)}`);
    }
    if (error instanceof ForbiddenError) {
      return (
        <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center px-4 text-center">
          <h1 className="text-xl font-bold text-[var(--text-primary)]">
            {t("workspaceUi.cannotAccessTitle")}
          </h1>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">{error.message}</p>
        </main>
      );
    }
    throw error;
  }

  const tokenHash = createHash("sha256").update(token).digest("hex");

  const [invite] = await db
    .select({
      id: invitations.id,
      email: invitations.email,
      role: invitations.role,
      status: invitations.status,
      expiresAt: invitations.expiresAt,
      orgName: organizations.name,
      orgSlug: organizations.slug,
    })
    .from(invitations)
    .innerJoin(organizations, eq(organizations.id, invitations.organizationId))
    .where(and(eq(invitations.tokenHash, tokenHash), isNull(organizations.deletedAt)))
    .limit(1);

  const isExpired = invite ? invite.expiresAt <= new Date() : false;
  const emailMatches = invite
    ? invite.email.toLowerCase() === session.user.email.toLowerCase()
    : false;
  const canAccept = Boolean(invite && invite.status === "pending" && !isExpired && emailMatches);

  async function handleAcceptAction() {
    "use server";
    const result = await acceptOrgInvitationAction({ token });
    if (!result.ok) {
      redirect(
        `/workspace/invitations/${encodeURIComponent(token)}?error=${encodeURIComponent(result.error)}`,
      );
    }
    redirect(`/workspace/${result.orgSlug}`);
  }

  const emailMismatch = Boolean(
    invite && invite.status === "pending" && !isExpired && !emailMatches,
  );

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg-canvas)]">
      <header className="border-b border-[var(--border-default)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link
            href="/"
            className="inline-flex items-center gap-2.5 text-[var(--text-primary)]"
          >
            <BrandMark variant="light" size={30} animated={false} />
            <BrandWordmark className="text-[17px]" />
          </Link>
          <SignOutButton compact />
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-4 py-10">
        <Card className="shadow-[var(--shadow-crisp)]">
          <CardHeader>
            <div className="flex items-center gap-2">
              <Building2
                className="h-5 w-5 text-[var(--accent-primary)]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <CardTitle className="text-lg">{t("workspaceUi.inviteTitle")}</CardTitle>
            </div>
            <CardDescription>
              {t("workspaceUi.signedInAs")}{" "}
              <span className="font-mono text-xs">{session.user.email}</span>.
            </CardDescription>
          </CardHeader>

          <CardContent className="flex flex-col gap-4">
            {errorMessage ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] px-3 py-2.5 text-sm text-[var(--status-danger-text)]"
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>{errorMessage}</span>
              </div>
            ) : null}

            {!invite ? (
              <div className="flex items-start gap-2.5 rounded-lg border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] p-3.5 text-sm text-[var(--status-danger-text)]">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("workspaceUi.inviteNotFound")}</span>
              </div>
            ) : (
              <div className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--text-muted)]">{t("workspaceUi.companyLabel")}</span>
                  <span className="font-semibold text-[var(--text-primary)]">{invite.orgName}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--text-muted)]">{t("workspaceUi.roleLabel")}</span>
                  <Badge variant={WORKSPACE_ROLE_BADGE_VARIANTS[invite.role]}>
                    {t(WORKSPACE_ROLE_LABEL_KEYS[invite.role])}
                  </Badge>
                </div>
                {emailMatches ? (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--text-muted)]">
                      {t("workspaceUi.invitedEmailLabel")}
                    </span>
                    <span className="font-mono text-xs text-[var(--text-primary)]">{invite.email}</span>
                  </div>
                ) : null}
              </div>
            )}

            {invite && invite.status !== "pending" ? (
              <p className="text-sm text-[var(--status-warning-text)]">
                {t("workspaceUi.inviteStatusNotice", {
                  status: INVITATION_STATUS_LABELS[invite.status]
                    ? t(INVITATION_STATUS_LABELS[invite.status])
                    : invite.status,
                })}
              </p>
            ) : null}

            {invite && invite.status === "pending" && isExpired ? (
              <p className="text-sm text-[var(--status-danger-text)]">
                {t("workspaceUi.inviteExpiredDesc")}
              </p>
            ) : null}

            {emailMismatch ? (
              <div
                role="alert"
                className="flex flex-col gap-3 rounded-lg border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] p-3.5 text-sm text-[var(--status-warning-text)]"
              >
                <p>{t("workspaceUi.emailMismatchDesc")}</p>
                <div>
                  <SignOutButton className="bg-[var(--bg-surface)]" />
                </div>
              </div>
            ) : null}
          </CardContent>

          <CardFooter className="flex flex-wrap justify-between gap-2">
            <Link href="/workspace" className={buttonVariants({ variant: "outline", size: "sm" })}>
              {t("workspaceUi.backToWorkspaceListShort")}
            </Link>

            {canAccept ? (
              <form action={handleAcceptAction}>
                <Button type="submit" size="sm">
                  <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("workspaceUi.acceptInviteAction")}</span>
                </Button>
              </form>
            ) : null}
          </CardFooter>
        </Card>
      </main>
    </div>
  );
}
