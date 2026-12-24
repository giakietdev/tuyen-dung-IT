"use client";

import * as React from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Info,
  Loader2,
  Mail,
  PanelRightOpen,
  Phone,
  RotateCcw,
  UserX,
  Wand2,
} from "lucide-react";
import { Badge, type BadgeProps } from "@/components/ui/badge";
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
import { Label } from "@/components/ui/label";
import type { ApplicationLifecycleState, OrgRole } from "@/db/schema";
import {
  REJECTION_DRAFT_TONES,
  type HrDraftSource,
  type RejectionDraftTone,
} from "@/features/ai/hr-message-drafter-types";
import { draftPoliteRejectionNoteAction } from "@/features/ai/hr-message-drafter-actions";
import {
  moveApplicationStageAction,
  rejectApplicationAction,
} from "@/features/ats/applicants/actions";
import type { WorkspaceApplicationDetail } from "@/features/ats/applicants/queries";
import { AtsAiScreeningCard } from "@/features/ats/components/ats-ai-screening-card";
import {
  REJECTION_REASON_CODES,
  type RejectionReasonCode,
} from "@/lib/constants";
import { useT } from "@/components/i18n/locale-provider";
import {
  createTranslator,
  DEFAULT_LOCALE,
  type MessageKey,
  type Translator,
} from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface AtsCvPaneProps {
  orgSlug: string;
  memberRole: OrgRole;
  application: WorkspaceApplicationDetail | null;
  onApplicationMutated: () => void | Promise<void>;
  onOpenRightRail?: () => void;
  onBackToList?: () => void;
  rejectOpen?: boolean;
  onRejectOpenChange?: (open: boolean) => void;
}

const MAX_REJECTION_NOTE_LENGTH = 1000;

const LIFECYCLE_BADGE_VARIANT: Record<ApplicationLifecycleState, BadgeProps["variant"]> = {
  active: "default",
  hired: "success",
  rejected: "danger",
  withdrawn: "secondary",
  offer_declined: "warning",
};

const REJECT_TONE_LABEL_KEYS: Record<RejectionDraftTone, MessageKey> = {
  warm: "aiDrafter.rejectTones.warm",
  concise: "aiDrafter.rejectTones.concise",
  constructive: "aiDrafter.rejectTones.constructive",
};

const LIFECYCLE_LABEL_KEY: Record<ApplicationLifecycleState, MessageKey> = {
  active: "applications.lifecycle.active",
  hired: "applications.lifecycle.hired",
  rejected: "applications.lifecycle.rejected",
  withdrawn: "applications.lifecycle.withdrawn",
  offer_declined: "applications.lifecycle.offer_declined",
};

const REJECTION_REASON_LABEL_KEYS: Record<RejectionReasonCode, MessageKey> = {
  skills_mismatch: "wsFull.rejectionReasons.skills_mismatch",
  experience_gap: "wsFull.rejectionReasons.experience_gap",
  culture_fit: "wsFull.rejectionReasons.culture_fit",
  salary_mismatch: "wsFull.rejectionReasons.salary_mismatch",
  position_filled: "wsFull.rejectionReasons.position_filled",
  knockout_failed: "wsFull.rejectionReasons.knockout_failed",
  other: "wsFull.rejectionReasons.other",
};

const DEFAULT_TRANSLATOR = createTranslator(DEFAULT_LOCALE);

export function formatScreeningAnswer(
  answer: string | number | boolean | null | undefined,
  t: Translator = DEFAULT_TRANSLATOR,
): string {
  if (answer === null || answer === undefined) {
    return t("wsFull.common.unanswered");
  }
  if (typeof answer === "boolean") {
    return answer ? t("wsFull.common.yes") : t("wsFull.common.no");
  }
  if (typeof answer === "string") {
    const normalized = answer.trim().toLowerCase();
    if (normalized === "yes" || normalized === "true") {
      return t("wsFull.common.yes");
    }
    if (normalized === "no" || normalized === "false") {
      return t("wsFull.common.no");
    }
    return answer.trim() || t("wsFull.common.unanswered");
  }
  return String(answer);
}

