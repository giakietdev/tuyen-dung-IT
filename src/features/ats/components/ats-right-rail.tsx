"use client";

import * as React from "react";
import {
  Calendar,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileCheck2,
  Lock,
  MapPin,
  MessageSquare,
  Plus,
  Send,
  ShieldAlert,
  Star,
  Trash2,
  Video,
  XCircle,
} from "lucide-react";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type {
  InterviewLocationType,
  InterviewRoundStatus,
  OfferStatus,
  OrgRole,
  SalaryCurrency,
  SalaryType,
  ScorecardRecommendation,
} from "@/db/schema";
import { addApplicationInternalNoteAction } from "@/features/ats/applicants/actions";
import type {
  WorkspaceApplicationDetail,
  WorkspaceApplicationTimelineEvent,
} from "@/features/ats/applicants/queries";
import { sendWorkspaceApplicationMessageAction } from "@/features/ats/messages/actions";
import type {
  ApplicationMessageDto,
  ApplicationMessagesThreadResult,
  ChatReadOnlyReason,
} from "@/features/ats/messages/schemas";
import { sendOfferAction, withdrawOfferAction } from "@/features/ats/offers/actions";
import type { OfferDto } from "@/features/ats/offers/schemas";
import type { AssignableOrgMemberItem } from "@/features/ats/pipeline/service";
import {
  cancelInterviewRoundAction,
  completeInterviewRoundAction,
  createInterviewRoundAction,
} from "@/features/ats/scheduling/actions";
import type {
  AvailabilitySlotItem,
  InterviewRoundItem,
} from "@/features/ats/scheduling/schemas";
import {
  getRoundScorecardsAction,
  submitInterviewScorecardAction,
} from "@/features/ats/scorecards/actions";
import type {
  ApplicationScorecardsSummary,
  RoundScorecardsView,
} from "@/features/ats/scorecards/schemas";
import { formatSalaryInput, parseSalaryInput } from "@/features/workspace/salary-input";
import { useRealtimeChannel } from "@/hooks/use-realtime-channel";
import {
  ATS_CHAT_MAX_LENGTH,
  DEFAULT_INTERVIEW_MIN_NOTICE_HOURS,
  DEFAULT_OFFER_EXPIRY_DAYS,
} from "@/lib/constants";
import { formatVnDateTime, formatVnMonthDay, VN_TIME_ZONE } from "@/lib/datetime";
import { useI18n, useT } from "@/components/i18n/locale-provider";
import type { MessageKey, Translator } from "@/lib/i18n";
import { buildGoogleCalendarUrl } from "@/lib/ics";
import { cn } from "@/lib/utils";

export interface AtsRightRailProps {
  orgSlug: string;
  memberRole: OrgRole;
  application: WorkspaceApplicationDetail;
  initialScorecards: ApplicationScorecardsSummary | null;
  initialRounds: readonly InterviewRoundItem[];
  initialMessages: ApplicationMessagesThreadResult | null;
  initialOffers: readonly OfferDto[];
  assignableMembers: readonly AssignableOrgMemberItem[];
  openAvailabilitySlots: readonly AvailabilitySlotItem[];
  onApplicationMutated: () => void | Promise<void>;
}

const EVENT_TYPE_LABEL_KEYS: Record<string, MessageKey> = {
  application_submitted: "wsFull.rightRail.eventTypes.application_submitted",
  application_viewed: "wsFull.rightRail.eventTypes.application_viewed",
  stage_changed: "wsFull.rightRail.eventTypes.stage_changed",
  stage_moved: "wsFull.rightRail.eventTypes.stage_moved",
  internal_note: "wsFull.rightRail.eventTypes.internal_note",
  internal_note_added: "wsFull.rightRail.eventTypes.internal_note_added",
  application_rejected: "wsFull.rightRail.eventTypes.application_rejected",
  application_withdrawn: "wsFull.rightRail.eventTypes.application_withdrawn",
  application_hired: "wsFull.rightRail.eventTypes.application_hired",
  cv_updated: "wsFull.rightRail.eventTypes.cv_updated",
  cv_swapped: "wsFull.rightRail.eventTypes.cv_swapped",
  interview_invited: "wsFull.rightRail.eventTypes.interview_invited",
  interview_round_created: "wsFull.rightRail.eventTypes.interview_round_created",
  interview_booked: "wsFull.rightRail.eventTypes.interview_booked",
  interview_slot_selected: "wsFull.rightRail.eventTypes.interview_slot_selected",
  interview_completed: "wsFull.rightRail.eventTypes.interview_completed",
  interview_round_completed: "wsFull.rightRail.eventTypes.interview_round_completed",
  interview_cancelled: "wsFull.rightRail.eventTypes.interview_cancelled",
  interview_round_cancelled: "wsFull.rightRail.eventTypes.interview_round_cancelled",
  interview_reschedule_requested: "wsFull.rightRail.eventTypes.interview_reschedule_requested",
  interview_invitation_expired: "wsFull.rightRail.eventTypes.interview_invitation_expired",
  scorecard_submitted: "wsFull.rightRail.eventTypes.scorecard_submitted",
  offer_sent: "wsFull.rightRail.eventTypes.offer_sent",
  offer_accepted: "wsFull.rightRail.eventTypes.offer_accepted",
  offer_declined: "wsFull.rightRail.eventTypes.offer_declined",
  offer_withdrawn: "wsFull.rightRail.eventTypes.offer_withdrawn",
  offer_expired: "wsFull.rightRail.eventTypes.offer_expired",
};

const ROUND_STATUS_BADGE: Record<InterviewRoundStatus, BadgeProps["variant"]> = {
  awaiting_slot_pick: "coral",
  scheduled: "success",
  reschedule_requested: "warning",
  completed: "sky",
  cancelled: "danger",
  expired: "secondary",
};

const ROUND_STATUS_KEY: Record<InterviewRoundStatus, MessageKey> = {
  awaiting_slot_pick: "scheduling.roundStatuses.awaiting_slot_pick",
  scheduled: "scheduling.roundStatuses.scheduled",
  reschedule_requested: "scheduling.roundStatuses.reschedule_requested",
  completed: "scheduling.roundStatuses.completed",
  cancelled: "scheduling.roundStatuses.cancelled",
  expired: "scheduling.roundStatuses.expired",
};

const OFFER_STATUS_BADGE: Record<OfferStatus, BadgeProps["variant"]> = {
  pending: "coral",
  accepted: "success",
  declined: "danger",
  expired: "secondary",
  withdrawn: "secondary",
};

const OFFER_STATUS_KEY: Record<OfferStatus, MessageKey> = {
  pending: "offer.statuses.pending",
  accepted: "offer.statuses.accepted",
  declined: "offer.statuses.declined",
  expired: "offer.statuses.expired",
  withdrawn: "offer.statuses.withdrawn",
};

