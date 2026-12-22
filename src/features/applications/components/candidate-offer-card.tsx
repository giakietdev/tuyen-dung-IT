"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  FileCheck2,
  Calendar,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  AlertTriangle,
  Loader2,
  Gift,
} from "lucide-react";
import { useT } from "@/components/i18n/locale-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  respondToOfferAction,
  type RespondToOfferActionResult,
} from "@/features/ats/offers/actions";
import {
  formatVietnamDateLabel,
  formatVietnamDateTimeLabel,
  OFFER_NOTE_MAX_LENGTH,
  type OfferDto,
  type RespondToOfferInput,
} from "@/features/ats/offers/schemas";
import type { Translator } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface CandidateOfferCardProps {
  offers: OfferDto[];
  onRespond?: (input: RespondToOfferInput) => Promise<RespondToOfferActionResult>;
  onLifecycleChange?: (nextState: "hired" | "offer_declined") => void;
  nowMs?: number;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const EXPIRING_SOON_THRESHOLD_MS = 48 * HOUR_MS;

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function getOfferStatusBadgeVariant(
  status: OfferDto["status"],
): "default" | "success" | "warning" | "danger" | "secondary" {
  switch (status) {
    case "pending":
      return "default";
    case "accepted":
      return "success";
    case "declined":
    case "withdrawn":
    case "expired":
      return "danger";
    default:
      return "secondary";
  }
}

function formatOfferCountdown(
  expiresAt: Date | string,
  nowMs: number,
  t: Translator,
): { label: string; isExpiringSoon: boolean; isExpired: boolean } {
  const diffMs = toDate(expiresAt).getTime() - nowMs;
  if (diffMs <= 0) {
    return {
      label: t("candidateUi.applications.offerExpiredLabel"),
      isExpiringSoon: false,
      isExpired: true,
    };
  }
  const days = Math.floor(diffMs / DAY_MS);
  const hours = Math.floor((diffMs % DAY_MS) / HOUR_MS);
  const minutes = Math.max(1, Math.floor((diffMs % HOUR_MS) / 60_000));
  const isExpiringSoon = diffMs < EXPIRING_SOON_THRESHOLD_MS;

  if (days >= 1) {
    return {
      label: t("candidateUi.applications.countdownDaysHours", { days, hours }),
      isExpiringSoon,
      isExpired: false,
    };
  }
  if (hours >= 1) {
    return {
      label: t("candidateUi.applications.countdownHoursMinutes", { hours, minutes }),
      isExpiringSoon,
      isExpired: false,
    };
  }
  return {
    label: t("candidateUi.applications.countdownMinutes", { minutes }),
    isExpiringSoon,
    isExpired: false,
  };
}

export function CandidateOfferCard({
  offers: initialOffers,
  onRespond,
  onLifecycleChange,
  nowMs,
}: CandidateOfferCardProps) {
  const t = useT();
  const router = useRouter();
  const [offers, setOffers] = React.useState<OfferDto[]>(initialOffers);
  const [dialogMode, setDialogMode] = React.useState<"accept" | "decline" | null>(null);
  const [activeOfferId, setActiveOfferId] = React.useState<string | null>(null);
  const [responseNote, setResponseNote] = React.useState("");
  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [isPending, startTransition] = React.useTransition();
  const [clientNowMs, setClientNowMs] = React.useState<number>(() => nowMs ?? Date.now());

  const [prevInitialOffers, setPrevInitialOffers] = React.useState(initialOffers);
  if (prevInitialOffers !== initialOffers) {
    setPrevInitialOffers(initialOffers);
    setOffers(initialOffers);
  }

  React.useEffect(() => {
    if (nowMs !== undefined) {
      return;
    }
    const timer = setInterval(() => {
      setClientNowMs(Date.now());
    }, 60_000);
    return () => clearInterval(timer);
  }, [nowMs]);

  const effectiveNowMs = nowMs ?? clientNowMs;
  const primaryOffer = offers.find((item) => item.status === "pending") ?? offers[0];
  if (!primaryOffer) {
    return null;
  }
  const historicalOffers = offers.filter((item) => item.id !== primaryOffer.id);

  const countdown = formatOfferCountdown(primaryOffer.expiresAt, effectiveNowMs, t);
  const canRespond = primaryOffer.status === "pending" && !countdown.isExpired;

  function openDialog(offerId: string, mode: "accept" | "decline") {
    setActiveOfferId(offerId);
    setDialogMode(mode);
    setResponseNote("");
    setFeedback(null);
  }

  function handleConfirmDecision() {
    if (!dialogMode || !activeOfferId) {
      return;
    }
    const decision = dialogMode;
    const targetOfferId = activeOfferId;
    setFeedback(null);

    startTransition(async () => {
      const runner = onRespond ?? respondToOfferAction;
      const result = await runner({
        offerId: targetOfferId,
        decision,
        note: responseNote.trim() || null,
      });

      if (!result.ok) {
        setFeedback({ type: "error", text: result.error });
        setDialogMode(null);
        router.refresh();
        return;
      }

      setOffers((prev) =>
        prev.map((item) =>
          item.id === result.data.offerId
            ? {
                ...item,
                status: result.data.status,
                respondedAt: result.data.respondedAt,
                candidateResponseNote: responseNote.trim() || null,
              }
            : item,
        ),
      );
      setDialogMode(null);
      setResponseNote("");
      onLifecycleChange?.(result.data.lifecycleState);
      setFeedback({
        type: "success",
        text:
          decision === "accept"
            ? t("candidateUi.applications.offerAcceptedSuccess")
            : t("candidateUi.applications.offerDeclinedSuccess"),
      });
      router.refresh();
    });
  }

  return (
    <section aria-label={t("offer.title")} className="flex flex-col gap-3">
      <Card
        className={cn(
          "border-2 bg-[var(--bg-surface)]",
          primaryOffer.status === "pending"
            ? countdown.isExpiringSoon
              ? "border-[#D97706]/60"
              : "border-[var(--accent-primary)]/40"
            : primaryOffer.status === "accepted"
              ? "border-[var(--status-success)]/40"
              : "border-[var(--border-default)]",
        )}
      >
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-primary)]">
                  <FileCheck2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("offer.title")}</span>
                </span>
                <Badge variant={getOfferStatusBadgeVariant(primaryOffer.status)}>
                  {t(`offer.statuses.${primaryOffer.status}`)}
                </Badge>
                {primaryOffer.status === "pending" && countdown.isExpiringSoon ? (
                  <Badge
                    variant="warning"
                    data-testid="offer-expiring-soon-badge"
                    className="border-[#D97706]/40 bg-[#FFFBEB] text-[#D97706]"
                  >
                    <AlertTriangle className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
                    <span>{t("offer.expiringSoonBadge")}</span>
                  </Badge>
                ) : null}
              </div>
              <CardTitle className="font-display text-2xl font-bold tracking-[-0.01em] tabular-nums text-[var(--status-success-text)]">
                {primaryOffer.salarySummary}
              </CardTitle>
            </div>

            <div
              className={cn(
                "rounded-lg border px-3.5 py-2 text-left sm:text-right",
                primaryOffer.status === "pending" && countdown.isExpiringSoon
                  ? "border-[#D97706]/40 bg-[#FFFBEB]"
                  : "border-[var(--border-default)] bg-[var(--bg-subtle)]",
              )}
            >
              <p className="text-[11px] text-[var(--text-muted)]">
                {t("offer.expiresInLabel", {
                  date: formatVietnamDateTimeLabel(toDate(primaryOffer.expiresAt)),
                })}
              </p>
              {primaryOffer.status === "pending" ? (
                <p
                  data-testid="offer-countdown"
                  className={cn(
                    "mt-0.5 inline-flex items-center gap-1 text-xs font-semibold tabular-nums",
                    countdown.isExpiringSoon
                      ? "text-[#D97706]"
                      : "text-[var(--text-primary)]",
                  )}
                >
                  <Clock className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>{countdown.label}</span>
                </p>
              ) : primaryOffer.respondedAt ? (
                <p className="mt-0.5 text-xs tabular-nums text-[var(--text-secondary)]">
                  {t("candidateUi.applications.offerRespondedAt", {
                    time: formatVietnamDateTimeLabel(toDate(primaryOffer.respondedAt)),
                  })}
                </p>
              ) : null}
            </div>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          {feedback ? (
            <div
              role={feedback.type === "error" ? "alert" : "status"}
              aria-live="polite"
              className={cn(
                "flex items-start gap-2 rounded-lg border p-3 text-xs",
                feedback.type === "success"
                  ? "border-[var(--status-success)]/30 bg-[var(--status-success-soft)] text-[var(--status-success-text)]"
                  : "border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] text-[var(--status-danger-text)]",
              )}
            >
              {feedback.type === "success" ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              )}
              <span>{feedback.text}</span>
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            {primaryOffer.startDate ? (
              <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3">
                <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]">
                  <Calendar className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("offer.startDateLabel")}</span>
                </p>
                <p className="mt-1 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                  {formatVietnamDateLabel(toDate(primaryOffer.startDate))}
                </p>
              </div>
            ) : null}

            {primaryOffer.benefitsSummaryPlain ? (
              <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 sm:col-span-2">
                <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]">
                  <Gift className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("offer.benefitsLabel")}</span>
                </p>
                <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-secondary)]">
                  {primaryOffer.benefitsSummaryPlain}
                </p>
              </div>
            ) : null}
          </div>

          {primaryOffer.notesPlain ? (
            <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3">
              <p className="text-xs font-medium text-[var(--text-muted)]">
                {t("offer.notesLabel")}
              </p>
              <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-secondary)]">
                {primaryOffer.notesPlain}
              </p>
            </div>
          ) : null}

          {primaryOffer.candidateResponseNote ? (
            <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3">
              <p className="text-xs font-medium text-[var(--text-muted)]">
                {t("candidateUi.applications.yourResponseLabel")}
              </p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-[var(--text-primary)]">
                {primaryOffer.candidateResponseNote}
              </p>
            </div>
          ) : null}

          {canRespond ? (
            <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[var(--border-default)] pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => openDialog(primaryOffer.id, "decline")}
                disabled={isPending}
                className="min-h-[40px] border-[var(--status-danger)]/30 text-[var(--status-danger-text)] hover:bg-[var(--status-danger-soft)]"
              >
                <XCircle className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("offer.declineOfferAction")}</span>
              </Button>
              <Button
                type="button"
                onClick={() => openDialog(primaryOffer.id, "accept")}
                disabled={isPending}
                className="min-h-[40px] bg-[var(--status-success)] text-white hover:bg-[#047857]"
              >
                <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("offer.acceptOfferAction")}</span>
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {historicalOffers.length > 0 ? (
        <div className="flex flex-col gap-2">
          {historicalOffers.map((item) => (
            <div
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-2.5 text-xs"
            >
              <div className="flex items-center gap-2">
                <Badge variant={getOfferStatusBadgeVariant(item.status)}>
                  {t(`offer.statuses.${item.status}`)}
                </Badge>
                <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                  {item.salarySummary}
                </span>
              </div>
              <span className="tabular-nums text-[var(--text-muted)]">
                {formatVietnamDateTimeLabel(toDate(item.createdAt))}
              </span>
            </div>
          ))}
        </div>
      ) : null}

      {/* Accept / Decline Confirmation Dialog */}
      <Dialog
        open={dialogMode !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDialogMode(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {dialogMode === "accept"
                ? t("offer.acceptOfferAction")
                : t("offer.declineOfferAction")}
            </DialogTitle>
            <DialogDescription>
              {dialogMode === "accept"
                ? t("offer.acceptConfirmNote")
                : t("offer.declineConfirmNote")}
            </DialogDescription>
          </DialogHeader>

          <div className="mt-4 flex flex-col gap-1.5">
            <label
              htmlFor="offer-response-note"
              className="text-xs font-medium text-[var(--text-primary)]"
            >
              {t("candidateUi.applications.offerMessageToEmployerLabel")}
            </label>
            <textarea
              id="offer-response-note"
              rows={3}
              maxLength={OFFER_NOTE_MAX_LENGTH}
              value={responseNote}
              onChange={(event) => setResponseNote(event.target.value)}
              placeholder={t("offer.responseNotePlaceholder")}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20"
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDialogMode(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant={dialogMode === "decline" ? "destructive" : "default"}
              onClick={handleConfirmDecision}
              disabled={isPending}
              className={
                dialogMode === "accept"
                  ? "bg-[var(--status-success)] text-white hover:bg-[#047857]"
                  : undefined
              }
            >
              {isPending ? (
                <Loader2
                  className="h-4 w-4 animate-spin motion-reduce:animate-none"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              ) : null}
              <span>
                {dialogMode === "accept"
                  ? t("offer.acceptOfferAction")
                  : t("offer.declineOfferAction")}
              </span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
