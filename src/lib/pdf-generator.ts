import fs from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import { DEFAULT_CV_TEMPLATE_ID, type CvTemplateId } from "@/lib/constants";

export interface ProfilePdfWorkExperience {
  company: string;
  role: string;
  period?: string | null;
  summary?: string | null;
}

export interface ProfilePdfProject {
  name: string;
  role?: string | null;
  techStack?: string | null;
  url?: string | null;
  summary?: string | null;
}

export interface ProfilePdfEducation {
  school: string;
  degree?: string | null;
  period?: string | null;
}

export interface ProfilePdfInput {
  fullName: string;
  headline?: string | null;
  email?: string | null;
  phone?: string | null;
  location?: string | null;
  githubUrl?: string | null;
  linkedinUrl?: string | null;
  portfolioUrl?: string | null;
  summary?: string | null;
  skills?: readonly string[];
  workExperience?: readonly ProfilePdfWorkExperience[];
  projects?: readonly ProfilePdfProject[];
  education?: readonly ProfilePdfEducation[];
  certificates?: readonly string[];
  languages?: readonly string[];
}

export interface GenerateCandidateProfilePdfOptions {
  templateId?: CvTemplateId;
}

interface TemplateConfig {
  id: CvTemplateId;
  margin: number;
  sectionTitleSize: number;
  sectionTitleColor: string;
  sectionRuleColor: string;
  sectionRuleWidth: number;
  sectionBeforeMoveDown: number;
  sectionAfterMoveDown: number;
  entryTitleSize: number;
  entryTitleColor: string;
  bodySize: number;
  bodyColor: string;
  mutedSize: number;
  mutedColor: string;
  techStackColor: string;
  entryGapMoveDown: number;
  lineGap: number;
  skillsSeparator: string;
  bulletizeSummaries: boolean;
}

const FONT_REGULAR_PATH = path.join(process.cwd(), "src/assets/fonts/Roboto-Regular.ttf");
const FONT_BOLD_PATH = path.join(process.cwd(), "src/assets/fonts/Roboto-Bold.ttf");

const TEMPLATE_CONFIGS: Readonly<Record<CvTemplateId, TemplateConfig>> = {
  classic_jake: {
    id: "classic_jake",
    margin: 40,
    sectionTitleSize: 10.5,
    sectionTitleColor: "#09090b",
    sectionRuleColor: "#18181b",
    sectionRuleWidth: 0.75,
    sectionBeforeMoveDown: 0.65,
    sectionAfterMoveDown: 0.35,
    entryTitleSize: 10,
    entryTitleColor: "#09090b",
    bodySize: 9.5,
    bodyColor: "#18181b",
    mutedSize: 8.5,
    mutedColor: "#3f3f46",
    techStackColor: "#3f3f46",
    entryGapMoveDown: 0.32,
    lineGap: 1.5,
    skillsSeparator: ", ",
    bulletizeSummaries: true,
  },
  modern_tech: {
    id: "modern_tech",
    margin: 44,
    sectionTitleSize: 10.5,
    sectionTitleColor: "#059669",
    sectionRuleColor: "#e4e4e7",
    sectionRuleWidth: 0.75,
    sectionBeforeMoveDown: 0.7,
    sectionAfterMoveDown: 0.4,
    entryTitleSize: 10.2,
    entryTitleColor: "#09090b",
    bodySize: 9.8,
    bodyColor: "#18181b",
    mutedSize: 9,
    mutedColor: "#52525b",
    techStackColor: "#059669",
    entryGapMoveDown: 0.36,
    lineGap: 1.8,
    skillsSeparator: "  ·  ",
    bulletizeSummaries: false,
  },
  compact_senior: {
    id: "compact_senior",
    margin: 34,
    sectionTitleSize: 9.5,
    sectionTitleColor: "#0284c7",
    sectionRuleColor: "#bae6fd",
    sectionRuleWidth: 0.75,
    sectionBeforeMoveDown: 0.45,
    sectionAfterMoveDown: 0.25,
    entryTitleSize: 9.4,
    entryTitleColor: "#09090b",
    bodySize: 9,
    bodyColor: "#18181b",
    mutedSize: 8.5,
    mutedColor: "#52525b",
    techStackColor: "#0284c7",
    entryGapMoveDown: 0.22,
    lineGap: 0.8,
    skillsSeparator: " · ",
    bulletizeSummaries: false,
  },
};

