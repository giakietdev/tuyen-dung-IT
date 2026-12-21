import type { Metadata } from "next";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "@/components/ui/card";
import { TwoFactorChallengeForm } from "@/features/auth/components/two-factor-challenge-form";
import { POST_LOGIN_DEFAULT_PATH } from "@/features/auth/post-login";
import { t } from "@/lib/i18n";
import { sanitizeNextPath } from "@/lib/safe-redirect";

export const metadata: Metadata = {
  title: t("auth.twoFactorTitle"),
};

interface TwoFactorPageProps {
  searchParams: Promise<{ next?: string | string[] }>;
}

export default async function TwoFactorPage({ searchParams }: TwoFactorPageProps) {
  const params = await searchParams;
  const rawNext = Array.isArray(params.next) ? params.next[0] : params.next;
  const nextPath = sanitizeNextPath(rawNext, POST_LOGIN_DEFAULT_PATH);

  return (
    <Card>
      <CardHeader>
        <h1 className="font-display text-2xl font-bold leading-none tracking-[-0.01em] text-[var(--text-primary)]">
          {t("auth.twoFactorTitle")}
        </h1>
        <CardDescription>
          Mở ứng dụng Authenticator trên điện thoại và nhập mã 6 chữ số để hoàn tất đăng nhập.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <TwoFactorChallengeForm nextPath={nextPath} />
      </CardContent>
    </Card>
  );
}
