"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  FileUp,
  FolderKanban,
  Loader2,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import { useT } from "@/components/i18n/locale-provider";
import { CopilotCompassMark } from "@/components/icons/craft-icons";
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
import type { JobLevel } from "@/db/schema/jobs";
import {
  MAX_AUTOFILL_CERTIFICATES,
  MAX_AUTOFILL_EDUCATION,
  MAX_AUTOFILL_LANGUAGES,
  MAX_AUTOFILL_PROJECTS,
  MAX_AUTOFILL_SKILLS,
  MAX_AUTOFILL_WORK_EXPERIENCE,
  type CvAutofillSource,
  type CvProfileAutofillResult,
  type CvProfileDraft,
} from "@/features/ai/cv-profile-autofill-types";
import { extractProfileDraftFromCvAction } from "@/features/ai/cv-profile-autofill-actions";
import type { CandidateCvItem } from "@/features/candidate/cvs/service";
import type {
  CandidateCertificateItem,
  CandidateEducationItem,
  CandidateLanguageItem,
  CandidateProjectItem,
  CandidateSkillItem,
  CandidateWorkExperienceItem,
} from "@/features/candidate/profile/schemas";
import type { MessageKey } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export type CvAutofillSectionKey =
  | "basic"
  | "links"
  | "skills"
  | "workExperience"
  | "projects"
  | "educationCertsLangs";

export type CvAutofillMergeMode = "merge_empty" | "replace_selected";

export type SelectedAutofillSections = Record<CvAutofillSectionKey, boolean>;

export interface ProfileFormMergeState {
  headline: string;
  level: JobLevel | "";
  yearsOfExperience: string;
  bio: string;
  githubUrl: string;
  linkedinUrl: string;
  skills: CandidateSkillItem[];
  workExperience: CandidateWorkExperienceItem[];
  projects: CandidateProjectItem[];
  education: CandidateEducationItem[];
  certificates: CandidateCertificateItem[];
  languages: CandidateLanguageItem[];
}

export interface CvAutofillDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  availableCvs: readonly CandidateCvItem[];
  hasAiConsent: boolean;
  onConsentGranted?: () => void;
  onApplyDraft: (
    draft: CvProfileDraft,
    selectedSections: SelectedAutofillSections,
    mode: CvAutofillMergeMode
  ) => void;
}

const SELECT_CLASS =
  "flex h-10 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] transition-colors duration-150 focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20 disabled:cursor-not-allowed disabled:bg-[var(--bg-subtle)] disabled:opacity-60";

function mergeScalarString(
  current: string,
  incoming: string | null | undefined,
  mode: CvAutofillMergeMode
): string {
  const nextVal = incoming?.trim() ?? "";
  if (!nextVal) {
    return current;
  }
  if (mode === "replace_selected") {
    return nextVal;
  }
  return current.trim().length > 0 ? current : nextVal;
}

function mergeLevelValue(
  current: JobLevel | "",
  incoming: JobLevel | null | undefined,
  mode: CvAutofillMergeMode
): JobLevel | "" {
  if (!incoming) {
    return current;
  }
  if (mode === "replace_selected") {
    return incoming;
  }
  return current ? current : incoming;
}

function mergeSkillLists(
  current: readonly CandidateSkillItem[],
  incoming: readonly CandidateSkillItem[],
  mode: CvAutofillMergeMode
): CandidateSkillItem[] {
  const sourceList =
    mode === "replace_selected"
      ? incoming.length > 0
        ? incoming
        : current
      : [...current, ...incoming];

  const merged: CandidateSkillItem[] = [];
  const seenSlugs = new Set<string>();
  const seenNames = new Set<string>();

  for (const item of sourceList) {
    if (merged.length >= MAX_AUTOFILL_SKILLS) {
      break;
    }
    const slugKey = item.slug?.trim().toLowerCase() ?? "";
    const nameKey = item.name?.trim().toLowerCase() ?? "";
    if (!slugKey && !nameKey) {
      continue;
    }
    if ((slugKey && seenSlugs.has(slugKey)) || (nameKey && seenNames.has(nameKey))) {
      continue;
    }
    if (slugKey) {
      seenSlugs.add(slugKey);
    }
    if (nameKey) {
      seenNames.add(nameKey);
    }
    merged.push({ ...item });
  }

  return merged;
}

