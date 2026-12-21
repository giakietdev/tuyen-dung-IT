import { and, asc, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import { db } from "@/db";
import {
  applicationEvents,
  applications,
  candidateCvs,
  candidateProfiles,
  jobPipelineStages,
  jobs,
  jobScreeningQuestions,
  organizations,
  type ApplicationLifecycleState,
  type ApplicationSource,
  type CvSource,
  type JobLevel,
  type PipelineStageType,
  type SalaryCurrency,
  type SalaryType,
  type ScreeningAnswerType,
  type WorkingForm,
} from "@/db/schema";
import { hasCandidateAiCvConsent } from "@/features/ai/jd-cv-fit";
import { checkCandidateBlocksOrganization } from "@/features/candidate/privacy/matcher";
import {
  getInFlightFreezeStatus,
  type InFlightFreezeStatus,
} from "@/features/moderation/in-flight-guard";
import { formatSalaryDisplay } from "@/features/salary/calculator-2026";
import {
  COOLDOWN_DAYS,
  PROFILE_COMPLETENESS_HIGH_TIER,
} from "@/lib/constants";

const COOLDOWN_MS = COOLDOWN_DAYS * 24 * 60 * 60 * 1000;
const COOLDOWN_STATES: readonly ApplicationLifecycleState[] = [
  "rejected",
  "withdrawn",
  "offer_declined",
];

export interface ApplyContextCvItem {
  id: string;
  label: string;
  source: CvSource;
  originalFilename: string;
  fileSizeBytes: number;
  isDefault: boolean;
  createdAt: Date;
}

export interface JobApplyContext {
  jobId: string;
  organizationId: string;
  cvs: ApplyContextCvItem[];
  profileCompletenessScore: number;
  applyRateTier: "high" | "low";
  isBlockedCompany: boolean;
  blockedByReason: "company" | "domain" | null;
  blockedMatchedDomain: string | null;
  existingActiveApplicationId: string | null;
  cooldownUntil: Date | null;
  hasAiConsent: boolean;
  hasItProfileForFit?: boolean;
}

export interface CandidateApplicationTimelineEvent {
  id: string;
  eventType: string;
  visibility: "candidate_visible";
  payloadJson: Record<string, unknown> | null;
  createdAt: Date;
}

export interface CandidateApplicationListItem {
  id: string;
  jobId: string;
  jobSlug: string;
  jobTitle: string;
  jobLevel: JobLevel;
  jobWorkingForm: WorkingForm;
  jobCitySlug: string;
  salarySummary: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  organizationLogoUrl: string | null;
  source: ApplicationSource;
  lifecycleState: ApplicationLifecycleState;
  currentStageId: string | null;
  currentStageName: string | null;
  currentStageType: PipelineStageType | null;
  cvVersionNo: number;
  cvSnapshotFilename: string | null;
  hasCvSnapshot: boolean;
  knockoutFailed: boolean;
  firstViewedAt: Date | null;
  firstRespondedAt: Date | null;
  closedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  canSwapCv: boolean;
  canWithdraw: boolean;
  moderationFreeze?: InFlightFreezeStatus;
  latestEventType: string | null;
  latestEventAt: Date | null;
}

export interface CandidateApplicationScreeningAnswer {
  questionId: string;
  questionText: string;
  answerType: ScreeningAnswerType;
  answer: string | number | boolean | null;
}

export interface CandidateApplicationDetail extends CandidateApplicationListItem {
  cvSourceId: string | null;
  cvSnapshotDownloadUrl: string | null;
  coverLetter: string | null;
  cvRetentionConsent: boolean;
  rejectionReasonCode: string | null;
  rejectionNotePlain: string | null;
  screeningAnswers: CandidateApplicationScreeningAnswer[];
  events: CandidateApplicationTimelineEvent[];
}

/**
 * Loads pre-apply context for a candidate viewing a job:
 * Vault CVs, profile completeness tier, privacy block status, existing active application,
 * 30-day cooldown window, and prior AI CV processing consent.
 */
export async function getJobApplyContext(
  userId: string,
  jobId: string,
  now: Date = new Date()
): Promise<JobApplyContext | null> {
  const [jobRow] = await db
    .select({
      id: jobs.id,
      organizationId: jobs.organizationId,
    })
    .from(jobs)
    .where(and(eq(jobs.id, jobId), isNull(jobs.deletedAt)))
    .limit(1);

  if (!jobRow) {
    return null;
  }

  const cooldownCutoff = new Date(now.getTime() - COOLDOWN_MS);

  // PM-011 pool concurrency budget (<= 4 concurrent queries per batch): 3 + 3
  const [cvRows, [profileRow], blockCheck] = await Promise.all([
    db
      .select({
        id: candidateCvs.id,
        label: candidateCvs.label,
        source: candidateCvs.source,
        originalFilename: candidateCvs.originalFilename,
        fileSizeBytes: candidateCvs.fileSizeBytes,
        isDefault: candidateCvs.isDefault,
        createdAt: candidateCvs.createdAt,
      })
      .from(candidateCvs)
      .where(eq(candidateCvs.candidateUserId, userId))
      .orderBy(desc(candidateCvs.isDefault), desc(candidateCvs.createdAt)),
    db
      .select({
        profileCompletenessScore: candidateProfiles.profileCompletenessScore,
        headline: candidateProfiles.headline,
        skillsJson: candidateProfiles.skillsJson,
        workExperienceJson: candidateProfiles.workExperienceJson,
        projectsJson: candidateProfiles.projectsJson,
      })
      .from(candidateProfiles)
      .where(eq(candidateProfiles.userId, userId))
      .limit(1),
    checkCandidateBlocksOrganization(userId, jobRow.organizationId),
  ]);

  const [[activeApp], [recentClosedApp], hasAiConsent] = await Promise.all([
    db
      .select({ id: applications.id })
      .from(applications)
      .where(
        and(
          eq(applications.jobId, jobRow.id),
          eq(applications.candidateUserId, userId),
          eq(applications.lifecycleState, "active")
        )
      )
      .limit(1),
    db
      .select({ closedAt: applications.closedAt })
      .from(applications)
      .where(
        and(
          eq(applications.jobId, jobRow.id),
          eq(applications.candidateUserId, userId),
          inArray(applications.lifecycleState, [...COOLDOWN_STATES]),
          gt(applications.closedAt, cooldownCutoff)
        )
      )
      .orderBy(desc(applications.closedAt))
      .limit(1),
    hasCandidateAiCvConsent(userId),
  ]);

  const profileCompletenessScore = profileRow?.profileCompletenessScore ?? 0;
  const hasItProfileForFit = Boolean(
    profileRow &&
      (profileCompletenessScore > 0 ||
        Boolean(profileRow.headline && profileRow.headline.trim().length > 0) ||
        (Array.isArray(profileRow.skillsJson) && profileRow.skillsJson.length > 0) ||
        (Array.isArray(profileRow.workExperienceJson) &&
          profileRow.workExperienceJson.length > 0) ||
        (Array.isArray(profileRow.projectsJson) && profileRow.projectsJson.length > 0))
  );
  const cooldownUntil = recentClosedApp?.closedAt
    ? new Date(recentClosedApp.closedAt.getTime() + COOLDOWN_MS)
    : null;

  return {
    jobId: jobRow.id,
    organizationId: jobRow.organizationId,
    cvs: cvRows,
    profileCompletenessScore,
    applyRateTier:
      profileCompletenessScore >= PROFILE_COMPLETENESS_HIGH_TIER ? "high" : "low",
    isBlockedCompany: blockCheck.blocked,
    blockedByReason: blockCheck.reason,
    blockedMatchedDomain: blockCheck.matchedDomain,
    existingActiveApplicationId: activeApp?.id ?? null,
    cooldownUntil,
    hasAiConsent,
    hasItProfileForFit,
  };
}

function buildSalarySummary(row: {
  salaryCurrency: SalaryCurrency;
  salaryType: SalaryType;
  salaryMin: number | null;
  salaryMax: number | null;
  isNegotiable: boolean;
}): string {
  const formatted = formatSalaryDisplay({
    salaryCurrency: row.salaryCurrency,
    salaryType: row.salaryType,
    salaryMin: row.salaryMin,
    salaryMax: row.salaryMax,
    isNegotiable: row.isNegotiable,
  });
  return formatted.typeLabel
    ? `${formatted.primaryText} (${formatted.typeLabel})`
    : formatted.primaryText;
}

/**
 * Lists all applications owned by `userId`, including only the latest `candidate_visible`
 * timeline event. Never leaks `internal_only` notes or events.
 */
export async function listCandidateApplications(
  userId: string
): Promise<CandidateApplicationListItem[]> {
  const rows = await db
    .select({
      id: applications.id,
      jobId: applications.jobId,
      jobSlug: jobs.slug,
      jobTitle: jobs.title,
      jobLevel: jobs.level,
      jobWorkingForm: jobs.workingForm,
      jobCitySlug: jobs.citySlug,
      jobStatus: jobs.status,
      jobPausedByEmployer: jobs.pausedByEmployer,
      jobDeletedAt: jobs.deletedAt,
      salaryCurrency: jobs.salaryCurrency,
      salaryType: jobs.salaryType,
      salaryMin: jobs.salaryMin,
      salaryMax: jobs.salaryMax,
      isNegotiable: jobs.isNegotiable,
      organizationId: organizations.id,
      organizationName: organizations.name,
      organizationSlug: organizations.slug,
      organizationLogoUrl: organizations.logoUrl,
      orgVerificationStatus: organizations.verificationStatus,
      orgBannedAt: organizations.bannedAt,
      orgDeletedAt: organizations.deletedAt,
      source: applications.source,
      lifecycleState: applications.lifecycleState,
      currentStageId: applications.currentStageId,
      currentStageName: jobPipelineStages.name,
      currentStageType: jobPipelineStages.stageType,
      cvVersionNo: applications.cvVersionNo,
      cvSnapshotStorageKey: applications.cvSnapshotStorageKey,
      cvSnapshotFilename: applications.cvSnapshotFilename,
      knockoutFailed: applications.knockoutFailed,
      firstViewedAt: applications.firstViewedAt,
      firstRespondedAt: applications.firstRespondedAt,
      closedAt: applications.closedAt,
      createdAt: applications.createdAt,
      updatedAt: applications.updatedAt,
    })
    .from(applications)
    .innerJoin(jobs, eq(applications.jobId, jobs.id))
    .innerJoin(organizations, eq(applications.organizationId, organizations.id))
    .leftJoin(jobPipelineStages, eq(applications.currentStageId, jobPipelineStages.id))
    .where(eq(applications.candidateUserId, userId))
    .orderBy(desc(applications.createdAt));

  if (rows.length === 0) {
    return [];
  }

  const appIds = rows.map((r) => r.id);
  // Strictly filter candidate_visible — NEVER read internal_only events for candidate views
  const visibleEvents = await db
    .select({
      applicationId: applicationEvents.applicationId,
      eventType: applicationEvents.eventType,
      createdAt: applicationEvents.createdAt,
    })
    .from(applicationEvents)
    .where(
      and(
        inArray(applicationEvents.applicationId, appIds),
        eq(applicationEvents.visibility, "candidate_visible")
      )
    )
    .orderBy(desc(applicationEvents.createdAt));

  const latestEventByAppId = new Map<string, { eventType: string; createdAt: Date }>();
  for (const ev of visibleEvents) {
    if (!latestEventByAppId.has(ev.applicationId)) {
      latestEventByAppId.set(ev.applicationId, {
        eventType: ev.eventType,
        createdAt: ev.createdAt,
      });
    }
  }

  return rows.map((row) => {
    const latest = latestEventByAppId.get(row.id);
    const moderationFreeze = getInFlightFreezeStatus({
      orgVerificationStatus: row.orgVerificationStatus,
      orgBannedAt: row.orgBannedAt,
      orgDeletedAt: row.orgDeletedAt,
      jobStatus: row.jobStatus,
      jobPausedByEmployer: row.jobPausedByEmployer,
      jobDeletedAt: row.jobDeletedAt,
    });
    const canSwapCv =
      !moderationFreeze.isFrozen &&
      row.lifecycleState === "active" &&
      row.currentStageType === "applied";
    return {
      id: row.id,
      jobId: row.jobId,
      jobSlug: row.jobSlug,
      jobTitle: row.jobTitle,
      jobLevel: row.jobLevel,
      jobWorkingForm: row.jobWorkingForm,
      jobCitySlug: row.jobCitySlug,
      salarySummary: buildSalarySummary(row),
      organizationId: row.organizationId,
      organizationName: row.organizationName,
      organizationSlug: row.organizationSlug,
      organizationLogoUrl: row.organizationLogoUrl,
      source: row.source,
      lifecycleState: row.lifecycleState,
      currentStageId: row.currentStageId,
      currentStageName: row.currentStageName ?? null,
      currentStageType: row.currentStageType ?? null,
      cvVersionNo: row.cvVersionNo,
      cvSnapshotFilename: row.cvSnapshotFilename,
      hasCvSnapshot: Boolean(row.cvSnapshotStorageKey),
      knockoutFailed: row.knockoutFailed,
      firstViewedAt: row.firstViewedAt,
      firstRespondedAt: row.firstRespondedAt,
      closedAt: row.closedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      canSwapCv,
      canWithdraw: row.lifecycleState === "active",
      moderationFreeze,
      latestEventType: latest?.eventType ?? null,
      latestEventAt: latest?.createdAt ?? null,
    };
  });
}

function extractAnswerDisplayValue(
  stored: unknown
): string | number | boolean | null {
  if (
    typeof stored === "string" ||
    typeof stored === "number" ||
    typeof stored === "boolean"
  ) {
    return stored;
  }
  if (stored && typeof stored === "object" && "answer" in stored) {
    const nested = (stored as { answer?: unknown }).answer;
    if (
      typeof nested === "string" ||
      typeof nested === "number" ||
      typeof nested === "boolean"
    ) {
      return nested;
    }
  }
  return null;
}

/**
 * Loads full candidate-facing application detail + transparent timeline.
 * Enforces ownership (`candidateUserId = userId`) and STRICTLY filters
 * `application_events.visibility = 'candidate_visible'` (zero leak of `internal_only`).
 */
export async function getCandidateApplicationDetail(
  userId: string,
  applicationId: string
): Promise<CandidateApplicationDetail | null> {
  const [row] = await db
    .select({
      id: applications.id,
      jobId: applications.jobId,
      jobSlug: jobs.slug,
      jobTitle: jobs.title,
      jobLevel: jobs.level,
      jobWorkingForm: jobs.workingForm,
      jobCitySlug: jobs.citySlug,
      jobStatus: jobs.status,
      jobPausedByEmployer: jobs.pausedByEmployer,
      jobDeletedAt: jobs.deletedAt,
      salaryCurrency: jobs.salaryCurrency,
      salaryType: jobs.salaryType,
      salaryMin: jobs.salaryMin,
      salaryMax: jobs.salaryMax,
      isNegotiable: jobs.isNegotiable,
      organizationId: organizations.id,
      organizationName: organizations.name,
      organizationSlug: organizations.slug,
      organizationLogoUrl: organizations.logoUrl,
      orgVerificationStatus: organizations.verificationStatus,
      orgBannedAt: organizations.bannedAt,
      orgDeletedAt: organizations.deletedAt,
      source: applications.source,
      lifecycleState: applications.lifecycleState,
      currentStageId: applications.currentStageId,
      currentStageName: jobPipelineStages.name,
      currentStageType: jobPipelineStages.stageType,
      cvSourceId: applications.cvSourceId,
      cvVersionNo: applications.cvVersionNo,
      cvSnapshotStorageKey: applications.cvSnapshotStorageKey,
      cvSnapshotFilename: applications.cvSnapshotFilename,
      coverLetter: applications.coverLetter,
      screeningAnswersJson: applications.screeningAnswersJson,
      knockoutFailed: applications.knockoutFailed,
      cvRetentionConsent: applications.cvRetentionConsent,
      firstViewedAt: applications.firstViewedAt,
      firstRespondedAt: applications.firstRespondedAt,
      rejectionReasonCode: applications.rejectionReasonCode,
      rejectionNotePlain: applications.rejectionNotePlain,
      closedAt: applications.closedAt,
      createdAt: applications.createdAt,
      updatedAt: applications.updatedAt,
    })
    .from(applications)
    .innerJoin(jobs, eq(applications.jobId, jobs.id))
    .innerJoin(organizations, eq(applications.organizationId, organizations.id))
    .leftJoin(jobPipelineStages, eq(applications.currentStageId, jobPipelineStages.id))
    .where(
      and(
        eq(applications.id, applicationId),
        eq(applications.candidateUserId, userId)
      )
    )
    .limit(1);

  if (!row) {
    return null;
  }

  // Strictly filter visibility = 'candidate_visible' to guarantee zero internal_only leakage
  const [visibleEvents, screeningQuestions] = await Promise.all([
    db
      .select({
        id: applicationEvents.id,
        eventType: applicationEvents.eventType,
        payloadJson: applicationEvents.payloadJson,
        createdAt: applicationEvents.createdAt,
      })
      .from(applicationEvents)
      .where(
        and(
          eq(applicationEvents.applicationId, row.id),
          eq(applicationEvents.visibility, "candidate_visible")
        )
      )
      .orderBy(asc(applicationEvents.createdAt)),
    db
      .select({
        id: jobScreeningQuestions.id,
        questionText: jobScreeningQuestions.questionText,
        answerType: jobScreeningQuestions.answerType,
      })
      .from(jobScreeningQuestions)
      .where(eq(jobScreeningQuestions.jobId, row.jobId))
      .orderBy(asc(jobScreeningQuestions.sortOrder)),
  ]);

  const events: CandidateApplicationTimelineEvent[] = visibleEvents.map((ev) => ({
    id: ev.id,
    eventType: ev.eventType,
    visibility: "candidate_visible",
    payloadJson: ev.payloadJson,
    createdAt: ev.createdAt,
  }));

  const storedAnswers = row.screeningAnswersJson ?? {};
  const screeningAnswers: CandidateApplicationScreeningAnswer[] = screeningQuestions.map(
    (q) => ({
      questionId: q.id,
      questionText: q.questionText,
      answerType: q.answerType,
      answer: extractAnswerDisplayValue(storedAnswers[q.id]),
    })
  );

  const latestEvent = events.length > 0 ? events[events.length - 1] : null;
  const moderationFreeze = getInFlightFreezeStatus({
    orgVerificationStatus: row.orgVerificationStatus,
    orgBannedAt: row.orgBannedAt,
    orgDeletedAt: row.orgDeletedAt,
    jobStatus: row.jobStatus,
    jobPausedByEmployer: row.jobPausedByEmployer,
    jobDeletedAt: row.jobDeletedAt,
  });
  const canSwapCv =
    !moderationFreeze.isFrozen &&
    row.lifecycleState === "active" &&
    row.currentStageType === "applied";

  return {
    id: row.id,
    jobId: row.jobId,
    jobSlug: row.jobSlug,
    jobTitle: row.jobTitle,
    jobLevel: row.jobLevel,
    jobWorkingForm: row.jobWorkingForm,
    jobCitySlug: row.jobCitySlug,
    salarySummary: buildSalarySummary(row),
    organizationId: row.organizationId,
    organizationName: row.organizationName,
    organizationSlug: row.organizationSlug,
    organizationLogoUrl: row.organizationLogoUrl,
    source: row.source,
    lifecycleState: row.lifecycleState,
    currentStageId: row.currentStageId,
    currentStageName: row.currentStageName ?? null,
    currentStageType: row.currentStageType ?? null,
    cvSourceId: row.cvSourceId,
    cvVersionNo: row.cvVersionNo,
    cvSnapshotFilename: row.cvSnapshotFilename,
    hasCvSnapshot: Boolean(row.cvSnapshotStorageKey),
    cvSnapshotDownloadUrl: row.cvSnapshotStorageKey
      ? `/api/candidate/applications/${row.id}/cv`
      : null,
    coverLetter: row.coverLetter,
    cvRetentionConsent: row.cvRetentionConsent,
    knockoutFailed: row.knockoutFailed,
    firstViewedAt: row.firstViewedAt,
    firstRespondedAt: row.firstRespondedAt,
    rejectionReasonCode: row.lifecycleState === "rejected" ? row.rejectionReasonCode : null,
    rejectionNotePlain: row.lifecycleState === "rejected" ? row.rejectionNotePlain : null,
    closedAt: row.closedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    canSwapCv,
    canWithdraw: row.lifecycleState === "active",
    moderationFreeze,
    latestEventType: latestEvent?.eventType ?? null,
    latestEventAt: latestEvent?.createdAt ?? null,
    screeningAnswers,
    events,
  };
}
