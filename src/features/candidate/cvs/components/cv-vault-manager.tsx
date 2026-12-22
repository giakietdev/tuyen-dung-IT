"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ExternalLink,
  FileText,
  Loader2,
  Pencil,
  ShieldCheck,
  Star,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useT } from "@/components/i18n/locale-provider";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  deleteCvAction,
  renameCvAction,
  setDefaultCvAction,
} from "@/features/candidate/cvs/actions";
import type { CandidateCvItem } from "@/features/candidate/cvs/service";
import { MAX_CV_COUNT_PER_CANDIDATE, MAX_CV_SIZE_BYTES } from "@/lib/constants";
import { formatVnDate } from "@/lib/datetime";
import { cn } from "@/lib/utils";

export interface CvVaultManagerProps {
  initialCvs: CandidateCvItem[];
}

type VaultFeedback =
  | { type: "success"; message: string }
  | { type: "error"; message: string }
  | null;

function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDateVi(value: Date | string): string {
  return formatVnDate(value, "");
}

function sortCvs(items: CandidateCvItem[]): CandidateCvItem[] {
  return [...items].sort((a, b) => {
    if (a.isDefault !== b.isDefault) {
      return a.isDefault ? -1 : 1;
    }
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
}

export function CvVaultManager({ initialCvs }: CvVaultManagerProps) {
  const t = useT();
  const [cvs, setCvs] = React.useState<CandidateCvItem[]>(() => sortCvs(initialCvs));
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [label, setLabel] = React.useState("");
  const [setAsDefault, setSetAsDefault] = React.useState(false);
  const [allowAiOcr, setAllowAiOcr] = React.useState(false);
  const [isDragging, setIsDragging] = React.useState(false);
  const [isUploading, setIsUploading] = React.useState(false);
  const [busyCvId, setBusyCvId] = React.useState<string | null>(null);
  const [editingCvId, setEditingCvId] = React.useState<string | null>(null);
  const [renameDraft, setRenameDraft] = React.useState("");
  const [deleteTarget, setDeleteTarget] = React.useState<CandidateCvItem | null>(null);
  const [feedback, setFeedback] = React.useState<VaultFeedback>(null);

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const isQuotaReached = cvs.length >= MAX_CV_COUNT_PER_CANDIDATE;

  function selectPdfFile(file: File | null) {
    setFeedback(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }

    const isPdf =
      file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    if (!isPdf) {
      setSelectedFile(null);
      setFeedback({
        type: "error",
        message: t("candidateUi.cvVault.pdfOnlyError"),
      });
      return;
    }

    if (file.size > MAX_CV_SIZE_BYTES) {
      setSelectedFile(null);
      setFeedback({
        type: "error",
        message: t("cvVault.fileTooLarge"),
      });
      return;
    }

    setSelectedFile(file);
    if (!label.trim()) {
      setLabel(file.name.replace(/\.pdf$/i, "").slice(0, 120));
    }
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    selectPdfFile(file);
  }

  function handleDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
    if (isQuotaReached || isUploading) {
      return;
    }
    const file = event.dataTransfer.files?.[0] ?? null;
    selectPdfFile(file);
  }

  async function handleUpload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isQuotaReached) {
      setFeedback({ type: "error", message: t("cvVault.quotaReached") });
      return;
    }
    if (!selectedFile) {
      setFeedback({ type: "error", message: t("candidateUi.cvVault.selectPdfRequired") });
      return;
    }
    if (selectedFile.size > MAX_CV_SIZE_BYTES) {
      setFeedback({ type: "error", message: t("cvVault.fileTooLarge") });
      return;
    }

    setIsUploading(true);
    setFeedback(null);

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);
      if (label.trim()) {
        formData.append("label", label.trim());
      }
      formData.append("setAsDefault", setAsDefault ? "true" : "false");
      formData.append("allowAiOcr", allowAiOcr ? "true" : "false");

      const response = await fetch("/api/candidate/cvs", {
        method: "POST",
        body: formData,
      });

      const payload = (await response.json().catch(() => null)) as
        | { cv?: CandidateCvItem; ocrSkippedRequiresConsent?: boolean; error?: string }
        | null;

      if (!response.ok || !payload?.cv) {
        setFeedback({
          type: "error",
          message:
            payload?.error ?? t("candidateUi.cvVault.uploadFailed"),
        });
        return;
      }

      const uploadedCv = payload.cv;
      setCvs((prev) => {
        const nextList = uploadedCv.isDefault
          ? prev.map((item) => ({ ...item, isDefault: false }))
          : prev;
        return sortCvs([uploadedCv, ...nextList]);
      });

      setSelectedFile(null);
      setLabel("");
      setSetAsDefault(false);
      setAllowAiOcr(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      setFeedback({
        type: "success",
        message: payload.ocrSkippedRequiresConsent
          ? t("candidateUi.cvVault.uploadedOcrSkipped", {
              label: uploadedCv.label,
              notice: t("cvVault.ocrSkippedNotice"),
            })
          : t("candidateUi.cvVault.uploadedSuccess", { label: uploadedCv.label }),
      });
    } catch {
      setFeedback({
        type: "error",
        message: t("candidateUi.cvVault.uploadNetworkError"),
      });
    } finally {
      setIsUploading(false);
    }
  }

  async function handleSetDefault(cvId: string) {
    setBusyCvId(cvId);
    setFeedback(null);
    try {
      const res = await setDefaultCvAction(cvId);
      if (!res.ok) {
        setFeedback({ type: "error", message: res.error });
        return;
      }
      setCvs((prev) =>
        sortCvs(
          prev.map((item) => ({
            ...item,
            isDefault: item.id === res.cv.id,
          }))
        )
      );
      setFeedback({
        type: "success",
        message: t("candidateUi.cvVault.setDefaultSuccess", { label: res.cv.label }),
      });
    } finally {
      setBusyCvId(null);
    }
  }

  async function handleSaveRename(cvId: string) {
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      setFeedback({ type: "error", message: t("candidateUi.cvVault.emptyNameError") });
      return;
    }
    setBusyCvId(cvId);
    setFeedback(null);
    try {
      const res = await renameCvAction(cvId, trimmed);
      if (!res.ok) {
        setFeedback({ type: "error", message: res.error });
        return;
      }
      setCvs((prev) =>
        prev.map((item) => (item.id === res.cv.id ? { ...item, label: res.cv.label } : item))
      );
      setEditingCvId(null);
      setRenameDraft("");
      setFeedback({
        type: "success",
        message: t("candidateUi.cvVault.renameSuccess", { label: res.cv.label }),
      });
    } finally {
      setBusyCvId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) {
      return;
    }
    const target = deleteTarget;
    setBusyCvId(target.id);
    setFeedback(null);
    try {
      const res = await deleteCvAction(target.id);
      if (!res.ok) {
        setFeedback({ type: "error", message: res.error });
        return;
      }
      setCvs((prev) => {
        const remaining = prev.filter((item) => item.id !== target.id);
        const promotedId = res.result.promotedDefaultCvId;
        if (!promotedId) {
          return sortCvs(remaining);
        }
        return sortCvs(
          remaining.map((item) => ({
            ...item,
            isDefault: item.id === promotedId,
          }))
        );
      });
      setDeleteTarget(null);
      setFeedback({
        type: "success",
        message: t("candidateUi.cvVault.deleteSuccess", { label: target.label }),
      });
    } finally {
      setBusyCvId(null);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Quota Summary */}
      <Card>
        <CardContent className="flex flex-col gap-4 pt-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[var(--accent-sky)]">
              <ShieldCheck className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <span
                  data-testid="cv-quota-counter"
                  className={cn(
                    "font-display text-lg font-bold tabular-nums",
                    isQuotaReached ? "text-[var(--accent-coral-text)]" : "text-[var(--accent-primary)]",
                  )}
                >
                  {cvs.length}/{MAX_CV_COUNT_PER_CANDIDATE}
                </span>
                <span className="text-sm font-medium text-[var(--text-secondary)]">
                  {t("cvVault.quotaLabel", {
                    count: cvs.length,
                    limit: MAX_CV_COUNT_PER_CANDIDATE,
                  })}
                </span>
              </div>
              <p className="text-xs text-[var(--text-muted)]">
                {t("candidateUi.cvVault.privateBucketHint")}
              </p>
            </div>
          </div>

          <div className="flex flex-col items-start gap-1.5 sm:items-end">
            <div
              role="progressbar"
              aria-label={t("candidateUi.cvVault.quotaProgressAria")}
              aria-valuenow={cvs.length}
              aria-valuemin={0}
              aria-valuemax={MAX_CV_COUNT_PER_CANDIDATE}
              className="flex items-center gap-1.5"
            >
              {Array.from({ length: MAX_CV_COUNT_PER_CANDIDATE }).map((_, idx) => (
                <span
                  key={idx}
                  className={cn(
                    "h-2.5 w-9 rounded-full border transition-colors duration-150",
                    idx < cvs.length
                      ? isQuotaReached
                        ? "border-[var(--accent-coral)] bg-[var(--accent-coral)]"
                        : "border-[var(--accent-primary)] bg-[var(--accent-primary)]"
                      : "border-[var(--border-default)] bg-[var(--bg-subtle)]",
                  )}
                />
              ))}
            </div>
            <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
              {isQuotaReached
                ? t("candidateUi.cvVault.quotaFullLabel")
                : t("candidateUi.cvVault.quotaRemainingLabel", {
                    count: MAX_CV_COUNT_PER_CANDIDATE - cvs.length,
                  })}
            </span>
          </div>
        </CardContent>
      </Card>

      {/* Feedback Banner */}
      <div aria-live="polite" className="min-h-0">
        {feedback ? (
          <div
            role={feedback.type === "error" ? "alert" : "status"}
            className={cn(
              "flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-medium",
              feedback.type === "error"
                ? "border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] text-[var(--status-danger-text)]"
                : "border-[var(--status-success)]/30 bg-[var(--status-success-soft)] text-[var(--status-success-text)]"
            )}
          >
            {feedback.type === "error" ? (
              <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>{feedback.message}</span>
          </div>
        ) : null}
      </div>

      {/* Upload Form */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Upload className="h-4 w-4 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("cvVault.uploadTitle")}</span>
          </CardTitle>
          <CardDescription>{t("cvVault.uploadHint")}</CardDescription>
        </CardHeader>
        <CardContent>
          {isQuotaReached ? (
            <div
              role="status"
              data-testid="cv-quota-reached-banner"
              className="mb-4 flex items-center gap-2 rounded-lg border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] px-3.5 py-2.5 text-sm font-medium text-[var(--status-warning-text)]"
            >
              <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("cvVault.quotaReached")}</span>
            </div>
          ) : null}

          <form onSubmit={handleUpload} className="flex flex-col gap-4">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                if (!isQuotaReached && !isUploading) {
                  setIsDragging(true);
                }
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={cn(
                "flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-6 text-center transition-colors duration-150",
                isQuotaReached
                  ? "border-[var(--border-default)] bg-[var(--bg-subtle)] opacity-70"
                  : isDragging
                    ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]"
                    : "border-[var(--border-strong)] bg-[var(--bg-canvas)] hover:border-[var(--accent-primary)]"
              )}
            >
              <FileText
                className="h-7 w-7 text-[var(--text-muted)]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <label
                htmlFor="cv-pdf-file-input"
                className={cn(
                  "text-sm font-semibold text-[var(--accent-primary)]",
                  isQuotaReached ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:underline"
                )}
              >
                {t("candidateUi.cvVault.dropzoneLabel")}
              </label>
              <input
                ref={fileInputRef}
                id="cv-pdf-file-input"
                type="file"
                accept="application/pdf,.pdf"
                disabled={isQuotaReached || isUploading}
                onChange={handleFileChange}
                className="sr-only"
              />
              {selectedFile ? (
                <p className="text-xs font-medium text-[var(--text-primary)]">
                  {t("candidateUi.cvVault.selectedPrefix")}{" "}
                  <span className="font-mono">{selectedFile.name}</span> (
                  <span className="tabular-nums">
                    {formatFileSize(selectedFile.size)}
                  </span>
                  )
                </p>
              ) : (
                <p className="text-xs text-[var(--text-muted)]">
                  {t("candidateUi.cvVault.formatHintPrefix")}{" "}
                  <span className="tabular-nums">4 MB</span>
                </p>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="cv-label-input"
                  className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]"
                >
                  {t("cvVault.labelInput")}
                </label>
                <Input
                  id="cv-label-input"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder={t("cvVault.labelPlaceholder")}
                  maxLength={120}
                  disabled={isQuotaReached || isUploading}
                />
              </div>

              <div className="flex items-end">
                <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-sm text-[var(--text-secondary)]">
                  <input
                    type="checkbox"
                    checked={setAsDefault}
                    onChange={(e) => setSetAsDefault(e.target.checked)}
                    disabled={isQuotaReached || isUploading}
                    className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent-primary)]"
                  />
                  <span>{t("cvVault.setAsDefaultLabel")}</span>
                </label>
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3.5 py-3">
              <label className="inline-flex cursor-pointer items-start gap-2.5 text-sm text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={allowAiOcr}
                  onChange={(e) => setAllowAiOcr(e.target.checked)}
                  disabled={isQuotaReached || isUploading}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-[var(--border-strong)] accent-[var(--accent-primary)]"
                />
                <span className="flex flex-col gap-0.5">
                  <span className="font-medium">{t("cvVault.allowAiOcrLabel")}</span>
                  <span className="text-xs text-[var(--text-muted)]">
                    {t("cvVault.allowAiOcrHint")}
                  </span>
                </span>
              </label>
            </div>

            <div className="flex justify-end">
              <Button
                type="submit"
                disabled={isQuotaReached || isUploading || !selectedFile}
              >
                {isUploading ? (
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <Upload className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                )}
                <span>{t("cvVault.uploadButton")}</span>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* CV List */}
      {cvs.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-3 py-10 text-center">
            <FileText className="h-8 w-8 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                {t("cvVault.emptyTitle")}
              </h2>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                {t("cvVault.emptyDescription")}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Link
                href="/candidate/cvs/builder"
                className={buttonVariants({ variant: "default", size: "default" })}
              >
                <span>{t("cvBuilder.createAtsCvAction")}</span>
              </Link>
              <Link
                href="/candidate/profile"
                className={buttonVariants({ variant: "outline", size: "default" })}
              >
                <span>{t("candidateUi.cvVault.generateFromProfileCta")}</span>
              </Link>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {cvs.map((cv) => {
            const isEditing = editingCvId === cv.id;
            const isBusy = busyCvId === cv.id;

            return (
              <Card key={cv.id}>
                <CardContent className="flex flex-col gap-4 pt-5 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-subtle)] text-[var(--accent-primary)]">
                      <FileText className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                    </span>

                    <div className="min-w-0 flex-1">
                      {isEditing ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <Input
                            aria-label={t("candidateUi.cvVault.newNameAria")}
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            maxLength={120}
                            className="max-w-sm"
                          />
                          <Button
                            type="button"
                            size="default"
                            disabled={isBusy}
                            onClick={() => handleSaveRename(cv.id)}
                          >
                            <Check className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                            <span>{t("candidateUi.cvVault.saveShort")}</span>
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="default"
                            disabled={isBusy}
                            onClick={() => {
                              setEditingCvId(null);
                              setRenameDraft("");
                            }}
                          >
                            <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                            <span>{t("common.cancel")}</span>
                          </Button>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="truncate text-base font-semibold text-[var(--text-primary)]">
                            {cv.label}
                          </h2>
                          {cv.isDefault ? (
                            <Badge variant="success">
                              <Star className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                              <span>{t("cvVault.defaultBadge")}</span>
                            </Badge>
                          ) : null}
                          <Badge variant="secondary">
                            {cv.source === "generated_profile"
                              ? t("cvVault.generatedBadge")
                              : t("cvVault.uploadedBadge")}
                          </Badge>
                        </div>
                      )}

                      <p className="mt-1 truncate text-xs text-[var(--text-secondary)]">
                        {cv.originalFilename}
                      </p>

                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-muted)]">
                        <span className="tabular-nums">
                          {formatFileSize(cv.fileSizeBytes)}
                        </span>
                        <span className="font-mono tabular-nums">
                          SHA-256: {cv.sha256Hash.slice(0, 12)}
                        </span>
                        <span className="tabular-nums">
                          {formatDateVi(cv.createdAt)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={cv.downloadUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={buttonVariants({ variant: "outline", size: "default" })}
                    >
                      <ExternalLink className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                      <span>{t("cvVault.previewAction")}</span>
                    </a>

                    {!cv.isDefault ? (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() => handleSetDefault(cv.id)}
                      >
                        <Star className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        <span>{t("cvVault.setDefaultAction")}</span>
                      </Button>
                    ) : null}

                    {!isEditing ? (
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={isBusy}
                        onClick={() => {
                          setEditingCvId(cv.id);
                          setRenameDraft(cv.label);
                        }}
                      >
                        <Pencil className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        <span>{t("cvVault.renameAction")}</span>
                      </Button>
                    ) : null}

                    <Button
                      type="button"
                      variant="ghost"
                      disabled={isBusy}
                      onClick={() => setDeleteTarget(cv)}
                      className="text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)] hover:text-[var(--status-danger-text)]"
                    >
                      <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                      <span>{t("cvVault.deleteAction")}</span>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("candidateUi.cvVault.deleteDialogTitle")}</DialogTitle>
            <DialogDescription>
              {t("candidateUi.cvVault.deleteDialogDescPrefix")}{" "}
              <strong className="text-[var(--text-primary)]">{deleteTarget?.label}</strong>?{" "}
              {t("candidateUi.cvVault.deleteDialogDescSuffix")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              disabled={busyCvId !== null}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmDelete}
              disabled={busyCvId !== null}
            >
              {busyCvId !== null ? (
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              )}
              <span>{t("cvVault.deleteAction")}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
