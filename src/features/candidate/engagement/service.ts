import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { and, asc, count, eq, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  companyFollows,
  jobAlerts,
  jobs,
  organizations,
  savedJobs,
  verifications,
  type JobAlertFrequency,
} from "@/db/schema";
import {
  createJobAlertSchema,
  followOrgIdSchema,
  jobAlertIdSchema,
  savedJobIdSchema,
  type CreateJobAlertInput,
} from "@/features/candidate/engagement/schemas";
import { searchPublicJobs } from "@/features/jobs/queries";
import {
  normalizeJobSearchFilters,
  type JobSearchFilters,
} from "@/features/jobs/schemas";
import { formatSalaryDisplay } from "@/features/salary/calculator-2026";
import {
  JOB_ALERT_CONFIRM_TTL_HOURS,
  MAX_ACTIVE_JOB_ALERTS_PER_EMAIL,
  MAX_DAILY_JOB_ALERT_EMAILS,
} from "@/lib/constants";
import {
  renderJobAlertConfirmEmail,
  renderJobAlertDigestEmail,
  type JobAlertDigestItem,
} from "@/lib/email-templates";
import { getServerEnv } from "@/lib/env";
import { formatCityLabel } from "@/lib/locations";
import { logger } from "@/lib/logger";
import { sendEmail } from "@/lib/mail";
import { checkRateLimit } from "@/lib/rate-limit";

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const ONE_HOUR_MS = 60 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * ONE_DAY_MS;
const MAX_DIGEST_JOBS_PER_ALERT = 10;
const DEFAULT_MAX_JOB_ALERTS_SCAN_PER_RUN = 100;
const JOB_ALERT_CONFIRM_IDENTIFIER_PREFIX = "job_alert_confirm:";

export class EngagementServiceError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode: number, code: string) {
    super(message);
    this.name = "EngagementServiceError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface ToggleSavedJobResult {
  jobId: string;
  saved: boolean;
}

export interface ToggleCompanyFollowResult {
  organizationId: string;
  following: boolean;
}

export interface CreateJobAlertResult {
  id: string;
  email: string;
  frequency: JobAlertFrequency;
  filters: JobSearchFilters;
  isActive: boolean;
  requiresEmailConfirmation: boolean;
  unsubscribeToken: string;
  confirmToken?: string;
  createdAt: Date;
}

export type ConfirmJobAlertResult =
  | { ok: true; alertId: string; email: string }
  | { ok: false; reason: "invalid" | "expired" | "limit_reached" };

export interface ToggleJobAlertResult {
  id: string;
  isActive: boolean;
}

export interface DispatchDueJobAlertsOptions {
  maxChecked?: number;
}

export interface DispatchDueJobAlertsResult {
  checkedCount: number;
  sentCount: number;
  skippedNoMatchesCount: number;
  failedCount: number;
}

export function hashJobAlertUnsubscribeToken(rawToken: string): string {
  return createHash("sha256").update(rawToken.trim()).digest("hex");
}

function deriveJobAlertUnsubscribeToken(alertId: string): string {
  const secret = getServerEnv().BETTER_AUTH_SECRET;
  return createHmac("sha256", secret)
    .update(`vnitjobs:job-alert-unsub:${alertId}`)
    .digest("hex");
}

function buildJobAlertFilterSummary(filters: JobSearchFilters): string {
  const parts: string[] = [];
  if (filters.q) {
    parts.push(`Từ khóa: "${filters.q}"`);
  }
  if (filters.skills.length > 0) {
    parts.push(`Kỹ năng: ${filters.skills.join(", ")}`);
  }
  if (filters.level.length > 0) {
    parts.push(`Cấp bậc: ${filters.level.join(", ")}`);
  }
  if (filters.workingForm.length > 0) {
    parts.push(`Hình thức: ${filters.workingForm.join(", ")}`);
  }
  if (filters.city) {
    parts.push(`Địa điểm: ${formatCityLabel(filters.city)}`);
  }
  if (filters.salaryMinVnd !== null) {
    const millions = Math.round(filters.salaryMinVnd / 1_000_000);
    parts.push(`Lương từ ${millions} triệu VND`);
  }
  if (filters.verifiedDomainOnly) {
    parts.push("Chỉ công ty Verified Domain");
  }
  return parts.length > 0 ? parts.join(" · ") : "Tất cả việc làm IT mới nhất";
}

