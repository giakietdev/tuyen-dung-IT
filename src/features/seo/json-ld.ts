import type { JobLevel, SalaryCurrency, SalaryType, WorkingForm } from "@/db/schema";
import type { CompanyReviewSummary } from "@/features/reviews/types";
import { APP_URL_DEFAULT } from "@/lib/constants";
import { isShowcaseOrg } from "@/lib/demo-showcase";
import { getLocationBySlug } from "@/lib/locations";
import { sanitizeRichHtml } from "@/lib/sanitize-html";

export interface JobPostingJsonLdInput {
  id: string;
  slug: string;
  title: string;
  descriptionHtml: string;
  level: JobLevel;
  workingForm: WorkingForm;
  citySlug: string;
  address: string | null;
  salaryCurrency: SalaryCurrency;
  salaryType: SalaryType;
  salaryMin: number | null;
  salaryMax: number | null;
  isNegotiable: boolean;
  publishedAt: Date | null;
  createdAt?: Date | null;
  deadlineAt: Date | null;
  organization: {
    name: string;
    slug: string;
    websiteUrl: string | null;
    logoUrl: string | null;
  };
}

function normalizeOrigin(baseUrl?: string): string {
  const candidate = (baseUrl ?? APP_URL_DEFAULT).trim();
  return candidate.replace(/\/+$/, "");
}

function resolveEmploymentType(level: JobLevel): "INTERN" | "FULL_TIME" {
  return level === "intern" ? "INTERN" : "FULL_TIME";
}

function buildBaseSalary(
  job: Pick<
    JobPostingJsonLdInput,
    "salaryCurrency" | "salaryMin" | "salaryMax" | "isNegotiable"
  >
): Record<string, unknown> | undefined {
  const minVal = typeof job.salaryMin === "number" && job.salaryMin > 0 ? job.salaryMin : null;
  const maxVal = typeof job.salaryMax === "number" && job.salaryMax > 0 ? job.salaryMax : null;

  if (minVal === null && maxVal === null) {
    return undefined;
  }

  const value: Record<string, unknown> = {
    "@type": "QuantitativeValue",
    unitText: "MONTH",
  };

  if (minVal !== null && maxVal !== null) {
    value.minValue = Math.min(minVal, maxVal);
    value.maxValue = Math.max(minVal, maxVal);
  } else if (minVal !== null) {
    value.value = minVal;
  } else if (maxVal !== null) {
    value.value = maxVal;
  }

  return {
    "@type": "MonetaryAmount",
    currency: job.salaryCurrency,
    value,
  };
}

/**
 * Builds a Schema.org JobPosting JSON-LD object compliant with Google Jobs Rich Results.
 * - Sanitizes descriptionHtml once via sanitizeRichHtml (no double-escaping).
 * - Uses real job.address + canonical VN_LOCATIONS mapping (no hardcoded placeholders).
 * - Dynamically emits VND/USD baseSalary and TELECOMMUTE + VN requirements for remote roles.
 */
export function buildJobPostingJsonLd(
  job: JobPostingJsonLdInput,
  baseUrl?: string
): Record<string, unknown> {
  const origin = normalizeOrigin(baseUrl);
  const location = getLocationBySlug(job.citySlug);
  const sanitizedDescription = sanitizeRichHtml(job.descriptionHtml) || job.title;
  const datePosted = (job.publishedAt ?? job.createdAt ?? new Date()).toISOString();
  const streetAddress = job.address?.trim();

  const address: Record<string, string> = {
    "@type": "PostalAddress",
    addressLocality: location?.addressLocality ?? "Việt Nam",
    addressRegion: location?.addressRegion ?? "Việt Nam",
    addressCountry: location?.addressCountry ?? "VN",
  };

  if (streetAddress) {
    address.streetAddress = streetAddress;
  }

  const hiringOrganization: Record<string, unknown> = {
    "@type": "Organization",
    name: job.organization.name,
    sameAs:
      job.organization.websiteUrl?.trim() ||
      `${origin}/companies/${encodeURIComponent(job.organization.slug)}`,
  };

  const rawLogo = job.organization.logoUrl?.trim();
  if (rawLogo) {
    hiringOrganization.logo = rawLogo.startsWith("/") ? `${origin}${rawLogo}` : rawLogo;
  }

  const payload: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: job.title,
    description: sanitizedDescription,
    identifier: {
      "@type": "PropertyValue",
      name: job.organization.name,
      value: job.id,
    },
    datePosted,
    employmentType: resolveEmploymentType(job.level),
    hiringOrganization,
    jobLocation: {
      "@type": "Place",
      address,
    },
    directApply: true,
    url: `${origin}/jobs/${encodeURIComponent(job.slug)}`,
  };

  if (job.deadlineAt) {
    payload.validThrough = job.deadlineAt.toISOString();
  }

  const baseSalary = buildBaseSalary(job);
  if (baseSalary) {
    payload.baseSalary = baseSalary;
  }

  if (job.workingForm === "remote") {
    payload.jobLocationType = "TELECOMMUTE";
    payload.applicantLocationRequirements = {
      "@type": "Country",
      name: "VN",
    };
  }

  return payload;
}

export interface OrganizationJsonLdInput {
  name: string;
  slug: string;
  websiteUrl: string | null;
  logoUrl: string | null;
  citySlug: string | null;
  address: string | null;
}

/**
 * Builds a Schema.org Organization JSON-LD object for `/companies/[slug]`.
 * Strictly emits `aggregateRating` ONLY when `reviewSummary.displayState === "official"`
 * AND the company is NOT a showcase/demo organization (`!isShowcaseOrg(company.slug)`).
 * `JobPosting` JSON-LD NEVER carries `aggregateRating`.
 */
export function buildOrganizationJsonLd(
  company: OrganizationJsonLdInput,
  reviewSummary: CompanyReviewSummary | null | undefined,
  baseUrl?: string
): Record<string, unknown> {
  const origin = normalizeOrigin(baseUrl);
  const profileUrl = `${origin}/companies/${encodeURIComponent(company.slug)}`;

  const payload: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: company.name,
    url: profileUrl,
  };

  const website = company.websiteUrl?.trim();
  if (website) {
    payload.sameAs = website;
  }

  const rawLogo = company.logoUrl?.trim();
  if (rawLogo) {
    payload.logo = rawLogo.startsWith("/") ? `${origin}${rawLogo}` : rawLogo;
  }

  const location = company.citySlug ? getLocationBySlug(company.citySlug) : undefined;
  const streetAddress = company.address?.trim();
  if (location || streetAddress) {
    const address: Record<string, string> = {
      "@type": "PostalAddress",
      addressLocality: location?.addressLocality ?? "Việt Nam",
      addressRegion: location?.addressRegion ?? "Việt Nam",
      addressCountry: location?.addressCountry ?? "VN",
    };
    if (streetAddress) {
      address.streetAddress = streetAddress;
    }
    payload.address = address;
  }

  if (
    reviewSummary &&
    reviewSummary.displayState === "official" &&
    reviewSummary.bayesianScore !== null &&
    reviewSummary.totalCount > 0 &&
    !isShowcaseOrg(company.slug)
  ) {
    payload.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: reviewSummary.bayesianScore,
      bestRating: 5,
      worstRating: 1,
      ratingCount: reviewSummary.totalCount,
    };
  }

  return payload;
}

/**
 * Serializes JSON-LD safely for embedding inside <script type="application/ld+json">.
 * Escapes `<` to `\u003c` to neutralize `</script>` breakout XSS payloads.
 */
export function serializeJsonLdSafe(data: Record<string, unknown>): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
