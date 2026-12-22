"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, GitFork, Loader2, Search, Star } from "lucide-react";
import { useT } from "@/components/i18n/locale-provider";
import { GitHubLogoIcon } from "@/components/icons/craft-icons";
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
import { Input } from "@/components/ui/input";
import * as profileActions from "@/features/candidate/profile/actions";
import type { GithubProfileSyncDraft } from "@/features/candidate/profile/github-sync";
import type {
  CandidateProjectItem,
  CandidateSkillItem,
} from "@/features/candidate/profile/schemas";
import { cn } from "@/lib/utils";

const MAX_PROFILE_SKILLS = 40;
const MAX_PROFILE_PROJECTS = 20;
const MAX_BIO_CHARS = 2000;

export interface GithubSyncMergeTarget {
  bio: string;
  githubUrl: string;
  skills: CandidateSkillItem[];
  projects: CandidateProjectItem[];
}

export interface GithubSyncSelectionPayload {
  profileUrl: string;
  bio: string | null;
  applyBio: boolean;
  skills: CandidateSkillItem[];
  projects: CandidateProjectItem[];
}

export interface GithubSyncDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialGithubUrl?: string;
  currentBio?: string;
  onApplySelection: (selection: GithubSyncSelectionPayload) => void;
}

/**
 * Non-destructively merges selected GitHub skills, projects, profile URL, and optional bio
 * into the candidate's current form state:
 * - Preserves all existing skills (with years) and projects; appends only unseen items.
 * - Deduplicates skills by slug/name and projects by URL/name (case-insensitive).
 * - Fills `githubUrl` only when currently empty.
 * - Applies `bio` without overwriting existing user text (fills if empty, or appends cleanly).
 * - Enforces schema caps (`skills <= 40`, `projects <= 20`, `bio <= 2000`).
 */
export function mergeGithubSelectionIntoProfileState(
  current: GithubSyncMergeTarget,
  selection: GithubSyncSelectionPayload
): GithubSyncMergeTarget {
  const nextGithubUrl =
    current.githubUrl.trim().length > 0 ? current.githubUrl : selection.profileUrl;

  let nextBio = current.bio;
  const incomingBio = selection.bio?.trim() ?? "";
  if (selection.applyBio && incomingBio.length > 0) {
    const existingBio = current.bio.trim();
    if (existingBio.length === 0) {
      nextBio = incomingBio.slice(0, MAX_BIO_CHARS);
    } else if (!existingBio.toLowerCase().includes(incomingBio.toLowerCase())) {
      nextBio = `${existingBio}\n\n${incomingBio}`.slice(0, MAX_BIO_CHARS);
    }
  }

  const mergedSkills: CandidateSkillItem[] = [];
  const seenSkillSlugs = new Set<string>();
  const seenSkillNames = new Set<string>();

  for (const item of [...current.skills, ...selection.skills]) {
    if (mergedSkills.length >= MAX_PROFILE_SKILLS) {
      break;
    }
    const slugKey = item.slug?.trim().toLowerCase() ?? "";
    const nameKey = item.name?.trim().toLowerCase() ?? "";
    if (!slugKey && !nameKey) {
      continue;
    }
    if ((slugKey && seenSkillSlugs.has(slugKey)) || (nameKey && seenSkillNames.has(nameKey))) {
      continue;
    }
    if (slugKey) {
      seenSkillSlugs.add(slugKey);
    }
    if (nameKey) {
      seenSkillNames.add(nameKey);
    }
    mergedSkills.push({ ...item });
  }

  const mergedProjects: CandidateProjectItem[] = [];
  const seenProjectUrls = new Set<string>();
  const seenProjectNames = new Set<string>();

  for (const item of [...current.projects, ...selection.projects]) {
    if (mergedProjects.length >= MAX_PROFILE_PROJECTS) {
      break;
    }
    const nameKey = item.name.trim().toLowerCase();
    const urlKey = item.url?.trim().toLowerCase() ?? "";
    if (!nameKey) {
      continue;
    }
    if (seenProjectNames.has(nameKey) || (urlKey && seenProjectUrls.has(urlKey))) {
      continue;
    }
    seenProjectNames.add(nameKey);
    if (urlKey) {
      seenProjectUrls.add(urlKey);
    }
    mergedProjects.push({ ...item });
  }

  return {
    bio: nextBio,
    githubUrl: nextGithubUrl,
    skills: mergedSkills,
    projects: mergedProjects,
  };
}

