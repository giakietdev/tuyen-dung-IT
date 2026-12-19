import { z } from "zod";
import { COMPANY_MODELS, JOB_LEVELS, WORKING_FORMS, type CompanyModel, type JobLevel, type WorkingForm } from "@/db/schema";
import {
  MCP_PROTOCOL_VERSION,
  MCP_TOOL_DEFINITIONS,
  resolvePublicOrigin,
} from "@/features/agent-readiness/catalog";
import {
  getPublicCompanyBySlug,
  listVerifiedCompanies,
} from "@/features/companies/queries";
import {
  getHomepageStats,
  getPublicJobBySlug,
  searchPublicJobs,
  type PublicJobCardItem,
} from "@/features/jobs/queries";
import {
  formatSalaryDisplay,
  grossToNet2026,
  netToGross2026,
  type SalaryBreakdown2026,
} from "@/features/salary/calculator-2026";
import {
  APP_DOMAIN,
  APP_VERSION,
  CONTACT_EMAIL,
  DEFAULT_USD_TO_VND_RATE,
} from "@/lib/constants";
import { formatCityLabel, type VnRegionCode } from "@/lib/locations";

export const MCP_MAX_BATCH_SIZE = 10;

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: unknown;
}

export interface JsonRpcSuccessResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result: unknown;
}

export interface JsonRpcErrorObject {
  code: number;
  message: string;
  data?: unknown;
}

export interface JsonRpcErrorResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  error: JsonRpcErrorObject;
}

export type JsonRpcResponse = JsonRpcSuccessResponse | JsonRpcErrorResponse;

export interface McpDispatchResult {
  status: number;
  body: JsonRpcResponse | JsonRpcResponse[] | null;
}

const JOB_LEVEL_SET: ReadonlySet<string> = new Set(JOB_LEVELS);
const WORKING_FORM_SET: ReadonlySet<string> = new Set(WORKING_FORMS);
const COMPANY_MODEL_SET: ReadonlySet<string> = new Set(COMPANY_MODELS);

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const salary2026InputSchema = z.object({
  amount: z.coerce
    .number()
    .finite()
    .min(0, "Mức lương không được âm.")
    .max(5_000_000_000, "Mức lương vượt quá giới hạn hỗ trợ."),
  direction: z.enum(["gross_to_net", "net_to_gross"]).default("gross_to_net"),
  currency: z.enum(["VND", "USD"]).default("VND"),
  usdToVndRate: z.coerce
    .number()
    .finite()
    .positive("Tỷ giá USD/VND phải lớn hơn 0.")
    .max(1_000_000)
    .default(DEFAULT_USD_TO_VND_RATE),
  dependents: z.coerce.number().int().min(0).max(20).default(0),
  region: z.coerce
    .number()
    .int()
    .refine((v): v is VnRegionCode => v === 1 || v === 2 || v === 3 || v === 4, {
      message: "Vùng lương tối thiểu phải là 1, 2, 3 hoặc 4.",
    })
    .default(1),
  effectiveDate: z
    .string()
    .trim()
    .regex(isoDateRegex, "effectiveDate phải theo định dạng YYYY-MM-DD.")
    .optional(),
});

export type Salary2026Input = z.infer<typeof salary2026InputSchema>;

export interface Salary2026CalculationResult {
  input: {
    amount: number;
    direction: "gross_to_net" | "net_to_gross";
    currency: "VND" | "USD";
    usdToVndRate: number;
    amountVnd: number;
    dependents: number;
    region: VnRegionCode;
    effectiveDate: string;
  };
  breakdown: SalaryBreakdown2026;
}

function parseEffectiveDate(dateStr: string | undefined): { date: Date; iso: string } {
  if (dateStr && isoDateRegex.test(dateStr)) {
    const parsed = new Date(`${dateStr}T00:00:00+07:00`);
    if (!Number.isNaN(parsed.getTime())) {
      return { date: parsed, iso: dateStr };
    }
  }
  const now = new Date();
  return { date: now, iso: now.toISOString().slice(0, 10) };
}