function collectNonEmpty(values: ReadonlyArray<string | null | undefined>): string[] {
  return values.map((v) => v?.trim() ?? "").filter((v) => v.length > 0);
}

function formatSummaryLines(summary: string, bulletize: boolean): string[] {
  const lines = summary
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (!bulletize) {
    return lines;
  }

  return lines.map((line) => {
    if (line.startsWith("• ")) return line;
    if (line.startsWith("- ") || line.startsWith("* ")) {
      return `• ${line.slice(2).trim()}`;
    }
    return `• ${line}`;
  });
}

function renderClassicHeader(doc: PDFKit.PDFDocument, input: ProfilePdfInput): void {
  const fullWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;

  doc
    .font("Roboto-Bold")
    .fontSize(18)
    .fillColor("#09090b")
    .text(input.fullName, doc.page.margins.left, doc.y, {
      width: fullWidth,
      align: "center",
    });

  if (input.headline?.trim()) {
    doc
      .font("Roboto-Regular")
      .fontSize(10.5)
      .fillColor("#3f3f46")
      .text(input.headline.trim(), doc.page.margins.left, doc.y + 1, {
        width: fullWidth,
        align: "center",
      });
  }

  const contactParts = collectNonEmpty([input.email, input.phone, input.location]);
  if (contactParts.length > 0) {
    doc
      .font("Roboto-Regular")
      .fontSize(8.5)
      .fillColor("#3f3f46")
      .text(contactParts.join("  •  "), doc.page.margins.left, doc.y + 3, {
        width: fullWidth,
        align: "center",
      });
  }

  const linkParts = collectNonEmpty([input.githubUrl, input.linkedinUrl, input.portfolioUrl]);
  if (linkParts.length > 0) {
    doc
      .font("Roboto-Regular")
      .fontSize(8.5)
      .fillColor("#3f3f46")
      .text(linkParts.join("  •  "), doc.page.margins.left, doc.y + 1, {
        width: fullWidth,
        align: "center",
      });
  }

  doc.x = doc.page.margins.left;
}

function renderModernHeader(doc: PDFKit.PDFDocument, input: ProfilePdfInput): void {
  const left = doc.page.margins.left;
  const contentWidth = doc.page.width - left - doc.page.margins.right;
  const textX = left + 10;
  const textWidth = contentWidth - 10;
  const startY = doc.y;

  doc
    .font("Roboto-Bold")
    .fontSize(20)
    .fillColor("#09090b")
    .text(input.fullName, textX, startY, { width: textWidth });

  if (input.headline?.trim()) {
    doc
      .font("Roboto-Bold")
      .fontSize(11.5)
      .fillColor("#059669")
      .text(input.headline.trim(), textX, doc.y + 1, { width: textWidth });
  }

  const contactParts = collectNonEmpty([input.email, input.phone, input.location]);
  if (contactParts.length > 0) {
    doc
      .font("Roboto-Regular")
      .fontSize(9)
      .fillColor("#52525b")
      .text(contactParts.join("  |  "), textX, doc.y + 3, { width: textWidth });
  }

  const linkParts = collectNonEmpty([input.githubUrl, input.linkedinUrl, input.portfolioUrl]);
  if (linkParts.length > 0) {
    doc
      .font("Roboto-Regular")
      .fontSize(9)
      .fillColor("#52525b")
      .text(linkParts.join("  |  "), textX, doc.y + 1, { width: textWidth });
  }

  const endY = doc.y;
  const barHeight = Math.max(18, endY - startY - 2);
  doc.rect(left, startY + 2, 3, barHeight).fill("#059669");

  doc.x = left;
  doc.y = endY;
}

