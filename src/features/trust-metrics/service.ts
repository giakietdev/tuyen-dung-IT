import { and, eq, gte, inArray, isNotNull, isNull, lte, sql, type SQL } from "drizzle-orm";
import { db, type DbInstance } from "@/db";
import { activeJobWhere } from "@/db/queries/active-job-where";
import {
  applications,
  companyTrustMetrics,
  jobSkills,
  jobs,
  organizations,
  skills,
} from "@/db/schema";
import {
  TRUST_METRICS_MIN_SAMPLE,
  TRUST_METRICS_RESPONSE_SLA_DAYS,
  TRUST_METRICS_WINDOW_DAYS,
} from "@/lib/constants";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface RecomputeTrustMetricsOptions {
  organizationIds?: string[];
  now?: Date;
  overwriteZeroApps?: boolean;
}

export interface RecomputeTrustMetricsResult {
  organizationsProcessed: number;
  updatedCount: number;
  skippedZeroAppsCount: number;
  computedAt: string;
}

export interface AutoCloseExpiredJobsResult {
  closedCount: number;
  closedJobIds: string[];
}

export interface RefreshSkillJobCountsResult {
  totalSkills: number;
  updatedSkillsCount: number;
}

export type TrustMetricsDbExecutor =
  | DbInstance
  | Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Recomputes 90-day company response SLA metrics from `applications`, excluding
 * instant self-withdraws (<24h without employer response). Uses PostgreSQL
 * `PERCENTILE_CONT(0.5)` for median response hours and preserves seeded demo
 * metrics when `overwriteZeroApps` is false (default).
 */
export async function recomputeCompanyTrustMetrics(
  options: RecomputeTrustMetricsOptions = {}
): Promise<RecomputeTrustMetricsResult> {
  const now = options.now ?? new Date();
  const overwriteZeroApps = options.overwriteZeroApps ?? false;
  const windowStart = new Date(now.getTime() - TRUST_METRICS_WINDOW_DAYS * MS_PER_DAY);

  const targetOrgConditions: SQL[] = [isNull(organizations.deletedAt)];
  if (options.organizationIds && options.organizationIds.length > 0) {
    targetOrgConditions.push(inArray(organizations.id, options.organizationIds));
  }

  const targetOrgs = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(and(...targetOrgConditions));

  if (targetOrgs.length === 0) {
    return {
      organizationsProcessed: 0,
      updatedCount: 0,
      skippedZeroAppsCount: 0,
      computedAt: now.toISOString(),
    };
  }

  const targetOrgIds = targetOrgs.map((org) => org.id);

  const respondedWithinSlaExpr = sql`${applications.firstRespondedAt} IS NOT NULL
    AND ${applications.firstRespondedAt} >= ${applications.createdAt}
    AND ${applications.firstRespondedAt} <= ${applications.createdAt} + (${TRUST_METRICS_RESPONSE_SLA_DAYS} * INTERVAL '1 day')`;

  const aggregatedRows = await db
    .select({
      organizationId: applications.organizationId,
      totalApps90d: sql<number>`count(*)::int`,
      respondedApps14d90d: sql<number>`count(*) FILTER (WHERE ${respondedWithinSlaExpr})::int`,
      responseRate90d: sql<string | null>`CASE
        WHEN count(*) > 0 THEN
          ROUND(
            (count(*) FILTER (WHERE ${respondedWithinSlaExpr})::numeric * 100.0) / count(*)::numeric,
            2
          )::text
        ELSE NULL
      END`,
      medianResponseHours90d: sql<string | null>`ROUND(
        (
          PERCENTILE_CONT(0.5) WITHIN GROUP (
            ORDER BY EXTRACT(EPOCH FROM (${applications.firstRespondedAt} - ${applications.createdAt})) / 3600.0
          ) FILTER (
            WHERE ${applications.firstRespondedAt} IS NOT NULL
              AND ${applications.firstRespondedAt} >= ${applications.createdAt}
          )
        )::numeric,
        1
      )::text`,
    })
    .from(applications)
    .where(
      and(
        inArray(applications.organizationId, targetOrgIds),
        gte(applications.createdAt, windowStart),
        lte(applications.createdAt, now),
        // Exclude instant self-withdraws (<24h before any employer response).
        // COALESCE prevents SQL 3-valued logic from dropping rows where closed_at IS NULL.
        sql`NOT (
          ${applications.lifecycleState} = 'withdrawn'
          AND ${applications.firstRespondedAt} IS NULL
          AND COALESCE(${applications.closedAt} < ${applications.createdAt} + INTERVAL '24 hours', FALSE)
        )`
      )
    )
    .groupBy(applications.organizationId);

  const statsByOrgId = new Map(aggregatedRows.map((row) => [row.organizationId, row]));

  let updatedCount = 0;
  let skippedZeroAppsCount = 0;

  await db.transaction(async (tx) => {
    for (const orgId of targetOrgIds) {
      const stats = statsByOrgId.get(orgId);
      if (!stats || stats.totalApps90d === 0) {
        if (!overwriteZeroApps) {
          skippedZeroAppsCount += 1;
          continue;
        }

        await tx
          .insert(companyTrustMetrics)
          .values({
            organizationId: orgId,
            totalApps90d: 0,
            respondedApps14d90d: 0,
            responseRate90d: null,
            medianResponseHours90d: null,
            sampleQualified: false,
            computedAt: now,
          })
          .onConflictDoUpdate({
            target: companyTrustMetrics.organizationId,
            set: {
              totalApps90d: 0,
              respondedApps14d90d: 0,
              responseRate90d: null,
              medianResponseHours90d: null,
              sampleQualified: false,
              computedAt: now,
            },
          });
        updatedCount += 1;
        continue;
      }

      const sampleQualified = stats.totalApps90d >= TRUST_METRICS_MIN_SAMPLE;

      await tx
        .insert(companyTrustMetrics)
        .values({
          organizationId: orgId,
          totalApps90d: stats.totalApps90d,
          respondedApps14d90d: stats.respondedApps14d90d,
          responseRate90d: stats.responseRate90d,
          medianResponseHours90d: stats.medianResponseHours90d,
          sampleQualified,
          computedAt: now,
        })
        .onConflictDoUpdate({
          target: companyTrustMetrics.organizationId,
          set: {
            totalApps90d: stats.totalApps90d,
            respondedApps14d90d: stats.respondedApps14d90d,
            responseRate90d: stats.responseRate90d,
            medianResponseHours90d: stats.medianResponseHours90d,
            sampleQualified,
            computedAt: now,
          },
        });
      updatedCount += 1;
    }
  });

  return {
    organizationsProcessed: targetOrgIds.length,
    updatedCount,
    skippedZeroAppsCount,
    computedAt: now.toISOString(),
  };
}

