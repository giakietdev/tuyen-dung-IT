import type { Metadata } from "next";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "@/components/ui/card";
import { ForgotPasswordForm } from "@/features/auth/components/forgot-password-form";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("auth.forgotPasswordTitle"),
};

interface ForgotPasswordPageProps {
  searchParams: Promise<{ email?: string | string[] }>;
}

export default async function ForgotPasswordPage({ searchParams }: ForgotPasswordPageProps) {
  const params = await searchParams;
  const rawEmail = Array.isArray(params.email) ? params.email[0] : params.email;

  return (
    <Card>
      <CardHeader>
        <h1 className="font-display text-2xl font-bold leading-none tracking-[-0.01em] text-[var(--text-primary)]">
          {t("auth.forgotPasswordTitle")}
        </h1>
        <CardDescription>
          Nhập email tài khoản để nhận mã xác thực 6 chữ số và tạo mật khẩu mới.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ForgotPasswordForm initialEmail={rawEmail ?? ""} />
      </CardContent>
    </Card>
  );
}