export function GithubSyncDialog({
  open,
  onOpenChange,
  initialGithubUrl = "",
  currentBio = "",
  onApplySelection,
}: GithubSyncDialogProps) {
  const t = useT();
  const inputId = React.useId();
  const [usernameInput, setUsernameInput] = React.useState<string | null>(null);
  const [isScanning, setIsScanning] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState<GithubProfileSyncDraft | null>(null);
  const [selectedSkillSlugs, setSelectedSkillSlugs] = React.useState<string[]>([]);
  const [selectedProjectNames, setSelectedProjectNames] = React.useState<string[]>([]);
  const [applyBio, setApplyBio] = React.useState(false);

  const usernameOrUrl = usernameInput ?? initialGithubUrl;

  async function handleScan(event?: React.FormEvent) {
    event?.preventDefault();
    const trimmed = usernameOrUrl.trim();
    if (!trimmed || isScanning) {
      return;
    }

    setIsScanning(true);
    setErrorMessage(null);

    try {
      const response = await profileActions.previewGithubProfileSyncAction({
        usernameOrUrl: trimmed,
      });

      if (!response.ok) {
        setErrorMessage(response.error);
        setDraft(null);
        return;
      }

      const nextDraft = response.data;
      setDraft(nextDraft);
      setSelectedSkillSlugs(nextDraft.skills.map((s) => s.slug));
      setSelectedProjectNames(nextDraft.projects.map((p) => p.name));
      setApplyBio(Boolean(nextDraft.bio && currentBio.trim().length === 0));
    } catch {
      setErrorMessage(t("githubSync.errorGeneric"));
    } finally {
      setIsScanning(false);
    }
  }

  function toggleSkill(slug: string) {
    setSelectedSkillSlugs((prev) =>
      prev.includes(slug) ? prev.filter((item) => item !== slug) : [...prev, slug]
    );
  }

  function toggleProject(name: string) {
    setSelectedProjectNames((prev) =>
      prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name]
    );
  }

  function handleSelectAll() {
    if (!draft) return;
    setSelectedSkillSlugs(draft.skills.map((s) => s.slug));
    setSelectedProjectNames(draft.projects.map((p) => p.name));
    if (draft.bio) {
      setApplyBio(true);
    }
  }

  function handleClearAll() {
    setSelectedSkillSlugs([]);
    setSelectedProjectNames([]);
    setApplyBio(false);
  }

  const hasAnySelection =
    selectedSkillSlugs.length > 0 ||
    selectedProjectNames.length > 0 ||
    Boolean(draft?.bio && applyBio);

  function handleApply() {
    if (!draft || !hasAnySelection) {
      return;
    }

    const selectedSkills: CandidateSkillItem[] = draft.skills
      .filter((s) => selectedSkillSlugs.includes(s.slug))
      .map((s) => ({ slug: s.slug, name: s.name }));

    const selectedProjects: CandidateProjectItem[] = draft.projects
      .filter((p) => selectedProjectNames.includes(p.name))
      .map((p) => ({
        name: p.name,
        role: p.role ?? null,
        techStack: p.techStack ?? null,
        summary: p.summary ?? null,
        url: p.url ?? null,
      }));

    onApplySelection({
      profileUrl: draft.profileUrl,
      bio: draft.bio,
      applyBio,
      skills: selectedSkills,
      projects: selectedProjects,
    });
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl" data-testid="github-sync-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <GitHubLogoIcon className="h-5 w-5 text-[var(--text-primary)]" />
            <span>{t("githubSync.dialogTitle")}</span>
          </DialogTitle>
          <DialogDescription>{t("githubSync.dialogDescription")}</DialogDescription>
        </DialogHeader>

        <div className="mt-4 flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor={inputId} className="text-sm font-medium text-[var(--text-primary)]">
              {t("githubSync.usernameLabel")}
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id={inputId}
                value={usernameOrUrl}
                onChange={(e) => setUsernameInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleScan();
                  }
                }}
                placeholder={t("githubSync.usernamePlaceholder")}
                disabled={isScanning}
                spellCheck={false}
                data-testid="github-sync-username-input"
              />
              <Button
                type="button"
                onClick={() => void handleScan()}
                disabled={!usernameOrUrl.trim() || isScanning}
                data-testid="github-sync-scan-btn"
                className="shrink-0"
              >
                {isScanning ? (
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <Search className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                )}
                <span>
                  {isScanning ? t("githubSync.scanningAction") : t("githubSync.scanAction")}
                </span>
              </Button>
            </div>
            <p className="text-xs text-[var(--text-muted)] tabular-nums">
              {t("githubSync.rateLimitNote")}
            </p>
          </div>

          {errorMessage ? (
            <div
              role="alert"
              data-testid="github-sync-error"
              className="flex items-start gap-2 rounded-lg border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] px-3.5 py-2.5 text-sm text-[var(--status-danger-text)]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          ) : null}

          {draft ? (
            <div
              className="flex flex-col gap-4 border-t border-[var(--border-default)] pt-4"
              data-testid="github-sync-results"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <span className="font-mono font-semibold text-[var(--text-primary)]">
                    @{draft.username}
                  </span>
                  <span className="tabular-nums">
                    {t("candidateUi.profile.githubScannedRepos", {
                      count: draft.scannedRepoCount,
                    })}
                  </span>
                  {draft.fromCache ? (
                    <Badge variant="outline">{t("candidateUi.profile.githubCacheBadge")}</Badge>
                  ) : null}
                </div>

                {draft.skills.length > 0 || draft.projects.length > 0 || draft.bio ? (
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleSelectAll}
                      data-testid="github-sync-select-all"
                    >
                      {t("githubSync.selectAllAction")}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleClearAll}
                      data-testid="github-sync-clear-all"
                    >
                      {t("githubSync.clearAllAction")}
                    </Button>
                  </div>
                ) : null}
              </div>

              {draft.scannedRepoCount === 0 && draft.skills.length === 0 && draft.projects.length === 0 ? (
                <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-4 py-3 text-sm text-[var(--text-secondary)]">
                  {t("githubSync.emptyReposNotice")}
                </div>
              ) : null}

              {/* Detected Skills */}
              {draft.skills.length > 0 ? (
                <div className="flex flex-col gap-2">
                  <p className="text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                    {t("githubSync.detectedSkillsTitle", { count: draft.skills.length })}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {draft.skills.map((skill) => {
                      const checked = selectedSkillSlugs.includes(skill.slug);
                      return (
                        <button
                          key={skill.slug}
                          type="button"
                          role="checkbox"
                          aria-checked={checked}
                          onClick={() => toggleSkill(skill.slug)}
                          className={cn(
                            "inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors duration-150",
                            checked
                              ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--status-success-text)]"
                              : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                          )}
                        >
                          <span>{skill.name}</span>
                          <span className="text-[11px] opacity-75 tabular-nums">
                            ({skill.repoCount})
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {/* Detected Top Repositories */}
              {draft.projects.length > 0 ? (
                <div className="flex flex-col gap-2">
                  <p className="text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                    {t("githubSync.detectedReposTitle", { count: draft.projects.length })}
                  </p>
                  <div className="flex flex-col gap-2">
                    {draft.projects.map((project) => {
                      const checked = selectedProjectNames.includes(project.name);
                      const checkboxId = `gh-repo-${project.name}`;
                      return (
                        <label
                          key={project.name}
                          htmlFor={checkboxId}
                          className={cn(
                            "flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 transition-colors duration-150",
                            checked
                              ? "border-[var(--accent-primary)]/45 bg-[var(--bg-surface)]"
                              : "border-[var(--border-default)] bg-[var(--bg-canvas)]"
                          )}
                        >
                          <input
                            id={checkboxId}
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleProject(project.name)}
                            className="mt-0.5 h-4 w-4 shrink-0 rounded border-[var(--border-strong)] accent-[var(--accent-primary)]"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
                                {project.name}
                              </span>
                              <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] tabular-nums">
                                {project.language ? (
                                  <Badge variant="outline" className="text-[11px]">
                                    {project.language}
                                  </Badge>
                                ) : null}
                                <span className="inline-flex items-center gap-1">
                                  <Star className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                  {project.stars}
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <GitFork className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                  {project.forks}
                                </span>
                              </div>
                            </div>
                            {project.summary ? (
                              <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                                {project.summary}
                              </p>
                            ) : null}
                            {project.techStack ? (
                              <p className="mt-1 text-[11px] font-medium text-[var(--accent-sky-text)]">
                                {project.techStack}
                              </p>
                            ) : null}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {/* Optional Bio Suggestion */}
              {draft.bio ? (
                <label
                  htmlFor="github-sync-bio-checkbox"
                  className={cn(
                    "flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 transition-colors duration-150",
                    applyBio
                      ? "border-[var(--accent-primary)]/45 bg-[var(--bg-surface)]"
                      : "border-[var(--border-default)] bg-[var(--bg-canvas)]"
                  )}
                >
                  <input
                    id="github-sync-bio-checkbox"
                    type="checkbox"
                    checked={applyBio}
                    onChange={(e) => setApplyBio(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 rounded border-[var(--border-strong)] accent-[var(--accent-primary)]"
                  />
                  <div className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-[var(--text-primary)]">
                      {t("githubSync.bioSuggestionLabel")}
                    </span>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                      {draft.bio}
                    </p>
                  </div>
                </label>
              ) : null}
            </div>
          ) : null}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.close")}
          </Button>
          {draft ? (
            <Button
              type="button"
              onClick={handleApply}
              disabled={!hasAnySelection}
              data-testid="github-sync-apply-btn"
            >
              <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("githubSync.applyAction")}</span>
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
