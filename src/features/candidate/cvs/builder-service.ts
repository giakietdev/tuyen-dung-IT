import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { activeJobWhere } from "@/db/queries/active-job-where";
import { jobs, jobSkills, organizations, savedJobs, skills } from "@/db/schema";
import type { JobMatchSkill } from "@/features/ai/skill-matcher";
import {
  buildCvDocumentModel,
  buildSafeExportFilename,
  createInitialDraftFromProfile,
} from "@/features/candidate/cvs/builder-model";
import {
  cvBuilderExportSchema,
  cvBuilderSaveSchema,
  type CvBuilderInitialData,
  type TailorJobContext,
} from "@/features/candidate/cvs/builder-types";
import {
  CandidateCvServiceError,
  listCandidateCvs,
  uploadCandidateCv,
  type CandidateCvItem,
} from "@/features/candidate/cvs/service";
import { getCandidateProfile } from "@/features/candidate/profile/service";
import { MAX_CV_COUNT_PER_CANDIDATE, type CvTemplateId } from "@/lib/constants";
import { generateCandidateProfilePdf } from "@/lib/pdf-generator";
import { scanPdfBuffer } from "@/lib/pdf-scanner";

interface TailorJobRow {
  id: string;
  slug: string;
  title: string;
  level: TailorJobContext["level"];
  workingForm: TailorJobContext["workingForm"];
  citySlug: string;
  organizationName: string;
  organizationSlug: string;
}

const TAILOR_SAVED_JOBS_LIMIT = 12;
const TAILOR_FALLBACK_JOBS_LIMIT = 6;

async function loadJobSkillsMap(jobIds: readonly string[]): Promise<Map<string, JobMatchSkill[]>> {
  const grouped = new Map<string, JobMatchSkill[]>();
  if (jobIds.length === 0) {
    return grouped;
  }

  const rows = await db
    .select({
      jobId: jobSkills.jobId,
      requirementType: jobSkills.requirementType,
      name: skills.name,
      canonicalSlug: skills.canonicalSlug,
      aliases: skills.aliases,
    })
    .from(jobSkills)
    .innerJoin(skills, eq(jobSkills.skillId, skills.id))
    .where(inArray(jobSkills.jobId, [...jobIds]))
    .orderBy(asc(jobSkills.requirementType), asc(skills.name));

  for (const row of rows) {
    const bucket = grouped.get(row.jobId);
    const skillItem: JobMatchSkill = {
      name: row.name,
      canonicalSlug: row.canonicalSlug,
      aliases: row.aliases ?? [],
      requirementType: row.requirementType,
    };
    if (bucket) {
      bucket.push(skillItem);
    } else {
      grouped.set(row.jobId, [skillItem]);
    }
  }

  return grouped;
}

async function resolveSkillNameMap(slugs: readonly string[]): Promise<Record<string, string>> {
  const uniqueSlugs = Array.from(
    new Set(slugs.map((s) => s.trim().toLowerCase()).filter((s) => s.length > 0))
  );
  if (uniqueSlugs.length === 0) {
    return {};
  }

  const rows = await db
    .select({
      canonicalSlug: skills.canonicalSlug,
      name: skills.name,
    })
    .from(skills)
    .where(inArray(skills.canonicalSlug, uniqueSlugs));

  const resolved: Record<string, string> = {};
  for (const row of rows) {
    resolved[row.canonicalSlug] = row.name;
  }
  return resolved;
}

function mapRowsToTailorJobs(
  rows: readonly TailorJobRow[],
  skillsByJobId: ReadonlyMap<string, JobMatchSkill[]>,
  isSaved: boolean
): TailorJobContext[] {
  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    title: row.title,
    level: row.level,
    workingForm: row.workingForm,
    citySlug: row.citySlug,
    organizationName: row.organizationName,
    organizationSlug: row.organizationSlug,
    isSaved,
    skills: skillsByJobId.get(row.id) ?? [],
  }));
}

