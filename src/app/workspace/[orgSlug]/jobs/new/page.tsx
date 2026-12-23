import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { ArrowLeft, ShieldAlert } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { db } from "@/db";
import { organizations, skills } from "@/db/schema";
import { ForbiddenError, requireOrgMember, UnauthorizedError } from "@/features/auth/guards";
import { JobForm } from "@/features/workspace/jobs/components/job-form";
import { JOB_WRITE_ROLES } from "@/features/workspace/jobs/service";
import { getServerEnv } from "@/lib/env";
import { getServerI18n } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";
export const maxDuration = 45;

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("jobs.createJob"),
  };
}

interface NewWorkspaceJobPageProps {
  params: Promise<{ orgSlug: string }>;
}

export default async function NewWorkspaceJobPage({ params }: NewWorkspaceJobPageProps) {
  const { t } = await getServerI18n();
  const { orgSlug } = await params;

  let ctx;
  try {
    ctx = await requireOrgMember(orgSlug, JOB_WRITE_ROLES);
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      redirect(`/auth/sign-in?next=${encodeURIComponent(`/workspace/${orgSlug}/jobs/new`)}`);
    }
    if (error instanceof ForbiddenError) {
      return (
        <div className="mx-auto flex max-w-lg flex-col items-center justify-center gap-4 py-16 text-center">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] text-[var(--status-danger)]">
            <ShieldAlert className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[var(--text-primary)]">
              {t("workspaceUi.forbiddenJobEditTitle")}
            </h1>
            <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
              {t("workspaceUi.forbiddenJobEditDesc")}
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

  const [skillsCatalog, [orgMeta]] = await Promise.all([
    db
      .select({
        id: skills.id,
        name: skills.name,
        canonicalSlug: skills.canonicalSlug,
        category: skills.category,
      })
      .from(skills)
      .orderBy(asc(skills.name)),
    db
      .select({
        logoUrl: organizations.logoUrl,
        verifiedEmailDomains: organizations.verifiedEmailDomains,
      })
      .from(organizations)
      .where(eq(organizations.id, ctx.organization.id))
      .limit(1),
  ]);

  const env = getServerEnv();

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-[-0.01em] text-[var(--text-primary)]">
          {t("jobs.createJob")}
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          {t("workspaceUi.createJobSubtitle", { orgName: ctx.organization.name })}
        </p>
      </div>

      <JobForm
        orgSlug={ctx.organization.slug}
        orgName={ctx.organization.name}
        orgLogoUrl={orgMeta?.logoUrl ?? null}
        hasVerifiedDomain={(orgMeta?.verifiedEmailDomains.length ?? 0) > 0}
        mode="create"
        skillsCatalog={skillsCatalog}
        usdToVndRate={env.USD_TO_VND_RATE}
      />
    </div>
  );
}
