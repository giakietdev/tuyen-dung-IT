import type { SalaryCurrency, SalaryType } from "@/db/schema/jobs";
import { DEFAULT_USD_TO_VND_RATE } from "@/lib/constants";
import type { Locale } from "@/lib/i18n";
import type { VnRegionCode } from "@/lib/locations";

export interface PitBracket {
  upTo: number | null;
  rate: number;
}

export interface PitBracketBreakdown {
  fromVnd: number;
  toVnd: number | null;
  rate: number;
  taxableAmountVnd: number;
  taxAmountVnd: number;
}

export interface TaxPolicy2026 {
  policyCode: "vn_2026_h1" | "vn_2026_h2_decree_161";
  effectiveFrom: "2026-01-01" | "2026-07-01";
  baseSalary: number;
  siHiCap: number;
  personalDeduction: number;
  dependentDeduction: number;
  regionalMinWages: Readonly<Record<VnRegionCode, number>>;
  employeeRates: Readonly<{
    socialInsurance: number;
    healthInsurance: number;
    unemploymentInsurance: number;
  }>;
  employerRates: Readonly<{
    socialInsurance: number;
    healthInsurance: number;
    unemploymentInsurance: number;
  }>;
  pitBrackets: readonly PitBracket[];
}

export interface SalaryBreakdown2026 {
  grossVnd: number;
  netVnd: number;
  socialInsuranceVnd: number;
  healthInsuranceVnd: number;
  unemploymentInsuranceVnd: number;
  totalInsuranceVnd: number;
  incomeBeforeTaxVnd: number;
  personalDeductionVnd: number;
  dependentDeductionVnd: number;
  taxableIncomeVnd: number;
  pitVnd: number;
  pitBreakdown: PitBracketBreakdown[];
  employerSocialInsuranceVnd: number;
  employerHealthInsuranceVnd: number;
  employerUnemploymentInsuranceVnd: number;
  employerTotalCostVnd: number;
  region: VnRegionCode;
  dependents: number;
  policy: TaxPolicy2026;
}

const VN_TZ_OFFSET_MS = 7 * 60 * 60 * 1000;

const PERSONAL_DEDUCTION_2026 = 15_500_000;
const DEPENDENT_DEDUCTION_2026 = 6_200_000;

const BASE_SALARY_BEFORE_DECREE_161 = 2_340_000;
const BASE_SALARY_FROM_DECREE_161 = 2_530_000;
const INSURANCE_CAP_MULTIPLIER = 20;

const REGIONAL_MIN_WAGES_2026: Readonly<Record<VnRegionCode, number>> = {
  1: 5_310_000,
  2: 4_730_000,
  3: 4_140_000,
  4: 3_700_000,
};

const EMPLOYEE_INSURANCE_RATES = {
  socialInsurance: 0.08,
  healthInsurance: 0.015,
  unemploymentInsurance: 0.01,
} as const;

const EMPLOYER_INSURANCE_RATES = {
  socialInsurance: 0.175,
  healthInsurance: 0.03,
  unemploymentInsurance: 0.01,
} as const;

// 5-bracket progressive PIT schedule (Law 109/2025/QH15 & Resolution 110/2025/UBTVQH15)
const PIT_BRACKETS_2026: readonly PitBracket[] = [
  { upTo: 10_000_000, rate: 0.05 },
  { upTo: 30_000_000, rate: 0.1 },
  { upTo: 60_000_000, rate: 0.2 },
  { upTo: 100_000_000, rate: 0.3 },
  { upTo: null, rate: 0.35 },
] as const;

const POLICY_2026_H1: TaxPolicy2026 = {
  policyCode: "vn_2026_h1",
  effectiveFrom: "2026-01-01",
  baseSalary: BASE_SALARY_BEFORE_DECREE_161,
  siHiCap: BASE_SALARY_BEFORE_DECREE_161 * INSURANCE_CAP_MULTIPLIER,
  personalDeduction: PERSONAL_DEDUCTION_2026,
  dependentDeduction: DEPENDENT_DEDUCTION_2026,
  regionalMinWages: REGIONAL_MIN_WAGES_2026,
  employeeRates: EMPLOYEE_INSURANCE_RATES,
  employerRates: EMPLOYER_INSURANCE_RATES,
  pitBrackets: PIT_BRACKETS_2026,
};

