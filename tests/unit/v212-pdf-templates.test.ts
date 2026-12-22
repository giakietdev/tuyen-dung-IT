// @vitest-environment node
import { describe, expect, it } from "vitest";
import { CV_TEMPLATE_IDS, type CvTemplateId } from "@/lib/constants";
import { extractPdfText } from "@/lib/pdf-extract";
import {
  generateCandidateProfilePdf,
  type ProfilePdfInput,
} from "@/lib/pdf-generator";
import { scanPdfBuffer } from "@/lib/pdf-scanner";

const SAMPLE_VIETNAMESE_CV: ProfilePdfInput = {
  fullName: "Nguyễn Minh Quân",
  headline: "Kỹ sư Phần mềm Senior Full-stack",
  email: "quan.nguyen@example.com",
  phone: "0909 888 777",
  location: "TP. Hồ Chí Minh",
  githubUrl: "https://github.com/minhquan-dev",
  linkedinUrl: "https://linkedin.com/in/minhquan-dev",
  portfolioUrl: "https://minhquan.dev",
  summary:
    "Kỹ sư phần mềm hơn 6 năm kinh nghiệm thiết kế hệ thống web hiệu năng cao với Next.js, TypeScript và PostgreSQL.",
  skills: ["Next.js", "PostgreSQL", "TypeScript", "Node.js", "Redis", "Docker"],
  workExperience: [
    {
      company: "VNTech Cloud",
      role: "Senior Software Engineer",
      period: "02/2023 - Hiện tại",
      summary:
        "Thiết kế kiến trúc đa thuê bao cho nền tảng tuyển dụng IT.\nTối ưu truy vấn PostgreSQL giảm độ trễ p95 xuống dưới 80ms.",
    },
    {
      company: "Saigon Digital Labs",
      role: "Full-stack Engineer",
      period: "06/2020 - 01/2023",
      summary:
        "Xây dựng cổng thương mại điện tử với Next.js và Redis phục vụ 120.000 người dùng mỗi tháng.",
    },
  ],
  projects: [
    {
      name: "VN.ITJobs Platform",
      role: "Lead Architect",
      techStack: "Next.js 16, TypeScript, Drizzle ORM, PostgreSQL",
      url: "https://github.com/minhquan-dev/vn-itjobs",
      summary: "Hệ thống tuyển dụng IT tích hợp ATS thời gian thực và trình tạo CV chuẩn ATS.",
    },
  ],
  education: [
    {
      school: "Đại học Bách Khoa TP. Hồ Chí Minh",
      degree: "Kỹ sư Khoa học Máy tính",
      period: "2016 - 2020",
    },
  ],
  certificates: ["AWS Certified Solutions Architect – Associate", "CKAD Certified Kubernetes"],
  languages: ["Tiếng Việt (Bản ngữ)", "English (IELTS 7.5)"],
};

const RICH_SENIOR_CV: ProfilePdfInput = {
  ...SAMPLE_VIETNAMESE_CV,
  workExperience: [
    {
      company: "VNTech Cloud",
      role: "Staff Software Engineer",
      period: "01/2024 - Hiện tại",
      summary:
        "Dẫn dắt đội ngũ 8 kỹ sư phát triển nền tảng tuyển dụng và tìm kiếm việc làm IT.\nTối ưu chỉ mục PostgreSQL và bộ đệm Redis giúp tăng 3 lần thông lượng API.",
    },
    {
      company: "Fintech Mekong",
      role: "Senior Backend Engineer",
      period: "06/2022 - 12/2023",
      summary:
        "Xây dựng hệ thống đối soát thanh toán thời gian thực xử lý hơn 500.000 giao dịch mỗi ngày.\nÁp dụng kiểm thử hợp đồng và giám sát OpenTelemetry toàn diện.",
    },
    {
      company: "Saigon Digital Labs",
      role: "Full-stack Engineer",
      period: "03/2020 - 05/2022",
      summary:
        "Phát triển hệ thống quản lý đơn hàng đa kênh bằng TypeScript, Next.js và PostgreSQL.\nTriển khai quy trình CI/CD tự động rút ngắn thời gian phát hành xuống 10 phút.",
    },
    {
      company: "HCMC Startup Studio",
      role: "Software Engineer",
      period: "07/2018 - 02/2020",
      summary:
        "Tham gia xây dựng 4 sản phẩm SaaS từ giai đoạn MVP đến khi vận hành ổn định trên cloud.",
    },
  ],
  projects: [
    {
      name: "VN.ITJobs Platform",
      role: "Lead Architect",
      techStack: "Next.js 16, TypeScript, Drizzle ORM, PostgreSQL, Redis",
      url: "https://github.com/minhquan-dev/vn-itjobs",
      summary: "Nền tảng tuyển dụng IT chuyên sâu với ATS, lịch phỏng vấn và xuất CV PDF chuẩn ATS.",
    },
    {
      name: "Realtime Ledger Engine",
      role: "Core Author",
      techStack: "Go, PostgreSQL, gRPC, Docker",
      url: "https://github.com/minhquan-dev/ledger-engine",
      summary: "Hệ thống sổ cái kép đảm bảo nhất quán giao dịch cao với khóa lạc quan.",
    },
    {
      name: "Edge Analytics Collector",
      role: "Maintainer",
      techStack: "TypeScript, Cloudflare Workers, ClickHouse",
      url: "https://github.com/minhquan-dev/edge-analytics",
      summary: "Thu thập sự kiện truy cập độ trễ thấp không sử dụng cookie bên thứ ba.",
    },
  ],
};

