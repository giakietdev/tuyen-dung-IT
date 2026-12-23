"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Globe,
  KeyRound,
  Laptop,
  Loader2,
  LogOut,
  Mail,
  Monitor,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Tablet,
} from "lucide-react";
import { toast } from "sonner";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { TwoFactorSetupCard } from "@/features/auth/components/two-factor-setup-card";
import {
  changePasswordAction,
  regenerateBackupCodesAction,
  requestEmailChangeAction,
  revokeOtherSessionsAction,
  revokeSessionAction,
  setLocalPasswordAction,
} from "@/features/auth/security-actions";
import {
  changeEmailSchema,
  changePasswordSchema,
  regenerateBackupCodesSchema,
  setLocalPasswordSchema,
} from "@/features/auth/security-schemas";
import type { AccountSecurityOverview } from "@/features/auth/security-service";
import { formatVnDateTime } from "@/lib/datetime";
import type { DeviceType } from "@/lib/user-agent";

export interface AccountSecurityHubProps {
  overview: AccountSecurityOverview;
  enforce2fa?: boolean;
  emailChangeStatus?: "step" | "completed" | null;
}

const PROVIDER_DISPLAY_NAMES: Record<string, string> = {
  google: "Google",
  github: "GitHub",
};

function formatProviderNames(providers: readonly string[]): string {
  return providers
    .map((provider) => PROVIDER_DISPLAY_NAMES[provider.toLowerCase()] ?? provider)
    .join(", ");
}

function DeviceTypeIcon({ deviceType }: { deviceType: DeviceType }) {
  switch (deviceType) {
    case "mobile":
      return <Smartphone className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />;
    case "tablet":
      return <Tablet className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />;
    case "desktop":
      return <Monitor className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />;
    default:
      return <Globe className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />;
  }
}

