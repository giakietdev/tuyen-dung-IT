import * as React from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { and, asc, eq, isNull } from "drizzle-orm";
import { ArrowLeft, ShieldAlert } from "lucide-react";
import { WorkspaceShell } from "@/components/layouts/workspace-shell";
import { buttonVariants } from "@/components/ui/button";
import { db } from "@/db";
import { members, organizations } from "@/db/schema";
import { ForbiddenError, requireOrgMember, requireSession, UnauthorizedError } from "@/features/auth/guards";
import { getUnreadNotificationsCount } from "@/features/notifications/service";
import {
  isHrOfficeTrackedRole,
  recordWorkspaceHrIpHash,
} from "@/features/reviews/office-ip-guard";
import { extractRequestConsentMeta } from "@/lib/consent-context";
import { t } from "@/lib/i18n";
import { WELCOME_HEADER_NAME } from "@/lib/welcome-splash";

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

interface OrgWorkspaceLayoutProps {
  children: React.ReactNode;
  params: Promise<{ orgSlug: string }>;
}

export default async function OrgWorkspaceLayout({ children, params }: OrgWorkspaceLayoutProps) {
  const { orgSlug } = await params;

  let ctx;
  try {
    // URL-scoped multi-tenant guard (NEVER trusts activeOrganizationId)
    ctx = await requireOrgMember(orgSlug);
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      redirect(`/auth/sign-in?next=${encodeURIComponent(`/workspace/${orgSlug}`)}`);
    }
    if (error instanceof ForbiddenError) {
      let suspendedOrgInfo: {
        organizationName: string;
        banReason: string | null;
      } | null = null;

      try {
        const session = await requireSession();
        const [membership] = await db
          .select({
            organizationName: organizations.name,
            bannedAt: organizations.bannedAt,
            banReason: organizations.banReason,
          })
          .from(organizations)
          .innerJoin(members, eq(members.organizationId, organizations.id))
          .where(
            and(
              eq(organizations.slug, orgSlug),
              isNull(organizations.deletedAt),
              eq(members.userId, session.user.id)
            )
          )
          .limit(1);

        if (membership && membership.bannedAt !== null) {
          suspendedOrgInfo = {
            organizationName: membership.organizationName,
            banReason: membership.banReason,
          };
        }
      } catch {
        // Non-authenticated, banned user, or non-member -> fall back to generic 403 without leaking org data.
      }

      if (suspendedOrgInfo) {
        return (
          <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center gap-4 px-4 text-center">
            <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] text-[var(--status-danger)]">
              <ShieldAlert className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-xl font-bold text-[var(--text-primary)]">
                {t("workspace.suspendedBannerTitle")}
              </h1>
              <p className="text-sm text-[var(--text-secondary)]">
                Workspace{" "}
                <span className="font-semibold text-[var(--text-primary)]">
                  {suspendedOrgInfo.organizationName}
                </span>{" "}
                tạm thời ngừng truy cập trong thời gian tạm khóa.
              </p>
            </div>
            <div
              role="alert"
              className="w-full rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] p-4 text-left text-sm text-[var(--status-danger-text)]"
            >
              <p className="font-semibold">{t("workspace.suspendedReasonLabel")}</p>
              <p className="mt-1 whitespace-pre-wrap leading-relaxed">
                {suspendedOrgInfo.banReason?.trim() || t("workspace.suspendedDefaultReason")}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Link
                href="/contact"
                className={buttonVariants({ variant: "default", size: "sm" })}
              >
                <span>{t("workspace.suspendedContactSupport")}</span>
              </Link>
              <Link
                href="/workspace"
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Quay lại danh sách Workspace</span>
              </Link>
            </div>
          </main>
        );
      }

      return (
        <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center gap-4 px-4 text-center">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] text-[var(--status-danger)]">
            <ShieldAlert className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[var(--text-primary)]">
              403 — Không có quyền truy cập Workspace
            </h1>
            <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
              Bạn không phải là thành viên của workspace này hoặc workspace không khả dụng.
            </p>
          </div>
          <Link href="/workspace" className={buttonVariants({ variant: "outline", size: "sm" })}>
            <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>Quay lại danh sách Workspace</span>
          </Link>
        </main>
      );
    }
    throw error;
  }

  const [userOrgs, initialUnreadNotificationsCount] = await Promise.all([
    db
      .select({
        name: organizations.name,
        slug: organizations.slug,
      })
      .from(members)
      .innerJoin(organizations, eq(organizations.id, members.organizationId))
      .where(and(eq(members.userId, ctx.session.user.id), isNull(organizations.deletedAt)))
      .orderBy(asc(organizations.name)),
    getUnreadNotificationsCount(ctx.session.user.id),
  ]);

  const reqHeaders = await headers();
  if (isHrOfficeTrackedRole(ctx.member.role)) {
    const { ipHash } = extractRequestConsentMeta(reqHeaders);
    if (ipHash) {
      await recordWorkspaceHrIpHash(ipHash, ctx.organization.id);
    }
  }

  const initialWelcomeOpen = reqHeaders.get(WELCOME_HEADER_NAME) === "1";

  return (
    <WorkspaceShell
      org={{ name: ctx.organization.name, slug: ctx.organization.slug }}
      memberRole={ctx.member.role}
      userName={ctx.session.user.name}
      userOrgs={userOrgs}
      initialWelcomeOpen={initialWelcomeOpen}
      initialUnreadNotificationsCount={initialUnreadNotificationsCount}
    >
      {children}
    </WorkspaceShell>
  );
}
