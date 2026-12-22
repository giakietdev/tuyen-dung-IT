import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Info, Plus, ShieldAlert } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { ForbiddenError, requireOrgMember, UnauthorizedError } from "@/features/auth/guards";
import { WorkspaceJobsTable } from "@/features/workspace/jobs/components/workspace-jobs-table";
import {
  getWorkspaceQuotaUsage,
  listWorkspaceJobs,
} from "@/features/workspace/jobs/service";
import { getServerI18n } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("workspace.jobs"),
  };
}

interface WorkspaceJobsPageProps {
  params: Promise<{ orgSlug: string }>;
}

export default async function WorkspaceJobsPage({ params }: WorkspaceJobsPageProps) {
  const { t } = await getServerI18n();
  const { orgSlug } = await params;

  let ctx;
  try {
    ctx = await requireOrgMember(orgSlug);
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      redirect(`/auth/sign-in?next=${encodeURIComponent(`/workspace/${orgSlug}/jobs`)}`);
    }
    if (error instanceof ForbiddenError) {
      return (
        <div className="mx-auto flex max-w-lg flex-col items-center justify-center gap-4 py-16 text-center">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] text-[var(--status-danger)]">
            <ShieldAlert className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[var(--text-primary)]">
              {t("workspaceUi.forbiddenJobsTitle")}
            </h1>
            <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
              {t("workspaceUi.forbiddenJobsDesc")}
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

  const [jobsList, quota] = await Promise.all([
    listWorkspaceJobs(ctx),
    getWorkspaceQuotaUsage(ctx.organization.id),
  ]);

  const canWrite = ctx.member.role !== "hiring_manager";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-[-0.01em] text-[var(--text-primary)]">
            {t("workspace.jobs")}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {t("workspaceUi.jobsSubtitle", { orgName: ctx.organization.name })}
          </p>
        </div>

        {canWrite ? (
          <Link
            href={`/workspace/${ctx.organization.slug}/jobs/new`}
            className={buttonVariants({ variant: "default" })}
          >
            <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("workspaceUi.createNewJobAction")}</span>
          </Link>
        ) : null}
      </div>

      {!canWrite ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3.5 text-sm text-[var(--text-secondary)]"
        >
          <Info
            className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-primary)]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>{t("workspaceUi.hiringManagerReadOnlyNotice")}</span>
        </div>
      ) : null}

      <WorkspaceJobsTable
        orgSlug={ctx.organization.slug}
        jobs={jobsList}
        quota={quota}
        canWrite={canWrite}
      />
    </div>
  );
}
