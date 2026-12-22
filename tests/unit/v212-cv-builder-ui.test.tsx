import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import {
  buildCvDocumentModel,
  buildSafeExportFilename,
  createInitialDraftFromProfile,
  evaluateAtsReadability,
  reorderSkillsForJobMatch,
  suggestTailoredCvLabel,
} from "@/features/candidate/cvs/builder-model";
import type {
  CvBuilderDraft,
  CvBuilderInitialData,
  TailorJobContext,
} from "@/features/candidate/cvs/builder-types";
import { CvBuilderStudio } from "@/features/candidate/cvs/components/cv-builder-studio";
import type { CandidateCvItem } from "@/features/candidate/cvs/service";

function buildSampleDraft(overrides?: Partial<CvBuilderDraft>): CvBuilderDraft {
  return {
    templateId: "modern_tech",
    label: "CV Senior Backend Engineer — TechCorp",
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
      fullName: "Nguyễn Minh Tuấn",
      headline: "Senior Backend Engineer (TypeScript · PostgreSQL)",
      email: "tuan.dev@example.com",
      phone: "0901234567",
      location: "TP. Hồ Chí Minh",
      githubUrl: "https://github.com/tuan-dev",
      linkedinUrl: "https://linkedin.com/in/tuan-dev",
      portfolioUrl: null,
    },
    summary: "6 năm xây dựng hệ thống phân tán, tối ưu p95 giảm 45% latency cho 50k users.",
    skills: [
      { id: "skill-0", label: "HTML/CSS", years: 4, included: true },
      { id: "skill-1", label: "TypeScript", years: 5, included: true },
      { id: "skill-2", label: "PostgreSQL", years: 4, included: false },
      { id: "skill-3", label: "Node.js", years: 5, included: true },
      { id: "skill-4", label: "Redis", years: 3, included: true },
    ],
    workExperience: [
      {
        id: "work-0",
        company: "TechCorp Vietnam",
        role: "Senior Backend Engineer",
        period: "01/2022 – Hiện tại",
        summary: "• Thiết kế API xử lý 1.500 req/s với độ trễ 80ms.",
        included: true,
      },
    ],
    projects: [
      {
        id: "project-0",
        name: "VN.ITJobs Mini-ATS",
        role: "Lead Engineer",
        techStack: "Next.js, TypeScript, PostgreSQL",
        summary: "Giảm 40% thời gian sàng lọc hồ sơ cho HR.",
        url: "https://github.com/tuan-dev/mini-ats",
        included: true,
      },
    ],
    education: [
      {
        id: "edu-0",
        school: "Đại học Bách Khoa TP.HCM",
        degree: "Kỹ sư Khoa học Máy tính",
        period: "2016 – 2020",
        included: true,
      },
    ],
    certificates: [
      { id: "cert-0", text: "AWS Solutions Architect Associate (2024)", included: true },
    ],
    languages: [{ id: "lang-0", text: "Tiếng Anh (IELTS 7.5)", included: true }],
    ...overrides,
  };
}

function buildSampleTailorJob(overrides?: Partial<TailorJobContext>): TailorJobContext {
  return {
    id: "job-1",
    slug: "senior-backend-techcorp",
    title: "Senior Backend Engineer",
    level: "senior",
    workingForm: "hybrid",
    citySlug: "ho-chi-minh",
    organizationName: "TechCorp Vietnam",
    organizationSlug: "techcorp-vietnam",
    isSaved: true,
    skills: [
      { name: "TypeScript", canonicalSlug: "typescript", requirementType: "must_have" },
      { name: "PostgreSQL", canonicalSlug: "postgresql", requirementType: "must_have" },
      { name: "Kubernetes", canonicalSlug: "kubernetes", requirementType: "must_have" },
      { name: "Docker", canonicalSlug: "docker", requirementType: "nice_to_have" },
    ],
    ...overrides,
  };
}

