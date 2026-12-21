import { NextResponse } from "next/server";
import {
  CONTENT_SIGNAL_HEADER,
  extractClientIp,
  resolvePublicOrigin,
} from "@/features/agent-readiness/catalog";
import { formatPublicJobForAgent } from "@/features/agent-readiness/mcp-service";
import { searchPublicJobs, type SearchPublicJobsResult } from "@/features/jobs/queries";
import {
  normalizeJobSearchFilters,
  parseJobSearchParams,
  type JobSearchFilters,
} from "@/features/jobs/schemas";
import { PUBLIC_AGENT_MAX_BODY_BYTES } from "@/lib/constants";
import { readBodyWithByteLimit } from "@/lib/http-body";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const SEARCH_COMMON_HEADERS: Readonly<Record<string, string>> = {
  "Accept-Query": "text/plain, application/json",
  Vary: "Accept",
  "Content-Signal": CONTENT_SIGNAL_HEADER,
};

const SEARCH_PUBLIC_CACHE_HEADERS: Readonly<Record<string, string>> = {
  ...SEARCH_COMMON_HEADERS,
  "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120",
};

const SEARCH_NO_STORE_HEADERS: Readonly<Record<string, string>> = {
  ...SEARCH_COMMON_HEADERS,
  "Cache-Control": "private, no-store",
};

function prefersJson(request: Request, url: URL): boolean {
  const formatParam = url.searchParams.get("format")?.trim().toLowerCase();
  if (formatParam === "json") {
    return true;
  }
  if (formatParam === "markdown" || formatParam === "md") {
    return false;
  }

  const accept = (request.headers.get("accept") ?? "").toLowerCase();
  if (!accept) {
    return false;
  }
  const jsonIndex = accept.indexOf("application/json");
  if (jsonIndex === -1) {
    return false;
  }
  const markdownIndex = accept.indexOf("text/markdown");
  return markdownIndex === -1 || jsonIndex < markdownIndex;
}

function searchParamsToRecord(
  params: URLSearchParams
): Record<string, string | string[] | undefined> {
  const record: Record<string, string | string[] | undefined> = {};
  for (const key of new Set(params.keys())) {
    const all = params.getAll(key);
    record[key] = all.length > 1 ? all : all[0];
  }
  return record;
}

function renderSearchMarkdown(result: SearchPublicJobsResult, origin: string): string {
  const lines: string[] = [
    "# VN.ITJobs v2 — Active IT Jobs Search Results",
    "",
    `- **Query:** ${result.appliedFilters.q || "(all active jobs)"}`,
    `- **Total Active Matches:** ${result.total}`,
    `- **Page:** ${result.page} / ${Math.max(1, result.totalPages)} (Page size: ${result.pageSize})`,
    "",
  ];

  if (result.items.length === 0) {
    lines.push("No active verified IT jobs matched your criteria.");
    return `${lines.join("\n")}\n`;
  }

  for (const job of result.items) {
    const formatted = formatPublicJobForAgent(job, origin);
    const skillNames = formatted.skills.map((s) => s.name).join(", ") || "N/A";
    const trustNote = formatted.company.trustMetrics90d?.sampleQualified
      ? `${formatted.company.trustMetrics90d.responseRate90d ?? 0}% 14d response (${formatted.company.trustMetrics90d.medianResponseHours90d ?? "N/A"}h median)`
      : "Building 90d sample";

    lines.push(`## [${formatted.title}](${formatted.url})`);
    lines.push(`- **Company:** [${formatted.company.name}](${formatted.company.url})${formatted.company.hasVerifiedDomain ? " (Verified Domain)" : ""}`);
    lines.push(`- **Location & Form:** ${formatted.cityLabel} · ${formatted.workingForm} · ${formatted.level}`);
    lines.push(`- **Salary:** ${formatted.salaryDisplay}`);
    lines.push(`- **Skills:** ${skillNames}`);
    lines.push(`- **90d SLA Trust:** ${trustNote}`);
    lines.push("");
  }

  return `${lines.join("\n")}\n`;
}

