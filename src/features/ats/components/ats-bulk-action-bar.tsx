"use client";

import * as React from "react";
import {
  AlertCircle,
  ArrowRightLeft,
  CheckCircle2,
  Loader2,
  UserX,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import type { AtsApplicantActionResult } from "@/features/ats/applicants/actions";
import type {
  BulkMoveApplicationStageResult,
  BulkRejectApplicationsResult,
} from "@/features/ats/applicants/bulk-service";
import type { JobPipelineStageWithCount } from "@/features/ats/applicants/queries";
import type {
  BulkMoveApplicationStageInput,
  BulkRejectApplicationsInput,
} from "@/features/ats/applicants/schemas";
import {
  MAX_BULK_ATS_APPLICATIONS,
  REJECTION_REASON_CODES,
  type RejectionReasonCode,
} from "@/lib/constants";
import { useT } from "@/components/i18n/locale-provider";
import type { MessageKey } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const MAX_REJECTION_NOTE_LENGTH = 1000;

const REJECTION_REASON_LABEL_KEYS: Record<RejectionReasonCode, MessageKey> = {
  skills_mismatch: "wsFull.rejectionReasons.skills_mismatch",
  experience_gap: "wsFull.rejectionReasons.experience_gap",
  culture_fit: "wsFull.rejectionReasons.culture_fit",
  salary_mismatch: "wsFull.rejectionReasons.salary_mismatch",
  position_filled: "wsFull.rejectionReasons.position_filled",
  knockout_failed: "wsFull.rejectionReasons.knockout_failed",
  other: "wsFull.rejectionReasons.other",
};

export interface AtsBulkActionBarProps {
  orgSlug: string;
  jobId: string;
  selectedIds: readonly string[];
  stagesWithCounts: readonly JobPipelineStageWithCount[];
  onClearSelection: () => void;
  onCompleted: () => void | Promise<void>;
  onBulkMoveStage?: (
    orgSlug: string,
    input: BulkMoveApplicationStageInput
  ) => Promise<AtsApplicantActionResult<BulkMoveApplicationStageResult>>;
  onBulkReject?: (
    orgSlug: string,
    input: BulkRejectApplicationsInput
  ) => Promise<AtsApplicantActionResult<BulkRejectApplicationsResult>>;
}

export function AtsBulkActionBar({
  orgSlug,
  jobId,
  selectedIds,
  stagesWithCounts,
  onClearSelection,
  onCompleted,
  onBulkMoveStage,
  onBulkReject,
}: AtsBulkActionBarProps) {
  const t = useT();
  const [targetStageId, setTargetStageId] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [rejectOpen, setRejectOpen] = React.useState(false);
  const [rejectReason, setRejectReason] = React.useState<RejectionReasonCode | "">("");
  const [rejectNote, setRejectNote] = React.useState("");
  const [rejectError, setRejectError] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const movableStages = React.useMemo(
    () =>
      stagesWithCounts.filter(
        (stage) =>
          stage.stageType !== "hired" &&
          stage.stageType !== "rejected" &&
          stage.stageType !== "withdrawn"
      ),
    [stagesWithCounts]
  );

  const selectedCount = selectedIds.length;
  const reachedLimit = selectedCount >= MAX_BULK_ATS_APPLICATIONS;

  if (selectedCount === 0 && !feedback) {
    return null;
  }

  const handleBulkMove = async () => {
    if (selectedCount === 0 || !targetStageId || busy) {
      return;
    }
    setFeedback(null);
    setBusy(true);
    try {
      const runner =
        onBulkMoveStage ??
        (await import("@/features/ats/applicants/actions")).bulkMoveApplicationStageAction;

      const res = await runner(orgSlug, {
        jobId,
        applicationIds: [...selectedIds],
        targetStageId,
      });

      if (!res.ok) {
        setFeedback({ type: "error", message: res.error });
        return;
      }

      setTargetStageId("");
      setFeedback({
        type: "success",
        message: t("ats.bulkResultSummary", {
          succeeded: res.data.succeededIds.length,
          skipped: res.data.skipped.length,
        }),
      });
      onClearSelection();
      await onCompleted();
    } catch {
      setFeedback({
        type: "error",
        message: t("wsFull.rejectionReasons.bulkMoveError"),
      });
    } finally {
      setBusy(false);
    }
  };

  const resetRejectDialog = () => {
    setRejectReason("");
    setRejectNote("");
    setRejectError(null);
  };

  const handleRejectOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      resetRejectDialog();
    }
    setRejectOpen(nextOpen);
  };

  const handleBulkRejectSubmit = async (event: React.FormEvent) => {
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

    setBusy(true);
    try {
      const runner =
        onBulkReject ??
        (await import("@/features/ats/applicants/actions")).bulkRejectApplicationsAction;

      const res = await runner(orgSlug, {
        jobId,
        applicationIds: [...selectedIds],
        rejectionReasonCode: rejectReason,
        rejectionNotePlain: rejectNote.trim() || null,
      });

      if (!res.ok) {
        setRejectError(res.error);
        return;
      }

      setRejectOpen(false);
      resetRejectDialog();
      setFeedback({
        type: "success",
        message: t("ats.bulkResultSummary", {
          succeeded: res.data.succeededIds.length,
          skipped: res.data.skipped.length,
        }),
      });
      onClearSelection();
      await onCompleted();
    } catch {
      setRejectError(t("wsFull.rejectionReasons.bulkRejectError"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-testid="ats-bulk-action-bar"
      className="flex shrink-0 flex-col gap-2 border-b border-[var(--border-default)] bg-[var(--accent-primary-soft)]/50 px-4 py-2.5"
    >
      {selectedCount > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="default" className="text-xs tabular-nums">
              {t("ats.bulkSelectedCount", { count: selectedCount })}
            </Badge>
            {reachedLimit ? (
              <span className="text-xs text-[var(--status-warning-text)]">
                {t("ats.bulkLimitNotice", { max: MAX_BULK_ATS_APPLICATIONS })}
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <Label htmlFor="ats-bulk-stage-select" className="sr-only">
                {t("ats.bulkMoveStagePlaceholder")}
              </Label>
              <select
                id="ats-bulk-stage-select"
                aria-label={t("ats.bulkMoveStagePlaceholder")}
                value={targetStageId}
                disabled={busy}
                onChange={(event) => setTargetStageId(event.target.value)}
                className="h-9 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none disabled:opacity-50"
              >
                <option value="">{t("ats.bulkMoveStagePlaceholder")}</option>
                {movableStages.map((stage) => (
                  <option key={stage.id} value={stage.id}>
                    {stage.name}
                  </option>
                ))}
              </select>

              <Button
                type="button"
                size="sm"
                variant="default"
                disabled={!targetStageId || busy}
                onClick={() => void handleBulkMove()}
                className="min-h-[36px]"
              >
                {busy ? (
                  <Loader2
                    className="h-3.5 w-3.5 motion-safe:animate-spin"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                ) : (
                  <ArrowRightLeft className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                )}
                <span>{t("ats.bulkMoveStageAction")}</span>
              </Button>
            </div>

            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={busy}
              onClick={() => setRejectOpen(true)}
              className="min-h-[36px]"
            >
              <UserX className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("ats.bulkRejectAction")}</span>
            </Button>

            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setFeedback(null);
                onClearSelection();
              }}
              className="min-h-[36px]"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("ats.bulkClearSelection")}</span>
            </Button>
          </div>
        </div>
      ) : null}

      {feedback ? (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          data-testid="ats-bulk-feedback"
          className={cn(
            "flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs",
            feedback.type === "error"
              ? "border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] text-[var(--status-danger-text)]"
              : "border-[var(--status-success)]/30 bg-[var(--status-success-soft)] text-[var(--status-success-text)]"
          )}
        >
          <span className="inline-flex items-center gap-1.5">
            {feedback.type === "error" ? (
              <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>{feedback.message}</span>
          </span>
          <button
            type="button"
            aria-label={t("common.close")}
            onClick={() => setFeedback(null)}
            className="cursor-pointer rounded p-0.5 hover:bg-black/5"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <Dialog open={rejectOpen} onOpenChange={handleRejectOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t("ats.bulkRejectDialogTitle", { count: selectedCount })}
            </DialogTitle>
            <DialogDescription>
              {t("ats.bulkRejectEmailWarning", { count: selectedCount })}
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(event) => void handleBulkRejectSubmit(event)}
            className="mt-4 flex flex-col gap-4"
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="bulk-reject-reason-select">
                {t("ats.rejectReasonLabel")}
              </Label>
              <select
                id="bulk-reject-reason-select"
                value={rejectReason}
                disabled={busy}
                onChange={(event) =>
                  setRejectReason(event.target.value as RejectionReasonCode | "")
                }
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
                <Label htmlFor="bulk-reject-note-textarea">
                  {t("ats.rejectNoteLabel")}
                </Label>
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
              <textarea
                id="bulk-reject-note-textarea"
                rows={4}
                value={rejectNote}
                disabled={busy}
                onChange={(event) => setRejectNote(event.target.value)}
                placeholder={t("ats.rejectNotePlaceholder")}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
              />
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
                disabled={busy}
                onClick={() => handleRejectOpenChange(false)}
              >
                {t("common.cancel")}
              </Button>
              <Button type="submit" variant="destructive" disabled={busy}>
                {busy ? (
                  <Loader2
                    className="h-4 w-4 motion-safe:animate-spin"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                ) : null}
                <span>{t("ats.bulkRejectAction")}</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
