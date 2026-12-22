"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  FileText,
  Download,
  RefreshCw,
  LogOut,
  Building2,
  MapPin,
  Briefcase,
  CheckCircle2,
  Clock,
  Eye,
  AlertCircle,
  MessageSquareReply,
  ShieldAlert,
  Loader2,
  CircleDot,
} from "lucide-react";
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
import type { ApplicationLifecycleState } from "@/db/schema";
import {
  swapApplicationCvAction,
  withdrawApplicationAction,
  type SwapApplicationCvActionResult,
  type WithdrawApplicationActionResult,
} from "@/features/applications/actions";
import { CandidateChatPanel } from "@/features/applications/components/candidate-chat-panel";
import { CandidateInterviewPicker } from "@/features/applications/components/candidate-interview-picker";
import { CandidateInterviewPrepCard } from "@/features/applications/components/candidate-interview-prep-card";
import { CandidateOfferCard } from "@/features/applications/components/candidate-offer-card";
import type { CandidateInterviewPrepResult } from "@/features/ai/interview-prep";
import type {
  GenerateCandidateInterviewPrepActionInput,
  GenerateCandidateInterviewPrepActionResult,
} from "@/features/ai/interview-prep-actions";
import type { CandidateApplicationDetail } from "@/features/applications/queries";
import type {
  SwapApplicationCvInput,
  WithdrawApplicationInput,
} from "@/features/applications/schemas";
import type { ApplicationMessagesThreadResult } from "@/features/ats/messages/schemas";
import { respondToOfferAction } from "@/features/ats/offers/actions";
import type { OfferDto } from "@/features/ats/offers/schemas";
import type { CandidateInterviewRoundItem } from "@/features/ats/scheduling/schemas";
import type { CandidateCvItem } from "@/features/candidate/cvs/service";
import type { InFlightFreezeReasonCode } from "@/features/moderation/in-flight-guard";
import { formatVnDateTime } from "@/lib/datetime";
import { formatCityLabel } from "@/lib/locations";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface ApplicationTimelineViewProps {
  application: CandidateApplicationDetail;
  availableCvs: CandidateCvItem[];
  interviewRounds?: CandidateInterviewRoundItem[];
  offers?: OfferDto[];
  chatThread?: ApplicationMessagesThreadResult;
  initialInterviewPrep?: CandidateInterviewPrepResult | null;
  initialHasAiConsent?: boolean;
  onGenerateInterviewPrep?: (
    input: GenerateCandidateInterviewPrepActionInput,
  ) => Promise<GenerateCandidateInterviewPrepActionResult>;
  onSwapCv?: (input: SwapApplicationCvInput) => Promise<SwapApplicationCvActionResult>;
  onWithdraw?: (input: WithdrawApplicationInput) => Promise<WithdrawApplicationActionResult>;
}

function getLifecycleBadgeVariant(
  state: ApplicationLifecycleState,
): "default" | "success" | "warning" | "danger" | "secondary" {
  switch (state) {
    case "active":
      return "default";
    case "hired":
      return "success";
    case "rejected":
    case "withdrawn":
    case "offer_declined":
      return "danger";
    default:
      return "secondary";
  }
}

