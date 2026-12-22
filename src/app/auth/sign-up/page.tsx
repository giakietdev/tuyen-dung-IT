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
import { t } from "@/lib/i18n";
import { sanitizeNextPath } from "@/lib/safe-redirect";

export const metadata: Metadata = {
  title: t("auth.signUpPageTitle"),
};

interface SignUpPageProps {
  searchParams: Promise<{ next?: string | string[]; error?: string | string[] }>;
}

export default async function SignUpPage({ searchParams }: SignUpPageProps) {
  const params = await searchParams;
  const rawNext = Array.isArray(params.next) ? params.next[0] : params.next;
  const rawError = Array.isArray(params.error) ? params.error[0] : params.error;
  const nextPath = sanitizeNextPath(rawNext, "/candidate");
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
        <CardDescription>
          Một tài khoản duy nhất cho cả ứng tuyển việc làm IT lẫn quản trị Workspace công ty.
        </CardDescription>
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