export function computeSalary2026(parsed: Salary2026Input): Salary2026CalculationResult {
  const amountVnd =
    parsed.currency === "USD"
      ? Math.round(parsed.amount * parsed.usdToVndRate)
      : Math.round(parsed.amount);
  const { date, iso } = parseEffectiveDate(parsed.effectiveDate);

  const breakdown =
    parsed.direction === "net_to_gross"
      ? netToGross2026({
          netVnd: amountVnd,
          dependents: parsed.dependents,
          region: parsed.region,
          effectiveDate: date,
        })
      : grossToNet2026({
          grossVnd: amountVnd,
          dependents: parsed.dependents,
          region: parsed.region,
          effectiveDate: date,
        });

  return {
    input: {
      amount: parsed.amount,
      direction: parsed.direction,
      currency: parsed.currency,
      usdToVndRate: parsed.usdToVndRate,
      amountVnd,
      dependents: parsed.dependents,
      region: parsed.region,
      effectiveDate: iso,
    },
    breakdown,
  };
}

function stripHtmlToPlainText(html: string | null | undefined, maxLength = 4000): string {
  if (!html) {
    return "";
  }
  const plain = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|li|h1|h2|h3|h4|div|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (plain.length <= maxLength) {
    return plain;
  }
  return `${plain.slice(0, maxLength - 1)}…`;
}

export function formatPublicJobForAgent(job: PublicJobCardItem, origin: string) {
  const salary = formatSalaryDisplay({
    salaryCurrency: job.salaryCurrency,
    salaryType: job.salaryType,
    salaryMin: job.salaryMin,
    salaryMax: job.salaryMax,
    isNegotiable: job.isNegotiable,
  });

  return {
    id: job.id,
    slug: job.slug,
    url: `${origin}/jobs/${encodeURIComponent(job.slug)}`,
    title: job.title,
    level: job.level,
    workingForm: job.workingForm,
    citySlug: job.citySlug,
    cityLabel: formatCityLabel(job.citySlug),
    salaryDisplay: salary.typeLabel
      ? `${salary.primaryText} (${salary.typeLabel})`
      : salary.primaryText,
    salaryCurrency: job.salaryCurrency,
    salaryType: job.salaryType,
    salaryMin: job.salaryMin,
    salaryMax: job.salaryMax,
    isNegotiable: job.isNegotiable,
    salaryMinVndGrossEquiv: job.salaryMinVndGrossEquiv,
    salaryMaxVndGrossEquiv: job.salaryMaxVndGrossEquiv,
    headcount: job.headcount,
    hiredCount: job.hiredCount,
    publishedAt: job.publishedAt?.toISOString() ?? null,
    deadlineAt: job.deadlineAt?.toISOString() ?? null,
    skills: job.skills.map((s) => ({
      name: s.name,
      slug: s.canonicalSlug,
      requirementType: s.requirementType,
    })),
    company: {
      name: job.organization.name,
      slug: job.organization.slug,
      url: `${origin}/companies/${encodeURIComponent(job.organization.slug)}`,
      companyModel: job.organization.companyModel,
      companySize: job.organization.companySize,
      hasVerifiedDomain: job.organization.hasVerifiedDomain,
      trustMetrics90d: job.organization.trustMetrics
        ? {
            totalApps90d: job.organization.trustMetrics.totalApps90d,
            respondedApps14d90d: job.organization.trustMetrics.respondedApps14d90d,
            responseRate90d: job.organization.trustMetrics.responseRate90d,
            medianResponseHours90d: job.organization.trustMetrics.medianResponseHours90d,
            sampleQualified: job.organization.trustMetrics.sampleQualified,
          }
        : null,
    },
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function asStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string");
  }
  if (typeof value === "string" && value.trim().length > 0) {
    return value
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
  }
  return [];
}

function asFiniteNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return undefined;
}

function buildToolTextResult(payload: unknown, isError = false) {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(payload, null, 2),
      },
    ],
    structuredContent: payload,
    isError,
  };
}

