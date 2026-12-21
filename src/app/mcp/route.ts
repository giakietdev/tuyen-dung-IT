import { NextResponse } from "next/server";
import {
  buildMcpServerCard,
  CONTENT_SIGNAL_HEADER,
  extractClientIp,
  MCP_PROTOCOL_VERSION,
  MCP_TOOL_DEFINITIONS,
  PUBLIC_AGENT_CACHE_HEADERS,
  resolvePublicOrigin,
} from "@/features/agent-readiness/catalog";
import {
  handleMcpJsonRpcPayload,
  MCP_MAX_BATCH_SIZE,
} from "@/features/agent-readiness/mcp-service";
import { APP_VERSION, PUBLIC_AGENT_MAX_BODY_BYTES } from "@/lib/constants";
import { readBodyWithByteLimit } from "@/lib/http-body";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const MCP_NO_STORE_HEADERS: Readonly<Record<string, string>> = {
  "Cache-Control": "private, no-store",
  "Content-Signal": CONTENT_SIGNAL_HEADER,
};

export function GET() {
  const origin = resolvePublicOrigin();
  const card = buildMcpServerCard(origin);
  return NextResponse.json(
    {
      name: "vn-itjobs-mcp",
      version: APP_VERSION,
      protocolVersion: MCP_PROTOCOL_VERSION,
      transport: "streamable-http",
      endpoint: `${origin}/mcp`,
      serverCardUrl: `${origin}/.well-known/mcp/server-card.json`,
      readOnly: true,
      maxBatchSize: MCP_MAX_BATCH_SIZE,
      toolsCount: MCP_TOOL_DEFINITIONS.length,
      tools: MCP_TOOL_DEFINITIONS.map((tool) => tool.name),
      serverInfo: card.serverInfo,
    },
    {
      status: 200,
      headers: PUBLIC_AGENT_CACHE_HEADERS,
    }
  );
}

export async function POST(request: Request) {
  const ip = extractClientIp(request);
  const limit = await checkRateLimit("public_agent", ip);
  if (!limit.allowed) {
    const retryAfter = Math.max(1, Math.ceil((limit.resetAt - Date.now()) / 1000));
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32029,
          message: "Rate limit exceeded. Try again later.",
        },
      },
      {
        status: 429,
        headers: {
          ...MCP_NO_STORE_HEADERS,
          "Retry-After": String(retryAfter),
        },
      }
    );
  }

  const bodyRead = await readBodyWithByteLimit(request, PUBLIC_AGENT_MAX_BODY_BYTES);
  if (!bodyRead.ok) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32600,
          message: `Payload too large. Maximum allowed body size is ${PUBLIC_AGENT_MAX_BODY_BYTES} bytes.`,
        },
      },
      {
        status: 413,
        headers: MCP_NO_STORE_HEADERS,
      }
    );
  }

  let payload: unknown;
  try {
    payload = JSON.parse(bodyRead.text);
  } catch {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32700,
          message: "Parse error: invalid JSON payload",
        },
      },
      {
        status: 400,
        headers: MCP_NO_STORE_HEADERS,
      }
    );
  }

  const dispatch = await handleMcpJsonRpcPayload(payload);
  if (dispatch.status === 202 || dispatch.body === null) {
    return new NextResponse(null, {
      status: 202,
      headers: MCP_NO_STORE_HEADERS,
    });
  }

  return NextResponse.json(dispatch.body, {
    status: dispatch.status,
    headers: MCP_NO_STORE_HEADERS,
  });
}
