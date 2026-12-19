// @vitest-environment node
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ currentHeaders: new Headers() }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => hoisted.currentHeaders) }));
import { GET as cronDailyGet, POST as cronDailyPost } from "@/app/api/cron/daily/route";
import { closeDb, db } from "@/db";
import {
  applications,
  companyTrustMetrics,
  jobSkills,
  jobs,
  organizations,
  reportsFeedbacks,
  skills,
  users,
} from "@/db/schema";
import { runSeed } from "@/db/seed";
import { SEED_JOB_IDS } from "@/db/seed/jobs.seed";
import { SKILL_ID_BY_SLUG } from "@/db/seed/skills.seed";
import { SEED_ORG_IDS } from "@/db/seed/users-orgs.seed";
import {
  getPublicCompanyBySlug,
  listVerifiedCompanies,
} from "@/features/companies/queries";
import { reportJobAction } from "@/features/jobs/actions";
import {
  getHomepageStats,
  getPublicJobBySlug,
  getRelatedActiveJobs,
  getSkillBySlug,
  listSkillsWithActiveCounts,
  searchPublicJobs,
} from "@/features/jobs/queries";
import {
  parseJobSearchParams,
  serializeJobSearchParams,
} from "@/features/jobs/schemas";
import {
  autoCloseExpiredJobs,
  recomputeCompanyTrustMetrics,
  refreshSkillJobCounts,
} from "@/features/trust-metrics/service";
import { resetInMemoryRateLimitStore } from "@/lib/rate-limit";

const TEST_RUN_ID = randomUUID().slice(0, 8);
const createdOrgIds: string[] = [];
const createdJobIds: string[] = [];
const createdUserIds: string[] = [];
const createdReportIds: string[] = [];

function requireSkillId(slug: string): string {
  const id = SKILL_ID_BY_SLUG[slug];
  if (!id) {
    throw new Error(`Missing seeded skill id for slug "${slug}"`);
  }
  return id;
}

const FUTURE_DEADLINE = new Date("2028-01-01T00:00:00Z");
const PAST_DEADLINE = new Date("2025-01-01T00:00:00Z");

const FIXTURE = {
  vnActiveOrgId: randomUUID(),
  noDomainVerifiedOrgId: randomUUID(),
  bannedOrgId: randomUUID(),
  metricsOrgId: randomUUID(),

  vnDiacriticJobId: randomUUID(),
  vnDiacriticJobSlug: `test-ky-su-phan-mem-${TEST_RUN_ID}`,
  noDomainJobId: randomUUID(),
  noDomainJobSlug: `test-nodomain-job-${TEST_RUN_ID}`,
  expiredPublishedJobId: randomUUID(),
  expiredPublishedJobSlug: `test-expired-pub-${TEST_RUN_ID}`,
  filledPublishedJobId: randomUUID(),
  filledPublishedJobSlug: `test-filled-pub-${TEST_RUN_ID}`,
  bannedOrgJobId: randomUUID(),
  bannedOrgJobSlug: `test-banned-org-job-${TEST_RUN_ID}`,
  pendingModJobId: randomUUID(),
  pendingModJobSlug: `test-pending-mod-${TEST_RUN_ID}`,
  closedExpiredJobId: randomUUID(),
  closedExpiredJobSlug: `test-closed-expired-${TEST_RUN_ID}`,
  closedFilledJobId: randomUUID(),
  closedFilledJobSlug: `test-closed-filled-${TEST_RUN_ID}`,
  metricsJobId: randomUUID(),
  metricsJobSlug: `test-metrics-job-${TEST_RUN_ID}`,
  cronExpireJobId: randomUUID(),
  cronExpireJobSlug: `test-cron-expire-${TEST_RUN_ID}`,
};