const POLICY_2026_H2: TaxPolicy2026 = {
  policyCode: "vn_2026_h2_decree_161",
  effectiveFrom: "2026-07-01",
  baseSalary: BASE_SALARY_FROM_DECREE_161,
  siHiCap: BASE_SALARY_FROM_DECREE_161 * INSURANCE_CAP_MULTIPLIER,
  personalDeduction: PERSONAL_DEDUCTION_2026,
  dependentDeduction: DEPENDENT_DEDUCTION_2026,
  regionalMinWages: REGIONAL_MIN_WAGES_2026,
  employeeRates: EMPLOYEE_INSURANCE_RATES,
  employerRates: EMPLOYER_INSURANCE_RATES,
  pitBrackets: PIT_BRACKETS_2026,
};

function isOnOrAfterDecree161EffectiveDate(effectiveDate: Date): boolean {
  // Evaluate calendar date in Asia/Ho_Chi_Minh (UTC+7) so ISO date-only strings
  // and Vietnam local timestamps both align cleanly on the 2026-07-01 boundary.
  const vnTime = new Date(effectiveDate.getTime() + VN_TZ_OFFSET_MS);
  const year = vnTime.getUTCFullYear();
  const month = vnTime.getUTCMonth() + 1;
  const day = vnTime.getUTCDate();
  if (year !== 2026) {
    return year > 2026;
  }
  if (month !== 7) {
    return month > 7;
  }
  return day >= 1;
}

export function getTaxPolicy2026(effectiveDate: Date = new Date()): TaxPolicy2026 {
  return isOnOrAfterDecree161EffectiveDate(effectiveDate) ? POLICY_2026_H2 : POLICY_2026_H1;
}

function sanitizeNonNegativeInt(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.round(value);
}

function computeProgressivePit(
  taxableIncomeVnd: number,
  brackets: readonly PitBracket[]
): { totalPitVnd: number; breakdown: PitBracketBreakdown[] } {
  let previousCeiling = 0;
  let totalRawTax = 0;
  const breakdown: PitBracketBreakdown[] = [];

  for (const bracket of brackets) {
    const upperBound = bracket.upTo ?? Number.POSITIVE_INFINITY;
    const taxableInBracket = Math.max(0, Math.min(taxableIncomeVnd, upperBound) - previousCeiling);
    const rawTax = taxableInBracket * bracket.rate;
    totalRawTax += rawTax;

    breakdown.push({
      fromVnd: previousCeiling,
      toVnd: bracket.upTo,
      rate: bracket.rate,
      taxableAmountVnd: taxableInBracket,
      taxAmountVnd: Math.round(rawTax),
    });

    if (bracket.upTo !== null) {
      previousCeiling = bracket.upTo;
    }
  }

  return {
    totalPitVnd: Math.round(totalRawTax),
    breakdown,
  };
}

export function grossToNet2026(input: {
  grossVnd: number;
  dependents?: number;
  region?: VnRegionCode;
  effectiveDate?: Date;
}): SalaryBreakdown2026 {
  const grossVnd = sanitizeNonNegativeInt(input.grossVnd);
  const dependents = sanitizeNonNegativeInt(input.dependents ?? 0);
  const region: VnRegionCode = input.region ?? 1;
  const policy = getTaxPolicy2026(input.effectiveDate);

  const siHiBase = Math.min(grossVnd, policy.siHiCap);
  const uiCap = policy.regionalMinWages[region] * INSURANCE_CAP_MULTIPLIER;
  const uiBase = Math.min(grossVnd, uiCap);

  const socialInsuranceVnd = Math.round(siHiBase * policy.employeeRates.socialInsurance);
  const healthInsuranceVnd = Math.round(siHiBase * policy.employeeRates.healthInsurance);
  const unemploymentInsuranceVnd = Math.round(uiBase * policy.employeeRates.unemploymentInsurance);
  const totalInsuranceVnd = socialInsuranceVnd + healthInsuranceVnd + unemploymentInsuranceVnd;

  const incomeBeforeTaxVnd = Math.max(0, grossVnd - totalInsuranceVnd);
  const personalDeductionVnd = policy.personalDeduction;
  const dependentDeductionVnd = dependents * policy.dependentDeduction;
  const taxableIncomeVnd = Math.max(
    0,
    incomeBeforeTaxVnd - personalDeductionVnd - dependentDeductionVnd
  );

  const { totalPitVnd: pitVnd, breakdown: pitBreakdown } = computeProgressivePit(
    taxableIncomeVnd,
    policy.pitBrackets
  );
  const netVnd = Math.max(0, incomeBeforeTaxVnd - pitVnd);

  const employerSocialInsuranceVnd = Math.round(siHiBase * policy.employerRates.socialInsurance);
  const employerHealthInsuranceVnd = Math.round(siHiBase * policy.employerRates.healthInsurance);
  const employerUnemploymentInsuranceVnd = Math.round(
    uiBase * policy.employerRates.unemploymentInsurance
  );
  const employerTotalCostVnd =
    grossVnd +
    employerSocialInsuranceVnd +
    employerHealthInsuranceVnd +
    employerUnemploymentInsuranceVnd;

  return {
    grossVnd,
    netVnd,
    socialInsuranceVnd,
    healthInsuranceVnd,
    unemploymentInsuranceVnd,
    totalInsuranceVnd,
    incomeBeforeTaxVnd,
    personalDeductionVnd,
    dependentDeductionVnd,
    taxableIncomeVnd,
    pitVnd,
    pitBreakdown,
    employerSocialInsuranceVnd,
    employerHealthInsuranceVnd,
    employerUnemploymentInsuranceVnd,
    employerTotalCostVnd,
    region,
    dependents,
    policy,
  };
}

