"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Send,
} from "lucide-react";
import { toast } from "sonner";
import { useI18n } from "@/components/i18n/locale-provider";
import { useShake } from "@/components/motion/use-shake";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { translateAuthError } from "@/features/auth/error-messages";
import { forgotPasswordResetSchema } from "@/features/auth/schemas";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";

export interface ForgotPasswordFormProps {
  initialEmail?: string;
}

type FieldKey = "email" | "otp" | "password";
type FieldErrors = Partial<Record<FieldKey, string>>;

export function ForgotPasswordForm({ initialEmail = "" }: ForgotPasswordFormProps) {
  const { locale, t } = useI18n();
  const router = useRouter();

  const emailId = React.useId();
  const otpId = React.useId();
  const passwordId = React.useId();
  const passwordHintId = React.useId();
  const emailErrorId = React.useId();
  const otpErrorId = React.useId();
  const passwordErrorId = React.useId();

  const [email, setEmail] = React.useState(initialEmail);
  const [otp, setOtp] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [fieldErrors, setFieldErrors] = React.useState<FieldErrors>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [otpSent, setOtpSent] = React.useState(false);
  const [isSendingOtp, setIsSendingOtp] = React.useState(false);
  const [isResetting, setIsResetting] = React.useState(false);
  const [formRef, shake] = useShake<HTMLFormElement>();

  const hasMinLength = password.length >= 8;
  const hasLetterAndNumber = /[A-Za-z]/.test(password) && /\d/.test(password);

  function validateField(field: FieldKey, value: string) {
    const schema = forgotPasswordResetSchema.shape[field];
    const result = schema.safeParse(value);
    setFieldErrors((prev) => ({
      ...prev,
      [field]: result.success ? undefined : result.error.issues[0]?.message,
    }));
  }

  async function handleSendOtp() {
    setFormError(null);
    const parsedEmail = forgotPasswordResetSchema.shape.email.safeParse(email);
    if (!parsedEmail.success) {
      setFieldErrors((prev) => ({
        ...prev,
        email: parsedEmail.error.issues[0]?.message,
      }));
      shake();
      return;
    }

    setFieldErrors((prev) => ({ ...prev, email: undefined }));
    setIsSendingOtp(true);
    try {
      const result = await authClient.emailOtp.requestPasswordReset({
        email: parsedEmail.data,
      });

      if (result.error) {
        setFormError(
          translateAuthError(result.error, t("authUi.forms.otpSendError"), locale),
        );
        shake();
        return;
      }

      setOtpSent(true);
    } catch {
      setFormError(t("authUi.forms.otpServerError"));
      shake();
    } finally {
      setIsSendingOtp(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const parsed = forgotPasswordResetSchema.safeParse({ email, otp, password });
    if (!parsed.success) {
      const nextErrors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === "email" || key === "otp" || key === "password") {
          nextErrors[key] ??= issue.message;
        }
      }
      setFieldErrors(nextErrors);
      shake();
      return;
    }

    setFieldErrors({});
    setIsResetting(true);
    try {
      const result = await authClient.emailOtp.resetPassword({
        email: parsed.data.email,
        otp: parsed.data.otp,
        password: parsed.data.password,
      });

      if (result.error) {
        setFormError(
          translateAuthError(result.error, t("authUi.forms.otpInvalidOrExpired"), locale),
        );
        shake();
        return;
      }

      toast.success(t("authUi.forms.resetPasswordSuccess"));
      router.push("/auth/sign-in");
      router.refresh();
    } catch {
      setFormError(t("authUi.forms.resetPasswordError"));
      shake();
    } finally {
      setIsResetting(false);
    }
  }

  const passwordDescribedBy = fieldErrors.password
    ? `${passwordHintId} ${passwordErrorId}`
    : passwordHintId;

  return (
    <div className="flex flex-col gap-5">
      <form
        ref={formRef}
        onSubmit={handleSubmit}
        noValidate
        className="vn-stagger flex flex-col gap-4"
      >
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
            <span>{t("authUi.forms.resetOtpSentNotice")}</span>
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
              disabled={isSendingOtp || isResetting}
            >
              {isSendingOtp ? (
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Send className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              )}
              <span>{otpSent ? t("authUi.forms.resendOtp") : t("authUi.forms.sendOtpLong")}</span>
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

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={passwordId}>{t("authUi.forms.newPasswordLabel")}</Label>
          <ul
            id={passwordHintId}
            className="flex flex-col gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-secondary)]"
          >
            <li
              className={cn(
                "flex items-center gap-1.5",
                hasMinLength && "text-[var(--status-success-text)]",
              )}
            >
              <Check
                className={cn(
                  "h-3.5 w-3.5 shrink-0",
                  hasMinLength ? "text-[var(--status-success)]" : "text-[var(--text-muted)]",
                )}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{t("authUi.forms.ruleMinLength")}</span>
            </li>
            <li
              className={cn(
                "flex items-center gap-1.5",
                hasLetterAndNumber && "text-[var(--status-success-text)]",
              )}
            >
              <Check
                className={cn(
                  "h-3.5 w-3.5 shrink-0",
                  hasLetterAndNumber ? "text-[var(--status-success)]" : "text-[var(--text-muted)]",
                )}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{t("authUi.forms.ruleLetterAndNumber")}</span>
            </li>
          </ul>
          <div className="relative">
            <Input
              id={passwordId}
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              required
              placeholder={t("authUi.forms.enterNewPasswordPlaceholder")}
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                if (fieldErrors.password) {
                  validateField("password", event.target.value);
                }
              }}
              onBlur={(event) => validateField("password", event.target.value)}
              aria-invalid={fieldErrors.password ? "true" : "false"}
              aria-describedby={passwordDescribedBy}
              className="pr-10"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? t("authUi.forms.hidePassword") : t("authUi.forms.showPassword")}
              aria-pressed={showPassword}
              className="absolute right-1.5 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-[var(--text-muted)] transition-colors duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              )}
            </button>
          </div>
          {fieldErrors.password ? (
            <p
              id={passwordErrorId}
              className="flex items-center gap-1.5 text-xs text-[var(--status-danger)]"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{fieldErrors.password}</span>
            </p>
          ) : null}
        </div>

        <Button type="submit" disabled={isResetting} className="mt-1 w-full">
          {isResetting ? (
            <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <KeyRound className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          )}
          <span>{isResetting ? t("common.loading") : t("authUi.forms.resetPasswordSubmit")}</span>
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
