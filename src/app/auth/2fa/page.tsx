import type { Metadata } from "next";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "@/components/ui/card";
import { TwoFactorChallengeForm } from "@/features/auth/components/two-factor-challenge-form";
import { POST_LOGIN_DEFAULT_PATH } from "@/features/auth/post-login";
import { getServerI18n } from "@/lib/i18n-server";
import { sanitizeNextPath } from "@/lib/safe-redirect";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("auth.twoFactorTitle"),
  };
}

interface TwoFactorPageProps {
  searchParams: Promise<{ next?: string | string[] }>;
}

export default async function TwoFactorPage({ searchParams }: TwoFactorPageProps) {
  const { t } = await getServerI18n();
  const params = await searchParams;
  const rawNext = Array.isArray(params.next) ? params.next[0] : params.next;
  const nextPath = sanitizeNextPath(rawNext, POST_LOGIN_DEFAULT_PATH);

  return (
    <Card>
      <CardHeader>
        <h1 className="font-display text-2xl font-bold leading-none tracking-[-0.01em] text-[var(--text-primary)]">
          {t("auth.twoFactorTitle")}
        </h1>
        <CardDescription>{t("authUi.pages.twoFactorDescription")}</CardDescription>
      </CardHeader>
      <CardContent>
        <TwoFactorChallengeForm nextPath={nextPath} />
      </CardContent>
    </Card>
  );
}
