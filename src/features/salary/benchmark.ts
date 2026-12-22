import { and, eq, inArray, isNotNull, or } from "drizzle-orm";
import { db } from "@/db";
import { activeJobWhere } from "@/db/queries/active-job-where";
import {
  JOB_LEVELS,
  jobSkills,
  jobs,
  organizations,
  skills,
  type JobLevel,
  type SkillCategory,
} from "@/db/schema";
import { grossToNet2026 } from "@/features/salary/calculator-2026";
import { SALARY_BENCHMARK_MIN_SAMPLE } from "@/lib/constants";
import { getLocationBySlug, type VnRegionCode } from "@/lib/locations";

export interface SalaryBenchmarkFilters {
  level?: JobLevel | null;
  skillSlug?: string | null;
  citySlug?: string | null;
}

export interface SalaryPercentileStats {
  sampleCount: number;
  isLowSample: boolean;
  p25GrossVnd: number | null;
  medianGrossVnd: number | null;
  p75GrossVnd: number | null;
  p25NetVnd: number | null;
  medianNetVnd: number | null;
  p75NetVnd: number | null;
}

export interface SalaryLevelBreakdownItem {
  level: JobLevel;
  sampleCount: number;
  p25GrossVnd: number | null;
  medianGrossVnd: number | null;
  p75GrossVnd: number | null;
  medianNetVnd: number | null;
}

export interface SalarySkillBreakdownItem {
  slug: string;
  name: string;
  category: SkillCategory;
  sampleCount: number;
  medianGrossVnd: number | null;
  medianNetVnd: number | null;
}

export interface SalaryBenchmarkResult {
  filters: {
    level: JobLevel | null;
    skillSlug: string | null;
    citySlug: string | null;
  };
  minSampleThreshold: number;
  stats: SalaryPercentileStats;
  fallback: {
    scope: "same_level" | "market";
    stats: SalaryPercentileStats;
  } | null;
  byLevel: SalaryLevelBreakdownItem[];
  topSkills: SalarySkillBreakdownItem[];
  availableSkills: Array<{ slug: string; name: string; sampleCount: number }>;
}

/**
 * Computes linear interpolated percentile (inclusive, matching Excel PERCENTILE.INC /
 * PostgreSQL `percentile_cont`). Expects an ascending-sorted numeric array.
 */
export function computeLinearPercentile(
  sortedValues: readonly number[],
  percentile: number
): number | null {
  if (sortedValues.length === 0) {
    return null;
  }
  const clampedP = Math.max(0, Math.min(100, percentile));
  if (sortedValues.length === 1) {
    return Math.round(sortedValues[0]!);
  }
  const index = (clampedP / 100) * (sortedValues.length - 1);
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  const weight = index - lower;
  const lowerVal = sortedValues[lower]!;
  const upperVal = sortedValues[upper]!;
  return Math.round(lowerVal + (upperVal - lowerVal) * weight);
}

/**
 * Computes a single job's representative VND Gross midpoint from its normalized min/max bounds.
 */
export function computeJobMidpointVndGross(
  minVndGross: number | null,
  maxVndGross: number | null
): number | null {
  const validMin =
    minVndGross !== null && Number.isFinite(minVndGross) && minVndGross > 0 ? minVndGross : null;
  const validMax =
    maxVndGross !== null && Number.isFinite(maxVndGross) && maxVndGross > 0 ? maxVndGross : null;

  if (validMin !== null && validMax !== null) {
    return Math.round((validMin + validMax) / 2);
  }
  if (validMin !== null) {
    return Math.round(validMin);
  }
  if (validMax !== null) {
    return Math.round(validMax);
  }
  return null;
}

/**
 * Computes P25 / Median / P75 Gross VND and corresponding Net 2026 (0 dependents)
 * from a list of positive VND Gross salary midpoints.
 */
