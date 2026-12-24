"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2, MailCheck, Send } from "lucide-react";
import { toast } from "sonner";
import { useI18n } from "@/components/i18n/locale-provider";
import { Button } from "@/components/ui/button";
import { useShake } from "@/components/motion/use-shake";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { translateAuthError } from "@/features/auth/error-messages";
import { verifyEmailSchema } from "@/features/auth/schemas";
import { authClient } from "@/lib/auth-client";
import { sanitizeNextPath } from "@/lib/safe-redirect";

export interface VerifyEmailFormProps {
  initialEmail?: string;
  nextPath?: string;
}

type FieldErrors = Partial<Record<"email" | "otp", string>>;

export function VerifyEmailForm({ initialEmail = "", nextPath }: VerifyEmailFormProps) {
  const { locale, t } = useI18n();
  const router = useRouter();
  const safeNext = sanitizeNextPath(nextPath, "/candidate");

  const emailId = React.useId();
  const otpId = React.useId();
  const emailErrorId = React.useId();
  const otpErrorId = React.useId();

  const [email, setEmail] = React.useState(initialEmail);
  const [otp, setOtp] = React.useState("");
  const [fieldErrors, setFieldErrors] = React.useState<FieldErrors>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [otpSent, setOtpSent] = React.useState(false);
  const [isSending, setIsSending] = React.useState(false);
  const [isVerifying, setIsVerifying] = React.useState(false);
  const [formRef, shake] = useShake<HTMLFormElement>();

  function validateField(field: "email" | "otp", value: string) {
    const schema = field === "email" ? verifyEmailSchema.shape.email : verifyEmailSchema.shape.otp;
    const result = schema.safeParse(value);
    setFieldErrors((prev) => ({
      ...prev,
      [field]: result.success ? undefined : result.error.issues[0]?.message,
    }));
  }

  async function handleSendOtp() {
    setFormError(null);
    const parsedEmail = verifyEmailSchema.shape.email.safeParse(email);
    if (!parsedEmail.success) {
      setFieldErrors((prev) => ({
        ...prev,
        email: parsedEmail.error.issues[0]?.message,
      }));
      return;
    }

    setIsSending(true);
    try {
      const result = await authClient.emailOtp.sendVerificationOtp({
        email: parsedEmail.data,
        type: "email-verification",
      });
      if (result.error) {
        setFormError(translateAuthError(result.error, t("authUi.forms.otpSendError"), locale));
        return;
      }
      setOtpSent(true);
      toast.success(t("authUi.forms.verifyOtpSentToast"));
    } catch {
      setFormError(t("authUi.forms.otpServerError"));
    } finally {
      setIsSending(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const parsed = verifyEmailSchema.safeParse({ email, otp });
    if (!parsed.success) {
      const nextErrors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === "email" || key === "otp") {
          nextErrors[key] ??= issue.message;
        }
      }
      setFieldErrors(nextErrors);
      shake();
      return;
    }

    setFieldErrors({});
    setIsVerifying(true);
    try {
      const result = await authClient.emailOtp.verifyEmail({
        email: parsed.data.email,
        otp: parsed.data.otp,
      });
      if (result.error) {
        setFormError(translateAuthError(result.error, t("authUi.forms.otpInvalidOrExpired"), locale));
        shake();
        return;
      }
      toast.success(t("authUi.forms.verifyEmailSuccess"));
      router.push(safeNext);
      router.refresh();
    } catch {
      setFormError(t("authUi.forms.verifyOtpError"));
      shake();
    } finally {
      setIsVerifying(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <form ref={formRef} onSubmit={handleSubmit} noValidate className="vn-stagger flex flex-col gap-4">
        {formError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] px-3 py-2.5 text-sm text-[var(--status-danger-text)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{formError}</span>
          </div>
        ) : null}

        {otpSent ? (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-[var(--status-success)]/25 bg-[var(--status-success-soft)] px-3 py-2.5 text-sm text-[var(--status-success-text)]"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("authUi.forms.verifyOtpSentNotice")}</span>
          </div>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={emailId}>{t("auth.emailLabel")}</Label>
          <div className="flex gap-2">
            <Input
              id={emailId}
              name="email"
              type="email"
              autoComplete="username"
              spellCheck={false}
              required
              placeholder={t("authUi.forms.emailPlaceholder")}
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                if (fieldErrors.email) {
                  validateField("email", event.target.value);
                }
              }}
              onBlur={(event) => validateField("email", event.target.value)}
              aria-invalid={fieldErrors.email ? "true" : "false"}
              aria-describedby={fieldErrors.email ? emailErrorId : undefined}
              className="flex-1"
            />
            <Button
              type="button"
              variant="outline"
              onClick={handleSendOtp}
              disabled={isSending || isVerifying}
            >
              {isSending ? (
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Send className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              )}
              <span>{t("authUi.forms.sendOtpShort")}</span>
            </Button>
          </div>
          {fieldErrors.email ? (
            <p
              id={emailErrorId}
              className="flex items-center gap-1.5 text-xs text-[var(--status-danger)]"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{fieldErrors.email}</span>
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={otpId}>{t("authUi.forms.otpLabel")}</Label>
          <Input
            id={otpId}
            name="otp"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            required
            placeholder="000000"
            value={otp}
            onChange={(event) => {
              const cleaned = event.target.value.replace(/\D/g, "").slice(0, 6);
              setOtp(cleaned);
              if (fieldErrors.otp) {
                validateField("otp", cleaned);
              }
            }}
            onBlur={(event) => validateField("otp", event.target.value)}
            aria-invalid={fieldErrors.otp ? "true" : "false"}
            aria-describedby={fieldErrors.otp ? otpErrorId : undefined}
            className="font-mono text-base tracking-[0.25em] tabular-nums"
          />
          {fieldErrors.otp ? (
            <p
              id={otpErrorId}
              className="flex items-center gap-1.5 text-xs text-[var(--status-danger)]"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{fieldErrors.otp}</span>
            </p>
          ) : null}
        </div>

        <Button type="submit" disabled={isVerifying} className="mt-1 w-full">
          {isVerifying ? (
            <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <MailCheck className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          )}
          <span>{isVerifying ? t("common.loading") : t("common.confirm")}</span>
        </Button>
      </form>

      <p className="vn-rise-late text-center text-sm text-[var(--text-secondary)]">
        <Link
          href="/auth/sign-in"
          className="font-semibold text-[var(--accent-primary)] hover:underline"
        >
          {t("authUi.forms.backToSignIn")}
        </Link>
      </p>
    </div>
  );
}