beforeAll(async () => {
  await runSeed();

  await db.insert(organizations).values([
    {
      id: FIXTURE.vnActiveOrgId,
      name: `Đà Nẵng Fintech ${TEST_RUN_ID}`,
      slug: `test-dn-fintech-${TEST_RUN_ID}`,
      citySlug: "da-nang",
      address: "Quận Hải Châu, Đà Nẵng",
      companyModel: "product",
      companySize: "50_149",
      verificationStatus: "verified",
      verifiedEmailDomains: [`dn-${TEST_RUN_ID}.vn`],
    },
    {
      id: FIXTURE.noDomainVerifiedOrgId,
      name: `NoDomain Studio ${TEST_RUN_ID}`,
      slug: `test-nodomain-${TEST_RUN_ID}`,
      citySlug: "ha-noi",
      companyModel: "startup",
      companySize: "1_49",
      verificationStatus: "verified",
      verifiedEmailDomains: [],
    },
    {
      id: FIXTURE.bannedOrgId,
      name: `Banned Corp ${TEST_RUN_ID}`,
      slug: `test-banned-${TEST_RUN_ID}`,
      citySlug: "ho-chi-minh",
      verificationStatus: "verified",
      bannedAt: new Date("2026-01-01T00:00:00Z"),
      banReason: "Test ban",
    },
    {
      id: FIXTURE.metricsOrgId,
      name: `Metrics Bench Corp ${TEST_RUN_ID}`,
      slug: `test-metrics-org-${TEST_RUN_ID}`,
      citySlug: "ha-noi",
      companyModel: "enterprise",
      companySize: "150_499",
      verificationStatus: "verified",
      verifiedEmailDomains: [`metrics-${TEST_RUN_ID}.vn`],
    },
  ]);
  createdOrgIds.push(
    FIXTURE.vnActiveOrgId,
    FIXTURE.noDomainVerifiedOrgId,
    FIXTURE.bannedOrgId,
    FIXTURE.metricsOrgId
  );

  await db.insert(jobs).values([
    {
      id: FIXTURE.vnDiacriticJobId,
      organizationId: FIXTURE.vnActiveOrgId,
      title: "Kỹ sư Phần mềm Nền tảng (Đà Nẵng)",
      slug: FIXTURE.vnDiacriticJobSlug,
      level: "senior",
      workingForm: "hybrid",
      citySlug: "da-nang",
      address: "Hải Châu, Đà Nẵng",
      salaryCurrency: "VND",
      salaryType: "gross",
      salaryMin: 40_000_000,
      salaryMax: 55_000_000,
      salaryMinVndGrossEquiv: 40_000_000,
      salaryMaxVndGrossEquiv: 55_000_000,
      descriptionHtml: "<p>Xây dựng hệ thống giao dịch phân tán.</p>",
      headcount: 2,
      hiredCount: 0,
      status: "published",
      publishedAt: new Date("2026-03-01T00:00:00Z"),
      firstPublishedAt: new Date("2026-03-01T00:00:00Z"),
      deadlineAt: FUTURE_DEADLINE,
    },
    {
      id: FIXTURE.noDomainJobId,
      organizationId: FIXTURE.noDomainVerifiedOrgId,
      title: "Backend Node.js Engineer (No Verified Domain)",
      slug: FIXTURE.noDomainJobSlug,
      level: "middle",
      workingForm: "onsite",
      citySlug: "ha-noi",
      salaryCurrency: "VND",
      salaryType: "gross",
      salaryMin: 25_000_000,
      salaryMax: 35_000_000,
      salaryMinVndGrossEquiv: 25_000_000,
      salaryMaxVndGrossEquiv: 35_000_000,
      descriptionHtml: "<p>Phát triển REST API bằng Node.js.</p>",
      headcount: 1,
      hiredCount: 0,
      status: "published",
      publishedAt: new Date("2026-02-20T00:00:00Z"),
      firstPublishedAt: new Date("2026-02-20T00:00:00Z"),
      deadlineAt: FUTURE_DEADLINE,
    },
    {
      id: FIXTURE.expiredPublishedJobId,
      organizationId: FIXTURE.vnActiveOrgId,
      title: "Expired Published Job (Should Be Hidden From Active Search)",
      slug: FIXTURE.expiredPublishedJobSlug,
      level: "middle",
      workingForm: "remote",
      citySlug: "da-nang",
      descriptionHtml: "<p>Tin quá hạn.</p>",
      headcount: 1,
      hiredCount: 0,
      status: "published",
      publishedAt: new Date("2024-12-01T00:00:00Z"),
      deadlineAt: PAST_DEADLINE,
    },
    {
      id: FIXTURE.filledPublishedJobId,
      organizationId: FIXTURE.vnActiveOrgId,
      title: "Filled Headcount Job (Should Be Hidden From Active Search)",
      slug: FIXTURE.filledPublishedJobSlug,
      level: "senior",
      workingForm: "remote",
      citySlug: "da-nang",
      descriptionHtml: "<p>Tin đủ headcount.</p>",
      headcount: 1,
      hiredCount: 1,
      status: "published",
      publishedAt: new Date("2026-02-15T00:00:00Z"),
      deadlineAt: FUTURE_DEADLINE,
    },
    {
      id: FIXTURE.bannedOrgJobId,
      organizationId: FIXTURE.bannedOrgId,
      title: "Banned Org Active Job (Must Never Appear)",
      slug: FIXTURE.bannedOrgJobSlug,
      level: "senior",
      workingForm: "remote",
      citySlug: "ho-chi-minh",
      descriptionHtml: "<p>Công ty bị khóa.</p>",
      headcount: 1,
      hiredCount: 0,
      status: "published",
      publishedAt: new Date("2026-02-15T00:00:00Z"),
      deadlineAt: FUTURE_DEADLINE,
    },
    {
      id: FIXTURE.pendingModJobId,
      organizationId: FIXTURE.vnActiveOrgId,
      title: "Pending Moderation Job (Must Never Appear)",
      slug: FIXTURE.pendingModJobSlug,
      level: "junior",
      workingForm: "onsite",
      citySlug: "da-nang",
      descriptionHtml: "<p>Chờ duyệt.</p>",
      headcount: 1,
      hiredCount: 0,
      status: "pending_moderation",
      deadlineAt: FUTURE_DEADLINE,
    },
    {
      id: FIXTURE.closedExpiredJobId,
      organizationId: FIXTURE.vnActiveOrgId,
      title: "Closed Expired Job Detail View",
      slug: FIXTURE.closedExpiredJobSlug,
      level: "middle",
      workingForm: "hybrid",
      citySlug: "da-nang",
      descriptionHtml: "<p>Tin đã đóng do hết hạn.</p>",
      headcount: 1,
      hiredCount: 0,
      status: "closed_expired",
      publishedAt: new Date("2025-10-01T00:00:00Z"),
      deadlineAt: PAST_DEADLINE,
    },
    {
      id: FIXTURE.closedFilledJobId,
      organizationId: FIXTURE.vnActiveOrgId,
      title: "Closed Filled Job Detail View",
      slug: FIXTURE.closedFilledJobSlug,
      level: "lead",
      workingForm: "hybrid",
      citySlug: "da-nang",
      descriptionHtml: "<p>Tin đã tuyển đủ.</p>",
      headcount: 1,
      hiredCount: 1,
      status: "closed_filled",
      publishedAt: new Date("2025-11-01T00:00:00Z"),
      deadlineAt: FUTURE_DEADLINE,
    },
    {
      id: FIXTURE.metricsJobId,
      organizationId: FIXTURE.metricsOrgId,
      title: "Metrics Bench Engineer",
      slug: FIXTURE.metricsJobSlug,
      level: "middle",
      workingForm: "hybrid",
      citySlug: "ha-noi",
      descriptionHtml: "<p>Job phục vụ test trust metrics.</p>",
      headcount: 5,
      hiredCount: 0,
      status: "published",
      publishedAt: new Date("2026-01-10T00:00:00Z"),
      deadlineAt: FUTURE_DEADLINE,
    },
    {
      id: FIXTURE.cronExpireJobId,
      organizationId: FIXTURE.metricsOrgId,
      title: "Auto Close Target Job",
      slug: FIXTURE.cronExpireJobSlug,
      level: "junior",
      workingForm: "onsite",
      citySlug: "ha-noi",
      descriptionHtml: "<p>Sẽ bị cron đóng tự động.</p>",
      headcount: 1,
      hiredCount: 0,
      status: "published",
      publishedAt: new Date("2025-01-01T00:00:00Z"),
      deadlineAt: PAST_DEADLINE,
    },
  ]);

  createdJobIds.push(
    FIXTURE.vnDiacriticJobId,
    FIXTURE.noDomainJobId,
    FIXTURE.expiredPublishedJobId,
    FIXTURE.filledPublishedJobId,
    FIXTURE.bannedOrgJobId,
    FIXTURE.pendingModJobId,
    FIXTURE.closedExpiredJobId,
    FIXTURE.closedFilledJobId,
    FIXTURE.metricsJobId,
    FIXTURE.cronExpireJobId
  );

  // Attach Node.js skill to noDomainJob and Rust to bannedOrgJob to test activeJobWhere skill counting
  await db.insert(jobSkills).values([
    {
      jobId: FIXTURE.noDomainJobId,
      skillId: requireSkillId("nodejs"),
      requirementType: "must_have",
    },
    {
      jobId: FIXTURE.bannedOrgJobId,
      skillId: requireSkillId("rust"),
      requirementType: "must_have",
    },
  ]);
});