export function computeSalaryPercentiles(
  midpoints: readonly number[],
  options?: { region?: VnRegionCode; effectiveDate?: Date }
): SalaryPercentileStats {
  const validSorted = midpoints
    .filter((value) => Number.isFinite(value) && value > 0)
    .sort((a, b) => a - b);

  const sampleCount = validSorted.length;
  const isLowSample = sampleCount < SALARY_BENCHMARK_MIN_SAMPLE;

  if (sampleCount === 0) {
    return {
      sampleCount: 0,
      isLowSample: true,
      p25GrossVnd: null,
      medianGrossVnd: null,
      p75GrossVnd: null,
      p25NetVnd: null,
      medianNetVnd: null,
      p75NetVnd: null,
    };
  }

  const p25GrossVnd = computeLinearPercentile(validSorted, 25);
  const medianGrossVnd = computeLinearPercentile(validSorted, 50);
  const p75GrossVnd = computeLinearPercentile(validSorted, 75);

  const region: VnRegionCode = options?.region ?? 1;
  const effectiveDate = options?.effectiveDate;

  const toNet = (grossVnd: number | null): number | null => {
    if (grossVnd === null) return null;
    return grossToNet2026({ grossVnd, dependents: 0, region, effectiveDate }).netVnd;
  };

  return {
    sampleCount,
    isLowSample,
    p25GrossVnd,
    medianGrossVnd,
    p75GrossVnd,
    p25NetVnd: toNet(p25GrossVnd),
    medianNetVnd: toNet(medianGrossVnd),
    p75NetVnd: toNet(p75GrossVnd),
  };
}

/**
 * Aggregates live IT salary benchmark statistics from publicly visible active jobs
 * (`activeJobWhere(now)` + `isNegotiable = false`).
 * Executes at most 2 lightweight SQL queries with zero N+1.
 */
