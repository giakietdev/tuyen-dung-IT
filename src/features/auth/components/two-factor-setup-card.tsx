"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Check,
  Copy,
  KeyRound,
  Loader2,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
} from "lucide-react";
import { toast } from "sonner";
import { encode as encodeQrCode } from "uqr";
import { useT } from "@/components/i18n/locale-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { twoFactorPasswordSchema, twoFactorTotpSchema } from "@/features/auth/schemas";
import { authClient } from "@/lib/auth-client";

export interface TwoFactorSetupCardProps {
  initialEnabled: boolean;
  userEmail: string;
  enforce2fa?: boolean;
  hasCredentialPassword?: boolean;
}

interface PendingTwoFactorData {
  totpURI: string;
  secret: string;
  backupCodes: string[];
}

function extractTotpSecret(totpURI: string): string {
  try {
    const parsed = new URL(totpURI);
    return parsed.searchParams.get("secret") ?? "";
  } catch {
    const match = /[?&]secret=([^&]+)/i.exec(totpURI);
    return match?.[1] ? decodeURIComponent(match[1]) : "";
  }
}

/**
 * Builds a single crisp SVG path from a QR boolean matrix (run-length merged per row)
 * with ISO/IEC 18004 4-module quiet zone. Runs 100% locally in the browser — never sends
 * the TOTP secret to any third-party QR image endpoint.
 */
function buildTotpQrSvgData(totpURI: string): { size: number; pathD: string } | null {
  if (!totpURI.trim()) {
    return null;
  }
  try {
    const qr = encodeQrCode(totpURI, { ecc: "M", border: 4 });
    const segments: string[] = [];
    for (let y = 0; y < qr.size; y += 1) {
      const row = qr.data[y];
      if (!row) continue;
      let x = 0;
      while (x < qr.size) {
        if (!row[x]) {
          x += 1;
          continue;
        }
        const startX = x;
        while (x < qr.size && row[x]) {
          x += 1;
        }
        const run = x - startX;
        segments.push(`M${startX} ${y}h${run}v1h-${run}z`);
      }
    }
    return { size: qr.size, pathD: segments.join("") };
  } catch {
    return null;
  }
}

function TotpQrCodeSvg({ totpURI }: { totpURI: string }) {
  const t = useT();
  const qrData = React.useMemo(() => buildTotpQrSvgData(totpURI), [totpURI]);
  if (!qrData) {
    return null;
  }

  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-[var(--border-default)] bg-white p-3 shadow-[0_1px_2px_rgba(9,9,11,0.06)]">
      <svg
        data-testid="totp-qr-svg"
        role="img"
        aria-label={t("authUi.twoFactorSetup.qrAria")}
        viewBox={`0 0 ${qrData.size} ${qrData.size}`}
        width={184}
        height={184}
        shapeRendering="crispEdges"
        className="h-[184px] w-[184px] rounded-md"
      >
        <rect width={qrData.size} height={qrData.size} fill="#FFFFFF" />
        <path d={qrData.pathD} fill="#09090B" />
      </svg>
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-sky-text)]">
        <QrCode className="h-3.5 w-3.5 text-[var(--accent-sky)]" strokeWidth={1.75} aria-hidden="true" />
        <span>{t("authUi.twoFactorSetup.qrLocalNote")}</span>
      </span>
    </div>
  );
}