/**
 * Transitions published jobs whose `deadlineAt <= now` into `closed_expired`.
 */
export async function autoCloseExpiredJobs(
  now: Date = new Date()
): Promise<AutoCloseExpiredJobsResult> {
  const closedRows = await db
    .update(jobs)
    .set({
      status: "closed_expired",
      pausedByEmployer: false,
      updatedAt: now,
    })
    .where(
      and(
        eq(jobs.status, "published"),
        isNull(jobs.deletedAt),
        isNotNull(jobs.deadlineAt),
        lte(jobs.deadlineAt, now)
      )
    )
    .returning({ id: jobs.id });

  return {
    closedCount: closedRows.length,
    closedJobIds: closedRows.map((row) => row.id),
  };
}

/**
 * Synchronizes `skills.jobs_count_cached` strictly from active public jobs
 * matching `activeJobWhere(now)`.
 */
export async function refreshSkillJobCounts(
  now: Date = new Date()
): Promise<RefreshSkillJobCountsResult> {
  const activeCounts = await db
    .select({
      skillId: jobSkills.skillId,
      cnt: sql<number>`count(distinct ${jobSkills.jobId})::int`,
    })
    .from(jobSkills)
    .innerJoin(jobs, eq(jobSkills.jobId, jobs.id))
    .innerJoin(organizations, eq(jobs.organizationId, organizations.id))
    .where(activeJobWhere(now))
    .groupBy(jobSkills.skillId);

  const countBySkillId = new Map(activeCounts.map((row) => [row.skillId, row.cnt]));
  const allSkills = await db
    .select({
      id: skills.id,
      jobsCountCached: skills.jobsCountCached,
    })
    .from(skills);

  let updatedSkillsCount = 0;

  await db.transaction(async (tx) => {
    for (const skill of allSkills) {
      const nextCount = countBySkillId.get(skill.id) ?? 0;
      if (skill.jobsCountCached !== nextCount) {
        await tx
          .update(skills)
          .set({ jobsCountCached: nextCount })
          .where(eq(skills.id, skill.id));
        updatedSkillsCount += 1;
      }
    }
  });

  return {
    totalSkills: allSkills.length,
    updatedSkillsCount,
  };
}

