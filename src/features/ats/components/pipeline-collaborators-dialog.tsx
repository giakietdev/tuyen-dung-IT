"use client";

import * as React from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Lock,
  Pencil,
  Plus,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { JobCollaboratorRole } from "@/db/schema";
import {
  createCustomPipelineStageAction,
  deleteCustomPipelineStageAction,
  removeJobCollaboratorAction,
  renamePipelineStageAction,
  upsertJobCollaboratorAction,
} from "@/features/ats/pipeline/actions";
import {
  CUSTOM_PIPELINE_STAGE_TYPES,
  type CustomPipelineStageType,
} from "@/features/ats/pipeline/schemas";
import type {
  AssignableOrgMemberItem,
  JobCollaboratorItem,
  JobPipelineStageItem,
} from "@/features/ats/pipeline/service";
import { useT } from "@/components/i18n/locale-provider";
import type { MessageKey } from "@/lib/i18n";

export interface PipelineCollaboratorsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgSlug: string;
  jobId: string;
  jobTitle: string;
  initialStages: readonly JobPipelineStageItem[];
  initialCollaborators: readonly JobCollaboratorItem[];
  assignableMembers: readonly AssignableOrgMemberItem[];
  onUpdated: () => void | Promise<void>;
}

const STAGE_TYPE_LABEL_KEYS: Record<string, MessageKey> = {
  applied: "wsFull.pipelineDialog.stageTypes.applied",
  screening: "wsFull.pipelineDialog.stageTypes.screening",
  interview: "wsFull.pipelineDialog.stageTypes.interview",
  offer: "wsFull.pipelineDialog.stageTypes.offer",
  hired: "wsFull.pipelineDialog.stageTypes.hired",
  rejected: "wsFull.pipelineDialog.stageTypes.rejected",
  withdrawn: "wsFull.pipelineDialog.stageTypes.withdrawn",
};

const STAGE_TYPE_BADGE_VARIANT: Record<string, "sky" | "coral" | "success" | "danger" | "outline"> = {
  applied: "sky",
  screening: "sky",
  interview: "coral",
  offer: "coral",
  hired: "success",
  rejected: "danger",
  withdrawn: "outline",
};

const COLLABORATOR_ROLE_LABELS: Record<JobCollaboratorRole, string> = {
  hiring_manager: "Hiring Manager",
  interviewer: "Interviewer",
  lead_recruiter: "Lead Recruiter",
};