function extractCanonicalFiltersForStorage(
  filters: JobSearchFilters
): Record<string, unknown> {
  return {
    q: filters.q,
    skills: filters.skills,
    level: filters.level,
    workingForm: filters.workingForm,
    city: filters.city,
    salaryMinVnd: filters.salaryMinVnd,
    salaryMaxVnd: filters.salaryMaxVnd,
    verifiedDomainOnly: filters.verifiedDomainOnly,
    companySlug: filters.companySlug,
  };
}

/**
 * Toggles saved state of a job for a candidate (`saved_jobs`).
 */
export async function toggleSavedJob(
  userId: string,
  jobId: string
): Promise<ToggleSavedJobResult> {
  const parsedId = savedJobIdSchema.safeParse(jobId);
  if (!parsedId.success) {
    throw new EngagementServiceError("Mã tin tuyển dụng không hợp lệ.", 400, "INVALID_JOB_ID");
  }

  const [existingSaved] = await db
    .select({ jobId: savedJobs.jobId })
    .from(savedJobs)
    .where(
      and(
        eq(savedJobs.candidateUserId, userId),
        eq(savedJobs.jobId, parsedId.data)
      )
    )
    .limit(1);

  if (existingSaved) {
    await db
      .delete(savedJobs)
      .where(
        and(
          eq(savedJobs.candidateUserId, userId),
          eq(savedJobs.jobId, parsedId.data)
        )
      );
    return { jobId: parsedId.data, saved: false };
  }

  const [jobExists] = await db
    .select({ id: jobs.id })
    .from(jobs)
    .where(and(eq(jobs.id, parsedId.data), isNull(jobs.deletedAt)))
    .limit(1);

  if (!jobExists) {
    throw new EngagementServiceError("Không tìm thấy tin tuyển dụng.", 404, "JOB_NOT_FOUND");
  }

  await db
    .insert(savedJobs)
    .values({
      candidateUserId: userId,
      jobId: parsedId.data,
    })
    .onConflictDoNothing();

  return { jobId: parsedId.data, saved: true };
}

/**
 * Toggles follow state of a verified organization for a candidate (`company_follows`).
 */
export async function toggleCompanyFollow(
  userId: string,
  organizationId: string
): Promise<ToggleCompanyFollowResult> {
  const parsedId = followOrgIdSchema.safeParse(organizationId);
  if (!parsedId.success) {
    throw new EngagementServiceError("Mã doanh nghiệp không hợp lệ.", 400, "INVALID_ORG_ID");
  }

  const [existingFollow] = await db
    .select({ organizationId: companyFollows.organizationId })
    .from(companyFollows)
    .where(
      and(
        eq(companyFollows.candidateUserId, userId),
        eq(companyFollows.organizationId, parsedId.data)
      )
    )
    .limit(1);

  if (existingFollow) {
    await db
      .delete(companyFollows)
      .where(
        and(
          eq(companyFollows.candidateUserId, userId),
          eq(companyFollows.organizationId, parsedId.data)
        )
      );
    return { organizationId: parsedId.data, following: false };
  }

  const [orgExists] = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(
      and(
        eq(organizations.id, parsedId.data),
        eq(organizations.verificationStatus, "verified"),
        isNull(organizations.bannedAt),
        isNull(organizations.deletedAt)
      )
    )
    .limit(1);

  if (!orgExists) {
    throw new EngagementServiceError(
      "Không tìm thấy doanh nghiệp đã xác thực.",
      404,
      "ORGANIZATION_NOT_FOUND"
    );
  }

  await db
    .insert(companyFollows)
    .values({
      candidateUserId: userId,
      organizationId: parsedId.data,
    })
    .onConflictDoNothing();

  return { organizationId: parsedId.data, following: true };
}

export interface CreateJobAlertOptions {
  userId?: string | null;
  userEmailVerified?: boolean;
  fallbackEmail?: string | null;
  clientKey?: string;
  skipRateLimit?: boolean;
}

/**
 * Creates a Job Alert for either a guest (by email) or a signed-in user.
 * Stores ONLY the SHA-256 hash (`unsubscribeTokenHash`) in PostgreSQL and enforces
 * `MAX_ACTIVE_JOB_ALERTS_PER_EMAIL = 5`.
 */