function renderCompactHeader(doc: PDFKit.PDFDocument, input: ProfilePdfInput): void {
  const left = doc.page.margins.left;
  const right = doc.page.width - doc.page.margins.right;
  const headline = input.headline?.trim();

  if (headline) {
    doc
      .font("Roboto-Bold")
      .fontSize(16)
      .fillColor("#09090b")
      .text(input.fullName, left, doc.y, { continued: true })
      .font("Roboto-Bold")
      .fontSize(10)
      .fillColor("#0284c7")
      .text(`  ·  ${headline}`, { continued: false });
  } else {
    doc.font("Roboto-Bold").fontSize(16).fillColor("#09090b").text(input.fullName, left, doc.y);
  }

  const metaParts = collectNonEmpty([
    input.email,
    input.phone,
    input.location,
    input.githubUrl,
    input.linkedinUrl,
    input.portfolioUrl,
  ]);
  if (metaParts.length > 0) {
    doc
      .font("Roboto-Regular")
      .fontSize(8.5)
      .fillColor("#52525b")
      .text(metaParts.join("  |  "), left, doc.y + 1.5);
  }

  const ruleY = doc.y + 4;
  doc.strokeColor("#0284c7").lineWidth(1).moveTo(left, ruleY).lineTo(right, ruleY).stroke();
  doc.x = left;
  doc.y = ruleY + 2;
}

function renderHeader(doc: PDFKit.PDFDocument, input: ProfilePdfInput, config: TemplateConfig): void {
  if (config.id === "classic_jake") {
    renderClassicHeader(doc, input);
    return;
  }
  if (config.id === "compact_senior") {
    renderCompactHeader(doc, input);
    return;
  }
  renderModernHeader(doc, input);
}

function renderSectionHeading(doc: PDFKit.PDFDocument, title: string, config: TemplateConfig): void {
  const left = doc.page.margins.left;
  const right = doc.page.width - doc.page.margins.right;

  doc.x = left;
  doc.moveDown(config.sectionBeforeMoveDown);
  doc
    .font("Roboto-Bold")
    .fontSize(config.sectionTitleSize)
    .fillColor(config.sectionTitleColor)
    .text(title.toUpperCase(), left, doc.y);

  const ruleY = doc.y + 1.5;
  doc
    .strokeColor(config.sectionRuleColor)
    .lineWidth(config.sectionRuleWidth)
    .moveTo(left, ruleY)
    .lineTo(right, ruleY)
    .stroke();

  doc.x = left;
  doc.y = ruleY;
  doc.moveDown(config.sectionAfterMoveDown);
  doc.font("Roboto-Regular").fontSize(config.bodySize).fillColor(config.bodyColor);
}

function renderSummaryBlock(doc: PDFKit.PDFDocument, summary: string, config: TemplateConfig): void {
  const lines = formatSummaryLines(summary, config.bulletizeSummaries);
  doc.font("Roboto-Regular").fontSize(config.bodySize).fillColor(config.bodyColor);
  for (const line of lines) {
    doc.text(line, { lineGap: config.lineGap });
  }
}

function renderProjectMeta(doc: PDFKit.PDFDocument, proj: ProfilePdfProject, config: TemplateConfig): void {
  const techStack = proj.techStack?.trim();
  const projectUrl = proj.url?.trim();

  if (config.id === "compact_senior" && techStack && projectUrl) {
    doc
      .font("Roboto-Regular")
      .fontSize(config.mutedSize)
      .fillColor(config.techStackColor)
      .text(`Công nghệ: ${techStack}`, { continued: true, lineGap: config.lineGap })
      .fillColor(config.mutedColor)
      .text(`  |  ${projectUrl}`, { continued: false, lineGap: config.lineGap });
    return;
  }

  if (techStack) {
    doc
      .font("Roboto-Regular")
      .fontSize(config.mutedSize)
      .fillColor(config.techStackColor)
      .text(`Công nghệ: ${techStack}`, { lineGap: config.lineGap });
  }

  if (projectUrl) {
    doc
      .font("Roboto-Regular")
      .fontSize(config.mutedSize)
      .fillColor(config.mutedColor)
      .text(projectUrl, { lineGap: config.lineGap });
  }
}

