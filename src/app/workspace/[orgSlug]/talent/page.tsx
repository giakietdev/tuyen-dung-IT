import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Building2, ShieldAlert } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { JOB_LEVELS, WORKING_FORMS, type JobLevel, type WorkingForm } from "@/db/schema";
import { ForbiddenError, requireOrgMember, UnauthorizedError } from "@/features/auth/guards";
import { listSkillsWithActiveCounts } from "@/features/jobs/queries";
import { TalentPoolExplorer } from "@/features/talent-pool/components/talent-pool-explorer";
import {
  listOrgSentTalentInvites,
  searchAnonymizedTalentPool,
} from "@/features/talent-pool/queries";
import { TALENT_POOL_ROLES } from "@/features/talent-pool/schemas";
import { listWorkspaceJobs } from "@/features/workspace/jobs/service";
import { getServerI18n } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("workspace.talentPool"),
  };
}

interface WorkspaceTalentPageProps {
  params: Promise<{ orgSlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function readSingleParam(value: string | string[] | undefined): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  if (Array.isArray(value) && typeof value[0] === "string") {
    const trimmed = value[0].trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  return undefined;
}

export default async function WorkspaceTalentPage({
  params,
  searchParams,
}: WorkspaceTalentPageProps) {
  const { t } = await getServerI18n();
  const [{ orgSlug }, resolvedSearchParams] = await Promise.all([params, searchParams]);

  let ctx;
  try {
    ctx = await requireOrgMember(orgSlug);
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      redirect(`/auth/sign-in?next=${encodeURIComponent(`/workspace/${orgSlug}/talent`)}`);
    }
    if (error instanceof ForbiddenError) {
      return (
        <div className="mx-auto flex max-w-lg flex-col items-center justify-center gap-4 py-16 text-center">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] text-[var(--status-danger)]">
            <ShieldAlert className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[var(--text-primary)]">
              {t("workspaceUi.forbiddenTalentTitle")}
            </h1>
            <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
              {t("workspaceUi.forbiddenTalentDesc")}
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

  // Hiring Managers strictly receive a clean 403 panel on Talent Pool
  if (!(TALENT_POOL_ROLES as readonly string[]).includes(ctx.member.role)) {
    return (
      <div className="mx-auto flex max-w-lg flex-col items-center justify-center gap-4 py-16 text-center">
        <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] text-[var(--status-danger)]">
          <ShieldAlert className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-[var(--text-primary)]">
            {t("workspaceUi.forbiddenTalentTitle")}
          </h1>
          <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
            {t("talentPool.forbiddenNotice")}
          </p>
        </div>
        <Link
          href={`/workspace/${ctx.organization.slug}`}
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          <span>{t("workspaceUi.backToWorkspaceOverview")}</span>
        </Link>
      </div>
    );
  }

  // Unverified organizations cannot browse or invite from Talent Pool
  if (ctx.organization.verificationStatus !== "verified") {
    return (
      <div className="flex flex-col gap-6">
        <div>
          <h1 className="text-2xl font-bold tracking-[-0.01em] text-[var(--text-primary)]">
            {t("talentPool.title")}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">{t("talentPool.subtitle")}</p>
        </div>

        <Card>
          <CardContent className="flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--status-warning)]/25 bg-[var(--status-warning-soft)] text-[var(--status-warning-text)]">
                <Building2 className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  {t("workspaceUi.unverifiedCompanyTitle")}
                </h2>
                <p className="mt-1 text-sm text-[var(--text-secondary)]">
                  {t("talentPool.unverifiedNotice")}
                </p>
              </div>
            </div>
            <Link
              href={`/workspace/${ctx.organization.slug}/settings`}
              className={buttonVariants({ variant: "default", size: "sm" })}
            >
              {t("workspaceUi.goToSettingsVerificationAction")}
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const q = readSingleParam(resolvedSearchParams.q);
  const skill = readSingleParam(resolvedSearchParams.skill);
  const rawLevel = readSingleParam(resolvedSearchParams.level);
  const level =
    rawLevel && (JOB_LEVELS as readonly string[]).includes(rawLevel)
      ? (rawLevel as JobLevel)
      : undefined;
  const citySlug = readSingleParam(resolvedSearchParams.citySlug);
  const rawWorkingForm = readSingleParam(resolvedSearchParams.workingForm);
  const workingForm =
    rawWorkingForm && (WORKING_FORMS as readonly string[]).includes(rawWorkingForm)
      ? (rawWorkingForm as WorkingForm)
      : undefined;
  const rawMaxSalary = readSingleParam(resolvedSearchParams.maxSalaryVndGross);
  const parsedMaxSalary = rawMaxSalary ? Number(rawMaxSalary) : Number.NaN;
  const maxSalaryVndGross =
    Number.isInteger(parsedMaxSalary) && parsedMaxSalary > 0 ? parsedMaxSalary : undefined;
  const rawPage = readSingleParam(resolvedSearchParams.page);
  const rawTab = readSingleParam(resolvedSearchParams.tab);
  const initialTab = rawTab === "sent" ? "sent" : "browse";

  const now = new Date();
  const [searchResult, sentInvites, workspaceJobs, skillsWithCounts] = await Promise.all([
    searchAnonymizedTalentPool(
      ctx,
      {
        q,
        skill,
        level,
        citySlug,
        workingForm,
        maxSalaryVndGross,
        page: rawPage ? Math.max(1, Number.parseInt(rawPage, 10) || 1) : 1,
      },
      { now }
    ),
    listOrgSentTalentInvites(ctx, { now }),
    listWorkspaceJobs(ctx),
    listSkillsWithActiveCounts(now),
  ]);

  const activeJobs = workspaceJobs
    .filter(
      (job) =>
        job.status === "published" &&
        job.hiredCount < job.headcount &&
        (job.deadlineAt === null || job.deadlineAt > now)
    )
    .map((job) => ({
      id: job.id,
      title: job.title,
      level: job.level,
      workingForm: job.workingForm,
      citySlug: job.citySlug,
    }));

  const skillsCatalog = skillsWithCounts.map((s) => ({
    canonicalSlug: s.canonicalSlug,
    name: s.name,
  }));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-[-0.01em] text-[var(--text-primary)]">
          {t("talentPool.title")}
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">{t("talentPool.subtitle")}</p>
      </div>

      <TalentPoolExplorer
        orgSlug={ctx.organization.slug}
        orgName={ctx.organization.name}
        searchResult={searchResult}
        sentInvites={sentInvites}
        activeJobs={activeJobs}
        skillsCatalog={skillsCatalog}
        initialFilters={{
          q,
          skill,
          level,
          citySlug,
          workingForm,
          maxSalaryVndGross: maxSalaryVndGross ? String(maxSalaryVndGross) : undefined,
        }}
        initialTab={initialTab}
      />
    </div>
  );
}