export async function createJobAlert(
  rawInput: CreateJobAlertInput,
  options: CreateJobAlertOptions = {}
): Promise<CreateJobAlertResult> {
  const parsed = createJobAlertSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new EngagementServiceError(
      parsed.error.issues[0]?.message ?? "Dữ liệu Job Alert không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }

  const email = (parsed.data.email ?? options.fallbackEmail ?? "").trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new EngagementServiceError(
      "Vui lòng nhập địa chỉ email hợp lệ để nhận Job Alert.",
      400,
      "EMAIL_REQUIRED"
    );
  }

  if (!options.skipRateLimit) {
    const rateKey = options.userId
      ? `job-alert:user:${options.userId}`
      : `job-alert:guest:${options.clientKey ?? email}`;
    const rate = await checkRateLimit("job_alert", rateKey);
    if (!rate.allowed) {
      throw new EngagementServiceError(
        "Bạn đã tạo quá nhiều Job Alert trong giờ qua. Vui lòng thử lại sau.",
        429,
        "JOB_ALERT_RATE_LIMITED"
      );
    }
  }

  const [activeCountRow] = await db
    .select({ total: count() })
    .from(jobAlerts)
    .where(
      and(
        sql`lower(${jobAlerts.email}) = ${email}`,
        eq(jobAlerts.isActive, true)
      )
    );

  if ((activeCountRow?.total ?? 0) >= MAX_ACTIVE_JOB_ALERTS_PER_EMAIL) {
    throw new EngagementServiceError(
      `Mỗi email chỉ được kích hoạt tối đa ${MAX_ACTIVE_JOB_ALERTS_PER_EMAIL} Job Alert cùng lúc.`,
      409,
      "JOB_ALERT_LIMIT_REACHED"
    );
  }

  const normalizedFilters = normalizeJobSearchFilters(parsed.data.filters);
  const alertId = randomUUID();
  const rawToken = deriveJobAlertUnsubscribeToken(alertId);
  const tokenHash = hashJobAlertUnsubscribeToken(rawToken);
  const requiresEmailConfirmation = !options.userId || !options.userEmailVerified;

  const [inserted] = await db
    .insert(jobAlerts)
    .values({
      id: alertId,
      userId: options.userId ?? null,
      email,
      filtersJson: extractCanonicalFiltersForStorage(normalizedFilters),
      frequency: parsed.data.frequency,
      unsubscribeTokenHash: tokenHash,
      isActive: !requiresEmailConfirmation,
    })
    .returning({
      id: jobAlerts.id,
      email: jobAlerts.email,
      frequency: jobAlerts.frequency,
      isActive: jobAlerts.isActive,
      createdAt: jobAlerts.createdAt,
    });

  if (!inserted) {
    throw new EngagementServiceError(
      "Không thể tạo Job Alert lúc này.",
      500,
      "INSERT_FAILED"
    );
  }

  let rawConfirmToken: string | undefined;
  if (requiresEmailConfirmation) {
    rawConfirmToken = randomBytes(24).toString("base64url");
    const confirmTokenHash = hashJobAlertUnsubscribeToken(rawConfirmToken);
    const expiresAt = new Date(Date.now() + JOB_ALERT_CONFIRM_TTL_HOURS * ONE_HOUR_MS);

    await db.insert(verifications).values({
      identifier: `${JOB_ALERT_CONFIRM_IDENTIFIER_PREFIX}${inserted.id}`,
      value: confirmTokenHash,
      expiresAt,
    });

    const appUrl = getServerEnv().APP_URL.replace(/\/+$/, "");
    const confirmUrl = `${appUrl}/api/job-alerts/confirm?token=${encodeURIComponent(rawConfirmToken)}`;
    const rendered = renderJobAlertConfirmEmail({
      confirmUrl,
      frequencyLabel: inserted.frequency === "weekly" ? "Hàng tuần" : "Hàng ngày",
    });

    await sendEmail({
      to: inserted.email,
      ...rendered,
    });
  }

  return {
    id: inserted.id,
    email: inserted.email,
    frequency: inserted.frequency,
    filters: normalizedFilters,
    isActive: inserted.isActive,
    requiresEmailConfirmation,
    unsubscribeToken: rawToken,
    ...(rawConfirmToken ? { confirmToken: rawConfirmToken } : {}),
    createdAt: inserted.createdAt,
  };
}