function formatEventTitle(eventType: string): string {
  switch (eventType) {
    case "application_submitted":
      return "Đã nộp hồ sơ ứng tuyển";
    case "application_viewed":
      return "Nhà tuyển dụng đã xem hồ sơ";
    case "cv_viewed":
      return "Nhà tuyển dụng đã xem CV";
    case "cv_updated":
      return "Đã cập nhật phiên bản CV mới";
    case "stage_changed":
      return "Chuyển vòng tuyển dụng";
    case "interview_invited":
      return "Nhận lời mời chọn lịch phỏng vấn";
    case "interview_booked":
      return "Đã chốt lịch phỏng vấn";
    case "interview_scheduled":
      return "Đã lên lịch phỏng vấn";
    case "interview_reschedule_requested":
      return "Đã gửi đề nghị đổi lịch phỏng vấn";
    case "interview_completed":
      return "Đã hoàn tất vòng phỏng vấn";
    case "interview_cancelled":
      return "Lịch phỏng vấn đã bị hủy";
    case "interview_invitation_expired":
      return "Lời mời chọn lịch phỏng vấn đã hết hạn";
    case "offer_sent":
      return "Nhận đề nghị tuyển dụng (Offer)";
    case "offer_accepted":
      return "Đã chấp nhận đề nghị tuyển dụng (Offer)";
    case "offer_declined":
      return "Đã từ chối đề nghị tuyển dụng (Offer)";
    case "offer_withdrawn":
      return "Nhà tuyển dụng đã thu hồi Offer";
    case "offer_expired":
      return "Đề nghị tuyển dụng (Offer) đã hết hạn";
    case "application_hired":
      return "Đã xác nhận nhận việc";
    case "application_rejected":
      return "Hồ sơ chưa phù hợp";
    case "application_withdrawn":
      return "Ứng viên đã rút hồ sơ";
    default:
      return eventType.replace(/_/g, " ");
  }
}

