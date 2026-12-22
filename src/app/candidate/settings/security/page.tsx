import type { Metadata } from "next";
import { TwoFactorSetupCard } from "@/features/auth/components/two-factor-setup-card";
import { requireSession } from "@/features/auth/guards";
import { getServerI18n } from "@/lib/i18n-server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("candidate.security"),
  };
}

interface SecuritySettingsPageProps {
  searchParams: Promise<{ enforce2fa?: string | string[] }>;
}

export default async function SecuritySettingsPage({ searchParams }: SecuritySettingsPageProps) {
  const [{ t }, session, params] = await Promise.all([
    getServerI18n(),
    requireSession(),
    searchParams,
  ]);
  const rawEnforce = Array.isArray(params.enforce2fa)
    ? params.enforce2fa[0]
    : params.enforce2fa;
  const enforce2fa = rawEnforce === "1" || rawEnforce === "true";

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-[-0.01em] text-[var(--text-primary)]">
          {t("candidateUi.pages.security.heading")}
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          {t("candidateUi.pages.security.subtitle")}
        </p>
      </div>

      <TwoFactorSetupCard
        initialEnabled={session.user.twoFactorEnabled}
        userEmail={session.user.email}
        enforce2fa={enforce2fa}
      />
    </div>
  );
}