afterAll(async () => {
  vi.unstubAllEnvs();
  resetInMemoryRateLimitStore();

  try {
    if (createdReportIds.length > 0) {
      await db
        .delete(reportsFeedbacks)
        .where(inArray(reportsFeedbacks.id, createdReportIds));
    }
    if (createdJobIds.length > 0) {
      await db.delete(jobs).where(inArray(jobs.id, createdJobIds));
    }
    if (createdOrgIds.length > 0) {
      await db
        .delete(organizations)
        .where(inArray(organizations.id, createdOrgIds));
    }
    if (createdUserIds.length > 0) {
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }

    // Re-sync cached skill counts back to clean seeded state
    await refreshSkillJobCounts();
  } finally {
    await closeDb();
  }
});

describe("Job search schema URL parsing and serialization", () => {
  it("parses, validates, and round-trips canonical URL parameters", () => {
    const parsed = parseJobSearchParams({
      q: "  Next.js   TypeScript  ",
      skills: ["TypeScript,PostgreSQL", "invalid skill!", "typescript"],
      level: "senior,lead,bogus",
      workingForm: ["remote", "hybrid"],
      city: "HO-CHI-MINH",
      salaryMinVnd: "80000000",
      salaryMaxVnd: "40000000",
      verifiedDomainOnly: "1",
      companySlug: "techviet-labs",
      sort: "salary_desc",
      page: "2",
      pageSize: "15",
    });

    expect(parsed).toEqual({
      q: "Next.js TypeScript",
      skills: ["typescript", "postgresql"],
      level: ["senior", "lead"],
      workingForm: ["remote", "hybrid"],
      city: "ho-chi-minh",
      // Automatically swapped min/max when inverted
      salaryMinVnd: 40_000_000,
      salaryMaxVnd: 80_000_000,
      verifiedDomainOnly: true,
      companySlug: "techviet-labs",
      sort: "salary_desc",
      page: 2,
      pageSize: 15,
    });

    const queryString = serializeJobSearchParams(parsed);
    const roundTripped = parseJobSearchParams(
      Object.fromEntries(new URLSearchParams(queryString).entries())
    );
    expect(roundTripped).toEqual(parsed);
  });
});