function renderExperienceAndProjects(
  doc: PDFKit.PDFDocument,
  input: ProfilePdfInput,
  config: TemplateConfig
): void {
  if (input.workExperience && input.workExperience.length > 0) {
    renderSectionHeading(doc, "Kinh nghiệm làm việc", config);
    for (const exp of input.workExperience) {
      const header = exp.period
        ? `${exp.role} — ${exp.company} (${exp.period})`
        : `${exp.role} — ${exp.company}`;
      doc
        .font("Roboto-Bold")
        .fontSize(config.entryTitleSize)
        .fillColor(config.entryTitleColor)
        .text(header, { lineGap: config.lineGap });
      if (exp.summary?.trim()) {
        renderSummaryBlock(doc, exp.summary, config);
      }
      doc.moveDown(config.entryGapMoveDown);
    }
  }

  if (input.projects && input.projects.length > 0) {
    renderSectionHeading(doc, "Dự án nổi bật", config);
    for (const proj of input.projects) {
      const titleLine = proj.role ? `${proj.name} (${proj.role})` : proj.name;
      doc
        .font("Roboto-Bold")
        .fontSize(config.entryTitleSize)
        .fillColor(config.entryTitleColor)
        .text(titleLine, { lineGap: config.lineGap });
      renderProjectMeta(doc, proj, config);
      if (proj.summary?.trim()) {
        renderSummaryBlock(doc, proj.summary, config);
      }
      doc.moveDown(config.entryGapMoveDown);
    }
  }
}

function renderEducationAndExtras(
  doc: PDFKit.PDFDocument,
  input: ProfilePdfInput,
  config: TemplateConfig
): void {
  if (input.education && input.education.length > 0) {
    renderSectionHeading(doc, "Học vấn", config);
    for (const edu of input.education) {
      const parts = collectNonEmpty([edu.school, edu.degree, edu.period]);
      doc
        .font("Roboto-Regular")
        .fontSize(config.bodySize)
        .fillColor(config.bodyColor)
        .text(`• ${parts.join(" — ")}`, { lineGap: config.lineGap });
    }
  }

  if (input.certificates && input.certificates.length > 0) {
    renderSectionHeading(doc, "Chứng chỉ", config);
    for (const cert of input.certificates) {
      doc
        .font("Roboto-Regular")
        .fontSize(config.bodySize)
        .fillColor(config.bodyColor)
        .text(`• ${cert}`, { lineGap: config.lineGap });
    }
  }

  if (input.languages && input.languages.length > 0) {
    renderSectionHeading(doc, "Ngoại ngữ", config);
    doc
      .font("Roboto-Regular")
      .fontSize(config.bodySize)
      .fillColor(config.bodyColor)
      .text(input.languages.join(" · "), { lineGap: config.lineGap });
  }
}

/**
 * Generates a clean, ATS-safe Vietnamese-Unicode IT CV PDF from structured candidate profile data
 * using bundled Roboto TTF fonts (no external network, no /URI annotations, single-column reading order).
 */
export async function generateCandidateProfilePdf(
  input: ProfilePdfInput,
  options?: GenerateCandidateProfilePdfOptions
): Promise<Buffer> {
  if (!fs.existsSync(FONT_REGULAR_PATH) || !fs.existsSync(FONT_BOLD_PATH)) {
    throw new Error("Missing bundled Roboto TTF fonts in src/assets/fonts.");
  }

  const templateId = options?.templateId ?? DEFAULT_CV_TEMPLATE_ID;
  const config = TEMPLATE_CONFIGS[templateId] ?? TEMPLATE_CONFIGS[DEFAULT_CV_TEMPLATE_ID];

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margin: config.margin,
      info: {
        Title: `CV - ${input.fullName}`,
        Author: input.fullName,
        Creator: "VN.ITJobs v2",
      },
    });

    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer | Uint8Array) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.registerFont("Roboto-Regular", FONT_REGULAR_PATH);
    doc.registerFont("Roboto-Bold", FONT_BOLD_PATH);

    renderHeader(doc, input, config);

    if (input.summary?.trim()) {
      renderSectionHeading(doc, "Giới thiệu", config);
      doc
        .font("Roboto-Regular")
        .fontSize(config.bodySize)
        .fillColor(config.bodyColor)
        .text(input.summary.trim(), { lineGap: config.lineGap });
    }

    if (input.skills && input.skills.length > 0) {
      renderSectionHeading(doc, "Kỹ năng chuyên môn", config);
      doc
        .font("Roboto-Regular")
        .fontSize(config.bodySize)
        .fillColor(config.bodyColor)
        .text(input.skills.join(config.skillsSeparator), { lineGap: config.lineGap });
    }

    renderExperienceAndProjects(doc, input, config);
    renderEducationAndExtras(doc, input, config);

    doc.end();
  });
}
