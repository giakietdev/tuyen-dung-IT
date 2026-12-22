import type { Metadata } from "next";
import Link from "next/link";
import { FolderKanban } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { requireSession } from "@/features/auth/guards";
import { listCandidateCvs } from "@/features/candidate/cvs/service";
import { getCandidateAiCvConsentStatus } from "@/features/candidate/privacy/ai-consent";
import { CandidateProfileForm } from "@/features/candidate/profile/components/candidate-profile-form";
import { getCandidateGithubConnection } from "@/features/candidate/profile/github-sync";
import { getCandidateProfile } from "@/features/candidate/profile/service";
import { listSkillsWithActiveCounts } from "@/features/jobs/queries";
import { getServerEnv } from "@/lib/env";
import { getServerI18n } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("candidateProfile.title"),
  };
}

export default async function CandidateProfilePage() {
  const [{ t }, session] = await Promise.all([getServerI18n(), requireSession()]);
  const env = getServerEnv();
  const githubAuthEnabled = Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET);

  // Split into 2 sequential batches (3 + 2) to stay strictly <= 4 concurrent DB queries (PM-011)
  const [profileView, skills, candidateCvs] = await Promise.all([
    getCandidateProfile(session.user.id),
    listSkillsWithActiveCounts(),
    listCandidateCvs(session.user.id),
  ]);

  const [aiConsentStatus, githubConnection] = await Promise.all([
    getCandidateAiCvConsentStatus(session.user.id),
    getCandidateGithubConnection(session.user.id),
  ]);

  const skillOptions = skills.map((item) => ({
    name: item.name,
    canonicalSlug: item.canonicalSlug,
    category: item.category,
  }));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-[-0.01em] text-[var(--text-primary)]">
            {t("candidateProfile.title")}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {t("candidateProfile.subtitle")}
          </p>
        </div>

        <Link
          href="/candidate/cvs"
          className={buttonVariants({ variant: "outline", size: "default" })}
        >
          <FolderKanban className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          <span>{t("candidate.cvVault")}</span>
        </Link>
      </div>

      <CandidateProfileForm
        initialView={profileView}
        availableSkills={skillOptions}
        availableCvs={candidateCvs}
        initialHasAiConsent={aiConsentStatus.granted}
        githubAuthEnabled={githubAuthEnabled}
        githubConnected={githubConnection.connected}
      />
    </div>
  );
}