async function executeSearchJobsTool(args: Record<string, unknown>, origin: string) {
  const q =
    typeof args.q === "string"
      ? args.q
      : typeof args.keyword === "string"
        ? args.keyword
        : "";
  const skillList = [
    ...asStringArray(args.skills),
    ...asStringArray(args.skill),
  ];
  const levelList = asStringArray(args.level)
    .map((item) => item.toLowerCase())
    .filter((item): item is JobLevel => JOB_LEVEL_SET.has(item));
  const workingFormList = asStringArray(args.workingForm)
    .map((item) => item.toLowerCase())
    .filter((item): item is WorkingForm => WORKING_FORM_SET.has(item));
  const sort =
    args.sort === "relevance" || args.sort === "newest" || args.sort === "salary_desc"
      ? args.sort
      : undefined;

  const limit = asFiniteNumber(args.limit) ?? asFiniteNumber(args.pageSize) ?? 10;
  const page = asFiniteNumber(args.page) ?? 1;

  const result = await searchPublicJobs({
    q,
    skills: skillList,
    level: levelList,
    workingForm: workingFormList,
    city: typeof args.city === "string" ? args.city : null,
    salaryMinVnd: asFiniteNumber(args.salaryMinVnd) ?? null,
    salaryMaxVnd: asFiniteNumber(args.salaryMaxVnd) ?? null,
    verifiedDomainOnly: Boolean(args.verifiedDomainOnly),
    companySlug: typeof args.companySlug === "string" ? args.companySlug : null,
    sort,
    page,
    pageSize: Math.min(50, Math.max(1, Math.floor(limit))),
  });

  return buildToolTextResult({
    total: result.total,
    page: result.page,
    pageSize: result.pageSize,
    totalPages: result.totalPages,
    appliedFilters: result.appliedFilters,
    jobs: result.items.map((item) => formatPublicJobForAgent(item, origin)),
  });
}

async function executeGetJobDetailsTool(args: Record<string, unknown>, origin: string) {
  const slug = typeof args.slug === "string" ? args.slug.trim() : "";
  if (!slug) {
    return buildToolTextResult({ error: "Missing required parameter: slug" }, true);
  }

  const job = await getPublicJobBySlug(slug);
  if (!job) {
    return buildToolTextResult({ error: `Job not found for slug "${slug}"` }, true);
  }

  const summary = formatPublicJobForAgent(job, origin);
  return buildToolTextResult({
    ...summary,
    status: job.status,
    isAcceptingApplications: job.isAcceptingApplications,
    address: job.address,
    benefits: job.benefits,
    viewsCount: job.viewsCount,
    descriptionText: stripHtmlToPlainText(job.descriptionHtml, 5000),
    screeningQuestions: job.screeningQuestions.map((q) => ({
      sortOrder: q.sortOrder,
      questionText: q.questionText,
      answerType: q.answerType,
      isRequired: q.isRequired,
      isKnockout: q.isKnockout,
    })),
    company: {
      ...summary.company,
      websiteUrl: job.organization.websiteUrl,
      address: job.organization.address,
      workingTime: job.organization.workingTime,
      overtimePolicy: job.organization.overtimePolicy,
    },
  });
}

async function executeListCompaniesTool(args: Record<string, unknown>, origin: string) {
  const rawModel = typeof args.model === "string" ? args.model.trim().toLowerCase() : "";
  const model = COMPANY_MODEL_SET.has(rawModel) ? (rawModel as CompanyModel) : undefined;
  const page = asFiniteNumber(args.page) ?? 1;
  const limit = asFiniteNumber(args.limit) ?? asFiniteNumber(args.pageSize) ?? 12;

  const result = await listVerifiedCompanies({
    q: typeof args.q === "string" ? args.q : undefined,
    city: typeof args.city === "string" ? args.city : undefined,
    model,
    page,
    pageSize: Math.min(50, Math.max(1, Math.floor(limit))),
  });

  return buildToolTextResult({
    total: result.total,
    page: result.page,
    pageSize: result.pageSize,
    totalPages: result.totalPages,
    companies: result.items.map((company) => ({
      id: company.id,
      name: company.name,
      slug: company.slug,
      url: `${origin}/companies/${encodeURIComponent(company.slug)}`,
      websiteUrl: company.websiteUrl,
      citySlug: company.citySlug,
      cityLabel: company.citySlug ? formatCityLabel(company.citySlug) : null,
      companyModel: company.companyModel,
      companySize: company.companySize,
      hasVerifiedDomain: company.hasVerifiedDomain,
      activeJobsCount: company.activeJobsCount,
      trustMetrics90d: company.trustMetrics
        ? {
            totalApps90d: company.trustMetrics.totalApps90d,
            respondedApps14d90d: company.trustMetrics.respondedApps14d90d,
            responseRate90d: company.trustMetrics.responseRate90d,
            medianResponseHours90d: company.trustMetrics.medianResponseHours90d,
            sampleQualified: company.trustMetrics.sampleQualified,
            computedAt: company.trustMetrics.computedAt?.toISOString() ?? null,
          }
        : null,
      reviewSummary: {
        displayState: company.reviewSummary.displayState,
        bayesianScore: company.reviewSummary.bayesianScore,
        verifiedCount: company.reviewSummary.verifiedCount,
        totalCount: company.reviewSummary.totalCount,
      },
    })),
  });
}