/**
 * Inverts grossToNet2026 via integer binary search + narrow neighborhood refinement
 * so rounding boundaries across SI/HI/UI/PIT still converge within <= 1 VND.
 */
export function netToGross2026(input: {
  netVnd: number;
  dependents?: number;
  region?: VnRegionCode;
  effectiveDate?: Date;
}): SalaryBreakdown2026 {
  const targetNet = sanitizeNonNegativeInt(input.netVnd);
  const dependents = sanitizeNonNegativeInt(input.dependents ?? 0);
  const region: VnRegionCode = input.region ?? 1;
  const effectiveDate = input.effectiveDate;

  if (targetNet === 0) {
    return grossToNet2026({ grossVnd: 0, dependents, region, effectiveDate });
  }

  let low = targetNet;
  let high = targetNet * 2 + 50_000_000;
  while (grossToNet2026({ grossVnd: high, dependents, region, effectiveDate }).netVnd < targetNet) {
    high *= 2;
  }

  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    const computedNet = grossToNet2026({
      grossVnd: mid,
      dependents,
      region,
      effectiveDate,
    }).netVnd;
    if (computedNet < targetNet) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }

  // Refine within a small integer window to guarantee optimal <= 1 VND accuracy
  // even when multiple Math.round() boundaries cross at the same VND step.
  let best = grossToNet2026({ grossVnd: low, dependents, region, effectiveDate });
  let bestDiff = Math.abs(best.netVnd - targetNet);

  const start = Math.max(targetNet, low - 4);
  const end = low + 4;
  for (let candidate = start; candidate <= end; candidate += 1) {
    const breakdown = grossToNet2026({
      grossVnd: candidate,
      dependents,
      region,
      effectiveDate,
    });
    const diff = Math.abs(breakdown.netVnd - targetNet);
    if (diff < bestDiff || (diff === bestDiff && breakdown.grossVnd < best.grossVnd)) {
      best = breakdown;
      bestDiff = diff;
    }
  }

  return best;
}

export function normalizeJobSalaryToVndGrossEquiv(input: {
  salaryCurrency: SalaryCurrency;
  salaryType: SalaryType;
  salaryMin: number | null;
  salaryMax: number | null;
  isNegotiable: boolean;
  usdToVndRate?: number;
  effectiveDate?: Date;
  region?: VnRegionCode;
}): { minVndGrossEquiv: number | null; maxVndGrossEquiv: number | null } {
  if (input.isNegotiable) {
    return { minVndGrossEquiv: null, maxVndGrossEquiv: null };
  }

  const rate =
    input.usdToVndRate !== undefined &&
    Number.isFinite(input.usdToVndRate) &&
    input.usdToVndRate > 0
      ? input.usdToVndRate
      : DEFAULT_USD_TO_VND_RATE;

  const convertBound = (amount: number | null): number | null => {
    if (amount === null || !Number.isFinite(amount) || amount <= 0) {
      return null;
    }
    const vndAmount =
      input.salaryCurrency === "USD" ? Math.round(amount * rate) : Math.round(amount);
    if (input.salaryType === "gross") {
      return vndAmount;
    }
    return netToGross2026({
      netVnd: vndAmount,
      dependents: 0,
      region: input.region ?? 1,
      effectiveDate: input.effectiveDate,
    }).grossVnd;
  };

  return {
    minVndGrossEquiv: convertBound(input.salaryMin),
    maxVndGrossEquiv: convertBound(input.salaryMax),
  };
}