/**
 * Confirms a guest/unverified Job Alert double opt-in token (SHA-256 hash stored in `verifications`).
 * Validates expiry, enforces `MAX_ACTIVE_JOB_ALERTS_PER_EMAIL`, activates the alert, and deletes the token.
 */
export async function confirmJobAlertByToken(
  rawToken: string
): Promise<ConfirmJobAlertResult> {
  const trimmed = rawToken.trim();
  if (!trimmed || trimmed.length > 256) {
    return { ok: false, reason: "invalid" };
  }

  const tokenHash = hashJobAlertUnsubscribeToken(trimmed);
  const [verification] = await db
    .select({
      id: verifications.id,
      identifier: verifications.identifier,
      expiresAt: verifications.expiresAt,
    })
    .from(verifications)
    .where(eq(verifications.value, tokenHash))
    .limit(1);

  if (
    !verification ||
    !verification.identifier.startsWith(JOB_ALERT_CONFIRM_IDENTIFIER_PREFIX)
  ) {
    return { ok: false, reason: "invalid" };
  }

  if (verification.expiresAt.getTime() <= Date.now()) {
    await db.delete(verifications).where(eq(verifications.id, verification.id));
    return { ok: false, reason: "expired" };
  }

  const alertId = verification.identifier.slice(JOB_ALERT_CONFIRM_IDENTIFIER_PREFIX.length);
  const parsedAlertId = jobAlertIdSchema.safeParse(alertId);
  if (!parsedAlertId.success) {
    await db.delete(verifications).where(eq(verifications.id, verification.id));
    return { ok: false, reason: "invalid" };
  }

  const [alert] = await db
    .select({
      id: jobAlerts.id,
      email: jobAlerts.email,
      isActive: jobAlerts.isActive,
    })
    .from(jobAlerts)
    .where(eq(jobAlerts.id, parsedAlertId.data))
    .limit(1);

  if (!alert) {
    await db.delete(verifications).where(eq(verifications.id, verification.id));
    return { ok: false, reason: "invalid" };
  }

  if (!alert.isActive) {
    const [activeCountRow] = await db
      .select({ total: count() })
      .from(jobAlerts)
      .where(
        and(
          sql`lower(${jobAlerts.email}) = ${alert.email.toLowerCase()}`,
          eq(jobAlerts.isActive, true)
        )
      );

    if ((activeCountRow?.total ?? 0) >= MAX_ACTIVE_JOB_ALERTS_PER_EMAIL) {
      return { ok: false, reason: "limit_reached" };
    }

    await db
      .update(jobAlerts)
      .set({ isActive: true })
      .where(eq(jobAlerts.id, alert.id));
  }

  await db.delete(verifications).where(eq(verifications.id, verification.id));
  return { ok: true, alertId: alert.id, email: alert.email };
}

/**
 * Toggles `isActive` on a Job Alert owned by `userId`.
 */
export async function toggleJobAlert(
  userId: string,
  alertId: string
): Promise<ToggleJobAlertResult> {
  const parsedId = jobAlertIdSchema.safeParse(alertId);
  if (!parsedId.success) {
    throw new EngagementServiceError("Mã Job Alert không hợp lệ.", 400, "INVALID_ALERT_ID");
  }

  const [existing] = await db
    .select({
      id: jobAlerts.id,
      email: jobAlerts.email,
      isActive: jobAlerts.isActive,
    })
    .from(jobAlerts)
    .where(and(eq(jobAlerts.id, parsedId.data), eq(jobAlerts.userId, userId)))
    .limit(1);

  if (!existing) {
    throw new EngagementServiceError("Không tìm thấy Job Alert.", 404, "ALERT_NOT_FOUND");
  }

  const nextActive = !existing.isActive;
  if (nextActive) {
    const [activeCountRow] = await db
      .select({ total: count() })
      .from(jobAlerts)
      .where(
        and(
          sql`lower(${jobAlerts.email}) = ${existing.email.toLowerCase()}`,
          eq(jobAlerts.isActive, true)
        )
      );

    if ((activeCountRow?.total ?? 0) >= MAX_ACTIVE_JOB_ALERTS_PER_EMAIL) {
      throw new EngagementServiceError(
        `Mỗi email chỉ được kích hoạt tối đa ${MAX_ACTIVE_JOB_ALERTS_PER_EMAIL} Job Alert cùng lúc.`,
        409,
        "JOB_ALERT_LIMIT_REACHED"
      );
    }
  }

  await db
    .update(jobAlerts)
    .set({ isActive: nextActive })
    .where(eq(jobAlerts.id, existing.id));

  return { id: existing.id, isActive: nextActive };
}