/**
 * Loads a single publicly active job (strictly filtered by `activeJobWhere` SSOT)
 * along with its skill catalog aliases for deterministic JD tailoring in the CV Builder.
 */
export async function getActiveJobForCvTailor(
  jobSlug: string,
  now: Date = new Date()
): Promise<TailorJobContext | null> {
  const cleanSlug = jobSlug.trim();
  if (!cleanSlug || cleanSlug.length > 200) {
    return null;
  }

  const [row] = await db
    .select({
      id: jobs.id,
      slug: jobs.slug,
      title: jobs.title,
      level: jobs.level,
      workingForm: jobs.workingForm,
      citySlug: jobs.citySlug,
      organizationName: organizations.name,
      organizationSlug: organizations.slug,
    })
    .from(jobs)
    .innerJoin(organizations, eq(jobs.organizationId, organizations.id))
    .where(and(eq(jobs.slug, cleanSlug), activeJobWhere(now)))
    .limit(1);

  if (!row) {
    return null;
  }

  const skillsByJobId = await loadJobSkillsMap([row.id]);
  return mapRowsToTailorJobs([row], skillsByJobId, false)[0] ?? null;
}

/**
 * Lists jobs available in the CV Builder JD-tailor picker:
 * prioritizes the candidate's saved active jobs (up to 12), falling back to recent active jobs (up to 6).
 * Batch-loads all job skills + aliases in a single `inArray` query (zero N+1).
 */
export async function listTailorPickerJobs(
  userId: string,
  now: Date = new Date()
): Promise<TailorJobContext[]> {
  const savedRows = await db
    .select({
      id: jobs.id,
      slug: jobs.slug,
      title: jobs.title,
      level: jobs.level,
      workingForm: jobs.workingForm,
      citySlug: jobs.citySlug,
      organizationName: organizations.name,
      organizationSlug: organizations.slug,
    })
    .from(savedJobs)
    .innerJoin(jobs, eq(savedJobs.jobId, jobs.id))
    .innerJoin(organizations, eq(jobs.organizationId, organizations.id))
    .where(and(eq(savedJobs.candidateUserId, userId), activeJobWhere(now)))
    .orderBy(desc(savedJobs.createdAt))
    .limit(TAILOR_SAVED_JOBS_LIMIT);

  const isSaved = savedRows.length > 0;
  const targetRows = isSaved
    ? savedRows
    : await db
        .select({
          id: jobs.id,
          slug: jobs.slug,
          title: jobs.title,
          level: jobs.level,
          workingForm: jobs.workingForm,
          citySlug: jobs.citySlug,
          organizationName: organizations.name,
          organizationSlug: organizations.slug,
        })
        .from(jobs)
        .innerJoin(organizations, eq(jobs.organizationId, organizations.id))
        .where(activeJobWhere(now))
        .orderBy(desc(jobs.publishedAt))
        .limit(TAILOR_FALLBACK_JOBS_LIMIT);

  if (targetRows.length === 0) {
    return [];
  }

  const skillsByJobId = await loadJobSkillsMap(targetRows.map((row) => row.id));
  return mapRowsToTailorJobs(targetRows, skillsByJobId, isSaved);
}

/**
 * Hydrates initial CV Builder studio data for a signed-in candidate using bounded top-level reads
 * (never pipelined inside a transaction).
 */
