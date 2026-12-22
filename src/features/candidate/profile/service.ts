import { eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  candidateCvs,
  candidateProfiles,
  dataConsentLogs,
  skills as skillsTable,
  users,
  type JobLevel,
  type WorkingForm,
} from "@/db/schema";
import { uploadCandidateCv, type CandidateCvItem } from "@/features/candidate/cvs/service";
import {
  computeProfileCompleteness,
  generateProfileCvSchema,
  upsertCandidateProfileSchema,
  type CandidateCertificateItem,
  type CandidateEducationItem,
  type CandidateLanguageItem,
  type CandidateProjectItem,
  type CandidateSkillItem,
  type CandidateWorkExperienceItem,
  type GenerateProfileCvInput,
  type ProfileCompletenessItem,
  type ProfileCompletenessResult,
  type UpsertCandidateProfileInput,
} from "@/features/candidate/profile/schemas";
import { extractRequestConsentMeta } from "@/lib/consent-context";
import { PDPL_POLICY_VERSION } from "@/lib/constants";
import { formatCityLabel } from "@/lib/locations";
import {
  generateCandidateProfilePdf,
  type ProfilePdfEducation,
  type ProfilePdfProject,
  type ProfilePdfWorkExperience,
} from "@/lib/pdf-generator";

export {
  computeProfileCompleteness,
  type ProfileCompletenessItem,
  type ProfileCompletenessResult,
};

export class CandidateProfileServiceError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode: number, code: string) {
    super(message);
    this.name = "CandidateProfileServiceError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface CandidateProfileData {
  userId: string;
  headline: string | null;
  level: JobLevel | null;
  yearsOfExperience: number | null;
  bio: string | null;
  githubUrl: string | null;
  linkedinUrl: string | null;
  portfolioUrl: string | null;
  openToWork: boolean;
  expectedSalaryVndGross: number | null;
  preferredCitySlug: string | null;
  preferredWorkingForm: WorkingForm | null;
  noticePeriod: string | null;
  skills: CandidateSkillItem[];
  workExperience: CandidateWorkExperienceItem[];
  projects: CandidateProjectItem[];
  education: CandidateEducationItem[];
  certificates: CandidateCertificateItem[];
  languages: CandidateLanguageItem[];
  profileCompletenessScore: number;
  updatedAt: Date | null;
}

export interface CandidateProfileView {
  user: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
    avatarUrl: string | null;
    emailVerified: boolean;
  };
  profile: CandidateProfileData;
  cvCount: number;
  completeness: ProfileCompletenessResult;
}

export interface UpsertCandidateProfileResult {
  view: CandidateProfileView;
  consentLogged: boolean;
}

function asRecordArray<T>(raw: Record<string, unknown>[] | null | undefined): T[] {
  return Array.isArray(raw) ? (raw as unknown as T[]) : [];
}

function toProfileData(
  userId: string,
  row: typeof candidateProfiles.$inferSelect | undefined,
  completenessScore: number
): CandidateProfileData {
  return {
    userId,
    headline: row?.headline ?? null,
    level: row?.level ?? null,
    yearsOfExperience: row?.yearsOfExperience ?? null,
    bio: row?.bio ?? null,
    githubUrl: row?.githubUrl ?? null,
    linkedinUrl: row?.linkedinUrl ?? null,
    portfolioUrl: row?.portfolioUrl ?? null,
    openToWork: row?.openToWork ?? false,
    expectedSalaryVndGross: row?.expectedSalaryVndGross ?? null,
    preferredCitySlug: row?.preferredCitySlug ?? null,
    preferredWorkingForm: row?.preferredWorkingForm ?? null,
    noticePeriod: row?.noticePeriod ?? null,
    skills: asRecordArray<CandidateSkillItem>(row?.skillsJson),
    workExperience: asRecordArray<CandidateWorkExperienceItem>(row?.workExperienceJson),
    projects: asRecordArray<CandidateProjectItem>(row?.projectsJson),
    education: asRecordArray<CandidateEducationItem>(row?.educationJson),
    certificates: asRecordArray<CandidateCertificateItem>(row?.certificatesJson),
    languages: asRecordArray<CandidateLanguageItem>(row?.languagesJson),
    profileCompletenessScore: completenessScore,
    updatedAt: row?.updatedAt ?? null,
  };
}

