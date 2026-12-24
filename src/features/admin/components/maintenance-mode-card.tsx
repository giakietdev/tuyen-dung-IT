"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Lock,
  Power,
  Wrench,
} from "lucide-react";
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
import { AdminStepUpDialog } from "@/features/admin/components/admin-step-up-dialog";
import { updateMaintenanceModeAction } from "@/features/admin/maintenance-actions";
import type { UpdateMaintenanceModeInput } from "@/features/admin/maintenance-service";
import type { MaintenanceModeState } from "@/lib/maintenance";
import { cn } from "@/lib/utils";

export interface MaintenanceModeCardProps {
  initialState: MaintenanceModeState;
  isSuperAdmin: boolean;
}

function isoToLocalDatetimeInput(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function localDatetimeInputToIso(localValue: string): string | null {
  const trimmed = localValue.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

export function MaintenanceModeCard({
  initialState,
  isSuperAdmin,
}: MaintenanceModeCardProps) {
  const t = useT();
  const router = useRouter();

  const [liveState, setLiveState] = React.useState<MaintenanceModeState>(initialState);
  const [enabled, setEnabled] = React.useState<boolean>(initialState.enabled);
  const [messageVi, setMessageVi] = React.useState<string>(initialState.messageVi ?? "");
  const [messageEn, setMessageEn] = React.useState<string>(initialState.messageEn ?? "");
  const [estimatedEndLocal, setEstimatedEndLocal] = React.useState<string>(
    isoToLocalDatetimeInput(initialState.estimatedEndAt)
  );
  const [retryAfterSeconds, setRetryAfterSeconds] = React.useState<string>(
    String(initialState.retryAfterSeconds)
  );
  const [confirmEnable, setConfirmEnable] = React.useState<boolean>(false);

  const [submitting, setSubmitting] = React.useState<boolean>(false);
  const [error, setError] = React.useState<string | null>(null);
  const [successMessage, setSuccessMessage] = React.useState<string | null>(null);
  const [stepUpOpen, setStepUpOpen] = React.useState<boolean>(false);
  const pendingPayloadRef = React.useRef<UpdateMaintenanceModeInput | null>(null);

  const needsEnableConfirmation = enabled && !liveState.enabled;

  async function submitPayload(payload: UpdateMaintenanceModeInput) {
    setSubmitting(true);
    setError(null);
    setSuccessMessage(null);

    try {
      const result = await updateMaintenanceModeAction(payload);
      if (!result.ok) {
        if (result.code === "ADMIN_STEP_UP_REQUIRED") {
          pendingPayloadRef.current = payload;
          setStepUpOpen(true);
          return;
        }
        setError(result.error || t("adminSettings.maintenanceUpdatedError"));
        return;
      }

      pendingPayloadRef.current = null;
      setLiveState(result.state);
      setEnabled(result.state.enabled);
      setMessageVi(result.state.messageVi ?? "");
      setMessageEn(result.state.messageEn ?? "");
      setEstimatedEndLocal(isoToLocalDatetimeInput(result.state.estimatedEndAt));
      setRetryAfterSeconds(String(result.state.retryAfterSeconds));
      setConfirmEnable(false);
      setSuccessMessage(t("adminSettings.maintenanceUpdatedSuccess"));
      router.refresh();
    } catch {
      setError(t("adminSettings.maintenanceUpdatedError"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleFormSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isSuperAdmin || submitting) {
      return;
    }
    if (needsEnableConfirmation && !confirmEnable) {
      return;
    }

    const payload: UpdateMaintenanceModeInput = {
      enabled,
      messageVi: messageVi.trim() || null,
      messageEn: messageEn.trim() || null,
      estimatedEndAt: localDatetimeInputToIso(estimatedEndLocal),
      retryAfterSeconds: Number(retryAfterSeconds) || 300,
    };

    await submitPayload(payload);
  }

  async function handleStepUpVerified() {
    const pending = pendingPayloadRef.current;
    if (!pending) return;
    await submitPayload(pending);
  }

  return (
    <>
      <Card className="border-[var(--border-default)] bg-[var(--bg-surface)]">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-base font-bold text-[var(--text-primary)]">
              <Wrench
                className="h-4 w-4 shrink-0 text-[var(--accent-coral)]"
                strokeWidth={1.85}
                aria-hidden="true"
              />
              <span>{t("adminSettings.maintenanceSectionTitle")}</span>
            </CardTitle>
            <CardDescription>{t("adminSettings.maintenanceSectionDesc")}</CardDescription>
          </div>

          <Badge
            variant={liveState.enabled ? "coral" : "success"}
            className="w-fit shrink-0 font-semibold"
          >
            <span
              className={cn(
                "mr-1.5 inline-block h-2 w-2 rounded-full",
                liveState.enabled ? "bg-[var(--accent-coral)]" : "bg-[var(--accent-primary)]"
              )}
              aria-hidden="true"
            />
            {liveState.enabled
              ? t("adminSettings.maintenanceStatusOn")
              : t("adminSettings.maintenanceStatusOff")}
          </Badge>
        </CardHeader>

        <CardContent>
          {!isSuperAdmin ? (
            <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-[#bae6fd] bg-[var(--accent-sky-soft)] px-3.5 py-3 text-sm text-[var(--accent-sky-text)]">
              <Lock className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.85} aria-hidden="true" />
              <span>{t("adminSettings.maintenanceSuperadminOnly")}</span>
            </div>
          ) : null}

          <form onSubmit={handleFormSubmit} className="space-y-5">
            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                type="button"
                variant={enabled ? "outline" : "default"}
                size="sm"
                disabled={!isSuperAdmin || submitting}
                onClick={() => {
                  setEnabled(false);
                  setConfirmEnable(false);
                  setError(null);
                }}
              >
                <Power className="mr-1.5 h-3.5 w-3.5" strokeWidth={1.85} aria-hidden="true" />
                {t("adminSettings.maintenanceDisableAction")}
              </Button>
              <Button
                type="button"
                variant={enabled ? "destructive" : "outline"}
                size="sm"
                disabled={!isSuperAdmin || submitting}
                onClick={() => {
                  setEnabled(true);
                  setError(null);
                }}
              >
                <AlertTriangle
                  className="mr-1.5 h-3.5 w-3.5"
                  strokeWidth={1.85}
                  aria-hidden="true"
                />
                {t("adminSettings.maintenanceEnableAction")}
              </Button>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="maintenance-message-vi">
                  {t("adminSettings.maintenanceMessageViLabel")}
                </Label>
                <textarea
                  id="maintenance-message-vi"
                  rows={3}
                  maxLength={500}
                  disabled={!isSuperAdmin || submitting}
                  value={messageVi}
                  onChange={(event) => setMessageVi(event.target.value)}
                  placeholder={t("adminSettings.maintenanceMessageViPlaceholder")}
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:border-[var(--accent-sky)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-sky)]/20 disabled:cursor-not-allowed disabled:opacity-60"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="maintenance-message-en">
                  {t("adminSettings.maintenanceMessageEnLabel")}
                </Label>
                <textarea
                  id="maintenance-message-en"
                  rows={3}
                  maxLength={500}
                  disabled={!isSuperAdmin || submitting}
                  value={messageEn}
                  onChange={(event) => setMessageEn(event.target.value)}
                  placeholder={t("adminSettings.maintenanceMessageEnPlaceholder")}
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:border-[var(--accent-sky)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-sky)]/20 disabled:cursor-not-allowed disabled:opacity-60"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="maintenance-estimated-end">
                  {t("adminSettings.maintenanceEstimatedEndLabel")}
                </Label>
                <Input
                  id="maintenance-estimated-end"
                  type="datetime-local"
                  disabled={!isSuperAdmin || submitting}
                  value={estimatedEndLocal}
                  onChange={(event) => setEstimatedEndLocal(event.target.value)}
                  className="tabular-nums"
                />
                <p className="text-xs text-[var(--text-muted)]">
                  {t("adminSettings.maintenanceEstimatedEndHint")}
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="maintenance-retry-after">
                  {t("adminSettings.maintenanceRetryAfterLabel")}
                </Label>
                <Input
                  id="maintenance-retry-after"
                  type="number"
                  min={30}
                  max={86400}
                  step={30}
                  disabled={!isSuperAdmin || submitting}
                  value={retryAfterSeconds}
                  onChange={(event) => setRetryAfterSeconds(event.target.value)}
                  className="font-mono tabular-nums"
                />
              </div>
            </div>

            {isSuperAdmin && needsEnableConfirmation ? (
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#fed7aa] bg-[var(--accent-coral-soft)] px-3.5 py-3 text-sm text-[var(--accent-coral-text)]">
                <input
                  type="checkbox"
                  checked={confirmEnable}
                  disabled={submitting}
                  onChange={(event) => setConfirmEnable(event.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent-coral)]"
                />
                <span>{t("adminSettings.maintenanceConfirmEnable")}</span>
              </label>
            ) : null}

            {error ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3.5 py-2.5 text-sm text-[#b91c1c]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            ) : null}

            {successMessage ? (
              <div
                role="status"
                className="flex items-start gap-2 rounded-lg border border-[#a7f3d0] bg-[var(--accent-primary-soft)] px-3.5 py-2.5 text-sm text-[var(--status-success-text)]"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{successMessage}</span>
              </div>
            ) : null}

            {isSuperAdmin ? (
              <div className="flex items-center justify-end">
                <Button
                  type="submit"
                  variant={enabled ? "destructive" : "default"}
                  disabled={submitting || (needsEnableConfirmation && !confirmEnable)}
                >
                  {submitting ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                      {t("adminSettings.maintenanceSaving")}
                    </>
                  ) : (
                    t("adminSettings.maintenanceSaveAction")
                  )}
                </Button>
              </div>
            ) : null}
          </form>
        </CardContent>
      </Card>

      <AdminStepUpDialog
        open={stepUpOpen}
        onOpenChange={(open) => {
          setStepUpOpen(open);
          if (!open) {
            pendingPayloadRef.current = null;
          }
        }}
        actionLabel={t("adminStepUp.actions.toggleMaintenance")}
        onVerified={handleStepUpVerified}
      />
    </>
  );
}