export function TwoFactorSetupCard({
  initialEnabled,
  userEmail,
  enforce2fa = false,
  hasCredentialPassword = true,
}: TwoFactorSetupCardProps) {
  const t = useT();
  const router = useRouter();
  const enablePasswordId = React.useId();
  const verifyCodeId = React.useId();
  const disablePasswordId = React.useId();

  const [enabled, setEnabled] = React.useState(initialEnabled);
  const [password, setPassword] = React.useState("");
  const [disablePassword, setDisablePassword] = React.useState("");
  const [totpCode, setTotpCode] = React.useState("");
  const [pendingSetup, setPendingSetup] = React.useState<PendingTwoFactorData | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = React.useState(false);
  const [copiedBackupCodes, setCopiedBackupCodes] = React.useState(false);
  const [isBusy, setIsBusy] = React.useState(false);

  async function handleStartEnable(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const parsed = twoFactorPasswordSchema.safeParse({ password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? t("authUi.twoFactorSetup.enterPasswordRequired"));
      return;
    }

    setIsBusy(true);
    try {
      const result = await authClient.twoFactor.enable({
        password: parsed.data.password,
      });

      if (result.error || !result.data || !("totpURI" in result.data)) {
        const message = result.error?.message || t("authUi.twoFactorSetup.enableFailed");
        setError(message);
        toast.error(message);
        return;
      }

      const totpURI = result.data.totpURI;
      const secret = extractTotpSecret(totpURI);
      setPendingSetup({
        totpURI,
        secret,
        backupCodes: result.data.backupCodes ?? [],
      });
      setPassword("");
      toast.success(t("authUi.twoFactorSetup.totpCreatedToast"));
    } catch {
      const message = t("authUi.twoFactorSetup.initFailed");
      setError(message);
      toast.error(message);
    } finally {
      setIsBusy(false);
    }
  }

  async function handleVerifyTotp(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const parsed = twoFactorTotpSchema.safeParse({ code: totpCode });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? t("authUi.twoFactorSetup.totpDigitsError"));
      return;
    }

    setIsBusy(true);
    try {
      const result = await authClient.twoFactor.verifyTotp({
        code: parsed.data.code,
      });

      if (result.error) {
        const message = result.error.message || t("authUi.twoFactorSetup.totpInvalidError");
        setError(message);
        toast.error(message);
        return;
      }

      setEnabled(true);
      setPendingSetup(null);
      setTotpCode("");
      toast.success(t("authUi.twoFactorSetup.enabledSuccess"));
      router.refresh();
    } catch {
      const message = t("authUi.twoFactorSetup.verifyFailed");
      setError(message);
      toast.error(message);
    } finally {
      setIsBusy(false);
    }
  }

  async function handleDisableTwoFactor(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const parsed = twoFactorPasswordSchema.safeParse({ password: disablePassword });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? t("authUi.twoFactorSetup.disablePasswordRequired"));
      return;
    }

    setIsBusy(true);
    try {
      const result = await authClient.twoFactor.disable({
        password: parsed.data.password,
      });

      if (result.error) {
        const message = result.error.message || t("authUi.twoFactorSetup.disableFailed");
        setError(message);
        toast.error(message);
        return;
      }

      setEnabled(false);
      setDisablePassword("");
      toast.success(t("authUi.twoFactorSetup.disabledSuccess"));
      router.refresh();
    } catch {
      const message = t("authUi.twoFactorSetup.disableError");
      setError(message);
      toast.error(message);
    } finally {
      setIsBusy(false);
    }
  }

  async function handleCopySecret(secret: string) {
    try {
      await navigator.clipboard.writeText(secret);
      setCopiedSecret(true);
      toast.success(t("authUi.twoFactorSetup.secretCopied"));
      setTimeout(() => setCopiedSecret(false), 2000);
    } catch {
      toast.error(t("authUi.twoFactorSetup.clipboardUnsupported"));
    }
  }

  async function handleCopyBackupCodes(codes: readonly string[]) {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopiedBackupCodes(true);
      toast.success(t("authUi.twoFactorSetup.backupCodesCopied"));
      setTimeout(() => setCopiedBackupCodes(false), 2000);
    } catch {
      toast.error(t("authUi.twoFactorSetup.clipboardUnsupported"));
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {enforce2fa && !enabled ? (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] p-4 text-sm text-[var(--status-warning-text)]"
        >
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <div className="flex flex-col gap-1">
            <p className="font-semibold">{t("authUi.twoFactorSetup.enforceTitle")}</p>
            <p>
              {t("authUi.twoFactorSetup.enforceDescription")}{" "}
              <span className="font-mono">/admin</span>.
            </p>
          </div>
        </div>
      ) : null}

      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex flex-col gap-1">
            <CardTitle className="flex items-center gap-2 text-lg">
              <ShieldCheck
                className="h-5 w-5 text-[var(--accent-primary)]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{t("authUi.twoFactorSetup.cardTitle")}</span>
            </CardTitle>
            <CardDescription>
              {t("authUi.twoFactorSetup.cardDescriptionPrefix")}{" "}
              <span className="font-mono text-xs">{userEmail}</span>{" "}
              {t("authUi.twoFactorSetup.cardDescriptionSuffix")}
            </CardDescription>
          </div>
          <Badge variant={enabled ? "success" : "warning"} className="shrink-0 whitespace-nowrap">
            {enabled ? t("authUi.twoFactorSetup.statusEnabled") : t("authUi.twoFactorSetup.statusDisabled")}
          </Badge>
        </CardHeader>

        <CardContent className="flex flex-col gap-5">
          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] px-3 py-2.5 text-sm text-[var(--status-danger-text)]"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{error}</span>
            </div>
          ) : null}

          {!enabled && !pendingSetup && !hasCredentialPassword ? (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] p-3.5 text-sm text-[var(--status-warning-text)]"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{t("securityHub.twoFaRequiresPasswordNotice")}</span>
            </div>
          ) : null}

          {!enabled && !pendingSetup && hasCredentialPassword ? (
            <form onSubmit={handleStartEnable} noValidate className="flex max-w-md flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={enablePasswordId}>
                  {t("authUi.twoFactorSetup.confirmCurrentPasswordLabel")}
                </Label>
                <Input
                  id={enablePasswordId}
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  placeholder={t("authUi.twoFactorSetup.confirmCurrentPasswordPlaceholder")}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </div>
              <div>
                <Button type="submit" disabled={isBusy}>
                  {isBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <KeyRound className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  )}
                  <span>{t("authUi.twoFactorSetup.startSetupButton")}</span>
                </Button>
              </div>
            </form>
          ) : null}

          {!enabled && pendingSetup ? (
            <div className="flex flex-col gap-5">
              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4 sm:p-5">
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {t("authUi.twoFactorSetup.step1Title")}
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  {t("authUi.twoFactorSetup.step1Description")}
                </p>

                <div className="mt-4 grid gap-4 md:grid-cols-[auto_minmax(0,1fr)] md:items-start">
                  <TotpQrCodeSvg totpURI={pendingSetup.totpURI} />

                  <div className="flex min-w-0 flex-col gap-3">
                    <div>
                      <p className="text-xs font-semibold text-[var(--text-secondary)]">
                        {t("authUi.twoFactorSetup.secretKeyLabel")}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <code
                          data-testid="totp-secret"
                          className="break-all rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-sm font-semibold tracking-wider text-[var(--text-primary)]"
                        >
                          {pendingSetup.secret}
                        </code>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleCopySecret(pendingSetup.secret)}
                        >
                          {copiedSecret ? (
                            <Check className="h-4 w-4 text-[var(--status-success)]" strokeWidth={1.75} />
                          ) : (
                            <Copy className="h-4 w-4" strokeWidth={1.75} />
                          )}
                          <span>
                            {copiedSecret
                              ? t("authUi.twoFactorSetup.copiedShort")
                              : t("authUi.twoFactorSetup.copyKey")}
                          </span>
                        </Button>
                      </div>
                    </div>

                    <details className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2">
                      <summary className="cursor-pointer select-none text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                        {t("authUi.twoFactorSetup.advancedUriSummary")}
                      </summary>
                      <code
                        data-testid="totp-uri"
                        className="mt-2 block break-all rounded-md border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-2 font-mono text-xs text-[var(--text-secondary)]"
                      >
                        {pendingSetup.totpURI}
                      </code>
                    </details>
                  </div>
                </div>

                {pendingSetup.backupCodes.length > 0 ? (
                  <div className="mt-4 border-t border-[var(--border-default)] pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-[var(--text-primary)]">
                        {t("authUi.twoFactorSetup.backupCodesLabel")}
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleCopyBackupCodes(pendingSetup.backupCodes)}
                      >
                        {copiedBackupCodes ? (
                          <Check className="h-3.5 w-3.5 text-[var(--status-success)]" strokeWidth={1.75} aria-hidden="true" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        )}
                        <span>
                          {copiedBackupCodes
                            ? t("authUi.twoFactorSetup.copiedAll")
                            : t("authUi.twoFactorSetup.copyAll")}
                        </span>
                      </Button>
                    </div>
                    <ul
                      data-testid="backup-codes"
                      className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3"
                    >
                      {pendingSetup.backupCodes.map((backup) => (
                        <li
                          key={backup}
                          className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono text-xs text-[var(--text-primary)] tabular-nums"
                        >
                          {backup}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>

              <form onSubmit={handleVerifyTotp} noValidate className="flex max-w-md flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={verifyCodeId}>{t("authUi.twoFactorSetup.step2Label")}</Label>
                  <Input
                    id={verifyCodeId}
                    name="totpCode"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    required
                    placeholder="000000"
                    value={totpCode}
                    onChange={(event) =>
                      setTotpCode(event.target.value.replace(/\D/g, "").slice(0, 6))
                    }
                    className="font-mono text-base tracking-[0.25em] tabular-nums"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <Button type="submit" disabled={isBusy}>
                    {isBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                    ) : (
                      <ShieldCheck className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    )}
                    <span>{t("authUi.twoFactorSetup.confirmEnableButton")}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setPendingSetup(null);
                      setTotpCode("");
                      setError(null);
                    }}
                    disabled={isBusy}
                  >
                    {t("common.cancel")}
                  </Button>
                </div>
              </form>
            </div>
          ) : null}

          {enabled ? (
            <div className="flex flex-col gap-4">
              <div className="rounded-xl border border-[var(--status-success)]/25 bg-[var(--status-success-soft)] p-4 text-sm text-[var(--status-success-text)]">
                {t("authUi.twoFactorSetup.enabledBanner")}
              </div>

              <Separator />

              <form
                onSubmit={handleDisableTwoFactor}
                noValidate
                className="flex max-w-md flex-col gap-3"
              >
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={disablePasswordId}>{t("authUi.twoFactorSetup.disableLabel")}</Label>
                  <Input
                    id={disablePasswordId}
                    name="disablePassword"
                    type="password"
                    autoComplete="current-password"
                    required
                    placeholder={t("authUi.twoFactorSetup.disablePlaceholder")}
                    value={disablePassword}
                    onChange={(event) => setDisablePassword(event.target.value)}
                  />
                </div>
                <div>
                  <Button type="submit" variant="destructive" disabled={isBusy}>
                    {isBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                    ) : (
                      <ShieldOff className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    )}
                    <span>{t("authUi.twoFactorSetup.disableButton")}</span>
                  </Button>
                </div>
              </form>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
