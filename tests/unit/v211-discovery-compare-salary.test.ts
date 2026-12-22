import { describe, expect, it } from "vitest";
import { GET as compareJobsGet } from "@/app/api/v1/jobs/compare/route";
import { GET as salaryBenchmarkGet } from "@/app/api/v1/salary/benchmark/route";
import { isCompareTrayHiddenPath } from "@/features/jobs/components/job-compare-tray";
import {
  buildProfileSkillText,
  hasCandidateProfileSignal,
  scoreJobForCandidateProfile,
  type CandidateMatchProfile,
  type ScoreableJobInput,
} from "@/features/jobs/recommendations";
import {
  computeJobMidpointVndGross,
  computeLinearPercentile,
  computeSalaryPercentiles,
} from "@/features/salary/benchmark";
import { grossToNet2026 } from "@/features/salary/calculator-2026";
import { MAX_COMPARE_JOBS, SALARY_BENCHMARK_MIN_SAMPLE } from "@/lib/constants";

describe("v2.11 Smart Discovery — scoreJobForCandidateProfile", () => {
  const seniorTsJob: ScoreableJobInput = {
    level: "senior",
    citySlug: "ho-chi-minh",
    workingForm: "hybrid",
    isNegotiable: false,
    salaryMinVndGrossEquiv: 45_000_000,
    salaryMaxVndGrossEquiv: 65_000_000,
    skills: [
      { name: "TypeScript", canonicalSlug: "typescript", requirementType: "must_have" },
      { name: "Next.js", canonicalSlug: "nextjs", aliases: ["next.js"], requirementType: "must_have" },
      { name: "PostgreSQL", canonicalSlug: "postgresql", requirementType: "nice_to_have" },
    ],
  };

  it("scores 100/100 on an exact skill, level, city, workingForm, and salary match", () => {
    const profile: CandidateMatchProfile = {
      headline: "Senior Full-stack Engineer",
      level: "senior",
      preferredCitySlug: "ho-chi-minh",
      preferredWorkingForm: "hybrid",
      expectedSalaryVndGross: 55_000_000,
      skills: [
        { name: "TypeScript", slug: "typescript" },
        { name: "Next.js", slug: "nextjs" },
        { name: "PostgreSQL", slug: "postgresql" },
      ],
    };

    const result = scoreJobForCandidateProfile(seniorTsJob, profile);
    expect(result.skillScore).toBe(60);
    expect(result.levelScore).toBe(15);
    expect(result.locationScore).toBe(15);
    expect(result.salaryScore).toBe(10);
    expect(result.score).toBe(100);
    expect(result.matchedSkills).toEqual(["TypeScript", "Next.js", "PostgreSQL"]);
    expect(result.missingMustHaveSkills).toEqual([]);
  });

  it("applies level distance weighting (+15 exact, +8 +/-1, +3 +/-2, 0 beyond)", () => {
    const baseProfile: CandidateMatchProfile = {
      skills: [{ name: "TypeScript", slug: "typescript" }],
    };

    expect(
      scoreJobForCandidateProfile(seniorTsJob, { ...baseProfile, level: "senior" }).levelScore
    ).toBe(15);
    expect(
      scoreJobForCandidateProfile(seniorTsJob, { ...baseProfile, level: "middle" }).levelScore
    ).toBe(8);
    expect(
      scoreJobForCandidateProfile(seniorTsJob, { ...baseProfile, level: "lead" }).levelScore
    ).toBe(8);
    expect(
      scoreJobForCandidateProfile(seniorTsJob, { ...baseProfile, level: "junior" }).levelScore
    ).toBe(3);
    expect(
      scoreJobForCandidateProfile(seniorTsJob, { ...baseProfile, level: "intern" }).levelScore
    ).toBe(0);
  });

  it("awards >= 10 location points for remote jobs regardless of city preference", () => {
    const remoteJob: ScoreableJobInput = {
      ...seniorTsJob,
      citySlug: "ha-noi",
      workingForm: "remote",
    };

    const onsiteHcmProfile: CandidateMatchProfile = {
      preferredCitySlug: "ho-chi-minh",
      preferredWorkingForm: "onsite",
      skills: [{ name: "TypeScript" }],
    };
    const remoteProfile: CandidateMatchProfile = {
      preferredCitySlug: "da-nang",
      preferredWorkingForm: "remote",
      skills: [{ name: "TypeScript" }],
    };

    expect(scoreJobForCandidateProfile(remoteJob, onsiteHcmProfile).locationScore).toBeGreaterThanOrEqual(
      10
    );
    expect(scoreJobForCandidateProfile(remoteJob, remoteProfile).locationScore).toBe(15);
  });

  it("scores salary alignment accurately across tiers and negotiable jobs", () => {
    const base: CandidateMatchProfile = { skills: [{ name: "TypeScript" }] };

    expect(
      scoreJobForCandidateProfile(seniorTsJob, { ...base, expectedSalaryVndGross: 60_000_000 })
        .salaryScore
    ).toBe(10);
    expect(
      scoreJobForCandidateProfile(seniorTsJob, { ...base, expectedSalaryVndGross: 72_000_000 })
        .salaryScore
    ).toBe(6);
    expect(
      scoreJobForCandidateProfile(seniorTsJob, { ...base, expectedSalaryVndGross: 120_000_000 })
        .salaryScore
    ).toBe(0);
    expect(
      scoreJobForCandidateProfile(
        { ...seniorTsJob, isNegotiable: true },
        { ...base, expectedSalaryVndGross: 60_000_000 }
      ).salaryScore
    ).toBe(5);
  });

  it("detects profile signal accurately for cold-start vs populated profiles", () => {
    expect(hasCandidateProfileSignal(null)).toBe(false);
    expect(hasCandidateProfileSignal({})).toBe(false);
    expect(hasCandidateProfileSignal({ headline: "IT" })).toBe(false);
    expect(hasCandidateProfileSignal({ skills: [{ name: "Go" }] })).toBe(true);
    expect(hasCandidateProfileSignal({ level: "junior" })).toBe(true);
    expect(hasCandidateProfileSignal({ preferredCitySlug: "ha-noi" })).toBe(true);
    expect(hasCandidateProfileSignal({ expectedSalaryVndGross: 30_000_000 })).toBe(true);
    expect(buildProfileSkillText({ skills: [{ name: "Rust", slug: "rust" }], headline: "Backend" }))
      .toContain("Rust");
  });
});

