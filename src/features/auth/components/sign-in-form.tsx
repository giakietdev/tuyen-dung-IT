"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, Eye, EyeOff, Loader2, LogIn } from "lucide-react";
import { toast } from "sonner";
import { useI18n } from "@/components/i18n/locale-provider";
import { GitHubLogoIcon, GoogleLogoIcon } from "@/components/icons/craft-icons";
import { Button } from "@/components/ui/button";
import { useShake } from "@/components/motion/use-shake";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { translateAuthError } from "@/features/auth/error-messages";
import { POST_LOGIN_DEFAULT_PATH } from "@/features/auth/post-login";
import { signInSchema } from "@/features/auth/schemas";
import { authClient } from "@/lib/auth-client";
import { sanitizeNextPath } from "@/lib/safe-redirect";
import { appendWelcomeQuery, markLoginWelcomePending } from "@/lib/welcome-splash";

export interface SignInFormProps {
  nextPath?: string;
  googleAuthEnabled?: boolean;
  githubAuthEnabled?: boolean;
  initialError?: string;
}

type FieldErrors = Partial<Record<"email" | "password", string>>;
type SocialProviderId = "google" | "github";

export function SignInForm({
  nextPath,
  googleAuthEnabled = true,
  githubAuthEnabled = false,
  initialError,
}: SignInFormProps) {
  const { locale, t } = useI18n();
  const router = useRouter();
  const safeNext = sanitizeNextPath(nextPath, POST_LOGIN_DEFAULT_PATH);

  const emailId = React.useId();
  const passwordId = React.useId();
  const emailErrorId = React.useId();
  const passwordErrorId = React.useId();

  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [fieldErrors, setFieldErrors] = React.useState<FieldErrors>({});
  const [formError, setFormError] = React.useState<string | null>(initialError ?? null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [loadingProvider, setLoadingProvider] = React.useState<SocialProviderId | null>(null);
  const [formRef, shake] = useShake<HTMLFormElement>();

  function validateField(field: "email" | "password", value: string) {
    const schema = field === "email" ? signInSchema.shape.email : signInSchema.shape.password;
    const result = schema.safeParse(value);
    setFieldErrors((prev) => ({
      ...prev,
      [field]: result.success ? undefined : result.error.issues[0]?.message,
    }));
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const parsed = signInSchema.safeParse({ email, password });
    if (!parsed.success) {
      const nextErrors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === "email" || key === "password") {
          nextErrors[key] ??= issue.message;
        }
      }
      setFieldErrors(nextErrors);
      shake();
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);
    try {
      const result = await authClient.signIn.email({
        email: parsed.data.email,
        password: parsed.data.password,
        callbackURL: safeNext,
      });

      if (result.error) {
        setFormError(
          translateAuthError(
            result.error,
            t("authUi.forms.signInFailed"),
            locale,
          ),
        );
        shake();
        return;
      }

      const payload = result.data as Record<string, unknown> | null;
      if (payload && payload.twoFactorRedirect === true) {
        router.push(`/auth/2fa?next=${encodeURIComponent(safeNext)}`);
        router.refresh();
        return;
      }

      markLoginWelcomePending();
      toast.success(t("authUi.forms.signInSuccess"));
      router.push(safeNext);
      router.refresh();
    } catch {
      setFormError(t("authUi.forms.authServerError"));
      shake();
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSocialSignIn(provider: SocialProviderId) {
    if (provider === "google" && !googleAuthEnabled) {
      return;
    }
    if (provider === "github" && !githubAuthEnabled) {
      return;
    }
    const providerLabel = provider === "github" ? "GitHub" : "Google";
    setFormError(null);
    setLoadingProvider(provider);
    try {
      const result = await authClient.signIn.social({
        provider,
        callbackURL: appendWelcomeQuery(safeNext),
      });
      if (result.error) {
        setFormError(
          translateAuthError(
            result.error,
            t("authUi.forms.socialSignInUnavailable", { provider: providerLabel }),
            locale,
          ),
        );
      }
    } catch {
      setFormError(t("authUi.forms.socialSignInInitError", { provider: providerLabel }));
    } finally {
      setLoadingProvider(null);
    }
  }

  const hasSocialAuth = googleAuthEnabled || githubAuthEnabled;
  const isSocialLoading = loadingProvider !== null;

  const signUpHref =
    safeNext && safeNext !== "/candidate" && safeNext !== POST_LOGIN_DEFAULT_PATH
      ? `/auth/sign-up?next=${encodeURIComponent(safeNext)}`
      : "/auth/sign-up";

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

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={emailId}>{t("auth.emailLabel")}</Label>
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
          />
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
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor={passwordId}>{t("auth.passwordLabel")}</Label>
            <Link
              href={
                email.trim()
                  ? `/auth/forgot-password?email=${encodeURIComponent(email.trim())}`
                  : "/auth/forgot-password"
              }
              className="text-xs font-medium text-[var(--accent-primary)] hover:underline"
            >
              {t("authUi.forms.forgotPasswordLink")}
            </Link>
          </div>
          <div className="relative">
            <Input
              id={passwordId}
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              required
              placeholder={t("authUi.forms.passwordPlaceholder")}
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                if (fieldErrors.password) {
                  validateField("password", event.target.value);
                }
              }}
              onBlur={(event) => validateField("password", event.target.value)}
              aria-invalid={fieldErrors.password ? "true" : "false"}
              aria-describedby={fieldErrors.password ? passwordErrorId : undefined}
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

        <Button type="submit" disabled={isSubmitting} className="mt-1 w-full">
          {isSubmitting ? (
            <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <LogIn className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          )}
          <span>{isSubmitting ? t("common.loading") : t("common.signIn")}</span>
        </Button>
      </form>

      <div className="vn-rise-late flex flex-col gap-5">
      {hasSocialAuth ? (
        <>
          <div className="relative flex items-center gap-3">
            <Separator className="flex-1" />
            <span className="text-xs font-medium text-[var(--text-muted)]">
              {t("authUi.forms.orDivider")}
            </span>
            <Separator className="flex-1" />
          </div>

          <div className="flex flex-col gap-2.5">
            {googleAuthEnabled ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => handleSocialSignIn("google")}
                disabled={isSocialLoading || isSubmitting}
                className="w-full"
              >
                {loadingProvider === "google" ? (
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <GoogleLogoIcon className="h-[18px] w-[18px]" />
                )}
                <span>{t("auth.continueWithGoogle")}</span>
              </Button>
            ) : null}

            {githubAuthEnabled ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => handleSocialSignIn("github")}
                disabled={isSocialLoading || isSubmitting}
                data-testid="github-oauth-btn"
                className="w-full"
              >
                {loadingProvider === "github" ? (
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <GitHubLogoIcon className="h-[18px] w-[18px]" />
                )}
                <span>{t("auth.continueWithGithub")}</span>
              </Button>
            ) : null}
          </div>
        </>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-[var(--text-secondary)]">
        <span>
          {t("authUi.forms.noAccountPrompt")}{" "}
          <Link
            href={signUpHref}
            className="font-semibold text-[var(--accent-primary)] hover:underline"
          >
            {t("common.signUp")}
          </Link>
        </span>
        <Link
          href="/auth/verify-email"
          className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--accent-primary)] hover:underline"
        >
          {t("auth.verifyEmailTitle")}
        </Link>
      </div>
      </div>
    </div>
  );
}
