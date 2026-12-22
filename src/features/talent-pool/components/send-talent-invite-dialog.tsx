"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Briefcase,
  Loader2,
  RotateCcw,
  Send,
  ShieldCheck,
  Wand2,
} from "lucide-react";
import { useI18n } from "@/components/i18n/locale-provider";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import type { JobLevel, WorkingForm } from "@/db/schema";
import {
  TALENT_INVITE_DRAFT_TONES,
  type HrDraftSource,
  type TalentInviteDraftTone,
} from "@/features/ai/hr-message-drafter-types";
import { draftTalentInviteMessageAction } from "@/features/ai/hr-message-drafter-actions";
import { sendTalentInviteAction } from "@/features/talent-pool/actions";
import type {
  AnonymizedTalentCard,
  DailyTalentInviteQuota,
  SendTalentInviteResult,
} from "@/features/talent-pool/schemas";
import type { MessageKey } from "@/lib/i18n";
import { formatCityLabel } from "@/lib/locations";

const MAX_MESSAGE_LENGTH = 1000;
const MIN_MESSAGE_LENGTH = 5;

const INVITE_TONE_LABEL_KEYS: Record<TalentInviteDraftTone, MessageKey> = {
  friendly: "aiDrafter.inviteTones.friendly",
  direct: "aiDrafter.inviteTones.direct",
  executive: "aiDrafter.inviteTones.executive",
};

export interface ActiveJobOption {
  id: string;
  title: string;
  level: JobLevel;
  workingForm: WorkingForm;
  citySlug: string;
}

export interface SendTalentInviteDialogProps {
  orgSlug: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  candidate: AnonymizedTalentCard | null;
  activeJobs: readonly ActiveJobOption[];
  dailyQuota: DailyTalentInviteQuota;
  onSuccess?: (result: SendTalentInviteResult, candidateId: string, jobId: string) => void;
}