describe("v2.11 IT Salary Benchmark — Percentile & Net 2026 Math", () => {
  it("computes linear interpolated P25 / Median / P75 accurately", () => {
    expect(computeLinearPercentile([], 50)).toBeNull();
    expect(computeLinearPercentile([35_000_000], 25)).toBe(35_000_000);
    expect(computeLinearPercentile([20_000_000, 40_000_000], 25)).toBe(25_000_000);
    expect(computeLinearPercentile([20_000_000, 40_000_000], 50)).toBe(30_000_000);
    expect(computeLinearPercentile([20_000_000, 40_000_000], 75)).toBe(35_000_000);

    const fiveSamples = [20_000_000, 30_000_000, 40_000_000, 50_000_000, 60_000_000];
    expect(computeLinearPercentile(fiveSamples, 25)).toBe(30_000_000);
    expect(computeLinearPercentile(fiveSamples, 50)).toBe(40_000_000);
    expect(computeLinearPercentile(fiveSamples, 75)).toBe(50_000_000);
  });

  it("computes job midpoint and low-sample flag + parallel Net 2026 conversion", () => {
    expect(computeJobMidpointVndGross(30_000_000, 50_000_000)).toBe(40_000_000);
    expect(computeJobMidpointVndGross(null, 45_000_000)).toBe(45_000_000);
    expect(computeJobMidpointVndGross(null, null)).toBeNull();

    const lowSample = computeSalaryPercentiles([30_000_000, 50_000_000]);
    expect(lowSample.sampleCount).toBe(2);
    expect(lowSample.isLowSample).toBe(true);
    expect(lowSample.sampleCount).toBeLessThan(SALARY_BENCHMARK_MIN_SAMPLE);

    const effectiveDate = new Date("2026-08-01T00:00:00+07:00");
    const fullSample = computeSalaryPercentiles(
      [60_000_000, 30_000_000, 45_000_000],
      { region: 1, effectiveDate }
    );
    expect(fullSample.isLowSample).toBe(false);
    expect(fullSample.medianGrossVnd).toBe(45_000_000);
    expect(fullSample.medianNetVnd).toBe(
      grossToNet2026({ grossVnd: 45_000_000, region: 1, dependents: 0, effectiveDate }).netVnd
    );
  });
});

describe("v2.11 Job Compare Tray & API Input Guards", () => {
  it("hides JobCompareTray on /workspace/*, /admin/*, /auth/* and shows on public/candidate routes", () => {
    expect(isCompareTrayHiddenPath("/workspace")).toBe(true);
    expect(isCompareTrayHiddenPath("/workspace/acme/jobs")).toBe(true);
    expect(isCompareTrayHiddenPath("/admin")).toBe(true);
    expect(isCompareTrayHiddenPath("/admin/users")).toBe(true);
    expect(isCompareTrayHiddenPath("/auth/sign-in")).toBe(true);

    expect(isCompareTrayHiddenPath("/")).toBe(false);
    expect(isCompareTrayHiddenPath("/search")).toBe(false);
    expect(isCompareTrayHiddenPath("/jobs/senior-ts")).toBe(false);
    expect(isCompareTrayHiddenPath("/candidate")).toBe(false);
  });

  it("rejects invalid UUIDs, empty ids, or > MAX_COMPARE_JOBS ids on /api/v1/jobs/compare", async () => {
    const emptyRes = await compareJobsGet(new Request("http://localhost:3000/api/v1/jobs/compare"));
    expect(emptyRes.status).toBe(400);

    const badUuidRes = await compareJobsGet(
      new Request("http://localhost:3000/api/v1/jobs/compare?ids=not-a-uuid")
    );
    expect(badUuidRes.status).toBe(400);

    const fourUuids = [
      "11111111-1111-4111-8111-111111111111",
      "22222222-2222-4222-8222-222222222222",
      "33333333-3333-4333-8333-333333333333",
      "44444444-4444-4444-8444-444444444444",
    ].join(",");
    expect(MAX_COMPARE_JOBS).toBe(3);
    const tooManyRes = await compareJobsGet(
      new Request(`http://localhost:3000/api/v1/jobs/compare?ids=${fourUuids}`)
    );
    expect(tooManyRes.status).toBe(400);
  });

  it("rejects invalid level/city/skill params on /api/v1/salary/benchmark", async () => {
    const badLevel = await salaryBenchmarkGet(
      new Request("http://localhost:3000/api/v1/salary/benchmark?level=ceo")
    );
    expect(badLevel.status).toBe(400);

    const badCity = await salaryBenchmarkGet(
      new Request("http://localhost:3000/api/v1/salary/benchmark?city=atlantis")
    );
    expect(badCity.status).toBe(400);

    const badSkill = await salaryBenchmarkGet(
      new Request("http://localhost:3000/api/v1/salary/benchmark?skill=bad%20skill!!")
    );
    expect(badSkill.status).toBe(400);
  });
});
