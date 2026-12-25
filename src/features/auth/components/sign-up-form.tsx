"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, Briefcase, Building2, Check, Eye, EyeOff, Loader2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { useI18n } from "@/components/i18n/locale-provider";
import { GitHubLogoIcon, GoogleLogoIcon } from "@/components/icons/craft-icons";
import { Button } from "@/components/ui/button";
import { useShake } from "@/components/motion/use-shake";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { translateAuthError } from "@/features/auth/error-messages";
import { signUpSchema } from "@/features/auth/schemas";
import { authClient } from "@/lib/auth-client";
import { sanitizeNextPath } from "@/lib/safe-redirect";
import { appendWelcomeQuery, markLoginWelcomePending } from "@/lib/welcome-splash";
import { cn } from "@/lib/utils";

export interface SignUpFormProps {
  nextPath?: string;
  googleAuthEnabled?: boolean;
  githubAuthEnabled?: boolean;
  initialError?: string;
}

type FieldKey = "name" | "email" | "password";
type FieldErrors = Partial<Record<FieldKey, string>>;
type SocialProviderId = "google" | "github";

export function SignUpForm({
  nextPath,
  googleAuthEnabled = true,
  githubAuthEnabled = false,
  initialError,
}: SignUpFormProps) {
  const { locale, t } = useI18n();
  const router = useRouter();
  const safeNext = sanitizeNextPath(nextPath, "/candidate");
  const initialIntent: "candidate" | "employer" = safeNext.startsWith("/workspace")
    ? "employer"
    : "candidate";
  const [intent, setIntent] = React.useState<"candidate" | "employer">(initialIntent);
  const effectiveNext =
    intent === "employer"
      ? safeNext.startsWith("/workspace")
        ? safeNext
        : "/workspace"
      : safeNext.startsWith("/workspace")
        ? "/candidate"
        : safeNext;

  const nameId = React.useId();
  const emailId = React.useId();
  const passwordId = React.useId();
  const passwordHintId = React.useId();
  const nameErrorId = React.useId();
  const emailErrorId = React.useId();
  const passwordErrorId = React.useId();

  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [fieldErrors, setFieldErrors] = React.useState<FieldErrors>({});
  const [formError, setFormError] = React.useState<string | null>(initialError ?? null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [loadingProvider, setLoadingProvider] = React.useState<SocialProviderId | null>(null);
  const [formRef, shake] = useShake<HTMLFormElement>();

  const hasMinLength = password.length >= 8;
  const hasLetterAndNumber = /[A-Za-z]/.test(password) && /\d/.test(password);

  function validateField(field: FieldKey, value: string) {
    const schema = signUpSchema.shape[field];
    const result = schema.safeParse(value);
    setFieldErrors((prev) => ({
      ...prev,
      [field]: result.success ? undefined : result.error.issues[0]?.message,
    }));
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const parsed = signUpSchema.safeParse({ name, email, password });
    if (!parsed.success) {
      const nextErrors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === "name" || key === "email" || key === "password") {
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
      const result = await authClient.signUp.email({
        name: parsed.data.name,
        email: parsed.data.email,
        password: parsed.data.password,
        callbackURL: effectiveNext,
      });

      if (result.error) {
        setFormError(
          translateAuthError(result.error, t("authUi.forms.signUpFailed"), locale),
        );
        shake();
        return;
      }

      markLoginWelcomePending();
      toast.success(t("authUi.forms.signUpSuccess"));
      router.push(effectiveNext);
      router.refresh();
    } catch {
      setFormError(t("authUi.forms.authServerError"));
      shake();
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSocialSignUp(provider: SocialProviderId) {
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
        callbackURL: appendWelcomeQuery(effectiveNext),
      });
      if (result.error) {
        setFormError(
          translateAuthError(
            result.error,
            t("authUi.forms.socialSignUpUnavailable", { provider: providerLabel }),
            locale,
          ),
        );
      }
    } catch {
      setFormError(t("authUi.forms.socialSignUpInitError", { provider: providerLabel }));
    } finally {
      setLoadingProvider(null);
    }
  }

  const hasSocialAuth = googleAuthEnabled || githubAuthEnabled;
  const isSocialLoading = loadingProvider !== null;

  const signInHref =
    effectiveNext && effectiveNext !== "/candidate"
      ? `/auth/sign-in?next=${encodeURIComponent(effectiveNext)}`
      : "/auth/sign-in";

  const passwordDescribedBy = fieldErrors.password
    ? `${passwordHintId} ${passwordErrorId}`
    : passwordHintId;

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
          <span className="text-xs font-medium text-[var(--text-secondary)]">
            {t("authUi.forms.intentLegend")}
          </span>
          <div
            role="radiogroup"
            aria-label={t("authUi.forms.intentLegend")}
            className="grid grid-cols-2 gap-2"
          >
            <button
              type="button"
              role="radio"
              aria-checked={intent === "candidate"}
              onClick={() => setIntent("candidate")}
              className={cn(
                "flex cursor-pointer flex-col items-start gap-0.5 rounded-xl border px-3 py-2.5 text-left transition-colors duration-150",
                intent === "candidate"
                  ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--status-success-text)]"
                  : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]",
              )}
            >
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                <Briefcase className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("authUi.forms.intentCandidateTitle")}</span>
              </span>
              <span className="text-[11px] leading-snug opacity-80">
                {t("authUi.forms.intentCandidateHint")}
              </span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={intent === "employer"}
              onClick={() => setIntent("employer")}
              className={cn(
                "flex cursor-pointer flex-col items-start gap-0.5 rounded-xl border px-3 py-2.5 text-left transition-colors duration-150",
                intent === "employer"
                  ? "border-[#fb923c] bg-[#fff7ed] text-[var(--accent-coral-text)]"
                  : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]",
              )}
            >
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                <Building2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("authUi.forms.intentEmployerTitle")}</span>
              </span>
              <span className="text-[11px] leading-snug opacity-80">
                {t("authUi.forms.intentEmployerHint")}
              </span>
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={nameId}>{t("auth.nameLabel")}</Label>
          <Input
            id={nameId}
            name="name"
            type="text"
            autoComplete="name"
            required
            placeholder={t("authUi.forms.namePlaceholder")}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              if (fieldErrors.name) {
                validateField("name", event.target.value);
              }
            }}
            onBlur={(event) => validateField("name", event.target.value)}
            aria-invalid={fieldErrors.name ? "true" : "false"}
            aria-describedby={fieldErrors.name ? nameErrorId : undefined}
          />
          {fieldErrors.name ? (
            <p
              id={nameErrorId}
              className="flex items-center gap-1.5 text-xs text-[var(--status-danger)]"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{fieldErrors.name}</span>
            </p>
          ) : null}
        </div>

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
          <Label htmlFor={passwordId}>{t("auth.passwordLabel")}</Label>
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
              placeholder={t("authUi.forms.newPasswordPlaceholder")}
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

        <Button type="submit" disabled={isSubmitting} className="mt-1 w-full">
          {isSubmitting ? (
            <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <UserPlus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          )}
          <span>{isSubmitting ? t("common.loading") : t("common.signUp")}</span>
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
                onClick={() => handleSocialSignUp("google")}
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
                onClick={() => handleSocialSignUp("github")}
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

      <p className="text-center text-sm text-[var(--text-secondary)]">
        {t("authUi.forms.hasAccountPrompt")}{" "}
        <Link
          href={signInHref}
          className="font-semibold text-[var(--accent-primary)] hover:underline"
        >
          {t("common.signIn")}
        </Link>
      </p>
      </div>
    </div>
  );
}
