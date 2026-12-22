import type { Metadata } from "next";
import { requireSession } from "@/features/auth/guards";
import { getCandidateAiCvConsentStatus } from "@/features/candidate/privacy/ai-consent";
import { PdplAccountControls } from "@/features/candidate/privacy/components/pdpl-account-controls";
import { PrivacyBlockManager } from "@/features/candidate/privacy/components/privacy-block-manager";
import { listCandidatePrivacyBlocks } from "@/features/candidate/privacy/service";
import { listVerifiedCompanies } from "@/features/companies/queries";
import { getServerI18n } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("privacy.title"),
  };
}

export default async function CandidatePrivacySettingsPage() {
  const [{ t }, session] = await Promise.all([getServerI18n(), requireSession()]);

  const [blocks, verifiedCompaniesResult, aiConsentStatus] = await Promise.all([
    listCandidatePrivacyBlocks(session.user.id),
    listVerifiedCompanies({ page: 1, pageSize: 50 }),
    getCandidateAiCvConsentStatus(session.user.id),
  ]);

  const verifiedCompanies = verifiedCompaniesResult.items.map((company) => ({
    id: company.id,
    name: company.name,
    slug: company.slug,
    verifiedEmailDomains: company.verifiedEmailDomains,
  }));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-[-0.01em] text-[var(--text-primary)]">
          {t("privacy.title")}
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">{t("privacy.subtitle")}</p>
      </div>

      <PrivacyBlockManager
        initialBlocks={blocks}
        verifiedCompanies={verifiedCompanies}
      />

      <PdplAccountControls initialAiConsent={aiConsentStatus} />
    </div>
  );
}
