const SALARY_BULLET_LINE_RE =
  /^\s*(?:[-•*]|\d+\.)\s*(?:Lương\s+Gross|Lương\s+Net|Thực\s+nhận|BHXH|BHYT|BHTN|Bảo\s+hiểm|Thuế\s+TNCN|Tổng\s+chi\s+phí|Gross\s+Salary|Reference\s+Gross|Net\s+Salary|Take-home|Employee\s+Insurance|Personal\s+Income\s+Tax|PIT\b|Total\s+Employer\s+Cost)/i;

/**
 * Strips duplicated Gross/Net/BHXH/PIT bullet lines from the assistant text bubble
 * when the structured `<CopilotSalarySummaryCard />` is rendered right below it.
 */
export function stripRedundantSalaryBullets(
  content: string,
  hasSalaryCard: boolean,
): string {
  if (!hasSalaryCard) {
    return content;
  }
  const lines = content.split(/\r?\n/);
  const kept = lines.filter((line) => !SALARY_BULLET_LINE_RE.test(line));
  const cleaned = kept
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return cleaned.length > 0 ? cleaned : (lines[0]?.trim() ?? content);
}
