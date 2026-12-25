import type { PublicJobCardItem, SkillWithActiveCount } from "@/features/jobs/queries";
import { formatSalaryDisplay, grossToNet2026 } from "@/features/salary/calculator-2026";
import { isPortfolioDemoOrg } from "@/lib/demo-showcase";
import type { Locale, Translator } from "@/lib/i18n";
import { formatCityLabel } from "@/lib/locations";

export type StackPulseId = "nextjs" | "go" | "ai" | "devops";
export type StackPulseTone = "sky" | "emerald" | "amber" | "coral";

export interface StackPulseJobPreview {
  id: string;
  href: string;
  title: string;
  companyName: string;
  companySlug: string;
  companyLogoUrl: string | null;
  hasVerifiedDomain: boolean;
  isPortfolioDemo: boolean;
  locationLabel: string;
  salaryPrimary: string;
}

export interface StackPulseBucket {
  id: StackPulseId;
  label: string;
  iconName: string;
  tone: StackPulseTone;
  searchHref: string;
  openJobsCount: number;
  grossMinMillions: number | null;
  grossMaxMillions: number | null;
  estNetMinMillions: number | null;
  estNetMaxMillions: number | null;
  netRatio: number;
  topJobs: StackPulseJobPreview[];
}

interface BucketSpec {
  id: StackPulseId;
  label: string;
  iconName: string;
  tone: StackPulseTone;
  primarySlug: string;
  fallbackQuery: string;
  slugTokens: ReadonlySet<string>;
  pattern: RegExp;
}

const BUCKET_SPECS: readonly BucketSpec[] = [
  {
    id: "nextjs",
    label: "Next.js",
    iconName: "Next.js",
    tone: "sky",
    primarySlug: "nextjs",
    fallbackQuery: "Next.js",
    slugTokens: new Set([
      "nextjs",
      "react",
      "typescript",
      "frontend",
      "vue",
      "javascript",
    ]),
    pattern:
      /(^|[^a-z0-9])(next\.?js|nextjs|react|typescript|frontend|vue\.?js|vue|javascript)([^a-z0-9]|$)/i,
  },
  {
    id: "go",
    label: "Go / Backend",
    iconName: "Go",
    tone: "emerald",
    primarySlug: "go",
    fallbackQuery: "Go",
    slugTokens: new Set([
      "go",
      "golang",
      "nodejs",
      "java",
      "spring",
      "rust",
      "postgresql",
      "backend",
      "dotnet",
      "php",
    ]),
    pattern:
      /(^|[^a-z0-9])(go|golang|node\.?js|nodejs|java|spring|rust|postgresql|postgres|backend|dotnet|\.net|php)([^a-z0-9]|$)/i,
  },
  {
    id: "ai",
    label: "AI / Python",
    iconName: "Python AI",
    tone: "amber",
    primarySlug: "python",
    fallbackQuery: "Python",
    slugTokens: new Set([
      "python",
      "ai",
      "machine-learning",
      "llm",
      "data",
      "pytorch",
      "tensorflow",
      "ai_data",
    ]),
    pattern:
      /(^|[^a-z0-9])(python|ai|machine[- ]learning|llm|data|pytorch|tensorflow)([^a-z0-9]|$)/i,
  },
  {
    id: "devops",
    label: "DevOps / Cloud",
    iconName: "Docker",
    tone: "coral",
    primarySlug: "devops",
    fallbackQuery: "DevOps",
    slugTokens: new Set([
      "devops",
      "kubernetes",
      "docker",
      "aws",
      "gcp",
      "azure",
      "terraform",
      "cloud_devops",
    ]),
    pattern:
      /(^|[^a-z0-9])(devops|kubernetes|k8s|docker|aws|gcp|azure|terraform)([^a-z0-9]|$)/i,
  },
];

const DEFAULT_NET_RATIO = 0.78;
const ONE_MILLION_VND = 1_000_000;

function clampRatio(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_NET_RATIO;
  }
  return Math.max(0, Math.min(1, value));
}

function matchesBucket(job: PublicJobCardItem, spec: BucketSpec): boolean {
  for (const skill of job.skills) {
    const slug = skill.canonicalSlug.trim().toLowerCase();
    const category = skill.category.trim().toLowerCase();
    if (spec.slugTokens.has(slug) || spec.slugTokens.has(category)) {
      return true;
    }
    if (spec.pattern.test(slug) || spec.pattern.test(skill.name)) {
      return true;
    }
  }
  return spec.pattern.test(job.title);
}

function getPublishedTimestamp(job: PublicJobCardItem): number {
  if (!job.publishedAt) {
    return 0;
  }
  const time = new Date(job.publishedAt).getTime();
  return Number.isFinite(time) ? time : 0;
}