export function AtsCvPane({
  orgSlug,
  memberRole,
  application,
  onApplicationMutated,
  onOpenRightRail,
  onBackToList,
  rejectOpen: controlledRejectOpen,
  onRejectOpenChange,
}: AtsCvPaneProps) {
  const t = useT();
  const [stageOverride, setStageOverride] = React.useState<string | null>(null);
  const [stageBusy, setStageBusy] = React.useState(false);
  const [pdfLoadedUrl, setPdfLoadedUrl] = React.useState<string | null>(null);
  const [pdfErroredUrl, setPdfErroredUrl] = React.useState<string | null>(null);
  const [uncontrolledRejectOpen, setUncontrolledRejectOpen] = React.useState(false);
  const rejectOpen =
    controlledRejectOpen !== undefined ? controlledRejectOpen : uncontrolledRejectOpen;
  const [rejectReason, setRejectReason] = React.useState<RejectionReasonCode | "">("");
  const [rejectNote, setRejectNote] = React.useState("");
  const [rejectTone, setRejectTone] = React.useState<RejectionDraftTone>("warm");
  const [rejectDrafting, setRejectDrafting] = React.useState(false);
  const [rejectDraftSource, setRejectDraftSource] = React.useState<HrDraftSource | null>(null);
  const [rejectDraftHint, setRejectDraftHint] = React.useState<string | null>(null);
  const [previousRejectNote, setPreviousRejectNote] = React.useState<string | null>(null);
  const [rejectError, setRejectError] = React.useState<string | null>(null);
  const [rejectBusy, setRejectBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const selectedStageId = stageOverride ?? application?.currentStageId ?? "";
  const resolvedCvUrl = application
    ? application.cvSnapshotUrl
      ? application.cvSnapshotUrl
      : `/api/workspace/${orgSlug}/applications/${application.id}/cv`
    : null;

  const pdfLoaded = Boolean(resolvedCvUrl) && pdfLoadedUrl === resolvedCvUrl;
  const pdfErrored = Boolean(resolvedCvUrl) && pdfErroredUrl === resolvedCvUrl;

  const currentAppId = application?.id ?? null;
  const [trackedAppId, setTrackedAppId] = React.useState<string | null>(currentAppId);
  if (trackedAppId !== currentAppId) {
    setTrackedAppId(currentAppId);
    setUncontrolledRejectOpen(false);
    setRejectReason("");
    setRejectNote("");
    setRejectTone("warm");
    setRejectDrafting(false);
    setRejectDraftSource(null);
    setRejectDraftHint(null);
    setPreviousRejectNote(null);
    setRejectError(null);
  }

  // Fallback timer so PDF loading overlay never gets stuck if Chromium/Safari skips iframe.onLoad
  React.useEffect(() => {
    if (!application?.hasCvSnapshot || !resolvedCvUrl) {
      return;
    }
    const timeoutId = window.setTimeout(() => {
      setPdfLoadedUrl(resolvedCvUrl);
    }, 1800);
    return () => window.clearTimeout(timeoutId);
  }, [application?.id, application?.hasCvSnapshot, resolvedCvUrl]);

  if (!application) {
    return (
      <section
        aria-label={t("wsFull.cvPane.sectionAria")}
        className="flex h-full flex-col items-center justify-center gap-3 bg-[var(--bg-canvas)] p-8 text-center"
      >
        <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-muted)]">
          <FileText className="h-6 w-6" strokeWidth={1.5} aria-hidden="true" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            {t("wsFull.cvPane.emptyTitle")}
          </h2>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            {t("wsFull.cvPane.emptyDescription")}
          </p>
        </div>
      </section>
    );
  }

  const isHiringManager = memberRole === "hiring_manager";
  const canMutateStage = !isHiringManager && application.permissions.canMoveStage;
  const canReject = !isHiringManager && application.permissions.canReject;
  const movableStages = application.stages.filter(
    (s) => s.stageType !== "hired" && s.stageType !== "rejected" && s.stageType !== "withdrawn"
  );
  const cvUrl = resolvedCvUrl ?? `/api/workspace/${orgSlug}/applications/${application.id}/cv`;

  const handleStageChange = async (nextStageId: string) => {
    if (!nextStageId || nextStageId === application.currentStageId) {
      return;
    }
    setFeedback(null);
    setStageBusy(true);
    setStageOverride(nextStageId);
    try {
      const res = await moveApplicationStageAction(orgSlug, {
        applicationId: application.id,
        targetStageId: nextStageId,
      });
      if (!res.ok) {
        setStageOverride(null);
        setFeedback({ type: "error", message: res.error });
        return;
      }
      setFeedback({
        type: "success",
        message: t("wsFull.cvPane.stageMovedSuccess", { stageName: res.data.toStageName }),
      });
      await onApplicationMutated();
    } finally {
      setStageBusy(false);
    }
  };

  const resetRejectDialogState = () => {
    setRejectReason("");
    setRejectNote("");
    setRejectTone("warm");
    setRejectDrafting(false);
    setRejectDraftSource(null);
    setRejectDraftHint(null);
    setPreviousRejectNote(null);
    setRejectError(null);
  };

  const handleRejectOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      resetRejectDialogState();
    }
    if (controlledRejectOpen === undefined) {
      setUncontrolledRejectOpen(nextOpen);
    }
    onRejectOpenChange?.(nextOpen);
  };

  const handleDraftRejectionNote = async () => {
    if (rejectDrafting || rejectBusy) {
      return;
    }
    setRejectError(null);
    setRejectDraftHint(null);

    if (!rejectReason) {
      setRejectDraftHint(t("aiDrafter.rejectSelectReasonHint"));
      return;
    }

    setRejectDrafting(true);
    try {
      const res = await draftPoliteRejectionNoteAction(orgSlug, {
        applicationId: application.id,
        rejectionReasonCode: rejectReason,
        tone: rejectTone,
        hrHint: rejectNote.trim() ? rejectNote.trim().slice(0, 200) : undefined,
      });

      if (!res.ok) {
        setRejectError(res.error);
        return;
      }

      setPreviousRejectNote(rejectNote);
      setRejectNote(res.data.messagePlain);
      setRejectDraftSource(res.data.source);
    } catch {
      setRejectError(t("wsFull.rejectionReasons.draftError"));
    } finally {
      setRejectDrafting(false);
    }
  };

  const handleUndoRejectDraft = () => {
    if (previousRejectNote === null) {
      return;
    }
    setRejectNote(previousRejectNote);
    setPreviousRejectNote(null);
    setRejectDraftSource(null);
  };

  const handleRejectSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setRejectError(null);

    if (!rejectReason) {
      setRejectError(t("wsFull.rejectionReasons.selectRequired"));
      return;
    }
    if (rejectNote.trim().length > MAX_REJECTION_NOTE_LENGTH) {
      setRejectError(t("wsFull.rejectionReasons.noteMaxLength"));
      return;
    }

    setRejectBusy(true);
    try {
      const res = await rejectApplicationAction(orgSlug, {
        applicationId: application.id,
        rejectionReasonCode: rejectReason,
        rejectionNotePlain: rejectNote.trim() || null,
      });
      if (!res.ok) {
        setRejectError(res.error);
        return;
      }
      handleRejectOpenChange(false);
      setFeedback({
        type: "success",
        message: t("wsFull.cvPane.rejectedSuccess"),
      });
      await onApplicationMutated();
    } finally {
      setRejectBusy(false);
    }
  };

  return (
    <section
      aria-label={t("wsFull.cvPane.sectionAria")}
      className="flex h-full min-h-0 flex-col bg-[var(--bg-canvas)]"
    >
      {/* Candidate Header & Quick Actions */}
      <div className="shrink-0 border-b border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3.5 sm:px-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              {onBackToList ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onBackToList}
                  className="min-h-[40px] lg:hidden"
                >
                  <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("ats.backToList")}</span>
                </Button>
              ) : null}

              <h2 className="truncate text-lg font-bold tracking-[-0.015em] text-[var(--text-primary)]">
                {application.candidate.name}
              </h2>

              <Badge variant={LIFECYCLE_BADGE_VARIANT[application.lifecycleState]}>
                {t(LIFECYCLE_LABEL_KEY[application.lifecycleState])}
              </Badge>

              {application.knockoutFailed ? (
                <Badge variant="danger">
                  <AlertTriangle className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("ats.knockoutFailedBadge")}</span>
                </Badge>
              ) : null}
            </div>

            {application.candidate.headline ? (
              <p className="text-sm text-[var(--text-secondary)]">
                {application.candidate.headline}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1">
                <Mail className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                {application.candidate.email}
              </span>
              {application.candidate.phone ? (
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Phone className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  {application.candidate.phone}
                </span>
              ) : null}
              {application.candidate.yearsOfExperience !== null ? (
                <span className="tabular-nums">
                  {t("wsFull.cvPane.yearsExperience", {
                    years: application.candidate.yearsOfExperience,
                  })}
                </span>
              ) : null}
              {application.candidate.githubUrl ? (
                <a
                  href={application.candidate.githubUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[var(--accent-sky-hover)] hover:text-[var(--accent-sky-text)] hover:underline"
                >
                  <Globe className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                  GitHub
                </a>
              ) : null}
              {application.candidate.linkedinUrl ? (
                <a
                  href={application.candidate.linkedinUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[var(--accent-sky-hover)] hover:text-[var(--accent-sky-text)] hover:underline"
                >
                  <Globe className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                  LinkedIn
                </a>
              ) : null}
            </div>
          </div>

          {/* Right-side controls */}
          <div className="flex flex-wrap items-center gap-2">
            {!isHiringManager ? (
              <>
                <div className="flex items-center gap-1.5">
                  <Label htmlFor="ats-stage-select" className="sr-only">
                    {t("ats.moveStageLabel")}
                  </Label>
                  <select
                    id="ats-stage-select"
                    aria-label={t("ats.moveStageLabel")}
                    value={selectedStageId}
                    disabled={!canMutateStage || stageBusy}
                    onChange={(event) => void handleStageChange(event.target.value)}
                    className="h-9 min-h-[40px] rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-sm font-medium text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 xl:min-h-[36px]"
                  >
                    {movableStages.map((stage) => (
                      <option key={stage.id} value={stage.id}>
                        {stage.name}
                      </option>
                    ))}
                  </select>
                </div>

                {canReject ? (
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    onClick={() => handleRejectOpenChange(true)}
                    className="min-h-[40px] xl:min-h-[36px]"
                  >
                    <UserX className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    <span>{t("ats.rejectAction")}</span>
                  </Button>
                ) : null}
              </>
            ) : null}

            {onOpenRightRail ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onOpenRightRail}
                className="min-h-[40px] xl:hidden"
              >
                <PanelRightOpen className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("ats.openActionRail")}</span>
              </Button>
            ) : null}
          </div>
        </div>

        {isHiringManager ? (
          <div
            role="status"
            data-testid="hm-readonly-notice"
            className="mt-3 flex items-start gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-secondary)]"
          >
            <Info
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-sky)]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>{t("ats.hiringManagerReadOnlyNotice")}</span>
          </div>
        ) : null}

        {feedback ? (
          <div
            role={feedback.type === "error" ? "alert" : "status"}
            className={cn(
              "mt-3 flex items-start gap-2 rounded-lg border px-3 py-2 text-xs",
              feedback.type === "error"
                ? "border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] text-[var(--status-danger-text)]"
                : "border-[var(--status-success)]/30 bg-[var(--status-success-soft)] text-[var(--status-success-text)]"
            )}
          >
            {feedback.type === "error" ? (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>{feedback.message}</span>
          </div>
        ) : null}
      </div>

      {/* Scrollable Body */}
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
        <div className="flex flex-col gap-5">
          {application.lifecycleState === "rejected" && application.rejectionReasonLabel ? (
            <div className="rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] p-3.5 text-sm text-[var(--status-danger-text)]">
              <p className="font-semibold">
                {t("wsFull.cvPane.rejectedBanner", {
                  reason: application.rejectionReasonLabel,
                })}
              </p>
              {application.rejectionNotePlain ? (
                <p className="mt-1 whitespace-pre-wrap text-xs">{application.rejectionNotePlain}</p>
              ) : null}
            </div>
          ) : null}

          {/* Embedded PDF Viewer — light Architectural Zinc technical paper frame */}
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
              <div className="flex min-w-0 items-center gap-2">
                <FileText
                  className="h-4 w-4 shrink-0 text-[var(--accent-sky)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <CardTitle className="truncate text-sm">{t("ats.cvSnapshotTitle")}</CardTitle>
                <Badge variant="sky" className="shrink-0 text-[11px] tabular-nums">
                  v{application.cvVersionNo}
                </Badge>
              </div>

              {application.hasCvSnapshot ? (
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <a
                    href={cvUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={buttonVariants({ variant: "outline", size: "sm" })}
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-[var(--accent-sky)]" strokeWidth={1.75} aria-hidden="true" />
                    <span>{t("ats.openCvNewTab")}</span>
                  </a>
                  <a
                    href={cvUrl}
                    download={application.cvSnapshotFilename ?? `cv-v${application.cvVersionNo}.pdf`}
                    className={buttonVariants({ variant: "outline", size: "sm" })}
                    aria-label={t("wsFull.cvPane.downloadPdfAria")}
                  >
                    <Download className="h-3.5 w-3.5 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
                    <span className="hidden sm:inline">{t("wsFull.cvPane.downloadPdfShort")}</span>
                  </a>
                </div>
              ) : null}
            </CardHeader>

            <CardContent className="pt-0">
              {application.hasCvSnapshot ? (
                <div className="overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]">
                  {/* Mobile fallback card: mobile browsers do not render inline PDF iframes */}
                  <div
                    data-testid="mobile-pdf-fallback"
                    className="flex flex-col items-center justify-center gap-3 bg-[var(--bg-subtle)] px-5 py-8 text-center md:hidden"
                  >
                    <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--accent-sky)] shadow-[0_1px_2px_rgba(9,9,11,0.06)]">
                      <FileText className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-[var(--text-primary)]">
                        {t("wsFull.cvPane.mobilePdfTitle")}
                      </p>
                      <p className="mt-1 text-xs text-[var(--text-muted)]">
                        {t("wsFull.cvPane.mobilePdfHint")}
                      </p>
                    </div>
                    <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
                      <a
                        href={cvUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={cn(
                          buttonVariants({ variant: "default", size: "sm" }),
                          "min-h-[40px] w-full sm:w-auto",
                        )}
                      >
                        <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        <span>{t("ats.openCvNewTab")}</span>
                      </a>
                      <a
                        href={cvUrl}
                        download={application.cvSnapshotFilename ?? `cv-v${application.cvVersionNo}.pdf`}
                        className={cn(
                          buttonVariants({ variant: "outline", size: "sm" }),
                          "min-h-[40px] w-full sm:w-auto",
                        )}
                      >
                        <Download className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        <span>{t("wsFull.cvPane.downloadPdfFull")}</span>
                      </a>
                    </div>
                  </div>

                  {/* Desktop inline PDF viewer with 1800ms overlay fallback */}
                  <div className="relative hidden min-h-[520px] bg-[var(--bg-subtle)] md:block">
                    {!pdfLoaded && !pdfErrored ? (
                      <div
                        role="status"
                        data-testid="pdf-loading-overlay"
                        className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-2.5 bg-[var(--bg-subtle)] px-6 text-center"
                      >
                        <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--accent-sky)] shadow-[0_1px_2px_rgba(9,9,11,0.06)]">
                          <Loader2
                            className="h-5 w-5 motion-safe:animate-spin"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        </div>
                        <p className="text-sm font-medium text-[var(--text-primary)]">
                          {t("wsFull.cvPane.pdfLoadingTitle")}
                        </p>
                        <p className="max-w-xs text-xs text-[var(--text-muted)]">
                          {t("wsFull.cvPane.pdfLoadingHint", {
                            openAction: t("ats.openCvNewTab"),
                            downloadAction: t("wsFull.cvPane.downloadPdfShort"),
                          })}
                        </p>
                      </div>
                    ) : null}

                    {pdfErrored ? (
                      <div className="flex h-[520px] flex-col items-center justify-center gap-3 bg-[var(--bg-subtle)] px-6 text-center">
                        <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--accent-coral)]">
                          <FileText className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                        </div>
                        <div>
                          <p className="text-sm font-semibold text-[var(--text-primary)]">
                            {t("wsFull.cvPane.pdfErrorTitle")}
                          </p>
                          <p className="mt-1 text-xs text-[var(--text-muted)]">
                            {t("wsFull.cvPane.pdfErrorHint")}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center justify-center gap-2">
                          <a
                            href={cvUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={buttonVariants({ variant: "default", size: "sm" })}
                          >
                            <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            <span>{t("ats.openCvNewTab")}</span>
                          </a>
                          <a
                            href={cvUrl}
                            download={application.cvSnapshotFilename ?? `cv-v${application.cvVersionNo}.pdf`}
                            className={buttonVariants({ variant: "outline", size: "sm" })}
                          >
                            <Download className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            <span>{t("wsFull.cvPane.downloadPdfFull")}</span>
                          </a>
                        </div>
                      </div>
                    ) : (
                      <iframe
                        src={cvUrl}
                        title={`CV PDF - ${application.candidate.name}`}
                        onLoad={() => setPdfLoadedUrl(cvUrl)}
                        onError={() => setPdfErroredUrl(cvUrl)}
                        className="block h-[520px] w-full bg-[var(--bg-subtle)]"
                      />
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-muted)]">
                    <span className="truncate font-mono text-[11px] text-[var(--text-secondary)]">
                      {application.cvSnapshotFilename ?? `cv-v${application.cvVersionNo}.pdf`}
                    </span>
                    <span className="shrink-0">{t("wsFull.cvPane.immutableSnapshotNote")}</span>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)] py-12 text-center">
                  <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-muted)]">
                    <FileText className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
                  </div>
                  <p className="text-sm font-medium text-[var(--text-primary)]">
                    {t("wsFull.cvPane.snapshotUnavailableTitle")}
                  </p>
                  <p className="max-w-sm text-xs text-[var(--text-muted)]">
                    {t("wsFull.cvPane.snapshotUnavailableHint")}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Screening Questions & Answers */}
          {application.screeningAnswers.length > 0 ? (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm">{t("ats.screeningAnswersTitle")}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 pt-0">
                {application.screeningAnswers.map((item) => (
                  <div
                    key={item.questionId}
                    className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="text-sm font-medium text-[var(--text-primary)]">
                        {item.questionText}
                      </p>
                      {item.isKnockout ? (
                        item.passedKnockout === false ? (
                          <Badge variant="danger">
                            <AlertTriangle className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                            <span>{t("ats.knockoutFailedBadge")}</span>
                          </Badge>
                        ) : (
                          <Badge variant="success">
                            <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                            <span>{t("ats.knockoutPassedBadge")}</span>
                          </Badge>
                        )
                      ) : null}
                    </div>
                    <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
                      {t("wsFull.cvPane.answerLabel")}{" "}
                      <span className="font-medium text-[var(--text-primary)]">
                        {formatScreeningAnswer(item.answer, t)}
                      </span>
                    </p>
                    {item.isKnockout && item.knockoutExpectedAnswer ? (
                      <p className="mt-1 text-xs text-[var(--text-muted)]">
                        {t("wsFull.cvPane.expectedAnswerLabel")}{" "}
                        {formatScreeningAnswer(item.knockoutExpectedAnswer, t)}
                      </p>
                    ) : null}
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}

          {/* Cover Letter */}
          {application.coverLetter ? (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">{t("ats.coverLetterTitle")}</CardTitle>
              </CardHeader>
              <CardContent className="pt-0">
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-secondary)]">
                  {application.coverLetter}
                </p>
              </CardContent>
            </Card>
          ) : null}

          {/* AI Screening Summary & 5-Question Interview Kit (visible to HR & assigned Hiring Manager) */}
          <AtsAiScreeningCard
            key={application.id}
            orgSlug={orgSlug}
            applicationId={application.id}
            hasCvSnapshot={application.hasCvSnapshot}
            cvVersionNo={application.cvVersionNo}
          />
        </div>
      </div>

      {/* Reject Dialog */}
      <Dialog open={rejectOpen} onOpenChange={handleRejectOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("ats.rejectDialogTitle")}</DialogTitle>
            <DialogDescription>{t("ats.rejectConfirmNote")}</DialogDescription>
          </DialogHeader>

          <form onSubmit={(e) => void handleRejectSubmit(e)} className="mt-4 flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="reject-reason-select">{t("ats.rejectReasonLabel")}</Label>
              <select
                id="reject-reason-select"
                value={rejectReason}
                onChange={(e) => {
                  setRejectReason(e.target.value as RejectionReasonCode | "");
                  setRejectDraftHint(null);
                }}
                className="h-10 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
              >
                <option value="">{t("wsFull.rejectionReasons.selectPlaceholder")}</option>
                {REJECTION_REASON_CODES.map((code) => (
                  <option key={code} value={code}>
                    {t(REJECTION_REASON_LABEL_KEYS[code])}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="reject-note-textarea">{t("ats.rejectNoteLabel")}</Label>
                <span
                  className={cn(
                    "text-xs tabular-nums",
                    rejectNote.trim().length > MAX_REJECTION_NOTE_LENGTH
                      ? "text-[var(--status-danger)]"
                      : "text-[var(--text-muted)]"
                  )}
                >
                  {rejectNote.trim().length}/{MAX_REJECTION_NOTE_LENGTH}
                </span>
              </div>

              <div
                data-testid="reject-ai-drafter-toolbar"
                className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-2"
              >
                <select
                  aria-label={t("wsFull.cvPane.rejectToneAria")}
                  value={rejectTone}
                  disabled={rejectDrafting || rejectBusy}
                  onChange={(e) => setRejectTone(e.target.value as RejectionDraftTone)}
                  className="h-8 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none disabled:opacity-60"
                >
                  {REJECTION_DRAFT_TONES.map((tone) => (
                    <option key={tone} value={tone}>
                      {t(REJECT_TONE_LABEL_KEYS[tone])}
                    </option>
                  ))}
                </select>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={rejectDrafting || rejectBusy}
                  onClick={() => void handleDraftRejectionNote()}
                  className="h-8 px-2.5 text-xs"
                >
                  {rejectDrafting ? (
                    <Loader2
                      className="h-3.5 w-3.5 motion-safe:animate-spin"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  ) : (
                    <Wand2
                      className="h-3.5 w-3.5 text-[var(--accent-sky)]"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  )}
                  <span>
                    {rejectDrafting ? t("aiDrafter.rejectDrafting") : t("aiDrafter.rejectButton")}
                  </span>
                </Button>

                {previousRejectNote !== null ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={rejectDrafting || rejectBusy}
                    onClick={handleUndoRejectDraft}
                    className="h-8 px-2 text-xs"
                  >
                    <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    <span>{t("aiDrafter.rejectUndoAction")}</span>
                  </Button>
                ) : null}

                {rejectDraftSource ? (
                  <Badge
                    data-testid="reject-draft-source-badge"
                    variant={rejectDraftSource === "gemini" ? "sky" : "outline"}
                    className="ml-auto text-[11px]"
                  >
                    {rejectDraftSource === "gemini"
                      ? t("aiDrafter.sourceGemini")
                      : t("aiDrafter.sourceFallback")}
                  </Badge>
                ) : null}
              </div>

              {rejectDraftHint ? (
                <p
                  role="status"
                  data-testid="reject-draft-reason-hint"
                  className="text-xs text-[var(--status-warning-text)]"
                >
                  {rejectDraftHint}
                </p>
              ) : null}

              <textarea
                id="reject-note-textarea"
                rows={4}
                value={rejectNote}
                onChange={(e) => setRejectNote(e.target.value)}
                placeholder={t("ats.rejectNotePlaceholder")}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
              />

              {rejectDraftSource ? (
                <p className="text-xs text-[var(--text-muted)]">
                  {t("aiDrafter.editBeforeSendHint")}
                </p>
              ) : null}
            </div>

            {rejectError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] p-3 text-xs text-[var(--status-danger-text)]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{rejectError}</span>
              </div>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={rejectBusy}
                onClick={() => handleRejectOpenChange(false)}
              >
                {t("common.cancel")}
              </Button>
              <Button type="submit" variant="destructive" disabled={rejectBusy}>
                {t("ats.rejectAction")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
