import { z } from "zod";
import {
  JOB_LEVELS,
  WORKING_FORMS,
  type JobLevel,
  type WorkingForm,
} from "@/db/schema/jobs";
import { MAX_PUBLIC_SEARCH_PAGE } from "@/lib/constants";
import { isValidCitySlug } from "@/lib/locations";

export const JOB_SEARCH_SORTS = ["relevance", "newest", "salary_desc"] as const;
export type JobSearchSort = (typeof JOB_SEARCH_SORTS)[number];

export const DEFAULT_JOB_SEARCH_PAGE_SIZE = 20;
export const MAX_JOB_SEARCH_PAGE_SIZE = 50;
export const MAX_JOB_SEARCH_QUERY_LENGTH = 120;
export const MAX_JOB_SEARCH_SKILLS = 10;

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const JOB_LEVEL_SET: ReadonlySet<string> = new Set(JOB_LEVELS);
const WORKING_FORM_SET: ReadonlySet<string> = new Set(WORKING_FORMS);
const SORT_SET: ReadonlySet<string> = new Set(JOB_SEARCH_SORTS);

export interface JobSearchFilters {
  q: string;
  skills: string[];
  level: JobLevel[];
  workingForm: WorkingForm[];
  city: string | null;
  salaryMinVnd: number | null;
  salaryMaxVnd: number | null;
  verifiedDomainOnly: boolean;
  companySlug: string | null;
  sort: JobSearchSort;
  page: number;
  pageSize: number;
}

function getFirstParam(
  raw: Record<string, string | string[] | undefined>,
  keys: readonly string[]
): string | undefined {
  for (const key of keys) {
    const value = raw[key];
    if (Array.isArray(value)) {
      const first = value.find((item) => item.trim().length > 0);
      if (first !== undefined) {
        return first;
      }
    } else if (typeof value === "string" && value.trim().length > 0) {
      return value;
    }
  }
  return undefined;
}

function getMultiParam(
  raw: Record<string, string | string[] | undefined>,
  keys: readonly string[]
): string[] {
  const tokens: string[] = [];
  for (const key of keys) {
    const value = raw[key];
    if (value === undefined) {
      continue;
    }
    const items = Array.isArray(value) ? value : [value];
    for (const item of items) {
      for (const part of item.split(",")) {
        const trimmed = part.trim().toLowerCase();
        if (trimmed.length > 0) {
          tokens.push(trimmed);
        }
      }
    }
  }
  return Array.from(new Set(tokens));
}

function parsePositiveInt(value: string | undefined): number | null {
  if (!value) {
    return null;
  }
  const parsed = Number.parseInt(value.trim(), 10);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return null;
  }
  return parsed;
}

function parseBooleanFlag(value: string | undefined): boolean {
  if (!value) {
    return false;
  }
  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes";
}

function sanitizeQueryString(raw: string | undefined): string {
  if (!raw) {
    return "";
  }
  return raw.replace(/\s+/g, " ").trim().slice(0, MAX_JOB_SEARCH_QUERY_LENGTH);
}

/**
 * Normalizes a partial JobSearchFilters object (from Server Components or tests)
 * into a safe, bounded JobSearchFilters structure.
 */
export function normalizeJobSearchFilters(
  input: Partial<JobSearchFilters> = {}
): JobSearchFilters {
  const q = sanitizeQueryString(input.q);

  const skills = Array.from(
    new Set(
      (input.skills ?? [])
        .map((s) => s.trim().toLowerCase())
        .filter((s) => SLUG_RE.test(s))
    )
  ).slice(0, MAX_JOB_SEARCH_SKILLS);

  const level = Array.from(
    new Set(
      (input.level ?? [])
        .map((item) => item.trim().toLowerCase())
        .filter((item): item is JobLevel => JOB_LEVEL_SET.has(item))
    )
  );

  const workingForm = Array.from(
    new Set(
      (input.workingForm ?? [])
        .map((item) => item.trim().toLowerCase())
        .filter((item): item is WorkingForm => WORKING_FORM_SET.has(item))
    )
  );

  const rawCity = input.city?.trim().toLowerCase() ?? "";
  const city = rawCity && isValidCitySlug(rawCity) ? rawCity : null;

  let salaryMinVnd =
    typeof input.salaryMinVnd === "number" &&
    Number.isFinite(input.salaryMinVnd) &&
    input.salaryMinVnd >= 0
      ? Math.floor(input.salaryMinVnd)
      : null;

  let salaryMaxVnd =
    typeof input.salaryMaxVnd === "number" &&
    Number.isFinite(input.salaryMaxVnd) &&
    input.salaryMaxVnd >= 0
      ? Math.floor(input.salaryMaxVnd)
      : null;

  if (salaryMinVnd !== null && salaryMaxVnd !== null && salaryMinVnd > salaryMaxVnd) {
    [salaryMinVnd, salaryMaxVnd] = [salaryMaxVnd, salaryMinVnd];
  }

  const rawCompany = input.companySlug?.trim().toLowerCase() ?? "";
  const companySlug = rawCompany && SLUG_RE.test(rawCompany) ? rawCompany : null;

  const defaultSort: JobSearchSort = q.length > 0 ? "relevance" : "newest";
  const sort: JobSearchSort =
    input.sort && SORT_SET.has(input.sort) ? input.sort : defaultSort;

  const page =
    typeof input.page === "number" && Number.isFinite(input.page) && input.page >= 1
      ? Math.min(MAX_PUBLIC_SEARCH_PAGE, Math.floor(input.page))
      : 1;

  const rawPageSize =
    typeof input.pageSize === "number" && Number.isFinite(input.pageSize)
      ? Math.floor(input.pageSize)
      : DEFAULT_JOB_SEARCH_PAGE_SIZE;
  const pageSize = Math.min(MAX_JOB_SEARCH_PAGE_SIZE, Math.max(1, rawPageSize));

  return {
    q,
    skills,
    level,
    workingForm,
    city,
    salaryMinVnd,
    salaryMaxVnd,
    verifiedDomainOnly: Boolean(input.verifiedDomainOnly),
    companySlug,
    sort,
    page,
    pageSize,
  };
}

