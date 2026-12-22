import {
  normalizeTextForSkillMatching,
  textMatchesSkill,
  type JobMatchSkill,
} from "@/features/ai/skill-matcher";
import type {
  CandidateCertificateItem,
  CandidateEducationItem,
  CandidateLanguageItem,
  CandidateProjectItem,
  CandidateSkillItem,
  CandidateWorkExperienceItem,
} from "@/features/candidate/profile/schemas";
import type { CandidateProfileData } from "@/features/candidate/profile/service";
import { DEFAULT_CV_TEMPLATE_ID, type CvTemplateId } from "@/lib/constants";
import { formatCityLabel } from "@/lib/locations";
import { toSafeHttpUrl } from "@/lib/safe-url";
import type {
  AtsCheckItem,
  AtsPageFitStatus,
  AtsReadabilityReport,
  CvBuilderDraft,
  CvBuilderEducationItem,
  CvBuilderExportDraft,
  CvBuilderPdfInput,
  CvBuilderPdfProject,
  CvBuilderProjectItem,
  CvBuilderSkillItem,
  CvBuilderTextItem,
  CvBuilderWorkItem,
  CvDocumentModel,
  CvTemplateMetadata,
  TailorJobContext,
} from "./builder-types";

export const CV_TEMPLATE_CATALOG: readonly CvTemplateMetadata[] = [
  {
    id: "classic_jake",
    nameKey: "cvBuilder.templates.classic_jake.name",
    subtitleKey: "cvBuilder.templates.classic_jake.subtitle",
    bestForKey: "cvBuilder.templates.classic_jake.bestFor",
    linesPerPage: 52,
    accentHex: "#18181b",
  },
  {
    id: "modern_tech",
    nameKey: "cvBuilder.templates.modern_tech.name",
    subtitleKey: "cvBuilder.templates.modern_tech.subtitle",
    bestForKey: "cvBuilder.templates.modern_tech.bestFor",
    linesPerPage: 48,
    accentHex: "#059669",
  },
  {
    id: "compact_senior",
    nameKey: "cvBuilder.templates.compact_senior.name",
    subtitleKey: "cvBuilder.templates.compact_senior.subtitle",
    bestForKey: "cvBuilder.templates.compact_senior.bestFor",
    linesPerPage: 60,
    accentHex: "#0284c7",
  },
] as const;

const TEMPLATE_BY_ID: ReadonlyMap<CvTemplateId, CvTemplateMetadata> = new Map(
  CV_TEMPLATE_CATALOG.map((template) => [template.id, template])
);

const TEMPLATE_CHARS_PER_LINE: Readonly<Record<CvTemplateId, number>> = {
  classic_jake: 86,
  modern_tech: 82,
  compact_senior: 96,
};

// Strips ASCII control characters while preserving newline (\n) and tab (\t).
const CONTROL_CHARS_KEEP_NEWLINE_REGEX = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

// Detects measurable engineering impact (percentages, latency, multipliers, scale, throughput).
const QUANTIFIED_IMPACT_REGEX =
  /(?:(?<![a-z0-9])\d+(?:[.,]\d+)?\s*(?:%|ms|x|gb|mb|tb|kb|req\/s|rps|qps|tps|users?|người dùng|triệu|tỷ|nghìn|giây|phút|giờ|k\+|m\+|k|m|s|api|apis|service|services|endpoint|endpoints|khách hàng|nhân sự)(?![a-z0-9])|(?:giảm|tăng|đạt|tối ưu|phục vụ|xử lý)\s+(?:hơn\s+|trên\s+|tới\s+)?\d+(?:[.,]\d+)?)/i;

export function getCvTemplateMetadata(templateId: CvTemplateId): CvTemplateMetadata {
  return TEMPLATE_BY_ID.get(templateId) ?? CV_TEMPLATE_CATALOG[1]!;
}