function mergeListByKey<T>(
  current: readonly T[],
  incoming: readonly T[],
  mode: CvAutofillMergeMode,
  maxItems: number,
  getKey: (item: T) => string
): T[] {
  const sourceList =
    mode === "replace_selected"
      ? incoming.length > 0
        ? incoming
        : current
      : [...current, ...incoming];

  const merged: T[] = [];
  const seen = new Set<string>();

  for (const item of sourceList) {
    if (merged.length >= maxItems) {
      break;
    }
    const key = getKey(item);
    if (!key || seen.has(key)) {
      continue;
    }
    seen.add(key);
    merged.push({ ...item });
  }

  return merged;
}

/**
 * Pure merge helper combining an extracted CV profile draft into the current form state.
 * Respects both `merge_empty` (safe default) and `replace_selected`, deduplicates items,
 * and enforces hard caps (`skills <= 40`, `workExperience <= 20`, `projects <= 20`,
 * `education <= 10`, `certificates <= 20`, `languages <= 10`).
 */
export function mergeProfileDraftIntoState(
  currentState: ProfileFormMergeState,
  draft: CvProfileDraft,
  selectedSections: SelectedAutofillSections,
  mode: CvAutofillMergeMode
): ProfileFormMergeState {
  const nextState: ProfileFormMergeState = {
    headline: currentState.headline,
    level: currentState.level,
    yearsOfExperience: currentState.yearsOfExperience,
    bio: currentState.bio,
    githubUrl: currentState.githubUrl,
    linkedinUrl: currentState.linkedinUrl,
    skills: [...currentState.skills],
    workExperience: [...currentState.workExperience],
    projects: [...currentState.projects],
    education: [...currentState.education],
    certificates: [...currentState.certificates],
    languages: [...currentState.languages],
  };

  if (selectedSections.basic) {
    nextState.headline = mergeScalarString(currentState.headline, draft.headline, mode);
    nextState.level = mergeLevelValue(currentState.level, draft.level, mode);
    nextState.yearsOfExperience = mergeScalarString(
      currentState.yearsOfExperience,
      draft.yearsOfExperience !== null ? String(draft.yearsOfExperience) : null,
      mode
    );
    nextState.bio = mergeScalarString(currentState.bio, draft.bio, mode);
  }

  if (selectedSections.links) {
    nextState.githubUrl = mergeScalarString(currentState.githubUrl, draft.githubUrl, mode);
    nextState.linkedinUrl = mergeScalarString(currentState.linkedinUrl, draft.linkedinUrl, mode);
  }

  if (selectedSections.skills) {
    nextState.skills = mergeSkillLists(currentState.skills, draft.skills, mode);
  }

  if (selectedSections.workExperience) {
    nextState.workExperience = mergeListByKey(
      currentState.workExperience,
      draft.workExperience,
      mode,
      MAX_AUTOFILL_WORK_EXPERIENCE,
      (item) => {
        const company = item.company.trim().toLowerCase();
        if (!company) return "";
        const role = (item.role ?? item.title ?? "").trim().toLowerCase();
        const period = (item.period ?? "").trim().toLowerCase();
        return `${company}|${role}|${period}`;
      }
    );
  }

  if (selectedSections.projects) {
    nextState.projects = mergeListByKey(
      currentState.projects,
      draft.projects,
      mode,
      MAX_AUTOFILL_PROJECTS,
      (item) => {
        const name = item.name.trim().toLowerCase();
        if (!name) return "";
        const role = (item.role ?? "").trim().toLowerCase();
        return `${name}|${role}`;
      }
    );
  }

  if (selectedSections.educationCertsLangs) {
    nextState.education = mergeListByKey(
      currentState.education,
      draft.education,
      mode,
      MAX_AUTOFILL_EDUCATION,
      (item) => {
        const school = item.school.trim().toLowerCase();
        if (!school) return "";
        const degree = (item.degree ?? "").trim().toLowerCase();
        return `${school}|${degree}`;
      }
    );
    nextState.certificates = mergeListByKey(
      currentState.certificates,
      draft.certificates,
      mode,
      MAX_AUTOFILL_CERTIFICATES,
      (item) => {
        const name = item.name.trim().toLowerCase();
        if (!name) return "";
        const issuer = (item.issuer ?? "").trim().toLowerCase();
        return `${name}|${issuer}`;
      }
    );
    nextState.languages = mergeListByKey(
      currentState.languages,
      draft.languages,
      mode,
      MAX_AUTOFILL_LANGUAGES,
      (item) => item.language.trim().toLowerCase()
    );
  }

  return nextState;
}

