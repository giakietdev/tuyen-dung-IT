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
import { ForbiddenError, requireOrgMember, UnauthorizedError } from "@/features/auth/guards";
import {
  isHrOfficeTrackedRole,
  recordWorkspaceHrIpHash,
} from "@/features/reviews/office-ip-guard";
import { extractRequestConsentMeta } from "@/lib/consent-context";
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

  const userOrgs = await db
    .select({
      name: organizations.name,
      slug: organizations.slug,
    })
    .from(members)
    .innerJoin(organizations, eq(organizations.id, members.organizationId))
    .where(and(eq(members.userId, ctx.session.user.id), isNull(organizations.deletedAt)))
    .orderBy(asc(organizations.name));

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
    >
      {children}
    </WorkspaceShell>
  );
}