/**
 * Recomputes `skills.jobs_count_cached` for a specific list of skill IDs using
 * the SSOT `activeJobWhere(now)` filter.
 *
 * Updates rows strictly sequentially in deterministic ID order inside `for...of`
 * so callers passing a Drizzle `tx` stay compliant with Supavisor `:6543` (PM-011)
 * and avoid row-lock deadlocks across concurrent moderation transactions.
 */
export async function refreshSkillJobCountsForIds(
  txOrDb: TrustMetricsDbExecutor,
  skillIds: readonly string[],
  now: Date = new Date()
): Promise<RefreshSkillJobCountsResult> {
  const uniqueSkillIds = Array.from(
    new Set(skillIds.map((id) => id.trim()).filter((id) => id.length > 0))
  );
  if (uniqueSkillIds.length === 0) {
    return {
      totalSkills: 0,
      updatedSkillsCount: 0,
    };
  }

  const existingSkills = await txOrDb
    .select({
      id: skills.id,
      jobsCountCached: skills.jobsCountCached,
    })
    .from(skills)
    .where(inArray(skills.id, uniqueSkillIds));

  if (existingSkills.length === 0) {
    return {
      totalSkills: 0,
      updatedSkillsCount: 0,
    };
  }

  existingSkills.sort((a, b) => a.id.localeCompare(b.id));
  const targetSkillIds = existingSkills.map((row) => row.id);

  const activeCounts = await txOrDb
    .select({
      skillId: jobSkills.skillId,
      cnt: sql<number>`count(distinct ${jobSkills.jobId})::int`,
    })
    .from(jobSkills)
    .innerJoin(jobs, eq(jobSkills.jobId, jobs.id))
    .innerJoin(organizations, eq(jobs.organizationId, organizations.id))
    .where(and(inArray(jobSkills.skillId, targetSkillIds), activeJobWhere(now)))
    .groupBy(jobSkills.skillId);

  const countBySkillId = new Map(activeCounts.map((row) => [row.skillId, row.cnt]));
  let updatedSkillsCount = 0;

  // PM-011: strictly sequential UPDATEs on txOrDb (zero Promise.all on a tx client).
  for (const skill of existingSkills) {
    const nextCount = countBySkillId.get(skill.id) ?? 0;
    if (skill.jobsCountCached !== nextCount) {
      await txOrDb
        .update(skills)
        .set({ jobsCountCached: nextCount })
        .where(eq(skills.id, skill.id));
      updatedSkillsCount += 1;
    }
  }

  return {
    totalSkills: existingSkills.length,
    updatedSkillsCount,
  };
}

/**
 * Looks up all `skill_id`s attached to `jobIds` and synchronizes their
 * `skills.jobs_count_cached` via `refreshSkillJobCountsForIds`.
 */
export async function refreshSkillJobCountsForJobs(
  txOrDb: TrustMetricsDbExecutor,
  jobIds: readonly string[],
  now: Date = new Date()
): Promise<RefreshSkillJobCountsResult> {
  const uniqueJobIds = Array.from(
    new Set(jobIds.map((id) => id.trim()).filter((id) => id.length > 0))
  );
  if (uniqueJobIds.length === 0) {
    return {
      totalSkills: 0,
      updatedSkillsCount: 0,
    };
  }

  const linkedRows = await txOrDb
    .select({ skillId: jobSkills.skillId })
    .from(jobSkills)
    .where(inArray(jobSkills.jobId, uniqueJobIds));

  if (linkedRows.length === 0) {
    return {
      totalSkills: 0,
      updatedSkillsCount: 0,
    };
  }

  return refreshSkillJobCountsForIds(
    txOrDb,
    linkedRows.map((row) => row.skillId),
    now
  );
}