export async function getCandidateProfile(userId: string): Promise<CandidateProfileView> {
  const [userRow] = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      phone: users.phone,
      avatarUrl: users.avatarUrl,
      emailVerified: users.emailVerified,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!userRow) {
    throw new CandidateProfileServiceError("Không tìm thấy tài khoản người dùng.", 404, "USER_NOT_FOUND");
  }

  const [profileRow] = await db
    .select()
    .from(candidateProfiles)
    .where(eq(candidateProfiles.userId, userId))
    .limit(1);

  const [cvCountRow] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(candidateCvs)
    .where(eq(candidateCvs.candidateUserId, userId));

  const cvCount = cvCountRow?.total ?? 0;
  const completeness = computeProfileCompleteness(profileRow ?? null, cvCount);

  return {
    user: userRow,
    profile: toProfileData(userId, profileRow, completeness.score),
    cvCount,
    completeness,
  };
}

function pickField<T>(incoming: T | undefined, existing: T | null | undefined): T | null {
  if (incoming !== undefined) {
    return incoming;
  }
  return existing ?? null;
}

/**
 * Upserts a candidate's structured profile, recomputes deterministic completeness score,
 * and appends a PDPL `talent_pool_visibility` record to `data_consent_logs` whenever `openToWork` changes.
 */
export async function upsertCandidateProfile(
  userId: string,
  rawInput: UpsertCandidateProfileInput,
  options?: { reqHeaders?: Headers }
): Promise<UpsertCandidateProfileResult> {
  const parsed = upsertCandidateProfileSchema.safeParse(rawInput);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message ?? "Dữ liệu hồ sơ không hợp lệ.";
    throw new CandidateProfileServiceError(firstIssue, 400, "VALIDATION_ERROR");
  }

  const input = parsed.data;
  const consentMeta = extractRequestConsentMeta(options?.reqHeaders);

  const txResult = await db.transaction(async (tx) => {
    const [userRow] = await tx
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        phone: users.phone,
        avatarUrl: users.avatarUrl,
        emailVerified: users.emailVerified,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!userRow) {
      throw new CandidateProfileServiceError("Không tìm thấy tài khoản người dùng.", 404, "USER_NOT_FOUND");
    }

    const [existing] = await tx
      .select()
      .from(candidateProfiles)
      .where(eq(candidateProfiles.userId, userId))
      .limit(1);

    const [cvCountRow] = await tx
      .select({ total: sql<number>`count(*)::int` })
      .from(candidateCvs)
      .where(eq(candidateCvs.candidateUserId, userId));

    const cvCount = cvCountRow?.total ?? 0;
    const prevOpenToWork = existing?.openToWork ?? false;
    const nextOpenToWork = input.openToWork !== undefined ? input.openToWork : prevOpenToWork;

    const mergedValues = {
      headline: pickField(input.headline, existing?.headline),
      level: pickField(input.level, existing?.level),
      yearsOfExperience: pickField(input.yearsOfExperience, existing?.yearsOfExperience),
      bio: pickField(input.bio, existing?.bio),
      githubUrl: pickField(input.githubUrl, existing?.githubUrl),
      linkedinUrl: pickField(input.linkedinUrl, existing?.linkedinUrl),
      portfolioUrl: pickField(input.portfolioUrl, existing?.portfolioUrl),
      openToWork: nextOpenToWork,
      expectedSalaryVndGross: pickField(
        input.expectedSalaryVndGross,
        existing?.expectedSalaryVndGross
      ),
      preferredCitySlug: pickField(input.preferredCitySlug, existing?.preferredCitySlug),
      preferredWorkingForm: pickField(input.preferredWorkingForm, existing?.preferredWorkingForm),
      noticePeriod: pickField(input.noticePeriod, existing?.noticePeriod),
      skillsJson: pickField(
        input.skills as Record<string, unknown>[] | null | undefined,
        existing?.skillsJson
      ),
      workExperienceJson: pickField(
        input.workExperience as Record<string, unknown>[] | null | undefined,
        existing?.workExperienceJson
      ),
      projectsJson: pickField(
        input.projects as Record<string, unknown>[] | null | undefined,
        existing?.projectsJson
      ),
      educationJson: pickField(
        input.education as Record<string, unknown>[] | null | undefined,
        existing?.educationJson
      ),
      certificatesJson: pickField(
        input.certificates as Record<string, unknown>[] | null | undefined,
        existing?.certificatesJson
      ),
      languagesJson: pickField(
        input.languages as Record<string, unknown>[] | null | undefined,
        existing?.languagesJson
      ),
    };

    const completeness = computeProfileCompleteness(mergedValues, cvCount);
    const now = new Date();

    const [savedProfile] = await tx
      .insert(candidateProfiles)
      .values({
        userId,
        ...mergedValues,
        profileCompletenessScore: completeness.score,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: candidateProfiles.userId,
        set: {
          ...mergedValues,
          profileCompletenessScore: completeness.score,
          updatedAt: now,
        },
      })
      .returning();

    let updatedPhone = userRow.phone;
    if (input.phone !== undefined) {
      await tx
        .update(users)
        .set({ phone: input.phone, updatedAt: now })
        .where(eq(users.id, userId));
      updatedPhone = input.phone;
    }

    let consentLogged = false;
    if (nextOpenToWork !== prevOpenToWork) {
      await tx.insert(dataConsentLogs).values({
        userId,
        consentType: "talent_pool_visibility",
        targetEntityId: null,
        policyVersion: PDPL_POLICY_VERSION,
        granted: nextOpenToWork,
        ipHash: consentMeta.ipHash,
        userAgent: consentMeta.userAgent,
      });
      consentLogged = true;
    }

    return {
      view: {
        user: { ...userRow, phone: updatedPhone },
        profile: toProfileData(userId, savedProfile, completeness.score),
        cvCount,
        completeness,
      },
      consentLogged,
    };
  });

  return txResult;
}