export async function getCvBuilderInitialData(
  userId: string,
  options?: { jobSlug?: string | null; templateId?: CvTemplateId; now?: Date }
): Promise<CvBuilderInitialData> {
  const now = options?.now ?? new Date();
  const cleanJobSlug = options?.jobSlug?.trim() || null;

  const [profileView, cvs, pickerJobs, requestedJob] = await Promise.all([
    getCandidateProfile(userId),
    listCandidateCvs(userId),
    listTailorPickerJobs(userId, now),
    cleanJobSlug ? getActiveJobForCvTailor(cleanJobSlug, now) : Promise.resolve(null),
  ]);

  const skillSlugs = profileView.profile.skills
    .map((item) => item.slug?.trim().toLowerCase())
    .filter((slug): slug is string => Boolean(slug));
  const resolvedSkillNames = await resolveSkillNameMap(skillSlugs);

  const existingInPicker = requestedJob
    ? pickerJobs.find((job) => job.id === requestedJob.id)
    : undefined;
  const resolvedTargetJob = existingInPicker ?? requestedJob;
  const tailorJobs =
    resolvedTargetJob && !existingInPicker
      ? [resolvedTargetJob, ...pickerJobs]
      : pickerJobs;

  const initialDraft = createInitialDraftFromProfile({
    user: {
      name: profileView.user.name,
      email: profileView.user.email,
      phone: profileView.user.phone,
    },
    profile: profileView.profile,
    resolvedSkillNames,
    targetJob: resolvedTargetJob,
    templateId: options?.templateId,
  });

  const { profile } = profileView;
  const hasProfileContent =
    Boolean(profile.headline?.trim()) ||
    Boolean(profile.bio?.trim()) ||
    profile.skills.length > 0 ||
    profile.workExperience.length > 0 ||
    profile.projects.length > 0 ||
    profile.education.length > 0;

  return {
    initialDraft,
    cvCount: cvs.length,
    vaultLimit: MAX_CV_COUNT_PER_CANDIDATE,
    tailorJobs,
    initialJobSlug: resolvedTargetJob?.slug ?? null,
    requestedJobUnavailable: Boolean(cleanJobSlug && !resolvedTargetJob),
    hasProfileContent,
  };
}

/**
 * Validates a CV Builder draft, renders the selected PDFKit template, and saves it into the
 * candidate's Multi-CV Vault via `uploadCandidateCv` (atomic FOR UPDATE 5-CV cap, fail-closed scan,
 * text extraction, orphan cleanup). Never mutates `candidate_profiles` content fields.
 */
export async function saveBuiltCvToVault(
  userId: string,
  rawInput: unknown
): Promise<CandidateCvItem> {
  const parsed = cvBuilderSaveSchema.safeParse(rawInput);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message ?? "Dữ liệu CV không hợp lệ.";
    throw new CandidateCvServiceError(firstIssue, 400, "VALIDATION_ERROR");
  }

  const model = buildCvDocumentModel(parsed.data);
  const pdfBuffer = await generateCandidateProfilePdf(model.pdfInput, {
    templateId: parsed.data.templateId,
  });

  return await uploadCandidateCv(userId, {
    buffer: pdfBuffer,
    originalFilename: buildSafeExportFilename(model.label),
    label: model.label,
    setAsDefault: parsed.data.setAsDefault,
    source: "generated_profile",
  });
}

/**
 * Validates a CV Builder export payload, generates the ephemeral PDF buffer, and verifies it
 * with the fail-closed PDF scanner before returning it for direct download (zero Vault/DB writes).
 */
export async function exportBuiltCvPdfBuffer(
  rawInput: unknown
): Promise<{ buffer: Buffer; filename: string }> {
  const parsed = cvBuilderExportSchema.safeParse(rawInput);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message ?? "Dữ liệu CV không hợp lệ.";
    throw new CandidateCvServiceError(firstIssue, 400, "VALIDATION_ERROR");
  }

  const model = buildCvDocumentModel(parsed.data);
  const buffer = await generateCandidateProfilePdf(model.pdfInput, {
    templateId: parsed.data.templateId,
  });

  const scan = scanPdfBuffer(buffer);
  if (!scan.safe) {
    throw new CandidateCvServiceError(scan.reason, 400, scan.code, scan.code);
  }

  return {
    buffer,
    filename: buildSafeExportFilename(model.label),
  };
}