function sanitizeSingleLine(raw: string | null | undefined, maxLength?: number): string {
  if (!raw) {
    return "";
  }
  const cleaned = raw
    .replace(/\r\n?/g, " ")
    .replace(CONTROL_CHARS_KEEP_NEWLINE_REGEX, "")
    .replace(/[\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (maxLength !== undefined && cleaned.length > maxLength) {
    return cleaned.slice(0, maxLength).trimEnd();
  }
  return cleaned;
}

function sanitizeOptionalSingleLine(
  raw: string | null | undefined,
  maxLength?: number
): string | null {
  const cleaned = sanitizeSingleLine(raw, maxLength);
  return cleaned.length > 0 ? cleaned : null;
}

function sanitizeMultiline(raw: string | null | undefined, maxLength?: number): string | null {
  if (!raw) {
    return null;
  }
  const cleaned = raw
    .replace(/\r\n?/g, "\n")
    .replace(CONTROL_CHARS_KEEP_NEWLINE_REGEX, "")
    .replace(/\t+/g, " ")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .trim();
  if (cleaned.length === 0) {
    return null;
  }
  if (maxLength !== undefined && cleaned.length > maxLength) {
    return cleaned.slice(0, maxLength).trimEnd();
  }
  return cleaned;
}

function formatDefaultDateTag(date = new Date()): string {
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const yyyy = date.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function suggestTailoredCvLabel(
  jobTitle?: string | null,
  companyName?: string | null,
  dateTag?: string
): string {
  const cleanTitle = sanitizeSingleLine(jobTitle);
  const cleanCompany = sanitizeSingleLine(companyName);

  const rawLabel = cleanTitle
    ? cleanCompany
      ? `CV ${cleanTitle} — ${cleanCompany}`
      : `CV ${cleanTitle}`
    : `CV Hồ sơ IT (${sanitizeSingleLine(dateTag) || formatDefaultDateTag()})`;

  if (rawLabel.length <= 120) {
    return rawLabel;
  }
  return `${rawLabel.slice(0, 119).trimEnd()}…`;
}

export function buildSafeExportFilename(label: string): string {
  const normalized = label
    .normalize("NFKC")
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/^cv-+/, "");

  const truncated = normalized.slice(0, 80).replace(/-+$/g, "");
  const slug = truncated.length > 0 ? truncated : "ho-so-it";
  return `cv-${slug}.pdf`;
}

export function reorderSkillsForJobMatch(
  skills: readonly CvBuilderSkillItem[],
  jobSkills: readonly JobMatchSkill[]
): CvBuilderSkillItem[] {
  if (skills.length === 0 || jobSkills.length === 0) {
    return skills.map((item) => ({ ...item }));
  }

  const mustHaveJobSkills = jobSkills.filter((js) => js.requirementType === "must_have");
  const niceToHaveJobSkills = jobSkills.filter((js) => js.requirementType !== "must_have");

  const matchedMust: CvBuilderSkillItem[] = [];
  const matchedNice: CvBuilderSkillItem[] = [];
  const remaining: CvBuilderSkillItem[] = [];

  for (const skill of skills) {
    const rawText = skill.label;
    const normalizedText = normalizeTextForSkillMatching(rawText);

    const hitsMust = mustHaveJobSkills.some((js) => textMatchesSkill(rawText, normalizedText, js));
    if (hitsMust) {
      matchedMust.push({ ...skill, included: true });
      continue;
    }

    const hitsNice = niceToHaveJobSkills.some((js) =>
      textMatchesSkill(rawText, normalizedText, js)
    );
    if (hitsNice) {
      matchedNice.push({ ...skill, included: true });
      continue;
    }

    remaining.push({ ...skill });
  }

  return [...matchedMust, ...matchedNice, ...remaining];
}

function mapProfileSkills(
  items: readonly CandidateSkillItem[],
  resolvedSkillNames?: Readonly<Record<string, string>>
): CvBuilderSkillItem[] {
  const mapped: CvBuilderSkillItem[] = [];
  for (const item of items) {
    if (mapped.length >= 40) {
      break;
    }
    const slug = item.slug?.trim().toLowerCase();
    const rawName = item.name?.trim() || (slug ? (resolvedSkillNames?.[slug] ?? slug) : "");
    const label = sanitizeSingleLine(rawName, 80);
    if (!label) {
      continue;
    }
    const years =
      typeof item.years === "number" && Number.isFinite(item.years)
        ? Math.min(50, Math.max(0, item.years))
        : null;
    mapped.push({
      id: `skill-${mapped.length}`,
      label,
      years,
      included: true,
    });
  }
  return mapped;
}

function mapProfileWorkExperience(
  items: readonly CandidateWorkExperienceItem[]
): CvBuilderWorkItem[] {
  const mapped: CvBuilderWorkItem[] = [];
  for (const item of items) {
    if (mapped.length >= 20) {
      break;
    }
    const company = sanitizeSingleLine(item.company, 140);
    if (!company) {
      continue;
    }
    const role =
      sanitizeSingleLine(item.role, 140) ||
      sanitizeSingleLine(item.title, 140) ||
      "Software Engineer";

    const fromClean = sanitizeSingleLine(item.from);
    const toClean = sanitizeSingleLine(item.to);
    const periodFromLegacy = fromClean
      ? `${fromClean} – ${toClean.toLowerCase() === "present" || !toClean ? "Hiện tại" : toClean}`
      : null;
    const period = sanitizeOptionalSingleLine(item.period ?? periodFromLegacy, 80);

    const summaryParts: string[] = [];
    const seenSummaryLines = new Set<string>();
    const normalizeSummaryLineKey = (line: string) =>
      line
        .replace(/^[•\-*]\s*/, "")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();

    const baseSummary = sanitizeMultiline(item.summary);
    if (baseSummary) {
      summaryParts.push(baseSummary);
      for (const line of baseSummary.split("\n")) {
        const key = normalizeSummaryLineKey(line);
        if (key) {
          seenSummaryLines.add(key);
        }
      }
    }
    if (Array.isArray(item.highlights) && item.highlights.length > 0) {
      for (const highlight of item.highlights) {
        const cleanHighlight = sanitizeSingleLine(highlight);
        if (!cleanHighlight) {
          continue;
        }
        const key = normalizeSummaryLineKey(cleanHighlight);
        if (key && seenSummaryLines.has(key)) {
          continue;
        }
        if (key) {
          seenSummaryLines.add(key);
        }
        summaryParts.push(`• ${cleanHighlight}`);
      }
    }

    mapped.push({
      id: `work-${mapped.length}`,
      company,
      role,
      period,
      summary: sanitizeMultiline(summaryParts.join("\n"), 1200),
      included: true,
    });
  }
  return mapped;
}

function mapProfileProjects(items: readonly CandidateProjectItem[]): CvBuilderProjectItem[] {
  const mapped: CvBuilderProjectItem[] = [];
  for (const item of items) {
    if (mapped.length >= 20) {
      break;
    }
    const name = sanitizeSingleLine(item.name, 140);
    if (!name) {
      continue;
    }
    mapped.push({
      id: `project-${mapped.length}`,
      name,
      role: sanitizeOptionalSingleLine(item.role, 100),
      techStack: sanitizeOptionalSingleLine(item.techStack, 300),
      summary: sanitizeMultiline(item.summary, 1200),
      url: toSafeHttpUrl(item.url),
      included: true,
    });
  }
  return mapped;
}

function mapProfileEducation(items: readonly CandidateEducationItem[]): CvBuilderEducationItem[] {
  const mapped: CvBuilderEducationItem[] = [];
  for (const item of items) {
    if (mapped.length >= 10) {
      break;
    }
    const school = sanitizeSingleLine(item.school, 160);
    if (!school) {
      continue;
    }
    const fallbackPeriod =
      typeof item.graduationYear === "number" ? `Tốt nghiệp ${item.graduationYear}` : null;
    mapped.push({
      id: `edu-${mapped.length}`,
      school,
      degree: sanitizeOptionalSingleLine(item.degree, 160),
      period: sanitizeOptionalSingleLine(item.period ?? fallbackPeriod, 80),
      included: true,
    });
  }
  return mapped;
}

function mapProfileCertificates(items: readonly CandidateCertificateItem[]): CvBuilderTextItem[] {
  const mapped: CvBuilderTextItem[] = [];
  for (const cert of items) {
    if (mapped.length >= 20) {
      break;
    }
    const name = sanitizeSingleLine(cert.name);
    if (!name) {
      continue;
    }
    const extras = [sanitizeSingleLine(cert.issuer), cert.year ? String(cert.year) : ""].filter(
      Boolean
    );
    const formatted = extras.length > 0 ? `${name} (${extras.join(" · ")})` : name;
    mapped.push({
      id: `cert-${mapped.length}`,
      text: sanitizeSingleLine(formatted, 200),
      included: true,
    });
  }
  return mapped;
}

function mapProfileLanguages(items: readonly CandidateLanguageItem[]): CvBuilderTextItem[] {
  const mapped: CvBuilderTextItem[] = [];
  for (const lang of items) {
    if (mapped.length >= 10) {
      break;
    }
    const language = sanitizeSingleLine(lang.language);
    if (!language) {
      continue;
    }
    const proficiency = sanitizeSingleLine(lang.proficiency);
    const formatted = proficiency ? `${language} (${proficiency})` : language;
    mapped.push({
      id: `lang-${mapped.length}`,
      text: sanitizeSingleLine(formatted, 200),
      included: true,
    });
  }
  return mapped;
}

export interface CreateInitialDraftParams {
  user: {
    name: string;
    email: string;
    phone: string | null;
  };
  profile: CandidateProfileData;
  resolvedSkillNames?: Readonly<Record<string, string>>;
  targetJob?: TailorJobContext | null;
  templateId?: CvTemplateId;
  dateTag?: string;
}

export function createInitialDraftFromProfile(params: CreateInitialDraftParams): CvBuilderDraft {
  const baseSkills = mapProfileSkills(params.profile.skills, params.resolvedSkillNames);
  const skills =
    params.targetJob && params.targetJob.skills.length > 0
      ? reorderSkillsForJobMatch(baseSkills, params.targetJob.skills)
      : baseSkills;

  const location = params.profile.preferredCitySlug
    ? sanitizeOptionalSingleLine(formatCityLabel(params.profile.preferredCitySlug), 100)
    : null;

  return {
    templateId: params.templateId ?? DEFAULT_CV_TEMPLATE_ID,
    label: suggestTailoredCvLabel(
      params.targetJob?.title,
      params.targetJob?.organizationName,
      params.dateTag
    ),
    setAsDefault: false,
    sections: {
      summary: true,
      skills: true,
      workExperience: true,
      projects: true,
      education: true,
      certificates: true,
      languages: true,
    },
    contact: {
      fullName: sanitizeSingleLine(params.user.name, 120) || "Ứng viên IT",
      headline: sanitizeOptionalSingleLine(params.profile.headline, 180),
      email: sanitizeOptionalSingleLine(params.user.email, 160),
      phone: sanitizeOptionalSingleLine(params.user.phone, 30),
      location,
      githubUrl: toSafeHttpUrl(params.profile.githubUrl),
      linkedinUrl: toSafeHttpUrl(params.profile.linkedinUrl),
      portfolioUrl: toSafeHttpUrl(params.profile.portfolioUrl),
    },
    summary: sanitizeMultiline(params.profile.bio, 2000),
    skills,
    workExperience: mapProfileWorkExperience(params.profile.workExperience),
    projects: mapProfileProjects(params.profile.projects),
    education: mapProfileEducation(params.profile.education),
    certificates: mapProfileCertificates(params.profile.certificates),
    languages: mapProfileLanguages(params.profile.languages),
  };
}

export function buildCvDocumentModel(
  draft: CvBuilderDraft | CvBuilderExportDraft
): CvDocumentModel {
  const fullName = sanitizeSingleLine(draft.contact.fullName, 120) || "Ứng viên IT";
  const headline = sanitizeOptionalSingleLine(draft.contact.headline, 180);
  const email = sanitizeOptionalSingleLine(draft.contact.email, 160);
  const phone = sanitizeOptionalSingleLine(draft.contact.phone, 30);
  const location = sanitizeOptionalSingleLine(draft.contact.location, 100);
  const githubUrl = toSafeHttpUrl(draft.contact.githubUrl);
  const linkedinUrl = toSafeHttpUrl(draft.contact.linkedinUrl);
  const portfolioUrl = toSafeHttpUrl(draft.contact.portfolioUrl);

  const summary = draft.sections.summary ? sanitizeMultiline(draft.summary, 2000) : null;

  const skills: string[] = [];
  if (draft.sections.skills) {
    for (const item of draft.skills) {
      if (!item.included) {
        continue;
      }
      const label = sanitizeSingleLine(item.label, 80);
      if (!label) {
        continue;
      }
      const formatted =
        typeof item.years === "number" && Number.isFinite(item.years) && item.years > 0
          ? `${label} (${item.years} năm)`
          : label;
      skills.push(formatted);
    }
  }

  const workExperience = draft.sections.workExperience
    ? draft.workExperience
        .filter((item) => item.included)
        .map((item) => ({
          company: sanitizeSingleLine(item.company, 140),
          role: sanitizeSingleLine(item.role, 140),
          period: sanitizeOptionalSingleLine(item.period, 80),
          summary: sanitizeMultiline(item.summary, 1200),
        }))
        .filter((item) => item.company.length > 0 && item.role.length > 0)
    : [];

  const projects: CvBuilderPdfProject[] = draft.sections.projects
    ? draft.projects
        .filter((item) => item.included)
        .map((item) => ({
          name: sanitizeSingleLine(item.name, 140),
          role: sanitizeOptionalSingleLine(item.role, 100),
          techStack: sanitizeOptionalSingleLine(item.techStack, 300),
          summary: sanitizeMultiline(item.summary, 1200),
          url: toSafeHttpUrl(item.url),
        }))
        .filter((item) => item.name.length > 0)
    : [];

  const education = draft.sections.education
    ? draft.education
        .filter((item) => item.included)
        .map((item) => ({
          school: sanitizeSingleLine(item.school, 160),
          degree: sanitizeOptionalSingleLine(item.degree, 160),
          period: sanitizeOptionalSingleLine(item.period, 80),
        }))
        .filter((item) => item.school.length > 0)
    : [];

  const certificates = draft.sections.certificates
    ? draft.certificates
        .filter((item) => item.included)
        .map((item) => sanitizeSingleLine(item.text, 200))
        .filter((text) => text.length > 0)
    : [];

  const languages = draft.sections.languages
    ? draft.languages
        .filter((item) => item.included)
        .map((item) => sanitizeSingleLine(item.text, 200))
        .filter((text) => text.length > 0)
    : [];

  const pdfInput: CvBuilderPdfInput = {
    fullName,
    headline,
    email,
    phone,
    location,
    githubUrl,
    linkedinUrl,
    portfolioUrl,
    summary,
    skills,
    workExperience,
    projects,
    education,
    certificates,
    languages,
  };

  const matchParts: string[] = [];
  if (headline) {
    matchParts.push(headline);
  }
  if (summary) {
    matchParts.push(summary);
  }
  if (skills.length > 0) {
    matchParts.push(skills.join(", "));
  }
  for (const work of workExperience) {
    matchParts.push(`${work.role} ${work.company}`);
    if (work.summary) {
      matchParts.push(work.summary);
    }
  }
  for (const project of projects) {
    const projectHeader = [project.name, project.role, project.techStack]
      .filter(Boolean)
      .join(" ");
    matchParts.push(projectHeader);
    if (project.summary) {
      matchParts.push(project.summary);
    }
  }
  for (const edu of education) {
    matchParts.push([edu.school, edu.degree].filter(Boolean).join(" "));
  }
  if (certificates.length > 0) {
    matchParts.push(certificates.join("\n"));
  }
  if (languages.length > 0) {
    matchParts.push(languages.join("\n"));
  }

  return {
    templateId: draft.templateId,
    label: sanitizeSingleLine(draft.label, 120) || suggestTailoredCvLabel(),
    sections: { ...draft.sections },
    pdfInput,
    plainTextForMatching: matchParts.join("\n").trim(),
    visibleCounts: {
      skills: skills.length,
      workExperience: workExperience.length,
      projects: projects.length,
      education: education.length,
      certificates: certificates.length,
      languages: languages.length,
    },
  };
}

function estimateWrappedLines(text: string | null | undefined, charsPerLine: number): number {
  if (!text) {
    return 0;
  }
  let lines = 0;
  for (const rawLine of text.split("\n")) {
    const trimmed = rawLine.trim();
    if (trimmed.length === 0) {
      lines += 0.5;
      continue;
    }
    lines += Math.max(1, Math.ceil(trimmed.length / charsPerLine));
  }
  return lines;
}

function estimateDocumentLines(model: CvDocumentModel): number {
  const { pdfInput, templateId } = model;
  const charsPerLine = TEMPLATE_CHARS_PER_LINE[templateId] ?? 82;

  let lines = 2; // Candidate full name
  if (pdfInput.headline) {
    lines += 1;
  }
  if (pdfInput.email || pdfInput.phone || pdfInput.location) {
    lines += 1;
  }
  if (pdfInput.githubUrl || pdfInput.linkedinUrl || pdfInput.portfolioUrl) {
    lines += 1;
  }

  if (pdfInput.summary) {
    lines += 2 + estimateWrappedLines(pdfInput.summary, charsPerLine);
  }

  if (pdfInput.skills && pdfInput.skills.length > 0) {
    lines += 2 + estimateWrappedLines(pdfInput.skills.join(", "), charsPerLine);
  }

  if (pdfInput.workExperience && pdfInput.workExperience.length > 0) {
    lines += 2;
    for (const work of pdfInput.workExperience) {
      lines += 1.5 + estimateWrappedLines(work.summary, charsPerLine);
    }
  }

  if (pdfInput.projects && pdfInput.projects.length > 0) {
    lines += 2;
    for (const proj of pdfInput.projects) {
      lines += 1.5;
      if (proj.techStack) {
        lines += estimateWrappedLines(`Công nghệ: ${proj.techStack}`, charsPerLine);
      }
      if (proj.url) {
        lines += 1;
      }
      lines += estimateWrappedLines(proj.summary, charsPerLine);
    }
  }

  if (pdfInput.education && pdfInput.education.length > 0) {
    lines += 2 + pdfInput.education.length * 1.25;
  }

  if (pdfInput.certificates && pdfInput.certificates.length > 0) {
    lines += 2 + pdfInput.certificates.length * 1.15;
  }

  if (pdfInput.languages && pdfInput.languages.length > 0) {
    lines += 2 + estimateWrappedLines(pdfInput.languages.join(" · "), charsPerLine);
  }

  return Math.ceil(lines);
}

export function evaluateAtsReadability(model: CvDocumentModel): AtsReadabilityReport {
  const template = getCvTemplateMetadata(model.templateId);
  const { pdfInput } = model;

  const estimatedLines = estimateDocumentLines(model);
  const fillPercent = Math.max(0, Math.round((estimatedLines / template.linesPerPage) * 100));

  let estimatedPages: 1 | 2 | 3 = 1;
  if (estimatedLines > template.linesPerPage * 2) {
    estimatedPages = 3;
  } else if (estimatedLines > template.linesPerPage) {
    estimatedPages = 2;
  }

  let pageFitStatus: AtsPageFitStatus = "ideal_1_page";
  if (estimatedLines > template.linesPerPage) {
    pageFitStatus = "overflow_2_pages";
  } else if (estimatedLines >= Math.ceil(template.linesPerPage * 0.85)) {
    pageFitStatus = "tight_1_page";
  }

  const impactTexts: string[] = [];
  if (pdfInput.summary) {
    impactTexts.push(pdfInput.summary);
  }
  for (const work of pdfInput.workExperience ?? []) {
    if (work.summary) {
      impactTexts.push(work.summary);
    }
  }
  for (const proj of pdfInput.projects ?? []) {
    if (proj.summary) {
      impactTexts.push(proj.summary);
    }
  }

  const contactComplete =
    Boolean(pdfInput.fullName.trim()) &&
    Boolean(pdfInput.email?.trim()) &&
    (Boolean(pdfInput.phone?.trim()) || Boolean(pdfInput.location?.trim()));

  const hasTechLinks = Boolean(
    pdfInput.githubUrl || pdfInput.linkedinUrl || pdfInput.portfolioUrl
  );

  const hasSkillsDepth = (pdfInput.skills?.length ?? 0) >= 5;

  const hasExperienceOrProjects =
    (pdfInput.workExperience?.length ?? 0) >= 1 || (pdfInput.projects?.length ?? 0) >= 1;

  const hasQuantifiedImpact = QUANTIFIED_IMPACT_REGEX.test(impactTexts.join("\n"));

  const checks: AtsCheckItem[] = [
    {
      key: "contact_complete",
      passed: contactComplete,
      labelKey: "cvBuilder.ats.checks.contact_complete.label",
      hintKey: "cvBuilder.ats.checks.contact_complete.hint",
    },
    {
      key: "tech_links",
      passed: hasTechLinks,
      labelKey: "cvBuilder.ats.checks.tech_links.label",
      hintKey: "cvBuilder.ats.checks.tech_links.hint",
    },
    {
      key: "skills_depth",
      passed: hasSkillsDepth,
      labelKey: "cvBuilder.ats.checks.skills_depth.label",
      hintKey: "cvBuilder.ats.checks.skills_depth.hint",
    },
    {
      key: "experience_or_projects",
      passed: hasExperienceOrProjects,
      labelKey: "cvBuilder.ats.checks.experience_or_projects.label",
      hintKey: "cvBuilder.ats.checks.experience_or_projects.hint",
    },
    {
      key: "quantified_impact",
      passed: hasQuantifiedImpact,
      labelKey: "cvBuilder.ats.checks.quantified_impact.label",
      hintKey: "cvBuilder.ats.checks.quantified_impact.hint",
    },
  ];

  const passedCount = checks.filter((check) => check.passed).length;
  const totalCount = checks.length;
  const score = Math.round((passedCount / totalCount) * 100);

  return {
    templateId: model.templateId,
    linesPerPage: template.linesPerPage,
    estimatedLines,
    fillPercent,
    estimatedPages,
    pageFitStatus,
    passedCount,
    totalCount,
    score,
    checks,
  };
}
