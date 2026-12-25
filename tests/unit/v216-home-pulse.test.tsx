import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { HomeJobsShowcase } from "@/components/home/home-jobs-showcase";
import { LiveStackPulse } from "@/components/home/live-stack-pulse";
import { NeoTechMarquee } from "@/components/home/neo-tech-marquee";
import { JobCard } from "@/components/jobs/job-card";
import { buildStackPulseData } from "@/features/home/stack-pulse";
import type { PublicJobCardItem, SkillWithActiveCount } from "@/features/jobs/queries";
import { grossToNet2026 } from "@/features/salary/calculator-2026";
import { createTranslator } from "@/lib/i18n";

afterEach(() => {
  cleanup();
});

function createJob(overrides: Partial<PublicJobCardItem> = {}): PublicJobCardItem {
  return {
    id: "job-1",
    slug: "senior-nextjs-engineer",
    title: "Senior Next.js Engineer",
    level: "senior",
    workingForm: "hybrid",
    citySlug: "ho-chi-minh",
    address: "Quận 1, TP. Hồ Chí Minh",
    salaryCurrency: "VND",
    salaryType: "gross",
    salaryMin: 40_000_000,
    salaryMax: 60_000_000,
    isNegotiable: false,
    salaryMinVndGrossEquiv: 40_000_000,
    salaryMaxVndGrossEquiv: 60_000_000,
    benefits: ["Thưởng tháng 13"],
    headcount: 2,
    hiredCount: 0,
    status: "published",
    publishedAt: new Date("2026-06-10T00:00:00Z"),
    deadlineAt: new Date("2026-07-10T00:00:00Z"),
    organization: {
      id: "org-1",
      name: "TechViet Labs",
      slug: "techviet-labs",
      logoUrl: null,
      citySlug: "ho-chi-minh",
      companyModel: "product",
      companySize: "50_149",
      verificationStatus: "verified",
      hasVerifiedDomain: true,
      verifiedEmailDomains: ["techviet.vn"],
      trustMetrics: {
        totalApps90d: 2,
        respondedApps14d90d: 2,
        responseRate90d: 100,
        medianResponseHours90d: 10,
        sampleQualified: false,
        computedAt: new Date("2026-06-10T00:00:00Z"),
      },
    },
    skills: [
      { id: "s1", name: "Next.js", canonicalSlug: "nextjs", category: "framework", requirementType: "must_have" },
      { id: "s2", name: "TypeScript", canonicalSlug: "typescript", category: "language", requirementType: "must_have" },
      { id: "s3", name: "PostgreSQL", canonicalSlug: "postgresql", category: "database", requirementType: "must_have" },
      { id: "s4", name: "Docker", canonicalSlug: "docker", category: "cloud_devops", requirementType: "must_have" },
      { id: "s5", name: "Redis", canonicalSlug: "redis", category: "database", requirementType: "must_have" },
    ],
    ...overrides,
  };
}