function assertValidPdfEnvelope(buf: Buffer): void {
  expect(Buffer.isBuffer(buf)).toBe(true);
  expect(buf.length).toBeGreaterThan(500);
  expect(buf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  expect(buf.subarray(Math.max(0, buf.length - 1024)).toString("latin1")).toContain("%%EOF");
  // Ensure zero /URI link annotations are emitted
  expect(buf.toString("latin1")).not.toContain("/URI");
}

describe("v2.12 ATS PDF Template Engine", () => {
  it.each(CV_TEMPLATE_IDS)(
    "generates a valid, scan-safe, ATS-extractable Vietnamese PDF for template %s",
    async (templateId: CvTemplateId) => {
      const pdf = await generateCandidateProfilePdf(SAMPLE_VIETNAMESE_CV, { templateId });
      assertValidPdfEnvelope(pdf);

      expect(scanPdfBuffer(pdf)).toEqual({ safe: true });

      const extracted = await extractPdfText(pdf);
      expect(extracted.pageCount).toBeGreaterThanOrEqual(1);
      expect(extracted.usedOcr).toBe(false);

      const text = extracted.text;
      expect(text).toContain("Nguyễn Minh Quân");
      expect(text).toContain("Kỹ sư Phần mềm");
      expect(text).toContain("TP. Hồ Chí Minh");
      expect(text).toContain("Next.js");
      expect(text).toContain("PostgreSQL");
      expect(text).toContain("TypeScript");
      expect(text).toContain("VNTech Cloud");
      expect(text).toContain("Senior Software Engineer");
      expect(text).toContain("VN.ITJobs Platform");
      expect(text).toContain("Drizzle ORM");
      expect(text).toContain("https://github.com/minhquan-dev/vn-itjobs");
      expect(text).toContain("Đại học Bách Khoa TP. Hồ Chí Minh");
      expect(text).toContain("AWS Certified Solutions Architect");
      expect(text).toContain("Tiếng Việt (Bản ngữ)");

      // Verify clean single-column top-to-bottom reading order
      const nameIdx = text.indexOf("Nguyễn Minh Quân");
      const skillsIdx = text.indexOf("Next.js");
      const expIdx = text.indexOf("VNTech Cloud");
      const projIdx = text.indexOf("VN.ITJobs Platform");
      const eduIdx = text.indexOf("Đại học Bách Khoa TP. Hồ Chí Minh");
      expect(nameIdx).toBeLessThan(skillsIdx);
      expect(skillsIdx).toBeLessThan(expIdx);
      expect(expIdx).toBeLessThan(projIdx);
      expect(projIdx).toBeLessThan(eduIdx);
    }
  );

  it("maintains 100% backward compatibility for legacy 1-argument generateCandidateProfilePdf(input)", async () => {
    const legacyPdf = await generateCandidateProfilePdf(SAMPLE_VIETNAMESE_CV);
    assertValidPdfEnvelope(legacyPdf);
    expect(scanPdfBuffer(legacyPdf)).toEqual({ safe: true });

    const extracted = await extractPdfText(legacyPdf);
    expect(extracted.text).toContain("Nguyễn Minh Quân");
    expect(extracted.text).toContain("https://github.com/minhquan-dev/vn-itjobs");
  });

  it("produces visually distinct PDFs across the 3 templates and packs rich Senior CVs tighter on compact_senior", async () => {
    const [classicPdf, modernPdf, compactPdf] = await Promise.all([
      generateCandidateProfilePdf(RICH_SENIOR_CV, { templateId: "classic_jake" }),
      generateCandidateProfilePdf(RICH_SENIOR_CV, { templateId: "modern_tech" }),
      generateCandidateProfilePdf(RICH_SENIOR_CV, { templateId: "compact_senior" }),
    ]);

    expect(classicPdf.equals(modernPdf)).toBe(false);
    expect(modernPdf.equals(compactPdf)).toBe(false);
    expect(classicPdf.equals(compactPdf)).toBe(false);

    const [classicExtracted, modernExtracted, compactExtracted] = await Promise.all([
      extractPdfText(classicPdf),
      extractPdfText(modernPdf),
      extractPdfText(compactPdf),
    ]);

    expect(classicExtracted.pageCount).toBeGreaterThanOrEqual(1);
    expect(modernExtracted.pageCount).toBeGreaterThanOrEqual(1);
    expect(compactExtracted.pageCount).toBeGreaterThanOrEqual(1);
    expect(compactExtracted.pageCount).toBeLessThanOrEqual(modernExtracted.pageCount);
  });

  it("handles minimal input (only fullName, empty arrays) cleanly across all templates", async () => {
    const minimalInput: ProfilePdfInput = {
      fullName: "Lê Thị Hồng Nhung",
      skills: [],
      workExperience: [],
      projects: [],
      education: [],
      certificates: [],
      languages: [],
    };

    for (const templateId of CV_TEMPLATE_IDS) {
      const pdf = await generateCandidateProfilePdf(minimalInput, { templateId });
      assertValidPdfEnvelope(pdf);
      expect(scanPdfBuffer(pdf)).toEqual({ safe: true });

      const extracted = await extractPdfText(pdf);
      expect(extracted.pageCount).toBe(1);
      expect(extracted.text).toContain("Lê Thị Hồng Nhung");
    }
  });
});
