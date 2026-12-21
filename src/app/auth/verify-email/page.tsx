import type { Metadata } from "next";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "@/components/ui/card";
import { VerifyEmailForm } from "@/features/auth/components/verify-email-form";
import { t } from "@/lib/i18n";
import { sanitizeNextPath } from "@/lib/safe-redirect";

export const metadata: Metadata = {
  title: t("auth.verifyEmailTitle"),
};

interface VerifyEmailPageProps {
  searchParams: Promise<{ email?: string | string[]; next?: string | string[] }>;
}

export default async function VerifyEmailPage({ searchParams }: VerifyEmailPageProps) {
  const params = await searchParams;
  const rawEmail = Array.isArray(params.email) ? params.email[0] : params.email;
  const rawNext = Array.isArray(params.next) ? params.next[0] : params.next;
  const nextPath = sanitizeNextPath(rawNext, "/candidate");

  return (
    <Card>
      <CardHeader>
        <h1 className="font-display text-2xl font-bold leading-none tracking-[-0.01em] text-[var(--text-primary)]">
          {t("auth.verifyEmailTitle")}
        </h1>
        <CardDescription>
          Nhập mã OTP 6 chữ số được gửi tới email của bạn để hoàn tất xác thực tài khoản.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <VerifyEmailForm initialEmail={rawEmail ?? ""} nextPath={nextPath} />
      </CardContent>
    </Card>
  );
}