function compareJobsForPulse(a: PublicJobCardItem, b: PublicJobCardItem): number {
  const aSalary = a.salaryMaxVndGrossEquiv ?? -1;
  const bSalary = b.salaryMaxVndGrossEquiv ?? -1;
  if (bSalary !== aSalary) {
    return bSalary - aSalary;
  }
  return getPublishedTimestamp(b) - getPublishedTimestamp(a);
}

/**
 * Pure server helper computing live stack salary ranges (Gross & 2026 Net)
 * and top open roles from already-fetched public jobs with zero extra DB queries.
 */
export function buildStackPulseData(
  jobs: readonly PublicJobCardItem[],
  skills: readonly SkillWithActiveCount[],
  locale: Locale,
  t: Translator,
): StackPulseBucket[] {
  const activeSkillSlugs = new Set(
    skills
      .filter((skill) => skill.activeJobsCount > 0)
      .map((skill) => skill.canonicalSlug.trim().toLowerCase()),
  );

  return BUCKET_SPECS.map((spec) => {
    const matchedJobs = jobs.filter((job) => matchesBucket(job, spec));
    const searchHref = activeSkillSlugs.has(spec.primarySlug)
      ? `/viec-lam-it/${spec.primarySlug}`
      : `/search?q=${encodeURIComponent(spec.fallbackQuery)}`;

    const minVndValues: number[] = [];
    const maxVndValues: number[] = [];

    for (const job of matchedJobs) {
      if (job.isNegotiable) {
        continue;
      }
      const minVnd =
        job.salaryMinVndGrossEquiv !== null && job.salaryMinVndGrossEquiv > 0
          ? job.salaryMinVndGrossEquiv
          : null;
      const maxVnd =
        job.salaryMaxVndGrossEquiv !== null && job.salaryMaxVndGrossEquiv > 0
          ? job.salaryMaxVndGrossEquiv
          : null;

      if (minVnd !== null) {
        minVndValues.push(minVnd);
      } else if (maxVnd !== null) {
        minVndValues.push(maxVnd);
      }

      if (maxVnd !== null) {
        maxVndValues.push(maxVnd);
      } else if (minVnd !== null) {
        maxVndValues.push(minVnd);
      }
    }

    let grossMinMillions: number | null = null;
    let grossMaxMillions: number | null = null;
    let estNetMinMillions: number | null = null;
    let estNetMaxMillions: number | null = null;
    let netRatio = DEFAULT_NET_RATIO;

    if (minVndValues.length > 0 && maxVndValues.length > 0) {
      const rawMinVnd = Math.min(...minVndValues);
      const rawMaxVnd = Math.max(rawMinVnd, ...maxVndValues);

      grossMinMillions = Math.round(rawMinVnd / ONE_MILLION_VND);
      grossMaxMillions = Math.round(rawMaxVnd / ONE_MILLION_VND);

      const minNetBreakdown = grossToNet2026({
        grossVnd: rawMinVnd,
        region: 1,
        dependents: 0,
      });
      const maxNetBreakdown = grossToNet2026({
        grossVnd: rawMaxVnd,
        region: 1,
        dependents: 0,
      });

      estNetMinMillions = Math.round(minNetBreakdown.netVnd / ONE_MILLION_VND);
      estNetMaxMillions = Math.round(maxNetBreakdown.netVnd / ONE_MILLION_VND);
      netRatio = clampRatio(maxNetBreakdown.netVnd / rawMaxVnd);
    }

    const topJobs: StackPulseJobPreview[] = [...matchedJobs]
      .sort(compareJobsForPulse)
      .slice(0, 2)
      .map((job) => {
        const salary = formatSalaryDisplay(
          {
            salaryCurrency: job.salaryCurrency,
            salaryType: job.salaryType,
            salaryMin: job.salaryMin,
            salaryMax: job.salaryMax,
            isNegotiable: job.isNegotiable,
          },
          locale,
        );
        return {
          id: job.id,
          href: `/jobs/${job.slug}`,
          title: job.title,
          companyName: job.organization.name,
          companySlug: job.organization.slug,
          companyLogoUrl: job.organization.logoUrl,
          hasVerifiedDomain: job.organization.hasVerifiedDomain,
          isPortfolioDemo: isPortfolioDemoOrg(job.organization.slug),
          locationLabel: `${formatCityLabel(job.citySlug, locale)} · ${t(`jobs.workingForms.${job.workingForm}`)}`,
          salaryPrimary: salary.primaryText,
        };
      });

    return {
      id: spec.id,
      label: spec.label,
      iconName: spec.iconName,
      tone: spec.tone,
      searchHref,
      openJobsCount: matchedJobs.length,
      grossMinMillions,
      grossMaxMillions,
      estNetMinMillions,
      estNetMaxMillions,
      netRatio,
      topJobs,
    };
  });
}