export async function getSalaryBenchmark(
  filters: SalaryBenchmarkFilters = {},
  now: Date = new Date()
): Promise<SalaryBenchmarkResult> {
  const levelFilter = filters.level ?? null;
  const skillFilter = filters.skillSlug?.trim().toLowerCase() || null;
  const cityFilter = filters.citySlug?.trim().toLowerCase() || null;
  const region: VnRegionCode = cityFilter ? (getLocationBySlug(cityFilter)?.region ?? 1) : 1;

  // Query 1: Fetch active non-negotiable jobs with normalized VND Gross salary bounds
  const jobRows = await db
    .select({
      id: jobs.id,
      level: jobs.level,
      citySlug: jobs.citySlug,
      salaryMinVndGrossEquiv: jobs.salaryMinVndGrossEquiv,
      salaryMaxVndGrossEquiv: jobs.salaryMaxVndGrossEquiv,
    })
    .from(jobs)
    .innerJoin(organizations, eq(jobs.organizationId, organizations.id))
    .where(
      and(
        activeJobWhere(now),
        eq(jobs.isNegotiable, false),
        or(
          isNotNull(jobs.salaryMinVndGrossEquiv),
          isNotNull(jobs.salaryMaxVndGrossEquiv)
        )
      )
    );

  const jobsWithMidpoint = jobRows
    .map((row) => ({
      id: row.id,
      level: row.level,
      citySlug: row.citySlug.trim().toLowerCase(),
      midpoint: computeJobMidpointVndGross(
        row.salaryMinVndGrossEquiv,
        row.salaryMaxVndGrossEquiv
      ),
    }))
    .filter((item): item is { id: string; level: JobLevel; citySlug: string; midpoint: number } =>
      item.midpoint !== null
    );

  // Query 2: Batch-fetch skills for these salary-disclosed jobs
  const skillSlugsByJob = new Map<string, Set<string>>();
  const skillMidpoints = new Map<
    string,
    { slug: string; name: string; category: SkillCategory; midpoints: number[] }
  >();

  if (jobsWithMidpoint.length > 0) {
    const jobIds = jobsWithMidpoint.map((item) => item.id);
    const midpointByJobId = new Map(jobsWithMidpoint.map((item) => [item.id, item.midpoint]));

    const skillRows = await db
      .select({
        jobId: jobSkills.jobId,
        slug: skills.canonicalSlug,
        name: skills.name,
        category: skills.category,
      })
      .from(jobSkills)
      .innerJoin(skills, eq(jobSkills.skillId, skills.id))
      .where(inArray(jobSkills.jobId, jobIds));

    for (const row of skillRows) {
      const normalizedSlug = row.slug.toLowerCase();
      let jobSet = skillSlugsByJob.get(row.jobId);
      if (!jobSet) {
        jobSet = new Set<string>();
        skillSlugsByJob.set(row.jobId, jobSet);
      }
      jobSet.add(normalizedSlug);

      const midpoint = midpointByJobId.get(row.jobId);
      if (midpoint !== undefined) {
        let bucket = skillMidpoints.get(normalizedSlug);
        if (!bucket) {
          bucket = {
            slug: row.slug,
            name: row.name,
            category: row.category,
            midpoints: [],
          };
          skillMidpoints.set(normalizedSlug, bucket);
        }
        bucket.midpoints.push(midpoint);
      }
    }
  }

  const filteredJobs = jobsWithMidpoint.filter((job) => {
    if (levelFilter && job.level !== levelFilter) {
      return false;
    }
    if (cityFilter && job.citySlug !== cityFilter) {
      return false;
    }
    if (skillFilter) {
      const jobSkillSet = skillSlugsByJob.get(job.id);
      if (!jobSkillSet || !jobSkillSet.has(skillFilter)) {
        return false;
      }
    }
    return true;
  });

  const stats = computeSalaryPercentiles(
    filteredJobs.map((job) => job.midpoint),
    { region, effectiveDate: now }
  );

  // Low-sample fallback when filtered cohort has < SALARY_BENCHMARK_MIN_SAMPLE jobs
  let fallback: SalaryBenchmarkResult["fallback"] = null;
  if (stats.isLowSample && jobsWithMidpoint.length > filteredJobs.length) {
    if (levelFilter && (skillFilter || cityFilter)) {
      const sameLevelMidpoints = jobsWithMidpoint
        .filter((job) => job.level === levelFilter)
        .map((job) => job.midpoint);
      if (sameLevelMidpoints.length >= SALARY_BENCHMARK_MIN_SAMPLE) {
        fallback = {
          scope: "same_level",
          stats: computeSalaryPercentiles(sameLevelMidpoints, { region: 1, effectiveDate: now }),
        };
      }
    }

    if (!fallback && jobsWithMidpoint.length > 0) {
      fallback = {
        scope: "market",
        stats: computeSalaryPercentiles(
          jobsWithMidpoint.map((job) => job.midpoint),
          { region: 1, effectiveDate: now }
        ),
      };
    }
  }

  // Breakdown by level across active salary-disclosed market
  const midpointsByLevel = new Map<JobLevel, number[]>();
  for (const job of jobsWithMidpoint) {
    const list = midpointsByLevel.get(job.level) ?? [];
    list.push(job.midpoint);
    midpointsByLevel.set(job.level, list);
  }

  const byLevel: SalaryLevelBreakdownItem[] = [];
  for (const lv of JOB_LEVELS) {
    const list = midpointsByLevel.get(lv);
    if (!list || list.length === 0) continue;
    const lvStats = computeSalaryPercentiles(list, { region: 1, effectiveDate: now });
    byLevel.push({
      level: lv,
      sampleCount: lvStats.sampleCount,
      p25GrossVnd: lvStats.p25GrossVnd,
      medianGrossVnd: lvStats.medianGrossVnd,
      p75GrossVnd: lvStats.p75GrossVnd,
      medianNetVnd: lvStats.medianNetVnd,
    });
  }

  // Top skills sorted by sampleCount desc, then medianGrossVnd desc
  const allSkillStats = Array.from(skillMidpoints.values())
    .map((bucket) => {
      const sStats = computeSalaryPercentiles(bucket.midpoints, { region: 1, effectiveDate: now });
      return {
        slug: bucket.slug,
        name: bucket.name,
        category: bucket.category,
        sampleCount: sStats.sampleCount,
        medianGrossVnd: sStats.medianGrossVnd,
        medianNetVnd: sStats.medianNetVnd,
      };
    })
    .sort((a, b) => {
      if (b.sampleCount !== a.sampleCount) {
        return b.sampleCount - a.sampleCount;
      }
      return (b.medianGrossVnd ?? 0) - (a.medianGrossVnd ?? 0);
    });

  return {
    filters: {
      level: levelFilter,
      skillSlug: skillFilter,
      citySlug: cityFilter,
    },
    minSampleThreshold: SALARY_BENCHMARK_MIN_SAMPLE,
    stats,
    fallback,
    byLevel,
    topSkills: allSkillStats.slice(0, 8),
    availableSkills: allSkillStats.map((item) => ({
      slug: item.slug,
      name: item.name,
      sampleCount: item.sampleCount,
    })),
  };
}
