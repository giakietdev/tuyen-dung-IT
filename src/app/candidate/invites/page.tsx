import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireSession, UnauthorizedError } from "@/features/auth/guards";
import { listCandidateCvs } from "@/features/candidate/cvs/service";
import { CandidateInvitesList } from "@/features/talent-pool/components/candidate-invites-list";
import { listCandidateTalentInvites } from "@/features/talent-pool/queries";
import { getServerI18n } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("invites.title"),
  };
}

export default async function CandidateInvitesPage() {
  const { t } = await getServerI18n();
  let session;
  try {
    session = await requireSession();
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      redirect("/auth/sign-in?next=%2Fcandidate%2Finvites");
    }
    throw error;
  }

  const [invites, cvs] = await Promise.all([
    listCandidateTalentInvites(session.user.id),
    listCandidateCvs(session.user.id),
  ]);

  const cvOptions = cvs.map((cv) => ({
    id: cv.id,
    label: cv.label,
    originalFilename: cv.originalFilename,
    isDefault: cv.isDefault,
    fileSizeBytes: cv.fileSizeBytes,
  }));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-[-0.01em] text-[var(--text-primary)]">
          {t("invites.title")}
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">{t("invites.subtitle")}</p>
      </div>

      <CandidateInvitesList initialInvites={invites} candidateCvs={cvOptions} />
    </div>
  );
}