export function SendTalentInviteDialog({
  orgSlug,
  open,
  onOpenChange,
  candidate,
  activeJobs,
  dailyQuota,
  onSuccess,
}: SendTalentInviteDialogProps) {
  const { locale, t } = useI18n();
  const router = useRouter();
  const [selectedJobId, setSelectedJobId] = React.useState<string>(() => activeJobs[0]?.id ?? "");
  const [messagePlain, setMessagePlain] = React.useState("");
  const [inviteTone, setInviteTone] = React.useState<TalentInviteDraftTone>("friendly");
  const [drafting, setDrafting] = React.useState(false);
  const [draftSource, setDraftSource] = React.useState<HrDraftSource | null>(null);
  const [previousMessagePlain, setPreviousMessagePlain] = React.useState<string | null>(null);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [isPending, startTransition] = React.useTransition();

  const currentCandidateId = candidate?.candidateId ?? null;
  const [trackedCandidateId, setTrackedCandidateId] = React.useState<string | null>(
    currentCandidateId
  );
  if (trackedCandidateId !== currentCandidateId) {
    setTrackedCandidateId(currentCandidateId);
    setInviteTone("friendly");
    setDrafting(false);
    setDraftSource(null);
    setPreviousMessagePlain(null);
    setErrorMessage(null);
  }

  if (!candidate) {
    return null;
  }

  const effectiveJobId = activeJobs.some((job) => job.id === selectedJobId)
    ? selectedJobId
    : (activeJobs[0]?.id ?? "");
  const trimmedLength = messagePlain.trim().length;
  const quotaExhausted = dailyQuota.remaining <= 0;
  const hasActiveJobs = activeJobs.length > 0;
  const canDraftAi =
    !isPending && !drafting && hasActiveJobs && !quotaExhausted && effectiveJobId.length > 0;
  const canSubmit =
    !isPending &&
    !drafting &&
    hasActiveJobs &&
    !quotaExhausted &&
    effectiveJobId.length > 0 &&
    trimmedLength >= MIN_MESSAGE_LENGTH &&
    messagePlain.length <= MAX_MESSAGE_LENGTH;

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      setMessagePlain("");
      setInviteTone("friendly");
      setDrafting(false);
      setDraftSource(null);
      setPreviousMessagePlain(null);
      setErrorMessage(null);
    }
    onOpenChange(nextOpen);
  }

  async function handleDraftInviteMessage() {
    if (!candidate || !canDraftAi) {
      return;
    }
    setErrorMessage(null);
    setDrafting(true);
    try {
      const response = await draftTalentInviteMessageAction(orgSlug, {
        candidateUserId: candidate.candidateId,
        jobId: effectiveJobId,
        tone: inviteTone,
      });

      if (!response.ok) {
        setErrorMessage(response.error);
        return;
      }

      setPreviousMessagePlain(messagePlain);
      setMessagePlain(response.data.messagePlain);
      setDraftSource(response.data.source);
    } catch {
      setErrorMessage(t("candidateUi.talentPool.aiDraftError"));
    } finally {
      setDrafting(false);
    }
  }

  function handleUndoInviteDraft() {
    if (previousMessagePlain === null) {
      return;
    }
    setMessagePlain(previousMessagePlain);
    setPreviousMessagePlain(null);
    setDraftSource(null);
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!candidate) {
      return;
    }

    if (!effectiveJobId) {
      setErrorMessage(t("candidateUi.talentPool.selectOpenJobError"));
      return;
    }

    if (trimmedLength < MIN_MESSAGE_LENGTH) {
      setErrorMessage(t("candidateUi.talentPool.messageMinLengthError"));
      return;
    }

    if (messagePlain.length > MAX_MESSAGE_LENGTH) {
      setErrorMessage(t("candidateUi.talentPool.messageMaxLengthError"));
      return;
    }

    setErrorMessage(null);

    startTransition(async () => {
      const response = await sendTalentInviteAction(orgSlug, {
        candidateUserId: candidate.candidateId,
        jobId: effectiveJobId,
        messagePlain: messagePlain.trim(),
      });

      if (!response.ok) {
        setErrorMessage(response.error);
        return;
      }

      onSuccess?.(response.result, candidate.candidateId, effectiveJobId);
      handleOpenChange(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("talentPool.sendInviteTitle")}</DialogTitle>
          <DialogDescription>
            {t("candidateUi.talentPool.sendInviteDescPrefix")}{" "}
            <span className="font-semibold text-[var(--text-primary)] tabular-nums">
              {candidate.anonymizedLabel}
            </span>
            {candidate.headline ? ` — ${candidate.headline}` : ""}.
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck
                className="h-4 w-4 shrink-0 text-[var(--accent-primary)]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{t("candidateUi.talentPool.contactOptInHint")}</span>
            </span>
            <span className="font-medium text-[var(--text-primary)] tabular-nums">
              {t("candidateUi.talentPool.quotaRemainingToday", {
                remaining: dailyQuota.remaining,
                cap: dailyQuota.cap,
              })}
            </span>
          </div>

          {quotaExhausted ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] p-3 text-sm text-[var(--status-danger-text)]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>
                {t("candidateUi.talentPool.quotaExhaustedPrefix")}{" "}
                <span className="font-semibold tabular-nums">
                  {dailyQuota.used}/{dailyQuota.cap}
                </span>{" "}
                {t("candidateUi.talentPool.quotaExhaustedSuffix")}
              </span>
            </div>
          ) : null}

          {!hasActiveJobs ? (
            <div className="flex flex-col gap-3 rounded-lg border border-[var(--status-warning)]/25 bg-[var(--status-warning-soft)] p-4 text-sm text-[var(--status-warning-text)]">
              <div className="flex items-start gap-2">
                <Briefcase className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("candidateUi.talentPool.noActiveJobsNotice")}</span>
              </div>
              <div>
                <Link
                  href={`/workspace/${orgSlug}/jobs/new`}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  {t("candidateUi.talentPool.postNewJobCta")}
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="talent-invite-job">{t("talentPool.selectJobLabel")}</Label>
                <select
                  id="talent-invite-job"
                  value={effectiveJobId}
                  onChange={(event) => setSelectedJobId(event.target.value)}
                  disabled={isPending || quotaExhausted}
                  className="h-10 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] outline-none transition-colors duration-150 focus:border-[var(--accent-primary)] focus:ring-2 focus:ring-[var(--accent-primary)]/15 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {activeJobs.map((job) => (
                    <option key={job.id} value={job.id}>
                      {job.title} · {t(`jobs.levels.${job.level}`)} ·{" "}
                      {formatCityLabel(job.citySlug, locale)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="talent-invite-message">{t("talentPool.messageLabel")}</Label>
                  <span
                    className={`text-xs tabular-nums ${
                      messagePlain.length > MAX_MESSAGE_LENGTH
                        ? "font-semibold text-[var(--status-danger)]"
                        : "text-[var(--text-muted)]"
                    }`}
                  >
                    {messagePlain.length}/{MAX_MESSAGE_LENGTH}
                  </span>
                </div>

                <div
                  data-testid="invite-ai-drafter-toolbar"
                  className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-2"
                >
                  <select
                    aria-label={t("candidateUi.talentPool.aiToneAria")}
                    value={inviteTone}
                    disabled={!canDraftAi}
                    onChange={(event) =>
                      setInviteTone(event.target.value as TalentInviteDraftTone)
                    }
                    className="h-8 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {TALENT_INVITE_DRAFT_TONES.map((tone) => (
                      <option key={tone} value={tone}>
                        {t(INVITE_TONE_LABEL_KEYS[tone])}
                      </option>
                    ))}
                  </select>

                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!canDraftAi}
                    onClick={() => void handleDraftInviteMessage()}
                    className="h-8 px-2.5 text-xs"
                  >
                    {drafting ? (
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
                      {drafting ? t("aiDrafter.inviteDrafting") : t("aiDrafter.inviteButton")}
                    </span>
                  </Button>

                  {previousMessagePlain !== null ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={isPending || drafting}
                      onClick={handleUndoInviteDraft}
                      className="h-8 px-2 text-xs"
                    >
                      <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      <span>{t("aiDrafter.inviteUndoAction")}</span>
                    </Button>
                  ) : null}

                  {draftSource ? (
                    <Badge
                      data-testid="invite-draft-source-badge"
                      variant={draftSource === "gemini" ? "sky" : "outline"}
                      className="ml-auto text-[11px]"
                    >
                      {draftSource === "gemini"
                        ? t("aiDrafter.sourceGemini")
                        : t("aiDrafter.sourceFallback")}
                    </Badge>
                  ) : null}
                </div>

                <textarea
                  id="talent-invite-message"
                  rows={5}
                  maxLength={MAX_MESSAGE_LENGTH}
                  value={messagePlain}
                  onChange={(event) => setMessagePlain(event.target.value)}
                  disabled={isPending || quotaExhausted}
                  placeholder={t("talentPool.messagePlaceholder")}
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2.5 text-sm leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition-colors duration-150 focus:border-[var(--accent-primary)] focus:ring-2 focus:ring-[var(--accent-primary)]/15 disabled:cursor-not-allowed disabled:opacity-60"
                />
                {draftSource ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    {t("aiDrafter.editBeforeSendHint")}
                  </p>
                ) : null}
                <p className="text-xs text-[var(--text-muted)]">
                  {t("candidateUi.talentPool.inviteValidityPrefix")}{" "}
                  <span className="font-medium tabular-nums">14</span>{" "}
                  {t("candidateUi.talentPool.inviteValiditySuffix")}
                </p>
              </div>

              {errorMessage ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] p-3 text-sm text-[var(--status-danger-text)]"
                >
                  <AlertCircle
                    className="mt-0.5 h-4 w-4 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>{errorMessage}</span>
                </div>
              ) : null}

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleOpenChange(false)}
                  disabled={isPending}
                >
                  {t("common.cancel")}
                </Button>
                <Button type="submit" disabled={!canSubmit}>
                  {isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <Send className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  )}
                  <span>{t("talentPool.sendInviteSubmit")}</span>
                </Button>
              </DialogFooter>
            </form>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
