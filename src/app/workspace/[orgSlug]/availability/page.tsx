import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, ShieldAlert } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { AvailabilityManager } from "@/features/ats/availability/components/availability-manager";
import { listAvailabilitySlots } from "@/features/ats/scheduling/queries";
import { ForbiddenError, requireOrgMember, UnauthorizedError } from "@/features/auth/guards";
import { getServerI18n } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("workspace.availability"),
  };
}

interface WorkspaceAvailabilityPageProps {
  params: Promise<{ orgSlug: string }>;
}

export default async function WorkspaceAvailabilityPage({
  params,
}: WorkspaceAvailabilityPageProps) {
  const { t } = await getServerI18n();
  const { orgSlug } = await params;

  let ctx;
  try {
    // URL-scoped multi-tenant guard (NEVER trusts session.activeOrganizationId)
    ctx = await requireOrgMember(orgSlug);
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      redirect(`/auth/sign-in?next=${encodeURIComponent(`/workspace/${orgSlug}/availability`)}`);
    }
    if (error instanceof ForbiddenError) {
      return (
        <div className="mx-auto flex max-w-lg flex-col items-center justify-center gap-4 py-16 text-center">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] text-[var(--status-danger)]">
            <ShieldAlert className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[var(--text-primary)]">
              {t("workspaceUi.forbiddenAvailabilityTitle")}
            </h1>
            <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
              {t("workspaceUi.forbiddenAvailabilityDesc")}
            </p>
          </div>
          <Link href="/workspace" className={buttonVariants({ variant: "outline", size: "sm" })}>
            <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("workspaceUi.backToWorkspaceList")}</span>
          </Link>
        </div>
      );
    }
    throw error;
  }

  // `listAvailabilitySlots` scopes hiring_manager to own slots and lets owner/admin/recruiter view org-wide slots
  const initialSlots = await listAvailabilitySlots(ctx);

  return (
    <AvailabilityManager
      orgSlug={ctx.organization.slug}
      orgName={ctx.organization.name}
      currentUserId={ctx.session.user.id}
      currentUserName={ctx.session.user.name}
      currentUserEmail={ctx.session.user.email}
      memberRole={ctx.member.role}
      initialSlots={initialSlots}
    />
  );
}