export function PipelineCollaboratorsDialog({
  open,
  onOpenChange,
  orgSlug,
  jobId,
  jobTitle,
  initialStages,
  initialCollaborators,
  assignableMembers,
  onUpdated,
}: PipelineCollaboratorsDialogProps) {
  const t = useT();
  const [stages, setStages] = React.useState<JobPipelineStageItem[]>([...initialStages]);
  const [collaborators, setCollaborators] = React.useState<JobCollaboratorItem[]>([
    ...initialCollaborators,
  ]);
  const [newStageName, setNewStageName] = React.useState("");
  const [newStageType, setNewStageType] = React.useState<CustomPipelineStageType>("interview");
  const [editingStageId, setEditingStageId] = React.useState<string | null>(null);
  const [editingStageName, setEditingStageName] = React.useState("");
  const [selectedMemberId, setSelectedMemberId] = React.useState<string>("");
  const [selectedCollabRole, setSelectedCollabRole] =
    React.useState<JobCollaboratorRole>("hiring_manager");
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const effectiveMemberId = selectedMemberId || assignableMembers[0]?.userId || "";

  const handleAddStage = async (event: React.FormEvent) => {
    event.preventDefault();
    setFeedback(null);
    const trimmed = newStageName.trim();
    if (trimmed.length < 2) {
      setFeedback({ type: "error", message: t("wsFull.pipelineDialog.stageNameMinError") });
      return;
    }

    setBusy(true);
    try {
      const res = await createCustomPipelineStageAction(orgSlug, {
        jobId,
        name: trimmed,
        stageType: newStageType,
      });
      if (!res.ok) {
        setFeedback({ type: "error", message: res.error });
        return;
      }
      setStages((prev) => [...prev, res.data].sort((a, b) => a.sortOrder - b.sortOrder));
      setNewStageName("");
      setFeedback({
        type: "success",
        message: t("wsFull.pipelineDialog.stageAddedSuccess", { name: res.data.name }),
      });
      await onUpdated();
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRename = async (stageId: string) => {
    setFeedback(null);
    const trimmed = editingStageName.trim();
    if (trimmed.length < 2) {
      setFeedback({ type: "error", message: t("wsFull.pipelineDialog.stageNameMinError") });
      return;
    }
    setBusy(true);
    try {
      const res = await renamePipelineStageAction(orgSlug, {
        jobId,
        stageId,
        name: trimmed,
      });
      if (!res.ok) {
        setFeedback({ type: "error", message: res.error });
        return;
      }
      setStages((prev) => prev.map((s) => (s.id === stageId ? res.data : s)));
      setEditingStageId(null);
      setEditingStageName("");
      setFeedback({
        type: "success",
        message: t("wsFull.pipelineDialog.stageRenamedSuccess", { name: res.data.name }),
      });
      await onUpdated();
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteStage = async (stage: JobPipelineStageItem) => {
    setFeedback(null);
    setBusy(true);
    try {
      const res = await deleteCustomPipelineStageAction(orgSlug, {
        jobId,
        stageId: stage.id,
      });
      if (!res.ok) {
        setFeedback({ type: "error", message: res.error });
        return;
      }
      setStages((prev) => prev.filter((s) => s.id !== stage.id));
      setFeedback({
        type: "success",
        message: t("wsFull.pipelineDialog.stageDeletedSuccess", { name: stage.name }),
      });
      await onUpdated();
    } finally {
      setBusy(false);
    }
  };

  const handleAssignCollaborator = async (event: React.FormEvent) => {
    event.preventDefault();
    setFeedback(null);
    if (!effectiveMemberId) {
      setFeedback({ type: "error", message: t("wsFull.pipelineDialog.selectMemberError") });
      return;
    }
    setBusy(true);
    try {
      const res = await upsertJobCollaboratorAction(orgSlug, {
        jobId,
        userId: effectiveMemberId,
        role: selectedCollabRole,
      });
      if (!res.ok) {
        setFeedback({ type: "error", message: res.error });
        return;
      }
      setCollaborators((prev) => {
        const exists = prev.some((c) => c.userId === res.data.userId);
        if (exists) {
          return prev.map((c) => (c.userId === res.data.userId ? res.data : c));
        }
        return [...prev, res.data];
      });
      setFeedback({
        type: "success",
        message: t("wsFull.pipelineDialog.collabAssignedSuccess", {
          name: res.data.name,
          role: COLLABORATOR_ROLE_LABELS[res.data.role],
        }),
      });
      await onUpdated();
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveCollaborator = async (collab: JobCollaboratorItem) => {
    setFeedback(null);
    setBusy(true);
    try {
      const res = await removeJobCollaboratorAction(orgSlug, {
        jobId,
        userId: collab.userId,
      });
      if (!res.ok) {
        setFeedback({ type: "error", message: res.error });
        return;
      }
      setCollaborators((prev) => prev.filter((c) => c.userId !== collab.userId));
      setFeedback({
        type: "success",
        message: t("wsFull.pipelineDialog.collabRemovedSuccess", { name: collab.name }),
      });
      await onUpdated();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("ats.pipelineSettingsAction")}</DialogTitle>
          <DialogDescription>
            {t("wsFull.pipelineDialog.descriptionPrefix")}{" "}
            <span className="font-semibold text-[var(--text-primary)]">{jobTitle}</span>.
          </DialogDescription>
        </DialogHeader>

        {feedback ? (
          <div
            role={feedback.type === "error" ? "alert" : "status"}
            className={
              feedback.type === "error"
                ? "mt-3 flex items-start gap-2 rounded-lg border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] p-3 text-xs text-[var(--status-danger-text)]"
                : "mt-3 flex items-start gap-2 rounded-lg border border-[var(--status-success)]/30 bg-[var(--status-success-soft)] p-3 text-xs text-[var(--status-success-text)]"
            }
          >
            {feedback.type === "error" ? (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>{feedback.message}</span>
          </div>
        ) : null}

        <Tabs defaultValue="stages" className="mt-4">
          <TabsList className="w-full justify-start">
            <TabsTrigger value="stages">{t("wsFull.pipelineDialog.stagesTab")}</TabsTrigger>
            <TabsTrigger value="collaborators">
              {t("wsFull.pipelineDialog.collaboratorsTab", { count: collaborators.length })}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="stages" className="flex flex-col gap-4 pt-2">
            <div className="divide-y divide-[var(--border-default)] rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
              {stages.map((stage) => {
                const isEditing = editingStageId === stage.id;
                return (
                  <div
                    key={stage.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      {isEditing ? (
                        <div className="flex flex-1 items-center gap-1.5">
                          <Input
                            value={editingStageName}
                            onChange={(e) => setEditingStageName(e.target.value)}
                            aria-label={t("wsFull.pipelineDialog.newStageNameAria")}
                            className="h-8 text-sm"
                          />
                          <Button
                            size="sm"
                            disabled={busy}
                            onClick={() => void handleSaveRename(stage.id)}
                          >
                            <Check className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            <span>{t("wsFull.common.save")}</span>
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => {
                              setEditingStageId(null);
                              setEditingStageName("");
                            }}
                          >
                            <X className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          </Button>
                        </div>
                      ) : (
                        <>
                          <span className="truncate text-sm font-medium text-[var(--text-primary)]">
                            {stage.name}
                          </span>
                          <Badge
                            variant={STAGE_TYPE_BADGE_VARIANT[stage.stageType] ?? "outline"}
                            className="text-[11px]"
                          >
                            {STAGE_TYPE_LABEL_KEYS[stage.stageType]
                              ? t(STAGE_TYPE_LABEL_KEYS[stage.stageType]!)
                              : stage.stageType}
                          </Badge>
                          <span className="text-xs text-[var(--text-muted)] tabular-nums">
                            {t("wsFull.common.hsCount", { count: stage.applicantCount })}
                          </span>
                        </>
                      )}
                    </div>

                    {!isEditing ? (
                      <div className="flex shrink-0 items-center gap-1.5">
                        {stage.isSystemLocked ? (
                          <Badge variant="secondary" className="text-[11px]">
                            <Lock className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                            <span>{t("ats.systemLockedStageBadge")}</span>
                          </Badge>
                        ) : (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              aria-label={t("wsFull.pipelineDialog.renameStageAria", {
                                name: stage.name,
                              })}
                              onClick={() => {
                                setEditingStageId(stage.id);
                                setEditingStageName(stage.name);
                              }}
                            >
                              <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={busy || stage.applicantCount > 0}
                              title={
                                stage.applicantCount > 0
                                  ? t("wsFull.pipelineDialog.deleteStageBlockedTitle")
                                  : t("wsFull.pipelineDialog.deleteStageTitle")
                              }
                              aria-label={t("wsFull.pipelineDialog.deleteStageAria", {
                                name: stage.name,
                              })}
                              className="text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)]"
                              onClick={() => void handleDeleteStage(stage)}
                            >
                              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            </Button>
                          </>
                        )}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>

            <form
              onSubmit={(e) => void handleAddStage(e)}
              className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3.5"
            >
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                {t("wsFull.pipelineDialog.addCustomStageHeading")}
              </p>
              <div className="grid gap-2.5 sm:grid-cols-[1fr_160px_auto]">
                <div>
                  <Label htmlFor="new-stage-name" className="sr-only">
                    {t("wsFull.pipelineDialog.stageNameLabel")}
                  </Label>
                  <Input
                    id="new-stage-name"
                    value={newStageName}
                    onChange={(e) => setNewStageName(e.target.value)}
                    placeholder={t("ats.addStagePlaceholder")}
                    className="h-9 text-sm"
                  />
                </div>
                <div>
                  <Label htmlFor="new-stage-type" className="sr-only">
                    {t("wsFull.pipelineDialog.stageTypeLabel")}
                  </Label>
                  <select
                    id="new-stage-type"
                    value={newStageType}
                    onChange={(e) => setNewStageType(e.target.value as CustomPipelineStageType)}
                    className="h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                  >
                    {CUSTOM_PIPELINE_STAGE_TYPES.map((stageType) => (
                      <option key={stageType} value={stageType}>
                        {STAGE_TYPE_LABEL_KEYS[stageType]
                          ? t(STAGE_TYPE_LABEL_KEYS[stageType]!)
                          : stageType}
                      </option>
                    ))}
                  </select>
                </div>
                <Button type="submit" size="sm" disabled={busy} className="h-9">
                  <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("ats.addStageAction")}</span>
                </Button>
              </div>
            </form>
          </TabsContent>

          <TabsContent value="collaborators" className="flex flex-col gap-4 pt-2">
            <div className="divide-y divide-[var(--border-default)] rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
              {collaborators.length === 0 ? (
                <div className="flex flex-col items-center gap-1.5 py-8 text-center">
                  <Users
                    className="h-6 w-6 text-[var(--text-muted)]"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <p className="text-xs text-[var(--text-muted)]">
                    {t("wsFull.pipelineDialog.noCollaborators")}
                  </p>
                </div>
              ) : (
                collaborators.map((collab) => (
                  <div
                    key={collab.userId}
                    className="flex items-center justify-between gap-2 px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[var(--text-primary)]">
                        {collab.name}
                      </p>
                      <p className="truncate text-xs text-[var(--text-muted)]">
                        {collab.workEmail ?? collab.email}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Badge variant="outline" className="text-[11px]">
                        {COLLABORATOR_ROLE_LABELS[collab.role]}
                      </Badge>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        className="text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)]"
                        onClick={() => void handleRemoveCollaborator(collab)}
                      >
                        {t("ats.removeCollaboratorAction")}
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={(e) => void handleAssignCollaborator(e)}
              className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3.5"
            >
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                {t("ats.assignCollaboratorAction")}
              </p>
              <div className="grid gap-2.5 sm:grid-cols-[1fr_160px_auto]">
                <select
                  aria-label={t("wsFull.pipelineDialog.selectMemberAria")}
                  value={effectiveMemberId}
                  onChange={(e) => setSelectedMemberId(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                >
                  {assignableMembers.map((member) => (
                    <option key={member.userId} value={member.userId}>
                      {member.name} ({member.workEmail ?? member.email})
                    </option>
                  ))}
                </select>

                <select
                  aria-label={t("wsFull.pipelineDialog.collabRoleAria")}
                  value={selectedCollabRole}
                  onChange={(e) => setSelectedCollabRole(e.target.value as JobCollaboratorRole)}
                  className="h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                >
                  <option value="hiring_manager">Hiring Manager</option>
                  <option value="interviewer">Interviewer</option>
                  <option value="lead_recruiter">Lead Recruiter</option>
                </select>

                <Button
                  type="submit"
                  size="sm"
                  disabled={busy || assignableMembers.length === 0}
                  className="h-9"
                >
                  <UserPlus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("wsFull.pipelineDialog.assignButton")}</span>
                </Button>
              </div>
            </form>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