async function executeGetCompanyDetailsTool(args: Record<string, unknown>, origin: string) {
  const slug = typeof args.slug === "string" ? args.slug.trim() : "";
  if (!slug) {
    return buildToolTextResult({ error: "Missing required parameter: slug" }, true);
  }

  const company = await getPublicCompanyBySlug(slug);
  if (!company) {
    return buildToolTextResult({ error: `Verified company not found for slug "${slug}"` }, true);
  }

  return buildToolTextResult({
    id: company.id,
    name: company.name,
    slug: company.slug,
    url: `${origin}/companies/${encodeURIComponent(company.slug)}`,
    websiteUrl: company.websiteUrl,
    citySlug: company.citySlug,
    cityLabel: company.citySlug ? formatCityLabel(company.citySlug) : null,
    address: company.address,
    companyModel: company.companyModel,
    companySize: company.companySize,
    workingTime: company.workingTime,
    overtimePolicy: company.overtimePolicy,
    hasVerifiedDomain: company.hasVerifiedDomain,
    verifiedAt: company.verifiedAt?.toISOString() ?? null,
    descriptionText: stripHtmlToPlainText(company.descriptionHtml, 3000),
    activeJobsCount: company.activeJobsCount,
    trustMetrics90d: company.trustMetrics
      ? {
          totalApps90d: company.trustMetrics.totalApps90d,
          respondedApps14d90d: company.trustMetrics.respondedApps14d90d,
          responseRate90d: company.trustMetrics.responseRate90d,
          medianResponseHours90d: company.trustMetrics.medianResponseHours90d,
          sampleQualified: company.trustMetrics.sampleQualified,
          computedAt: company.trustMetrics.computedAt?.toISOString() ?? null,
        }
      : null,
    reviewSummary: {
      displayState: company.reviewSummary.displayState,
      bayesianScore: company.reviewSummary.bayesianScore,
      verifiedCount: company.reviewSummary.verifiedCount,
      totalCount: company.reviewSummary.totalCount,
    },
    activeJobs: company.activeJobs.map((job) => formatPublicJobForAgent(job, origin)),
  });
}

