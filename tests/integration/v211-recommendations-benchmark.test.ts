// @vitest-environment node
import crypto from "node:crypto";
import { inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { closeDb, db } from "@/db";
import {
  applications,
  candidateBlockedCompanies,
  candidateBlockedDomains,
  candidateProfiles,
  jobSkills,
  jobs,
  organizations,
  skills,
  users,
} from "@/db/schema";
import { getPersonalizedJobsForCandidate } from "@/features/jobs/recommendations";
import { getSalaryBenchmark } from "@/features/salary/benchmark";

const hasDatabase = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDatabase)("v2.11 Recommendations & Salary Benchmark (Integration)", () => {
  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdSkillIds: string[] = [];

  afterAll(async () => {
    try {
      if (createdOrgIds.length > 0) {
        await db.delete(organizations).where(inArray(organizations.id, createdOrgIds));
      }
      if (createdUserIds.length > 0) {
        await db.delete(users).where(inArray(users.id, createdUserIds));
      }
      if (createdSkillIds.length > 0) {
        await db.delete(skills).where(inArray(skills.id, createdSkillIds));
      }
    } finally {
      await closeDb();
    }
  });

  it("filters blocked companies, blocked domains, and active applications in getPersonalizedJobsForCandidate", async () => {
    const suffix = crypto.randomBytes(4).toString("hex");
    const [candidate] = await db
      .insert(users)
      .values({
        name: `Candidate ${suffix}`,
        email: `v211-cand-${suffix}@example.com`,
        emailVerified: true,
      })
      .returning({ id: users.id });
    createdUserIds.push(candidate!.id);

    const [skill] = await db
      .insert(skills)
      .values({
        name: `V211Skill-${suffix}`,
        canonicalSlug: `v211-skill-${suffix}`,
        category: "language",
      })
      .returning({ id: skills.id });
    createdSkillIds.push(skill!.id);

    const [allowedOrg, blockedOrg, blockedDomainOrg] = await db
      .insert(organizations)
      .values([
        {
          name: `Allowed Corp ${suffix}`,
          slug: `v211-allowed-${suffix}`,
          verificationStatus: "verified",
          verifiedEmailDomains: [`allowed-${suffix}.vn`],
        },
        {
          name: `Blocked Corp ${suffix}`,
          slug: `v211-blocked-${suffix}`,
          verificationStatus: "verified",
          verifiedEmailDomains: [`blocked-${suffix}.vn`],
        },
        {
          name: `Domain Blocked Corp ${suffix}`,
          slug: `v211-domain-blocked-${suffix}`,
          verificationStatus: "verified",
          verifiedEmailDomains: [`secret-employer-${suffix}.vn`],
        },
      ])
      .returning({ id: organizations.id });

    createdOrgIds.push(allowedOrg!.id, blockedOrg!.id, blockedDomainOrg!.id);

    const now = new Date();
    const [goodJob, appliedJob, blockedCoJob, blockedDomJob] = await db
      .insert(jobs)
      .values([
        {
          organizationId: allowedOrg!.id,
          title: `Senior V211 Engineer ${suffix}`,
          slug: `v211-good-${suffix}`,
          level: "senior",
          workingForm: "remote",
          citySlug: "ho-chi-minh",
          salaryCurrency: "VND",
          salaryType: "gross",
          salaryMin: 45_000_000,
          salaryMax: 60_000_000,
          isNegotiable: false,
          salaryMinVndGrossEquiv: 45_000_000,
          salaryMaxVndGrossEquiv: 60_000_000,
          descriptionHtml: "<p>Test JD</p>",
          status: "published",
          publishedAt: now,
          firstPublishedAt: now,
        },
        {
          organizationId: allowedOrg!.id,
          title: `Already Applied Senior ${suffix}`,
          slug: `v211-applied-${suffix}`,
          level: "senior",
          workingForm: "remote",
          citySlug: "ho-chi-minh",
          salaryCurrency: "VND",
          salaryType: "gross",
          salaryMin: 50_000_000,
          salaryMax: 70_000_000,
          isNegotiable: false,
          salaryMinVndGrossEquiv: 50_000_000,
          salaryMaxVndGrossEquiv: 70_000_000,
          descriptionHtml: "<p>Test JD</p>",
          status: "published",
          publishedAt: now,
          firstPublishedAt: now,
        },
        {
          organizationId: blockedOrg!.id,
          title: `Blocked Company Job ${suffix}`,
          slug: `v211-blocked-co-${suffix}`,
          level: "senior",
          workingForm: "remote",
          citySlug: "ho-chi-minh",
          salaryCurrency: "VND",
          salaryType: "gross",
          salaryMin: 60_000_000,
          salaryMax: 80_000_000,
          isNegotiable: false,
          salaryMinVndGrossEquiv: 60_000_000,
          salaryMaxVndGrossEquiv: 80_000_000,
          descriptionHtml: "<p>Test JD</p>",
          status: "published",
          publishedAt: now,
          firstPublishedAt: now,
        },
        {
          organizationId: blockedDomainOrg!.id,
          title: `Blocked Domain Job ${suffix}`,
          slug: `v211-blocked-dom-${suffix}`,
          level: "senior",
          workingForm: "remote",
          citySlug: "ho-chi-minh",
          salaryCurrency: "VND",
          salaryType: "gross",
          salaryMin: 60_000_000,
          salaryMax: 80_000_000,
          isNegotiable: false,
          salaryMinVndGrossEquiv: 60_000_000,
          salaryMaxVndGrossEquiv: 80_000_000,
          descriptionHtml: "<p>Test JD</p>",
          status: "published",
          publishedAt: now,
          firstPublishedAt: now,
        },
      ])
      .returning({ id: jobs.id });

    await db.insert(jobSkills).values([
      { jobId: goodJob!.id, skillId: skill!.id, requirementType: "must_have" },
      { jobId: appliedJob!.id, skillId: skill!.id, requirementType: "must_have" },
      { jobId: blockedCoJob!.id, skillId: skill!.id, requirementType: "must_have" },
      { jobId: blockedDomJob!.id, skillId: skill!.id, requirementType: "must_have" },
    ]);

    await db.insert(candidateProfiles).values({
      userId: candidate!.id,
      headline: "Senior Engineer",
      level: "senior",
      preferredCitySlug: "ho-chi-minh",
      preferredWorkingForm: "remote",
      expectedSalaryVndGross: 50_000_000,
      skillsJson: [{ name: `V211Skill-${suffix}`, slug: `v211-skill-${suffix}` }],
    });

    await db.insert(candidateBlockedCompanies).values({
      candidateUserId: candidate!.id,
      organizationId: blockedOrg!.id,
    });

    await db.insert(candidateBlockedDomains).values({
      candidateUserId: candidate!.id,
      emailDomain: `secret-employer-${suffix}.vn`,
    });

    await db.insert(applications).values({
      jobId: appliedJob!.id,
      organizationId: allowedOrg!.id,
      candidateUserId: candidate!.id,
      lifecycleState: "active",
    });

    const result = await getPersonalizedJobsForCandidate(candidate!.id, { limit: 12, now });
    expect(result.hasProfileSignal).toBe(true);
    const ids = result.items.map((item) => item.id);
    expect(ids).toContain(goodJob!.id);
    expect(ids).not.toContain(appliedJob!.id);
    expect(ids).not.toContain(blockedCoJob!.id);
    expect(ids).not.toContain(blockedDomJob!.id);

    const benchmark = await getSalaryBenchmark(
      { level: "senior", skillSlug: `v211-skill-${suffix}` },
      now
    );
    expect(benchmark.stats.sampleCount).toBe(4);
    expect(benchmark.stats.isLowSample).toBe(false);
    expect(benchmark.stats.medianGrossVnd).toBeGreaterThan(0);
    expect(benchmark.stats.medianNetVnd).toBeGreaterThan(0);
  });
});
