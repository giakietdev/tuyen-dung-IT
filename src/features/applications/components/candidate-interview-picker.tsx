"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Calendar,
  Clock,
  MapPin,
  Video,
  Users,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  ExternalLink,
  Download,
  RefreshCw,
  Loader2,
  Radio,
} from "lucide-react";
import { useI18n } from "@/components/i18n/locale-provider";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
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
  requestRescheduleInterviewRoundAction,
  selectInterviewSlotOptionAction,
  type SchedulingActionResult,
} from "@/features/ats/scheduling/actions";
import type {
  CandidateInterviewRoundItem,
  CandidateInterviewSlotOptionItem,
  RequestRescheduleInterviewRoundInput,
  RequestRescheduleInterviewRoundResult,
  SelectInterviewSlotOptionInput,
  SelectInterviewSlotOptionResult,
} from "@/features/ats/scheduling/schemas";
import { useRealtimeChannel } from "@/hooks/use-realtime-channel";
import type { Translator } from "@/lib/i18n";
import { buildGoogleCalendarUrl } from "@/lib/ics";
import { cn } from "@/lib/utils";

export interface CandidateInterviewPickerProps {
  rounds: CandidateInterviewRoundItem[];
  jobTitle?: string;
  organizationName?: string;
  onSelectSlot?: (
    input: SelectInterviewSlotOptionInput,
  ) => Promise<SchedulingActionResult<SelectInterviewSlotOptionResult>>;
  onRequestReschedule?: (
    input: RequestRescheduleInterviewRoundInput,
  ) => Promise<SchedulingActionResult<RequestRescheduleInterviewRoundResult>>;
  nowMs?: number;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function formatSlotRange(
  startAt: Date | string,
  endAt: Date | string,
  intlLocale: string,
): {
  dateLabel: string;
  timeRangeLabel: string;
} {
  const start = toDate(startAt);
  const end = toDate(endAt);
  const dateFormatter = new Intl.DateTimeFormat(intlLocale, {
    timeZone: "Asia/Ho_Chi_Minh",
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  const timeFormatter = new Intl.DateTimeFormat(intlLocale, {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return {
    dateLabel: dateFormatter.format(start),
    timeRangeLabel: `${timeFormatter.format(start)} – ${timeFormatter.format(end)} (GMT+7)`,
  };
}

function formatExpiryCountdown(
  expiresAt: Date | string,
  nowMs: number,
  t: Translator,
): { label: string; isUrgent: boolean; isExpired: boolean } {
  const diffMs = toDate(expiresAt).getTime() - nowMs;
  if (diffMs <= 0) {
    return {
      label: t("candidateUi.applications.interviewExpiredLabel"),
      isUrgent: true,
      isExpired: true,
    };
  }
  const days = Math.floor(diffMs / DAY_MS);
  const hours = Math.floor((diffMs % DAY_MS) / HOUR_MS);
  const minutes = Math.max(1, Math.floor((diffMs % HOUR_MS) / 60_000));

  if (days >= 1) {
    return {
      label: t("candidateUi.applications.countdownDaysHours", { days, hours }),
      isUrgent: diffMs < 24 * HOUR_MS,
      isExpired: false,
    };
  }
  if (hours >= 1) {
    return {
      label: t("candidateUi.applications.countdownHoursMinutes", { hours, minutes }),
      isUrgent: true,
      isExpired: false,
    };
  }
  return {
    label: t("candidateUi.applications.countdownMinutes", { minutes }),
    isUrgent: true,
    isExpired: false,
  };
}

function getRoundBadgeVariant(
  status: CandidateInterviewRoundItem["status"],
): "default" | "success" | "warning" | "danger" | "secondary" {
  switch (status) {
    case "awaiting_slot_pick":
      return "default";
    case "scheduled":
    case "completed":
      return "success";
    case "reschedule_requested":
      return "warning";
    case "cancelled":
    case "expired":
      return "danger";
    default:
      return "secondary";
  }
}

interface CandidateInterviewRoundCardProps {
  round: CandidateInterviewRoundItem;
  jobTitle?: string;
  organizationName?: string;
  onSelectSlot?: CandidateInterviewPickerProps["onSelectSlot"];
  onRequestReschedule?: CandidateInterviewPickerProps["onRequestReschedule"];
  nowMs?: number;
}

function CandidateInterviewRoundCard({
  round,
  jobTitle,
  organizationName,
  onSelectSlot,
  onRequestReschedule,
  nowMs,
}: CandidateInterviewRoundCardProps) {
  const { intlLocale, t } = useI18n();
  const dateTimeFormatter = React.useMemo(
    () =>
      new Intl.DateTimeFormat(intlLocale, {
        timeZone: "Asia/Ho_Chi_Minh",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }),
    [intlLocale],
  );
  const router = useRouter();
  const [status, setStatus] = React.useState(round.status);
  const [scheduledStartAt, setScheduledStartAt] = React.useState(round.scheduledStartAt);
  const [scheduledEndAt, setScheduledEndAt] = React.useState(round.scheduledEndAt);
  const [slotOptions, setSlotOptions] = React.useState<CandidateInterviewSlotOptionItem[]>(
    round.slotOptions,
  );
  const [selectedOptionId, setSelectedOptionId] = React.useState<string>(
    () => round.slotOptions.find((opt) => opt.status === "available")?.id ?? "",
  );
  const [rescheduleOpen, setRescheduleOpen] = React.useState(false);
  const [rescheduleReason, setRescheduleReason] = React.useState("");
  const [liveNotice, setLiveNotice] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [isPending, startTransition] = React.useTransition();
  const [clientNowMs, setClientNowMs] = React.useState<number>(() => nowMs ?? Date.now());

  // Sync when server props refresh without cascading useEffect renders
  const [prevRound, setPrevRound] = React.useState(round);
  if (prevRound !== round) {
    setPrevRound(round);
    setStatus(round.status);
    setScheduledStartAt(round.scheduledStartAt);
    setScheduledEndAt(round.scheduledEndAt);
    setSlotOptions(round.slotOptions);
  }

  // Live 1-minute countdown ticker when awaiting slot pick
  React.useEffect(() => {
    if (nowMs !== undefined || status !== "awaiting_slot_pick") {
      return;
    }
    const timer = setInterval(() => {
      setClientNowMs(Date.now());
    }, 60_000);
    return () => clearInterval(timer);
  }, [nowMs, status]);

  const effectiveNowMs = nowMs ?? clientNowMs;

  const realtime = useRealtimeChannel({
    topic: status === "awaiting_slot_pick" ? `round:${round.id}` : null,
    events: ["slot_taken", "round_updated"],
    enabled: status === "awaiting_slot_pick",
    onEvent: (eventName) => {
      if (eventName === "slot_taken") {
        setLiveNotice(t("candidateUi.applications.slotChangedLiveNotice"));
      }
      router.refresh();
    },
    onPoll: () => {
      router.refresh();
    },
    pollIntervalMs: 15_000,
  });

  const expiryInfo = round.invitationExpiresAt
    ? formatExpiryCountdown(round.invitationExpiresAt, effectiveNowMs, t)
    : null;

  const availableOptions = slotOptions.filter((opt) => opt.status === "available");

  function handleConfirmSlot() {
    if (!selectedOptionId || status !== "awaiting_slot_pick") {
      return;
    }
    setFeedback(null);
    setLiveNotice(null);
    startTransition(async () => {
      const runner = onSelectSlot ?? selectInterviewSlotOptionAction;
      const result = await runner({
        roundId: round.id,
        optionId: selectedOptionId,
      });

      if (!result.ok) {
        if (result.code === "SLOT_UNAVAILABLE" || result.statusCode === 409) {
          if (result.code === "SLOT_UNAVAILABLE") {
            setSlotOptions((prev) =>
              prev.map((opt) =>
                opt.id === selectedOptionId ? { ...opt, status: "taken_by_other" } : opt,
              ),
            );
            setSelectedOptionId("");
          } else if (result.code === "ROUND_INVITATION_EXPIRED") {
            setStatus("expired");
          }
          router.refresh();
        }
        setFeedback({ type: "error", text: result.error });
        return;
      }

      setStatus("scheduled");
      setScheduledStartAt(result.data.scheduledStartAt);
      setScheduledEndAt(result.data.scheduledEndAt);
      setSlotOptions((prev) =>
        prev.map((opt) =>
          opt.id === result.data.optionId
            ? { ...opt, status: "selected" }
            : opt.status === "available"
              ? { ...opt, status: "superseded" }
              : opt,
        ),
      );
      setFeedback({
        type: "success",
        text: t("candidateUi.applications.slotConfirmedSuccess"),
      });
      router.refresh();
    });
  }

  function handleConfirmReschedule() {
    if (status !== "scheduled") {
      return;
    }
    setFeedback(null);
    startTransition(async () => {
      const runner = onRequestReschedule ?? requestRescheduleInterviewRoundAction;
      const result = await runner({
        roundId: round.id,
        reason: rescheduleReason.trim() || null,
      });

      if (!result.ok) {
        setFeedback({ type: "error", text: result.error });
        return;
      }

      setStatus("reschedule_requested");
      setRescheduleOpen(false);
      setRescheduleReason("");
      setFeedback({
        type: "success",
        text: t("candidateUi.applications.rescheduleRequestedSuccess"),
      });
      router.refresh();
    });
  }

  const confirmedRange =
    scheduledStartAt && scheduledEndAt
      ? formatSlotRange(scheduledStartAt, scheduledEndAt, intlLocale)
      : null;

  return (
    <Card className="border-[var(--border-default)] bg-[var(--bg-surface)]">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="tabular-nums">
                {t("candidateUi.applications.roundBadge", { number: round.roundNumber })}
              </Badge>
              <Badge variant={getRoundBadgeVariant(status)}>
                {t(`scheduling.roundStatuses.${status}`)}
              </Badge>
              {status === "awaiting_slot_pick" && realtime.mode === "supabase" && realtime.connected ? (
                <Badge variant="secondary" className="gap-1 text-[11px]">
                  <Radio className="h-3 w-3 text-[var(--status-success)]" strokeWidth={2} aria-hidden="true" />
                  <span>{t("chat.realtimeLiveBadge")}</span>
                </Badge>
              ) : null}
            </div>
            <CardTitle className="mt-2 text-base text-[var(--text-primary)]">
              {round.title}
            </CardTitle>
          </div>

          {status === "awaiting_slot_pick" && expiryInfo ? (
            <div
              className={cn(
                "rounded-lg border px-3 py-1.5 text-right",
                expiryInfo.isUrgent
                  ? "border-[var(--status-warning)]/40 bg-[var(--status-warning-soft)] text-[var(--status-warning-text)]"
                  : "border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]",
              )}
            >
              <p className="text-[11px] font-medium">
                {t("candidateUi.applications.pickDeadlineLabel")}
              </p>
              <p className="text-xs font-semibold tabular-nums">{expiryInfo.label}</p>
            </div>
          ) : null}
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {/* Round metadata */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--text-secondary)]">
          <span className="inline-flex items-center gap-1.5">
            {round.locationType === "online" ? (
              <Video className="h-3.5 w-3.5 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <MapPin className="h-3.5 w-3.5 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>
              {round.locationType === "online"
                ? t("scheduling.locationOnline")
                : t("scheduling.locationOffline")}
            </span>
          </span>

          {round.interviewers.length > 0 ? (
            <span className="inline-flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
              <span>
                {t("candidateUi.applications.panelPrefix", {
                  names: round.interviewers.map((item) => item.name).join(", "),
                })}
              </span>
            </span>
          ) : null}
        </div>

        {round.notesPlain ? (
          <p className="whitespace-pre-wrap rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 text-xs leading-relaxed text-[var(--text-secondary)]">
            {round.notesPlain}
          </p>
        ) : null}

        {liveNotice ? (
          <div
            role="status"
            aria-live="polite"
            className="flex items-start gap-2 rounded-lg border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] p-3 text-xs text-[var(--status-warning-text)]"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{liveNotice}</span>
          </div>
        ) : null}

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

        {/* Awaiting slot pick */}
        {status === "awaiting_slot_pick" ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("scheduling.minNoticeHint", { hours: round.minNoticeHours })}</span>
              </span>
              {round.invitationExpiresAt ? (
                <span className="text-[11px] tabular-nums">
                  {t("candidateUi.applications.deadlinePrefix", {
                    time: dateTimeFormatter.format(toDate(round.invitationExpiresAt)),
                  })}
                </span>
              ) : null}
            </div>

            <div className="flex flex-col gap-2" role="radiogroup" aria-label={t("scheduling.pickSlotTitle")}>
              {slotOptions.map((option) => {
                const { dateLabel, timeRangeLabel } = formatSlotRange(
                  option.startAt,
                  option.endAt,
                  intlLocale,
                );
                const isAvailable = option.status === "available";
                const isTaken = option.status === "taken_by_other";
                const isSelected = selectedOptionId === option.id && isAvailable;

                return (
                  <label
                    key={option.id}
                    data-slot-status={option.status}
                    className={cn(
                      "flex items-start justify-between gap-3 rounded-lg border p-3 text-sm transition-colors duration-150 motion-reduce:transition-none",
                      isAvailable
                        ? isSelected
                          ? "cursor-pointer border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]/60"
                          : "cursor-pointer border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]"
                        : isTaken
                          ? "cursor-not-allowed border-[var(--status-warning)]/40 bg-[#FFFBEB] text-[var(--status-warning-text)]"
                          : "cursor-not-allowed border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-muted)] opacity-75",
                    )}
                  >
                    <div className="flex items-start gap-2.5">
                      <input
                        type="radio"
                        name={`slot-option-${round.id}`}
                        value={option.id}
                        checked={isSelected}
                        disabled={!isAvailable || isPending}
                        onChange={() => setSelectedOptionId(option.id)}
                        className="mt-1 h-4 w-4 accent-[var(--accent-primary)]"
                      />
                      <div>
                        <p className="font-medium text-[var(--text-primary)]">{dateLabel}</p>
                        <p className="mt-0.5 text-xs tabular-nums text-[var(--text-secondary)]">
                          {timeRangeLabel}
                        </p>
                      </div>
                    </div>

                    {isTaken ? (
                      <Badge variant="warning" className="shrink-0">
                        {t("scheduling.slotTakenByOtherBadge")}
                      </Badge>
                    ) : option.status === "superseded" ? (
                      <Badge variant="secondary" className="shrink-0">
                        {t("scheduling.slotSupersededBadge")}
                      </Badge>
                    ) : option.status === "expired" ? (
                      <Badge variant="danger" className="shrink-0">
                        {t("scheduling.slotExpiredBadge")}
                      </Badge>
                    ) : null}
                  </label>
                );
              })}
            </div>

            {availableOptions.length === 0 ? (
              <p className="text-xs text-[var(--status-warning-text)]">
                {t("candidateUi.applications.noSlotsAvailable")}
              </p>
            ) : (
              <div className="flex justify-end pt-1">
                <Button
                  type="button"
                  onClick={handleConfirmSlot}
                  disabled={!selectedOptionId || isPending || Boolean(expiryInfo?.isExpired)}
                  className="min-h-[40px]"
                >
                  {isPending ? (
                    <Loader2
                      className="h-4 w-4 animate-spin motion-reduce:animate-none"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  )}
                  <span>{t("scheduling.confirmSlotAction")}</span>
                </Button>
              </div>
            )}
          </div>
        ) : null}

        {/* Scheduled state */}
        {status === "scheduled" && confirmedRange ? (
          <div className="flex flex-col gap-3 rounded-lg border border-[var(--status-success)]/30 bg-[var(--status-success-soft)]/50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-start gap-2.5">
                <Calendar
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-success)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <div>
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    {confirmedRange.dateLabel}
                  </p>
                  <p className="text-xs font-medium tabular-nums text-[var(--status-success-text)]">
                    {confirmedRange.timeRangeLabel}
                  </p>
                </div>
              </div>
            </div>

            {round.locationType === "online" && round.meetingLink ? (
              <a
                href={round.meetingLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-primary)] hover:underline"
              >
                <ExternalLink className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span className="truncate">{round.meetingLink}</span>
              </a>
            ) : null}

            {round.locationType === "offline" && round.locationAddress ? (
              <p className="inline-flex items-start gap-1.5 text-xs text-[var(--text-secondary)]">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
                <span>{round.locationAddress}</span>
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <a
                href={`/api/interviews/${round.id}/ics`}
                download
                className={cn(buttonVariants({ variant: "outline", size: "sm" }), "min-h-[38px]")}
              >
                <Download className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("scheduling.downloadIcsAction")}</span>
              </a>

              {scheduledStartAt && scheduledEndAt ? (
                <a
                  href={buildGoogleCalendarUrl({
                    title: jobTitle
                      ? t("candidateUi.applications.gcalInterviewTitle", {
                          job: jobTitle,
                          org: organizationName ? ` · ${organizationName}` : "",
                          round: round.roundNumber,
                          title: round.title,
                        })
                      : t("candidateUi.applications.gcalRoundTitle", {
                          round: round.roundNumber,
                          title: round.title,
                        }),
                    startAt: scheduledStartAt,
                    endAt: scheduledEndAt,
                    location:
                      round.locationType === "online"
                        ? (round.meetingLink ?? "Online")
                        : (round.locationAddress ??
                          t("candidateUi.applications.gcalLocationOffline")),
                    details: [
                      jobTitle
                        ? t("candidateUi.applications.gcalDetailPosition", { job: jobTitle })
                        : null,
                      organizationName
                        ? t("candidateUi.applications.gcalDetailCompany", {
                            org: organizationName,
                          })
                        : null,
                      round.interviewers.length > 0
                        ? t("candidateUi.applications.gcalDetailPanel", {
                            names: round.interviewers.map((item) => item.name).join(", "),
                          })
                        : null,
                      round.meetingLink
                        ? t("candidateUi.applications.gcalDetailLink", { link: round.meetingLink })
                        : null,
                      round.notesPlain
                        ? t("candidateUi.applications.gcalDetailNotes", {
                            notes: round.notesPlain,
                          })
                        : null,
                    ]
                      .filter(Boolean)
                      .join("\n"),
                  })}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid={`candidate-gcal-link-${round.id}`}
                  className={cn(buttonVariants({ variant: "outline", size: "sm" }), "min-h-[38px]")}
                >
                  <ExternalLink className="h-4 w-4 text-[var(--accent-sky)]" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("scheduling.addToGoogleCalendar")}</span>
                </a>
              ) : null}

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setRescheduleOpen(true)}
                disabled={isPending}
                className="min-h-[38px]"
              >
                <RefreshCw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("scheduling.requestRescheduleAction")}</span>
              </Button>
            </div>
          </div>
        ) : null}

        {/* Other terminal / pending-reschedule states */}
        {status !== "awaiting_slot_pick" && status !== "scheduled" && confirmedRange ? (
          <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 text-xs text-[var(--text-secondary)]">
            <span className="font-medium text-[var(--text-primary)]">{confirmedRange.dateLabel}</span>
            {" · "}
            <span className="tabular-nums">{confirmedRange.timeRangeLabel}</span>
          </div>
        ) : null}
      </CardContent>

      {/* Request Reschedule Dialog */}
      <Dialog open={rescheduleOpen} onOpenChange={setRescheduleOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("scheduling.requestRescheduleAction")}</DialogTitle>
            <DialogDescription>
              {t("candidateUi.applications.rescheduleDialogDesc")}
            </DialogDescription>
          </DialogHeader>

          <div className="mt-4 flex flex-col gap-1.5">
            <label
              htmlFor={`reschedule-reason-${round.id}`}
              className="text-xs font-medium text-[var(--text-primary)]"
            >
              {t("candidateUi.applications.rescheduleReasonLabel")}
            </label>
            <textarea
              id={`reschedule-reason-${round.id}`}
              rows={3}
              maxLength={500}
              value={rescheduleReason}
              onChange={(event) => setRescheduleReason(event.target.value)}
              placeholder={t("candidateUi.applications.rescheduleReasonPlaceholder")}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20"
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRescheduleOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="button" onClick={handleConfirmReschedule} disabled={isPending}>
              {isPending ? (
                <Loader2
                  className="h-4 w-4 animate-spin motion-reduce:animate-none"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              ) : null}
              <span>{t("common.confirm")}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

export function CandidateInterviewPicker({
  rounds,
  jobTitle,
  organizationName,
  onSelectSlot,
  onRequestReschedule,
  nowMs,
}: CandidateInterviewPickerProps) {
  const { t } = useI18n();
  if (rounds.length === 0) {
    return null;
  }

  return (
    <section aria-label={t("scheduling.pickSlotTitle")} className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Calendar className="h-4 w-4 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
        <h2 className="text-base font-semibold text-[var(--text-primary)]">
          {t("candidateUi.applications.interviewSectionHeading", { count: rounds.length })}
        </h2>
      </div>
      {rounds.map((round) => (
        <CandidateInterviewRoundCard
          key={round.id}
          round={round}
          jobTitle={jobTitle}
          organizationName={organizationName}
          onSelectSlot={onSelectSlot}
          onRequestReschedule={onRequestReschedule}
          nowMs={nowMs}
        />
      ))}
    </section>
  );
}