describe("Vietnamese FTS + Trigram search, skill aliases, and multi-dimensional filters", () => {
  it("matches unaccented Vietnamese queries and District 1 address without diacritics", async () => {
    const vnResult = await searchPublicJobs({ q: "ky su" });
    expect(vnResult.items.map((j) => j.id)).toContain(FIXTURE.vnDiacriticJobId);

    const district1Result = await searchPublicJobs({ q: "quan 1" });
    const ids = district1Result.items.map((j) => j.id);
    expect(ids).toContain(SEED_JOB_IDS.tvSeniorFullstack);
    expect(ids).toContain(SEED_JOB_IDS.tvMiddleGoBackend);
    expect(ids).not.toContain(SEED_JOB_IDS.tvDraftRustSystems);
  });

  it("tolerates typos via pg_trgm word_similarity and matches skill aliases", async () => {
    const typoTs = await searchPublicJobs({ q: "typscript" });
    expect(typoTs.items.map((j) => j.id)).toContain(SEED_JOB_IDS.tvSeniorFullstack);

    const typoFullstack = await searchPublicJobs({ q: "fulstack" });
    expect(typoFullstack.items.map((j) => j.id)).toContain(SEED_JOB_IDS.tvSeniorFullstack);

    const typoK8s = await searchPublicJobs({ q: "kubernete" });
    const k8sTypoIds = typoK8s.items.map((j) => j.id);
    expect(k8sTypoIds).toContain(SEED_JOB_IDS.tvLeadPlatform);
    expect(k8sTypoIds).toContain(SEED_JOB_IDS.scMiddleDevopsCloud);

    const aliasGo = await searchPublicJobs({ q: "golang" });
    expect(aliasGo.items.map((j) => j.id)).toContain(SEED_JOB_IDS.tvMiddleGoBackend);

    const aliasK8s = await searchPublicJobs({ q: "k8s" });
    const k8sAliasIds = aliasK8s.items.map((j) => j.id);
    expect(k8sAliasIds).toContain(SEED_JOB_IDS.tvLeadPlatform);
    expect(k8sAliasIds).toContain(SEED_JOB_IDS.scMiddleDevopsCloud);
  });

  it("escapes LIKE wildcards and handles malformed punctuation safely without throwing", async () => {
    const pctOnly = await searchPublicJobs({ q: "%" });
    expect(pctOnly.total).toBe(0);

    const underscoreOnly = await searchPublicJobs({ q: "_" });
    expect(underscoreOnly.total).toBe(0);

    const wildcardQuery = await searchPublicJobs({ q: "100%_zz_no_match" });
    expect(wildcardQuery.total).toBe(0);

    const wildcardNode = await searchPublicJobs({ q: "100%_node" });
    expect(Array.isArray(wildcardNode.items)).toBe(true);
    expect(wildcardNode.items.map((j) => j.id)).not.toContain(
      SEED_JOB_IDS.hanoiPendingAiLlm
    );
  });

  it("enforces AND intersection for skills[], multi-value filters, verified domain, and normalized salary overlap", async () => {
    // AND intersection: TypeScript AND PostgreSQL
    const andSkills = await searchPublicJobs({
      skills: ["typescript", "postgresql"],
    });
    expect(andSkills.items.map((j) => j.id)).toEqual([SEED_JOB_IDS.tvSeniorFullstack]);

    // Multi-value workingForm + level + city
    const seniorRemoteHcm = await searchPublicJobs({
      workingForm: ["remote"],
      level: ["senior"],
      city: "ho-chi-minh",
    });
    expect(seniorRemoteHcm.items.map((j) => j.id)).toEqual([
      SEED_JOB_IDS.scSeniorJavaSpring,
    ]);

    // Normalized VND Gross salary overlap >= 60M matches both VND Gross (45-65M) and USD Net (64-96M equiv)
    const salaryMin60M = await searchPublicJobs({
      salaryMinVnd: 60_000_000,
      sort: "salary_desc",
    });
    const highSalaryIds = salaryMin60M.items.map((j) => j.id);
    expect(highSalaryIds).toContain(SEED_JOB_IDS.tvLeadPlatform); // 87.5-125M
    expect(highSalaryIds).toContain(SEED_JOB_IDS.scSeniorJavaSpring); // 64-96M (USD Net)
    expect(highSalaryIds).toContain(SEED_JOB_IDS.tvSeniorFullstack); // 45-65M (VND Gross)
    expect(highSalaryIds).not.toContain(SEED_JOB_IDS.tvMiddleGoBackend); // 32-48M
    expect(highSalaryIds[0]).toBe(SEED_JOB_IDS.tvLeadPlatform);

    // Verified domain filter excludes verified org without verifiedEmailDomains
    const verifiedDomainOnly = await searchPublicJobs({
      verifiedDomainOnly: true,
      pageSize: 50,
    });
    expect(verifiedDomainOnly.items.map((j) => j.id)).not.toContain(
      FIXTURE.noDomainJobId
    );
    expect(verifiedDomainOnly.items.map((j) => j.id)).toContain(
      SEED_JOB_IDS.tvSeniorFullstack
    );
  });

  it("enforces activeJobWhere parity across search, detail, related jobs, skills, and companies", async () => {
    const allActive = await searchPublicJobs({ pageSize: 50 });
    const activeIds = allActive.items.map((j) => j.id);

    // Excluded non-active jobs
    expect(activeIds).not.toContain(SEED_JOB_IDS.hanoiPendingAiLlm);
    expect(activeIds).not.toContain(SEED_JOB_IDS.tvDraftRustSystems);
    expect(activeIds).not.toContain(FIXTURE.expiredPublishedJobId);
    expect(activeIds).not.toContain(FIXTURE.filledPublishedJobId);
    expect(activeIds).not.toContain(FIXTURE.bannedOrgJobId);
    expect(activeIds).not.toContain(FIXTURE.pendingModJobId);
    expect(activeIds).not.toContain(FIXTURE.closedExpiredJobId);
    expect(activeIds).not.toContain(FIXTURE.closedFilledJobId);

    // Detail visibility rules
    expect(await getPublicJobBySlug("techviet-draft-staff-systems-rust")).toBeNull();
    expect(await getPublicJobBySlug("hanoi-ai-labs-middle-ai-llm-python")).toBeNull();
    expect(await getPublicJobBySlug(FIXTURE.pendingModJobSlug)).toBeNull();
    expect(await getPublicJobBySlug(FIXTURE.bannedOrgJobSlug)).toBeNull();

    const activeDetail = await getPublicJobBySlug(
      "techviet-senior-fullstack-nextjs-typescript"
    );
    expect(activeDetail).not.toBeNull();
    expect(activeDetail?.isAcceptingApplications).toBe(true);
    expect(activeDetail?.screeningQuestions.length).toBeGreaterThanOrEqual(1);
    expect(activeDetail?.organization.hasVerifiedDomain).toBe(true);
    expect(activeDetail?.organization.trustMetrics?.sampleQualified).toBe(true);

    const closedExpiredDetail = await getPublicJobBySlug(FIXTURE.closedExpiredJobSlug);
    expect(closedExpiredDetail).not.toBeNull();
    expect(closedExpiredDetail?.isAcceptingApplications).toBe(false);

    const closedFilledDetail = await getPublicJobBySlug(FIXTURE.closedFilledJobSlug);
    expect(closedFilledDetail).not.toBeNull();
    expect(closedFilledDetail?.isAcceptingApplications).toBe(false);

    const filledPublishedDetail = await getPublicJobBySlug(FIXTURE.filledPublishedJobSlug);
    expect(filledPublishedDetail).not.toBeNull();
    expect(filledPublishedDetail?.isAcceptingApplications).toBe(false);

    // Related active jobs
    const related = await getRelatedActiveJobs({
      jobId: SEED_JOB_IDS.tvSeniorFullstack,
      citySlug: "ho-chi-minh",
      skillIds: [requireSkillId("typescript"), requireSkillId("postgresql")],
      limit: 4,
    });
    expect(related.length).toBeGreaterThan(0);
    expect(related.map((j) => j.id)).not.toContain(SEED_JOB_IDS.tvSeniorFullstack);
    expect(related.map((j) => j.id)).not.toContain(FIXTURE.bannedOrgJobId);

    // Skill counts strictly exclude draft, pending org, and banned org jobs
    const skillCounts = await listSkillsWithActiveCounts();
    const rustSkill = skillCounts.find((s) => s.canonicalSlug === "rust");
    const pythonSkill = skillCounts.find((s) => s.canonicalSlug === "python");
    const tsSkill = skillCounts.find((s) => s.canonicalSlug === "typescript");
    expect(rustSkill?.activeJobsCount).toBe(0);
    expect(pythonSkill?.activeJobsCount).toBe(0);
    expect(tsSkill?.activeJobsCount).toBeGreaterThanOrEqual(4);

    const k8sSkill = await getSkillBySlug("kubernetes");
    expect(k8sSkill?.aliases).toContain("k8s");

    // Homepage stats
    const stats = await getHomepageStats();
    expect(stats.activeJobsCount).toBeGreaterThanOrEqual(8);
    expect(stats.verifiedOrgsCount).toBeGreaterThanOrEqual(2);
    expect(stats.avgResponseRate).not.toBeNull();
    expect(stats.medianResponseHours).not.toBeNull();

    // Companies directory & detail
    const companies = await listVerifiedCompanies({ pageSize: 50 });
    const companySlugs = companies.items.map((c) => c.slug);
    expect(companySlugs).toContain("techviet-labs");
    expect(companySlugs).toContain("saigoncloud");
    expect(companySlugs).not.toContain("hanoi-ai-labs");
    expect(companySlugs).not.toContain(`test-banned-${TEST_RUN_ID}`);

    const filteredCompanies = await listVerifiedCompanies({
      q: "SaigonCloud",
      city: "ho-chi-minh",
      model: "outsourcing",
    });
    expect(filteredCompanies.items.map((c) => c.slug)).toEqual(["saigoncloud"]);
    expect(filteredCompanies.items[0]?.activeJobsCount).toBe(3);

    const techviet = await getPublicCompanyBySlug("techviet-labs");
    expect(techviet).not.toBeNull();
    expect(techviet?.activeJobsCount).toBe(5);
    expect(techviet?.activeJobs.map((j) => j.id)).not.toContain(
      SEED_JOB_IDS.tvDraftRustSystems
    );
    expect(await getPublicCompanyBySlug("hanoi-ai-labs")).toBeNull();
  });
});