async function enforceAgentRateLimit(request: Request): Promise<NextResponse | null> {
  const ip = extractClientIp(request);
  const limit = await checkRateLimit("public_agent", ip);
  if (!limit.allowed) {
    const retryAfter = Math.max(1, Math.ceil((limit.resetAt - Date.now()) / 1000));
    return NextResponse.json(
      { error: "Rate limit exceeded for public agent search." },
      {
        status: 429,
        headers: {
          ...SEARCH_NO_STORE_HEADERS,
          "Retry-After": String(retryAfter),
        },
      }
    );
  }
  return null;
}

async function executeAgentSearch(
  request: Request,
  filters: JobSearchFilters,
  options: { cacheable: boolean; skipRateLimit?: boolean }
) {
  if (!options.skipRateLimit) {
    const rateLimited = await enforceAgentRateLimit(request);
    if (rateLimited) {
      return rateLimited;
    }
  }

  const responseHeaders = options.cacheable
    ? SEARCH_PUBLIC_CACHE_HEADERS
    : SEARCH_NO_STORE_HEADERS;

  try {
    const origin = resolvePublicOrigin();
    const result = await searchPublicJobs(filters);
    const url = new URL(request.url);

    if (prefersJson(request, url)) {
      return NextResponse.json(
        {
          total: result.total,
          page: result.page,
          pageSize: result.pageSize,
          totalPages: result.totalPages,
          appliedFilters: result.appliedFilters,
          items: result.items.map((item) => formatPublicJobForAgent(item, origin)),
        },
        {
          status: 200,
          headers: responseHeaders,
        }
      );
    }

    const markdown = renderSearchMarkdown(result, origin);
    return new NextResponse(markdown, {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        ...responseHeaders,
      },
    });
  } catch (error) {
    logger.error({ err: error }, "Public agent search failed");
    return NextResponse.json(
      { error: "Internal server error during agent search." },
      { status: 500, headers: SEARCH_NO_STORE_HEADERS }
    );
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const filters = parseJobSearchParams(searchParamsToRecord(url.searchParams));
  return executeAgentSearch(request, filters, { cacheable: true });
}

export async function POST(request: Request) {
  const rateLimited = await enforceAgentRateLimit(request);
  if (rateLimited) {
    return rateLimited;
  }

  const bodyRead = await readBodyWithByteLimit(request, PUBLIC_AGENT_MAX_BODY_BYTES);
  if (!bodyRead.ok) {
    return NextResponse.json(
      { error: `Payload too large. Maximum allowed body size is ${PUBLIC_AGENT_MAX_BODY_BYTES} bytes.` },
      { status: 413, headers: SEARCH_NO_STORE_HEADERS }
    );
  }

  const contentType = (request.headers.get("content-type") ?? "").toLowerCase();
  const rawBody = bodyRead.text;

  if (contentType.includes("application/json")) {
    let parsed: unknown;
    try {
      parsed = rawBody.trim().length > 0 ? JSON.parse(rawBody) : {};
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON payload." },
        { status: 400, headers: SEARCH_NO_STORE_HEADERS }
      );
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json(
        { error: "JSON body must be an object." },
        { status: 400, headers: SEARCH_NO_STORE_HEADERS }
      );
    }

    const body = parsed as Record<string, unknown>;
    const rawParams: Record<string, string | string[] | undefined> = {};
    for (const [key, value] of Object.entries(body)) {
      if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
        rawParams[key] = String(value);
      } else if (Array.isArray(value)) {
        rawParams[key] = value.map((item) => String(item));
      }
    }

    const filters = parseJobSearchParams(rawParams);
    return executeAgentSearch(request, filters, { cacheable: false, skipRateLimit: true });
  }

  const filters = normalizeJobSearchFilters({
    q: rawBody.trim(),
  });
  return executeAgentSearch(request, filters, { cacheable: false, skipRateLimit: true });
}
