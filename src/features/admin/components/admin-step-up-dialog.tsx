"use client";

import * as React from "react";
import { AlertCircle, Loader2, ShieldCheck } from "lucide-react";
import { useT } from "@/components/i18n/locale-provider";
import { Button } from "@/components/ui/button";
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
import { verifyAdminStepUpAction } from "@/features/admin/step-up-actions";

export interface AdminStepUpDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actionLabel?: string;
  onVerified: () => void | Promise<void>;
}

function mapStepUpErrorMessage(
  code: string,
  fallbackMessage: string,
  t: ReturnType<typeof useT>
): string {
  switch (code) {
    case "INVALID_TOTP_FORMAT":
      return t("adminStepUp.errors.invalidFormat");
    case "INVALID_TOTP_CODE":
      return t("adminStepUp.errors.invalidCode");
    case "TOTP_REPLAYED":
      return t("adminStepUp.errors.replayed");
    case "RATE_LIMITED":
      return t("adminStepUp.errors.rateLimited");
    case "STEP_UP_UNAVAILABLE":
      return t("adminStepUp.errors.unavailable");
    default:
      return fallbackMessage || t("adminStepUp.errors.generic");
  }
}

export function AdminStepUpDialog({
  open,
  onOpenChange,
  actionLabel,
  onVerified,
}: AdminStepUpDialogProps) {
  const t = useT();
  const [code, setCode] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  function handleOpenChange(nextOpen: boolean) {
    if (submitting) {
      return;
    }
    if (!nextOpen) {
      setCode("");
      setError(null);
    }
    onOpenChange(nextOpen);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = code.replace(/\D/g, "").slice(0, 6);
    if (cleaned.length !== 6) {
      setError(t("adminStepUp.errors.invalidFormat"));
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const result = await verifyAdminStepUpAction({ code: cleaned });
      if (!result.ok) {
        setError(mapStepUpErrorMessage(result.code, result.error, t));
        return;
      }

      setCode("");
      setError(null);
      try {
        await onVerified();
      } finally {
        onOpenChange(false);
      }
    } catch {
      setError(t("adminStepUp.errors.generic"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md" showCloseButton={!submitting}>
        <DialogHeader>
          <div className="mb-1 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[var(--accent-sky-text)]">
            <ShieldCheck className="h-5 w-5" strokeWidth={1.85} aria-hidden="true" />
          </div>
          <DialogTitle>{t("adminStepUp.dialogTitle")}</DialogTitle>
          <DialogDescription>
            {actionLabel
              ? t("adminStepUp.dialogDescriptionWithAction", { action: actionLabel })
              : t("adminStepUp.dialogDescription")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="admin-step-up-totp-code">{t("adminStepUp.codeLabel")}</Label>
            <Input
              id="admin-step-up-totp-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              autoFocus
              disabled={submitting}
              aria-invalid={error ? "true" : undefined}
              placeholder={t("adminStepUp.codePlaceholder")}
              value={code}
              onChange={(event) => {
                const digitsOnly = event.target.value.replace(/\D/g, "").slice(0, 6);
                setCode(digitsOnly);
                if (error) {
                  setError(null);
                }
              }}
              className="h-12 text-center font-mono text-lg font-semibold tracking-[0.28em] tabular-nums"
            />
            <p className="text-xs text-[var(--text-muted)]">{t("adminStepUp.windowHint")}</p>
          </div>

          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2.5 text-sm text-[#b91c1c]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
            >
              {t("adminStepUp.cancelAction")}
            </Button>
            <Button type="submit" disabled={submitting || code.length !== 6}>
              {submitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                  {t("adminStepUp.verifyingAction")}
                </>
              ) : (
                t("adminStepUp.verifyAction")
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