export function AccountSecurityHub({
  overview,
  enforce2fa = false,
  emailChangeStatus = null,
}: AccountSecurityHubProps) {
  const t = useT();
  const router = useRouter();

  // Sessions state (derived from server overview + optimistic local revocations)
  const [revokedSessionIds, setRevokedSessionIds] = React.useState<string[]>([]);
  const [revokedAllOthersLocal, setRevokedAllOthersLocal] = React.useState(false);
  const [revokingId, setRevokingId] = React.useState<string | null>(null);
  const [revokeAllDialogOpen, setRevokeAllDialogOpen] = React.useState(false);
  const [isRevokingAll, setIsRevokingAll] = React.useState(false);

  // Password / OAuth state
  const [localPasswordCreated, setLocalPasswordCreated] = React.useState(false);
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [passwordError, setPasswordError] = React.useState<string | null>(null);
  const [isSavingPassword, setIsSavingPassword] = React.useState(false);

  // Email change state
  const [newEmail, setNewEmail] = React.useState("");
  const [emailError, setEmailError] = React.useState<string | null>(null);
  const [emailRequestedNotice, setEmailRequestedNotice] = React.useState(false);
  const [isRequestingEmail, setIsRequestingEmail] = React.useState(false);

  // Backup codes regeneration state
  const [backupPassword, setBackupPassword] = React.useState("");
  const [backupError, setBackupError] = React.useState<string | null>(null);
  const [isRegeneratingCodes, setIsRegeneratingCodes] = React.useState(false);
  const [freshBackupCodes, setFreshBackupCodes] = React.useState<string[] | null>(null);
  const [copiedFreshCodes, setCopiedFreshCodes] = React.useState(false);

  const hasCredentialPassword = overview.hasCredentialPassword || localPasswordCreated;
  const sessions = React.useMemo(
    () =>
      overview.activeSessions.filter((item) => {
        if (item.isCurrent) {
          return true;
        }
        if (revokedAllOthersLocal) {
          return false;
        }
        return !revokedSessionIds.includes(item.sessionId);
      }),
    [overview.activeSessions, revokedAllOthersLocal, revokedSessionIds],
  );

  const currentPasswordId = React.useId();
  const newPasswordId = React.useId();
  const confirmPasswordId = React.useId();
  const newEmailId = React.useId();
  const backupPasswordId = React.useId();

  const otherSessionsCount = sessions.filter((item) => !item.isCurrent).length;
  const providersDisplay = formatProviderNames(overview.linkedOAuthProviders);

  function getDeviceTypeLabel(deviceType: DeviceType): string {
    switch (deviceType) {
      case "desktop":
        return t("securityHub.deviceDesktop");
      case "mobile":
        return t("securityHub.deviceMobile");
      case "tablet":
        return t("securityHub.deviceTablet");
      default:
        return t("securityHub.deviceUnknown");
    }
  }

  async function handleRevokeSession(sessionId: string) {
    setRevokingId(sessionId);
    try {
      const result = await revokeSessionAction({ sessionId });
      if (!result.ok) {
        toast.error(result.error || t("securityHub.revokeSessionError"));
        return;
      }
      setRevokedSessionIds((prev) => (prev.includes(sessionId) ? prev : [...prev, sessionId]));
      toast.success(t("securityHub.revokeSessionSuccess"));
      router.refresh();
    } catch {
      toast.error(t("securityHub.revokeSessionError"));
    } finally {
      setRevokingId(null);
    }
  }

  async function handleRevokeAllOtherSessions() {
    setIsRevokingAll(true);
    try {
      const result = await revokeOtherSessionsAction({ confirm: true });
      if (!result.ok) {
        toast.error(result.error || t("securityHub.revokeAllOtherError"));
        return;
      }
      setRevokedAllOthersLocal(true);
      setRevokeAllDialogOpen(false);
      toast.success(t("securityHub.revokeAllOtherSuccess", { count: result.revokedCount }));
      router.refresh();
    } catch {
      toast.error(t("securityHub.revokeAllOtherError"));
    } finally {
      setIsRevokingAll(false);
    }
  }

  async function handleChangePassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordError(null);

    if (newPassword !== confirmPassword) {
      setPasswordError(t("securityHub.passwordMismatchError"));
      return;
    }

    const parsed = changePasswordSchema.safeParse({ currentPassword, newPassword });
    if (!parsed.success) {
      setPasswordError(parsed.error.issues[0]?.message ?? t("securityHub.passwordMinLengthHint"));
      return;
    }

    setIsSavingPassword(true);
    try {
      const result = await changePasswordAction(parsed.data);
      if (!result.ok) {
        const msg = result.error || t("securityHub.changePasswordError");
        setPasswordError(msg);
        toast.error(msg);
        return;
      }

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setRevokedAllOthersLocal(true);
      toast.success(t("securityHub.changePasswordSuccess"));
      router.refresh();
    } catch {
      const msg = t("securityHub.changePasswordError");
      setPasswordError(msg);
      toast.error(msg);
    } finally {
      setIsSavingPassword(false);
    }
  }

  async function handleSetLocalPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordError(null);

    if (newPassword !== confirmPassword) {
      setPasswordError(t("securityHub.passwordMismatchError"));
      return;
    }

    const parsed = setLocalPasswordSchema.safeParse({ newPassword });
    if (!parsed.success) {
      setPasswordError(parsed.error.issues[0]?.message ?? t("securityHub.passwordMinLengthHint"));
      return;
    }

    setIsSavingPassword(true);
    try {
      const result = await setLocalPasswordAction(parsed.data);
      if (!result.ok) {
        const msg = result.error || t("securityHub.setLocalPasswordError");
        setPasswordError(msg);
        toast.error(msg);
        return;
      }

      setNewPassword("");
      setConfirmPassword("");
      setLocalPasswordCreated(true);
      toast.success(t("securityHub.setLocalPasswordSuccess"));
      router.refresh();
    } catch {
      const msg = t("securityHub.setLocalPasswordError");
      setPasswordError(msg);
      toast.error(msg);
    } finally {
      setIsSavingPassword(false);
    }
  }

  async function handleRequestEmailChange(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setEmailError(null);
    setEmailRequestedNotice(false);

    const parsed = changeEmailSchema.safeParse({ newEmail });
    if (!parsed.success) {
      setEmailError(t("securityHub.emailInvalidError"));
      return;
    }

    if (parsed.data.newEmail.toLowerCase() === overview.email.toLowerCase()) {
      setEmailError(t("securityHub.emailSameError"));
      return;
    }

    setIsRequestingEmail(true);
    try {
      const result = await requestEmailChangeAction(parsed.data);
      if (!result.ok) {
        const msg = result.error || t("securityHub.changeEmailError");
        setEmailError(msg);
        toast.error(msg);
        return;
      }

      setNewEmail("");
      setEmailRequestedNotice(true);
      toast.success(t("securityHub.changeEmailRequestedSuccess"));
    } catch {
      const msg = t("securityHub.changeEmailError");
      setEmailError(msg);
      toast.error(msg);
    } finally {
      setIsRequestingEmail(false);
    }
  }

  async function handleRegenerateBackupCodes(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBackupError(null);

    const parsed = regenerateBackupCodesSchema.safeParse({ password: backupPassword });
    if (!parsed.success) {
      setBackupError(parsed.error.issues[0]?.message ?? t("securityHub.backupCodesRegenError"));
      return;
    }

    setIsRegeneratingCodes(true);
    try {
      const result = await regenerateBackupCodesAction(parsed.data);
      if (!result.ok) {
        const msg = result.error || t("securityHub.backupCodesRegenError");
        setBackupError(msg);
        toast.error(msg);
        return;
      }

      setBackupPassword("");
      setFreshBackupCodes(result.backupCodes);
      setCopiedFreshCodes(false);
      toast.success(t("securityHub.backupCodesRegenSuccess"));
    } catch {
      const msg = t("securityHub.backupCodesRegenError");
      setBackupError(msg);
      toast.error(msg);
    } finally {
      setIsRegeneratingCodes(false);
    }
  }

  async function handleCopyFreshCodes(codes: readonly string[]) {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopiedFreshCodes(true);
      toast.success(t("securityHub.backupCodesCopied"));
      setTimeout(() => setCopiedFreshCodes(false), 2000);
    } catch {
      toast.error(t("securityHub.genericError"));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Card 1: Active Sessions & Devices */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex flex-col gap-1">
            <CardTitle className="flex items-center gap-2 text-lg">
              <Laptop
                className="h-5 w-5 text-[var(--accent-primary)]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{t("securityHub.sessionsTitle")}</span>
            </CardTitle>
            <CardDescription>{t("securityHub.sessionsDescription")}</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="tabular-nums">
              {t("securityHub.sessionsCount", { count: sessions.length })}
            </Badge>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={otherSessionsCount === 0 || isRevokingAll}
              onClick={() => setRevokeAllDialogOpen(true)}
            >
              <LogOut className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("securityHub.revokeAllOtherButton")}</span>
            </Button>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-3">
          {sessions.map((item) => {
            const displayLabel =
              item.deviceLabel === "Unknown"
                ? t("securityHub.unknownDevice")
                : item.deviceLabel;
            const displayIp = item.maskedIp ?? t("securityHub.unknownIp");
            const isRowBusy = revokingId === item.sessionId;

            return (
              <div
                key={item.sessionId}
                className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <div className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]">
                    <DeviceTypeIcon deviceType={item.deviceType} />
                  </div>
                  <div className="flex min-w-0 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
                        {displayLabel}
                      </span>
                      <Badge variant="outline" className="text-[11px]">
                        {getDeviceTypeLabel(item.deviceType)}
                      </Badge>
                      {item.isCurrent ? (
                        <Badge variant="success" className="text-[11px]">
                          {t("securityHub.currentDeviceBadge")}
                        </Badge>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-secondary)] tabular-nums">
                      <span className="font-mono">{displayIp}</span>
                      <span>
                        {t("securityHub.signedInAt", {
                          time: formatVnDateTime(item.createdAt),
                        })}
                      </span>
                      <span>
                        {t("securityHub.expiresAt", {
                          time: formatVnDateTime(item.expiresAt),
                        })}
                      </span>
                    </div>
                  </div>
                </div>

                {!item.isCurrent ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isRowBusy || isRevokingAll}
                    onClick={() => handleRevokeSession(item.sessionId)}
                    className="shrink-0 self-start sm:self-center"
                  >
                    {isRowBusy ? (
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    ) : (
                      <LogOut className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    )}
                    <span>
                      {isRowBusy
                        ? t("securityHub.revokingSession")
                        : t("securityHub.revokeSessionButton")}
                    </span>
                  </Button>
                ) : null}
              </div>
            );
          })}

          {otherSessionsCount === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              {t("securityHub.noOtherSessions")}
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Dialog open={revokeAllDialogOpen} onOpenChange={setRevokeAllDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("securityHub.revokeAllOtherConfirmTitle")}</DialogTitle>
            <DialogDescription>
              {t("securityHub.revokeAllOtherConfirmDescription")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isRevokingAll}
              onClick={() => setRevokeAllDialogOpen(false)}
            >
              {t("securityHub.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={isRevokingAll}
              onClick={handleRevokeAllOtherSessions}
            >
              {isRevokingAll ? (
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <LogOut className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              )}
              <span>{t("securityHub.revokeAllOtherConfirmAction")}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Card 2: Password / OAuth */}
      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex flex-col gap-1">
            <CardTitle className="flex items-center gap-2 text-lg">
              <KeyRound
                className="h-5 w-5 text-[var(--accent-primary)]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>
                {hasCredentialPassword
                  ? t("securityHub.passwordTitle")
                  : t("securityHub.setLocalPasswordTitle")}
              </span>
            </CardTitle>
            <CardDescription>
              {hasCredentialPassword
                ? t("securityHub.passwordDescription")
                : t("securityHub.setLocalPasswordDescription")}
            </CardDescription>
          </div>
          {overview.linkedOAuthProviders.length > 0 ? (
            <Badge variant="sky" className="shrink-0 whitespace-nowrap">
              {hasCredentialPassword
                ? t("securityHub.oauthLinkedProviders", { providers: providersDisplay })
                : t("securityHub.oauthOnlyBadge")}
            </Badge>
          ) : null}
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          {!hasCredentialPassword ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-[var(--accent-sky)]/30 bg-[var(--accent-sky-soft)] p-3.5 text-sm text-[var(--accent-sky-text)]">
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>
                {t("securityHub.oauthNoPasswordNotice", {
                  providers: providersDisplay || "OAuth",
                })}
              </span>
            </div>
          ) : null}

          {passwordError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] px-3 py-2.5 text-sm text-[var(--status-danger-text)]"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{passwordError}</span>
            </div>
          ) : null}

          <form
            onSubmit={hasCredentialPassword ? handleChangePassword : handleSetLocalPassword}
            noValidate
            className="flex max-w-md flex-col gap-3.5"
          >
            {hasCredentialPassword ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={currentPasswordId}>
                  {t("securityHub.currentPasswordLabel")}
                </Label>
                <Input
                  id={currentPasswordId}
                  name="currentPassword"
                  type="password"
                  autoComplete="current-password"
                  required
                  aria-invalid={passwordError ? "true" : undefined}
                  placeholder={t("securityHub.currentPasswordPlaceholder")}
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                />
              </div>
            ) : null}

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={newPasswordId}>{t("securityHub.newPasswordLabel")}</Label>
              <Input
                id={newPasswordId}
                name="newPassword"
                type="password"
                autoComplete="new-password"
                required
                aria-invalid={passwordError ? "true" : undefined}
                placeholder={t("securityHub.newPasswordPlaceholder")}
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
              />
              <p className="text-xs text-[var(--text-muted)]">
                {t("securityHub.passwordMinLengthHint")}
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={confirmPasswordId}>
                {t("securityHub.confirmPasswordLabel")}
              </Label>
              <Input
                id={confirmPasswordId}
                name="confirmPassword"
                type="password"
                autoComplete="new-password"
                required
                aria-invalid={passwordError ? "true" : undefined}
                placeholder={t("securityHub.confirmPasswordPlaceholder")}
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
              />
            </div>

            {hasCredentialPassword ? (
              <p className="text-xs text-[var(--text-secondary)]">
                {t("securityHub.changePasswordRevokesHint")}
              </p>
            ) : null}

            <div>
              <Button type="submit" disabled={isSavingPassword}>
                {isSavingPassword ? (
                  <Loader2
                    className="h-4 w-4 animate-spin"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                ) : (
                  <KeyRound className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                )}
                <span>
                  {hasCredentialPassword
                    ? isSavingPassword
                      ? t("securityHub.changingPassword")
                      : t("securityHub.changePasswordButton")
                    : isSavingPassword
                      ? t("securityHub.settingLocalPassword")
                      : t("securityHub.setLocalPasswordButton")}
                </span>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Card 3: Email Address (2-Step Flow) */}
      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex flex-col gap-1">
            <CardTitle className="flex items-center gap-2 text-lg">
              <Mail
                className="h-5 w-5 text-[var(--accent-sky)]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{t("securityHub.emailTitle")}</span>
            </CardTitle>
            <CardDescription>{t("securityHub.emailDescription")}</CardDescription>
          </div>
          <Badge
            variant={overview.emailVerified ? "success" : "warning"}
            className="shrink-0 whitespace-nowrap"
          >
            {overview.emailVerified
              ? t("securityHub.emailVerifiedBadge")
              : t("securityHub.emailUnverifiedBadge")}
          </Badge>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          {emailChangeStatus === "step" ? (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-[var(--accent-sky)]/30 bg-[var(--accent-sky-soft)] p-3.5 text-sm text-[var(--accent-sky-text)]"
            >
              <Mail
                className="mt-0.5 h-4 w-4 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{t("securityHub.emailChangeStepBanner")}</span>
            </div>
          ) : null}

          {emailChangeStatus === "completed" ? (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-[var(--status-success)]/30 bg-[var(--status-success-soft)] p-3.5 text-sm text-[var(--status-success-text)]"
            >
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{t("securityHub.emailChangeCompletedBanner")}</span>
            </div>
          ) : null}

          {emailRequestedNotice ? (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-[var(--status-success)]/30 bg-[var(--status-success-soft)] p-3.5 text-sm text-[var(--status-success-text)]"
            >
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{t("securityHub.changeEmailRequestedSuccess")}</span>
            </div>
          ) : null}

          <div className="flex flex-col gap-1 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 px-3.5 py-2.5">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              {t("securityHub.currentEmailLabel")}
            </span>
            <span className="font-mono text-sm font-semibold text-[var(--text-primary)]">
              {overview.email}
            </span>
          </div>

          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            {t("securityHub.emailTwoStepNotice")}
          </p>

          {emailError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] px-3 py-2.5 text-sm text-[var(--status-danger-text)]"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{emailError}</span>
            </div>
          ) : null}

          <form
            onSubmit={handleRequestEmailChange}
            noValidate
            className="flex max-w-md flex-col gap-3"
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={newEmailId}>{t("securityHub.newEmailLabel")}</Label>
              <Input
                id={newEmailId}
                name="newEmail"
                type="email"
                autoComplete="email"
                required
                aria-invalid={emailError ? "true" : undefined}
                placeholder={t("securityHub.newEmailPlaceholder")}
                value={newEmail}
                onChange={(event) => setNewEmail(event.target.value)}
              />
            </div>
            <div>
              <Button type="submit" variant="outline" disabled={isRequestingEmail}>
                {isRequestingEmail ? (
                  <Loader2
                    className="h-4 w-4 animate-spin"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                ) : (
                  <Mail className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                )}
                <span>
                  {isRequestingEmail
                    ? t("securityHub.changingEmail")
                    : t("securityHub.changeEmailButton")}
                </span>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Card 4: 2FA & Backup Codes */}
      <section aria-label={t("securityHub.twoFactorSectionTitle")} className="flex flex-col gap-4">
        <TwoFactorSetupCard
          initialEnabled={overview.twoFactorEnabled}
          userEmail={overview.email}
          enforce2fa={enforce2fa}
          hasCredentialPassword={hasCredentialPassword}
        />

        {overview.twoFactorEnabled ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck
                  className="h-5 w-5 text-[var(--accent-primary)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>{t("securityHub.backupCodesRegenTitle")}</span>
              </CardTitle>
              <CardDescription>{t("securityHub.backupCodesRegenDescription")}</CardDescription>
            </CardHeader>

            <CardContent className="flex flex-col gap-4">
              <div className="flex items-start gap-2.5 rounded-xl border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] p-3.5 text-xs text-[var(--status-warning-text)]">
                <ShieldAlert
                  className="mt-0.5 h-4 w-4 shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>{t("securityHub.backupCodesRegenWarning")}</span>
              </div>

              {backupError ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] px-3 py-2.5 text-sm text-[var(--status-danger-text)]"
                >
                  <AlertCircle
                    className="mt-0.5 h-4 w-4 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>{backupError}</span>
                </div>
              ) : null}

              {freshBackupCodes && freshBackupCodes.length > 0 ? (
                <div className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      {t("securityHub.backupCodesNewTitle")}
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleCopyFreshCodes(freshBackupCodes)}
                    >
                      {copiedFreshCodes ? (
                        <Check
                          className="h-3.5 w-3.5 text-[var(--status-success)]"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      ) : (
                        <Copy className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      )}
                      <span>
                        {copiedFreshCodes
                          ? t("securityHub.backupCodesCopied")
                          : t("securityHub.backupCodesCopyAll")}
                      </span>
                    </Button>
                  </div>

                  <ul
                    data-testid="regenerated-backup-codes"
                    className="grid grid-cols-2 gap-1.5 sm:grid-cols-3"
                  >
                    {freshBackupCodes.map((code) => (
                      <li
                        key={code}
                        className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono text-xs text-[var(--text-primary)] tabular-nums"
                      >
                        {code}
                      </li>
                    ))}
                  </ul>

                  <div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setFreshBackupCodes(null)}
                    >
                      {t("securityHub.backupCodesSavedAck")}
                    </Button>
                  </div>
                </div>
              ) : null}

              <Separator />

              <form
                onSubmit={handleRegenerateBackupCodes}
                noValidate
                className="flex max-w-md flex-col gap-3"
              >
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={backupPasswordId}>
                    {t("securityHub.backupCodesPasswordLabel")}
                  </Label>
                  <Input
                    id={backupPasswordId}
                    name="backupPassword"
                    type="password"
                    autoComplete="current-password"
                    required
                    aria-invalid={backupError ? "true" : undefined}
                    placeholder={t("securityHub.backupCodesPasswordPlaceholder")}
                    value={backupPassword}
                    onChange={(event) => setBackupPassword(event.target.value)}
                  />
                </div>
                <div>
                  <Button type="submit" variant="outline" disabled={isRegeneratingCodes}>
                    {isRegeneratingCodes ? (
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    ) : (
                      <RefreshCw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    )}
                    <span>
                      {isRegeneratingCodes
                        ? t("securityHub.regeneratingBackupCodes")
                        : t("securityHub.backupCodesRegenButton")}
                    </span>
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        ) : null}
      </section>
    </div>
  );
}
