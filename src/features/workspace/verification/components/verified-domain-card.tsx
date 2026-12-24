"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Mail,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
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
import {
  confirmDomainVerificationOtpAction,
  requestDomainVerificationOtpAction,
} from "@/features/workspace/verification/actions";
import {
  extractEmailDomain,
  isFreeWebmailDomain,
} from "@/features/workspace/verification/schemas";
import { useT } from "@/components/i18n/locale-provider";

export interface VerifiedDomainCardProps {
  orgSlug: string;
  initialVerifiedDomains: readonly string[];
  initialWorkEmail?: string | null;
}

export function VerifiedDomainCard({
  orgSlug,
  initialVerifiedDomains,
  initialWorkEmail = "",
}: VerifiedDomainCardProps) {
  const t = useT();
  const router = useRouter();

  const [verifiedDomains, setVerifiedDomains] = React.useState<string[]>(() => [
    ...initialVerifiedDomains,
  ]);
  const [step, setStep] = React.useState<"request" | "confirm">("request");
  const [workEmail, setWorkEmail] = React.useState(initialWorkEmail ?? "");
  const [pendingDomain, setPendingDomain] = React.useState<string | null>(null);
  const [otp, setOtp] = React.useState("");

  const [isLoading, setIsLoading] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [successMessage, setSuccessMessage] = React.useState<string | null>(null);

  const validateClientEmail = (emailValue: string): string | null => {
    const trimmed = emailValue.trim().toLowerCase();
    if (!trimmed || !trimmed.includes("@")) {
      return t("wsFull.verifiedDomain.invalidEmailError");
    }
    const domain = extractEmailDomain(trimmed);
    if (!domain || !domain.includes(".")) {
      return t("wsFull.verifiedDomain.malformedEmailError");
    }
    if (isFreeWebmailDomain(domain)) {
      return t("verification.freeWebmailBlocked");
    }
    return null;
  };

  const handleRequestOtp = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const clientError = validateClientEmail(workEmail);
    if (clientError) {
      setErrorMessage(clientError);
      return;
    }

    setIsLoading(true);
    try {
      const result = await requestDomainVerificationOtpAction(orgSlug, {
        workEmail: workEmail.trim().toLowerCase(),
      });
      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }

      setPendingDomain(result.domain);
      setOtp("");
      setStep("confirm");
      setSuccessMessage(
        t("wsFull.verifiedDomain.otpSentSuccess", {
          email: workEmail.trim().toLowerCase(),
        })
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleConfirmOtp = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const trimmedOtp = otp.trim();
    if (!/^\d{6}$/.test(trimmedOtp)) {
      setErrorMessage(t("wsFull.verifiedDomain.otpLengthError"));
      return;
    }

    setIsLoading(true);
    try {
      const result = await confirmDomainVerificationOtpAction(orgSlug, {
        workEmail: workEmail.trim().toLowerCase(),
        otp: trimmedOtp,
      });

      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }

      setVerifiedDomains(result.verifiedEmailDomains);
      setStep("request");
      setOtp("");
      setPendingDomain(null);
      setSuccessMessage(t("wsFull.verifiedDomain.verifiedSuccess", { domain: result.domain }));
      router.refresh();
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetStep = () => {
    setStep("request");
    setOtp("");
    setErrorMessage(null);
    setSuccessMessage(null);
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <ShieldCheck
            className="h-5 w-5 text-[var(--accent-sky)]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <CardTitle>{t("verification.domainSectionTitle")}</CardTitle>
        </div>
        <CardDescription>{t("verification.domainSectionDescription")}</CardDescription>
      </CardHeader>

      <CardContent className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <p className="text-xs font-semibold text-[var(--text-secondary)]">
            {t("verification.verifiedDomainsList")}
          </p>
          {verifiedDomains.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              {verifiedDomains.map((domain) => (
                <Badge key={domain} variant="sky" className="gap-1.5 font-mono">
                  <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>@{domain}</span>
                </Badge>
              ))}
            </div>
          ) : (
            <p className="text-sm text-[var(--text-muted)]">
              {t("verification.noVerifiedDomains")}
            </p>
          )}
        </div>

        {errorMessage ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] p-3.5 text-sm text-[var(--status-danger-text)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        ) : null}

        {successMessage ? (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-xl border border-[var(--status-success)]/30 bg-[var(--status-success-soft)] p-3.5 text-sm text-[var(--status-success-text)]"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{successMessage}</span>
          </div>
        ) : null}

        {step === "request" ? (
          <form onSubmit={handleRequestOtp} className="flex flex-col gap-3 sm:flex-row sm:items-end" noValidate>
            <div className="flex flex-1 flex-col gap-1.5">
              <Label htmlFor="verified-domain-email">{t("verification.workEmailLabel")}</Label>
              <Input
                id="verified-domain-email"
                name="workEmail"
                type="email"
                required
                spellCheck={false}
                autoComplete="email"
                value={workEmail}
                onChange={(e) => {
                  setWorkEmail(e.target.value);
                  if (errorMessage) setErrorMessage(null);
                }}
                placeholder={t("verification.workEmailPlaceholder")}
                className="user-invalid:border-[var(--status-danger)]"
              />
            </div>

            <Button type="submit" disabled={isLoading}>
              <Mail className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>{isLoading ? t("wsFull.common.sending") : t("verification.sendOtp")}</span>
            </Button>
          </form>
        ) : (
          <form onSubmit={handleConfirmOtp} className="flex flex-col gap-4" noValidate>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-secondary)]">
              <span>
                {t("wsFull.verifiedDomain.verifyingDomainPrefix")}{" "}
                <strong className="font-mono text-[var(--text-primary)]">
                  @{pendingDomain ?? extractEmailDomain(workEmail)}
                </strong>{" "}
                {t("wsFull.verifiedDomain.verifyingVia")}{" "}
                <span className="font-mono">{workEmail.trim().toLowerCase()}</span>
              </span>
              <Button type="button" variant="ghost" size="sm" onClick={handleResetStep}>
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("wsFull.verifiedDomain.changeEmailButton")}</span>
              </Button>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="verified-domain-otp">{t("verification.otpLabel")}</Label>
                <Input
                  id="verified-domain-otp"
                  name="otp"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={otp}
                  onChange={(e) => {
                    setOtp(e.target.value.replace(/\D/g, "").slice(0, 6));
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder={t("verification.otpPlaceholder")}
                  className="font-mono tracking-widest tabular-nums"
                />
              </div>

              <Button type="submit" disabled={isLoading}>
                <KeyRound className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>{isLoading ? t("wsFull.common.verifying") : t("verification.verifyDomain")}</span>
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