describe("reportJobAction persistence and validation", () => {
  it("persists a job scam report into reports_feedbacks and rejects invalid payloads", async () => {
    hoisted.currentHeaders = new Headers({
      "x-vercel-forwarded-for": `203.0.113.42`,
    });

    const invalidRes = await reportJobAction({
      jobId: SEED_JOB_IDS.tvSeniorFullstack,
      type: "scam_job",
      description: "short",
    });
    expect(invalidRes.ok).toBe(false);

    const validRes = await reportJobAction({
      jobId: SEED_JOB_IDS.tvSeniorFullstack,
      type: "scam_job",
      description: "Tin đăng có dấu hiệu yêu cầu đặt cọc phí hồ sơ không minh bạch.",
      reporterEmail: "candidate@example.com",
    });
    expect(validRes.ok).toBe(true);
    if (validRes.ok) {
      createdReportIds.push(validRes.reportId);
      const [row] = await db
        .select()
        .from(reportsFeedbacks)
        .where(eq(reportsFeedbacks.id, validRes.reportId))
        .limit(1);
      expect(row?.type).toBe("scam_job");
      expect(row?.targetType).toBe("job");
      expect(row?.targetId).toBe(SEED_JOB_IDS.tvSeniorFullstack);
      expect(row?.status).toBe("open");
    }
  });
});