/**
 * Permanently deletes a Job Alert owned by `userId`.
 */
export async function deleteJobAlert(
  userId: string,
  alertId: string
): Promise<{ id: string; deleted: true }> {
  const parsedId = jobAlertIdSchema.safeParse(alertId);
  if (!parsedId.success) {
    throw new EngagementServiceError("Mã Job Alert không hợp lệ.", 400, "INVALID_ALERT_ID");
  }

  const deleted = await db
    .delete(jobAlerts)
    .where(and(eq(jobAlerts.id, parsedId.data), eq(jobAlerts.userId, userId)))
    .returning({ id: jobAlerts.id });

  if (deleted.length === 0) {
    throw new EngagementServiceError("Không tìm thấy Job Alert.", 404, "ALERT_NOT_FOUND");
  }

  return { id: parsedId.data, deleted: true };
}

/**
 * Deactivates a Job Alert matching the SHA-256 hash of `rawToken`.
 */
export async function unsubscribeJobAlertByToken(
  rawToken: string
): Promise<{ ok: true; alertId: string } | { ok: false }> {
  const trimmed = rawToken.trim();
  if (!trimmed || trimmed.length > 256) {
    return { ok: false };
  }

  const tokenHash = hashJobAlertUnsubscribeToken(trimmed);
  const [matched] = await db
    .select({ id: jobAlerts.id })
    .from(jobAlerts)
    .where(eq(jobAlerts.unsubscribeTokenHash, tokenHash))
    .limit(1);

  if (!matched) {
    return { ok: false };
  }

  await db
    .update(jobAlerts)
    .set({ isActive: false })
    .where(eq(jobAlerts.id, matched.id));

  return { ok: true, alertId: matched.id };
}

async function rollbackJobAlertClaim(
  alertId: string,
  claimedAt: Date,
  previousLastSentAt: Date | null
): Promise<void> {
  try {
    await db
      .update(jobAlerts)
      .set({ lastSentAt: previousLastSentAt })
      .where(and(eq(jobAlerts.id, alertId), eq(jobAlerts.lastSentAt, claimedAt)));
  } catch (rollbackError) {
    logger.error(
      { err: rollbackError, alertId },
      "Failed to rollback job alert claim after email delivery error"
    );
  }
}

/**
 * Daily cron job (PM-004 compliant): dispatches email digests for due active `job_alerts`
 * (`lastSentAt IS NULL`, `daily` >= 24h, or `weekly` >= 7d) in a deterministic bounded batch.
 * - Matches active jobs strictly via `searchPublicJobs` (which enforces `activeJobWhere(now)`).
 * - Atomically claims each due alert BEFORE calling `sendEmail` so overlapping cron runs
 *   can never deliver duplicate emails; rolls back `lastSentAt` if `sendEmail` fails.
 */
