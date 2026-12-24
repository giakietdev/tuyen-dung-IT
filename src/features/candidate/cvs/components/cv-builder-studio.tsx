"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpRight,
  Award,
  Briefcase,
  CheckCircle2,
  Code2,
  Download,
  Eye,
  EyeOff,
  FileText,
  FolderGit2,
  GraduationCap,
  Languages,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  User,
} from "lucide-react";
import { useI18n, useT } from "@/components/i18n/locale-provider";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { computeDeterministicSkillMatch } from "@/features/ai/skill-matcher";
import type { MutateCvActionResult } from "@/features/candidate/cvs/actions";
import {
  buildCvDocumentModel,
  buildSafeExportFilename,
  evaluateAtsReadability,
  reorderSkillsForJobMatch,
  suggestTailoredCvLabel,
} from "@/features/candidate/cvs/builder-model";
import {
  createCvBuilderExportSchema,
  createCvBuilderSaveSchema,
  type CvBuilderDraft,
  type CvBuilderInitialData,
  type CvBuilderSaveInput,
  type CvBuilderSectionKey,
} from "@/features/candidate/cvs/builder-types";
import { CvLivePreview } from "@/features/candidate/cvs/components/cv-live-preview";
import { CvTailorPanel } from "@/features/candidate/cvs/components/cv-tailor-panel";
import { CvTemplatePicker } from "@/features/candidate/cvs/components/cv-template-picker";
import { cn } from "@/lib/utils";

export interface CvBuilderStudioProps {
  initialData: CvBuilderInitialData;
  onSaveToVault: (input: CvBuilderSaveInput) => Promise<MutateCvActionResult>;
}

type StudioFeedback = {
  type: "success" | "error" | "info";
  message: string;
  showVaultLink?: boolean;
} | null;

function moveItem<T>(items: readonly T[], index: number, direction: -1 | 1): T[] {
  const targetIndex = index + direction;
  if (targetIndex < 0 || targetIndex >= items.length) {
    return [...items];
  }
  const next = [...items];
  const current = next[index]!;
  next[index] = next[targetIndex]!;
  next[targetIndex] = current;
  return next;
}

function SectionCardHeader({
  icon,
  title,
  sectionKey,
  visible,
  onToggle,
  onAdd,
}: {
  icon: React.ReactNode;
  title: string;
  sectionKey: CvBuilderSectionKey;
  visible: boolean;
  onToggle: (key: CvBuilderSectionKey) => void;
  onAdd?: () => void;
}) {
  const t = useT();
  return (
    <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
      <CardTitle className="flex items-center gap-2 text-base">
        {icon}
        <span>{title}</span>
      </CardTitle>
      <div className="flex items-center gap-2">
        <button
          type="button"
          data-testid={`cv-section-toggle-${sectionKey}`}
          aria-pressed={visible}
          aria-label={t("cvBuilder.editor.toggleSectionAria", { section: title })}
          onClick={() => onToggle(sectionKey)}
          className={cn(
            "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors duration-150",
            visible
              ? "border-[var(--accent-primary)]/25 bg-[var(--accent-primary-soft)] text-[var(--status-success-text)]"
              : "border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-muted)]"
          )}
        >
          {visible ? (
            <Eye className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          )}
          <span>
            {visible ? t("cvBuilder.editor.sectionVisible") : t("cvBuilder.editor.sectionHidden")}
          </span>
        </button>

        {onAdd ? (
          <Button type="button" variant="outline" size="sm" onClick={onAdd}>
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("cvBuilder.editor.addItemAction")}</span>
          </Button>
        ) : null}
      </div>
    </CardHeader>
  );
}

function ItemToolbar({
  included,
  index,
  total,
  onToggleIncluded,
  onMoveUp,
  onMoveDown,
  onRemove,
}: {
  included: boolean;
  index: number;
  total: number;
  onToggleIncluded: (checked: boolean) => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onRemove: () => void;
}) {
  const t = useT();
  return (
    <div className="flex items-center justify-between gap-2 border-b border-[var(--border-default)] pb-2">
      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
        <input
          type="checkbox"
          checked={included}
          aria-label={t("cvBuilder.editor.toggleItemAria")}
          onChange={(event) => onToggleIncluded(event.target.checked)}
          className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent-primary)]"
        />
        <span>
          {included ? t("cvBuilder.editor.sectionVisible") : t("cvBuilder.editor.sectionHidden")}
        </span>
      </label>

      <div className="flex items-center gap-1">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          disabled={index === 0}
          aria-label={t("cvBuilder.editor.moveUpAction")}
          onClick={onMoveUp}
          className="h-7 w-7"
        >
          <ArrowUp className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          disabled={index === total - 1}
          aria-label={t("cvBuilder.editor.moveDownAction")}
          onClick={onMoveDown}
          className="h-7 w-7"
        >
          <ArrowDown className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t("cvBuilder.editor.removeItemAction")}
          onClick={onRemove}
          className="h-7 w-7 text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)]"
        >
          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

