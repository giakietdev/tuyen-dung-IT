"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  Download,
  Loader2,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useT } from "@/components/i18n/locale-provider";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import {
  deleteCandidateAccountAction,
  updateAiCvConsentAction,
} from "@/features/candidate/privacy/account-actions";

const DELETE_CONFIRMATION_PHRASE = "XOA TAI KHOAN";

export interface PdplAccountControlsProps {
  initialAiConsent?: {
    granted: boolean;
    updatedAt?: Date | string | null;
    policyVersion?: string | null;
  };
}

export function PdplAccountControls({ initialAiConsent }: PdplAccountControlsProps = {}) {
  const t = useT();
  const router = useRouter();
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [confirmationPhrase, setConfirmationPhrase] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [aiConsentGranted, setAiConsentGranted] = React.useState(
    Boolean(initialAiConsent?.granted)
  );
  const [aiConsentPending, setAiConsentPending] = React.useState(false);
  const [aiConsentError, setAiConsentError] = React.useState<string | null>(null);

  const isPhraseExactMatch = confirmationPhrase.trim() === DELETE_CONFIRMATION_PHRASE;

  async function handleToggleAiConsent() {
    if (aiConsentPending) return;
    setAiConsentPending(true);
    setAiConsentError(null);
    const nextGranted = !aiConsentGranted;

    try {
      const result = await updateAiCvConsentAction({ granted: nextGranted });
      if (!result.ok) {
        setAiConsentError(result.error);
        return;
      }
      setAiConsentGranted(result.data.granted);
      router.refresh();
    } catch {
      setAiConsentError(t("candidateUi.privacy.aiConsentUpdateError"));
    } finally {
      setAiConsentPending(false);
    }
  }

  function handleOpenDialog() {
    setConfirmationPhrase("");
    setErrorMessage(null);
    setDialogOpen(true);
  }

  async function handleConfirmDelete(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isPhraseExactMatch) {
      setErrorMessage(t("privacyOps.deleteConfirmPhraseHint"));
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    try {
      const result = await deleteCandidateAccountAction({
        confirmationPhrase: confirmationPhrase.trim(),
      });

      if (!result.ok) {
        setErrorMessage(
          result.code === "SOLE_ORG_OWNER"
            ? t("privacyOps.deleteSoleOwnerError")
            : result.error
        );
        return;
      }

      setDialogOpen(false);
      router.push("/");
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      aria-labelledby="pdpl-account-controls-heading"
      className="flex flex-col gap-4 border-t border-[var(--border-default)] pt-6"
    >
      <div className="flex flex-col gap-1">
        <h2
          id="pdpl-account-controls-heading"
          className="inline-flex items-center gap-2 text-lg font-semibold tracking-[-0.015em] text-[var(--text-primary)]"
        >
          <ShieldCheck
            className="h-5 w-5 text-[var(--accent-primary)]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>{t("privacyOps.sectionTitle")}</span>
        </h2>
        <p className="text-sm text-[var(--text-secondary)]">
          {t("privacyOps.sectionSubtitle")}
        </p>
      </div>

      <Card data-testid="pdpl-ai-consent-card">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">{t("privacyOps.aiConsentTitle")}</CardTitle>
            <Badge
              data-testid="pdpl-ai-consent-badge"
              variant={aiConsentGranted ? "success" : "outline"}
            >
              {aiConsentGranted
                ? t("privacyOps.aiConsentGrantedBadge")
                : t("privacyOps.aiConsentRevokedBadge")}
            </Badge>
          </div>
          <CardDescription>{t("privacyOps.aiConsentDescription")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div>
            <Button
              type="button"
              variant={aiConsentGranted ? "outline" : "default"}
              size="sm"
              disabled={aiConsentPending}
              onClick={() => void handleToggleAiConsent()}
            >
              {aiConsentPending ? (
                <Loader2
                  className="h-4 w-4 motion-safe:animate-spin"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              ) : (
                <ShieldCheck className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              )}
              <span>
                {aiConsentGranted
                  ? t("privacyOps.aiConsentRevokeAction")
                  : t("privacyOps.aiConsentEnableAction")}
              </span>
            </Button>
          </div>

          {aiConsentError ? (
            <p
              role="alert"
              className="inline-flex items-start gap-1.5 text-xs font-medium text-[var(--status-danger)]"
            >
              <AlertCircle
                className="mt-0.5 h-3.5 w-3.5 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{aiConsentError}</span>
            </p>
          ) : null}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("privacyOps.exportTitle")}</CardTitle>
            <CardDescription>{t("privacyOps.exportDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <a
              href="/api/candidate/export-data"
              download="vnitjobs-personal-data.json"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <Download className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("privacyOps.exportAction")}</span>
            </a>
          </CardContent>
        </Card>

        <Card className="border-[var(--status-danger)]/25">
          <CardHeader>
            <CardTitle className="text-base text-[var(--status-danger-text)]">
              {t("privacyOps.deleteTitle")}
            </CardTitle>
            <CardDescription>{t("privacyOps.deleteDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={handleOpenDialog}
            >
              <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("privacyOps.deleteOpenDialogAction")}</span>
            </Button>
          </CardContent>
        </Card>
      </div>

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!submitting) {
            setDialogOpen(open);
          }
        }}
      >
        <DialogContent>
          <form onSubmit={handleConfirmDelete} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle className="inline-flex items-center gap-2 text-[var(--status-danger-text)]">
                <AlertTriangle className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("privacyOps.deleteDialogTitle")}</span>
              </DialogTitle>
              <DialogDescription>
                {t("privacyOps.deleteDescription")}
              </DialogDescription>
            </DialogHeader>

            <div className="rounded-lg border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] p-3.5 text-xs leading-relaxed text-[var(--status-danger-text)]">
              {t("candidateUi.privacy.deleteIrreversibleWarning")}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="pdpl-delete-confirm-input">
                {t("privacyOps.deleteConfirmPhraseHint")}
              </Label>
              <Input
                id="pdpl-delete-confirm-input"
                value={confirmationPhrase}
                onChange={(event) => {
                  setConfirmationPhrase(event.target.value);
                  setErrorMessage(null);
                }}
                placeholder={t("privacyOps.deleteConfirmPhrasePlaceholder")}
                autoComplete="off"
                className="font-mono"
                aria-invalid={errorMessage !== null}
              />
            </div>

            {errorMessage ? (
              <p
                role="alert"
                className="inline-flex items-start gap-1.5 text-xs font-medium text-[var(--status-danger)]"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{errorMessage}</span>
              </p>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                disabled={submitting}
                onClick={() => setDialogOpen(false)}
              >
                <span>{t("common.cancel")}</span>
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={!isPhraseExactMatch || submitting}
              >
                <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("privacyOps.deleteConfirmAction")}</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
