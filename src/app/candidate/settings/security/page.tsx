import type { Metadata } from "next";
import { headers } from "next/headers";
import { AccountSecurityHub } from "@/features/auth/components/account-security-hub";
import { requireSession } from "@/features/auth/guards";
import { getAccountSecurityOverview } from "@/features/auth/security-service";
import { getServerI18n } from "@/lib/i18n-server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("securityHub.pageTitle"),
  };
}

interface SecuritySettingsPageProps {
  searchParams: Promise<{
    enforce2fa?: string | string[];
    emailChange?: string | string[];
  }>;
}

export default async function SecuritySettingsPage({
  searchParams,
}: SecuritySettingsPageProps) {
  const [{ t }, reqHeaders, params] = await Promise.all([
    getServerI18n(),
    headers(),
    searchParams,
  ]);
  const session = await requireSession({ headers: reqHeaders });
  const overview = await getAccountSecurityOverview({
    session,
    headers: reqHeaders,
  });

  const rawEnforce = Array.isArray(params.enforce2fa)
    ? params.enforce2fa[0]
    : params.enforce2fa;
  const enforce2fa = rawEnforce === "1" || rawEnforce === "true";

  const rawEmailChange = Array.isArray(params.emailChange)
    ? params.emailChange[0]
    : params.emailChange;
  const emailChangeStatus =
    rawEmailChange === "step" || rawEmailChange === "completed"
      ? rawEmailChange
      : null;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-[-0.01em] text-[var(--text-primary)]">
          {t("securityHub.pageTitle")}
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          {t("securityHub.pageSubtitle")}
        </p>
      </div>

      <AccountSecurityHub
        overview={overview}
        enforce2fa={enforce2fa}
        emailChangeStatus={emailChangeStatus}
      />
    </div>
  );
}
