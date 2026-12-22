// @vitest-environment node
import crypto from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const requestHeaderState = {
  headers: new Headers(),
};

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => requestHeaderState.headers),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import { POST as authPost } from "@/app/api/auth/[...all]/route";
import { POST as exportCvPdfRoute } from "@/app/api/candidate/cvs/export-pdf/route";
import { closeDb, db } from "@/db";
import {
  candidateCvs,
  candidateProfiles,
  jobs,
  jobSkills,
  organizations,
  savedJobs,
  skills,
  users,
} from "@/db/schema";
import { saveBuiltCvToVaultAction } from "@/features/candidate/cvs/actions";
import {
  getActiveJobForCvTailor,
  getCvBuilderInitialData,
  saveBuiltCvToVault,
} from "@/features/candidate/cvs/builder-service";
import type { CvBuilderExportInput, CvBuilderSaveInput } from "@/features/candidate/cvs/builder-types";
import {
  CandidateCvServiceError,
  listCandidateCvs,
  uploadCandidateCv,
} from "@/features/candidate/cvs/service";
import { upsertCandidateProfile } from "@/features/candidate/profile/service";
import {
  CV_TEMPLATE_IDS,
  MAX_CV_BUILDER_BODY_BYTES,
  MAX_CV_COUNT_PER_CANDIDATE,
  PDF_INLINE_CSP_HEADER,
  type CvTemplateId,
} from "@/lib/constants";
import { generateCandidateProfilePdf } from "@/lib/pdf-generator";
import { scanPdfBuffer } from "@/lib/pdf-scanner";
import { resetInMemoryRateLimitStore } from "@/lib/rate-limit";
import { deletePrivateObject, getPrivateObject } from "@/lib/storage";

const TEST_RUN_ID = crypto.randomUUID().slice(0, 8);
const createdUserIds: string[] = [];
const createdOrgIds: string[] = [];
const createdSkillIds: string[] = [];
const createdStorageKeys = new Set<string>();

function extractCookieHeader(response: Response): string {
  const setCookies = response.headers.getSetCookie();
  return setCookies.map((cookie) => cookie.split(";")[0] ?? "").join("; ");
}

async function signUpTestCandidate(tag: string, fullName: string) {
  const email = `v212-cvb-${TEST_RUN_ID}-${tag}@vnitjobs.me`;
  const password = `StrongPass!${TEST_RUN_ID}88`;
  const response = await authPost(
    new Request("http://localhost:3000/api/auth/sign-up/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
      },
      body: JSON.stringify({
        email,
        password,
        name: fullName,
      }),
    })
  );

  expect(response.status).toBe(200);
  const payload = (await response.json()) as {
    user: { id: string; email: string; name: string };
  };
  createdUserIds.push(payload.user.id);

  const cookieHeader = extractCookieHeader(response);
  expect(cookieHeader).toContain("better-auth.session_token=");

  return {
    user: payload.user,
    cookieHeader,
    headers: new Headers({
      cookie: cookieHeader,
      "x-forwarded-for": "203.113.152.212",
      "user-agent": "Vitest-v212-CvBuilder/1.0",
    }),
  };
}

function makeSampleBuilderDraft(
  overrides?: Partial<CvBuilderSaveInput>
): CvBuilderSaveInput {
  return {
    templateId: "modern_tech",
    label: "CV Senior Backend — VNPay Tech",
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
      fullName: "Nguyễn Minh Quân",
      headline: "Senior Backend Engineer · TypeScript & PostgreSQL",
      email: "minhquan.dev@example.com",
      phone: "0909123456",
      location: "TP. Hồ Chí Minh",
      githubUrl: "https://github.com/minhquan-dev",
      linkedinUrl: "https://linkedin.com/in/minhquan-dev",
      portfolioUrl: "https://minhquan.dev",
    },
    summary:
      "Kỹ sư hệ thống phân tán với 6 năm kinh nghiệm tối ưu hóa PostgreSQL và microservices, giảm độ trễ 42% cho 1.5 triệu người dùng.",
    skills: [
      { id: "skill-0", label: "TypeScript", years: 5, included: true },
      { id: "skill-1", label: "PostgreSQL", years: 6, included: true },
      { id: "skill-2", label: "Next.js", years: 4, included: true },
      { id: "skill-3", label: "Docker", years: 4, included: true },
      { id: "skill-4", label: "Redis", years: 3, included: true },
    ],
    workExperience: [
      {
        id: "work-0",
        company: "Công ty Cổ phần Công nghệ Việt",
        role: "Senior Backend Engineer",
        period: "2022 – Hiện tại",
        summary: "Thiết kế API thanh toán đạt 3.000 req/s và tối ưu truy vấn giảm 45% CPU.",
        included: true,
      },
    ],
    projects: [
      {
        id: "project-0",
        name: "Hệ thống Tìm việc IT Việt Nam",
        role: "Tech Lead",
        techStack: "Next.js, Drizzle ORM, PostgreSQL, Redis",
        summary: "Xây dựng kiến trúc multi-tenant với độ sẵn sàng 99.95%.",
        url: "https://github.com/minhquan-dev/vnitjobs",
        included: true,
      },
    ],
    education: [
      {
        id: "edu-0",
        school: "Đại học Bách Khoa TP.HCM",
        degree: "Kỹ sư Khoa học Máy tính",
        period: "Tốt nghiệp 2020",
        included: true,
      },
    ],
    certificates: [
      { id: "cert-0", text: "AWS Certified Solutions Architect (2024)", included: true },
    ],
    languages: [{ id: "lang-0", text: "Tiếng Anh (IELTS 7.5)", included: true }],
    ...overrides,
  };
}

