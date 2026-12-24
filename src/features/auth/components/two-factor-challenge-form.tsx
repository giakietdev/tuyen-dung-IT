"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { useI18n } from "@/components/i18n/locale-provider";
import { Button } from "@/components/ui/button";
import { useShake } from "@/components/motion/use-shake";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { POST_LOGIN_DEFAULT_PATH } from "@/features/auth/post-login";
import { twoFactorBackupSchema, twoFactorTotpSchema } from "@/features/auth/schemas";
import { authClient } from "@/lib/auth-client";
import {
  DEFAULT_LOCALE,
  getFallbackTranslator,
  type Locale,
  type Translator,
} from "@/lib/i18n-core";
import { sanitizeNextPath } from "@/lib/safe-redirect";
import { markLoginWelcomePending } from "@/lib/welcome-splash";

export interface TwoFactorChallengeFormProps {
  nextPath?: string;
}

export const TWO_FACTOR_SERVER_ERROR_MESSAGE = getFallbackTranslator()(
  "authUi.forms.twoFactorServerError"
);
export const TWO_FACTOR_INVALID_CODE_MESSAGE = getFallbackTranslator()(
  "authUi.forms.twoFactorInvalidCode"
);

export function resolveTwoFactorErrorMessage(
  error: { status?: number | null; message?: string | null } | null | undefined,
  localeOrTranslator: Locale | Translator = DEFAULT_LOCALE
): string {
  const tr: Translator =
    typeof localeOrTranslator === "function"
      ? localeOrTranslator
      : getFallbackTranslator(localeOrTranslator);
  if (typeof error?.status === "number" && error.status >= 500) {
    return tr("authUi.forms.twoFactorServerError");
  }
  return tr("authUi.forms.twoFactorInvalidCode");
}

export function TwoFactorChallengeForm({ nextPath }: TwoFactorChallengeFormProps) {
  const { t } = useI18n();
  const router = useRouter();
  const safeNext = sanitizeNextPath(nextPath, POST_LOGIN_DEFAULT_PATH);

  const codeId = React.useId();
  const codeErrorId = React.useId();

  const [useBackupCode, setUseBackupCode] = React.useState(false);
  const [code, setCode] = React.useState("");
  const [trustDevice, setTrustDevice] = React.useState(true);
  const [codeError, setCodeError] = React.useState<string | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [formRef, shake] = useShake<HTMLFormElement>();

  function validateCode(value: string, backupMode: boolean) {
    const schema = backupMode ? twoFactorBackupSchema.shape.code : twoFactorTotpSchema.shape.code;
    const parsed = schema.safeParse(value);
    setCodeError(
      parsed.success ? null : (parsed.error.issues[0]?.message ?? t("authUi.forms.twoFactorCodeInvalid")),
    );
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const schema = useBackupCode ? twoFactorBackupSchema : twoFactorTotpSchema;
    const parsed = schema.safeParse({ code });
    if (!parsed.success) {
      setCodeError(parsed.error.issues[0]?.message ?? t("authUi.forms.twoFactorAuthInvalid"));
      shake();
      return;
    }

    setCodeError(null);
    setIsSubmitting(true);
    try {
      const result = useBackupCode
        ? await authClient.twoFactor.verifyBackupCode({
            code: parsed.data.code,
            trustDevice,
          })
        : await authClient.twoFactor.verifyTotp({
            code: parsed.data.code,
            trustDevice,
          });

      if (result.error) {
        const message = resolveTwoFactorErrorMessage(result.error, t);
        setFormError(message);
        shake();
        return;
      }

      markLoginWelcomePending();
      toast.success(t("authUi.forms.twoFactorSuccess"));
      router.push(safeNext);
      router.refresh();
    } catch {
      setFormError(t("authUi.forms.twoFactorServerError"));
      shake();
    } finally {
      setIsSubmitting(false);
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

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={codeId}>
            {useBackupCode ? t("authUi.forms.backupCodeLabel") : t("authUi.forms.totpCodeLabel")}
          </Label>
          <Input
            id={codeId}
            name="code"
            type="text"
            inputMode={useBackupCode ? "text" : "numeric"}
            autoComplete="one-time-code"
            spellCheck={false}
            maxLength={useBackupCode ? 32 : 6}
            required
            placeholder={useBackupCode ? t("authUi.forms.backupCodePlaceholder") : "000000"}
            value={code}
            onChange={(event) => {
              const nextVal = useBackupCode
                ? event.target.value.trim()
                : event.target.value.replace(/\D/g, "").slice(0, 6);
              setCode(nextVal);
              if (codeError) {
                validateCode(nextVal, useBackupCode);
              }
            }}
            onBlur={(event) => validateCode(event.target.value, useBackupCode)}
            aria-invalid={codeError ? "true" : "false"}
            aria-describedby={codeError ? codeErrorId : undefined}
            className="font-mono text-base tracking-[0.2em] tabular-nums"
          />
          {codeError ? (
            <p
              id={codeErrorId}
              className="flex items-center gap-1.5 text-xs text-[var(--status-danger)]"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{codeError}</span>
            </p>
          ) : null}
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-sm text-[var(--text-secondary)]">
          <input
            type="checkbox"
            checked={trustDevice}
            onChange={(event) => setTrustDevice(event.target.checked)}
            className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent-primary)]"
          />
          <span>{t("authUi.forms.trustDeviceLabel")}</span>
        </label>

        <Button type="submit" disabled={isSubmitting} className="mt-1 w-full">
          {isSubmitting ? (
            <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <ShieldCheck className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          )}
          <span>{isSubmitting ? t("common.loading") : t("authUi.forms.confirm2faButton")}</span>
        </Button>
      </form>

      <div className="vn-rise-late flex flex-wrap items-center justify-between gap-2 text-sm">
        <button
          type="button"
          onClick={() => {
            setUseBackupCode((prev) => !prev);
            setCode("");
            setCodeError(null);
            setFormError(null);
          }}
          className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-[var(--accent-primary)] hover:underline"
        >
          <KeyRound className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          <span>{useBackupCode ? t("authUi.forms.useTotpCode") : t("authUi.forms.useBackupCode")}</span>
        </button>

        <Link
          href="/auth/sign-in"
          className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:underline"
        >
          {t("common.back")}
        </Link>
      </div>
    </div>
  );
}