const RECOMMENDATION_OPTIONS: readonly { value: ScorecardRecommendation; labelKey: MessageKey }[] = [
  { value: "strong_hire", labelKey: "scorecard.recommendations.strong_hire" },
  { value: "hire", labelKey: "scorecard.recommendations.hire" },
  { value: "lean_no_hire", labelKey: "scorecard.recommendations.lean_no_hire" },
  { value: "no_hire", labelKey: "scorecard.recommendations.no_hire" },
];

const RECOMMENDATION_BADGE: Record<ScorecardRecommendation, BadgeProps["variant"]> = {
  strong_hire: "success",
  hire: "default",
  lean_no_hire: "warning",
  no_hire: "danger",
};

function formatDateTimeVn(value: Date | string | null): string {
  return formatVnDateTime(value, "");
}

function formatTimeRangeVn(start: Date | string, end: Date | string, intlLocale: string): string {
  const s = start instanceof Date ? start : new Date(start);
  const e = end instanceof Date ? end : new Date(end);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) {
    return "";
  }
  const datePart = formatVnMonthDay(s, "");
  const startTime = new Intl.DateTimeFormat(intlLocale, {
    timeZone: VN_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(s);
  const endTime = new Intl.DateTimeFormat(intlLocale, {
    timeZone: VN_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(e);
  return `${datePart} · ${startTime}–${endTime}`;
}

function extractTimelineNote(event: WorkspaceApplicationTimelineEvent): string | null {
  const payload = event.payloadJson;
  if (!payload) {
    return null;
  }
  if (typeof payload.notePlain === "string" && payload.notePlain.trim().length > 0) {
    return payload.notePlain;
  }
  if (typeof payload.internalNote === "string" && payload.internalNote.trim().length > 0) {
    return payload.internalNote;
  }
  if (typeof payload.toStageName === "string") {
    const from = typeof payload.fromStageName === "string" ? `${payload.fromStageName} → ` : "";
    return `${from}${payload.toStageName}`;
  }
  return null;
}

function formatOfferCountdown(
  expiresAt: Date | string,
  t: Translator
): { text: string; expiringSoon: boolean } {
  const target = expiresAt instanceof Date ? expiresAt : new Date(expiresAt);
  const diffMs = target.getTime() - Date.now();
  if (diffMs <= 0) {
    return { text: t("wsFull.rightRail.offerExpired"), expiringSoon: false };
  }
  const totalHours = Math.floor(diffMs / 3_600_000);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  return {
    text:
      days > 0
        ? t("wsFull.rightRail.offerRemainingDaysHours", { days, hours })
        : t("wsFull.rightRail.offerRemainingHours", { hours }),
    expiringSoon: totalHours < 48,
  };
}

// ============================================================================
// 1. Timeline Tab
// ============================================================================
function TimelineTab({
  orgSlug,
  applicationId,
  events,
  onMutated,
}: {
  orgSlug: string;
  applicationId: string;
  events: readonly WorkspaceApplicationTimelineEvent[];
  onMutated: () => void | Promise<void>;
}) {
  const t = useT();
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    const trimmed = note.trim();
    if (!trimmed) {
      setError(t("wsFull.rightRail.internalNoteRequired"));
      return;
    }
    setBusy(true);
    try {
      const res = await addApplicationInternalNoteAction(orgSlug, {
        applicationId,
        notePlain: trimmed,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setNote("");
      await onMutated();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-2">
        <Label htmlFor="ats-internal-note" className="text-xs font-semibold text-[var(--text-primary)]">
          {t("wsFull.rightRail.internalNoteLabel")}
        </Label>
        <textarea
          id="ats-internal-note"
          rows={3}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t("ats.internalNotePlaceholder")}
          className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
        />
        {error ? (
          <p role="alert" className="text-xs text-[var(--status-danger)]">
            {error}
          </p>
        ) : null}
        <Button type="submit" size="sm" disabled={busy} className="self-end">
          {t("ats.addInternalNoteAction")}
        </Button>
      </form>

      <ol className="flex flex-col gap-2.5">
        {events.length === 0 ? (
          <li className="py-6 text-center text-xs text-[var(--text-muted)]">
            {t("wsFull.rightRail.emptyTimeline")}
          </li>
        ) : (
          events.map((ev) => {
            const isInternal = ev.visibility === "internal_only";
            const detail = extractTimelineNote(ev);
            return (
              <li
                key={ev.id}
                className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    {EVENT_TYPE_LABEL_KEYS[ev.eventType]
                      ? t(EVENT_TYPE_LABEL_KEYS[ev.eventType]!)
                      : ev.eventType}
                  </span>
                  <Badge variant={isInternal ? "warning" : "sky"} className="px-2 py-0 text-[10px]">
                    {isInternal ? (
                      <>
                        <EyeOff className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                        <span>{t("ats.internalBadge")}</span>
                      </>
                    ) : (
                      <>
                        <Eye className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                        <span>{t("ats.candidateVisibleBadge")}</span>
                      </>
                    )}
                  </Badge>
                </div>

                {detail ? (
                  <p className="mt-1.5 whitespace-pre-wrap text-xs text-[var(--text-secondary)]">
                    {detail}
                  </p>
                ) : null}

                <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                  <span>{ev.actorName ?? t("wsFull.common.system")}</span>
                  <span className="tabular-nums">{formatDateTimeVn(ev.createdAt)}</span>
                </div>
              </li>
            );
          })
        )}
      </ol>
    </div>
  );
}

// ============================================================================
// 2. Blind Scorecard Tab
// ============================================================================
function ScoreAxisSelector({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (next: number) => void;
}) {
  const t = useT();
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-[var(--text-primary)]">{label}</span>
        <span className="font-semibold text-[var(--accent-primary)] tabular-nums">
          {value}/5
        </span>
      </div>
      <div className="grid grid-cols-5 gap-1">
        {[1, 2, 3, 4, 5].map((score) => (
          <button
            key={score}
            type="button"
            aria-label={t("wsFull.rightRail.scoreAxisAria", { label, score })}
            aria-pressed={value === score}
            onClick={() => onChange(score)}
            className={cn(
              "min-h-[36px] cursor-pointer rounded-md border text-xs font-semibold tabular-nums transition-colors duration-150",
              value === score
                ? "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--on-primary)]"
                : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
            )}
          >
            {score}
          </button>
        ))}
      </div>
    </div>
  );
}

function ScorecardTab({
  orgSlug,
  initialSummary,
  onMutated,
}: {
  orgSlug: string;
  initialSummary: ApplicationScorecardsSummary | null;
  onMutated: () => void | Promise<void>;
}) {
  const t = useT();
  const [roundOverrides, setRoundOverrides] = React.useState<
    Record<string, RoundScorecardsView>
  >({});
  const [selectedRoundId, setSelectedRoundId] = React.useState<string>(
    initialSummary?.rounds[0]?.roundId ?? ""
  );
  const [technicalScore, setTechnicalScore] = React.useState(4);
  const [problemSolvingScore, setProblemSolvingScore] = React.useState(4);
  const [communicationScore, setCommunicationScore] = React.useState(4);
  const [cultureFitScore, setCultureFitScore] = React.useState(4);
  const [recommendation, setRecommendation] = React.useState<ScorecardRecommendation>("hire");
  const [strengths, setStrengths] = React.useState("");
  const [concerns, setConcerns] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const rounds = React.useMemo(
    () => (initialSummary?.rounds ?? []).map((r) => roundOverrides[r.roundId] ?? r),
    [initialSummary, roundOverrides]
  );

  const activeRound =
    rounds.find((r) => r.roundId === selectedRoundId) ?? rounds[0] ?? null;

  if (rounds.length === 0 || !activeRound) {
    return (
      <div className="flex flex-col items-center gap-2 py-8 text-center">
        <Star className="h-6 w-6 text-[var(--text-muted)]" strokeWidth={1.5} aria-hidden="true" />
        <p className="text-xs font-medium text-[var(--text-primary)]">
          {t("wsFull.rightRail.noRoundsForScorecardTitle")}
        </p>
        <p className="text-xs text-[var(--text-muted)]">
          {t("wsFull.rightRail.noRoundsForScorecardHint")}
        </p>
      </div>
    );
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await submitInterviewScorecardAction(orgSlug, {
        roundId: activeRound.roundId,
        technicalScore,
        problemSolvingScore,
        communicationScore,
        cultureFitScore,
        recommendation,
        strengthsPlain: strengths.trim() || null,
        concernsPlain: concerns.trim() || null,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }

      const refreshed = await getRoundScorecardsAction(orgSlug, activeRound.roundId);
      if (refreshed.ok) {
        setRoundOverrides((prev) => ({
          ...prev,
          [activeRound.roundId]: refreshed.data,
        }));
      }
      setStrengths("");
      setConcerns("");
      await onMutated();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="scorecard-round-select" className="text-xs font-semibold">
          {t("wsFull.rightRail.selectRoundLabel")}
        </Label>
        <select
          id="scorecard-round-select"
          value={activeRound.roundId}
          onChange={(e) => setSelectedRoundId(e.target.value)}
          className="h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
        >
          {rounds.map((r) => (
            <option key={r.roundId} value={r.roundId}>
              {t("wsFull.rightRail.roundOptionLabel", {
                number: r.roundNumber,
                title: r.roundTitle,
              })}
            </option>
          ))}
        </select>
        <p className="text-xs text-[var(--text-muted)] tabular-nums">
          {t("wsFull.rightRail.scorecardsSubmittedCount", {
            submitted: activeRound.submittedCount,
            total: activeRound.totalInterviewersCount,
          })}
        </p>
      </div>

      {activeRound.peersLocked ? (
        <div
          role="status"
          data-testid="blind-scorecard-lock-banner"
          className="flex items-start gap-2.5 rounded-xl border border-[var(--status-warning)]/40 bg-[var(--status-warning-soft)] p-3 text-xs text-[var(--status-warning-text)]"
        >
          <Lock className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <div className="flex flex-col gap-1">
            <p className="font-semibold">{t("scorecard.blindLockTitle")}</p>
            <p className="leading-relaxed">{t("scorecard.blindLockDescription")}</p>
          </div>
        </div>
      ) : null}

      {!activeRound.myScorecard ? (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3.5"
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
            <ShieldAlert
              className="h-4 w-4 text-[var(--accent-coral)]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>{t("scorecard.title")}</span>
          </div>

          <ScoreAxisSelector
            label={t("scorecard.technicalLabel")}
            value={technicalScore}
            onChange={setTechnicalScore}
          />
          <ScoreAxisSelector
            label={t("scorecard.problemSolvingLabel")}
            value={problemSolvingScore}
            onChange={setProblemSolvingScore}
          />
          <ScoreAxisSelector
            label={t("scorecard.communicationLabel")}
            value={communicationScore}
            onChange={setCommunicationScore}
          />
          <ScoreAxisSelector
            label={t("scorecard.cultureFitLabel")}
            value={cultureFitScore}
            onChange={setCultureFitScore}
          />

          <div className="flex flex-col gap-1">
            <Label htmlFor="scorecard-recommendation" className="text-xs font-medium">
              {t("scorecard.recommendationLabel")}
            </Label>
            <select
              id="scorecard-recommendation"
              value={recommendation}
              onChange={(e) => setRecommendation(e.target.value as ScorecardRecommendation)}
              className="h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-sm text-[var(--text-primary)]"
            >
              {RECOMMENDATION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {t(opt.labelKey)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="scorecard-strengths" className="text-xs font-medium">
              {t("scorecard.strengthsLabel")}
            </Label>
            <textarea
              id="scorecard-strengths"
              rows={2}
              value={strengths}
              onChange={(e) => setStrengths(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2 text-xs text-[var(--text-primary)]"
            />
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="scorecard-concerns" className="text-xs font-medium">
              {t("scorecard.concernsLabel")}
            </Label>
            <textarea
              id="scorecard-concerns"
              rows={2}
              value={concerns}
              onChange={(e) => setConcerns(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2 text-xs text-[var(--text-primary)]"
            />
          </div>

          <p className="text-[11px] text-[var(--text-muted)]">{t("scorecard.immutableWarning")}</p>

          {error ? (
            <p role="alert" className="text-xs text-[var(--status-danger)]">
              {error}
            </p>
          ) : null}

          <Button type="submit" size="sm" disabled={busy}>
            {t("scorecard.submitAction")}
          </Button>
        </form>
      ) : null}

      {!activeRound.peersLocked && activeRound.averages ? (
        <div
          data-testid="scorecard-unlocked-averages"
          className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-[var(--text-primary)]">
              {t("scorecard.averagesTitle")}
            </p>
            <span className="text-sm font-bold text-[var(--accent-primary)] tabular-nums">
              {activeRound.averages.overall.toFixed(2)}/5
            </span>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
            <div className="flex justify-between rounded-md bg-[var(--bg-canvas)] px-2 py-1">
              <span className="text-[var(--text-muted)]">Technical</span>
              <span className="font-semibold tabular-nums">
                {activeRound.averages.technical.toFixed(2)}
              </span>
            </div>
            <div className="flex justify-between rounded-md bg-[var(--bg-canvas)] px-2 py-1">
              <span className="text-[var(--text-muted)]">Problem</span>
              <span className="font-semibold tabular-nums">
                {activeRound.averages.problemSolving.toFixed(2)}
              </span>
            </div>
            <div className="flex justify-between rounded-md bg-[var(--bg-canvas)] px-2 py-1">
              <span className="text-[var(--text-muted)]">Comm</span>
              <span className="font-semibold tabular-nums">
                {activeRound.averages.communication.toFixed(2)}
              </span>
            </div>
            <div className="flex justify-between rounded-md bg-[var(--bg-canvas)] px-2 py-1">
              <span className="text-[var(--text-muted)]">Culture</span>
              <span className="font-semibold tabular-nums">
                {activeRound.averages.cultureFit.toFixed(2)}
              </span>
            </div>
          </div>
        </div>
      ) : null}

      {!activeRound.peersLocked ? (
        <div className="flex flex-col gap-2.5" data-testid="scorecard-entries-list">
          {[...(activeRound.myScorecard ? [activeRound.myScorecard] : []), ...activeRound.peerScorecards].map(
            (entry) => (
              <div
                key={entry.id}
                className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--text-primary)]">
                    {entry.evaluatorName}
                  </span>
                  <Badge variant={RECOMMENDATION_BADGE[entry.recommendation]} className="text-[10px]">
                    {t(`scorecard.recommendations.${entry.recommendation}` as MessageKey)}
                  </Badge>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-2 text-[11px] text-[var(--text-secondary)] tabular-nums">
                  <span>Tech: {entry.technicalScore}</span>
                  <span>PS: {entry.problemSolvingScore}</span>
                  <span>Comm: {entry.communicationScore}</span>
                  <span>Culture: {entry.cultureFitScore}</span>
                </div>
                {entry.strengthsPlain ? (
                  <p className="mt-1.5 text-[var(--text-secondary)]">
                    <strong>{t("wsFull.rightRail.strengthsPrefix")}</strong> {entry.strengthsPlain}
                  </p>
                ) : null}
                {entry.concernsPlain ? (
                  <p className="mt-1 text-[var(--text-secondary)]">
                    <strong>{t("wsFull.rightRail.concernsPrefix")}</strong> {entry.concernsPlain}
                  </p>
                ) : null}
              </div>
            )
          )}
        </div>
      ) : null}
    </div>
  );
}

// ============================================================================
// 3. Interviews Tab
// ============================================================================
function InterviewsTab({
  orgSlug,
  applicationId,
  jobTitle,
  candidateName,
  canWrite,
  rounds,
  assignableMembers,
  openAvailabilitySlots,
  onMutated,
}: {
  orgSlug: string;
  applicationId: string;
  jobTitle: string;
  candidateName: string;
  canWrite: boolean;
  rounds: readonly InterviewRoundItem[];
  assignableMembers: readonly AssignableOrgMemberItem[];
  openAvailabilitySlots: readonly AvailabilitySlotItem[];
  onMutated: () => void | Promise<void>;
}) {
  const { t, intlLocale } = useI18n();
  const [showForm, setShowForm] = React.useState(false);
  const [title, setTitle] = React.useState("");
  const [locationType, setLocationType] = React.useState<InterviewLocationType>("online");
  const [meetingLink, setMeetingLink] = React.useState("");
  const [locationAddress, setLocationAddress] = React.useState("");
  const [minNoticeHours, setMinNoticeHours] = React.useState(DEFAULT_INTERVIEW_MIN_NOTICE_HOURS);
  const [selectedInterviewerIds, setSelectedInterviewerIds] = React.useState<string[]>([]);
  const [pickedSlotIds, setPickedSlotIds] = React.useState<string[]>([]);
  const [composedOptions, setComposedOptions] = React.useState<
    Array<{ id: string; label: string; availabilitySlotIds: string[] }>
  >([]);
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const matchingOpenSlots = React.useMemo(
    () =>
      openAvailabilitySlots.filter(
        (slot) =>
          slot.status === "open" &&
          (selectedInterviewerIds.length === 0 ||
            selectedInterviewerIds.includes(slot.interviewerUserId))
      ),
    [openAvailabilitySlots, selectedInterviewerIds]
  );

  const toggleInterviewer = (userId: string) => {
    setSelectedInterviewerIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  };

  const toggleSlotPick = (slotId: string) => {
    setPickedSlotIds((prev) =>
      prev.includes(slotId) ? prev.filter((id) => id !== slotId) : [...prev, slotId]
    );
  };

  const handleAddOption = () => {
    if (pickedSlotIds.length === 0) {
      return;
    }
    const chosen = openAvailabilitySlots.filter((s) => pickedSlotIds.includes(s.id));
    const first = chosen[0];
    const label = first
      ? `${formatTimeRangeVn(first.startAt, first.endAt, intlLocale)} (${t("wsFull.common.slotItemsCount", { count: chosen.length })})`
      : t("wsFull.common.slotItemsCount", { count: pickedSlotIds.length });
    setComposedOptions((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${prev.length}`,
        label,
        availabilitySlotIds: [...pickedSlotIds],
      },
    ]);
    setPickedSlotIds([]);
  };

  const handleCreateRound = async (event: React.FormEvent) => {
    event.preventDefault();
    setFeedback(null);
    if (title.trim().length < 2) {
      setFeedback({ type: "error", message: t("wsFull.rightRail.roundTitleRequired") });
      return;
    }
    if (selectedInterviewerIds.length === 0) {
      setFeedback({ type: "error", message: t("wsFull.rightRail.interviewerRequired") });
      return;
    }
    if (composedOptions.length === 0) {
      setFeedback({ type: "error", message: t("wsFull.rightRail.slotOptionRequired") });
      return;
    }

    setBusy(true);
    try {
      const res = await createInterviewRoundAction(orgSlug, {
        applicationId,
        title: title.trim(),
        locationType,
        meetingLink: locationType === "online" ? meetingLink.trim() || null : null,
        locationAddress: locationType === "offline" ? locationAddress.trim() || null : null,
        minNoticeHours,
        interviewerUserIds: selectedInterviewerIds,
        slotOptions: composedOptions.map((opt) => ({
          availabilitySlotIds: opt.availabilitySlotIds,
        })),
      });
      if (!res.ok) {
        setFeedback({ type: "error", message: res.error });
        return;
      }
      setShowForm(false);
      setTitle("");
      setMeetingLink("");
      setLocationAddress("");
      setSelectedInterviewerIds([]);
      setComposedOptions([]);
      setFeedback({ type: "success", message: t("wsFull.rightRail.roundCreatedSuccess") });
      await onMutated();
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteRound = async (roundId: string) => {
    setFeedback(null);
    setBusy(true);
    try {
      const res = await completeInterviewRoundAction(orgSlug, roundId);
      if (!res.ok) {
        setFeedback({ type: "error", message: res.error });
        return;
      }
      setFeedback({ type: "success", message: t("wsFull.rightRail.roundCompletedSuccess") });
      await onMutated();
    } finally {
      setBusy(false);
    }
  };

  const handleCancelRound = async (roundId: string) => {
    setFeedback(null);
    setBusy(true);
    try {
      const res = await cancelInterviewRoundAction(orgSlug, { roundId });
      if (!res.ok) {
        setFeedback({ type: "error", message: res.error });
        return;
      }
      setFeedback({ type: "success", message: t("wsFull.rightRail.roundCancelledSuccess") });
      await onMutated();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3.5">
      {feedback ? (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={cn(
            "rounded-lg border p-2.5 text-xs",
            feedback.type === "error"
              ? "border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] text-[var(--status-danger-text)]"
              : "border-[var(--status-success)]/30 bg-[var(--status-success-soft)] text-[var(--status-success-text)]"
          )}
        >
          {feedback.message}
        </div>
      ) : null}

      {canWrite ? (
        <Button
          type="button"
          size="sm"
          variant={showForm ? "outline" : "default"}
          onClick={() => setShowForm((prev) => !prev)}
        >
          <CalendarPlus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          <span>{showForm ? t("workspaceUi.closeScheduleForm") : t("scheduling.createRoundTitle")}</span>
        </Button>
      ) : null}

      {canWrite && showForm ? (
        <form
          onSubmit={(e) => void handleCreateRound(e)}
          className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3.5 text-xs"
        >
          <div className="flex flex-col gap-1">
            <Label htmlFor="round-title" className="text-xs">
              {t("scheduling.roundTitleLabel")}
            </Label>
            <Input
              id="round-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("scheduling.roundTitlePlaceholder")}
              className="h-9 text-xs"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="round-location-type" className="text-xs">
                {t("scheduling.locationTypeLabel")}
              </Label>
              <select
                id="round-location-type"
                value={locationType}
                onChange={(e) => setLocationType(e.target.value as InterviewLocationType)}
                className="h-9 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-xs"
              >
                <option value="online">{t("scheduling.locationOnline")}</option>
                <option value="offline">{t("scheduling.locationOffline")}</option>
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="round-min-notice" className="text-xs">
                {t("scheduling.minNoticeHoursLabel")}
              </Label>
              <Input
                id="round-min-notice"
                type="number"
                min={0}
                max={168}
                value={minNoticeHours}
                onChange={(e) => setMinNoticeHours(Number(e.target.value) || 0)}
                className="h-9 text-xs tabular-nums"
              />
            </div>
          </div>

          {locationType === "online" ? (
            <div className="flex flex-col gap-1">
              <Label htmlFor="round-meeting-link" className="text-xs">
                {t("scheduling.meetingLinkLabel")}
              </Label>
              <Input
                id="round-meeting-link"
                type="url"
                value={meetingLink}
                onChange={(e) => setMeetingLink(e.target.value)}
                placeholder="https://meet.google.com/..."
                className="h-9 text-xs"
              />
            </div>
          ) : (
            <div className="flex flex-col gap-1">
              <Label htmlFor="round-location-address" className="text-xs">
                {t("scheduling.locationAddressLabel")}
              </Label>
              <Input
                id="round-location-address"
                value={locationAddress}
                onChange={(e) => setLocationAddress(e.target.value)}
                placeholder={t("wsFull.rightRail.locationAddressPlaceholder")}
                className="h-9 text-xs"
              />
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <span className="font-medium text-[var(--text-primary)]">
              {t("scheduling.interviewersLabel")}
            </span>
            <div className="max-h-28 overflow-y-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-2">
              {assignableMembers.map((member) => (
                <label
                  key={member.userId}
                  className="flex cursor-pointer items-center gap-2 py-1 text-xs"
                >
                  <input
                    type="checkbox"
                    checked={selectedInterviewerIds.includes(member.userId)}
                    onChange={() => toggleInterviewer(member.userId)}
                  />
                  <span className="truncate">{member.name}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="font-medium text-[var(--text-primary)]">
              {t("scheduling.slotOptionsLabel")}
            </span>
            {matchingOpenSlots.length === 0 ? (
              <p className="text-[11px] text-[var(--text-muted)]">
                {t("wsFull.rightRail.noOpenSlotsForInterviewers")}
              </p>
            ) : (
              <div className="max-h-32 overflow-y-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-2">
                {matchingOpenSlots.map((slot) => (
                  <label
                    key={slot.id}
                    className="flex cursor-pointer items-center justify-between gap-2 py-1 text-[11px]"
                  >
                    <span className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={pickedSlotIds.includes(slot.id)}
                        onChange={() => toggleSlotPick(slot.id)}
                      />
                      <span className="tabular-nums">
                        {formatTimeRangeVn(slot.startAt, slot.endAt, intlLocale)}
                      </span>
                    </span>
                    <span className="truncate text-[var(--text-muted)]">
                      {slot.interviewerName}
                    </span>
                  </label>
                ))}
              </div>
            )}

            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pickedSlotIds.length === 0}
              onClick={handleAddOption}
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("scheduling.addSlotOptionAction")}</span>
            </Button>

            {composedOptions.length > 0 ? (
              <ul className="flex flex-col gap-1">
                {composedOptions.map((opt) => (
                  <li
                    key={opt.id}
                    className="flex items-center justify-between rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px] tabular-nums"
                  >
                    <span>{opt.label}</span>
                    <button
                      type="button"
                      aria-label={t("wsFull.rightRail.removeSlotOptionAria")}
                      onClick={() =>
                        setComposedOptions((prev) => prev.filter((item) => item.id !== opt.id))
                      }
                      className="cursor-pointer text-[var(--status-danger)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          <Button type="submit" size="sm" disabled={busy}>
            {t("scheduling.sendInviteAction")}
          </Button>
        </form>
      ) : null}

      {/* Rounds List */}
      <div className="flex flex-col gap-2.5">
        {rounds.length === 0 ? (
          <div className="flex flex-col items-center gap-1.5 py-8 text-center">
            <Calendar
              className="h-6 w-6 text-[var(--text-muted)]"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <p className="text-xs text-[var(--text-muted)]">{t("wsFull.rightRail.emptyRounds")}</p>
          </div>
        ) : (
          rounds.map((round) => {
            const canComplete = canWrite && round.status === "scheduled";
            const canCancel =
              canWrite &&
              (round.status === "awaiting_slot_pick" ||
                round.status === "scheduled" ||
                round.status === "reschedule_requested");
            return (
              <div
                key={round.id}
                className="flex flex-col gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-[var(--text-primary)]">
                      {t("wsFull.rightRail.roundOptionLabel", {
                        number: round.roundNumber,
                        title: round.title,
                      })}
                    </p>
                    <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                      {round.locationType === "online" ? (
                        <Video className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                      ) : (
                        <MapPin className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                      )}
                      {round.locationType === "online"
                        ? (round.meetingLink ?? t("wsFull.common.online"))
                        : (round.locationAddress ?? t("wsFull.common.offline"))}
                    </p>
                  </div>
                  <Badge variant={ROUND_STATUS_BADGE[round.status]} className="shrink-0 text-[10px]">
                    {t(ROUND_STATUS_KEY[round.status])}
                  </Badge>
                </div>

                {round.scheduledStartAt && round.scheduledEndAt ? (
                  <p className="text-[11px] font-medium text-[var(--status-success-text)] tabular-nums">
                    {t("wsFull.rightRail.scheduledTimeLabel", {
                      range: formatTimeRangeVn(round.scheduledStartAt, round.scheduledEndAt, intlLocale),
                    })}
                  </p>
                ) : null}

                {round.interviewers.length > 0 ? (
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {t("wsFull.rightRail.panelLabel", {
                      names: round.interviewers.map((i) => i.name).join(", "),
                    })}
                  </p>
                ) : null}

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {round.scheduledStartAt ? (
                    <a
                      href={`/api/interviews/${round.id}/ics`}
                      className={buttonVariants({ variant: "outline", size: "sm" })}
                    >
                      <Download className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      <span>{t("scheduling.downloadIcsAction")}</span>
                    </a>
                  ) : null}

                  {round.scheduledStartAt && round.scheduledEndAt ? (
                    <a
                      href={buildGoogleCalendarUrl({
                        title: t("wsFull.rightRail.gcalTitle", {
                          jobTitle,
                          candidateName,
                          roundNumber: round.roundNumber,
                          roundTitle: round.title,
                        }),
                        startAt: round.scheduledStartAt,
                        endAt: round.scheduledEndAt,
                        location:
                          round.locationType === "online"
                            ? (round.meetingLink ?? t("wsFull.common.online"))
                            : (round.locationAddress ?? t("wsFull.common.offline")),
                        details: [
                          t("wsFull.rightRail.gcalJobDetail", { jobTitle }),
                          t("wsFull.rightRail.gcalCandidateDetail", { candidateName }),
                          round.interviewers.length > 0
                            ? t("wsFull.rightRail.gcalPanelDetail", {
                                names: round.interviewers.map((i) => i.name).join(", "),
                              })
                            : null,
                          round.meetingLink
                            ? t("wsFull.rightRail.gcalMeetingDetail", { link: round.meetingLink })
                            : null,
                          round.notesPlain
                            ? t("wsFull.rightRail.gcalNotesDetail", { notes: round.notesPlain })
                            : null,
                        ]
                          .filter(Boolean)
                          .join("\n"),
                      })}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid={`ats-gcal-link-${round.id}`}
                      className={buttonVariants({ variant: "outline", size: "sm" })}
                    >
                      <ExternalLink className="h-3.5 w-3.5 text-[var(--accent-sky)]" strokeWidth={1.75} aria-hidden="true" />
                      <span>{t("scheduling.addToGoogleCalendar")}</span>
                    </a>
                  ) : null}

                  {canComplete ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void handleCompleteRound(round.id)}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      <span>{t("wsFull.rightRail.completeRoundButton")}</span>
                    </Button>
                  ) : null}

                  {canCancel ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      className="text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)]"
                      onClick={() => void handleCancelRound(round.id)}
                    >
                      <XCircle className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      <span>{t("wsFull.rightRail.cancelRoundButton")}</span>
                    </Button>
                  ) : null}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

// ============================================================================
// 4. Realtime Chat 1-1 Tab
// ============================================================================
function ChatTab({
  orgSlug,
  memberRole,
  applicationId,
  initialThread,
}: {
  orgSlug: string;
  memberRole: OrgRole;
  applicationId: string;
  initialThread: ApplicationMessagesThreadResult | null;
}) {
  const t = useT();
  const [liveMessages, setLiveMessages] = React.useState<ApplicationMessageDto[] | null>(null);
  const [liveReadOnly, setLiveReadOnly] = React.useState<boolean | null>(null);
  const [liveReadOnlyReason, setLiveReadOnlyReason] = React.useState<
    ChatReadOnlyReason | null | undefined
  >(undefined);
  const [highlightedId, setHighlightedId] = React.useState<string | null>(null);
  const [body, setBody] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const messages = liveMessages ?? initialThread?.messages ?? [];
  const isReadOnly = liveReadOnly ?? initialThread?.isReadOnly ?? memberRole === "hiring_manager";
  const readOnlyReason =
    liveReadOnlyReason !== undefined
      ? liveReadOnlyReason
      : (initialThread?.readOnlyReason ??
        (memberRole === "hiring_manager" ? "hiring_manager_readonly" : null));

  const highlightMessage = React.useCallback((id: string) => {
    setHighlightedId(id);
    window.setTimeout(() => {
      setHighlightedId((curr) => (curr === id ? null : curr));
    }, 1200);
  }, []);

  const handlePoll = React.useCallback(async () => {
    const res = await fetch(`/api/applications/${applicationId}/messages?scope=workspace`, {
      cache: "no-store",
    });
    if (!res.ok) {
      return;
    }
    const payload = (await res.json()) as {
      messages?: ApplicationMessageDto[];
      isReadOnly?: boolean;
      readOnlyReason?: ChatReadOnlyReason | null;
    };
    if (Array.isArray(payload.messages)) {
      setLiveMessages((prev) => {
        const current = prev ?? initialThread?.messages ?? [];
        const prevIds = new Set(current.map((m) => m.id));
        const newestIncoming = payload.messages!.find(
          (m) => !prevIds.has(m.id) && m.senderSide === "candidate"
        );
        if (newestIncoming) {
          highlightMessage(newestIncoming.id);
        }
        return payload.messages!;
      });
    }
    if (typeof payload.isReadOnly === "boolean") {
      setLiveReadOnly(payload.isReadOnly);
    }
    if (payload.readOnlyReason !== undefined) {
      setLiveReadOnlyReason(payload.readOnlyReason);
    }
  }, [applicationId, highlightMessage, initialThread?.messages]);

  const realtimeState = useRealtimeChannel({
    topic: `app:${applicationId}`,
    events: ["message_created", "message_read"],
    onEvent: (eventName, payload) => {
      if (eventName === "message_created" && typeof payload.id === "string") {
        const incoming: ApplicationMessageDto = {
          id: payload.id,
          applicationId:
            typeof payload.applicationId === "string" ? payload.applicationId : applicationId,
          senderUserId: typeof payload.senderUserId === "string" ? payload.senderUserId : "",
          senderName:
            typeof payload.senderName === "string"
              ? payload.senderName
              : t("wsFull.rightRail.fallbackCandidateSender"),
          senderSide: payload.senderSide === "employer" ? "employer" : "candidate",
          bodyPlain: typeof payload.bodyPlain === "string" ? payload.bodyPlain : "",
          readAt: typeof payload.readAt === "string" ? new Date(payload.readAt) : null,
          createdAt:
            typeof payload.createdAt === "string" ? new Date(payload.createdAt) : new Date(),
        };
        setLiveMessages((prev) => {
          const current = prev ?? initialThread?.messages ?? [];
          if (current.some((m) => m.id === incoming.id)) {
            return current;
          }
          return [...current, incoming];
        });
        highlightMessage(incoming.id);
      }
    },
    onPoll: handlePoll,
    enabled: Boolean(applicationId),
  });

  const handleSend = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    const trimmed = body.trim();
    if (!trimmed) {
      return;
    }
    if (trimmed.length > ATS_CHAT_MAX_LENGTH) {
      setError(t("wsFull.rightRail.chatMaxLengthError", { max: ATS_CHAT_MAX_LENGTH }));
      return;
    }

    setBusy(true);
    try {
      const res = await sendWorkspaceApplicationMessageAction(orgSlug, {
        applicationId,
        bodyPlain: trimmed,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setLiveMessages((prev) => {
        const current = prev ?? initialThread?.messages ?? [];
        return current.some((m) => m.id === res.data.message.id)
          ? current
          : [...current, res.data.message];
      });
      setBody("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-[var(--text-primary)]">{t("chat.title")}</span>
        <Badge variant={realtimeState.connected ? "success" : "outline"} className="text-[10px]">
          {realtimeState.connected ? t("chat.realtimeLiveBadge") : t("chat.realtimePollingBadge")}
        </Badge>
      </div>

      <div className="flex max-h-[340px] flex-col gap-2 overflow-y-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center gap-1.5 py-8 text-center">
            <MessageSquare
              className="h-5 w-5 text-[var(--text-muted)]"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <p className="text-xs text-[var(--text-muted)]">{t("chat.emptyState")}</p>
          </div>
        ) : (
          messages.map((msg) => {
            const isEmployer = msg.senderSide === "employer";
            const isHighlighted = highlightedId === msg.id;
            return (
              <div
                key={msg.id}
                className={cn(
                  "flex flex-col gap-1 rounded-lg border px-3 py-2 text-xs transition-colors duration-300 motion-reduce:transition-none",
                  isHighlighted
                    ? "border-[var(--accent-sky)]/40 bg-[var(--accent-sky-soft)]"
                    : isEmployer
                      ? "ml-4 border-[var(--accent-primary)]/20 bg-[var(--accent-primary-soft)]/50"
                      : "mr-4 border-[var(--border-default)] bg-[var(--bg-surface)]"
                )}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                  <span className="font-semibold text-[var(--text-primary)]">{msg.senderName}</span>
                  <span className="tabular-nums">{formatDateTimeVn(msg.createdAt)}</span>
                </div>
                <p className="whitespace-pre-wrap text-[var(--text-secondary)]">{msg.bodyPlain}</p>
              </div>
            );
          })
        )}
      </div>

      {isReadOnly ? (
        <div
          role="status"
          data-testid="chat-readonly-banner"
          className="flex items-start gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 text-xs text-[var(--text-secondary)]"
        >
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
          <span>
            {readOnlyReason === "moderation_frozen"
              ? t("chat.readOnlyModerationFrozenNotice")
              : readOnlyReason === "archived_14d"
                ? t("chat.readOnlyArchivedNotice")
                : t("chat.readOnlyHiringManagerNotice")}
          </span>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSend(e)} className="flex flex-col gap-2">
          <textarea
            rows={3}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={t("chat.placeholder")}
            aria-label={t("chat.placeholder")}
            className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
          />
          {error ? (
            <p role="alert" className="text-xs text-[var(--status-danger)]">
              {error}
            </p>
          ) : null}
          <div className="flex items-center justify-between">
            <span
              className={cn(
                "text-xs tabular-nums",
                body.trim().length > ATS_CHAT_MAX_LENGTH
                  ? "text-[var(--status-danger)]"
                  : "text-[var(--text-muted)]"
              )}
            >
              {body.trim().length}/{ATS_CHAT_MAX_LENGTH}
            </span>
            <Button
              type="submit"
              size="sm"
              disabled={busy || body.trim().length === 0 || body.trim().length > ATS_CHAT_MAX_LENGTH}
            >
              <Send className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("chat.sendAction")}</span>
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

// ============================================================================
// 5. Timed Offer Tab
// ============================================================================
function OfferTab({
  orgSlug,
  applicationId,
  lifecycleState,
  canWrite,
  offers,
  onMutated,
}: {
  orgSlug: string;
  applicationId: string;
  lifecycleState: WorkspaceApplicationDetail["lifecycleState"];
  canWrite: boolean;
  offers: readonly OfferDto[];
  onMutated: () => void | Promise<void>;
}) {
  const t = useT();
  const [salaryAmount, setSalaryAmount] = React.useState("");
  const [salaryCurrency, setSalaryCurrency] = React.useState<SalaryCurrency>("VND");
  const [salaryType, setSalaryType] = React.useState<SalaryType>("gross");
  const [startDate, setStartDate] = React.useState("");
  const [expiresInDays, setExpiresInDays] = React.useState(DEFAULT_OFFER_EXPIRY_DAYS);
  const [benefits, setBenefits] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const hasPendingOffer = offers.some((o) => o.status === "pending");

  const handleSendOffer = async (event: React.FormEvent) => {
    event.preventDefault();
    setFeedback(null);
    const amount = parseSalaryInput(salaryAmount);
    if (amount === null || amount <= 0) {
      setFeedback({ type: "error", message: t("wsFull.rightRail.offerSalaryPositiveError") });
      return;
    }

    setBusy(true);
    try {
      const res = await sendOfferAction(orgSlug, {
        applicationId,
        salaryAmount: Math.round(amount),
        salaryCurrency,
        salaryType,
        startDate: startDate || null,
        expiresInDays,
        benefitsSummaryPlain: benefits.trim() || null,
        notesPlain: notes.trim() || null,
      });
      if (!res.ok) {
        setFeedback({ type: "error", message: res.error });
        return;
      }
      setSalaryAmount("");
      setStartDate("");
      setBenefits("");
      setNotes("");
      setFeedback({ type: "success", message: t("wsFull.rightRail.offerSentSuccess") });
      await onMutated();
    } finally {
      setBusy(false);
    }
  };

  const handleWithdrawOffer = async (offerId: string) => {
    setFeedback(null);
    setBusy(true);
    try {
      const res = await withdrawOfferAction(orgSlug, { offerId });
      if (!res.ok) {
        setFeedback({ type: "error", message: res.error });
        return;
      }
      setFeedback({ type: "success", message: t("wsFull.rightRail.offerWithdrawnSuccess") });
      await onMutated();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {feedback ? (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={cn(
            "rounded-lg border p-2.5 text-xs",
            feedback.type === "error"
              ? "border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] text-[var(--status-danger-text)]"
              : "border-[var(--status-success)]/30 bg-[var(--status-success-soft)] text-[var(--status-success-text)]"
          )}
        >
          {feedback.message}
        </div>
      ) : null}

      {/* Offers List */}
      {offers.length === 0 ? (
        <div className="flex flex-col items-center gap-1.5 py-6 text-center">
          <FileCheck2
            className="h-6 w-6 text-[var(--text-muted)]"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <p className="text-xs text-[var(--text-muted)]">{t("offer.emptyState")}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {offers.map((offer) => {
            const countdown =
              offer.status === "pending" ? formatOfferCountdown(offer.expiresAt, t) : null;
            return (
              <div
                key={offer.id}
                className="flex flex-col gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-bold text-[var(--text-primary)] tabular-nums">
                    {offer.salarySummary}
                  </span>
                  <Badge variant={OFFER_STATUS_BADGE[offer.status]} className="shrink-0 text-[10px]">
                    {t(OFFER_STATUS_KEY[offer.status])}
                  </Badge>
                </div>

                {countdown ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--status-warning-text)] tabular-nums">
                      <Clock className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      {countdown.text}
                    </span>
                    {countdown.expiringSoon ? (
                      <Badge variant="warning" className="text-[10px]">
                        {t("offer.expiringSoonBadge")}
                      </Badge>
                    ) : null}
                  </div>
                ) : null}

                {offer.benefitsSummaryPlain ? (
                  <p className="whitespace-pre-wrap text-[var(--text-secondary)]">
                    <strong>{t("wsFull.rightRail.offerBenefitsPrefix")}</strong>{" "}
                    {offer.benefitsSummaryPlain}
                  </p>
                ) : null}
                {offer.notesPlain ? (
                  <p className="whitespace-pre-wrap text-[var(--text-secondary)]">
                    <strong>{t("wsFull.rightRail.offerNotesPrefix")}</strong> {offer.notesPlain}
                  </p>
                ) : null}
                {offer.candidateResponseNote ? (
                  <p className="rounded-md bg-[var(--bg-surface)] p-2 text-[var(--text-secondary)]">
                    <strong>{t("wsFull.rightRail.offerCandidateNotePrefix")}</strong>{" "}
                    {offer.candidateResponseNote}
                  </p>
                ) : null}

                {canWrite && offer.status === "pending" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    className="self-start text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)]"
                    onClick={() => void handleWithdrawOffer(offer.id)}
                  >
                    {t("offer.withdrawOfferAction")}
                  </Button>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {/* Send Offer Form (HR only) */}
      {canWrite && lifecycleState === "active" && !hasPendingOffer ? (
        <form
          onSubmit={(e) => void handleSendOffer(e)}
          className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3.5 text-xs"
        >
          <p className="font-semibold text-[var(--text-primary)]">{t("offer.sendOfferTitle")}</p>

          <div className="flex flex-col gap-1">
            <Label htmlFor="offer-salary-amount" className="text-xs">
              {t("offer.salaryAmountLabel")}
            </Label>
            <Input
              id="offer-salary-amount"
              type="text"
              inputMode="numeric"
              value={salaryAmount}
              onChange={(e) => setSalaryAmount(formatSalaryInput(e.target.value))}
              placeholder={salaryCurrency === "VND" ? "45.000.000" : "3.000"}
              className="h-9 text-xs tabular-nums"
            />
          </div>

          <div className="grid grid-cols-2 items-end gap-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="offer-currency" className="text-xs">
                {t("offer.salaryCurrencyLabel")}
              </Label>
              <select
                id="offer-currency"
                value={salaryCurrency}
                onChange={(e) => setSalaryCurrency(e.target.value as SalaryCurrency)}
                className="h-9 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-xs"
              >
                <option value="VND">VND</option>
                <option value="USD">USD</option>
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <Label htmlFor="offer-salary-type" className="text-xs">
                {t("offer.salaryTypeLabel")}
              </Label>
              <select
                id="offer-salary-type"
                value={salaryType}
                onChange={(e) => setSalaryType(e.target.value as SalaryType)}
                className="h-9 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-xs"
              >
                <option value="gross">Gross</option>
                <option value="net">Net</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 items-end gap-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="offer-start-date" className="text-xs">
                {t("offer.startDateLabel")}
              </Label>
              <Input
                id="offer-start-date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="h-9 text-xs"
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="offer-expiry-days" className="text-xs">
                {t("offer.expiryDaysLabel")}
              </Label>
              <Input
                id="offer-expiry-days"
                type="number"
                min={1}
                max={30}
                value={expiresInDays}
                onChange={(e) => setExpiresInDays(Number(e.target.value) || DEFAULT_OFFER_EXPIRY_DAYS)}
                className="h-9 text-xs tabular-nums"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="offer-benefits" className="text-xs">
              {t("offer.benefitsLabel")}
            </Label>
            <textarea
              id="offer-benefits"
              rows={2}
              value={benefits}
              onChange={(e) => setBenefits(e.target.value)}
              placeholder={t("wsFull.rightRail.offerBenefitsPlaceholder")}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2 text-xs"
            />
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="offer-notes" className="text-xs">
              {t("offer.notesLabel")}
            </Label>
            <textarea
              id="offer-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2 text-xs"
            />
          </div>

          <Button type="submit" size="sm" disabled={busy}>
            {t("offer.sendOfferAction")}
          </Button>
        </form>
      ) : null}
    </div>
  );
}

// ============================================================================
// Main Right Rail Component
// ============================================================================
export function AtsRightRail({
  orgSlug,
  memberRole,
  application,
  initialScorecards,
  initialRounds,
  initialMessages,
  initialOffers,
  assignableMembers,
  openAvailabilitySlots,
  onApplicationMutated,
}: AtsRightRailProps) {
  const t = useT();
  const canWriteHr = memberRole !== "hiring_manager";

  return (
    <aside
      aria-label={t("wsFull.rightRail.asideAria")}
      className="flex h-full min-h-0 flex-col bg-[var(--bg-surface)]"
    >
      <Tabs defaultValue="timeline" className="flex h-full min-h-0 flex-col gap-0">
        <div className="shrink-0 border-b border-[var(--border-default)] p-2">
          <TabsList className="flex w-full items-center gap-0.5 p-1">
            <TabsTrigger value="timeline" className="min-w-0 flex-auto whitespace-nowrap px-1.5 text-[11px]">
              Timeline
            </TabsTrigger>
            <TabsTrigger value="scorecard" className="min-w-0 flex-auto whitespace-nowrap px-1.5 text-[11px]">
              {t("ats.tabScorecard")}
            </TabsTrigger>
            <TabsTrigger value="interviews" className="min-w-0 flex-auto whitespace-nowrap px-1.5 text-[11px]">
              {t("ats.tabInterviews")}
            </TabsTrigger>
            <TabsTrigger value="chat" className="min-w-0 flex-auto whitespace-nowrap px-1.5 text-[11px]">
              {t("ats.tabChat")}
            </TabsTrigger>
            <TabsTrigger value="offer" className="min-w-0 flex-auto whitespace-nowrap px-1.5 text-[11px]">
              {t("ats.tabOffer")}
            </TabsTrigger>
          </TabsList>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-3.5">
          <TabsContent value="timeline">
            <TimelineTab
              orgSlug={orgSlug}
              applicationId={application.id}
              events={application.timeline}
              onMutated={onApplicationMutated}
            />
          </TabsContent>

          <TabsContent value="scorecard">
            <ScorecardTab
              orgSlug={orgSlug}
              initialSummary={initialScorecards}
              onMutated={onApplicationMutated}
            />
          </TabsContent>

          <TabsContent value="interviews">
            <InterviewsTab
              orgSlug={orgSlug}
              applicationId={application.id}
              jobTitle={application.jobTitle}
              candidateName={application.candidate.name}
              canWrite={canWriteHr}
              rounds={initialRounds}
              assignableMembers={assignableMembers}
              openAvailabilitySlots={openAvailabilitySlots}
              onMutated={onApplicationMutated}
            />
          </TabsContent>

          <TabsContent value="chat">
            <ChatTab
              orgSlug={orgSlug}
              memberRole={memberRole}
              applicationId={application.id}
              initialThread={initialMessages}
            />
          </TabsContent>

          <TabsContent value="offer">
            <OfferTab
              orgSlug={orgSlug}
              applicationId={application.id}
              lifecycleState={application.lifecycleState}
              canWrite={canWriteHr}
              offers={initialOffers}
              onMutated={onApplicationMutated}
            />
          </TabsContent>
        </div>
      </Tabs>
    </aside>
  );
}
