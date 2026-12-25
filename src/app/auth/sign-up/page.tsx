import type { Metadata } from "next";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "@/components/ui/card";
import { SignUpForm } from "@/features/auth/components/sign-up-form";
import { translateAuthError } from "@/features/auth/error-messages";
import { getServerEnv } from "@/lib/env";
import { getServerI18n } from "@/lib/i18n-server";
import { sanitizeNextPath } from "@/lib/safe-redirect";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("auth.signUpPageTitle"),
  };
}

interface SignUpPageProps {
  searchParams: Promise<{
    next?: string | string[];
    error?: string | string[];
    role?: string | string[];
  }>;
}

export default async function SignUpPage({ searchParams }: SignUpPageProps) {
  const { t } = await getServerI18n();
  const params = await searchParams;
  const rawNext = Array.isArray(params.next) ? params.next[0] : params.next;
  const rawRole = Array.isArray(params.role) ? params.role[0] : params.role;
  const rawError = Array.isArray(params.error) ? params.error[0] : params.error;
  const defaultNext = rawRole === "employer" ? "/workspace" : "/candidate";
  const nextPath = sanitizeNextPath(rawNext, defaultNext);
  const initialError = rawError
    ? translateAuthError({ code: rawError, message: rawError })
    : undefined;
  const env = getServerEnv();
  const googleAuthEnabled = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
  const githubAuthEnabled = Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET);

  return (
    <Card>
      <CardHeader>
        <h1 className="font-display text-2xl font-bold leading-none tracking-[-0.01em] text-[var(--text-primary)]">
          {t("auth.signUpTitle")}
        </h1>
        <CardDescription>{t("authUi.pages.signUpDescription")}</CardDescription>
      </CardHeader>
      <CardContent>
        <SignUpForm
          nextPath={nextPath}
          googleAuthEnabled={googleAuthEnabled}
          githubAuthEnabled={githubAuthEnabled}
          initialError={initialError}
        />
      </CardContent>
    </Card>
  );
}
