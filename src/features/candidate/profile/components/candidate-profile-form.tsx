"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  Award,
  Briefcase,
  CheckCircle2,
  Circle,
  FileDown,
  FileText,
  FileUp,
  FolderGit2,
  GraduationCap,
  Languages,
  Link2,
  Loader2,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import {
  CopilotCompassMark,
  FitGaugeDialIcon,
  GitHubLogoIcon,
} from "@/components/icons/craft-icons";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { JOB_LEVELS, WORKING_FORMS, type JobLevel, type WorkingForm } from "@/db/schema/jobs";
import type { CvProfileDraft } from "@/features/ai/cv-profile-autofill-types";
import { translateAuthError } from "@/features/auth/error-messages";
import type { CandidateCvItem } from "@/features/candidate/cvs/service";
import {
  generateProfileCvAction,
  upsertCandidateProfileAction,
} from "@/features/candidate/profile/actions";
import {
  CvAutofillDialog,
  mergeProfileDraftIntoState,
  type CvAutofillMergeMode,
  type SelectedAutofillSections,
} from "@/features/candidate/profile/components/cv-autofill-dialog";
import {
  GithubSyncDialog,
  mergeGithubSelectionIntoProfileState,
  type GithubSyncSelectionPayload,
} from "@/features/candidate/profile/components/github-sync-dialog";
import {
  computeProfileCompleteness,
  type CandidateCertificateItem,
  type CandidateEducationItem,
  type CandidateLanguageItem,
  type CandidateProjectItem,
  type CandidateSkillItem,
  type CandidateWorkExperienceItem,
} from "@/features/candidate/profile/schemas";
import type { CandidateProfileView } from "@/features/candidate/profile/service";
import { authClient } from "@/lib/auth-client";
import {
  APPLY_LIMIT_HIGH_24H,
  APPLY_LIMIT_LOW_24H,
  MAX_CV_COUNT_PER_CANDIDATE,
  PROFILE_COMPLETENESS_HIGH_TIER,
} from "@/lib/constants";
import { t, type MessageKey } from "@/lib/i18n";
import { VN_LOCATIONS } from "@/lib/locations";
import { cn } from "@/lib/utils";

export interface SkillOption {
  name: string;
  canonicalSlug: string;
  category: string;
}

export interface CandidateProfileFormProps {
  initialView: CandidateProfileView;
  availableSkills: SkillOption[];
  availableCvs?: CandidateCvItem[];
  initialHasAiConsent?: boolean;
  githubAuthEnabled?: boolean;
  githubConnected?: boolean;
}

type FeedbackState =
  | { type: "success"; message: string; cvLink?: boolean }
  | { type: "error"; message: string }
  | null;

const SELECT_CLASS =
  "flex h-10 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] transition-colors duration-150 focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20 disabled:cursor-not-allowed disabled:bg-[var(--bg-subtle)] disabled:opacity-60";

const TEXTAREA_CLASS =
  "flex min-h-[96px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm leading-relaxed text-[var(--text-primary)] transition-colors duration-150 placeholder:text-[var(--text-muted)] focus-visible:border-[var(--accent-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/20";

function parseOptionalInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) ? Math.trunc(num) : null;
}

function parseOptionalNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

/**
 * Normalizes legacy/seed `workExperienceJson` records into the canonical form fields
 * (`role`, `period`, `summary`) so existing entries never render blank or get wiped on Save.
 */
export function normalizeWorkExperienceItems(
  items: readonly CandidateWorkExperienceItem[]
): CandidateWorkExperienceItem[] {
  return items.map((item) => {
    const derivedPeriod = [
      item.from?.trim(),
      item.to === "present" ? "Hiện tại" : item.to?.trim(),
    ]
      .filter(Boolean)
      .join(" – ");

    const derivedSummary = Array.isArray(item.highlights)
      ? item.highlights.filter(Boolean).join("\n")
      : "";

    return {
      ...item,
      role: item.role?.trim() ? item.role : (item.title ?? ""),
      period: item.period?.trim() ? item.period : derivedPeriod,
      summary: item.summary?.trim() ? item.summary : derivedSummary,
    };
  });
}

/**
 * Normalizes legacy/seed `educationJson` records so `graduationYear` maps into `period`.
 */
export function normalizeEducationItems(
  items: readonly CandidateEducationItem[]
): CandidateEducationItem[] {
  return items.map((item) => ({
    ...item,
    period: item.period?.trim()
      ? item.period
      : item.graduationYear
        ? String(item.graduationYear)
        : "",
  }));
}

/**
 * Resolves a human-readable skill label from `availableSkills` when a stored skill
 * only has a canonical lowercase slug (e.g. `typescript` -> `TypeScript`).
 */
export function resolveSkillDisplayName(
  item: CandidateSkillItem,
  skillNameBySlug: ReadonlyMap<string, string>
): string {
  const explicitName = item.name?.trim();
  if (explicitName) {
    return explicitName;
  }
  const normalizedSlug = item.slug?.trim().toLowerCase();
  if (normalizedSlug) {
    return skillNameBySlug.get(normalizedSlug) ?? item.slug ?? "";
  }
  return "";
}