/**
 * Parses URL searchParams (App Router `searchParams` object) into validated JobSearchFilters.
 */
export function parseJobSearchParams(
  raw: Record<string, string | string[] | undefined>
): JobSearchFilters {
  const q = sanitizeQueryString(getFirstParam(raw, ["q", "query"]));
  const skills = getMultiParam(raw, ["skills", "skill"]);
  const level = getMultiParam(raw, ["level", "levels"]).filter((v): v is JobLevel =>
    JOB_LEVEL_SET.has(v)
  );
  const workingForm = getMultiParam(raw, ["workingForm", "working_form"]).filter(
    (v): v is WorkingForm => WORKING_FORM_SET.has(v)
  );

  const city = getFirstParam(raw, ["city"]) ?? null;
  const salaryMinVnd = parsePositiveInt(getFirstParam(raw, ["salaryMinVnd", "salaryMin"]));
  const salaryMaxVnd = parsePositiveInt(getFirstParam(raw, ["salaryMaxVnd", "salaryMax"]));
  const verifiedDomainOnly = parseBooleanFlag(
    getFirstParam(raw, ["verifiedDomainOnly", "verified_domain"])
  );
  const companySlug = getFirstParam(raw, ["companySlug", "company"]) ?? null;

  const rawSort = getFirstParam(raw, ["sort"])?.trim().toLowerCase();
  const sort = rawSort && SORT_SET.has(rawSort) ? (rawSort as JobSearchSort) : undefined;

  const page = parsePositiveInt(getFirstParam(raw, ["page"])) ?? 1;
  const pageSize =
    parsePositiveInt(getFirstParam(raw, ["pageSize", "limit"])) ??
    DEFAULT_JOB_SEARCH_PAGE_SIZE;

  return normalizeJobSearchFilters({
    q,
    skills,
    level,
    workingForm,
    city,
    salaryMinVnd,
    salaryMaxVnd,
    verifiedDomainOnly,
    companySlug,
    sort,
    page: Math.max(1, page),
    pageSize,
  });
}

/**
 * Serializes JobSearchFilters into canonical query string parameters (without leading `?`).
 */
export function serializeJobSearchParams(filters: Partial<JobSearchFilters>): string {
  const normalized = normalizeJobSearchFilters(filters);
  const params = new URLSearchParams();

  if (normalized.q) {
    params.set("q", normalized.q);
  }
  if (normalized.skills.length > 0) {
    params.set("skills", normalized.skills.join(","));
  }
  if (normalized.level.length > 0) {
    params.set("level", normalized.level.join(","));
  }
  if (normalized.workingForm.length > 0) {
    params.set("workingForm", normalized.workingForm.join(","));
  }
  if (normalized.city) {
    params.set("city", normalized.city);
  }
  if (normalized.salaryMinVnd !== null) {
    params.set("salaryMinVnd", String(normalized.salaryMinVnd));
  }
  if (normalized.salaryMaxVnd !== null) {
    params.set("salaryMaxVnd", String(normalized.salaryMaxVnd));
  }
  if (normalized.verifiedDomainOnly) {
    params.set("verifiedDomainOnly", "1");
  }
  if (normalized.companySlug) {
    params.set("companySlug", normalized.companySlug);
  }

  const defaultSort: JobSearchSort = normalized.q ? "relevance" : "newest";
  if (normalized.sort !== defaultSort) {
    params.set("sort", normalized.sort);
  }
  if (normalized.page > 1) {
    params.set("page", String(normalized.page));
  }
  if (normalized.pageSize !== DEFAULT_JOB_SEARCH_PAGE_SIZE) {
    params.set("pageSize", String(normalized.pageSize));
  }

  return params.toString();
}

const optionalEmailSchema = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().trim().email("Email liên hệ không hợp lệ.").max(255).optional()
);

export const JOB_REPORT_TYPES = [
  "scam_job",
  "spam_company",
  "bug_report",
  "feature_feedback",
] as const;
export type JobReportType = (typeof JOB_REPORT_TYPES)[number];

export const reportJobSchema = z.object({
  jobId: z.string().uuid("Mã tin tuyển dụng không hợp lệ."),
  type: z.enum(JOB_REPORT_TYPES).default("scam_job"),
  description: z
    .string()
    .trim()
    .min(10, "Vui lòng mô tả chi tiết ít nhất 10 ký tự để quản trị viên xử lý.")
    .max(2000, "Nội dung báo cáo không được vượt quá 2.000 ký tự."),
  reporterEmail: optionalEmailSchema,
});

export type ReportJobInput = z.input<typeof reportJobSchema>;
export type ReportJobParsed = z.infer<typeof reportJobSchema>;