function buildInitialData(overrides?: Partial<CvBuilderInitialData>): CvBuilderInitialData {
  const job = buildSampleTailorJob();
  return {
    initialDraft: buildSampleDraft(),
    cvCount: 2,
    vaultLimit: 5,
    tailorJobs: [job],
    initialJobSlug: job.slug,
    requestedJobUnavailable: false,
    hasProfileContent: true,
    ...overrides,
  };
}

function buildSavedCvItem(): CandidateCvItem {
  return {
    id: "cv-saved-1",
    candidateUserId: "user-1",
    label: "CV Senior Backend Engineer — TechCorp",
    source: "generated_profile",
    storageKey: "candidate-cvs/user-1/cv-saved-1.pdf",
    originalFilename: "cv-senior-backend-engineer-techcorp.pdf",
    fileSizeBytes: 24576,
    sha256Hash: "abc123",
    extractedTextPreview: "Senior Backend Engineer TypeScript PostgreSQL",
    hasExtractedText: true,
    isDefault: false,
    createdAt: new Date("2026-06-01T10:00:00Z"),
    downloadUrl: "/api/candidate/cvs/cv-saved-1/download",
  };
}

describe("v2.12 CV Builder model helpers", () => {
  it("buildCvDocumentModel filters hidden sections and unchecked items", () => {
    const draft = buildSampleDraft({
      sections: {
        summary: false,
        skills: true,
        workExperience: true,
        projects: true,
        education: true,
        certificates: true,
        languages: true,
      },
    });
    const model = buildCvDocumentModel(draft);
    expect(model.pdfInput.summary).toBeNull();
    // skill-2 (PostgreSQL) has included: false
    expect(model.visibleCounts.skills).toBe(4);
    expect(model.pdfInput.skills).not.toContain("PostgreSQL (4 năm)");
  });

  it("createInitialDraftFromProfile deduplicates highlights already present in summary", () => {
    const draft = createInitialDraftFromProfile({
      user: { name: "Nguyễn Minh Quân", email: "dev.minh@example.com", phone: "0901234567" },
      profile: {
        userId: "u-1",
        headline: "Senior Fullstack Engineer",
        level: "senior",
        yearsOfExperience: 5,
        bio: "Backend & Frontend engineer.",
        githubUrl: null,
        linkedinUrl: null,
        portfolioUrl: null,
        openToWork: true,
        expectedSalaryVndGross: 45_000_000,
        preferredCitySlug: "ho-chi-minh",
        preferredWorkingForm: "hybrid",
        noticePeriod: "1 tháng",
        skills: [],
        workExperience: [
          {
            company: "TechViet Labs",
            role: "Senior Engineer",
            period: "2023 – Hiện tại",
            summary: "Tối ưu truy vấn PostgreSQL giảm 65% p95 latency",
            highlights: [
              "Tối ưu truy vấn PostgreSQL giảm 65% p95 latency",
              "Xây dựng pipeline CI/CD giảm thời gian deploy còn 3 phút",
            ],
          },
        ],
        projects: [],
        education: [],
        certificates: [],
        languages: [],
        profileCompletenessScore: 80,
        updatedAt: null,
      },
    });

    const summary = draft.workExperience[0]?.summary ?? "";
    const matches = summary.match(/giảm 65% p95 latency/g) ?? [];
    expect(matches).toHaveLength(1);
    expect(summary).toContain("• Xây dựng pipeline CI/CD giảm thời gian deploy còn 3 phút");
  });

  it("evaluateAtsReadability scores all 5 checks and computes page fit", () => {
    const draft = buildSampleDraft({
      skills: [
        { id: "s1", label: "TypeScript", years: 5, included: true },
        { id: "s2", label: "PostgreSQL", years: 4, included: true },
        { id: "s3", label: "Node.js", years: 5, included: true },
        { id: "s4", label: "Redis", years: 3, included: true },
        { id: "s5", label: "Docker", years: 3, included: true },
      ],
    });
    const model = buildCvDocumentModel(draft);
    const report = evaluateAtsReadability(model);
    expect(report.passedCount).toBe(5);
    expect(report.totalCount).toBe(5);
    expect(report.score).toBe(100);
    expect(report.pageFitStatus).toBe("ideal_1_page");
  });

  it("reorderSkillsForJobMatch promotes must-have & nice-to-have skills and enables them", () => {
    const job = buildSampleTailorJob();
    const reordered = reorderSkillsForJobMatch(buildSampleDraft().skills, job.skills);
    expect(reordered[0]?.label).toBe("TypeScript");
    expect(reordered[1]?.label).toBe("PostgreSQL");
    expect(reordered[1]?.included).toBe(true);
    expect(reordered[2]?.label).toBe("HTML/CSS");
  });

  it("suggestTailoredCvLabel formats job title + company and truncates safely", () => {
    expect(suggestTailoredCvLabel("Backend Engineer", "TechCorp")).toBe(
      "CV Backend Engineer — TechCorp"
    );
    expect(suggestTailoredCvLabel(null, null, "12/06/2026")).toBe("CV Hồ sơ IT (12/06/2026)");
    const longTitle = "Senior Staff Principal ".repeat(10);
    expect(suggestTailoredCvLabel(longTitle, "TechCorp").length).toBeLessThanOrEqual(120);
  });

  it("buildSafeExportFilename produces ASCII kebab-case pdf filename", () => {
    expect(buildSafeExportFilename("CV Lập trình viên Backend — Đắk Lắk")).toBe(
      "cv-lap-trinh-vien-backend-dak-lak.pdf"
    );
    expect(buildSafeExportFilename("   ")).toBe("cv-ho-so-it.pdf");
  });
});