function formatWorkExperienceForPdf(
  items: readonly CandidateWorkExperienceItem[]
): ProfilePdfWorkExperience[] {
  return items.map((item) => {
    const role = item.role?.trim() || item.title?.trim() || "Software Engineer";
    const period =
      item.period?.trim() ||
      (item.from ? `${item.from} – ${item.to === "present" ? "Hiện tại" : (item.to ?? "Hiện tại")}` : null);
    const summaryParts: string[] = [];
    const seenLines = new Set<string>();
    const normalizeLineKey = (line: string) =>
      line
        .replace(/^[•\-*]\s*/, "")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();

    if (item.summary?.trim()) {
      const trimmedSummary = item.summary.trim();
      summaryParts.push(trimmedSummary);
      for (const line of trimmedSummary.split(/\r?\n/)) {
        const key = normalizeLineKey(line);
        if (key) {
          seenLines.add(key);
        }
      }
    }
    if (item.highlights && item.highlights.length > 0) {
      for (const highlight of item.highlights) {
        const trimmedHighlight = highlight.trim();
        if (!trimmedHighlight) {
          continue;
        }
        const key = normalizeLineKey(trimmedHighlight);
        if (key && seenLines.has(key)) {
          continue;
        }
        if (key) {
          seenLines.add(key);
        }
        summaryParts.push(`• ${trimmedHighlight}`);
      }
    }
    return {
      company: item.company,
      role,
      period,
      summary: summaryParts.length > 0 ? summaryParts.join("\n") : null,
    };
  });
}

function formatProjectsForPdf(items: readonly CandidateProjectItem[]): ProfilePdfProject[] {
  return items.map((item) => ({
    name: item.name,
    role: item.role ?? null,
    techStack: item.techStack ?? null,
    summary: item.summary ?? null,
  }));
}