describe("buildStackPulseData", () => {
  it("computes live Gross/Net 2026 ranges, ranks top 2 highest-paying roles, and resolves active skill links", () => {
    const t = createTranslator("vi");
    const jobs: PublicJobCardItem[] = [
      createJob({
        id: "next-low",
        slug: "frontend-react-dev",
        title: "Frontend React Engineer",
        salaryMin: 30_000_000,
        salaryMax: 45_000_000,
        salaryMinVndGrossEquiv: 30_000_000,
        salaryMaxVndGrossEquiv: 45_000_000,
        publishedAt: new Date("2026-06-15T00:00:00Z"),
        skills: [
          { id: "s1", name: "React", canonicalSlug: "react", category: "framework", requirementType: "must_have" },
        ],
      }),
      createJob({
        id: "next-high",
        slug: "staff-nextjs-architect",
        title: "Staff Next.js Architect",
        salaryMin: 55_000_000,
        salaryMax: 75_000_000,
        salaryMinVndGrossEquiv: 55_000_000,
        salaryMaxVndGrossEquiv: 75_000_000,
        publishedAt: new Date("2026-06-12T00:00:00Z"),
        organization: {
          ...createJob().organization,
          name: "VNG Corporation",
          slug: "vng-corporation",
        },
        skills: [
          { id: "s1", name: "Next.js", canonicalSlug: "nextjs", category: "framework", requirementType: "must_have" },
        ],
      }),
      createJob({
        id: "next-mid",
        slug: "senior-ts-frontend",
        title: "Senior TypeScript Frontend",
        salaryMin: 40_000_000,
        salaryMax: 60_000_000,
        salaryMinVndGrossEquiv: 40_000_000,
        salaryMaxVndGrossEquiv: 60_000_000,
        publishedAt: new Date("2026-06-14T00:00:00Z"),
        skills: [
          { id: "s2", name: "TypeScript", canonicalSlug: "typescript", category: "language", requirementType: "must_have" },
        ],
      }),
      createJob({
        id: "go-neg",
        slug: "go-negotiable-role",
        title: "Principal Go Engineer",
        isNegotiable: true,
        salaryMin: null,
        salaryMax: null,
        salaryMinVndGrossEquiv: null,
        salaryMaxVndGrossEquiv: null,
        skills: [
          { id: "s3", name: "Go", canonicalSlug: "go", category: "language", requirementType: "must_have" },
        ],
      }),
      createJob({
        id: "ai-title-only",
        slug: "llm-platform-engineer",
        title: "LLM Platform Engineer (Python)",
        salaryMin: 50_000_000,
        salaryMax: 80_000_000,
        salaryMinVndGrossEquiv: 50_000_000,
        salaryMaxVndGrossEquiv: 80_000_000,
        skills: [],
      }),
    ];

    const skills: SkillWithActiveCount[] = [
      { id: "sk-1", name: "Next.js", canonicalSlug: "nextjs", category: "framework", isFeaturedSeo: true, activeJobsCount: 5 },
      { id: "sk-2", name: "Go", canonicalSlug: "go", category: "language", isFeaturedSeo: true, activeJobsCount: 0 },
      { id: "sk-3", name: "Python", canonicalSlug: "python", category: "language", isFeaturedSeo: true, activeJobsCount: 3 },
    ];

    const buckets = buildStackPulseData(jobs, skills, "vi", t);
    expect(buckets).toHaveLength(4);

    const nextBucket = buckets.find((b) => b.id === "nextjs")!;
    expect(nextBucket.openJobsCount).toBe(3);
    expect(nextBucket.searchHref).toBe("/viec-lam-it/nextjs");
    expect(nextBucket.grossMinMillions).toBe(30);
    expect(nextBucket.grossMaxMillions).toBe(75);
    expect(nextBucket.estNetMinMillions).toBe(
      Math.round(grossToNet2026({ grossVnd: 30_000_000, region: 1, dependents: 0 }).netVnd / 1_000_000),
    );
    expect(nextBucket.estNetMaxMillions).toBe(
      Math.round(grossToNet2026({ grossVnd: 75_000_000, region: 1, dependents: 0 }).netVnd / 1_000_000),
    );
    expect(nextBucket.netRatio).toBeGreaterThan(0.6);
    expect(nextBucket.netRatio).toBeLessThan(1);
    expect(nextBucket.topJobs).toHaveLength(2);
    expect(nextBucket.topJobs[0]?.title).toBe("Staff Next.js Architect");
    expect(nextBucket.topJobs[0]?.isPortfolioDemo).toBe(true);
    expect(nextBucket.topJobs[1]?.title).toBe("Senior TypeScript Frontend");

    const goBucket = buckets.find((b) => b.id === "go")!;
    expect(goBucket.openJobsCount).toBe(1);
    expect(goBucket.searchHref).toBe("/search?q=Go");
    expect(goBucket.grossMinMillions).toBeNull();
    expect(goBucket.netRatio).toBe(0.78);

    const aiBucket = buckets.find((b) => b.id === "ai")!;
    expect(aiBucket.openJobsCount).toBe(1);
    expect(aiBucket.searchHref).toBe("/viec-lam-it/python");
    expect(aiBucket.topJobs[0]?.title).toBe("LLM Platform Engineer (Python)");

    const devopsBucket = buckets.find((b) => b.id === "devops")!;
    expect(devopsBucket.openJobsCount).toBe(0);
    expect(devopsBucket.searchHref).toBe("/search?q=DevOps");
    expect(devopsBucket.topJobs).toHaveLength(0);
  });
});

