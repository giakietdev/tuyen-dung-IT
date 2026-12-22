import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, ShieldAlert } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { listWorkspaceAtsJobs } from "@/features/ats/applicants/queries";
import { AtsWorkspace } from "@/features/ats/components/ats-workspace";
import { loadAtsWorkspaceData } from "@/features/ats/components/load-ats-workspace-data";
import { ForbiddenError, requireJobAccess, UnauthorizedError } from "@/features/auth/guards";
import { getServerI18n } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";
export const maxDuration = 45;

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("ats.title"),
  };
}

interface WorkspaceJobAtsPageProps {
  params: Promise<{ orgSlug: string; jobId: string }>;
  searchParams: Promise<{ appId?: string }>;
}

export default async function WorkspaceJobAtsPage({
  params,
  searchParams,
}: WorkspaceJobAtsPageProps) {
  const { t } = await getServerI18n();
  const { orgSlug, jobId } = await params;
  const { appId } = await searchParams;

  let jobCtx;
  try {
    // URL-scoped tenant + job_collaborators guard for hiring_manager
    jobCtx = await requireJobAccess(orgSlug, jobId);
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      redirect(
        `/auth/sign-in?next=${encodeURIComponent(`/workspace/${orgSlug}/jobs/${jobId}/ats`)}`
      );
    }
    if (error instanceof ForbiddenError) {
      return (
        <div className="mx-auto flex max-w-lg flex-col items-center justify-center gap-4 px-4 py-16 text-center">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] text-[var(--status-danger)]">
            <ShieldAlert className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[var(--text-primary)]">
              {t("workspaceUi.forbiddenAtsJobTitle")}
            </h1>
            <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
              {t("workspaceUi.forbiddenAtsJobDesc")}
            </p>
          </div>
          <Link
            href={`/workspace/${orgSlug}/jobs`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("workspaceUi.backToJobsList")}</span>
          </Link>
        </div>
      );
    }
    throw error;
  }

  const [jobs, loaded] = await Promise.all([
    listWorkspaceAtsJobs(jobCtx),
    loadAtsWorkspaceData(jobCtx, appId),
  ]);

  return (
    <AtsWorkspace
      orgSlug={jobCtx.organization.slug}
      memberRole={jobCtx.member.role}
      routeMode="job-ats"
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