function formatEducationForPdf(items: readonly CandidateEducationItem[]): ProfilePdfEducation[] {
  return items.map((item) => ({
    school: item.school,
    degree: item.degree ?? null,
    period: item.period ?? (item.graduationYear ? `Tốt nghiệp ${item.graduationYear}` : null),
  }));
}

function formatCertificatesForPdf(items: readonly CandidateCertificateItem[]): string[] {
  return items.map((cert) => {
    const extras = [cert.issuer, cert.year ? String(cert.year) : null].filter(Boolean);
    return extras.length > 0 ? `${cert.name} (${extras.join(" · ")})` : cert.name;
  });
}

function formatLanguagesForPdf(items: readonly CandidateLanguageItem[]): string[] {
  return items.map((lang) =>
    lang.proficiency ? `${lang.language} (${lang.proficiency})` : lang.language
  );
}

async function resolveSkillLabels(items: readonly CandidateSkillItem[]): Promise<string[]> {
  if (items.length === 0) {
    return [];
  }

  const slugs = items
    .map((s) => s.slug?.trim().toLowerCase())
    .filter((slug): slug is string => Boolean(slug));

  const nameBySlug = new Map<string, string>();
  if (slugs.length > 0) {
    const dbSkills = await db
      .select({ canonicalSlug: skillsTable.canonicalSlug, name: skillsTable.name })
      .from(skillsTable)
      .where(inArray(skillsTable.canonicalSlug, slugs));
    for (const row of dbSkills) {
      nameBySlug.set(row.canonicalSlug, row.name);
    }
  }

  const labels: string[] = [];
  for (const item of items) {
    const slug = item.slug?.trim().toLowerCase();
    const baseName = item.name?.trim() || (slug ? nameBySlug.get(slug) ?? slug : "");
    if (!baseName) continue;
    labels.push(item.years ? `${baseName} (${item.years} năm)` : baseName);
  }
  return labels;
}

/**
 * Generates a Vietnamese Unicode PDF from the candidate's structured profile using PDFKit,
 * scans and extracts it, and stores it in the Multi-CV Vault (`source = 'generated_profile'`)
 * under the same atomic 5-CV cap.
 */
export async function generateProfileCv(
  userId: string,
  rawInput?: GenerateProfileCvInput
): Promise<CandidateCvItem> {
  const parsed = generateProfileCvSchema.safeParse(rawInput ?? {});
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message ?? "Thông tin tạo CV không hợp lệ.";
    throw new CandidateProfileServiceError(firstIssue, 400, "VALIDATION_ERROR");
  }

  const view = await getCandidateProfile(userId);
  const { user, profile } = view;
  const skillLabels = await resolveSkillLabels(profile.skills);

  const pdfBuffer = await generateCandidateProfilePdf({
    fullName: user.name,
    headline: profile.headline,
    email: user.email,
    phone: user.phone,
    location: profile.preferredCitySlug ? formatCityLabel(profile.preferredCitySlug) : null,
    githubUrl: profile.githubUrl,
    linkedinUrl: profile.linkedinUrl,
    portfolioUrl: profile.portfolioUrl,
    summary: profile.bio,
    skills: skillLabels,
    workExperience: formatWorkExperienceForPdf(profile.workExperience),
    projects: formatProjectsForPdf(profile.projects),
    education: formatEducationForPdf(profile.education),
    certificates: formatCertificatesForPdf(profile.certificates),
    languages: formatLanguagesForPdf(profile.languages),
  });

  const dateTag = new Date().toISOString().slice(0, 10);
  const defaultLabel = `CV Hồ sơ IT (${dateTag})`;
  const label = parsed.data.label ?? defaultLabel;
  const originalFilename = `cv-profile-${dateTag}.pdf`;

  return await uploadCandidateCv(userId, {
    buffer: pdfBuffer,
    originalFilename,
    label,
    setAsDefault: parsed.data.setAsDefault,
    source: "generated_profile",
  });
}
