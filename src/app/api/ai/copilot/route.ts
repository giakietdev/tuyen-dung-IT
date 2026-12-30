import { NextResponse } from "next/server";
import { copilotRequestSchema, runCareerCopilot } from "@/features/ai/copilot";
import { auth } from "@/lib/auth";
import { verifyBotIdBasic } from "@/lib/botid";
import { extractRequestConsentMeta } from "@/lib/consent-context";
import { PUBLIC_AGENT_MAX_BODY_BYTES } from "@/lib/constants";
import { isOriginAllowed } from "@/lib/csrf";
import { readBodyWithByteLimit } from "@/lib/http-body";
import { LOCALE_COOKIE_NAME, normalizeLocale, type Locale } from "@/lib/i18n";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";

export const maxDuration = 45;

function resolveRequestCookieLocale(reqHeaders: Headers): Locale {
  const cookieHeader = reqHeaders.get("cookie") ?? "";
  const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${LOCALE_COOKIE_NAME}=([^;]+)`));
  return normalizeLocale(match?.[1]);
}

async function resolveCopilotRateLimitKey(reqHeaders: Headers): Promise<string> {
  try {
    const session = await auth.api.getSession({ headers: reqHeaders });
    if (session?.user?.id) {
      return `ai-copilot:user:${session.user.id}`;
    }
  } catch {
    // Public endpoint: fall back cleanly to hashed IP when unauthenticated
  }

  const meta = extractRequestConsentMeta(reqHeaders);
  return `ai-copilot:ip:${meta.ipHash ?? "anonymous"}`;
}

export async function POST(request: Request): Promise<NextResponse> {
  let effectiveLocale: Locale = resolveRequestCookieLocale(request.headers);

  try {
    if (!isOriginAllowed(request)) {
      return NextResponse.json(
        {
          ok: false,
          code: "FORBIDDEN_ORIGIN",
          error:
            effectiveLocale === "en"
              ? "Request origin is not allowed."
              : "Nguồn truy cập không hợp lệ.",
        },
        { status: 403, headers: { "Cache-Control": "private, no-store" } }
      );
    }

    const botCheck = await verifyBotIdBasic("api:ai:copilot");
    if (!botCheck.allowed) {
      return NextResponse.json(
        {
          ok: false,
          code: "BOT_DETECTED",
          error:
            effectiveLocale === "en"
              ? "Unable to verify your browser session. Please reload the page or disable strict script blockers and try again."
              : "Không thể xác minh phiên trình duyệt hợp lệ. Vui lòng tải lại trang hoặc tắt tiện ích chặn script rồi thử lại.",
        },
        { status: 403, headers: { "Cache-Control": "private, no-store" } }
      );
    }

    const rateKey = await resolveCopilotRateLimitKey(request.headers);
    const rate = await checkRateLimit("ai_copilot", rateKey);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          ok: false,
          error:
            effectiveLocale === "en"
              ? "You have sent too many questions to the AI Copilot in the past hour. Please try again later."
              : "Bạn đã gửi quá nhiều câu hỏi tới Trợ lý AI trong giờ qua. Vui lòng thử lại sau.",
          code: "AI_COPILOT_RATE_LIMITED",
        },
        {
          status: 429,
          headers: {
            "Cache-Control": "private, no-store",
            "Retry-After": String(Math.max(1, Math.ceil((rate.resetAt - Date.now()) / 1000))),
          },
        }
      );
    }

    const bodyRead = await readBodyWithByteLimit(request, PUBLIC_AGENT_MAX_BODY_BYTES);
    if (!bodyRead.ok) {
      return NextResponse.json(
        {
          ok: false,
          error:
            effectiveLocale === "en"
              ? `Request body exceeds the ${PUBLIC_AGENT_MAX_BODY_BYTES}-byte limit.`
              : `Nội dung yêu cầu vượt quá giới hạn ${PUBLIC_AGENT_MAX_BODY_BYTES} byte.`,
          code: "PAYLOAD_TOO_LARGE",
        },
        { status: 413, headers: { "Cache-Control": "private, no-store" } }
      );
    }

    let body: unknown;
    try {
      body = JSON.parse(bodyRead.text);
    } catch {
      return NextResponse.json(
        {
          ok: false,
          error:
            effectiveLocale === "en"
              ? "Invalid JSON request body."
              : "Nội dung yêu cầu JSON không hợp lệ.",
          code: "INVALID_JSON",
        },
        { status: 400, headers: { "Cache-Control": "private, no-store" } }
      );
    }

    if (
      body &&
      typeof body === "object" &&
      "locale" in body &&
      typeof (body as { locale?: unknown }).locale === "string"
    ) {
      effectiveLocale = normalizeLocale((body as { locale: string }).locale);
    }

    const parsed = copilotRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error:
            effectiveLocale === "en"
              ? "Invalid question payload."
              : (parsed.error.issues[0]?.message ?? "Dữ liệu câu hỏi không hợp lệ."),
          code: "VALIDATION_ERROR",
        },
        { status: 400, headers: { "Cache-Control": "private, no-store" } }
      );
    }

    const data = await runCareerCopilot({
      ...parsed.data,
      locale: parsed.data.locale ?? effectiveLocale,
    });

    return NextResponse.json(
      { ok: true, data },
      {
        status: 200,
        headers: {
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch (error) {
    logger.error({ err: error }, "POST /api/ai/copilot failed");
    return NextResponse.json(
      {
        ok: false,
        error:
          effectiveLocale === "en"
            ? "Unable to connect to the AI Career Copilot right now. Please try again later."
            : "Không thể kết nối Trợ lý nghề nghiệp AI lúc này. Vui lòng thử lại sau.",
        code: "INTERNAL_ERROR",
      },
      { status: 500, headers: { "Cache-Control": "private, no-store" } }
    );
  }
}
