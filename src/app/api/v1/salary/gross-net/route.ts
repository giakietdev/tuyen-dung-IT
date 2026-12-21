import { NextResponse } from "next/server";
import {
  CONTENT_SIGNAL_HEADER,
  extractClientIp,
} from "@/features/agent-readiness/catalog";
import {
  computeSalary2026,
  salary2026InputSchema,
} from "@/features/agent-readiness/mcp-service";
import { PUBLIC_AGENT_MAX_BODY_BYTES } from "@/lib/constants";
import { readBodyWithByteLimit } from "@/lib/http-body";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const SALARY_PUBLIC_CACHE_HEADERS: Readonly<Record<string, string>> = {
  "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
  "Content-Signal": CONTENT_SIGNAL_HEADER,
};

const SALARY_NO_STORE_HEADERS: Readonly<Record<string, string>> = {
  "Cache-Control": "private, no-store",
  "Content-Signal": CONTENT_SIGNAL_HEADER,
};

function handleSalaryPayload(
  raw: Record<string, unknown>,
  options: { cacheable: boolean }
) {
  const normalized: Record<string, unknown> = { ...raw };
  if (normalized.amount === undefined) {
    if (normalized.grossVnd !== undefined) {
      normalized.amount = normalized.grossVnd;
      normalized.direction = normalized.direction ?? "gross_to_net";
    } else if (normalized.netVnd !== undefined) {
      normalized.amount = normalized.netVnd;
      normalized.direction = normalized.direction ?? "net_to_gross";
    }
  }

  const parsed = salary2026InputSchema.safeParse(normalized);
  if (!parsed.success) {
    return NextResponse.json(
      {
        success: false,
        error: "Invalid salary calculation parameters.",
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
      { status: 400, headers: SALARY_NO_STORE_HEADERS }
    );
  }

  const result = computeSalary2026(parsed.data);
  return NextResponse.json(
    {
      success: true,
      ...result,
    },
    {
      status: 200,
      headers: options.cacheable ? SALARY_PUBLIC_CACHE_HEADERS : SALARY_NO_STORE_HEADERS,
    }
  );
}

async function enforcePublicAgentRateLimit(request: Request) {
  const ip = extractClientIp(request);
  const limit = await checkRateLimit("public_agent", ip);
  if (!limit.allowed) {
    const retryAfter = Math.max(1, Math.ceil((limit.resetAt - Date.now()) / 1000));
    return NextResponse.json(
      { success: false, error: "Rate limit exceeded." },
      {
        status: 429,
        headers: {
          ...SALARY_NO_STORE_HEADERS,
          "Retry-After": String(retryAfter),
        },
      }
    );
  }
  return null;
}

export async function GET(request: Request) {
  const rateLimited = await enforcePublicAgentRateLimit(request);
  if (rateLimited) {
    return rateLimited;
  }

  const url = new URL(request.url);
  const raw: Record<string, unknown> = {};
  for (const [key, value] of url.searchParams.entries()) {
    if (value.trim().length > 0) {
      raw[key] = value.trim();
    }
  }

  return handleSalaryPayload(raw, { cacheable: true });
}

export async function POST(request: Request) {
  const rateLimited = await enforcePublicAgentRateLimit(request);
  if (rateLimited) {
    return rateLimited;
  }

  const bodyRead = await readBodyWithByteLimit(request, PUBLIC_AGENT_MAX_BODY_BYTES);
  if (!bodyRead.ok) {
    return NextResponse.json(
      {
        success: false,
        error: `Payload too large. Maximum allowed body size is ${PUBLIC_AGENT_MAX_BODY_BYTES} bytes.`,
      },
      { status: 413, headers: SALARY_NO_STORE_HEADERS }
    );
  }

  let body: unknown;
  try {
    body = JSON.parse(bodyRead.text);
  } catch {
    return NextResponse.json(
      { success: false, error: "Invalid JSON payload." },
      { status: 400, headers: SALARY_NO_STORE_HEADERS }
    );
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json(
      { success: false, error: "JSON body must be an object." },
      { status: 400, headers: SALARY_NO_STORE_HEADERS }
    );
  }

  return handleSalaryPayload(body as Record<string, unknown>, { cacheable: false });
}
