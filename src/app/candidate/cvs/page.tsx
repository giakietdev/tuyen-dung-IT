import type { Metadata } from "next";
import Link from "next/link";
import { FileText, PenLine } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { requireSession } from "@/features/auth/guards";
import { CvVaultManager } from "@/features/candidate/cvs/components/cv-vault-manager";
import { listCandidateCvs } from "@/features/candidate/cvs/service";
import { getServerI18n } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("cvVault.title"),
  };
}

export default async function CandidateCvsPage() {
  const [{ t }, session] = await Promise.all([getServerI18n(), requireSession()]);
  const cvs = await listCandidateCvs(session.user.id);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-[-0.01em] text-[var(--text-primary)]">
            {t("cvVault.title")}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {t("cvVault.subtitle")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/candidate/cvs/builder"
            className={buttonVariants({ variant: "default", size: "default" })}
          >
            <PenLine className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("cvBuilder.createAtsCvAction")}</span>
          </Link>

          <Link
            href="/candidate/profile"
            className={buttonVariants({ variant: "outline", size: "default" })}
          >
            <FileText className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("candidate.profileAndCv")}</span>
          </Link>
        </div>
      </div>

      <CvVaultManager initialCvs={cvs} />
    </div>
  );
}