export function CvBuilderStudio({ initialData, onSaveToVault }: CvBuilderStudioProps) {
  const { locale, t } = useI18n();
  const [draft, setDraft] = React.useState<CvBuilderDraft>(initialData.initialDraft);
  const [selectedJobSlug, setSelectedJobSlug] = React.useState<string | null>(
    initialData.initialJobSlug
  );
  const [cvCount, setCvCount] = React.useState<number>(initialData.cvCount);
  const [mobileTab, setMobileTab] = React.useState<"content" | "preview">("content");
  const [isSaving, setIsSaving] = React.useState(false);
  const [isDownloading, setIsDownloading] = React.useState(false);
  const [feedback, setFeedback] = React.useState<StudioFeedback>(null);

  const idCounterRef = React.useRef(1);
  const labelFieldId = React.useId();
  const defaultCheckboxId = React.useId();

  function nextId(prefix: string): string {
    const seq = idCounterRef.current;
    idCounterRef.current += 1;
    return `${prefix}-new-${seq}`;
  }

  const selectedJob = React.useMemo(
    () => initialData.tailorJobs.find((job) => job.slug === selectedJobSlug) ?? null,
    [initialData.tailorJobs, selectedJobSlug]
  );

  const model = React.useMemo(() => buildCvDocumentModel(draft), [draft]);
  const atsReport = React.useMemo(() => evaluateAtsReadability(model), [model]);
  const matchResult = React.useMemo(() => {
    if (!selectedJob) {
      return null;
    }
    return computeDeterministicSkillMatch({
      rawText: model.plainTextForMatching,
      jobSkills: selectedJob.skills,
    });
  }, [selectedJob, model.plainTextForMatching]);

  const isVaultFull = cvCount >= initialData.vaultLimit;

  function toggleSection(key: CvBuilderSectionKey) {
    setDraft((prev) => ({
      ...prev,
      sections: {
        ...prev.sections,
        [key]: !prev.sections[key],
      },
    }));
  }

  function handleReorderSkills() {
    if (!selectedJob) {
      return;
    }
    setDraft((prev) => ({
      ...prev,
      sections: {
        ...prev.sections,
        skills: true,
      },
      skills: reorderSkillsForJobMatch(prev.skills, selectedJob.skills),
    }));
    setFeedback({
      type: "info",
      message: t("cvBuilder.tailor.reorderSkillsDone"),
    });
  }

  function handleAddMissingSkill(skillName: string) {
    const trimmed = skillName.trim();
    if (!trimmed) {
      return;
    }
    const lowerTarget = trimmed.toLowerCase();
    setDraft((prev) => {
      const existingIndex = prev.skills.findIndex(
        (item) => item.label.trim().toLowerCase() === lowerTarget
      );
      if (existingIndex >= 0) {
        return {
          ...prev,
          sections: { ...prev.sections, skills: true },
          skills: prev.skills.map((item, idx) =>
            idx === existingIndex ? { ...item, included: true } : item
          ),
        };
      }
      if (prev.skills.length >= 40) {
        return prev;
      }
      return {
        ...prev,
        sections: { ...prev.sections, skills: true },
        skills: [
          ...prev.skills,
          { id: nextId("skill"), label: trimmed, years: null, included: true },
        ],
      };
    });
  }

  function handleApplySuggestedLabel() {
    if (!selectedJob) {
      return;
    }
    setDraft((prev) => ({
      ...prev,
      label: suggestTailoredCvLabel(selectedJob.title, selectedJob.organizationName),
    }));
  }

  function handleResetDraft() {
    setDraft(initialData.initialDraft);
    setSelectedJobSlug(initialData.initialJobSlug);
    setFeedback(null);
  }

  async function handleDownloadPdf() {
    setFeedback(null);
    const exportInput = {
      templateId: draft.templateId,
      label: draft.label,
      sections: draft.sections,
      contact: draft.contact,
      summary: draft.summary,
      skills: draft.skills,
      workExperience: draft.workExperience,
      projects: draft.projects,
      education: draft.education,
      certificates: draft.certificates,
      languages: draft.languages,
    };

    const parsed = createCvBuilderExportSchema(locale).safeParse(exportInput);
    if (!parsed.success) {
      setFeedback({
        type: "error",
        message: parsed.error.issues[0]?.message ?? t("cvBuilder.actions.validationError"),
      });
      return;
    }

    setIsDownloading(true);
    let objectUrl: string | null = null;
    try {
      const response = await fetch("/api/candidate/cvs/export-pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });

      if (!response.ok) {
        let errorMsg = t("cvBuilder.actions.genericError");
        try {
          const payload = (await response.json()) as { error?: string };
          if (payload.error) {
            errorMsg = payload.error;
          }
        } catch {
          // Non-JSON error body; keep generic fallback.
        }
        setFeedback({ type: "error", message: errorMsg });
        return;
      }

      const blob = await response.blob();
      objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = buildSafeExportFilename(parsed.data.label);
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();

      setFeedback({
        type: "success",
        message: t("cvBuilder.actions.downloadSuccess"),
      });
    } catch {
      setFeedback({
        type: "error",
        message: t("cvBuilder.actions.genericError"),
      });
    } finally {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
      setIsDownloading(false);
    }
  }

  async function handleSaveToVault() {
    if (isVaultFull || isSaving) {
      return;
    }
    setFeedback(null);

    const parsed = createCvBuilderSaveSchema(locale).safeParse(draft);
    if (!parsed.success) {
      setFeedback({
        type: "error",
        message: parsed.error.issues[0]?.message ?? t("cvBuilder.actions.validationError"),
      });
      return;
    }

    setIsSaving(true);
    try {
      const result = await onSaveToVault(parsed.data);
      if (!result.ok) {
        setFeedback({
          type: "error",
          message:
            result.code === "CV_LIMIT_REACHED"
              ? t("cvBuilder.actions.vaultFullError")
              : result.error,
        });
        return;
      }

      setCvCount((prev) => prev + 1);
      setFeedback({
        type: "success",
        message: t("cvBuilder.actions.saveSuccess"),
        showVaultLink: true,
      });
    } catch {
      setFeedback({
        type: "error",
        message: t("cvBuilder.actions.genericError"),
      });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {/* Top Studio Navigation & Meta Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-crisp)] sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="sky">
            <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("cvBuilder.deterministicBadge")}</span>
          </Badge>
          <Badge variant={isVaultFull ? "coral" : "outline"} className="tabular-nums">
            {t("cvBuilder.vaultQuota.counterLabel", {
              count: cvCount,
              limit: initialData.vaultLimit,
            })}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/candidate/cvs"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("cvBuilder.backToVaultAction")}</span>
          </Link>
          <Link
            href="/candidate/profile"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <User className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("cvBuilder.backToProfileAction")}</span>
          </Link>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="cv-builder-reset-btn"
            onClick={handleResetDraft}
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("cvBuilder.actions.resetDraft")}</span>
          </Button>
        </div>
      </div>

      {!initialData.hasProfileContent ? (
        <div className="flex flex-col gap-2 rounded-xl border border-[#bae6fd] bg-[var(--accent-sky-soft)]/50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-[var(--accent-sky-text)]">
              {t("cvBuilder.emptyProfileTitle")}
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-secondary)]">
              {t("cvBuilder.emptyProfileDescription")}
            </p>
          </div>
          <Link
            href="/candidate/profile"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "shrink-0")}
          >
            <span>{t("cvBuilder.backToProfileAction")}</span>
            <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          </Link>
        </div>
      ) : null}

      {/* Mobile / Tablet 2-Tab Switcher */}
      <div
        role="tablist"
        aria-label={t("cvBuilder.pageTitle")}
        className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-1 lg:hidden"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "content"}
          onClick={() => setMobileTab("content")}
          className={cn(
            "cursor-pointer rounded-lg px-3 py-2 text-sm font-semibold transition-colors duration-150",
            mobileTab === "content"
              ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
              : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          )}
        >
          {t("cvBuilder.editor.tabContent")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "preview"}
          onClick={() => setMobileTab("preview")}
          className={cn(
            "cursor-pointer rounded-lg px-3 py-2 text-sm font-semibold transition-colors duration-150",
            mobileTab === "preview"
              ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
              : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          )}
        >
          {t("cvBuilder.editor.tabPreview")}
        </button>
      </div>

      {/* Main Split Studio */}
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.02fr)] lg:items-start lg:gap-6">
        {/* Left Pane: Controls & Editors */}
        <div
          className={cn(
            "flex min-w-0 flex-col gap-5",
            mobileTab !== "content" ? "hidden lg:flex" : "flex"
          )}
        >
          <CvTemplatePicker
            value={draft.templateId}
            onChange={(templateId) => setDraft((prev) => ({ ...prev, templateId }))}
          />

          <CvTailorPanel
            tailorJobs={initialData.tailorJobs}
            selectedJobSlug={selectedJobSlug}
            onSelectJobSlug={setSelectedJobSlug}
            matchResult={matchResult}
            requestedJobUnavailable={initialData.requestedJobUnavailable}
            onReorderSkills={handleReorderSkills}
            onAddMissingSkill={handleAddMissingSkill}
            onApplySuggestedLabel={handleApplySuggestedLabel}
          />

          {/* Publish / Export Card */}
          <Card className="shadow-[var(--shadow-crisp)]">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <FileText
                    className="h-4 w-4 text-[var(--accent-primary)]"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>{t("cvBuilder.editor.cvLabelField")}</span>
                </CardTitle>
                <span className="text-xs font-medium tabular-nums text-[var(--text-muted)]">
                  {t("cvBuilder.vaultQuota.counterLabel", {
                    count: cvCount,
                    limit: initialData.vaultLimit,
                  })}
                </span>
              </div>
            </CardHeader>

            <CardContent className="flex flex-col gap-3.5">
              <div className="flex flex-col gap-1.5">
                <label htmlFor={labelFieldId} className="sr-only">
                  {t("cvBuilder.editor.cvLabelField")}
                </label>
                <Input
                  id={labelFieldId}
                  value={draft.label}
                  maxLength={120}
                  onChange={(event) =>
                    setDraft((prev) => ({ ...prev, label: event.target.value }))
                  }
                  placeholder={t("cvBuilder.editor.cvLabelPlaceholder")}
                />
              </div>

              <label
                htmlFor={defaultCheckboxId}
                className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--text-secondary)]"
              >
                <input
                  id={defaultCheckboxId}
                  type="checkbox"
                  checked={draft.setAsDefault}
                  disabled={isVaultFull}
                  onChange={(event) =>
                    setDraft((prev) => ({ ...prev, setAsDefault: event.target.checked }))
                  }
                  className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent-primary)]"
                />
                <span>{t("cvBuilder.editor.setAsDefaultLabel")}</span>
              </label>

              {isVaultFull ? (
                <div
                  role="status"
                  data-testid="cv-vault-full-banner"
                  className="flex flex-col gap-2.5 rounded-xl border border-[#fed7aa] bg-[var(--accent-coral-soft)] p-3.5 text-xs text-[var(--accent-coral-text)]"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <div>
                      <p className="font-semibold">
                        {t("cvBuilder.vaultQuota.fullTitle", {
                          count: cvCount,
                          limit: initialData.vaultLimit,
                        })}
                      </p>
                      <p className="mt-1 leading-relaxed">
                        {t("cvBuilder.vaultQuota.fullDescription")}
                      </p>
                    </div>
                  </div>
                  <div>
                    <Link
                      href="/candidate/cvs"
                      className={cn(
                        buttonVariants({ variant: "outline", size: "sm" }),
                        "bg-[var(--bg-surface)]"
                      )}
                    >
                      <span>{t("cvBuilder.vaultQuota.manageVaultAction")}</span>
                      <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              ) : null}

              {feedback ? (
                <div
                  role={feedback.type === "error" ? "alert" : "status"}
                  data-testid="cv-builder-feedback"
                  className={cn(
                    "flex flex-col gap-2.5 rounded-xl border p-3.5 text-xs",
                    feedback.type === "success"
                      ? "border-[var(--status-success)]/30 bg-[var(--status-success-soft)] text-[var(--status-success-text)]"
                      : feedback.type === "error"
                        ? "border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] text-[var(--status-danger-text)]"
                        : "border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[var(--accent-sky-text)]"
                  )}
                >
                  <div className="flex items-start gap-2">
                    {feedback.type === "error" ? (
                      <AlertCircle
                        className="mt-0.5 h-4 w-4 shrink-0"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    ) : (
                      <CheckCircle2
                        className="mt-0.5 h-4 w-4 shrink-0"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    )}
                    <span className="font-medium leading-relaxed">{feedback.message}</span>
                  </div>

                  {feedback.showVaultLink ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href="/candidate/cvs"
                        className={cn(
                          buttonVariants({ variant: "outline", size: "sm" }),
                          "bg-[var(--bg-surface)]"
                        )}
                      >
                        <span>{t("cvBuilder.actions.viewVaultAction")}</span>
                        <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      </Link>
                      {selectedJob ? (
                        <Link
                          href={`/jobs/${selectedJob.slug}`}
                          className={buttonVariants({ variant: "default", size: "sm" })}
                        >
                          <span>{t("jobs.applyNow")}</span>
                          <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        </Link>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  data-testid="cv-builder-download-pdf-btn"
                  disabled={isDownloading}
                  onClick={handleDownloadPdf}
                >
                  {isDownloading ? (
                    <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <Download className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  )}
                  <span>
                    {isDownloading
                      ? t("cvBuilder.actions.downloadingPdf")
                      : t("cvBuilder.actions.downloadPdf")}
                  </span>
                </Button>

                <Button
                  type="button"
                  data-testid="cv-builder-save-vault-btn"
                  disabled={isVaultFull || isSaving}
                  onClick={handleSaveToVault}
                >
                  {isSaving ? (
                    <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <Save className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  )}
                  <span>
                    {isSaving
                      ? t("cvBuilder.actions.savingToVault")
                      : t("cvBuilder.actions.saveToVault")}
                  </span>
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* 1. Contact Section */}
          <Card className="shadow-[var(--shadow-crisp)]">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <User
                  className="h-4 w-4 text-[var(--accent-primary)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>{t("cvBuilder.editor.sections.contact")}</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-[var(--text-secondary)]">
                  {t("cvBuilder.editor.fields.fullName")}
                </label>
                <Input
                  value={draft.contact.fullName}
                  maxLength={120}
                  placeholder={t("cvBuilder.editor.fields.fullNamePlaceholder")}
                  onChange={(event) =>
                    setDraft((prev) => ({
                      ...prev,
                      contact: { ...prev.contact, fullName: event.target.value },
                    }))
                  }
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-[var(--text-secondary)]">
                  {t("cvBuilder.editor.fields.headline")}
                </label>
                <Input
                  value={draft.contact.headline ?? ""}
                  maxLength={180}
                  placeholder={t("cvBuilder.editor.fields.headlinePlaceholder")}
                  onChange={(event) =>
                    setDraft((prev) => ({
                      ...prev,
                      contact: { ...prev.contact, headline: event.target.value || null },
                    }))
                  }
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-[var(--text-secondary)]">
                  {t("cvBuilder.editor.fields.email")}
                </label>
                <Input
                  type="email"
                  value={draft.contact.email ?? ""}
                  maxLength={160}
                  placeholder={t("cvBuilder.editor.fields.emailPlaceholder")}
                  onChange={(event) =>
                    setDraft((prev) => ({
                      ...prev,
                      contact: { ...prev.contact, email: event.target.value || null },
                    }))
                  }
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-[var(--text-secondary)]">
                  {t("cvBuilder.editor.fields.phone")}
                </label>
                <Input
                  value={draft.contact.phone ?? ""}
                  maxLength={30}
                  placeholder={t("cvBuilder.editor.fields.phonePlaceholder")}
                  onChange={(event) =>
                    setDraft((prev) => ({
                      ...prev,
                      contact: { ...prev.contact, phone: event.target.value || null },
                    }))
                  }
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-[var(--text-secondary)]">
                  {t("cvBuilder.editor.fields.location")}
                </label>
                <Input
                  value={draft.contact.location ?? ""}
                  maxLength={100}
                  placeholder={t("cvBuilder.editor.fields.locationPlaceholder")}
                  onChange={(event) =>
                    setDraft((prev) => ({
                      ...prev,
                      contact: { ...prev.contact, location: event.target.value || null },
                    }))
                  }
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-[var(--text-secondary)]">
                  {t("cvBuilder.editor.fields.githubUrl")}
                </label>
                <Input
                  type="url"
                  value={draft.contact.githubUrl ?? ""}
                  maxLength={500}
                  placeholder={t("cvBuilder.editor.fields.githubUrlPlaceholder")}
                  onChange={(event) =>
                    setDraft((prev) => ({
                      ...prev,
                      contact: { ...prev.contact, githubUrl: event.target.value || null },
                    }))
                  }
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-[var(--text-secondary)]">
                  {t("cvBuilder.editor.fields.linkedinUrl")}
                </label>
                <Input
                  type="url"
                  value={draft.contact.linkedinUrl ?? ""}
                  maxLength={500}
                  placeholder={t("cvBuilder.editor.fields.linkedinUrlPlaceholder")}
                  onChange={(event) =>
                    setDraft((prev) => ({
                      ...prev,
                      contact: { ...prev.contact, linkedinUrl: event.target.value || null },
                    }))
                  }
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-[var(--text-secondary)]">
                  {t("cvBuilder.editor.fields.portfolioUrl")}
                </label>
                <Input
                  type="url"
                  value={draft.contact.portfolioUrl ?? ""}
                  maxLength={500}
                  placeholder={t("cvBuilder.editor.fields.portfolioUrlPlaceholder")}
                  onChange={(event) =>
                    setDraft((prev) => ({
                      ...prev,
                      contact: { ...prev.contact, portfolioUrl: event.target.value || null },
                    }))
                  }
                />
              </div>
            </CardContent>
          </Card>

          {/* 2. Summary Section */}
          <Card className="shadow-[var(--shadow-crisp)]">
            <SectionCardHeader
              icon={
                <FileText
                  className="h-4 w-4 text-[var(--accent-primary)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              }
              title={t("cvBuilder.editor.sections.summary")}
              sectionKey="summary"
              visible={draft.sections.summary}
              onToggle={toggleSection}
            />
            {draft.sections.summary ? (
              <CardContent className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-[var(--text-secondary)]">
                  {t("cvBuilder.editor.fields.summary")}
                </label>
                <textarea
                  rows={4}
                  maxLength={2000}
                  value={draft.summary ?? ""}
                  placeholder={t("cvBuilder.editor.fields.summaryPlaceholder")}
                  onChange={(event) =>
                    setDraft((prev) => ({ ...prev, summary: event.target.value || null }))
                  }
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20"
                />
              </CardContent>
            ) : null}
          </Card>

          {/* 3. Skills Section */}
          <Card className="shadow-[var(--shadow-crisp)]">
            <SectionCardHeader
              icon={
                <Code2
                  className="h-4 w-4 text-[var(--accent-primary)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              }
              title={t("cvBuilder.editor.sections.skills")}
              sectionKey="skills"
              visible={draft.sections.skills}
              onToggle={toggleSection}
              onAdd={() =>
                setDraft((prev) => {
                  if (prev.skills.length >= 40) {
                    return prev;
                  }
                  return {
                    ...prev,
                    sections: { ...prev.sections, skills: true },
                    skills: [
                      ...prev.skills,
                      { id: nextId("skill"), label: "", years: null, included: true },
                    ],
                  };
                })
              }
            />
            {draft.sections.skills ? (
              <CardContent className="flex flex-col gap-2.5">
                {draft.skills.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    {t("cvBuilder.editor.emptySectionHint")}
                  </p>
                ) : (
                  draft.skills.map((skill, idx) => (
                    <div
                      key={skill.id}
                      className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2.5"
                    >
                      <input
                        type="checkbox"
                        checked={skill.included}
                        aria-label={t("cvBuilder.editor.toggleItemAria")}
                        onChange={(event) =>
                          setDraft((prev) => ({
                            ...prev,
                            skills: prev.skills.map((item, i) =>
                              i === idx ? { ...item, included: event.target.checked } : item
                            ),
                          }))
                        }
                        className="h-4 w-4 shrink-0 rounded border-[var(--border-strong)] accent-[var(--accent-primary)]"
                      />
                      <Input
                        value={skill.label}
                        maxLength={80}
                        aria-label={t("cvBuilder.editor.fields.skillName")}
                        placeholder={t("cvBuilder.editor.fields.skillNamePlaceholder")}
                        onChange={(event) =>
                          setDraft((prev) => ({
                            ...prev,
                            skills: prev.skills.map((item, i) =>
                              i === idx ? { ...item, label: event.target.value } : item
                            ),
                          }))
                        }
                        className="min-w-[140px] flex-1"
                      />
                      <Input
                        type="number"
                        min={0}
                        max={50}
                        value={skill.years ?? ""}
                        aria-label={t("cvBuilder.editor.fields.skillYears")}
                        placeholder={t("cvBuilder.editor.fields.skillYears")}
                        onChange={(event) => {
                          const raw = event.target.value;
                          const parsed = raw === "" ? null : Number(raw);
                          setDraft((prev) => ({
                            ...prev,
                            skills: prev.skills.map((item, i) =>
                              i === idx
                                ? {
                                    ...item,
                                    years:
                                      parsed !== null && Number.isFinite(parsed) ? parsed : null,
                                  }
                                : item
                            ),
                          }));
                        }}
                        className="w-24 tabular-nums"
                      />
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          disabled={idx === 0}
                          aria-label={t("cvBuilder.editor.moveUpAction")}
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              skills: moveItem(prev.skills, idx, -1),
                            }))
                          }
                          className="h-8 w-8"
                        >
                          <ArrowUp className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          disabled={idx === draft.skills.length - 1}
                          aria-label={t("cvBuilder.editor.moveDownAction")}
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              skills: moveItem(prev.skills, idx, 1),
                            }))
                          }
                          className="h-8 w-8"
                        >
                          <ArrowDown className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={t("cvBuilder.editor.removeItemAction")}
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              skills: prev.skills.filter((_, i) => i !== idx),
                            }))
                          }
                          className="h-8 w-8 text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            ) : null}
          </Card>

          {/* 4. Work Experience Section */}
          <Card className="shadow-[var(--shadow-crisp)]">
            <SectionCardHeader
              icon={
                <Briefcase
                  className="h-4 w-4 text-[var(--accent-primary)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              }
              title={t("cvBuilder.editor.sections.workExperience")}
              sectionKey="workExperience"
              visible={draft.sections.workExperience}
              onToggle={toggleSection}
              onAdd={() =>
                setDraft((prev) => {
                  if (prev.workExperience.length >= 20) {
                    return prev;
                  }
                  return {
                    ...prev,
                    sections: { ...prev.sections, workExperience: true },
                    workExperience: [
                      ...prev.workExperience,
                      {
                        id: nextId("work"),
                        company: "",
                        role: "",
                        period: null,
                        summary: null,
                        included: true,
                      },
                    ],
                  };
                })
              }
            />
            {draft.sections.workExperience ? (
              <CardContent className="flex flex-col gap-3">
                {draft.workExperience.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    {t("cvBuilder.editor.emptySectionHint")}
                  </p>
                ) : (
                  draft.workExperience.map((item, idx) => (
                    <div
                      key={item.id}
                      className="flex flex-col gap-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3"
                    >
                      <ItemToolbar
                        included={item.included}
                        index={idx}
                        total={draft.workExperience.length}
                        onToggleIncluded={(checked) =>
                          setDraft((prev) => ({
                            ...prev,
                            workExperience: prev.workExperience.map((row, i) =>
                              i === idx ? { ...row, included: checked } : row
                            ),
                          }))
                        }
                        onMoveUp={() =>
                          setDraft((prev) => ({
                            ...prev,
                            workExperience: moveItem(prev.workExperience, idx, -1),
                          }))
                        }
                        onMoveDown={() =>
                          setDraft((prev) => ({
                            ...prev,
                            workExperience: moveItem(prev.workExperience, idx, 1),
                          }))
                        }
                        onRemove={() =>
                          setDraft((prev) => ({
                            ...prev,
                            workExperience: prev.workExperience.filter((_, i) => i !== idx),
                          }))
                        }
                      />

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <Input
                          value={item.role}
                          maxLength={140}
                          aria-label={t("cvBuilder.editor.fields.role")}
                          placeholder={t("cvBuilder.editor.fields.rolePlaceholder")}
                          onChange={(event) =>
                            setDraft((prev) => ({
                              ...prev,
                              workExperience: prev.workExperience.map((row, i) =>
                                i === idx ? { ...row, role: event.target.value } : row
                              ),
                            }))
                          }
                        />
                        <Input
                          value={item.company}
                          maxLength={140}
                          aria-label={t("cvBuilder.editor.fields.company")}
                          placeholder={t("cvBuilder.editor.fields.companyPlaceholder")}
                          onChange={(event) =>
                            setDraft((prev) => ({
                              ...prev,
                              workExperience: prev.workExperience.map((row, i) =>
                                i === idx ? { ...row, company: event.target.value } : row
                              ),
                            }))
                          }
                        />
                      </div>

                      <Input
                        value={item.period ?? ""}
                        maxLength={80}
                        aria-label={t("cvBuilder.editor.fields.period")}
                        placeholder={t("cvBuilder.editor.fields.periodPlaceholder")}
                        onChange={(event) =>
                          setDraft((prev) => ({
                            ...prev,
                            workExperience: prev.workExperience.map((row, i) =>
                              i === idx ? { ...row, period: event.target.value || null } : row
                            ),
                          }))
                        }
                      />

                      <textarea
                        rows={3}
                        maxLength={1200}
                        value={item.summary ?? ""}
                        aria-label={t("cvBuilder.editor.fields.workSummary")}
                        placeholder={t("cvBuilder.editor.fields.workSummaryPlaceholder")}
                        onChange={(event) =>
                          setDraft((prev) => ({
                            ...prev,
                            workExperience: prev.workExperience.map((row, i) =>
                              i === idx ? { ...row, summary: event.target.value || null } : row
                            ),
                          }))
                        }
                        className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20"
                      />
                    </div>
                  ))
                )}
              </CardContent>
            ) : null}
          </Card>

          {/* 5. Projects Section */}
          <Card className="shadow-[var(--shadow-crisp)]">
            <SectionCardHeader
              icon={
                <FolderGit2
                  className="h-4 w-4 text-[var(--accent-primary)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              }
              title={t("cvBuilder.editor.sections.projects")}
              sectionKey="projects"
              visible={draft.sections.projects}
              onToggle={toggleSection}
              onAdd={() =>
                setDraft((prev) => {
                  if (prev.projects.length >= 20) {
                    return prev;
                  }
                  return {
                    ...prev,
                    sections: { ...prev.sections, projects: true },
                    projects: [
                      ...prev.projects,
                      {
                        id: nextId("project"),
                        name: "",
                        role: null,
                        techStack: null,
                        summary: null,
                        url: null,
                        included: true,
                      },
                    ],
                  };
                })
              }
            />
            {draft.sections.projects ? (
              <CardContent className="flex flex-col gap-3">
                {draft.projects.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    {t("cvBuilder.editor.emptySectionHint")}
                  </p>
                ) : (
                  draft.projects.map((item, idx) => (
                    <div
                      key={item.id}
                      className="flex flex-col gap-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3"
                    >
                      <ItemToolbar
                        included={item.included}
                        index={idx}
                        total={draft.projects.length}
                        onToggleIncluded={(checked) =>
                          setDraft((prev) => ({
                            ...prev,
                            projects: prev.projects.map((row, i) =>
                              i === idx ? { ...row, included: checked } : row
                            ),
                          }))
                        }
                        onMoveUp={() =>
                          setDraft((prev) => ({
                            ...prev,
                            projects: moveItem(prev.projects, idx, -1),
                          }))
                        }
                        onMoveDown={() =>
                          setDraft((prev) => ({
                            ...prev,
                            projects: moveItem(prev.projects, idx, 1),
                          }))
                        }
                        onRemove={() =>
                          setDraft((prev) => ({
                            ...prev,
                            projects: prev.projects.filter((_, i) => i !== idx),
                          }))
                        }
                      />

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <Input
                          value={item.name}
                          maxLength={140}
                          aria-label={t("cvBuilder.editor.fields.projectName")}
                          placeholder={t("cvBuilder.editor.fields.projectNamePlaceholder")}
                          onChange={(event) =>
                            setDraft((prev) => ({
                              ...prev,
                              projects: prev.projects.map((row, i) =>
                                i === idx ? { ...row, name: event.target.value } : row
                              ),
                            }))
                          }
                        />
                        <Input
                          value={item.role ?? ""}
                          maxLength={100}
                          aria-label={t("cvBuilder.editor.fields.projectRole")}
                          placeholder={t("cvBuilder.editor.fields.projectRolePlaceholder")}
                          onChange={(event) =>
                            setDraft((prev) => ({
                              ...prev,
                              projects: prev.projects.map((row, i) =>
                                i === idx ? { ...row, role: event.target.value || null } : row
                              ),
                            }))
                          }
                        />
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <Input
                          value={item.techStack ?? ""}
                          maxLength={300}
                          aria-label={t("cvBuilder.editor.fields.projectTechStack")}
                          placeholder={t("cvBuilder.editor.fields.projectTechStackPlaceholder")}
                          onChange={(event) =>
                            setDraft((prev) => ({
                              ...prev,
                              projects: prev.projects.map((row, i) =>
                                i === idx ? { ...row, techStack: event.target.value || null } : row
                              ),
                            }))
                          }
                        />
                        <Input
                          type="url"
                          value={item.url ?? ""}
                          maxLength={500}
                          aria-label={t("cvBuilder.editor.fields.projectUrl")}
                          placeholder={t("cvBuilder.editor.fields.projectUrlPlaceholder")}
                          onChange={(event) =>
                            setDraft((prev) => ({
                              ...prev,
                              projects: prev.projects.map((row, i) =>
                                i === idx ? { ...row, url: event.target.value || null } : row
                              ),
                            }))
                          }
                        />
                      </div>

                      <textarea
                        rows={3}
                        maxLength={1200}
                        value={item.summary ?? ""}
                        aria-label={t("cvBuilder.editor.fields.projectSummary")}
                        placeholder={t("cvBuilder.editor.fields.projectSummaryPlaceholder")}
                        onChange={(event) =>
                          setDraft((prev) => ({
                            ...prev,
                            projects: prev.projects.map((row, i) =>
                              i === idx ? { ...row, summary: event.target.value || null } : row
                            ),
                          }))
                        }
                        className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20"
                      />
                    </div>
                  ))
                )}
              </CardContent>
            ) : null}
          </Card>

          {/* 6. Education Section */}
          <Card className="shadow-[var(--shadow-crisp)]">
            <SectionCardHeader
              icon={
                <GraduationCap
                  className="h-4 w-4 text-[var(--accent-primary)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              }
              title={t("cvBuilder.editor.sections.education")}
              sectionKey="education"
              visible={draft.sections.education}
              onToggle={toggleSection}
              onAdd={() =>
                setDraft((prev) => {
                  if (prev.education.length >= 10) {
                    return prev;
                  }
                  return {
                    ...prev,
                    sections: { ...prev.sections, education: true },
                    education: [
                      ...prev.education,
                      {
                        id: nextId("edu"),
                        school: "",
                        degree: null,
                        period: null,
                        included: true,
                      },
                    ],
                  };
                })
              }
            />
            {draft.sections.education ? (
              <CardContent className="flex flex-col gap-3">
                {draft.education.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    {t("cvBuilder.editor.emptySectionHint")}
                  </p>
                ) : (
                  draft.education.map((item, idx) => (
                    <div
                      key={item.id}
                      className="flex flex-col gap-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3"
                    >
                      <ItemToolbar
                        included={item.included}
                        index={idx}
                        total={draft.education.length}
                        onToggleIncluded={(checked) =>
                          setDraft((prev) => ({
                            ...prev,
                            education: prev.education.map((row, i) =>
                              i === idx ? { ...row, included: checked } : row
                            ),
                          }))
                        }
                        onMoveUp={() =>
                          setDraft((prev) => ({
                            ...prev,
                            education: moveItem(prev.education, idx, -1),
                          }))
                        }
                        onMoveDown={() =>
                          setDraft((prev) => ({
                            ...prev,
                            education: moveItem(prev.education, idx, 1),
                          }))
                        }
                        onRemove={() =>
                          setDraft((prev) => ({
                            ...prev,
                            education: prev.education.filter((_, i) => i !== idx),
                          }))
                        }
                      />

                      <Input
                        value={item.school}
                        maxLength={160}
                        aria-label={t("cvBuilder.editor.fields.school")}
                        placeholder={t("cvBuilder.editor.fields.schoolPlaceholder")}
                        onChange={(event) =>
                          setDraft((prev) => ({
                            ...prev,
                            education: prev.education.map((row, i) =>
                              i === idx ? { ...row, school: event.target.value } : row
                            ),
                          }))
                        }
                      />
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <Input
                          value={item.degree ?? ""}
                          maxLength={160}
                          aria-label={t("cvBuilder.editor.fields.degree")}
                          placeholder={t("cvBuilder.editor.fields.degreePlaceholder")}
                          onChange={(event) =>
                            setDraft((prev) => ({
                              ...prev,
                              education: prev.education.map((row, i) =>
                                i === idx ? { ...row, degree: event.target.value || null } : row
                              ),
                            }))
                          }
                        />
                        <Input
                          value={item.period ?? ""}
                          maxLength={80}
                          aria-label={t("cvBuilder.editor.fields.educationPeriod")}
                          placeholder={t("cvBuilder.editor.fields.educationPeriodPlaceholder")}
                          onChange={(event) =>
                            setDraft((prev) => ({
                              ...prev,
                              education: prev.education.map((row, i) =>
                                i === idx ? { ...row, period: event.target.value || null } : row
                              ),
                            }))
                          }
                        />
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            ) : null}
          </Card>

          {/* 7. Certificates Section */}
          <Card className="shadow-[var(--shadow-crisp)]">
            <SectionCardHeader
              icon={
                <Award
                  className="h-4 w-4 text-[var(--accent-primary)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              }
              title={t("cvBuilder.editor.sections.certificates")}
              sectionKey="certificates"
              visible={draft.sections.certificates}
              onToggle={toggleSection}
              onAdd={() =>
                setDraft((prev) => {
                  if (prev.certificates.length >= 20) {
                    return prev;
                  }
                  return {
                    ...prev,
                    sections: { ...prev.sections, certificates: true },
                    certificates: [
                      ...prev.certificates,
                      { id: nextId("cert"), text: "", included: true },
                    ],
                  };
                })
              }
            />
            {draft.sections.certificates ? (
              <CardContent className="flex flex-col gap-2.5">
                {draft.certificates.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    {t("cvBuilder.editor.emptySectionHint")}
                  </p>
                ) : (
                  draft.certificates.map((item, idx) => (
                    <div
                      key={item.id}
                      className="flex flex-col gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2.5"
                    >
                      <ItemToolbar
                        included={item.included}
                        index={idx}
                        total={draft.certificates.length}
                        onToggleIncluded={(checked) =>
                          setDraft((prev) => ({
                            ...prev,
                            certificates: prev.certificates.map((row, i) =>
                              i === idx ? { ...row, included: checked } : row
                            ),
                          }))
                        }
                        onMoveUp={() =>
                          setDraft((prev) => ({
                            ...prev,
                            certificates: moveItem(prev.certificates, idx, -1),
                          }))
                        }
                        onMoveDown={() =>
                          setDraft((prev) => ({
                            ...prev,
                            certificates: moveItem(prev.certificates, idx, 1),
                          }))
                        }
                        onRemove={() =>
                          setDraft((prev) => ({
                            ...prev,
                            certificates: prev.certificates.filter((_, i) => i !== idx),
                          }))
                        }
                      />
                      <Input
                        value={item.text}
                        maxLength={200}
                        aria-label={t("cvBuilder.editor.fields.certificateText")}
                        placeholder={t("cvBuilder.editor.fields.certificatePlaceholder")}
                        onChange={(event) =>
                          setDraft((prev) => ({
                            ...prev,
                            certificates: prev.certificates.map((row, i) =>
                              i === idx ? { ...row, text: event.target.value } : row
                            ),
                          }))
                        }
                      />
                    </div>
                  ))
                )}
              </CardContent>
            ) : null}
          </Card>

          {/* 8. Languages Section */}
          <Card className="shadow-[var(--shadow-crisp)]">
            <SectionCardHeader
              icon={
                <Languages
                  className="h-4 w-4 text-[var(--accent-primary)]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              }
              title={t("cvBuilder.editor.sections.languages")}
              sectionKey="languages"
              visible={draft.sections.languages}
              onToggle={toggleSection}
              onAdd={() =>
                setDraft((prev) => {
                  if (prev.languages.length >= 10) {
                    return prev;
                  }
                  return {
                    ...prev,
                    sections: { ...prev.sections, languages: true },
                    languages: [
                      ...prev.languages,
                      { id: nextId("lang"), text: "", included: true },
                    ],
                  };
                })
              }
            />
            {draft.sections.languages ? (
              <CardContent className="flex flex-col gap-2.5">
                {draft.languages.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    {t("cvBuilder.editor.emptySectionHint")}
                  </p>
                ) : (
                  draft.languages.map((item, idx) => (
                    <div
                      key={item.id}
                      className="flex flex-col gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2.5"
                    >
                      <ItemToolbar
                        included={item.included}
                        index={idx}
                        total={draft.languages.length}
                        onToggleIncluded={(checked) =>
                          setDraft((prev) => ({
                            ...prev,
                            languages: prev.languages.map((row, i) =>
                              i === idx ? { ...row, included: checked } : row
                            ),
                          }))
                        }
                        onMoveUp={() =>
                          setDraft((prev) => ({
                            ...prev,
                            languages: moveItem(prev.languages, idx, -1),
                          }))
                        }
                        onMoveDown={() =>
                          setDraft((prev) => ({
                            ...prev,
                            languages: moveItem(prev.languages, idx, 1),
                          }))
                        }
                        onRemove={() =>
                          setDraft((prev) => ({
                            ...prev,
                            languages: prev.languages.filter((_, i) => i !== idx),
                          }))
                        }
                      />
                      <Input
                        value={item.text}
                        maxLength={200}
                        aria-label={t("cvBuilder.editor.fields.languageText")}
                        placeholder={t("cvBuilder.editor.fields.languagePlaceholder")}
                        onChange={(event) =>
                          setDraft((prev) => ({
                            ...prev,
                            languages: prev.languages.map((row, i) =>
                              i === idx ? { ...row, text: event.target.value } : row
                            ),
                          }))
                        }
                      />
                    </div>
                  ))
                )}
              </CardContent>
            ) : null}
          </Card>
        </div>

        {/* Right Pane: Sticky Live A4 Preview */}
        <div
          className={cn(
            "min-w-0 lg:sticky lg:top-24",
            mobileTab !== "preview" ? "hidden lg:block" : "block"
          )}
        >
          <CvLivePreview model={model} atsReport={atsReport} />
        </div>
      </div>
    </div>
  );
}