export async function dispatchDueJobAlerts(
  now: Date = new Date(),
  options: DispatchDueJobAlertsOptions = {}
): Promise<DispatchDueJobAlertsResult> {
  const dailyCutoff = new Date(now.getTime() - ONE_DAY_MS);
  const weeklyCutoff = new Date(now.getTime() - SEVEN_DAYS_MS);
  const maxChecked = Math.max(
    1,
    Math.trunc(options.maxChecked ?? DEFAULT_MAX_JOB_ALERTS_SCAN_PER_RUN)
  );

  const dueCondition = and(
    eq(jobAlerts.isActive, true),
    or(
      isNull(jobAlerts.lastSentAt),
      and(eq(jobAlerts.frequency, "daily"), lte(jobAlerts.lastSentAt, dailyCutoff)),
      and(eq(jobAlerts.frequency, "weekly"), lte(jobAlerts.lastSentAt, weeklyCutoff))
    )
  );

  const dueAlerts = await db
    .select({
      id: jobAlerts.id,
      email: jobAlerts.email,
      filtersJson: jobAlerts.filtersJson,
      frequency: jobAlerts.frequency,
      unsubscribeTokenHash: jobAlerts.unsubscribeTokenHash,
      lastSentAt: jobAlerts.lastSentAt,
      createdAt: jobAlerts.createdAt,
    })
    .from(jobAlerts)
    .where(dueCondition)
    .orderBy(
      asc(sql`coalesce(${jobAlerts.lastSentAt}, ${jobAlerts.createdAt})`),
      asc(jobAlerts.id)
    )
    .limit(maxChecked);

  const appUrl = getServerEnv().APP_URL.replace(/\/+$/, "");
  let sentCount = 0;
  let skippedNoMatchesCount = 0;
  let failedCount = 0;

  for (const alert of dueAlerts) {
    // Protect Resend Free 100/day quota for transactional OTP & ATS emails
    if (sentCount >= MAX_DAILY_JOB_ALERT_EMAILS) {
      break;
    }

    let claimedForDelivery = false;
    try {
      const normalizedFilters = normalizeJobSearchFilters({
        ...(alert.filtersJson as Partial<JobSearchFilters>),
        page: 1,
        pageSize: MAX_DIGEST_JOBS_PER_ALERT,
        sort: "newest",
      });

      const searchResult = await searchPublicJobs(normalizedFilters, now);
      const sinceMs = (alert.lastSentAt ?? alert.createdAt).getTime();
      const newMatchedJobs = searchResult.items.filter(
        (job) => job.publishedAt !== null && new Date(job.publishedAt).getTime() > sinceMs
      );

      if (newMatchedJobs.length === 0) {
        skippedNoMatchesCount += 1;
        continue;
      }

      const digestItems: JobAlertDigestItem[] = newMatchedJobs.map((job) => {
        const salary = formatSalaryDisplay({
          salaryCurrency: job.salaryCurrency,
          salaryType: job.salaryType,
          salaryMin: job.salaryMin,
          salaryMax: job.salaryMax,
          isNegotiable: job.isNegotiable,
        });
        return {
          title: job.title,
          orgName: job.organization.name,
          salarySummary: salary.typeLabel
            ? `${salary.primaryText} (${salary.typeLabel})`
            : salary.primaryText,
          locationLabel: formatCityLabel(job.citySlug),
          url: `${appUrl}/jobs/${job.slug}`,
        };
      });

      // Derive deterministic unsubscribe token if hash matches; otherwise keep hash untouched
      const derivedToken = deriveJobAlertUnsubscribeToken(alert.id);
      const derivedMatches =
        hashJobAlertUnsubscribeToken(derivedToken) === alert.unsubscribeTokenHash;
      const unsubscribeUrl = derivedMatches
        ? `${appUrl}/api/alerts/unsubscribe?token=${encodeURIComponent(derivedToken)}`
        : `${appUrl}/candidate/alerts`;

      const rendered = renderJobAlertDigestEmail({
        frequencyLabel: alert.frequency === "weekly" ? "Hàng tuần" : "Hàng ngày",
        filterSummary: buildJobAlertFilterSummary(normalizedFilters),
        jobs: digestItems,
        unsubscribeUrl,
      });

      // Atomic conditional claim BEFORE external email I/O prevents duplicate sends on overlapping cron runs.
      const [claimed] = await db
        .update(jobAlerts)
        .set({ lastSentAt: now })
        .where(and(eq(jobAlerts.id, alert.id), dueCondition))
        .returning({ id: jobAlerts.id });

      if (!claimed) {
        continue;
      }
      claimedForDelivery = true;

      await sendEmail({
        to: alert.email,
        ...rendered,
      });

      sentCount += 1;
    } catch (error) {
      if (claimedForDelivery) {
        await rollbackJobAlertClaim(alert.id, now, alert.lastSentAt);
      }
      failedCount += 1;
      logger.error(
        { err: error, alertId: alert.id },
        "Failed to dispatch job alert digest"
      );
    }
  }

  return {
    checkedCount: dueAlerts.length,
    sentCount,
    skippedNoMatchesCount,
    failedCount,
  };
}