function executeCalculateSalaryTool(args: Record<string, unknown>) {
  const parsed = salary2026InputSchema.safeParse(args);
  if (!parsed.success) {
    return buildToolTextResult(
      {
        error: "Invalid salary calculation parameters",
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
      true
    );
  }

  return buildToolTextResult(computeSalary2026(parsed.data));
}

async function executeGetPlatformInfoTool(origin: string) {
  const stats = await getHomepageStats();
  return buildToolTextResult({
    name: "VN.ITJobs",
    version: APP_VERSION,
    domain: APP_DOMAIN,
    url: origin,
    contactEmail: CONTACT_EMAIL,
    phase: "Phase 1 Free Beta (100% Free Community Platform)",
    stats,
    endpoints: {
      search: `${origin}/.well-known/search`,
      jobsSearchApi: `${origin}/api/v1/jobs/search`,
      salaryApi: `${origin}/api/v1/salary/gross-net`,
      mcp: `${origin}/mcp`,
      mcpServerCard: `${origin}/.well-known/mcp/server-card.json`,
      apiCatalog: `${origin}/.well-known/api-catalog`,
      agentSkills: `${origin}/.well-known/agent-skills/index.json`,
      openApi: `${origin}/openapi.json`,
      llmsTxt: `${origin}/llms.txt`,
      docs: `${origin}/docs`,
      salaryCalculator: `${origin}/salary`,
    },
  });
}

async function callMcpTool(
  toolName: string,
  rawArgs: unknown,
  origin: string
): Promise<ReturnType<typeof buildToolTextResult>> {
  const args = asRecord(rawArgs);
  switch (toolName) {
    case "search_jobs":
      return executeSearchJobsTool(args, origin);
    case "get_job_details":
      return executeGetJobDetailsTool(args, origin);
    case "list_companies":
      return executeListCompaniesTool(args, origin);
    case "get_company_details":
      return executeGetCompanyDetailsTool(args, origin);
    case "calculate_salary_2026":
      return executeCalculateSalaryTool(args);
    case "get_platform_info":
      return executeGetPlatformInfoTool(origin);
    default:
      throw new McpMethodError(-32602, `Unknown tool: ${toolName}`);
  }
}

class McpMethodError extends Error {
  readonly code: number;

  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

function makeErrorResponse(
  id: string | number | null,
  code: number,
  message: string
): JsonRpcErrorResponse {
  return {
    jsonrpc: "2.0",
    id,
    error: { code, message },
  };
}

function extractValidId(value: unknown): string | number | null | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (value === null || typeof value === "string" || typeof value === "number") {
    return value;
  }
  return null;
}

async function handleSingleRpcMessage(
  raw: unknown,
  origin: string
): Promise<JsonRpcResponse | null> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return makeErrorResponse(null, -32600, "Invalid Request");
  }

  const record = raw as Record<string, unknown>;
  const id = extractValidId(record.id);
  const isNotification = record.id === undefined;

  if (record.jsonrpc !== "2.0" || typeof record.method !== "string" || !record.method.trim()) {
    return makeErrorResponse(id ?? null, -32600, "Invalid Request");
  }

  const method = record.method.trim();

  if (method === "notifications/initialized" || method === "notifications/cancelled") {
    return isNotification ? null : { jsonrpc: "2.0", id: id ?? null, result: {} };
  }

  try {
    const result = await dispatchRpcMethod(method, record.params, origin);
    if (isNotification) {
      return null;
    }
    return {
      jsonrpc: "2.0",
      id: id ?? null,
      result,
    };
  } catch (err) {
    if (isNotification) {
      return null;
    }
    if (err instanceof McpMethodError) {
      return makeErrorResponse(id ?? null, err.code, err.message);
    }
    return makeErrorResponse(id ?? null, -32603, "Internal error");
  }
}

async function dispatchRpcMethod(
  method: string,
  params: unknown,
  origin: string
): Promise<unknown> {
  switch (method) {
    case "initialize":
      return {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {
          tools: {
            listChanged: false,
          },
        },
        serverInfo: {
          name: "vn-itjobs-mcp",
          title: "VN.ITJobs v2 Read-Only MCP Server",
          version: APP_VERSION,
        },
        instructions:
          "Read-only MCP server for VN.ITJobs v2 (vnitjobs.me). Use search_jobs, get_job_details, list_companies, get_company_details, calculate_salary_2026, and get_platform_info.",
      };
    case "ping":
      return {};
    case "tools/list":
      return {
        tools: MCP_TOOL_DEFINITIONS,
      };
    case "tools/call": {
      const p = asRecord(params);
      const name = typeof p.name === "string" ? p.name.trim() : "";
      if (!name) {
        throw new McpMethodError(-32602, "Missing required parameter: name");
      }
      return callMcpTool(name, p.arguments, origin);
    }
    default:
      throw new McpMethodError(-32601, `Method not found: ${method}`);
  }
}

export async function handleMcpJsonRpcPayload(
  payload: unknown,
  baseUrl?: string
): Promise<McpDispatchResult> {
  const origin = resolvePublicOrigin(baseUrl);

  if (Array.isArray(payload)) {
    if (payload.length === 0) {
      return {
        status: 400,
        body: makeErrorResponse(null, -32600, "Invalid Request: empty batch"),
      };
    }
    if (payload.length > MCP_MAX_BATCH_SIZE) {
      return {
        status: 400,
        body: makeErrorResponse(
          null,
          -32600,
          `Invalid Request: batch size exceeds maximum of ${MCP_MAX_BATCH_SIZE}`
        ),
      };
    }

    const responses: JsonRpcResponse[] = [];
    for (const item of payload) {
      const response = await handleSingleRpcMessage(item, origin);
      if (response !== null) {
        responses.push(response);
      }
    }

    if (responses.length === 0) {
      return { status: 202, body: null };
    }
    return { status: 200, body: responses };
  }

  const single = await handleSingleRpcMessage(payload, origin);
  if (single === null) {
    return { status: 202, body: null };
  }
  return { status: 200, body: single };
}