describe("LiveStackPulse", () => {
  it("switches stacks via click and keyboard arrows, updates salary readout, and renders empty state", () => {
    const t = createTranslator("vi");
    const buckets = buildStackPulseData(
      [
        createJob({
          id: "j-next",
          slug: "senior-nextjs-vng",
          title: "Senior Next.js Engineer",
          salaryMin: 40_000_000,
          salaryMax: 60_000_000,
          salaryMinVndGrossEquiv: 40_000_000,
          salaryMaxVndGrossEquiv: 60_000_000,
          organization: {
            ...createJob().organization,
            name: "VNG Corporation",
            slug: "vng-corporation",
          },
          skills: [
            { id: "s1", name: "Next.js", canonicalSlug: "nextjs", category: "framework", requirementType: "must_have" },
          ],
        }),
        createJob({
          id: "j-go",
          slug: "staff-go-momo",
          title: "Staff Go Engineer",
          salaryMin: 60_000_000,
          salaryMax: 90_000_000,
          salaryMinVndGrossEquiv: 60_000_000,
          salaryMaxVndGrossEquiv: 90_000_000,
          organization: {
            ...createJob().organization,
            name: "MoMo",
            slug: "momo",
          },
          skills: [
            { id: "s2", name: "Go", canonicalSlug: "go", category: "language", requirementType: "must_have" },
          ],
        }),
      ],
      [
        { id: "sk-1", name: "Next.js", canonicalSlug: "nextjs", category: "framework", isFeaturedSeo: true, activeJobsCount: 4 },
        { id: "sk-2", name: "Go", canonicalSlug: "go", category: "language", isFeaturedSeo: true, activeJobsCount: 2 },
      ],
      "vi",
      t,
    );

    render(<LiveStackPulse buckets={buckets} />);

    // Initial active tab is Next.js
    const nextTab = screen.getByRole("tab", { name: /Next\.js/i });
    expect(nextTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getAllByText("40 – 60 triệu").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Senior Next.js Engineer")).toBeInTheDocument();
    expect(screen.getByText("Demo")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Xem tất cả việc Next\.js/i })).toHaveAttribute(
      "href",
      "/viec-lam-it/nextjs",
    );

    // ArrowRight moves focus & selection to Go
    fireEvent.keyDown(nextTab, { key: "ArrowRight" });
    const goTab = screen.getByRole("tab", { name: /^Go$/i });
    expect(goTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getAllByText("60 – 90 triệu").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Staff Go Engineer")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Xem tất cả việc Go$/i })).toHaveAttribute(
      "href",
      "/viec-lam-it/go",
    );

    // Click DevOps (empty bucket) -> renders clean empty stack notice + fallback link
    fireEvent.click(screen.getByRole("tab", { name: /^DevOps$/i }));
    expect(screen.getAllByText("Thỏa thuận")).toHaveLength(2);
    expect(
      screen.getByText(/Chưa có tin khớp nhóm này — khám phá toàn bộ việc IT đang mở\./i),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Xem tất cả việc DevOps$/i })).toHaveAttribute(
      "href",
      "/search?q=DevOps",
    );
  });
});

