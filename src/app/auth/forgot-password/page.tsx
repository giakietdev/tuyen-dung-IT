import type { Metadata } from "next";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "@/components/ui/card";
import { ForgotPasswordForm } from "@/features/auth/components/forgot-password-form";
import { getServerI18n } from "@/lib/i18n-server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("auth.forgotPasswordTitle"),
  };
}

interface ForgotPasswordPageProps {
  searchParams: Promise<{ email?: string | string[] }>;
}

export default async function ForgotPasswordPage({ searchParams }: ForgotPasswordPageProps) {
  const { t } = await getServerI18n();
  const params = await searchParams;
  const rawEmail = Array.isArray(params.email) ? params.email[0] : params.email;

  return (
    <Card>
      <CardHeader>
        <h1 className="font-display text-2xl font-bold leading-none tracking-[-0.01em] text-[var(--text-primary)]">
          {t("auth.forgotPasswordTitle")}
        </h1>
        <CardDescription>{t("authUi.pages.forgotPasswordDescription")}</CardDescription>
      </CardHeader>
      <CardContent>
        <ForgotPasswordForm initialEmail={rawEmail ?? ""} />
      </CardContent>
    </Card>
  );
}