const VI_DECIMAL_FORMATTER = new Intl.NumberFormat("vi-VN", {
  maximumFractionDigits: 1,
});
const EN_DECIMAL_FORMATTER = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 1,
});
const VI_INT_FORMATTER = new Intl.NumberFormat("vi-VN");
const USD_INT_FORMATTER = new Intl.NumberFormat("en-US");

function formatVndSingle(amount: number, locale: Locale = "vi"): string {
  if (amount >= 1_000_000) {
    if (locale === "en") {
      return `${EN_DECIMAL_FORMATTER.format(amount / 1_000_000)}M VND`;
    }
    return `${VI_DECIMAL_FORMATTER.format(amount / 1_000_000)} triệu`;
  }
  if (locale === "en") {
    return `${USD_INT_FORMATTER.format(Math.round(amount))} VND`;
  }
  return `${VI_INT_FORMATTER.format(Math.round(amount))} ₫`;
}

function formatUsdSingle(amount: number): string {
  return `$${USD_INT_FORMATTER.format(Math.round(amount))}`;
}

export function formatSalaryDisplay(
  input: {
    salaryCurrency: SalaryCurrency;
    salaryType: SalaryType;
    salaryMin: number | null;
    salaryMax: number | null;
    isNegotiable: boolean;
  },
  locale: Locale = "vi"
): { primaryText: string; typeLabel: string } {
  const minVal =
    input.salaryMin !== null && Number.isFinite(input.salaryMin) && input.salaryMin > 0
      ? input.salaryMin
      : null;
  const maxVal =
    input.salaryMax !== null && Number.isFinite(input.salaryMax) && input.salaryMax > 0
      ? input.salaryMax
      : null;

  if (input.isNegotiable || (minVal === null && maxVal === null)) {
    return { primaryText: locale === "en" ? "Negotiable" : "Thỏa thuận", typeLabel: "" };
  }

  const typeLabel = input.salaryType === "net" ? "Net" : "Gross";
  const fromPrefix = locale === "en" ? "From" : "Từ";
  const upToPrefix = locale === "en" ? "Up to" : "Đến";

  if (input.salaryCurrency === "USD") {
    if (minVal !== null && maxVal !== null) {
      const text =
        minVal === maxVal
          ? formatUsdSingle(minVal)
          : `${formatUsdSingle(minVal)} – ${formatUsdSingle(maxVal)}`;
      return { primaryText: text, typeLabel };
    }
    if (minVal !== null) {
      return { primaryText: `${fromPrefix} ${formatUsdSingle(minVal)}`, typeLabel };
    }
    return { primaryText: `${upToPrefix} ${formatUsdSingle(maxVal!)}`, typeLabel };
  }

  if (minVal !== null && maxVal !== null) {
    if (minVal === maxVal) {
      return { primaryText: formatVndSingle(minVal, locale), typeLabel };
    }
    if (minVal >= 1_000_000 && maxVal >= 1_000_000) {
      const decimalFormatter = locale === "en" ? EN_DECIMAL_FORMATTER : VI_DECIMAL_FORMATTER;
      const minMil = decimalFormatter.format(minVal / 1_000_000);
      const maxMil = decimalFormatter.format(maxVal / 1_000_000);
      const suffix = locale === "en" ? "M VND" : " triệu";
      return { primaryText: `${minMil} – ${maxMil}${suffix}`, typeLabel };
    }
    return {
      primaryText: `${formatVndSingle(minVal, locale)} – ${formatVndSingle(maxVal, locale)}`,
      typeLabel,
    };
  }

  if (minVal !== null) {
    return { primaryText: `${fromPrefix} ${formatVndSingle(minVal, locale)}`, typeLabel };
  }

  return { primaryText: `${upToPrefix} ${formatVndSingle(maxVal!, locale)}`, typeLabel };
}