function readStringField(payload: Record<string, unknown>, key: string): string | null {
  const value = payload[key];
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function formatEventSubtitle(
  eventType: string,
  payload: Record<string, unknown> | null,
): string | null {
  if (!payload) {
    return null;
  }
  if (eventType === "cv_updated") {
    const prev = payload.previousVersionNo;
    const next = payload.newVersionNo ?? payload.cvVersionNo;
    const label = readStringField(payload, "cvLabel");
    if (typeof prev === "number" && typeof next === "number") {
      return `Phiên bản v${prev} -> v${next}${label ? ` · ${label}` : ""}`;
    }
  }
  if (eventType === "application_submitted") {
    const label = readStringField(payload, "cvLabel");
    return label ? `CV nộp: ${label}` : null;
  }
  if (eventType === "stage_changed") {
    const stageName = readStringField(payload, "toStageName");
    return stageName ? `Vòng hiện tại: ${stageName}` : null;
  }
  if (eventType === "application_withdrawn") {
    const reason = readStringField(payload, "reason");
    return reason ? `Lý do: ${reason}` : null;
  }
  if (
    eventType === "interview_invited" ||
    eventType === "interview_completed" ||
    eventType === "interview_invitation_expired"
  ) {
    const title = readStringField(payload, "title");
    return title ? `Vòng: ${title}` : null;
  }
  if (eventType === "interview_booked") {
    const title = readStringField(payload, "title");
    const scheduledStartAt = readStringField(payload, "scheduledStartAt");
    const timeLabel = scheduledStartAt
      ? formatVnDateTime(scheduledStartAt)
      : null;
    if (title && timeLabel) {
      return `${title} · ${timeLabel}`;
    }
    return title ?? timeLabel;
  }
  if (
    eventType === "interview_reschedule_requested" ||
    eventType === "interview_cancelled" ||
    eventType === "offer_withdrawn"
  ) {
    const reason = readStringField(payload, "reason") ?? readStringField(payload, "reasonPlain");
    if (reason) {
      return `Lý do: ${reason}`;
    }
    const title = readStringField(payload, "title");
    return title ? `Vòng: ${title}` : null;
  }
  if (eventType === "offer_sent") {
    const salarySummary = readStringField(payload, "salarySummary");
    return salarySummary ? `Đề nghị: ${salarySummary}` : null;
  }
  if (eventType === "offer_declined" || eventType === "offer_accepted") {
    const note = readStringField(payload, "note") ?? readStringField(payload, "candidateResponseNote");
    return note ? `Ghi chú: ${note}` : null;
  }
  return null;
}

function resolveSoftFreezeBodyText(
  reasonCode: InFlightFreezeReasonCode | null | undefined,
  fallbackMessage: string | null | undefined,
): string {
  switch (reasonCode) {
    case "ORG_SUSPENDED":
      return t("applications.softFreezeOrgSuspended");
    case "ORG_UNVERIFIED":
      return t("applications.softFreezeOrgUnverified");
    case "JOB_ADMIN_HIDDEN":
      return t("applications.softFreezeJobHidden");
    case "JOB_DELETED":
      return t("applications.softFreezeJobDeleted");
    default:
      return fallbackMessage ?? t("applications.softFreezeOrgSuspended");
  }
}

export function ApplicationTimelineView({
  application,
  availableCvs,
  interviewRounds,
  offers,
  chatThread,
  initialInterviewPrep,
  initialHasAiConsent,
  onGenerateInterviewPrep,
  onSwapCv,
  onWithdraw,
}: ApplicationTimelineViewProps) {
  const router = useRouter();
  const [lifecycleState, setLifecycleState] = React.useState(application.lifecycleState);
  const [cvVersionNo, setCvVersionNo] = React.useState(application.cvVersionNo);
  const [cvSnapshotFilename, setCvSnapshotFilename] = React.useState(
    application.cvSnapshotFilename,
  );
  const [swapOpen, setSwapOpen] = React.useState(false);
  const [selectedSwapCvId, setSelectedSwapCvId] = React.useState(
    availableCvs.find((cv) => cv.id !== application.cvSourceId)?.id ?? availableCvs[0]?.id ?? "",
  );
  const [withdrawOpen, setWithdrawOpen] = React.useState(false);
  const [withdrawReason, setWithdrawReason] = React.useState("");
  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [isPending, startTransition] = React.useTransition();

  const moderationFreeze = application.moderationFreeze;
  const isFrozenByModeration = Boolean(moderationFreeze?.isFrozen);
  const softFreezeBodyText = isFrozenByModeration
    ? resolveSoftFreezeBodyText(moderationFreeze?.reasonCode, moderationFreeze?.message)
    : null;

  // Strictly enforce In-Place CV Swap rule: active + applied stage + not frozen by moderation
  const canSwapCv =
    !isFrozenByModeration &&
    lifecycleState === "active" &&
    application.currentStageType === "applied";
  // Candidate escape hatch: always allow withdrawing an active application even when frozen
  const canWithdraw = lifecycleState === "active";

  // Post-Invite Interview Prep unlocks only when active, not frozen, AND in interview stage or has eligible round
  const canShowInterviewPrep =
    !isFrozenByModeration &&
    lifecycleState === "active" &&
    (application.currentStageType === "interview" ||
      (interviewRounds ?? []).some((round) =>
        ["awaiting_slot_pick", "scheduled", "reschedule_requested", "completed"].includes(
          round.status,
        ),
      ));

  const effectiveChatThread = React.useMemo<ApplicationMessagesThreadResult | undefined>(() => {
    if (!chatThread) {
      return undefined;
    }
    if (!isFrozenByModeration) {
      return chatThread;
    }
    if (chatThread.isReadOnly && chatThread.readOnlyReason !== null) {
      return chatThread;
    }
    return {
      ...chatThread,
      isReadOnly: true,
      readOnlyReason: chatThread.readOnlyReason ?? "moderation_frozen",
    };
  }, [chatThread, isFrozenByModeration]);

  // Double-guard: strictly render candidate_visible events only
  const visibleEvents = React.useMemo(
    () => application.events.filter((ev) => ev.visibility === "candidate_visible"),
    [application.events],
  );

  function handleConfirmSwap() {
    if (!canSwapCv || !selectedSwapCvId) {
      return;
    }
    setFeedback(null);
    startTransition(async () => {
      const runner = onSwapCv ?? swapApplicationCvAction;
      const result = await runner({
        applicationId: application.id,
        cvId: selectedSwapCvId,
      });

      if (!result.ok) {
        setFeedback({ type: "error", text: result.error });
        return;
      }

      setCvVersionNo(result.data.cvVersionNo);
      setCvSnapshotFilename(result.data.cvSnapshotFilename);
      setSwapOpen(false);
      setFeedback({
        type: "success",
        text: `Đã cập nhật CV sang phiên bản v${result.data.cvVersionNo}.`,
      });
      router.refresh();
    });
  }

  function handleConfirmWithdraw() {
    if (!canWithdraw) {
      return;
    }
    setFeedback(null);
    startTransition(async () => {
      const runner = onWithdraw ?? withdrawApplicationAction;
      const result = await runner({
        applicationId: application.id,
        reason: withdrawReason.trim() || null,
      });

      if (!result.ok) {
        setFeedback({ type: "error", text: result.error });
        return;
      }

      setLifecycleState("withdrawn");
      setWithdrawOpen(false);
      setFeedback({
        type: "success",
        text: "Đã rút hồ sơ ứng tuyển. Lịch sử tiến trình vẫn được lưu giữ minh bạch.",
      });
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Header Summary Card */}
      <Card>
        <CardContent className="flex flex-col gap-4 p-6 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={getLifecycleBadgeVariant(lifecycleState)}>
                {t(`applications.lifecycle.${lifecycleState}`)}
              </Badge>
              {application.currentStageName ? (
                <Badge variant="outline">{application.currentStageName}</Badge>
              ) : null}
              {application.source === "talent_invite" ? (
                <Badge variant="secondary">Từ lời mời Talent Pool</Badge>
              ) : null}
            </div>

            <h1 className="mt-2.5 text-xl font-bold tracking-[-0.01em] text-[var(--text-primary)] sm:text-2xl">
              <Link
                href={`/jobs/${application.jobSlug}`}
                className="transition-colors duration-150 hover:text-[var(--accent-primary)]"
              >
                {application.jobTitle}
              </Link>
            </h1>

            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-[var(--text-secondary)]">
              <Link
                href={`/companies/${application.organizationSlug}`}
                className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)]"
              >
                <Building2 className="h-4 w-4 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
                <span>{application.organizationName}</span>
              </Link>
              <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                <MapPin className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>
                  {formatCityLabel(application.jobCitySlug)} ·{" "}
                  {t(`jobs.workingForms.${application.jobWorkingForm}`)}
                </span>
              </span>
              <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                <Briefcase className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>{t(`jobs.levels.${application.jobLevel}`)}</span>
              </span>
            </div>
          </div>

          <div className="shrink-0 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 py-3 sm:text-right">
            <p className="text-xs text-[var(--text-muted)]">Mức lương vị trí</p>
            <p className="mt-0.5 text-base font-semibold tabular-nums text-[var(--status-success-text)]">
              {application.salarySummary}
            </p>
            <p className="mt-1 text-[11px] tabular-nums text-[var(--text-muted)]">
              Nộp ngày {formatVnDateTime(application.createdAt)}
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Moderation Soft Freeze Alert Banner */}
      {isFrozenByModeration && softFreezeBodyText ? (
        <div
          role="alert"
          data-testid="application-soft-freeze-banner"
          className="flex items-start gap-3 rounded-xl border border-[var(--status-danger)]/35 bg-[var(--status-danger-soft)] p-4 text-sm text-[var(--status-danger-text)]"
        >
          <ShieldAlert
            className="mt-0.5 h-5 w-5 shrink-0"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold">{t("applications.softFreezeBannerTitle")}</p>
            <p className="leading-relaxed">{softFreezeBodyText}</p>
            <p className="text-xs opacity-90">{t("applications.softFreezeEscapeHatchHint")}</p>
          </div>
        </div>
      ) : null}

      {feedback ? (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          aria-live="polite"
          className={cn(
            "flex items-start gap-2 rounded-xl border p-4 text-sm",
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

      {/* Prominent Timed Offer Card above timeline when offers exist */}
      {offers && offers.length > 0 ? (
        <CandidateOfferCard
          offers={offers}
          onRespond={
            isFrozenByModeration
              ? async (input) => {
                  if (input.decision === "accept") {
                    return {
                      ok: false,
                      error:
                        softFreezeBodyText ??
                        "Doanh nghiệp hoặc tin tuyển dụng đang tạm đóng băng kiểm duyệt nên tạm thời không thể chấp nhận Offer.",
                      code: "OFFER_FROZEN_BY_MODERATION",
                      statusCode: 403,
                    };
                  }
                  return respondToOfferAction(input);
                }
              : undefined
          }
          onLifecycleChange={(nextState) => setLifecycleState(nextState)}
        />
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left 8 cols: Interviews, Transparent Vertical Timeline, Chat & Summaries */}
        <div className="flex flex-col gap-6 lg:col-span-8">
          {interviewRounds && interviewRounds.length > 0 ? (
            <fieldset disabled={isFrozenByModeration} className="m-0 min-w-0 border-0 p-0">
              <CandidateInterviewPicker
                rounds={interviewRounds}
                jobTitle={application.jobTitle}
                organizationName={application.organizationName}
                onSelectSlot={
                  isFrozenByModeration
                    ? async () => ({
                        ok: false,
                        error:
                          softFreezeBodyText ??
                          "Doanh nghiệp hoặc tin tuyển dụng đang tạm đóng băng kiểm duyệt nên không thể chọn lịch phỏng vấn.",
                        code: "INTERVIEW_FROZEN_BY_MODERATION",
                        statusCode: 403,
                      })
                    : undefined
                }
                onRequestReschedule={
                  isFrozenByModeration
                    ? async () => ({
                        ok: false,
                        error:
                          softFreezeBodyText ??
                          "Doanh nghiệp hoặc tin tuyển dụng đang tạm đóng băng kiểm duyệt nên không thể yêu cầu đổi lịch phỏng vấn.",
                        code: "INTERVIEW_FROZEN_BY_MODERATION",
                        statusCode: 403,
                      })
                    : undefined
                }
              />
            </fieldset>
          ) : null}

          {canShowInterviewPrep ? (
            <CandidateInterviewPrepCard
              applicationId={application.id}
              initialPrep={initialInterviewPrep}
              initialHasAiConsent={initialHasAiConsent}
              onGeneratePrep={onGenerateInterviewPrep}
            />
          ) : null}

          <Card data-testid="application-read-receipt-card">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Eye
                    className="h-4 w-4 text-[var(--accent-sky)]"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>{t("applications.readReceiptCardTitle")}</span>
                </CardTitle>
                {application.firstViewedAt !== null ? (
                  <Badge variant="sky" data-testid="read-receipt-status-badge">
                    <Eye className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                    <span>{t("applications.readReceiptViewed")}</span>
                  </Badge>
                ) : lifecycleState === "active" ? (
                  <Badge
                    variant="outline"
                    data-testid="read-receipt-status-badge"
                    className="text-[var(--text-muted)]"
                  >
                    <Clock className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                    <span>{t("applications.readReceiptPending")}</span>
                  </Badge>
                ) : null}
              </div>
            </CardHeader>
            <CardContent className="grid gap-3 pt-0 sm:grid-cols-2">
              <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/70 p-3">
                <p className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                  <Eye className="h-3.5 w-3.5 text-[var(--accent-sky)]" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("applications.readReceiptFirstViewedLabel")}</span>
                </p>
                <p
                  data-testid="read-receipt-first-viewed"
                  className="mt-1 text-sm font-semibold tabular-nums text-[var(--text-primary)]"
                >
                  {application.firstViewedAt
                    ? formatVnDateTime(application.firstViewedAt)
                    : t("applications.readReceiptNotYet")}
                </p>
              </div>
              <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/70 p-3">
                <p className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                  <MessageSquareReply
                    className="h-3.5 w-3.5 text-[var(--accent-primary)]"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>{t("applications.readReceiptFirstRespondedLabel")}</span>
                </p>
                <p
                  data-testid="read-receipt-first-responded"
                  className="mt-1 text-sm font-semibold tabular-nums text-[var(--text-primary)]"
                >
                  {application.firstRespondedAt
                    ? formatVnDateTime(application.firstRespondedAt)
                    : t("applications.readReceiptNotYet")}
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Clock className="h-4 w-4 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("applications.timelineTitle")}</span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {visibleEvents.length === 0 ? (
                <p className="text-sm text-[var(--text-muted)]">Chưa có sự kiện nào được ghi nhận.</p>
              ) : (
                <ol className="relative flex flex-col gap-5 border-l border-[var(--border-default)] pl-6">
                  {visibleEvents.map((ev, index) => {
                    const isLatest = index === visibleEvents.length - 1;
                    const subtitle = formatEventSubtitle(ev.eventType, ev.payloadJson);
                    return (
                      <li key={ev.id} className="relative">
                        <span
                          aria-hidden="true"
                          className={cn(
                            "absolute -left-[31px] top-1 flex h-4 w-4 items-center justify-center rounded-full border",
                            isLatest
                              ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                              : "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-muted)]",
                          )}
                        >
                          <CircleDot className="h-2.5 w-2.5" strokeWidth={2} />
                        </span>
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <p className="text-sm font-semibold text-[var(--text-primary)]">
                            {formatEventTitle(ev.eventType)}
                          </p>
                          <time className="text-xs tabular-nums text-[var(--text-muted)]">
                            {formatVnDateTime(ev.createdAt)}
                          </time>
                        </div>
                        {subtitle ? (
                          <p className="mt-1 text-xs text-[var(--text-secondary)]">{subtitle}</p>
                        ) : null}
                      </li>
                    );
                  })}
                </ol>
              )}
            </CardContent>
          </Card>

          {/* 1-1 Realtime Chat Panel */}
          {effectiveChatThread ? (
            <CandidateChatPanel
              applicationId={application.id}
              initialThread={effectiveChatThread}
              organizationName={application.organizationName}
            />
          ) : null}

          {/* Rejection note if rejected */}
          {lifecycleState === "rejected" && application.rejectionNotePlain ? (
            <Card className="border-[var(--status-danger)]/30">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-[var(--status-danger-text)]">
                  Phản hồi từ nhà tuyển dụng
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-secondary)]">
                  {application.rejectionNotePlain}
                </p>
              </CardContent>
            </Card>
          ) : null}

          {/* Screening Answers Summary */}
          {application.screeningAnswers.length > 0 ? (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">{t("apply.screeningQuestionsTitle")}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {application.screeningAnswers.map((item, idx) => (
                  <div
                    key={item.questionId}
                    className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3.5 text-sm"
                  >
                    <p className="font-medium text-[var(--text-primary)]">
                      <span className="mr-1.5 text-xs text-[var(--text-muted)]">
                        {idx + 1}.
                      </span>
                      {item.questionText}
                    </p>
                    <p className="mt-1 text-xs text-[var(--text-secondary)]">
                      Trả lời:{" "}
                      <span className="font-medium text-[var(--text-primary)]">
                        {item.answer === null
                          ? "Không trả lời"
                          : item.answer === "yes" || item.answer === true
                            ? "Có"
                            : item.answer === "no" || item.answer === false
                              ? "Không"
                              : String(item.answer)}
                      </span>
                    </p>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}

          {/* Cover Letter Summary */}
          {application.coverLetter ? (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">{t("apply.coverLetterLabel")}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-secondary)]">
                  {application.coverLetter}
                </p>
              </CardContent>
            </Card>
          ) : null}
        </div>

        {/* Right 4 cols: CV Snapshot & Actions */}
        <aside className="flex flex-col gap-4 lg:col-span-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center justify-between gap-2 text-sm">
                <span className="inline-flex items-center gap-1.5">
                  <FileText className="h-4 w-4 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("applications.cvVersionLabel", { version: cvVersionNo })}</span>
                </span>
                <Badge variant="outline" className="tabular-nums">
                  v{cvVersionNo}
                </Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <p className="truncate text-xs text-[var(--text-secondary)]">
                {cvSnapshotFilename ?? "snapshot.pdf"}
              </p>

              {application.hasCvSnapshot ? (
                <a
                  href={`/api/candidate/applications/${application.id}/cv`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(buttonVariants({ variant: "outline", size: "sm" }), "min-h-[40px] w-full")}
                >
                  <Download className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("applications.downloadSnapshot")}</span>
                </a>
              ) : null}

              <div className="border-t border-[var(--border-default)] pt-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setSwapOpen(true)}
                  disabled={!canSwapCv || availableCvs.length === 0 || isPending}
                  className="min-h-[40px] w-full"
                >
                  <RefreshCw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("applications.swapCvAction")}</span>
                </Button>
                <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
                  {isFrozenByModeration
                    ? t("applications.softFreezeBannerTitle")
                    : canSwapCv
                      ? t("applications.swapCvHint")
                      : t("applications.swapCvDisabled")}
                </p>
              </div>

              {canWithdraw ? (
                <div className="border-t border-[var(--border-default)] pt-3">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setWithdrawOpen(true)}
                    disabled={isPending}
                    className="min-h-[40px] w-full border-[var(--status-danger)]/30 text-[var(--status-danger-text)] hover:bg-[var(--status-danger-soft)]"
                  >
                    <LogOut className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    <span>{t("applications.withdrawAction")}</span>
                  </Button>
                </div>
              ) : null}
            </CardContent>
          </Card>
        </aside>
      </div>

      {/* In-Place CV Swap Dialog */}
      <Dialog open={swapOpen} onOpenChange={setSwapOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("applications.swapCvAction")}</DialogTitle>
            <DialogDescription>{t("applications.swapCvHint")}</DialogDescription>
          </DialogHeader>

          <div className="mt-4 flex flex-col gap-2">
            {availableCvs.map((cv) => (
              <label
                key={cv.id}
                className={cn(
                  "flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-sm transition-colors duration-150",
                  selectedSwapCvId === cv.id
                    ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]/50"
                    : "border-[var(--border-default)] hover:border-[var(--border-strong)]",
                )}
              >
                <input
                  type="radio"
                  name="swapCvId"
                  value={cv.id}
                  checked={selectedSwapCvId === cv.id}
                  onChange={() => setSelectedSwapCvId(cv.id)}
                  className="mt-1 h-4 w-4 accent-[var(--accent-primary)]"
                />
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-[var(--text-primary)]">{cv.label}</p>
                  <p className="truncate text-xs text-[var(--text-muted)]">{cv.originalFilename}</p>
                </div>
              </label>
            ))}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setSwapOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              onClick={handleConfirmSwap}
              disabled={!selectedSwapCvId || isPending}
            >
              {isPending ? (
                <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" strokeWidth={1.75} aria-hidden="true" />
              ) : null}
              <span>{t("common.confirm")}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Soft Withdraw Confirmation Dialog */}
      <Dialog open={withdrawOpen} onOpenChange={setWithdrawOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("applications.withdrawDialogTitle")}</DialogTitle>
            <DialogDescription>{t("applications.withdrawCooldownNote")}</DialogDescription>
          </DialogHeader>

          <div className="mt-4 flex flex-col gap-1.5">
            <label
              htmlFor="withdraw-reason"
              className="text-xs font-medium text-[var(--text-primary)]"
            >
              {t("applications.withdrawReasonLabel")}
            </label>
            <textarea
              id="withdraw-reason"
              rows={3}
              maxLength={500}
              value={withdrawReason}
              onChange={(event) => setWithdrawReason(event.target.value)}
              placeholder="VD: Đã nhận được đề nghị phù hợp hơn..."
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20"
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setWithdrawOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmWithdraw}
              disabled={isPending}
            >
              {isPending ? (
                <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" strokeWidth={1.75} aria-hidden="true" />
              ) : null}
              <span>{t("applications.withdrawAction")}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