describe("Trust Metrics recomputation, auto-close expired jobs, skill cache, and Daily Cron", () => {
  it("computes 90d response rate, PERCENTILE_CONT median hours, excludes instant self-withdraws, and enforces sample_qualified >= 5", async () => {
    const now = new Date("2026-06-15T12:00:00Z");
    const hourMs = 60 * 60 * 1000;
    const baseCreatedAt = new Date(now.getTime() - 10 * 24 * hourMs);

    // Create 6 test candidate users for distinct applications
    const candidateIds = Array.from({ length: 6 }, () => randomUUID());
    createdUserIds.push(...candidateIds);

    await db.insert(users).values(
      candidateIds.map((id, idx) => ({
        id,
        email: `metrics-cand-${idx}-${TEST_RUN_ID}@example.com`,
        name: `Metrics Candidate ${idx}`,
        emailVerified: true,
      }))
    );

    // Insert 4 valid applications (3 responded: 10h, 12h, 20h; 1 unresponded)
    // + 1 instant self-withdraw (<24h, no response) which MUST be excluded from denominator
    await db.insert(applications).values([
      {
        jobId: FIXTURE.metricsJobId,
        organizationId: FIXTURE.metricsOrgId,
        candidateUserId: candidateIds[0]!,
        lifecycleState: "active",
        createdAt: baseCreatedAt,
        firstRespondedAt: new Date(baseCreatedAt.getTime() + 10 * hourMs),
      },
      {
        jobId: FIXTURE.metricsJobId,
        organizationId: FIXTURE.metricsOrgId,
        candidateUserId: candidateIds[1]!,
        lifecycleState: "active",
        createdAt: baseCreatedAt,
        firstRespondedAt: new Date(baseCreatedAt.getTime() + 12 * hourMs),
      },
      {
        jobId: FIXTURE.metricsJobId,
        organizationId: FIXTURE.metricsOrgId,
        candidateUserId: candidateIds[2]!,
        lifecycleState: "rejected",
        createdAt: baseCreatedAt,
        firstRespondedAt: new Date(baseCreatedAt.getTime() + 20 * hourMs),
        closedAt: new Date(baseCreatedAt.getTime() + 24 * hourMs),
      },
      {
        jobId: FIXTURE.metricsJobId,
        organizationId: FIXTURE.metricsOrgId,
        candidateUserId: candidateIds[3]!,
        lifecycleState: "active",
        createdAt: baseCreatedAt,
        firstRespondedAt: null,
      },
      {
        // Instant self-withdraw after 2 hours with no employer response -> excluded!
        jobId: FIXTURE.metricsJobId,
        organizationId: FIXTURE.metricsOrgId,
        candidateUserId: candidateIds[4]!,
        lifecycleState: "withdrawn",
        createdAt: baseCreatedAt,
        firstRespondedAt: null,
        closedAt: new Date(baseCreatedAt.getTime() + 2 * hourMs),
      },
    ]);

    await recomputeCompanyTrustMetrics({
      organizationIds: [FIXTURE.metricsOrgId],
      now,
    });

    const [metricsWith4] = await db
      .select()
      .from(companyTrustMetrics)
      .where(eq(companyTrustMetrics.organizationId, FIXTURE.metricsOrgId));

    expect(metricsWith4?.totalApps90d).toBe(4);
    expect(metricsWith4?.respondedApps14d90d).toBe(3);
    expect(metricsWith4?.sampleQualified).toBe(false);

    // Add 5th valid application responded in 24h -> [10h, 12h, 20h, 24h], 4/5 = 80.00%, median = 16.0h
    await db.insert(applications).values({
      jobId: FIXTURE.metricsJobId,
      organizationId: FIXTURE.metricsOrgId,
      candidateUserId: candidateIds[5]!,
      lifecycleState: "active",
      createdAt: baseCreatedAt,
      firstRespondedAt: new Date(baseCreatedAt.getTime() + 24 * hourMs),
    });

    await recomputeCompanyTrustMetrics({
      organizationIds: [FIXTURE.metricsOrgId, SEED_ORG_IDS.techvietLabs],
      now,
    });

    const [metricsWith5] = await db
      .select()
      .from(companyTrustMetrics)
      .where(eq(companyTrustMetrics.organizationId, FIXTURE.metricsOrgId));

    expect(metricsWith5?.totalApps90d).toBe(5);
    expect(metricsWith5?.respondedApps14d90d).toBe(4);
    expect(metricsWith5?.sampleQualified).toBe(true);
    expect(metricsWith5?.responseRate90d).toBe("80.00");
    expect(metricsWith5?.medianResponseHours90d).toBe("16.0");

    // Seeded TechViet Labs demo metrics (0 real apps) are preserved when overwriteZeroApps = false
    const [techvietMetrics] = await db
      .select()
      .from(companyTrustMetrics)
      .where(eq(companyTrustMetrics.organizationId, SEED_ORG_IDS.techvietLabs));
    expect(techvietMetrics?.totalApps90d).toBe(48);
    expect(techvietMetrics?.responseRate90d).toBe("93.75");
  });

  it("auto-closes expired published jobs and refreshes skills.jobs_count_cached via activeJobWhere", async () => {
    const closeResult = await autoCloseExpiredJobs(new Date("2026-06-15T12:00:00Z"));
    expect(closeResult.closedJobIds).toContain(FIXTURE.cronExpireJobId);
    expect(closeResult.closedJobIds).not.toContain(SEED_JOB_IDS.tvSeniorFullstack);

    const [closedJob] = await db
      .select({ status: jobs.status })
      .from(jobs)
      .where(eq(jobs.id, FIXTURE.cronExpireJobId));
    expect(closedJob?.status).toBe("closed_expired");

    const [stillPublishedJob] = await db
      .select({ status: jobs.status })
      .from(jobs)
      .where(eq(jobs.id, SEED_JOB_IDS.tvSeniorFullstack));
    expect(stillPublishedJob?.status).toBe("published");

    await refreshSkillJobCounts();

    const [rustRow] = await db
      .select({ jobsCountCached: skills.jobsCountCached })
      .from(skills)
      .where(eq(skills.canonicalSlug, "rust"));
    expect(rustRow?.jobsCountCached).toBe(0);

    const [tsRow] = await db
      .select({ jobsCountCached: skills.jobsCountCached })
      .from(skills)
      .where(eq(skills.canonicalSlug, "typescript"));
    expect(tsRow?.jobsCountCached).toBeGreaterThanOrEqual(4);
  });

  it("protects /api/cron/daily with timing-safe Bearer CRON_SECRET and returns 200 summary", async () => {
    const secret = "super-secret-cron-token-2026-vnitjobs";
    vi.stubEnv("CRON_SECRET", secret);

    const noAuthRes = await cronDailyGet(new Request("http://localhost:3000/api/cron/daily"));
    expect(noAuthRes.status).toBe(401);

    const badAuthRes = await cronDailyPost(
      new Request("http://localhost:3000/api/cron/daily", {
        method: "POST",
        headers: { authorization: "Bearer wrong-secret-token-0000" },
      })
    );
    expect(badAuthRes.status).toBe(401);

    const okRes = await cronDailyGet(
      new Request("http://localhost:3000/api/cron/daily", {
        headers: { authorization: `Bearer ${secret}` },
      })
    );
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as {
      ok: boolean;
      expiredJobs: { closedCount: number };
      trustMetrics: { organizationsProcessed: number };
      skillCounts: { totalSkills: number };
    };
    expect(body.ok).toBe(true);
    expect(typeof body.expiredJobs.closedCount).toBe("number");
    expect(body.trustMetrics.organizationsProcessed).toBeGreaterThanOrEqual(2);
    expect(body.skillCounts.totalSkills).toBeGreaterThanOrEqual(40);

    // Production without CRON_SECRET returns 503
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("BETTER_AUTH_SECRET", "prod-test-strong-secret-0123456789abcdef0123456789abcdef");
    vi.stubEnv("REVIEW_PEPPER_SECRET", "prod-test-review-pepper-fedcba9876543210fedcba9876543210");
    vi.stubEnv("ALLOW_LOCAL_PROD_SMOKE", "true");
    vi.stubEnv("CRON_SECRET", "");
    const prodUnsetRes = await cronDailyGet(
      new Request("http://localhost:3000/api/cron/daily", {
        headers: { authorization: `Bearer ${secret}` },
      })
    );
    expect(prodUnsetRes.status).toBe(503);

    vi.unstubAllEnvs();
  });
});