export function getDefaultSelectedSections(draft: CvProfileDraft): SelectedAutofillSections {
  return {
    basic: Boolean(
      draft.headline || draft.level || draft.yearsOfExperience !== null || draft.bio
    ),
    links: Boolean(draft.githubUrl || draft.linkedinUrl),
    skills: draft.skills.length > 0,
    workExperience: draft.workExperience.length > 0,
    projects: draft.projects.length > 0,
    educationCertsLangs:
      draft.education.length > 0 ||
      draft.certificates.length > 0 ||
      draft.languages.length > 0,
  };
}

function getSourceBadgeVariant(
  source: CvAutofillSource
): "default" | "success" | "warning" {
  if (source === "gemini") return "default";
  if (source === "cache") return "success";
  return "warning";
}

function getSectionAvailability(draft: CvProfileDraft): Record<CvAutofillSectionKey, boolean> {
  return getDefaultSelectedSections(draft);
}

export function CvAutofillDialog({
  open,
  onOpenChange,
  availableCvs,
  hasAiConsent,
  onConsentGranted,
  onApplyDraft,
}: CvAutofillDialogProps) {
  const t = useT();
  const defaultCvId = React.useMemo(
    () => availableCvs.find((cv) => cv.isDefault)?.id ?? availableCvs[0]?.id ?? "",
    [availableCvs]
  );

  const [selectedCvId, setSelectedCvId] = React.useState("");
  const [consentChecked, setConsentChecked] = React.useState(false);
  const [isAnalyzing, setIsAnalyzing] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<CvProfileAutofillResult | null>(null);
  const [selectedSections, setSelectedSections] = React.useState<SelectedAutofillSections>({
    basic: true,
    links: true,
    skills: true,
    workExperience: true,
    projects: true,
    educationCertsLangs: true,
  });
  const [mergeMode, setMergeMode] = React.useState<CvAutofillMergeMode>("merge_empty");

  const activeCvId = selectedCvId || defaultCvId;

  const selectedCv = React.useMemo(
    () => availableCvs.find((cv) => cv.id === activeCvId) ?? null,
    [availableCvs, activeCvId]
  );

  const canRunAnalysis =
    Boolean(selectedCv) &&
    Boolean(selectedCv?.hasExtractedText) &&
    (hasAiConsent || consentChecked) &&
    !isAnalyzing;

  const hasAnySectionSelected = Object.values(selectedSections).some(Boolean);

  async function runExtraction() {
    if (!activeCvId) {
      return;
    }
    setIsAnalyzing(true);
    setErrorMessage(null);

    try {
      const response = await extractProfileDraftFromCvAction({
        cvId: activeCvId,
        grantAiConsentNow: !hasAiConsent && consentChecked,
      });

      if (!response.ok) {
        setErrorMessage(response.error);
        return;
      }

      if (response.data.consentGrantedNow) {
        onConsentGranted?.();
      }

      setResult(response.data);
      setSelectedSections(getDefaultSelectedSections(response.data.draft));
      setMergeMode("merge_empty");
    } catch {
      setErrorMessage(t("candidateUi.profile.autofillServerError"));
    } finally {
      setIsAnalyzing(false);
    }
  }

  function handleToggleSection(section: CvAutofillSectionKey) {
    setSelectedSections((prev) => ({ ...prev, [section]: !prev[section] }));
  }

  function handleApply() {
    if (!result || !hasAnySectionSelected) {
      return;
    }
    onApplyDraft(result.draft, selectedSections, mergeMode);
    onOpenChange(false);
  }

  const sectionAvailability = result ? getSectionAvailability(result.draft) : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl" data-testid="cv-autofill-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CopilotCompassMark className="h-5 w-5" />
            <span>{t("cvAutofill.dialogTitle")}</span>
          </DialogTitle>
          <DialogDescription>{t("cvAutofill.dialogDescription")}</DialogDescription>
        </DialogHeader>

        <div className="mt-4 flex flex-col gap-4">
          {availableCvs.length === 0 ? (
            <div className="flex flex-col items-start gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-4">
              <p className="text-sm text-[var(--text-secondary)]">
                {t("candidateUi.profile.autofillNoCvNotice")}
              </p>
              <Link
                href="/candidate/cvs"
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                <FolderKanban className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("candidate.cvVault")}</span>
              </Link>
            </div>
          ) : (
            <>
              {/* CV Selector */}
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="cv-autofill-select"
                  className="text-sm font-medium text-[var(--text-primary)]"
                >
                  {t("cvAutofill.cvSelectLabel")}
                </label>
                <select
                  id="cv-autofill-select"
                  value={activeCvId}
                  onChange={(e) => {
                    setSelectedCvId(e.target.value);
                    setResult(null);
                    setErrorMessage(null);
                  }}
                  disabled={isAnalyzing}
                  className={SELECT_CLASS}
                >
                  {availableCvs.map((cv) => (
                    <option key={cv.id} value={cv.id}>
                      {cv.label}
                      {cv.isDefault ? t("candidateUi.profile.cvDefaultSuffix") : ""}
                      {!cv.hasExtractedText ? t("candidateUi.profile.cvNoTextSuffix") : ""}
                    </option>
                  ))}
                </select>
              </div>

              {/* Warning when selected CV lacks extracted text */}
              {selectedCv && !selectedCv.hasExtractedText ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--status-warning-text)]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("cvAutofill.noCvTextWarning")}</span>
                </div>
              ) : null}

              {/* PDPL Consent Opt-In Checkbox (shown unchecked when !hasAiConsent) */}
              {!hasAiConsent ? (
                <label
                  htmlFor="cv-autofill-consent"
                  className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 text-xs leading-relaxed text-[var(--text-secondary)]"
                >
                  <input
                    id="cv-autofill-consent"
                    type="checkbox"
                    checked={consentChecked}
                    onChange={(e) => setConsentChecked(e.target.checked)}
                    disabled={isAnalyzing}
                    className="mt-0.5 h-4 w-4 shrink-0 rounded border-[var(--border-strong)] accent-[var(--accent-primary)]"
                  />
                  <span className="flex items-start gap-1.5">
                    <ShieldCheck
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>{t("cvAutofill.consentCheckboxLabel")}</span>
                  </span>
                </label>
              ) : null}

              {/* Analyze Trigger Row */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                  type="button"
                  onClick={runExtraction}
                  disabled={!canRunAnalysis}
                  data-testid="cv-autofill-analyze-btn"
                >
                  {isAnalyzing ? (
                    <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <FileUp className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  )}
                  <span>
                    {isAnalyzing ? t("cvAutofill.analyzing") : t("cvAutofill.analyzeAction")}
                  </span>
                </Button>

                {result ? (
                  <div className="flex items-center gap-2">
                    <Badge
                      variant={getSourceBadgeVariant(result.source)}
                      data-testid="cv-autofill-source-badge"
                    >
                      {t(`cvAutofill.sourceBadges.${result.source}` as MessageKey)}
                    </Badge>
                    {result.source === "deterministic_fallback" ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={runExtraction}
                        disabled={isAnalyzing}
                      >
                        <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        <span>{t("cvAutofill.retryAiAction")}</span>
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {/* Error Banner */}
              {errorMessage ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] px-3.5 py-2.5 text-sm text-[var(--status-danger-text)]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>{errorMessage}</span>
                </div>
              ) : null}

              {/* Preview & Merge Options */}
              {result && sectionAvailability ? (
                <div className="flex flex-col gap-4 border-t border-[var(--border-default)] pt-4">
                  {/* 2 Merge Modes */}
                  <fieldset className="flex flex-col gap-2">
                    <legend className="text-sm font-semibold text-[var(--text-primary)]">
                      {t("cvAutofill.mergeModeLabel")}
                    </legend>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label
                        className={cn(
                          "flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-xs transition-colors duration-150",
                          mergeMode === "merge_empty"
                            ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]/50"
                            : "border-[var(--border-default)] bg-[var(--bg-surface)]"
                        )}
                      >
                        <input
                          type="radio"
                          name="cv-autofill-merge-mode"
                          value="merge_empty"
                          checked={mergeMode === "merge_empty"}
                          onChange={() => setMergeMode("merge_empty")}
                          className="mt-0.5 accent-[var(--accent-primary)]"
                        />
                        <span>
                          <span className="block font-semibold text-[var(--text-primary)]">
                            {t("cvAutofill.mergeEmptyLabel")}
                          </span>
                          <span className="mt-0.5 block leading-relaxed text-[var(--text-secondary)]">
                            {t("cvAutofill.mergeEmptyHint")}
                          </span>
                        </span>
                      </label>

                      <label
                        className={cn(
                          "flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-xs transition-colors duration-150",
                          mergeMode === "replace_selected"
                            ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]/50"
                            : "border-[var(--border-default)] bg-[var(--bg-surface)]"
                        )}
                      >
                        <input
                          type="radio"
                          name="cv-autofill-merge-mode"
                          value="replace_selected"
                          checked={mergeMode === "replace_selected"}
                          onChange={() => setMergeMode("replace_selected")}
                          className="mt-0.5 accent-[var(--accent-primary)]"
                        />
                        <span>
                          <span className="block font-semibold text-[var(--text-primary)]">
                            {t("cvAutofill.replaceSelectedLabel")}
                          </span>
                          <span className="mt-0.5 block leading-relaxed text-[var(--text-secondary)]">
                            {t("cvAutofill.replaceSelectedHint")}
                          </span>
                        </span>
                      </label>
                    </div>
                  </fieldset>

                  {/* 6 Preview Sections with Checkboxes */}
                  <div className="flex flex-col gap-2.5" data-testid="cv-autofill-preview-sections">
                    {/* 1. Basic & Bio */}
                    <SectionPreviewCard
                      sectionKey="basic"
                      label={t("cvAutofill.sections.basic")}
                      checked={selectedSections.basic}
                      available={sectionAvailability.basic}
                      onToggle={handleToggleSection}
                    >
                      {sectionAvailability.basic ? (
                        <div className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
                          {result.draft.headline ? (
                            <p className="font-medium text-[var(--text-primary)]">
                              {result.draft.headline}
                            </p>
                          ) : null}
                          <div className="flex flex-wrap gap-2">
                            {result.draft.level ? (
                              <Badge variant="outline">
                                {t(`jobs.levels.${result.draft.level}` as MessageKey)}
                              </Badge>
                            ) : null}
                            {result.draft.yearsOfExperience !== null ? (
                              <Badge variant="outline" className="tabular-nums">
                                {t("candidateUi.profile.yearsExperienceBadge", {
                                  years: result.draft.yearsOfExperience,
                                })}
                              </Badge>
                            ) : null}
                          </div>
                          {result.draft.bio ? (
                            <p className="line-clamp-3 leading-relaxed">{result.draft.bio}</p>
                          ) : null}
                        </div>
                      ) : null}
                    </SectionPreviewCard>

                    {/* 2. Links */}
                    <SectionPreviewCard
                      sectionKey="links"
                      label={t("cvAutofill.sections.links")}
                      checked={selectedSections.links}
                      available={sectionAvailability.links}
                      onToggle={handleToggleSection}
                    >
                      {sectionAvailability.links ? (
                        <ul className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
                          {result.draft.githubUrl ? (
                            <li className="truncate font-mono">{result.draft.githubUrl}</li>
                          ) : null}
                          {result.draft.linkedinUrl ? (
                            <li className="truncate font-mono">{result.draft.linkedinUrl}</li>
                          ) : null}
                        </ul>
                      ) : null}
                    </SectionPreviewCard>

                    {/* 3. Skills */}
                    <SectionPreviewCard
                      sectionKey="skills"
                      label={`${t("cvAutofill.sections.skills")} (${result.draft.skills.length})`}
                      checked={selectedSections.skills}
                      available={sectionAvailability.skills}
                      onToggle={handleToggleSection}
                    >
                      {sectionAvailability.skills ? (
                        <div className="flex flex-wrap gap-1.5">
                          {result.draft.skills.slice(0, 20).map((skill, idx) => (
                            <Badge key={`${skill.slug ?? skill.name ?? idx}`} variant="outline">
                              {skill.name ?? skill.slug}
                              {typeof skill.years === "number"
                                ? t("candidateUi.profile.yearsShortSuffix", { years: skill.years })
                                : ""}
                            </Badge>
                          ))}
                          {result.draft.skills.length > 20 ? (
                            <span className="text-xs text-[var(--text-muted)] tabular-nums">
                              {t("candidateUi.profile.moreSkillsCount", {
                                count: result.draft.skills.length - 20,
                              })}
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </SectionPreviewCard>

                    {/* 4. Work Experience */}
                    <SectionPreviewCard
                      sectionKey="workExperience"
                      label={`${t("cvAutofill.sections.workExperience")} (${result.draft.workExperience.length})`}
                      checked={selectedSections.workExperience}
                      available={sectionAvailability.workExperience}
                      onToggle={handleToggleSection}
                    >
                      {sectionAvailability.workExperience ? (
                        <ul className="flex flex-col gap-1.5 text-xs text-[var(--text-secondary)]">
                          {result.draft.workExperience.slice(0, 5).map((item, idx) => (
                            <li key={`${item.company}-${idx}`}>
                              <span className="font-medium text-[var(--text-primary)]">
                                {item.company}
                              </span>
                              {item.role ? ` — ${item.role}` : ""}
                              {item.period ? ` (${item.period})` : ""}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </SectionPreviewCard>

                    {/* 5. Projects */}
                    <SectionPreviewCard
                      sectionKey="projects"
                      label={`${t("cvAutofill.sections.projects")} (${result.draft.projects.length})`}
                      checked={selectedSections.projects}
                      available={sectionAvailability.projects}
                      onToggle={handleToggleSection}
                    >
                      {sectionAvailability.projects ? (
                        <ul className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
                          {result.draft.projects.slice(0, 5).map((item, idx) => (
                            <li key={`${item.name}-${idx}`}>
                              <span className="font-medium text-[var(--text-primary)]">
                                {item.name}
                              </span>
                              {item.techStack ? ` — ${item.techStack}` : ""}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </SectionPreviewCard>

                    {/* 6. Education / Certificates / Languages */}
                    <SectionPreviewCard
                      sectionKey="educationCertsLangs"
                      label={t("cvAutofill.sections.educationCertsLangs")}
                      checked={selectedSections.educationCertsLangs}
                      available={sectionAvailability.educationCertsLangs}
                      onToggle={handleToggleSection}
                    >
                      {sectionAvailability.educationCertsLangs ? (
                        <div className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
                          {result.draft.education.map((edu, idx) => (
                            <p key={`edu-${idx}`}>
                              {edu.school}
                              {edu.degree ? ` · ${edu.degree}` : ""}
                              {edu.period ? ` (${edu.period})` : ""}
                            </p>
                          ))}
                          {result.draft.certificates.map((cert, idx) => (
                            <p key={`cert-${idx}`}>
                              {t("candidateUi.profile.certPrefix")} {cert.name}
                              {cert.issuer ? ` (${cert.issuer})` : ""}
                            </p>
                          ))}
                          {result.draft.languages.map((lang, idx) => (
                            <p key={`lang-${idx}`}>
                              {t("candidateUi.profile.langPrefix")} {lang.language}
                              {lang.proficiency ? ` — ${lang.proficiency}` : ""}
                            </p>
                          ))}
                        </div>
                      ) : null}
                    </SectionPreviewCard>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.close")}
          </Button>
          {result ? (
            <Button
              type="button"
              onClick={handleApply}
              disabled={!hasAnySectionSelected}
              data-testid="cv-autofill-apply-btn"
            >
              <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("cvAutofill.applyAction")}</span>
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface SectionPreviewCardProps {
  sectionKey: CvAutofillSectionKey;
  label: string;
  checked: boolean;
  available: boolean;
  onToggle: (key: CvAutofillSectionKey) => void;
  children: React.ReactNode;
}

function SectionPreviewCard({
  sectionKey,
  label,
  checked,
  available,
  onToggle,
  children,
}: SectionPreviewCardProps) {
  const t = useT();
  const inputId = `cv-autofill-section-${sectionKey}`;
  return (
    <div
      className={cn(
        "rounded-lg border p-3 transition-colors duration-150",
        checked && available
          ? "border-[var(--accent-primary)]/40 bg-[var(--bg-surface)]"
          : "border-[var(--border-default)] bg-[var(--bg-canvas)]"
      )}
    >
      <label
        htmlFor={inputId}
        className={cn(
          "flex items-center justify-between gap-2 text-sm font-medium",
          available
            ? "cursor-pointer text-[var(--text-primary)]"
            : "cursor-not-allowed text-[var(--text-muted)]"
        )}
      >
        <span className="flex items-center gap-2">
          <input
            id={inputId}
            type="checkbox"
            checked={checked}
            disabled={!available}
            onChange={() => onToggle(sectionKey)}
            className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent-primary)]"
          />
          <span className="tabular-nums">{label}</span>
        </span>
        {!available ? (
          <span className="text-xs font-normal text-[var(--text-muted)]">
            {t("candidateUi.profile.noDataInCv")}
          </span>
        ) : null}
      </label>
      {available && children ? <div className="mt-2 pl-6">{children}</div> : null}
    </div>
  );
}