export function CandidateProfileForm({
  initialView,
  availableSkills,
  availableCvs = [],
  initialHasAiConsent = false,
  githubAuthEnabled = false,
  githubConnected = false,
}: CandidateProfileFormProps) {
  const skillNameBySlug = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const opt of availableSkills) {
      map.set(opt.canonicalSlug.trim().toLowerCase(), opt.name);
    }
    return map;
  }, [availableSkills]);

  const initialWorkExperience = React.useMemo(
    () => normalizeWorkExperienceItems(initialView.profile.workExperience),
    [initialView.profile.workExperience]
  );
  const initialEducation = React.useMemo(
    () => normalizeEducationItems(initialView.profile.education),
    [initialView.profile.education]
  );

  const [headline, setHeadline] = React.useState(initialView.profile.headline ?? "");
  const [level, setLevel] = React.useState<JobLevel | "">(initialView.profile.level ?? "");
  const [yearsOfExperience, setYearsOfExperience] = React.useState(
    initialView.profile.yearsOfExperience !== null
      ? String(initialView.profile.yearsOfExperience)
      : ""
  );
  const [expectedSalary, setExpectedSalary] = React.useState(
    initialView.profile.expectedSalaryVndGross !== null
      ? String(initialView.profile.expectedSalaryVndGross)
      : ""
  );
  const [preferredCitySlug, setPreferredCitySlug] = React.useState(
    initialView.profile.preferredCitySlug ?? ""
  );
  const [preferredWorkingForm, setPreferredWorkingForm] = React.useState<WorkingForm | "">(
    initialView.profile.preferredWorkingForm ?? ""
  );
  const [noticePeriod, setNoticePeriod] = React.useState(initialView.profile.noticePeriod ?? "");
  const [phone, setPhone] = React.useState(initialView.user.phone ?? "");
  const [bio, setBio] = React.useState(initialView.profile.bio ?? "");
  const [githubUrl, setGithubUrl] = React.useState(initialView.profile.githubUrl ?? "");
  const [linkedinUrl, setLinkedinUrl] = React.useState(initialView.profile.linkedinUrl ?? "");
  const [portfolioUrl, setPortfolioUrl] = React.useState(initialView.profile.portfolioUrl ?? "");
  const [openToWork, setOpenToWork] = React.useState(initialView.profile.openToWork);
  const [savedOpenToWork, setSavedOpenToWork] = React.useState(initialView.profile.openToWork);

  const [skills, setSkills] = React.useState<CandidateSkillItem[]>(initialView.profile.skills);
  const [skillQuery, setSkillQuery] = React.useState("");
  const [skillYearsDraft, setSkillYearsDraft] = React.useState("");

  const [workExperience, setWorkExperience] = React.useState<CandidateWorkExperienceItem[]>(
    initialWorkExperience
  );
  const [projects, setProjects] = React.useState<CandidateProjectItem[]>(
    initialView.profile.projects
  );
  const [education, setEducation] = React.useState<CandidateEducationItem[]>(
    initialEducation
  );
  const [certificates, setCertificates] = React.useState<CandidateCertificateItem[]>(
    initialView.profile.certificates
  );
  const [languages, setLanguages] = React.useState<CandidateLanguageItem[]>(
    initialView.profile.languages
  );

  const [cvCount, setCvCount] = React.useState(initialView.cvCount);
  const [isSaving, setIsSaving] = React.useState(false);
  const [isGeneratingPdf, setIsGeneratingPdf] = React.useState(false);
  const [feedback, setFeedback] = React.useState<FeedbackState>(null);
  const [autofillOpen, setAutofillOpen] = React.useState(false);
  const [hasAiConsent, setHasAiConsent] = React.useState(initialHasAiConsent);
  const [autofillAppliedNotice, setAutofillAppliedNotice] = React.useState(false);
  const [githubSyncOpen, setGithubSyncOpen] = React.useState(false);
  const [githubAppliedNotice, setGithubAppliedNotice] = React.useState(false);
  const [isLinkingGithub, setIsLinkingGithub] = React.useState(false);

  const formSnapshot = React.useMemo(
    () =>
      JSON.stringify({
        headline,
        level,
        yearsOfExperience,
        expectedSalary,
        preferredCitySlug,
        preferredWorkingForm,
        noticePeriod,
        phone,
        bio,
        githubUrl,
        linkedinUrl,
        portfolioUrl,
        openToWork,
        skills,
        workExperience,
        projects,
        education,
        certificates,
        languages,
      }),
    [
      headline,
      level,
      yearsOfExperience,
      expectedSalary,
      preferredCitySlug,
      preferredWorkingForm,
      noticePeriod,
      phone,
      bio,
      githubUrl,
      linkedinUrl,
      portfolioUrl,
      openToWork,
      skills,
      workExperience,
      projects,
      education,
      certificates,
      languages,
    ]
  );

  const [savedSnapshot, setSavedSnapshot] = React.useState(formSnapshot);
  const isDirty = formSnapshot !== savedSnapshot;
  const isOpenToWorkDirty = openToWork !== savedOpenToWork;

  const parsedYears = parseOptionalInt(yearsOfExperience);
  const parsedSalary = parseOptionalInt(expectedSalary);

  const completeness = React.useMemo(
    () =>
      computeProfileCompleteness(
        {
          headline: headline.trim() || null,
          level: level || null,
          yearsOfExperience: parsedYears,
          bio: bio.trim() || null,
          expectedSalaryVndGross: parsedSalary,
          preferredCitySlug: preferredCitySlug || null,
          preferredWorkingForm: preferredWorkingForm || null,
          skillsJson: skills,
          workExperienceJson: workExperience.filter((item) => item.company.trim().length > 0),
          projectsJson: projects.filter((item) => item.name.trim().length > 0),
          educationJson: education.filter((item) => item.school.trim().length > 0),
        },
        cvCount
      ),
    [
      headline,
      level,
      parsedYears,
      bio,
      parsedSalary,
      preferredCitySlug,
      preferredWorkingForm,
      skills,
      workExperience,
      projects,
      education,
      cvCount,
    ]
  );

  const filteredSkillSuggestions = React.useMemo(() => {
    const q = skillQuery.trim().toLowerCase();
    const existingKeys = new Set(
      skills.map((s) => (s.slug || s.name || "").trim().toLowerCase())
    );
    return availableSkills
      .filter((option) => {
        if (existingKeys.has(option.canonicalSlug.toLowerCase())) {
          return false;
        }
        if (existingKeys.has(option.name.toLowerCase())) {
          return false;
        }
        if (!q) {
          return true;
        }
        return (
          option.name.toLowerCase().includes(q) ||
          option.canonicalSlug.toLowerCase().includes(q)
        );
      })
      .slice(0, 8);
  }, [availableSkills, skillQuery, skills]);

  function addSkill(name: string, slug?: string) {
    const trimmedName = name.trim();
    if (!trimmedName || skills.length >= 40) {
      return;
    }
    const normalizedSlug = slug?.trim().toLowerCase();
    const years = parseOptionalNumber(skillYearsDraft);
    const alreadyExists = skills.some(
      (item) =>
        (normalizedSlug && item.slug?.toLowerCase() === normalizedSlug) ||
        item.name?.toLowerCase() === trimmedName.toLowerCase()
    );
    if (alreadyExists) {
      return;
    }
    setSkills((prev) => [
      ...prev,
      {
        name: trimmedName,
        ...(normalizedSlug ? { slug: normalizedSlug } : {}),
        ...(years !== null && years >= 0 ? { years } : {}),
      },
    ]);
    setSkillQuery("");
    setSkillYearsDraft("");
  }

  function removeSkill(index: number) {
    setSkills((prev) => prev.filter((_, idx) => idx !== index));
  }

  async function saveProfileChanges(): Promise<
    { ok: true; consentLogged: boolean } | { ok: false; error: string }
  > {
    const cleanedWork = workExperience.filter((item) => item.company.trim().length > 0);
    const cleanedProjects = projects.filter((item) => item.name.trim().length > 0);
    const cleanedEducation = education.filter((item) => item.school.trim().length > 0);
    const cleanedCertificates = certificates.filter((item) => item.name.trim().length > 0);
    const cleanedLanguages = languages.filter((item) => item.language.trim().length > 0);

    const res = await upsertCandidateProfileAction({
      headline: headline.trim() || null,
      level: level || null,
      yearsOfExperience: parsedYears,
      expectedSalaryVndGross: parsedSalary,
      preferredCitySlug: preferredCitySlug || null,
      preferredWorkingForm: preferredWorkingForm || null,
      noticePeriod: noticePeriod.trim() || null,
      phone: phone.trim() || null,
      bio: bio.trim() || null,
      githubUrl: githubUrl.trim() || null,
      linkedinUrl: linkedinUrl.trim() || null,
      portfolioUrl: portfolioUrl.trim() || null,
      openToWork,
      skills,
      workExperience: cleanedWork,
      projects: cleanedProjects,
      education: cleanedEducation,
      certificates: cleanedCertificates,
      languages: cleanedLanguages,
    });

    if (!res.ok) {
      return { ok: false, error: res.error };
    }

    setCvCount(res.data.view.cvCount);
    setSavedOpenToWork(openToWork);
    setSavedSnapshot(formSnapshot);
    setAutofillAppliedNotice(false);
    setGithubAppliedNotice(false);
    return { ok: true, consentLogged: res.data.consentLogged };
  }

  function handleApplyAutofillDraft(
    draft: CvProfileDraft,
    selectedSections: SelectedAutofillSections,
    mode: CvAutofillMergeMode
  ) {
    const merged = mergeProfileDraftIntoState(
      {
        headline,
        level,
        yearsOfExperience,
        bio,
        githubUrl,
        linkedinUrl,
        skills,
        workExperience,
        projects,
        education,
        certificates,
        languages,
      },
      draft,
      selectedSections,
      mode
    );

    setHeadline(merged.headline);
    setLevel(merged.level);
    setYearsOfExperience(merged.yearsOfExperience);
    setBio(merged.bio);
    setGithubUrl(merged.githubUrl);
    setLinkedinUrl(merged.linkedinUrl);
    setSkills(merged.skills);
    setWorkExperience(normalizeWorkExperienceItems(merged.workExperience));
    setProjects(merged.projects);
    setEducation(normalizeEducationItems(merged.education));
    setCertificates(merged.certificates);
    setLanguages(merged.languages);
    setAutofillAppliedNotice(true);
    setFeedback(null);
  }

  function handleApplyGithubSelection(selection: GithubSyncSelectionPayload) {
    const merged = mergeGithubSelectionIntoProfileState(
      { bio, githubUrl, skills, projects },
      selection
    );
    setBio(merged.bio);
    setGithubUrl(merged.githubUrl);
    setSkills(merged.skills);
    setProjects(merged.projects);
    setGithubAppliedNotice(true);
    setFeedback(null);
  }

  async function handleLinkGithubAccount() {
    if (!githubAuthEnabled || githubConnected || isLinkingGithub) {
      return;
    }
    setIsLinkingGithub(true);
    setFeedback(null);
    try {
      const result = await authClient.linkSocial({
        provider: "github",
        callbackURL: "/candidate/profile",
      });
      if (result.error) {
        setFeedback({
          type: "error",
          message: translateAuthError(
            result.error,
            "Không thể liên kết tài khoản GitHub lúc này. Vui lòng thử lại."
          ),
        });
      }
    } catch {
      setFeedback({
        type: "error",
        message: "Không thể kết nối máy chủ để liên kết GitHub. Vui lòng thử lại.",
      });
    } finally {
      setIsLinkingGithub(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setFeedback(null);

    try {
      const saveResult = await saveProfileChanges();
      if (!saveResult.ok) {
        setFeedback({ type: "error", message: saveResult.error });
        return;
      }

      setFeedback({
        type: "success",
        message: saveResult.consentLogged
          ? `${t("candidateProfile.saveSuccess")} Đã ghi nhận lịch sử đồng ý Luật 91/2025/QH15.`
          : t("candidateProfile.saveSuccess"),
      });
    } catch {
      setFeedback({
        type: "error",
        message: "Không thể lưu hồ sơ lúc này. Vui lòng thử lại.",
      });
    } finally {
      setIsSaving(false);
    }
  }

  async function handleGeneratePdf() {
    setIsGeneratingPdf(true);
    setFeedback(null);

    try {
      let autoSaved = false;
      if (isDirty) {
        const saveResult = await saveProfileChanges();
        if (!saveResult.ok) {
          setFeedback({
            type: "error",
            message: `Không thể lưu thay đổi trước khi tạo CV PDF: ${saveResult.error}`,
          });
          return;
        }
        autoSaved = true;
      }

      const res = await generateProfileCvAction();
      if (!res.ok) {
        setFeedback({ type: "error", message: res.error });
        return;
      }
      setCvCount((prev) => Math.min(MAX_CV_COUNT_PER_CANDIDATE, prev + 1));
      setFeedback({
        type: "success",
        message: autoSaved
          ? `Đã tự động lưu hồ sơ & tạo CV PDF (${res.cv.label}).`
          : `${t("candidateProfile.generatePdfSuccess")} (${res.cv.label})`,
        cvLink: true,
      });
    } catch {
      setFeedback({
        type: "error",
        message: "Không thể tạo CV PDF từ hồ sơ lúc này. Vui lòng thử lại.",
      });
    } finally {
      setIsGeneratingPdf(false);
    }
  }

  const barColorClass = completeness.highTierUnlocked
    ? "bg-[var(--status-success)]"
    : "bg-[var(--status-warning)]";

  return (
    <>
    <form onSubmit={handleSubmit} className="flex flex-col gap-6">
      {/* AI CV Auto-Fill & GitHub Sync Entry Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-info-soft)] text-[var(--accent-info)]">
            <CopilotCompassMark className="h-4 w-4" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {t("cvAutofill.dialogTitle")}
              </p>
              {githubConnected ? (
                <Badge variant="success" data-testid="github-linked-badge">
                  <GitHubLogoIcon className="h-3.5 w-3.5" />
                  <span>{t("githubSync.linkedBadge")}</span>
                </Badge>
              ) : null}
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              Trích xuất kỹ năng, kinh nghiệm từ CV PDF hoặc quét kho mã nguồn công khai trên
              GitHub vào biểu mẫu để bạn rà soát trước khi lưu.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setAutofillOpen(true)}
            data-testid="open-cv-autofill-btn"
            className="shrink-0"
          >
            <FileUp className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("cvAutofill.button")}</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setGithubSyncOpen(true)}
            data-testid="open-github-sync-btn"
            className="shrink-0"
          >
            <GitHubLogoIcon className="h-4 w-4" />
            <span>{t("githubSync.triggerButton")}</span>
          </Button>
          {githubAuthEnabled && !githubConnected ? (
            <Button
              type="button"
              variant="ghost"
              onClick={() => void handleLinkGithubAccount()}
              disabled={isLinkingGithub}
              data-testid="link-github-account-btn"
              className="shrink-0"
            >
              {isLinkingGithub ? (
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <GitHubLogoIcon className="h-4 w-4" />
              )}
              <span>{t("githubSync.linkAccountButton")}</span>
            </Button>
          ) : null}
        </div>
      </div>

      {/* Applied Draft Banner (Never auto-saves to DB) */}
      {autofillAppliedNotice ? (
        <div
          role="status"
          data-testid="cv-autofill-applied-banner"
          className="flex items-start gap-2.5 rounded-xl border border-[var(--accent-info)]/30 bg-[var(--accent-info-soft)] px-4 py-3 text-sm text-[var(--text-primary)]"
        >
          <CheckCircle2
            className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-info)]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>{t("cvAutofill.appliedBanner")}</span>
        </div>
      ) : null}

      {githubAppliedNotice ? (
        <div
          role="status"
          data-testid="github-sync-applied-banner"
          className="flex items-start gap-2.5 rounded-xl border border-[var(--status-success)]/30 bg-[var(--status-success-soft)] px-4 py-3 text-sm text-[var(--status-success-text)]"
        >
          <CheckCircle2
            className="mt-0.5 h-4 w-4 shrink-0"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>{t("githubSync.appliedBanner")}</span>
        </div>
      ) : null}

      {/* Live Completeness Progress Meter */}
      <Card>
        <CardHeader>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <FitGaugeDialIcon className="h-5 w-5" />
                <span>{t("candidateProfile.completenessLabel")}</span>
              </CardTitle>
              <CardDescription className="mt-1">
                Đạt từ{" "}
                <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                  {PROFILE_COMPLETENESS_HIGH_TIER}%
                </span>{" "}
                để mở khóa hạn mức{" "}
                <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                  {APPLY_LIMIT_HIGH_24H} đơn/24h
                </span>{" "}
                (thay vì{" "}
                <span className="tabular-nums">{APPLY_LIMIT_LOW_24H} đơn/24h</span>).
              </CardDescription>
            </div>

            <div className="flex items-center gap-3">
              <span
                data-testid="profile-completeness-score"
                className="font-display text-2xl font-bold text-[var(--text-primary)] tabular-nums"
              >
                {completeness.score}%
              </span>
              {completeness.highTierUnlocked ? (
                <Badge variant="success" data-testid="high-tier-badge">
                  <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("candidateProfile.highTierUnlocked")}</span>
                </Badge>
              ) : (
                <Badge variant="warning" data-testid="low-tier-badge">
                  <span>{t("candidateProfile.highTierHint")}</span>
                </Badge>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          <div className="relative">
            <div
              role="progressbar"
              aria-label={t("candidateProfile.completenessLabel")}
              aria-valuenow={completeness.score}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]"
            >
              <div
                className={cn("h-full rounded-full transition-colors duration-200", barColorClass)}
                style={{ width: `${Math.min(100, Math.max(0, completeness.score))}%` }}
              />
            </div>
            <div
              className="pointer-events-none absolute top-0 h-2.5 w-0.5 bg-[var(--text-primary)]/40"
              style={{ left: `${PROFILE_COMPLETENESS_HIGH_TIER}%` }}
              aria-hidden="true"
            />
            <div className="mt-1 flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span className="tabular-nums">0%</span>
              <span className="font-medium text-[var(--text-secondary)] tabular-nums">
                Mốc {PROFILE_COMPLETENESS_HIGH_TIER}% ({APPLY_LIMIT_HIGH_24H} đơn/24h)
              </span>
              <span className="tabular-nums">100%</span>
            </div>
          </div>

          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {completeness.checklist.map((item) => (
              <li
                key={item.key}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs",
                  item.completed
                    ? "border-[var(--status-success)]/25 bg-[var(--status-success-soft)] text-[var(--status-success-text)]"
                    : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                )}
              >
                <span className="flex items-center gap-1.5">
                  {item.completed ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <Circle className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
                  )}
                  <span className="leading-snug">{item.label}</span>
                </span>
                <span className="shrink-0 font-semibold tabular-nums">
                  +{item.weight}%
                </span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      {/* Open To Work Opt-In Talent Pool Card */}
      <Card>
        <CardContent className="flex flex-col gap-4 pt-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]">
              <ShieldCheck className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                {t("candidateProfile.openToWorkLabel")}
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-[var(--text-secondary)]">
                {t("candidateProfile.openToWorkDescription")}
              </p>
              <p className="mt-1.5 text-xs text-[var(--text-muted)]">
                Tuân thủ Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15: mọi thay đổi trạng thái hiển thị
                Talent Pool đều được lưu nhật ký đồng ý. Bạn có thể chặn công ty hiện tại tại{" "}
                <Link
                  href="/candidate/settings/privacy"
                  className="font-semibold text-[var(--accent-primary)] hover:underline"
                >
                  Cài đặt Riêng tư
                </Link>
                .
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-start gap-1.5 sm:items-end">
            <button
              type="button"
              role="switch"
              aria-checked={openToWork}
              aria-label={t("candidateProfile.openToWorkLabel")}
              onClick={() => setOpenToWork((prev) => !prev)}
              className={cn(
                "inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]",
                openToWork
                  ? "border-[var(--status-success)]/30 bg-[var(--status-success-soft)] text-[var(--status-success-text)]"
                  : "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              )}
            >
              <span
                className={cn(
                  "inline-flex h-5 w-9 items-center rounded-full p-0.5 transition-colors duration-150",
                  openToWork ? "bg-[var(--status-success)]" : "bg-[var(--border-strong)]"
                )}
                aria-hidden="true"
              >
                <span
                  className={cn(
                    "h-4 w-4 rounded-full bg-[var(--bg-surface)] transition-transform duration-150",
                    openToWork ? "translate-x-4" : "translate-x-0"
                  )}
                />
              </span>
              <span>{openToWork ? "Đang bật" : "Đang tắt"}</span>
            </button>
            {isOpenToWorkDirty ? (
              <Badge variant="warning" className="text-[11px]" data-testid="open-to-work-unsaved">
                Chưa lưu — bấm Lưu thay đổi để áp dụng
              </Badge>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* Feedback banner */}
      <div aria-live="polite" className="min-h-0">
        {feedback ? (
          <div
            role={feedback.type === "error" ? "alert" : "status"}
            className={cn(
              "flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm",
              feedback.type === "error"
                ? "border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] text-[var(--status-danger-text)]"
                : "border-[var(--status-success)]/30 bg-[var(--status-success-soft)] text-[var(--status-success-text)]"
            )}
          >
            <span className="flex items-center gap-2 font-medium">
              {feedback.type === "error" ? (
                <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              )}
              <span>{feedback.message}</span>
            </span>
            {feedback.type === "success" && feedback.cvLink ? (
              <Link
                href="/candidate/cvs"
                className="text-xs font-semibold underline underline-offset-4"
              >
                Mở Kho CV
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Core Information & Preferences */}
      <Card>
        <CardHeader>
          <CardTitle>Thông tin chuyên môn & Mong muốn công việc</CardTitle>
          <CardDescription>
            Các thông tin này giúp nhà tuyển dụng đánh giá nhanh sự phù hợp về cấp bậc, khu vực và
            mức lương.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label
              htmlFor="profile-headline"
              className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]"
            >
              {t("candidateProfile.headlineLabel")}
            </label>
            <Input
              id="profile-headline"
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              placeholder="VD: Senior Backend Engineer (Go / Node.js / PostgreSQL)"
              maxLength={180}
            />
          </div>

          <div>
            <label
              htmlFor="profile-level"
              className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]"
            >
              {t("candidateProfile.levelLabel")}
            </label>
            <select
              id="profile-level"
              value={level}
              onChange={(e) => setLevel(e.target.value as JobLevel | "")}
              className={SELECT_CLASS}
            >
              <option value="">Chọn cấp bậc...</option>
              {JOB_LEVELS.map((lvl) => (
                <option key={lvl} value={lvl}>
                  {t(`jobs.levels.${lvl}` as MessageKey)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="profile-yoe"
              className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]"
            >
              {t("candidateProfile.yearsOfExperienceLabel")}
            </label>
            <Input
              id="profile-yoe"
              type="number"
              min={0}
              max={50}
              value={yearsOfExperience}
              onChange={(e) => setYearsOfExperience(e.target.value)}
              placeholder="VD: 4"
              className="tabular-nums"
            />
          </div>

          <div>
            <label
              htmlFor="profile-salary"
              className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]"
            >
              {t("candidateProfile.expectedSalaryLabel")}
            </label>
            <Input
              id="profile-salary"
              type="number"
              min={1_000_000}
              step={1_000_000}
              value={expectedSalary}
              onChange={(e) => setExpectedSalary(e.target.value)}
              placeholder="VD: 35000000"
              className="tabular-nums"
            />
          </div>

          <div>
            <label
              htmlFor="profile-city"
              className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]"
            >
              {t("candidateProfile.preferredCityLabel")}
            </label>
            <select
              id="profile-city"
              value={preferredCitySlug}
              onChange={(e) => setPreferredCitySlug(e.target.value)}
              className={SELECT_CLASS}
            >
              <option value="">Chọn thành phố...</option>
              {VN_LOCATIONS.map((loc) => (
                <option key={loc.slug} value={loc.slug}>
                  {loc.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="profile-working-form"
              className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]"
            >
              {t("candidateProfile.preferredWorkingFormLabel")}
            </label>
            <select
              id="profile-working-form"
              value={preferredWorkingForm}
              onChange={(e) => setPreferredWorkingForm(e.target.value as WorkingForm | "")}
              className={SELECT_CLASS}
            >
              <option value="">Chọn hình thức làm việc...</option>
              {WORKING_FORMS.map((wf) => (
                <option key={wf} value={wf}>
                  {t(`jobs.workingForms.${wf}` as MessageKey)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="profile-notice"
              className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]"
            >
              {t("candidateProfile.noticePeriodLabel")}
            </label>
            <Input
              id="profile-notice"
              value={noticePeriod}
              onChange={(e) => setNoticePeriod(e.target.value)}
              placeholder="VD: Có thể nhận việc sau 30 ngày"
              maxLength={80}
            />
          </div>

          <div>
            <label
              htmlFor="profile-phone"
              className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]"
            >
              Số điện thoại liên hệ (ẩn khỏi Talent Pool)
            </label>
            <Input
              id="profile-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="VD: 0901234567"
              maxLength={30}
              className="tabular-nums"
            />
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="profile-bio"
              className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]"
            >
              {t("candidateProfile.bioLabel")}
            </label>
            <textarea
              id="profile-bio"
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Tóm tắt thế mạnh kỹ thuật, kiến trúc hệ thống đã làm và mục tiêu nghề nghiệp..."
              maxLength={2000}
              className={TEXTAREA_CLASS}
            />
          </div>
        </CardContent>
      </Card>

      {/* Technical Links */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("candidateProfile.linksSection")}</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <div>
            <label
              htmlFor="profile-github"
              className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]"
            >
              GitHub URL
            </label>
            <Input
              id="profile-github"
              type="url"
              value={githubUrl}
              onChange={(e) => setGithubUrl(e.target.value)}
              placeholder="https://github.com/username"
            />
          </div>
          <div>
            <label
              htmlFor="profile-linkedin"
              className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]"
            >
              LinkedIn URL
            </label>
            <Input
              id="profile-linkedin"
              type="url"
              value={linkedinUrl}
              onChange={(e) => setLinkedinUrl(e.target.value)}
              placeholder="https://linkedin.com/in/username"
            />
          </div>
          <div>
            <label
              htmlFor="profile-portfolio"
              className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]"
            >
              Portfolio / Blog URL
            </label>
            <Input
              id="profile-portfolio"
              type="url"
              value={portfolioUrl}
              onChange={(e) => setPortfolioUrl(e.target.value)}
              placeholder="https://portfolio.dev"
            />
          </div>
        </CardContent>
      </Card>

      {/* Skills Editor */}
      <Card>
        <CardHeader>
          <CardTitle>{t("candidateProfile.skillsSection")}</CardTitle>
          <CardDescription>
            Chọn kỹ năng từ danh mục chuẩn hoặc nhập kỹ năng riêng (tối đa{" "}
            <span className="tabular-nums">40</span> kỹ năng).
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_140px_auto]">
            <div>
              <label htmlFor="skill-search-input" className="sr-only">
                Tìm hoặc nhập kỹ năng
              </label>
              <Input
                id="skill-search-input"
                value={skillQuery}
                onChange={(e) => setSkillQuery(e.target.value)}
                placeholder="Tìm kỹ năng (TypeScript, Go, PostgreSQL, AWS...)"
              />
            </div>
            <div>
              <label htmlFor="skill-years-input" className="sr-only">
                Số năm kinh nghiệm kỹ năng
              </label>
              <Input
                id="skill-years-input"
                type="number"
                min={0}
                max={30}
                step={0.5}
                value={skillYearsDraft}
                onChange={(e) => setSkillYearsDraft(e.target.value)}
                placeholder="Số năm"
                className="tabular-nums"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => addSkill(skillQuery)}
              disabled={!skillQuery.trim() || skills.length >= 40}
            >
              <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>Thêm kỹ năng</span>
            </Button>
          </div>

          {filteredSkillSuggestions.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {filteredSkillSuggestions.map((opt) => (
                <button
                  key={opt.canonicalSlug}
                  type="button"
                  onClick={() => addSkill(opt.name, opt.canonicalSlug)}
                  className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:border-[var(--accent-primary)] hover:bg-[var(--accent-primary-soft)] hover:text-[var(--accent-primary)]"
                >
                  <Plus className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                  <span>{opt.name}</span>
                </button>
              ))}
            </div>
          ) : null}

          {skills.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {skills.map((item, idx) => {
                const displayName = resolveSkillDisplayName(item, skillNameBySlug);
                return (
                  <span
                    key={`${item.slug ?? item.name ?? idx}-${idx}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] py-0.5 pl-3 pr-1 text-sm font-medium text-[var(--text-primary)]"
                  >
                    <span>{displayName}</span>
                    {typeof item.years === "number" ? (
                      <span className="text-xs text-[var(--text-muted)] tabular-nums">
                        ({item.years} năm)
                      </span>
                    ) : null}
                    <button
                      type="button"
                      aria-label={`Xóa kỹ năng ${displayName}`}
                      onClick={() => removeSkill(idx)}
                      className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--status-danger-soft)] hover:text-[var(--status-danger)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </span>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-[var(--text-muted)]">
              Chưa có kỹ năng nào được thêm. Thêm ít nhất 1 kỹ năng để tăng{" "}
              <span className="tabular-nums">+20%</span> độ hoàn thiện hồ sơ.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Work Experience Editor */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Briefcase className="h-4 w-4 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("candidateProfile.experienceSection")}</span>
            </CardTitle>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              setWorkExperience((prev) => [
                ...prev,
                { company: "", role: "", period: "", summary: "" },
              ])
            }
            disabled={workExperience.length >= 20}
          >
            <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>Thêm kinh nghiệm</span>
          </Button>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {workExperience.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">Chưa có mục kinh nghiệm làm việc.</p>
          ) : (
            workExperience.map((item, idx) => (
              <div
                key={idx}
                className="flex flex-col gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-4"
              >
                <div className="grid gap-3 sm:grid-cols-3">
                  <Input
                    aria-label={`Công ty #${idx + 1}`}
                    value={item.company}
                    onChange={(e) =>
                      setWorkExperience((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, company: e.target.value } : row))
                      )
                    }
                    placeholder="Tên công ty *"
                  />
                  <Input
                    aria-label={`Vai trò #${idx + 1}`}
                    value={item.role ?? item.title ?? ""}
                    onChange={(e) =>
                      setWorkExperience((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, role: e.target.value } : row))
                      )
                    }
                    placeholder="Chức danh / Vai trò"
                  />
                  <Input
                    aria-label={`Thời gian #${idx + 1}`}
                    value={item.period ?? ""}
                    onChange={(e) =>
                      setWorkExperience((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, period: e.target.value } : row))
                      )
                    }
                    placeholder="VD: 03/2023 – Hiện tại"
                  />
                </div>
                <textarea
                  aria-label={`Mô tả công việc #${idx + 1}`}
                  value={item.summary ?? ""}
                  onChange={(e) =>
                    setWorkExperience((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, summary: e.target.value } : row))
                    )
                  }
                  placeholder="Kết quả nổi bật, kiến trúc hệ thống, hiệu năng đã tối ưu..."
                  className={TEXTAREA_CLASS}
                />
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() =>
                      setWorkExperience((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)] hover:text-[var(--status-danger-text)]"
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    <span>Xóa mục</span>
                  </Button>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Projects Editor */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2">
            <FolderGit2 className="h-4 w-4 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("candidateProfile.projectsSection")}</span>
          </CardTitle>
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              setProjects((prev) => [
                ...prev,
                { name: "", role: "", techStack: "", summary: "", url: null },
              ])
            }
            disabled={projects.length >= 20}
          >
            <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>Thêm dự án</span>
          </Button>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {projects.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">Chưa có dự án nổi bật.</p>
          ) : (
            projects.map((item, idx) => (
              <div
                key={idx}
                className="flex flex-col gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-4"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    aria-label={`Tên dự án #${idx + 1}`}
                    value={item.name}
                    onChange={(e) =>
                      setProjects((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row))
                      )
                    }
                    placeholder="Tên dự án *"
                  />
                  <Input
                    aria-label={`Vai trò dự án #${idx + 1}`}
                    value={item.role ?? ""}
                    onChange={(e) =>
                      setProjects((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, role: e.target.value } : row))
                      )
                    }
                    placeholder="Vai trò (VD: Tech Lead / Backend)"
                  />
                  <Input
                    aria-label={`Công nghệ dự án #${idx + 1}`}
                    value={item.techStack ?? ""}
                    onChange={(e) =>
                      setProjects((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, techStack: e.target.value } : row
                        )
                      )
                    }
                    placeholder="Công nghệ (Next.js, PostgreSQL, Redis...)"
                  />
                  <Input
                    aria-label={`Liên kết dự án #${idx + 1}`}
                    type="url"
                    value={item.url ?? ""}
                    onChange={(e) =>
                      setProjects((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, url: e.target.value || null } : row
                        )
                      )
                    }
                    placeholder="https://github.com/..."
                  />
                </div>
                <textarea
                  aria-label={`Mô tả dự án #${idx + 1}`}
                  value={item.summary ?? ""}
                  onChange={(e) =>
                    setProjects((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, summary: e.target.value } : row))
                    )
                  }
                  placeholder="Bài toán, quy mô và kết quả đạt được..."
                  className={TEXTAREA_CLASS}
                />
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setProjects((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)] hover:text-[var(--status-danger-text)]"
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    <span>Xóa dự án</span>
                  </Button>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Education, Certificates, Languages */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <GraduationCap className="h-4 w-4 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("candidateProfile.educationSection")}</span>
            </CardTitle>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Thêm học vấn"
              onClick={() =>
                setEducation((prev) => [...prev, { school: "", degree: "", period: "" }])
              }
              disabled={education.length >= 10}
            >
              <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </Button>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {education.length === 0 ? (
              <p className="text-sm text-[var(--text-muted)]">Chưa có thông tin học vấn.</p>
            ) : (
              education.map((item, idx) => (
                <div
                  key={idx}
                  className="flex flex-col gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3"
                >
                  <Input
                    aria-label={`Trường học #${idx + 1}`}
                    value={item.school}
                    onChange={(e) =>
                      setEducation((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, school: e.target.value } : row))
                      )
                    }
                    placeholder="Tên trường *"
                  />
                  <Input
                    aria-label={`Bằng cấp #${idx + 1}`}
                    value={item.degree ?? ""}
                    onChange={(e) =>
                      setEducation((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, degree: e.target.value } : row))
                      )
                    }
                    placeholder="Chuyên ngành / Bằng cấp"
                  />
                  <div className="flex items-center gap-2">
                    <Input
                      aria-label={`Niên khóa #${idx + 1}`}
                      value={item.period ?? ""}
                      onChange={(e) =>
                        setEducation((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, period: e.target.value } : row
                          )
                        )
                      }
                      placeholder="VD: 2019 – 2023"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Xóa học vấn #${idx + 1}`}
                      onClick={() => setEducation((prev) => prev.filter((_, i) => i !== idx))}
                      className="shrink-0 text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)]"
                    >
                      <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Award className="h-4 w-4 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("candidateProfile.certificatesSection")}</span>
            </CardTitle>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Thêm chứng chỉ"
              onClick={() =>
                setCertificates((prev) => [...prev, { name: "", issuer: "", year: null }])
              }
              disabled={certificates.length >= 20}
            >
              <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </Button>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {certificates.length === 0 ? (
              <p className="text-sm text-[var(--text-muted)]">Chưa có chứng chỉ.</p>
            ) : (
              certificates.map((item, idx) => (
                <div
                  key={idx}
                  className="flex flex-col gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3"
                >
                  <Input
                    aria-label={`Tên chứng chỉ #${idx + 1}`}
                    value={item.name}
                    onChange={(e) =>
                      setCertificates((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row))
                      )
                    }
                    placeholder="Tên chứng chỉ *"
                  />
                  <div className="flex items-center gap-2">
                    <Input
                      aria-label={`Tổ chức cấp #${idx + 1}`}
                      value={item.issuer ?? ""}
                      onChange={(e) =>
                        setCertificates((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, issuer: e.target.value } : row
                          )
                        )
                      }
                      placeholder="Đơn vị cấp (AWS, GCP...)"
                    />
                    <Input
                      aria-label={`Năm cấp #${idx + 1}`}
                      type="number"
                      min={1970}
                      max={2040}
                      value={item.year ?? ""}
                      onChange={(e) =>
                        setCertificates((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, year: parseOptionalInt(e.target.value) } : row
                          )
                        )
                      }
                      placeholder="Năm"
                      className="w-24 tabular-nums"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Xóa chứng chỉ #${idx + 1}`}
                      onClick={() => setCertificates((prev) => prev.filter((_, i) => i !== idx))}
                      className="shrink-0 text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)]"
                    >
                      <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Languages className="h-4 w-4 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("candidateProfile.languagesSection")}</span>
            </CardTitle>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Thêm ngoại ngữ"
              onClick={() =>
                setLanguages((prev) => [...prev, { language: "", proficiency: "" }])
              }
              disabled={languages.length >= 10}
            >
              <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </Button>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {languages.length === 0 ? (
              <p className="text-sm text-[var(--text-muted)]">Chưa có ngoại ngữ.</p>
            ) : (
              languages.map((item, idx) => (
                <div
                  key={idx}
                  className="flex items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3"
                >
                  <Input
                    aria-label={`Ngoại ngữ #${idx + 1}`}
                    value={item.language}
                    onChange={(e) =>
                      setLanguages((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, language: e.target.value } : row
                        )
                      )
                    }
                    placeholder="Tiếng Anh *"
                  />
                  <Input
                    aria-label={`Trình độ #${idx + 1}`}
                    value={item.proficiency ?? ""}
                    onChange={(e) =>
                      setLanguages((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, proficiency: e.target.value } : row
                        )
                      )
                    }
                    placeholder="IELTS 7.0"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Xóa ngoại ngữ #${idx + 1}`}
                    onClick={() => setLanguages((prev) => prev.filter((_, i) => i !== idx))}
                    className="shrink-0 text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)]"
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </Button>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Sticky Bottom Actions */}
      <div className="sticky bottom-0 z-20 flex flex-col gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]/95 p-4 shadow-[0_-4px_16px_rgba(9,9,11,0.06)] backdrop-blur-md sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
          <span>
            Kho CV hiện có{" "}
            <span className="font-semibold text-[var(--text-primary)] tabular-nums">
              {cvCount}/{MAX_CV_COUNT_PER_CANDIDATE}
            </span>{" "}
            tệp PDF. Thay đổi chưa lưu sẽ tự động được lưu trước khi xuất CV PDF.
          </span>
          {isDirty ? (
            <Badge variant="warning" className="text-[11px]" data-testid="profile-unsaved-badge">
              Có thay đổi chưa lưu
            </Badge>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/candidate/cvs/builder"
            data-testid="open-cv-builder-studio-link"
            className={buttonVariants({ variant: "outline", size: "default" })}
          >
            <FileText className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("cvBuilder.openStudioAction")}</span>
          </Link>

          <Button
            type="button"
            variant="outline"
            onClick={handleGeneratePdf}
            disabled={isGeneratingPdf || isSaving || cvCount >= MAX_CV_COUNT_PER_CANDIDATE}
          >
            {isGeneratingPdf ? (
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <FileDown className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>{t("candidateProfile.generatePdfButton")}</span>
          </Button>

          <Button type="submit" disabled={isSaving || isGeneratingPdf}>
            {isSaving ? (
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Save className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>{t("common.save")}</span>
          </Button>
        </div>
      </div>
    </form>

    <CvAutofillDialog
      open={autofillOpen}
      onOpenChange={setAutofillOpen}
      availableCvs={availableCvs}
      hasAiConsent={hasAiConsent}
      onConsentGranted={() => setHasAiConsent(true)}
      onApplyDraft={handleApplyAutofillDraft}
    />

    <GithubSyncDialog
      open={githubSyncOpen}
      onOpenChange={setGithubSyncOpen}
      initialGithubUrl={githubUrl}
      currentBio={bio}
      onApplySelection={handleApplyGithubSelection}
    />
    </>
  );
}
