import { createHash } from "node:crypto";
import {
  APP_DOMAIN,
  APP_URL_DEFAULT,
  APP_VERSION,
  CONTACT_EMAIL,
} from "@/lib/constants";
import { getServerEnv } from "@/lib/env";
import { extractTrustedClientIp } from "@/lib/request-ip";

export const MCP_PROTOCOL_VERSION = "2025-03-26" as const;
export const AGENT_SKILLS_SCHEMA_URL =
  "https://schemas.agentskills.io/discovery/0.2.0/schema.json" as const;
export const CONTENT_SIGNAL_HEADER =
  "ai-train=no, search=yes, ai-input=yes" as const;

export const PUBLIC_AGENT_CACHE_HEADERS: Readonly<Record<string, string>> = {
  "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
  "Content-Signal": CONTENT_SIGNAL_HEADER,
};

export interface McpToolDefinition {
  name:
    | "search_jobs"
    | "get_job_details"
    | "list_companies"
    | "get_company_details"
    | "calculate_salary_2026"
    | "get_platform_info";
  description: string;
  annotations: {
    readOnlyHint: true;
    destructiveHint: false;
    idempotentHint: true;
    openWorldHint: false;
  };
  inputSchema: Record<string, unknown>;
}

export const MCP_TOOL_DEFINITIONS: readonly McpToolDefinition[] = [
  {
    name: "search_jobs",
    description:
      "Search active, verified IT jobs in Vietnam on VN.ITJobs v2 with Vietnamese FTS, skill slugs, city, level, working form, and VND gross-equivalent salary range filters.",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        q: {
          type: "string",
          description: "Free-text search query (title, tech stack, company name).",
        },
        keyword: {
          type: "string",
          description: "Alias for `q`.",
        },
        skills: {
          type: "array",
          items: { type: "string" },
          description: "Canonical skill slugs (AND intersection), e.g. ['typescript', 'nextjs'].",
        },
        skill: {
          type: "string",
          description: "Single canonical skill slug alias.",
        },
        city: {
          type: "string",
          description: "City slug: ho-chi-minh, ha-noi, da-nang, can-tho, hai-phong, binh-duong, hue, nha-trang, toan-quoc.",
        },
        level: {
          type: "array",
          items: {
            type: "string",
            enum: ["intern", "fresher", "junior", "middle", "senior", "lead", "manager"],
          },
          description: "Target seniority levels.",
        },
        workingForm: {
          type: "array",
          items: { type: "string", enum: ["onsite", "hybrid", "remote"] },
          description: "Working form filter.",
        },
        salaryMinVnd: {
          type: "integer",
          minimum: 0,
          description: "Minimum monthly Gross-equivalent salary in VND.",
        },
        salaryMaxVnd: {
          type: "integer",
          minimum: 0,
          description: "Maximum monthly Gross-equivalent salary in VND.",
        },
        verifiedDomainOnly: {
          type: "boolean",
          description: "If true, only include jobs from organizations with verified corporate email domains.",
        },
        companySlug: {
          type: "string",
          description: "Filter jobs by verified company slug.",
        },
        sort: {
          type: "string",
          enum: ["relevance", "newest", "salary_desc"],
          description: "Sort order (defaults to relevance when query is present, otherwise newest).",
        },
        page: {
          type: "integer",
          minimum: 1,
          default: 1,
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 50,
          default: 10,
          description: "Number of jobs per page (max 50).",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_job_details",
    description:
      "Retrieve complete public details of an IT job posting on VN.ITJobs v2 by its URL slug, including salary, skills, screening questions, and employer 90-day trust metrics.",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      required: ["slug"],
      properties: {
        slug: {
          type: "string",
          minLength: 1,
          description: "Public job slug (from search_jobs or /jobs/[slug]).",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "list_companies",
    description:
      "List verified IT companies hiring in Vietnam on VN.ITJobs v2 with live active job counts and 90-day candidate response trust metrics.",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        q: {
          type: "string",
          description: "Search by company name or address.",
        },
        city: {
          type: "string",
          description: "City slug filter (e.g. ho-chi-minh, ha-noi, da-nang).",
        },
        model: {
          type: "string",
          enum: ["product", "outsourcing", "startup", "enterprise"],
          description: "Company business model.",
        },
        page: {
          type: "integer",
          minimum: 1,
          default: 1,
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 50,
          default: 12,
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_company_details",
    description:
      "Retrieve a verified IT company profile on VN.ITJobs v2 by slug, including 90-day SLA response trust metrics and all currently active open jobs.",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      required: ["slug"],
      properties: {
        slug: {
          type: "string",
          minLength: 1,
          description: "Public verified company slug.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "calculate_salary_2026",
    description:
      "Convert monthly Gross <-> Net IT salary in Vietnam using 2026 tax law (Law 109/2025/QH15 5-bracket PIT, 15.5M/6.2M deductions, Decree 293/2025 regional wages, and Decree 161/2026 SI/HI cap transition on 2026-07-01).",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      required: ["amount"],
      properties: {
        amount: {
          type: "number",
          minimum: 0,
          description: "Monthly salary amount in the specified currency.",
        },
        direction: {
          type: "string",
          enum: ["gross_to_net", "net_to_gross"],
          default: "gross_to_net",
          description: "Conversion direction.",
        },
        currency: {
          type: "string",
          enum: ["VND", "USD"],
          default: "VND",
          description: "Input currency (converted to VND using usdToVndRate if USD).",
        },
        usdToVndRate: {
          type: "number",
          minimum: 1,
          description: "Optional USD to VND exchange rate (defaults to platform constant 25,500).",
        },
        dependents: {
          type: "integer",
          minimum: 0,
          maximum: 20,
          default: 0,
          description: "Number of registered tax dependents (6.2M VND/month each).",
        },
        region: {
          type: "integer",
          enum: [1, 2, 3, 4],
          default: 1,
          description: "Vietnam minimum wage region (1-4 per Decree 293/2025/ND-CP).",
        },
        effectiveDate: {
          type: "string",
          description: "ISO date (YYYY-MM-DD) to select 2026 H1 (SI/HI cap 46.8M) vs H2 from 2026-07-01 (SI/HI cap 50.6M).",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_platform_info",
    description:
      "Return live VN.ITJobs v2 platform statistics (active jobs, verified companies, 90-day median response hours) and machine-readable discovery endpoints.",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
] as const;

export interface AgentSkillDefinition {
  name: "it-job-search" | "it-salary-2026";
  description: string;
  markdown: string;
  digest: `sha256:${string}`;
}

function normalizeLf(content: string): string {
  return content.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

function computeSha256Digest(markdownLf: string): `sha256:${string}` {
  const hex = createHash("sha256")
    .update(Buffer.from(markdownLf, "utf8"))
    .digest("hex");
  return `sha256:${hex}`;
}

const IT_JOB_SEARCH_SKILL_MD = normalizeLf(`---
name: it-job-search
description: Search active, verified IT jobs and employer 90-day SLA trust metrics in Vietnam via VN.ITJobs v2 REST, .well-known/search, or MCP.
version: ${APP_VERSION}
homepage: ${APP_URL_DEFAULT}/docs
---

# VN.ITJobs v2 — IT Job Search Skill

Use this skill when a user asks to find software engineering, DevOps, AI/Data, QA, or mobile developer jobs in Vietnam, or wants to inspect verified IT employers and their 90-day CV response SLA metrics.

## Endpoints

1. **MCP Streamable HTTP (Recommended):** \`POST ${APP_URL_DEFAULT}/mcp\`
   - \`search_jobs\` — filter by \`q\`, \`skills[]\`, \`city\`, \`level[]\`, \`workingForm[]\`, \`salaryMinVnd\`, \`salaryMaxVnd\`, \`verifiedDomainOnly\`, \`companySlug\`, \`sort\`, \`page\`, \`limit\`.
   - \`get_job_details\` — retrieve full JD, skills, screening questions, and employer trust metrics by \`slug\`.
   - \`list_companies\` & \`get_company_details\` — browse verified IT companies and 90-day response metrics.
2. **Public REST JSON:** \`GET ${APP_URL_DEFAULT}/api/v1/jobs/search?q=nextjs&city=ho-chi-minh&workingForm=remote\`
3. **Agent Search (Markdown or JSON):** \`GET ${APP_URL_DEFAULT}/.well-known/search?q=golang&city=ha-noi\`
   - Defaults to \`text/markdown\`; pass \`Accept: application/json\` for structured JSON.

## Data Guarantees

- Every listing is strictly filtered by \`activeJobWhere(now)\` on PostgreSQL 16: published, non-deleted, non-expired, \`hired_count < headcount\`, and belonging to a verified, non-banned organization.
- All endpoints are public, read-only, require no authentication, and enforce a 60 requests / 60s sliding-window rate limit.
- Do not use for non-IT roles or jobs outside Vietnam without remote eligibility.
`);

const IT_SALARY_2026_SKILL_MD = normalizeLf(`---
name: it-salary-2026
description: Convert Vietnam monthly Gross <-> Net IT salaries under 2026 tax and insurance law (Law 109/2025/QH15, Decree 293/2025, Decree 161/2026).
version: ${APP_VERSION}
homepage: ${APP_URL_DEFAULT}/salary
---

# VN.ITJobs v2 — Vietnam IT Salary 2026 Skill

Use this skill when a developer, HR recruiter, or hiring manager asks to calculate Vietnam monthly Gross <-> Net salary, Personal Income Tax (PIT), social/health/unemployment insurance, or total employer cost for 2026.

## Legal Parameters (2026)

- **Personal & Dependent Deductions (Resolution 110/2025/UBTVQH15):** 15,500,000 VND/month (self) and 6,200,000 VND/month per dependent.
- **5-Bracket Progressive PIT (Law 109/2025/QH15):**
  - Up to 10M VND: 5%
  - 10M to 30M VND: 10%
  - 30M to 60M VND: 20%
  - 60M to 100M VND: 30%
  - Above 100M VND: 35%
- **Regional Minimum Wages (Decree 293/2025/ND-CP, UI cap = 20x):**
  - Region I: 5,310,000 VND | Region II: 4,730,000 VND | Region III: 4,140,000 VND | Region IV: 3,700,000 VND.
- **SI/HI Cap Boundary (Decree 161/2026/ND-CP):**
  - \`2026-01-01\` to \`2026-06-30\`: Base salary 2,340,000 VND -> SI/HI cap 46,800,000 VND.
  - From \`2026-07-01\`: Base salary 2,530,000 VND -> SI/HI cap 50,600,000 VND.

## Endpoints

1. **Public REST JSON:** \`GET ${APP_URL_DEFAULT}/api/v1/salary/gross-net?amount=50000000&direction=gross_to_net&region=1&dependents=0&effectiveDate=2026-07-01\` (also supports \`POST\` with JSON body).
2. **MCP Tool:** \`calculate_salary_2026\` via \`POST ${APP_URL_DEFAULT}/mcp\`.
3. **Interactive Web Calculator:** \`${APP_URL_DEFAULT}/salary\`.
`);

export const AGENT_SKILLS: readonly AgentSkillDefinition[] = [
  {
    name: "it-job-search",
    description:
      "Search active, verified IT jobs and employer 90-day SLA trust metrics in Vietnam via VN.ITJobs v2.",
    markdown: IT_JOB_SEARCH_SKILL_MD,
    digest: computeSha256Digest(IT_JOB_SEARCH_SKILL_MD),
  },
  {
    name: "it-salary-2026",
    description:
      "Calculate Vietnam 2026 Gross <-> Net IT salary, 5-bracket PIT, SI/HI/UI insurance, and employer total cost.",
    markdown: IT_SALARY_2026_SKILL_MD,
    digest: computeSha256Digest(IT_SALARY_2026_SKILL_MD),
  },
] as const;

const AGENT_SKILL_MAP = new Map<string, AgentSkillDefinition>(
  AGENT_SKILLS.map((skill) => [skill.name, skill])
);

export function getAgentSkillByName(name: string): AgentSkillDefinition | null {
  return AGENT_SKILL_MAP.get(name.trim().toLowerCase()) ?? null;
}

export function resolvePublicOrigin(baseUrl?: string): string {
  const raw = baseUrl?.trim() || getServerEnv().APP_URL || APP_URL_DEFAULT;
  return raw.replace(/\/+$/, "");
}

export function extractClientIp(request: Request): string {
  return extractTrustedClientIp(request.headers) ?? "anonymous";
}

export function buildApiCatalog(baseUrl?: string): Record<string, unknown> {
  const origin = resolvePublicOrigin(baseUrl);
  return {
    linkset: [
      {
        anchor: `${origin}/api/v1`,
        "service-desc": [
          {
            href: `${origin}/openapi.json`,
            type: "application/openapi+json",
          },
        ],
        "service-doc": [
          {
            href: `${origin}/docs`,
            type: "text/html",
          },
        ],
        status: [
          {
            href: `${origin}/api/health`,
            type: "application/json",
          },
        ],
        item: [
          {
            href: `${origin}/api/v1/jobs/search`,
            type: "application/json",
            title: "Search active verified IT jobs in Vietnam",
          },
          {
            href: `${origin}/api/v1/salary/gross-net`,
            type: "application/json",
            title: "Vietnam 2026 Gross <-> Net IT salary calculator",
          },
        ],
      },
      {
        anchor: `${origin}/mcp`,
        "service-desc": [
          {
            href: `${origin}/.well-known/mcp/server-card.json`,
            type: "application/json",
          },
        ],
        "service-doc": [
          {
            href: `${origin}/docs`,
            type: "text/html",
          },
        ],
      },
      {
        anchor: `${origin}/.well-known/search`,
        "service-doc": [
          {
            href: `${origin}/llms.txt`,
            type: "text/plain",
          },
        ],
      },
    ],
  };
}

export function buildAiCatalog(baseUrl?: string): Record<string, unknown> {
  const origin = resolvePublicOrigin(baseUrl);
  return {
    schemaVersion: "1.0",
    name: "VN.ITJobs",
    version: APP_VERSION,
    domain: APP_DOMAIN,
    url: origin,
    description:
      "Vietnam's community IT job board & Mini-ATS platform (Phase 1 Free Beta) with verified employers, 90-day SLA trust metrics, 2026 Gross/Net salary engine, and read-only MCP/REST agent interfaces.",
    contact: {
      name: "VN.ITJobs Engineering",
      email: CONTACT_EMAIL,
      url: `${origin}/contact`,
    },
    authentication: {
      required: false,
      type: "none",
      scope: "public_read_only",
    },
    rateLimit: {
      bucket: "public_agent",
      limit: 60,
      windowSeconds: 60,
    },
    contentSignal: {
      aiTrain: "no",
      search: "yes",
      aiInput: "yes",
    },
    discovery: {
      apiCatalog: `${origin}/.well-known/api-catalog`,
      ard: `${origin}/.well-known/ard.json`,
      agentSkills: `${origin}/.well-known/agent-skills/index.json`,
      agentInstructions: `${origin}/.well-known/agent-instructions.md`,
      search: `${origin}/.well-known/search`,
      mcpServerCard: `${origin}/.well-known/mcp/server-card.json`,
      mcpManifest: `${origin}/.well-known/mcp.json`,
      mcpEndpoint: `${origin}/mcp`,
      openApi: `${origin}/openapi.json`,
      llmsTxt: `${origin}/llms.txt`,
      llmsFullTxt: `${origin}/llms-full.txt`,
      sitemap: `${origin}/sitemap.xml`,
      docs: `${origin}/docs`,
    },
    capabilities: [
      "it-job-search",
      "company-trust-metrics-90d",
      "vietnam-salary-gross-net-2026",
      "mcp-streamable-http",
      "markdown-search-negotiation",
    ],
  };
}

export function buildArdDocument(baseUrl?: string): Record<string, unknown> {
  const origin = resolvePublicOrigin(baseUrl);
  return {
    ard: "1.0",
    service: {
      name: "VN.ITJobs",
      version: APP_VERSION,
      homepage: origin,
      documentation: `${origin}/docs`,
      contactEmail: CONTACT_EMAIL,
      architecture: "Next.js 16 App Router + PostgreSQL 16 + Drizzle ORM",
    },
    protocols: {
      mcp: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        transport: "streamable-http",
        endpoint: `${origin}/mcp`,
        serverCard: `${origin}/.well-known/mcp/server-card.json`,
        manifest: `${origin}/.well-known/mcp.json`,
        readOnly: true,
      },
      rest: {
        openApi: `${origin}/openapi.json`,
        apiCatalog: `${origin}/.well-known/api-catalog`,
        endpoints: {
          jobsSearch: `${origin}/api/v1/jobs/search`,
          salaryGrossNet: `${origin}/api/v1/salary/gross-net`,
          healthz: `${origin}/api/healthz`,
          health: `${origin}/api/health`,
        },
      },
      search: {
        endpoint: `${origin}/.well-known/search`,
        methods: ["GET", "POST"],
        acceptQuery: ["text/plain", "application/json"],
        defaultMediaType: "text/markdown",
        supportedMediaTypes: ["text/markdown", "application/json"],
      },
      skills: {
        version: "0.2.0",
        index: `${origin}/.well-known/agent-skills/index.json`,
      },
    },
    resources: {
      llmsTxt: `${origin}/llms.txt`,
      llmsFullTxt: `${origin}/llms-full.txt`,
      agentInstructions: `${origin}/.well-known/agent-instructions.md`,
      privacyPolicy: `${origin}/privacy`,
      sitemap: `${origin}/sitemap.xml`,
    },
  };
}

export function buildAgentSkillsIndex(baseUrl?: string): Record<string, unknown> {
  const origin = resolvePublicOrigin(baseUrl);
  return {
    $schema: AGENT_SKILLS_SCHEMA_URL,
    skills: AGENT_SKILLS.map((skill) => ({
      name: skill.name,
      type: "skill-md",
      description: skill.description,
      url: `${origin}/.well-known/agent-skills/${skill.name}/SKILL.md`,
      digest: skill.digest,
    })),
  };
}

export function buildMcpServerCard(baseUrl?: string): Record<string, unknown> {
  const origin = resolvePublicOrigin(baseUrl);
  return {
    serverInfo: {
      name: "vn-itjobs-mcp",
      title: "VN.ITJobs v2 Read-Only MCP Server",
      version: APP_VERSION,
      description:
        "Public read-only Model Context Protocol server for searching active verified IT jobs in Vietnam, inspecting employer 90-day trust metrics, and computing 2026 Gross <-> Net salaries.",
      homepage: origin,
      documentation: `${origin}/docs`,
      contactEmail: CONTACT_EMAIL,
    },
    protocolVersion: MCP_PROTOCOL_VERSION,
    transport: {
      type: "streamable-http",
      endpoint: `${origin}/mcp`,
    },
    authentication: {
      required: false,
      type: "none",
    },
    capabilities: {
      tools: {
        listChanged: false,
      },
    },
    rateLimit: {
      limit: 60,
      windowSeconds: 60,
      maxBatchSize: 10,
    },
    tools: MCP_TOOL_DEFINITIONS,
  };
}

export function buildMcpManifest(baseUrl?: string): Record<string, unknown> {
  const origin = resolvePublicOrigin(baseUrl);
  return {
    name: "vn-itjobs-mcp",
    version: APP_VERSION,
    protocolVersion: MCP_PROTOCOL_VERSION,
    transport: "streamable-http",
    endpoint: `${origin}/mcp`,
    serverCard: `${origin}/.well-known/mcp/server-card.json`,
    documentation: `${origin}/docs`,
    readOnly: true,
    authentication: "none",
    tools: MCP_TOOL_DEFINITIONS.map((tool) => ({
      name: tool.name,
      description: tool.description,
    })),
  };
}
