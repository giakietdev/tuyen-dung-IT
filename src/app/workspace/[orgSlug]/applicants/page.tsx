import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Briefcase, ShieldAlert, Users } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { listWorkspaceAtsJobs } from "@/features/ats/applicants/queries";
import { AtsWorkspace } from "@/features/ats/components/ats-workspace";
import { loadAtsWorkspaceData } from "@/features/ats/components/load-ats-workspace-data";
import {
  ForbiddenError,
  requireJobAccess,
  requireOrgMember,
  UnauthorizedError,
} from "@/features/auth/guards";
import { getServerI18n } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";
export const maxDuration = 45;

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("ats.title"),
  };
}

interface WorkspaceApplicantsPageProps {
  params: Promise<{ orgSlug: string }>;
  searchParams: Promise<{ jobId?: string; appId?: string }>;
}

export default async function WorkspaceApplicantsPage({
  params,
  searchParams,
}: WorkspaceApplicantsPageProps) {
  const { t } = await getServerI18n();
  const { orgSlug } = await params;
  const { jobId, appId } = await searchParams;

  let ctx;
  try {
    // URL-scoped multi-tenant guard (NEVER trusts activeOrganizationId)
    ctx = await requireOrgMember(orgSlug);
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      redirect(`/auth/sign-in?next=${encodeURIComponent(`/workspace/${orgSlug}/applicants`)}`);
    }
    if (error instanceof ForbiddenError) {
      return (
        <div className="mx-auto flex max-w-lg flex-col items-center justify-center gap-4 px-4 py-16 text-center">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] text-[var(--status-danger)]">
            <ShieldAlert className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[var(--text-primary)]">
              {t("workspaceUi.forbiddenMiniAtsTitle")}
            </h1>
            <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
              {t("workspaceUi.forbiddenMiniAtsDesc")}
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

  const jobs = await listWorkspaceAtsJobs(ctx);

  if (jobs.length === 0) {
    return (
      <div className="mx-auto flex max-w-lg flex-col items-center justify-center gap-4 px-4 py-20 text-center">
        <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-muted)]">
          <Users className="h-6 w-6" strokeWidth={1.5} aria-hidden="true" />
        </div>
        <div>
          <h1 className="text-lg font-bold text-[var(--text-primary)]">{t("ats.emptyJobs")}</h1>
          <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
            {ctx.member.role === "hiring_manager"
              ? t("workspaceUi.emptyAtsHmDesc")
              : t("workspaceUi.emptyAtsHrDesc")}
          </p>
        </div>
        <Link
          href={`/workspace/${ctx.organization.slug}/jobs`}
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          <Briefcase className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          <span>{t("workspaceUi.goToJobsAction")}</span>
        </Link>
      </div>
    );
  }

  const targetJob =
    (jobId ? jobs.find((item) => item.id === jobId) : undefined) ?? jobs[0]!;

  const jobCtx = await requireJobAccess(orgSlug, targetJob.id);
  const loaded = await loadAtsWorkspaceData(jobCtx, appId);

  return (
    <AtsWorkspace
      orgSlug={ctx.organization.slug}
      memberRole={ctx.member.role}
      routeMode="applicants"
      jobs={jobs}
      activeJob={loaded.applicantsResult.job}
      stagesWithCounts={loaded.applicantsResult.stagesWithCounts}
      applicants={loaded.applicantsResult.applicants}
      selectedApplication={loaded.selectedApplication}
      initialScorecards={loaded.initialScorecards}
      initialRounds={loaded.initialRounds}
      initialMessages={loaded.initialMessages}
      initialOffers={loaded.initialOffers}
      pipelineStages={loaded.pipelineStages}
      collaborators={loaded.collaborators}
      assignableMembers={loaded.assignableMembers}
      openAvailabilitySlots={loaded.openAvailabilitySlots}
    />
  );
}