describe("HomeJobsShowcase", () => {
  it("switches between Mới nhất, Lương cao, and Remote tabs and updates View All link", () => {
    const newestJob = createJob({ id: "newest-1", slug: "newest-job", title: "Newest Platform Role" });
    const highPayJob = createJob({
      id: "high-1",
      slug: "high-pay-job",
      title: "Principal Staff Architect",
      salaryMin: 80_000_000,
      salaryMax: 110_000_000,
      salaryMinVndGrossEquiv: 80_000_000,
      salaryMaxVndGrossEquiv: 110_000_000,
    });
    const remoteJob = createJob({
      id: "remote-1",
      slug: "remote-job",
      title: "Remote Senior Rust Engineer",
      workingForm: "remote",
    });

    render(
      <HomeJobsShowcase
        newestJobs={[newestJob]}
        salaryJobs={[highPayJob]}
        remoteJobs={[remoteJob]}
        hasShowcaseData={true}
      />,
    );

    expect(screen.getByText("Newest Platform Role")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Xem tất cả/i })).toHaveAttribute("href", "/search");

    fireEvent.click(screen.getByRole("tab", { name: /Lương cao/i }));
    expect(screen.getByText("Principal Staff Architect")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Xem tất cả/i })).toHaveAttribute(
      "href",
      "/search?sort=salary_desc",
    );

    fireEvent.click(screen.getByRole("tab", { name: /Remote/i }));
    expect(screen.getByText("Remote Senior Rust Engineer")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Xem tất cả/i })).toHaveAttribute(
      "href",
      "/viec-lam-it/remote",
    );
  });

  it("renders clean empty state when Remote tab has no jobs", () => {
    render(
      <HomeJobsShowcase
        newestJobs={[createJob()]}
        salaryJobs={[createJob()]}
        remoteJobs={[]}
        hasShowcaseData={false}
      />,
    );

    fireEvent.click(screen.getByRole("tab", { name: /Remote/i }));
    expect(
      screen.getByText(/Chưa có vị trí Remote đang mở — xem thêm các vị trí khác\./i),
    ).toBeInTheDocument();
  });
});

describe("JobCard layout='grid' decluttering vs layout='row' preservation", () => {
  it("declutters grid cards (max 3 skills, compact Verified icon, omits unqualified SLA, extrabold salary) while keeping row layout intact", () => {
    const job = createJob();

    // 1. Grid layout
    render(<JobCard job={job} layout="grid" />);
    expect(screen.getByTitle("Verified Domain")).toBeInTheDocument();
    expect(screen.queryByText("Verified Domain")).not.toBeInTheDocument();
    expect(screen.queryByText("Đang thu thập SLA")).not.toBeInTheDocument();
    expect(screen.getByText("Next.js")).toBeInTheDocument();
    expect(screen.getByText("TypeScript")).toBeInTheDocument();
    expect(screen.getByText("PostgreSQL")).toBeInTheDocument();
    expect(screen.queryByText("Docker")).not.toBeInTheDocument();
    expect(screen.getByText("+2")).toBeInTheDocument();
    expect(screen.getByText("40 – 60 triệu").className).toContain("font-extrabold");

    cleanup();

    // 2. Row layout (preserved 100%)
    render(<JobCard job={job} layout="row" />);
    expect(screen.getByText("Verified Domain")).toBeInTheDocument();
    expect(screen.getByText("Đang thu thập SLA")).toBeInTheDocument();
    expect(screen.getByText("Docker")).toBeInTheDocument();
    expect(screen.queryByText("Redis")).not.toBeInTheDocument();
    expect(screen.getByText("+1")).toBeInTheDocument();
    expect(screen.getByText("40 – 60 triệu").className).toContain("font-bold");
  });
});

describe("NeoTechMarquee (single-row Neo-Craft tech ribbon)", () => {
  it("renders accessible skill keycaps with active counts and non-tabbable visual clone", () => {
    const { container } = render(
      <NeoTechMarquee
        label="Kỹ năng IT phổ biến"
        skills={[
          { label: "Next.js", href: "/viec-lam-it/nextjs", category: "framework", jobsCount: 4 },
          { label: "Go", href: "/viec-lam-it/go", category: "language", jobsCount: 2 },
          { label: "Rust", href: "/search?q=Rust" },
        ]}
      />,
    );

    expect(screen.getByRole("region", { name: "Kỹ năng IT phổ biến" })).toBeInTheDocument();
    const links = screen.getAllByRole("link", { name: /Next\.js/i });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute("href", "/viec-lam-it/nextjs");
    expect(links[0]).toHaveTextContent("4");

    const cloneList = container.querySelector("ul.vn-marquee-clone");
    expect(cloneList).toHaveAttribute("aria-hidden", "true");
    const cloneLinks = cloneList?.querySelectorAll("a") ?? [];
    expect(cloneLinks.length).toBe(3);
    cloneLinks.forEach((el) => {
      expect(el.getAttribute("tabindex")).toBe("-1");
    });
  });
});