function makeSampleExportPayload(
  overrides?: Partial<CvBuilderExportInput>
): CvBuilderExportInput {
  const draft = makeSampleBuilderDraft();
  return {
    templateId: draft.templateId,
    label: draft.label,
    sections: draft.sections,
    contact: draft.contact,
    summary: draft.summary,
    skills: draft.skills,
    workExperience: draft.workExperience,
    projects: draft.projects,
    education: draft.education,
    certificates: draft.certificates,
    languages: draft.languages,
    ...overrides,
  };
}

async function createTestSkill(tag: string, name: string, aliases: string[]) {
  const slug = `v212-${TEST_RUN_ID}-${tag}`;
  const [skill] = await db
    .insert(skills)
    .values({
      name,
      canonicalSlug: slug,
      category: "framework",
      aliases,
    })
    .returning();
  if (!skill) {
    throw new Error(`Failed to create test skill ${slug}`);
  }
  createdSkillIds.push(skill.id);
  return skill;
}

describe("v2.12 · IT CV Builder Service, Vault Cap, Tailor Active-Job Filter & Ephemeral PDF Export", () => {
  beforeEach(() => {
    resetInMemoryRateLimitStore();
    requestHeaderState.headers = new Headers();
  });

  afterAll(async () => {
    for (const key of createdStorageKeys) {
      await deletePrivateObject(key);
    }
    if (createdOrgIds.length > 0) {
      await db.delete(organizations).where(inArray(organizations.id, createdOrgIds));
    }
    if (createdSkillIds.length > 0) {
      await db.delete(skills).where(inArray(skills.id, createdSkillIds));
    }
    if (createdUserIds.length > 0) {
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    await closeDb();
  });

  it("saves all 3 CV Builder templates to Vault with extracted Vietnamese text and leaves candidate_profiles bio & headline completely untouched", async () => {
    const candidate = await signUpTestCandidate("templates", "Nguyễn Minh Quân");

    const originalHeadline = "Principal Systems Architect (Original Profile Headline)";
    const originalBio = "Hồ sơ gốc tuyệt đối không được ghi đè bởi CV Builder.";

    await upsertCandidateProfile(candidate.user.id, {
      headline: originalHeadline,
      bio: originalBio,
      preferredCitySlug: "ho-chi-minh",
      skills: [{ name: "TypeScript", years: 5 }],
    });

    for (const templateId of CV_TEMPLATE_IDS) {
      const saved = await saveBuiltCvToVault(
        candidate.user.id,
        makeSampleBuilderDraft({
          templateId,
          label: `CV Mẫu ${templateId} — Tiếng Việt`,
          contact: {
            fullName: "Nguyễn Minh Quân",
            headline: `Custom Tailored Headline (${templateId})`,
            email: "minhquan.dev@example.com",
            phone: "0909123456",
            location: "TP. Hồ Chí Minh",
            githubUrl: "https://github.com/minhquan-dev",
            linkedinUrl: null,
            portfolioUrl: null,
          },
          summary: `Bản tóm tắt riêng cho mẫu ${templateId} với hệ thống tiếng Việt.`,
        })
      );

      createdStorageKeys.add(saved.storageKey);

      expect(saved.source).toBe("generated_profile");
      expect(saved.hasExtractedText).toBe(true);
      expect(saved.label).toBe(`CV Mẫu ${templateId} — Tiếng Việt`);

      const storedBytes = await getPrivateObject(saved.storageKey);
      expect(storedBytes).not.toBeNull();
      expect(scanPdfBuffer(storedBytes!).safe).toBe(true);

      const [cvRow] = await db
        .select({ extractedText: candidateCvs.extractedText })
        .from(candidateCvs)
        .where(eq(candidateCvs.id, saved.id))
        .limit(1);
      expect(cvRow?.extractedText).toContain("Nguyễn Minh Quân");
      expect(cvRow?.extractedText).toContain(`Custom Tailored Headline (${templateId})`);
    }

    const vaultItems = await listCandidateCvs(candidate.user.id);
    expect(vaultItems).toHaveLength(3);

    // Verify Server Action wrapper saves cleanly as a 4th CV with 1-param contract
    requestHeaderState.headers = candidate.headers;
    const actionResult = await saveBuiltCvToVaultAction(
      makeSampleBuilderDraft({
        templateId: "compact_senior",
        label: "CV Action Lưu Kho",
        setAsDefault: true,
      })
    );
    expect(actionResult.ok).toBe(true);
    if (actionResult.ok) {
      createdStorageKeys.add(actionResult.cv.storageKey);
      expect(actionResult.cv.source).toBe("generated_profile");
      expect(actionResult.cv.isDefault).toBe(true);
    }

    // Verify candidate_profiles bio & headline were NEVER mutated
    const [profileAfter] = await db
      .select({
        headline: candidateProfiles.headline,
        bio: candidateProfiles.bio,
      })
      .from(candidateProfiles)
      .where(eq(candidateProfiles.userId, candidate.user.id))
      .limit(1);

    expect(profileAfter?.headline).toBe(originalHeadline);
    expect(profileAfter?.bio).toBe(originalBio);
  });

  it("enforces atomic 5-CV cap (409 CV_LIMIT_REACHED) when Vault already has 5 CVs", async () => {
    const candidate = await signUpTestCandidate("cap5", "Trần Thị Lan Anh");
    const seedPdf = await generateCandidateProfilePdf({
      fullName: "Trần Thị Lan Anh",
      headline: "Software Engineer",
      skills: ["TypeScript"],
    });

    for (let i = 1; i <= MAX_CV_COUNT_PER_CANDIDATE; i += 1) {
      const uploaded = await uploadCandidateCv(candidate.user.id, {
        buffer: seedPdf,
        originalFilename: `seed-${i}.pdf`,
        label: `CV Seed ${i}`,
      });
      createdStorageKeys.add(uploaded.storageKey);
    }

    expect(await listCandidateCvs(candidate.user.id)).toHaveLength(MAX_CV_COUNT_PER_CANDIDATE);

    await expect(
      saveBuiltCvToVault(candidate.user.id, makeSampleBuilderDraft({ label: "CV Thứ 6 Bị Chặn" }))
    ).rejects.toSatisfy((error: unknown) => {
      return (
        error instanceof CandidateCvServiceError &&
        error.statusCode === 409 &&
        error.code === "CV_LIMIT_REACHED"
      );
    });

    // Server Action also surfaces 409 CV_LIMIT_REACHED cleanly
    requestHeaderState.headers = candidate.headers;
    const actionRes = await saveBuiltCvToVaultAction(
      makeSampleBuilderDraft({ label: "CV Thứ 6 Action" })
    );
    expect(actionRes.ok).toBe(false);
    if (!actionRes.ok) {
      expect(actionRes.statusCode).toBe(409);
      expect(actionRes.code).toBe("CV_LIMIT_REACHED");
    }

    expect(await listCandidateCvs(candidate.user.id)).toHaveLength(MAX_CV_COUNT_PER_CANDIDATE);
  });

  it("filters getActiveJobForCvTailor strictly via activeJobWhere SSOT (returns active job + skill aliases; null for paused, expired, and banned org)", async () => {
    const now = new Date();
    const futureDeadline = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
    const pastDeadline = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const [verifiedOrg] = await db
      .insert(organizations)
      .values({
        name: `V212 Active Corp ${TEST_RUN_ID}`,
        slug: `v212-active-org-${TEST_RUN_ID}`,
        verificationStatus: "verified",
      })
      .returning();
    if (!verifiedOrg) throw new Error("Failed to insert verifiedOrg");
    createdOrgIds.push(verifiedOrg.id);

    const [bannedOrg] = await db
      .insert(organizations)
      .values({
        name: `V212 Banned Corp ${TEST_RUN_ID}`,
        slug: `v212-banned-org-${TEST_RUN_ID}`,
        verificationStatus: "verified",
        bannedAt: new Date(now.getTime() - 60_000),
        banReason: "Policy violation",
      })
      .returning();
    if (!bannedOrg) throw new Error("Failed to insert bannedOrg");
    createdOrgIds.push(bannedOrg.id);

    const skillGo = await createTestSkill("golang", "Golang", ["Go", "Golang", "go-lang"]);
    const skillK8s = await createTestSkill("k8s", "Kubernetes", ["K8s", "kube"]);

    const [activeJob] = await db
      .insert(jobs)
      .values({
        organizationId: verifiedOrg.id,
        title: "Senior Platform Engineer",
        slug: `v212-active-job-${TEST_RUN_ID}`,
        level: "senior",
        workingForm: "hybrid",
        citySlug: "ho-chi-minh",
        descriptionHtml: "<p>Build resilient platform infrastructure.</p>",
        status: "published",
        publishedAt: now,
        firstPublishedAt: now,
        deadlineAt: futureDeadline,
        headcount: 2,
        hiredCount: 0,
      })
      .returning();
    if (!activeJob) throw new Error("Failed to insert activeJob");

    await db.insert(jobSkills).values([
      { jobId: activeJob.id, skillId: skillGo.id, requirementType: "must_have" },
      { jobId: activeJob.id, skillId: skillK8s.id, requirementType: "nice_to_have" },
    ]);

    const [pausedJob] = await db
      .insert(jobs)
      .values({
        organizationId: verifiedOrg.id,
        title: "Paused Backend Role",
        slug: `v212-paused-job-${TEST_RUN_ID}`,
        level: "middle",
        workingForm: "remote",
        citySlug: "ha-noi",
        descriptionHtml: "<p>Paused role.</p>",
        status: "paused",
        pausedByEmployer: true,
        publishedAt: now,
        firstPublishedAt: now,
        deadlineAt: futureDeadline,
      })
      .returning();
    if (!pausedJob) throw new Error("Failed to insert pausedJob");

    const [expiredJob] = await db
      .insert(jobs)
      .values({
        organizationId: verifiedOrg.id,
        title: "Expired Frontend Role",
        slug: `v212-expired-job-${TEST_RUN_ID}`,
        level: "senior",
        workingForm: "onsite",
        citySlug: "da-nang",
        descriptionHtml: "<p>Expired role.</p>",
        status: "published",
        publishedAt: new Date(now.getTime() - 20 * 24 * 60 * 60 * 1000),
        firstPublishedAt: new Date(now.getTime() - 20 * 24 * 60 * 60 * 1000),
        deadlineAt: pastDeadline,
      })
      .returning();
    if (!expiredJob) throw new Error("Failed to insert expiredJob");

    const [bannedOrgJob] = await db
      .insert(jobs)
      .values({
        organizationId: bannedOrg.id,
        title: "Banned Org Role",
        slug: `v212-banned-job-${TEST_RUN_ID}`,
        level: "senior",
        workingForm: "remote",
        citySlug: "ho-chi-minh",
        descriptionHtml: "<p>Should be invisible.</p>",
        status: "published",
        publishedAt: now,
        firstPublishedAt: now,
        deadlineAt: futureDeadline,
      })
      .returning();
    if (!bannedOrgJob) throw new Error("Failed to insert bannedOrgJob");

    const foundActive = await getActiveJobForCvTailor(activeJob.slug, now);
    expect(foundActive).not.toBeNull();
    expect(foundActive?.id).toBe(activeJob.id);
    expect(foundActive?.organizationName).toBe(verifiedOrg.name);
    expect(foundActive?.skills).toHaveLength(2);
    expect(foundActive?.skills).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "Golang",
          canonicalSlug: skillGo.canonicalSlug,
          aliases: ["Go", "Golang", "go-lang"],
          requirementType: "must_have",
        }),
        expect.objectContaining({
          name: "Kubernetes",
          canonicalSlug: skillK8s.canonicalSlug,
          aliases: ["K8s", "kube"],
          requirementType: "nice_to_have",
        }),
      ])
    );

    expect(await getActiveJobForCvTailor(pausedJob.slug, now)).toBeNull();
    expect(await getActiveJobForCvTailor(expiredJob.slug, now)).toBeNull();
    expect(await getActiveJobForCvTailor(bannedOrgJob.slug, now)).toBeNull();
  });

  it("populates getCvBuilderInitialData with saved active jobs, resolves skill names, and flags requestedJobUnavailable for inactive slug", async () => {
    const candidate = await signUpTestCandidate("init-data", "Lê Văn Hùng");
    const now = new Date();
    const futureDeadline = new Date(now.getTime() + 21 * 24 * 60 * 60 * 1000);

    const skillTs = await createTestSkill("ts-init", "TypeScript Pro", ["TS", "TypeScript"]);

    await upsertCandidateProfile(candidate.user.id, {
      headline: "Fullstack Engineer",
      bio: "Xây dựng sản phẩm SaaS hiệu năng cao.",
      preferredCitySlug: "ho-chi-minh",
      skills: [{ slug: skillTs.canonicalSlug, years: 4 }],
    });

    const [org] = await db
      .insert(organizations)
      .values({
        name: `V212 Picker Org ${TEST_RUN_ID}`,
        slug: `v212-picker-org-${TEST_RUN_ID}`,
        verificationStatus: "verified",
      })
      .returning();
    if (!org) throw new Error("Failed to create picker org");
    createdOrgIds.push(org.id);

    const [savedActiveJob] = await db
      .insert(jobs)
      .values({
        organizationId: org.id,
        title: "Senior Fullstack TypeScript",
        slug: `v212-saved-active-${TEST_RUN_ID}`,
        level: "senior",
        workingForm: "hybrid",
        citySlug: "ho-chi-minh",
        descriptionHtml: "<p>Active saved job.</p>",
        status: "published",
        publishedAt: now,
        firstPublishedAt: now,
        deadlineAt: futureDeadline,
      })
      .returning();
    if (!savedActiveJob) throw new Error("Failed to create savedActiveJob");

    await db.insert(jobSkills).values({
      jobId: savedActiveJob.id,
      skillId: skillTs.id,
      requirementType: "must_have",
    });

    const [savedPausedJob] = await db
      .insert(jobs)
      .values({
        organizationId: org.id,
        title: "Paused Saved Job",
        slug: `v212-saved-paused-${TEST_RUN_ID}`,
        level: "middle",
        workingForm: "remote",
        citySlug: "ha-noi",
        descriptionHtml: "<p>Paused saved job.</p>",
        status: "paused",
        pausedByEmployer: true,
        publishedAt: now,
        firstPublishedAt: now,
        deadlineAt: futureDeadline,
      })
      .returning();
    if (!savedPausedJob) throw new Error("Failed to create savedPausedJob");

    await db.insert(savedJobs).values([
      { candidateUserId: candidate.user.id, jobId: savedActiveJob.id },
      { candidateUserId: candidate.user.id, jobId: savedPausedJob.id },
    ]);

    const inactiveResult = await getCvBuilderInitialData(candidate.user.id, {
      jobSlug: savedPausedJob.slug,
      templateId: "classic_jake" as CvTemplateId,
      now,
    });

    expect(inactiveResult.requestedJobUnavailable).toBe(true);
    expect(inactiveResult.initialJobSlug).toBeNull();
    expect(inactiveResult.hasProfileContent).toBe(true);
    expect(inactiveResult.cvCount).toBe(0);
    expect(inactiveResult.vaultLimit).toBe(MAX_CV_COUNT_PER_CANDIDATE);
    expect(inactiveResult.initialDraft.templateId).toBe("classic_jake");
    expect(inactiveResult.initialDraft.skills[0]?.label).toBe("TypeScript Pro");
    expect(inactiveResult.tailorJobs).toHaveLength(1);
    expect(inactiveResult.tailorJobs[0]?.slug).toBe(savedActiveJob.slug);
    expect(inactiveResult.tailorJobs[0]?.isSaved).toBe(true);
    expect(inactiveResult.tailorJobs[0]?.skills[0]?.aliases).toEqual(["TS", "TypeScript"]);

    // When requesting the active saved job slug, requestedJobUnavailable is false and no duplicate is created
    const activeResult = await getCvBuilderInitialData(candidate.user.id, {
      jobSlug: savedActiveJob.slug,
      now,
    });
    expect(activeResult.requestedJobUnavailable).toBe(false);
    expect(activeResult.initialJobSlug).toBe(savedActiveJob.slug);
    expect(activeResult.tailorJobs).toHaveLength(1);
    expect(activeResult.tailorJobs[0]?.isSaved).toBe(true);
  });

  it("POST /api/candidate/cvs/export-pdf blocks cross-site origin (403), >64KB payload (413), javascript: URL (400), and downloads 200 PDF even when Vault is full (5/5)", async () => {
    const candidate = await signUpTestCandidate("export-api", "Phạm Gia Bảo");
    const seedPdf = await generateCandidateProfilePdf({
      fullName: "Phạm Gia Bảo",
      headline: "DevOps Engineer",
      skills: ["Docker"],
    });

    // Fill candidate Vault to 5/5 CVs
    for (let i = 1; i <= MAX_CV_COUNT_PER_CANDIDATE; i += 1) {
      const uploaded = await uploadCandidateCv(candidate.user.id, {
        buffer: seedPdf,
        originalFilename: `full-vault-${i}.pdf`,
        label: `CV Full ${i}`,
      });
      createdStorageKeys.add(uploaded.storageKey);
    }
    expect(await listCandidateCvs(candidate.user.id)).toHaveLength(MAX_CV_COUNT_PER_CANDIDATE);

    // 1. Cross-site origin -> 403 INVALID_ORIGIN
    const csrfRes = await exportCvPdfRoute(
      new NextRequest("http://localhost:3000/api/candidate/cvs/export-pdf", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://evil.example.com",
          cookie: candidate.cookieHeader,
        },
        body: JSON.stringify(makeSampleExportPayload()),
      })
    );
    expect(csrfRes.status).toBe(403);
    expect(csrfRes.headers.get("cache-control")).toBe("private, no-store");
    const csrfPayload = (await csrfRes.json()) as { code: string };
    expect(csrfPayload.code).toBe("INVALID_ORIGIN");

    // 2. Oversized body (> 64 KB) -> 413 PAYLOAD_TOO_LARGE
    const oversizedBody = JSON.stringify({
      ...makeSampleExportPayload(),
      summary: "A".repeat(MAX_CV_BUILDER_BODY_BYTES + 1024),
    });
    const tooLargeRes = await exportCvPdfRoute(
      new NextRequest("http://localhost:3000/api/candidate/cvs/export-pdf", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
          cookie: candidate.cookieHeader,
        },
        body: oversizedBody,
      })
    );
    expect(tooLargeRes.status).toBe(413);
    expect(tooLargeRes.headers.get("cache-control")).toBe("private, no-store");
    const tooLargePayload = (await tooLargeRes.json()) as { code: string };
    expect(tooLargePayload.code).toBe("PAYLOAD_TOO_LARGE");

    // 3. Malicious javascript: URL -> 400 VALIDATION_ERROR
    const basePayload = makeSampleExportPayload();
    const xssPayload: CvBuilderExportInput = {
      ...basePayload,
      contact: {
        ...basePayload.contact,
        githubUrl: "javascript:alert(1)",
      },
    };
    const xssRes = await exportCvPdfRoute(
      new NextRequest("http://localhost:3000/api/candidate/cvs/export-pdf", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
          cookie: candidate.cookieHeader,
        },
        body: JSON.stringify(xssPayload),
      })
    );
    expect(xssRes.status).toBe(400);
    expect(xssRes.headers.get("cache-control")).toBe("private, no-store");
    const xssJson = (await xssRes.json()) as { code: string };
    expect(xssJson.code).toBe("VALIDATION_ERROR");

    // 4. Valid export succeeds with 200 application/pdf even though Vault already has 5/5 CVs
    const okRes = await exportCvPdfRoute(
      new NextRequest("http://localhost:3000/api/candidate/cvs/export-pdf", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
          cookie: candidate.cookieHeader,
        },
        body: JSON.stringify(makeSampleExportPayload({ templateId: "classic_jake" })),
      })
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("content-type")).toBe("application/pdf");
    expect(okRes.headers.get("cache-control")).toBe("private, no-store");
    expect(okRes.headers.get("content-security-policy")).toBe(PDF_INLINE_CSP_HEADER);
    expect(okRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(okRes.headers.get("x-frame-options")).toBe("SAMEORIGIN");
    expect(okRes.headers.get("content-disposition")).toMatch(/^attachment; filename="cv-/);

    const pdfBytes = Buffer.from(await okRes.arrayBuffer());
    expect(pdfBytes.byteLength).toBeGreaterThan(1000);
    expect(pdfBytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(scanPdfBuffer(pdfBytes).safe).toBe(true);

    // Ephemeral export must NOT write to Vault
    expect(await listCandidateCvs(candidate.user.id)).toHaveLength(MAX_CV_COUNT_PER_CANDIDATE);
  });
});
