"use client";

import * as React from "react";
import {
  AlertCircle,
  AlertTriangle,
  Bot,
  CheckCircle2,
  ClipboardCheck,
  EyeOff,
  Loader2,
  PauseCircle,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { JobStatus } from "@/db/schema";
import {
  AdminDrawerNavControls,
  AdminFeedbackBanner,
} from "@/features/admin/components/admin-queue-primitives";
import { AdminReasonAssistBar } from "@/features/admin/components/admin-reason-assist-bar";
import type { AdminJobListItem, AdminJobScamSummary } from "@/features/admin/queries";
import type { JdLintGrade } from "@/features/ai/jd-assistant";
import { formatSalaryDisplay } from "@/features/salary/calculator-2026";
import { formatVnDate } from "@/lib/datetime";
import { useI18n } from "@/components/i18n/locale-provider";
import { DEFAULT_LOCALE, translate, type Translator } from "@/lib/i18n";
import { formatCityLabel } from "@/lib/locations";

export type JobReasonMode = "reject" | "hide";

export interface JobReasonDraft {
  jobId: string;
  mode: JobReasonMode;
  value: string;
  error: string | null;
}

export interface JobRowFeedback {
  type: "success" | "error";
  message: string;
}

function getJobStatusVariant(
  status: JobStatus,
): "warning" | "success" | "danger" | "secondary" | "outline" {
  switch (status) {
    case "pending_moderation":
      return "warning";
    case "published":
      return "success";
    case "rejected_moderation":
      return "danger";
    case "paused":
      return "outline";
    default:
      return "secondary";
  }
}

export function getJobVisibilityBadge(
  job: AdminJobListItem,
  translator?: Translator,
): {
  variant: "warning" | "success" | "danger" | "secondary" | "outline";
  label: string;
} {
  const tr: Translator = translator ?? ((key, params) => translate(DEFAULT_LOCALE, key, params));
  if (job.status === "published" && job.organization.verificationStatus !== "verified") {
    return {
      variant: "warning",
      label: tr("adminFull.job.hiddenPendingOrg"),
    };
  }
  return {
    variant: getJobStatusVariant(job.status),
    label: tr(`jobs.statuses.${job.status}`),
  };
}

export function getJdQualityBadgeVariant(grade: JdLintGrade): "sky" | "outline" | "warning" {
  switch (grade) {
    case "A":
      return "sky";
    case "B":
      return "outline";
    case "C":
    case "D":
      return "warning";
  }
}

function getFullScamBadgeInfo(
  assessment: AdminJobScamSummary,
  t: Translator,
): {
  variant: "danger" | "warning" | "success" | "outline";
  label: string;
} {
  switch (assessment.riskLevel) {
    case "high":
      return {
        variant: "danger",
        label: t("adminFull.job.scamRiskPrefix", { level: t("moderation.scamRiskHigh") }),
      };
    case "medium":
      return {
        variant: "warning",
        label: t("adminFull.job.scamRiskPrefix", { level: t("moderation.scamRiskMedium") }),
      };
    case "low":
      return {
        variant: "success",
        label: t("adminFull.job.scamRiskPrefix", { level: t("moderation.scamRiskLow") }),
      };
    default:
      return { variant: "outline", label: t("adminFull.job.scamRiskUnscored") };
  }
}

export interface JobDetailDrawerProps {
  job: AdminJobListItem | null;
  effectiveScamAssessment: AdminJobScamSummary | null;
  isRemovedFromQueue: boolean;
  currentIndex: number;
  total: number;
  hasNextQueueItem: boolean;
  isBusy: boolean;
  isRescanning: boolean;
  reasonDraft: JobReasonDraft | null;
  feedback: JobRowFeedback | null;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
  onNextQueueItem: () => void;
  onApprove: (job: AdminJobListItem) => void;
  onRestore: (job: AdminJobListItem) => void;
  onRescanAi: (jobId: string) => void;
  onOpenReasonForm: (jobId: string, mode: JobReasonMode) => void;
  onChangeReasonDraft: (draft: JobReasonDraft | null) => void;
  onConfirmReason: () => void;
}

export function JobDetailDrawer({
  job,
  effectiveScamAssessment,
  isRemovedFromQueue,
  currentIndex,
  total,
  hasNextQueueItem,
  isBusy,
  isRescanning,
  reasonDraft,
  feedback,
  onClose,
  onPrev,
  onNext,
  onNextQueueItem,
  onApprove,
  onRestore,
  onRescanAi,
  onOpenReasonForm,
  onChangeReasonDraft,
  onConfirmReason,
}: JobDetailDrawerProps) {
  const { t, locale } = useI18n();
  const statusBadge = job ? getJobVisibilityBadge(job, t) : null;
  const salary = job
    ? formatSalaryDisplay(
        {
          salaryCurrency: job.salaryCurrency,
          salaryType: job.salaryType,
          salaryMin: job.salaryMin,
          salaryMax: job.salaryMax,
          isNegotiable: job.isNegotiable,
        },
        locale
      )
    : null;
  const fullScamBadge = effectiveScamAssessment
    ? getFullScamBadgeInfo(effectiveScamAssessment, t)
    : null;
  const activeReasonForm = job && reasonDraft?.jobId === job.id ? reasonDraft : null;

  return (
    <Sheet
      open={job !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <SheetContent side="right" layout="fixed-chrome" className="w-full max-w-2xl">
        {job && statusBadge && salary ? (
          <>
            <SheetHeader className="gap-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <SheetTitle className="break-words">{job.title}</SheetTitle>
                    <Badge variant={statusBadge.variant}>{statusBadge.label}</Badge>
                    {job.pausedByEmployer ? (
                      <Badge variant="warning">
                        <PauseCircle className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        <span>{t("adminFull.job.pausedByEmployer")}</span>
                      </Badge>
                    ) : null}
                  </div>
                </div>
                <AdminDrawerNavControls
                  currentIndex={currentIndex}
                  total={total}
                  onPrev={onPrev}
                  onNext={onNext}
                />
              </div>

              <SheetDescription className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                <span className="inline-flex items-center gap-1 font-medium text-[var(--text-primary)]">
                  <span>{job.organization.name}</span>
                  {job.organization.verificationStatus === "verified" ? (
                    <ShieldCheck
                      className="h-3.5 w-3.5 shrink-0 text-[var(--accent-sky)]"
                      strokeWidth={1.75}
                      aria-label={t("verification.statuses.verified")}
                    />
                  ) : null}
                </span>
                <span aria-hidden="true">·</span>
                <span>{formatCityLabel(job.citySlug, locale)}</span>
                <span aria-hidden="true">·</span>
                <span>{t(`jobs.workingForms.${job.workingForm}`)}</span>
                <span aria-hidden="true">·</span>
                <span>{t(`jobs.levels.${job.level}`)}</span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-[var(--status-success-text)] tabular-nums">
                  {salary.primaryText}
                  {salary.typeLabel ? ` (${salary.typeLabel})` : ""}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {t("adminFull.job.hiredSummary", {
                    hired: job.hiredCount,
                    headcount: job.headcount,
                  })}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {t("adminFull.job.deadlineLabel", {
                    date: formatVnDate(job.deadlineAt, t("adminFull.job.noDeadline")),
                  })}
                </span>
              </SheetDescription>
            </SheetHeader>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              <div className="flex flex-col gap-5 text-sm">
                <section className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {job.status === "pending_moderation" || job.status === "rejected_moderation" ? (
                      <Button
                        type="button"
                        size="sm"
                        disabled={isBusy || isRemovedFromQueue}
                        onClick={() => onApprove(job)}
                      >
                        <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        <span>{t("moderation.approve")}</span>
                      </Button>
                    ) : null}

                    {job.status === "pending_moderation" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={isBusy || isRemovedFromQueue}
                        onClick={() => onOpenReasonForm(job.id, "reject")}
                      >
                        <XCircle className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        <span>{t("moderation.reject")}</span>
                      </Button>
                    ) : null}

                    {job.status === "published" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isBusy || isRemovedFromQueue}
                        onClick={() => onOpenReasonForm(job.id, "hide")}
                      >
                        <EyeOff className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        <span>{t("moderation.hideJob")}</span>
                      </Button>
                    ) : null}

                    {job.status === "paused" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isBusy || isRemovedFromQueue || job.pausedByEmployer}
                        title={
                          job.pausedByEmployer
                            ? t("adminFull.job.cannotRestoreEmployerPaused")
                            : undefined
                        }
                        onClick={() => onRestore(job)}
                      >
                        <RotateCcw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        <span>{t("moderation.restoreJob")}</span>
                      </Button>
                    ) : null}

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isBusy || isRescanning}
                      onClick={() => onRescanAi(job.id)}
                      className="border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[#0284C7] hover:border-[#7dd3fc] hover:bg-[#e0f2fe] hover:text-[#0369a1]"
                    >
                      {isRescanning ? (
                        <Loader2
                          className="h-4 w-4 animate-spin"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      ) : (
                        <Bot className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                      )}
                      <span>
                        {isRescanning
                          ? t("adminAi.rescanJobAiRunning")
                          : t("adminAi.rescanJobAiAction")}
                      </span>
                    </Button>
                  </div>

                  {activeReasonForm ? (
                    <div className="flex flex-col gap-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3.5">
                      <Label htmlFor={`job-reason-${job.id}`}>
                        {t("moderation.reasonLabel")} (
                        {activeReasonForm.mode === "reject"
                          ? t("adminFull.job.modeReject")
                          : t("adminFull.job.modeHide")}
                        )
                      </Label>
                      <AdminReasonAssistBar
                        targetType="job"
                        targetId={job.id}
                        decision={activeReasonForm.mode}
                        disabled={isBusy}
                        onInsertReason={(text) =>
                          onChangeReasonDraft({
                            ...activeReasonForm,
                            value: text,
                            error: null,
                          })
                        }
                      />
                      <Input
                        id={`job-reason-${job.id}`}
                        value={activeReasonForm.value}
                        onChange={(event) =>
                          onChangeReasonDraft({
                            ...activeReasonForm,
                            value: event.target.value,
                            error: null,
                          })
                        }
                        placeholder={t("moderation.reasonPlaceholder")}
                        aria-invalid={activeReasonForm.error !== null}
                      />
                      {activeReasonForm.error ? (
                        <p
                          role="alert"
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--status-danger)]"
                        >
                          <AlertCircle className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          <span>{activeReasonForm.error}</span>
                        </p>
                      ) : null}
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant={activeReasonForm.mode === "reject" ? "destructive" : "default"}
                          disabled={isBusy}
                          onClick={onConfirmReason}
                        >
                          <span>
                            {activeReasonForm.mode === "reject"
                              ? t("adminFull.job.confirmReject")
                              : t("adminFull.job.confirmHide")}
                          </span>
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={isBusy}
                          onClick={() => onChangeReasonDraft(null)}
                        >
                          <span>{t("common.cancel")}</span>
                        </Button>
                      </div>
                    </div>
                  ) : null}

                  {feedback ? (
                    <AdminFeedbackBanner type={feedback.type} message={feedback.message} />
                  ) : null}
                </section>

                {fullScamBadge || job.moderationReason ? (
                  <section
                    aria-label={t("adminFull.job.scamSectionAria")}
                    className={
                      effectiveScamAssessment?.riskLevel === "high" ||
                      effectiveScamAssessment?.deterministicOverride
                        ? "flex flex-col gap-2 rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] p-3.5 text-xs text-[var(--status-danger-text)]"
                        : effectiveScamAssessment?.riskLevel === "medium" || job.moderationReason
                          ? "flex flex-col gap-2 rounded-xl border border-[var(--status-warning)]/25 bg-[var(--status-warning-soft)] p-3.5 text-xs text-[var(--status-warning-text)]"
                          : "flex flex-col gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-3.5 text-xs text-[var(--text-secondary)]"
                    }
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      {fullScamBadge ? (
                        <Badge variant={fullScamBadge.variant}>
                          <AlertTriangle className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          <span>{fullScamBadge.label}</span>
                        </Badge>
                      ) : null}
                      {effectiveScamAssessment?.deterministicOverride ? (
                        <Badge variant="danger">
                          <ShieldAlert className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          <span>{t("moderation.deterministicOverrideBadge")}</span>
                        </Badge>
                      ) : null}
                    </div>

                    {effectiveScamAssessment && effectiveScamAssessment.matchedRules.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold">
                          {t("adminFull.job.matchedRulesLabel")}
                        </span>
                        {effectiveScamAssessment.matchedRules.map((rule) => (
                          <Badge key={rule} variant="danger" className="font-mono text-[11px]">
                            {rule}
                          </Badge>
                        ))}
                      </div>
                    ) : null}

                    {effectiveScamAssessment && effectiveScamAssessment.reasons.length > 0 ? (
                      <ul className="list-disc space-y-1 pl-4">
                        {effectiveScamAssessment.reasons.map((reason) => (
                          <li key={reason}>{reason}</li>
                        ))}
                      </ul>
                    ) : null}

                    {job.moderationReason ? (
                      <p>
                        <span className="font-semibold">
                          {t("adminFull.job.moderationReasonLabel")}{" "}
                        </span>
                        <span>{job.moderationReason}</span>
                      </p>
                    ) : null}
                  </section>
                ) : null}

                {job.jdQuality ? (
                  <section
                    aria-label={t("adminAi.jdQualityReferenceLabel")}
                    className="flex flex-col gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                        <ClipboardCheck
                          className="h-4 w-4 shrink-0 text-[#0284C7]"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span className="tabular-nums">
                          {t("adminFull.job.jdGradeSummary", {
                            label: t("adminAi.jdQualityReferenceLabel"),
                            grade: job.jdQuality.grade,
                            score: job.jdQuality.qualityScore,
                          })}
                        </span>
                      </div>
                      <Badge variant={getJdQualityBadgeVariant(job.jdQuality.grade)}>
                        {t("adminFull.job.jdReferenceOnlyBadge")}
                      </Badge>
                    </div>
                    {job.jdQuality.warnings.length > 0 ? (
                      <ul className="list-disc space-y-1.5 pl-4 text-[var(--text-secondary)]">
                        {job.jdQuality.warnings.map((warning) => (
                          <li key={warning.code}>
                            <span className="font-medium text-[var(--text-primary)]">
                              {warning.message}
                            </span>{" "}
                            <span className="text-[var(--text-muted)]">({warning.suggestion})</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[var(--text-muted)]">
                        {t("adminFull.job.jdStandardPassed")}
                      </p>
                    )}
                  </section>
                ) : null}

                {(job.skills?.length ?? 0) > 0 ? (
                  <section className="flex flex-col gap-2">
                    <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
                      {t("adminFull.job.requiredSkillsTitle", {
                        count: job.skills?.length ?? 0,
                      })}
                    </h3>
                    <div className="flex flex-wrap gap-1.5">
                      {(job.skills ?? []).map((skill) => (
                        <Badge
                          key={skill.id}
                          variant={skill.requirementType === "must_have" ? "sky" : "outline"}
                        >
                          {skill.name}
                          {skill.requirementType === "must_have"
                            ? t("adminFull.job.skillMustHave")
                            : t("adminFull.job.skillNiceToHave")}
                        </Badge>
                      ))}
                    </div>
                  </section>
                ) : null}

                {(job.benefits?.length ?? 0) > 0 ? (
                  <section className="flex flex-col gap-2">
                    <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
                      {t("adminFull.job.benefitsTitle", { count: job.benefits?.length ?? 0 })}
                    </h3>
                    <ul className="list-disc space-y-1 pl-5 text-xs text-[var(--text-primary)]">
                      {(job.benefits ?? []).map((benefit, idx) => (
                        <li key={`${benefit}-${idx}`}>{benefit}</li>
                      ))}
                    </ul>
                  </section>
                ) : null}

                <section className="flex flex-col gap-2">
                  <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
                    {t("adminFull.job.jdContentTitle")}
                  </h3>
                  {job.descriptionHtml ? (
                    <div
                      className="prose prose-sm max-w-none rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-4 text-sm leading-relaxed text-[var(--text-primary)] [&_h2]:mt-4 [&_h2]:text-base [&_h2]:font-semibold [&_h3]:mt-3 [&_h3]:text-sm [&_h3]:font-semibold [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-2 [&_ul]:list-disc [&_ul]:pl-5"
                      dangerouslySetInnerHTML={{ __html: job.descriptionHtml }}
                    />
                  ) : (
                    <p className="text-xs text-[var(--text-muted)]">
                      {t("adminFull.job.jdEmpty")}
                    </p>
                  )}
                </section>

                {(job.screeningQuestions?.length ?? 0) > 0 ? (
                  <section className="flex flex-col gap-2">
                    <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
                      {t("adminFull.job.screeningTitle", {
                        count: job.screeningQuestions?.length ?? 0,
                      })}
                    </h3>
                    <div className="flex flex-col gap-2">
                      {(job.screeningQuestions ?? []).map((question, idx) => (
                        <div
                          key={question.id}
                          className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-3 text-xs"
                        >
                          <p className="font-medium text-[var(--text-primary)]">
                            {idx + 1}. {question.questionText}
                          </p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <Badge variant="outline" className="text-[11px]">
                              {t(`adminFull.job.screeningTypes.${question.answerType}`)}
                            </Badge>
                            {question.isRequired ? (
                              <Badge variant="sky" className="text-[11px]">
                                {t("adminFull.job.screeningRequired")}
                              </Badge>
                            ) : null}
                            {question.isKnockout ? (
                              <Badge variant="danger" className="text-[11px]">
                                {t("adminFull.job.screeningKnockout")}
                                {question.knockoutExpectedAnswer
                                  ? t("adminFull.job.screeningExpectedAnswer", {
                                      answer: question.knockoutExpectedAnswer,
                                    })
                                  : ""}
                              </Badge>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                ) : null}
              </div>
            </div>

            <SheetFooter>
              {isRemovedFromQueue && hasNextQueueItem ? (
                <Button type="button" size="sm" onClick={onNextQueueItem}>
                  <span>{t("adminOps.drawerNextItem")}</span>
                </Button>
              ) : null}
              <Button type="button" size="sm" variant="outline" onClick={onClose}>
                <span>{t("common.close")}</span>
              </Button>
            </SheetFooter>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