describe("v2.12 <CvBuilderStudio /> UI", () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it("switches all 3 templates and updates data-template on preview sheet", () => {
    render(<CvBuilderStudio initialData={buildInitialData()} onSaveToVault={vi.fn()} />);

    const sheet = screen.getByTestId("cv-live-preview-sheet");
    expect(sheet.getAttribute("data-template")).toBe("modern_tech");

    fireEvent.click(screen.getByTestId("cv-template-option-classic_jake"));
    expect(sheet.getAttribute("data-template")).toBe("classic_jake");

    fireEvent.click(screen.getByTestId("cv-template-option-compact_senior"));
    expect(sheet.getAttribute("data-template")).toBe("compact_senior");

    fireEvent.click(screen.getByTestId("cv-template-option-modern_tech"));
    expect(sheet.getAttribute("data-template")).toBe("modern_tech");
  });

  it("toggling a section hides it from the live preview", () => {
    render(<CvBuilderStudio initialData={buildInitialData()} onSaveToVault={vi.fn()} />);

    const sheet = screen.getByTestId("cv-live-preview-sheet");
    expect(
      within(sheet).getByText(/6 năm xây dựng hệ thống phân tán/i)
    ).toBeTruthy();

    fireEvent.click(screen.getByTestId("cv-section-toggle-summary"));
    expect(within(sheet).queryByText(/6 năm xây dựng hệ thống phân tán/i)).toBeNull();
  });

  it("reorders skills for JD match and adds missing skill to increase match score", () => {
    // Draft initially has TypeScript (included), PostgreSQL (unchecked), and lacks Kubernetes & Docker.
    // Note: PostgreSQL appears in project techStack, so use a draft without PostgreSQL in project text
    // to verify reorder enables PostgreSQL and increases match score.
    const draft = buildSampleDraft({
      contact: {
        fullName: "Nguyễn Minh Tuấn",
        headline: "Backend Engineer",
        email: "tuan.dev@example.com",
        phone: "0901234567",
        location: "TP. Hồ Chí Minh",
        githubUrl: "https://github.com/tuan-dev",
        linkedinUrl: null,
        portfolioUrl: null,
      },
      projects: [],
    });

    render(
      <CvBuilderStudio
        initialData={buildInitialData({ initialDraft: draft })}
        onSaveToVault={vi.fn()}
      />
    );

    const scoreEl = screen.getByTestId("cv-tailor-match-score");
    const initialScore = Number.parseInt(scoreEl.textContent ?? "0", 10);
    expect(initialScore).toBe(23); // 1/3 must-have (TypeScript)

    // Reorder promotes TypeScript + PostgreSQL and enables PostgreSQL
    fireEvent.click(screen.getByTestId("cv-tailor-reorder-btn"));
    const scoreAfterReorder = Number.parseInt(scoreEl.textContent ?? "0", 10);
    expect(scoreAfterReorder).toBeGreaterThan(initialScore);

    // Clicking missing skill chip "Kubernetes" adds it and increases score further
    fireEvent.click(screen.getByRole("button", { name: "Kubernetes" }));
    const scoreAfterAdd = Number.parseInt(scoreEl.textContent ?? "0", 10);
    expect(scoreAfterAdd).toBeGreaterThan(scoreAfterReorder);
  });

  it("when cvCount >= 5: shows vault full banner, disables Save, keeps Download PDF enabled", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(new Blob(["%PDF-1.4"], { type: "application/pdf" }), {
        status: 200,
        headers: { "Content-Type": "application/pdf" },
      })
    );
    vi.stubGlobal("fetch", fetchMock);
    URL.createObjectURL = vi.fn(() => "blob:cv-test-url");
    URL.revokeObjectURL = vi.fn();

    render(
      <CvBuilderStudio
        initialData={buildInitialData({ cvCount: 5, vaultLimit: 5 })}
        onSaveToVault={vi.fn()}
      />
    );

    const fullBanner = screen.getByTestId("cv-vault-full-banner");
    const vaultLink = within(fullBanner).getByRole("link");
    expect(vaultLink.getAttribute("href")).toBe("/candidate/cvs");

    const saveBtn = screen.getByTestId("cv-builder-save-vault-btn") as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);

    const downloadBtn = screen.getByTestId("cv-builder-download-pdf-btn") as HTMLButtonElement;
    expect(downloadBtn.disabled).toBe(false);

    fireEvent.click(downloadBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/candidate/cvs/export-pdf",
        expect.objectContaining({
          method: "POST",
          headers: { "Content-Type": "application/json" },
        })
      );
    });
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:cv-test-url");
  });

  it("when cvCount < 5: clicking Save calls onSaveToVault and shows success banner with links", async () => {
    const onSaveToVault = vi.fn().mockResolvedValue({ ok: true, cv: buildSavedCvItem() });

    render(
      <CvBuilderStudio
        initialData={buildInitialData({ cvCount: 2, vaultLimit: 5 })}
        onSaveToVault={onSaveToVault}
      />
    );

    fireEvent.click(screen.getByTestId("cv-builder-save-vault-btn"));

    await waitFor(() => {
      expect(onSaveToVault).toHaveBeenCalledTimes(1);
    });

    const feedbackBanner = await screen.findByTestId("cv-builder-feedback");
    const links = within(feedbackBanner).getAllByRole("link");
    const hrefs = links.map((link) => link.getAttribute("href"));
    expect(hrefs).toContain("/candidate/cvs");
    expect(hrefs).toContain("/jobs/senior-backend-techcorp");
  });
});

describe("v2.12 CV Builder static anti-slop guard", () => {
  it("contains zero <Sparkles usages in src/features/candidate/cvs/components/", () => {
    const dir = path.join(process.cwd(), "src/features/candidate/cvs/components");
    const files = fs
      .readdirSync(dir)
      .filter((file) => file.endsWith(".ts") || file.endsWith(".tsx"));
    expect(files.length).toBeGreaterThanOrEqual(4);

    for (const file of files) {
      const content = fs.readFileSync(path.join(dir, file), "utf8");
      expect(content).not.toMatch(/<Sparkles\b/);
    }
  });
});
