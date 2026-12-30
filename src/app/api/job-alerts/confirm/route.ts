import { NextResponse } from "next/server";
import { confirmJobAlertByToken } from "@/features/candidate/engagement/service";
import { escapeHtml } from "@/lib/email-templates";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";
import { extractTrustedClientIp } from "@/lib/request-ip";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS: Readonly<Record<string, string>> = {
  "Cache-Control": "private, no-store",
};

function prefersJson(request: Request): boolean {
  const accept = (request.headers.get("accept") ?? "").toLowerCase();
  return accept.includes("application/json") && !accept.includes("text/html");
}

function renderConfirmationHtml(params: {
  ok: boolean;
  title: string;
  message: string;
}): string {
  const safeTitle = escapeHtml(params.title);
  const safeMessage = escapeHtml(params.message);
  const badgeBg = params.ok ? "#ECFDF5" : "#FEF2F2";
  const badgeColor = params.ok ? "#059669" : "#DC2626";
  const badgeLabel = params.ok ? "Đã kích hoạt" : "Không thể xác nhận";

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle} | VN.ITJobs</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      background: #FAFAF8;
      color: #1C1917;
      font-family: "Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    }
    .card {
      width: 100%;
      max-width: 480px;
      background: #FFFFFF;
      border: 1px solid #E7E5E4;
      border-radius: 16px;
      padding: 32px 28px;
      text-align: center;
      box-shadow: 0 8px 24px rgba(28, 25, 23, 0.06);
    }
    .badge {
      display: inline-block;
      padding: 4px 12px;
      border-radius: 999px;
      background: ${badgeBg};
      color: ${badgeColor};
      font-size: 12px;
      font-weight: 600;
      margin-bottom: 16px;
    }
    h1 {
      margin: 0 0 12px;
      font-size: 20px;
      line-height: 1.35;
      color: #1C1917;
    }
    p {
      margin: 0 0 24px;
      font-size: 14px;
      line-height: 1.65;
      color: #57534E;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 10px 20px;
      border-radius: 8px;
      background: #1D4ED8;
      color: #FFFFFF;
      font-size: 14px;
      font-weight: 600;
      text-decoration: none;
    }
    .btn:hover { background: #1E40AF; }
  </style>
</head>
<body>
  <main class="card">
    <div class="badge">${badgeLabel}</div>
    <h1>${safeTitle}</h1>
    <p>${safeMessage}</p>
    <a class="btn" href="/search">Khám phá việc làm IT</a>
  </main>
</body>
</html>`;
}

/**
 * Confirms a guest/unverified Job Alert double opt-in token.
 * Always responds with `Cache-Control: private, no-store`.
 */
export async function GET(request: Request): Promise<NextResponse> {
  try {
    const clientIp = extractTrustedClientIp(request.headers) ?? "anonymous";
    const rate = await checkRateLimit("token_verify", `alert-confirm:${clientIp}`);
    if (!rate.allowed) {
      const retryAfter = String(Math.max(1, Math.ceil((rate.resetAt - Date.now()) / 1000)));
      const rateLimitHeaders = {
        ...NO_STORE_HEADERS,
        "Retry-After": retryAfter,
      };
      if (prefersJson(request)) {
        return NextResponse.json(
          { ok: false, error: "Too many requests" },
          { status: 429, headers: rateLimitHeaders }
        );
      }
      return new NextResponse(
        renderConfirmationHtml({
          ok: false,
          title: "Quá nhiều yêu cầu",
          message: "Bạn đang gửi quá nhiều yêu cầu xác nhận. Vui lòng thử lại sau ít phút.",
        }),
        {
          status: 429,
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            ...rateLimitHeaders,
          },
        }
      );
    }

    const url = new URL(request.url);
    const rawToken = url.searchParams.get("token") ?? "";
    const result = await confirmJobAlertByToken(rawToken);

    if (result.ok) {
      if (prefersJson(request)) {
        return NextResponse.json(
          {
            ok: true,
            alertId: result.alertId,
            message: "Đã xác nhận và kích hoạt Job Alert thành công.",
          },
          { status: 200, headers: NO_STORE_HEADERS }
        );
      }

      return new NextResponse(
        renderConfirmationHtml({
          ok: true,
          title: "Kích hoạt Job Alert thành công",
          message:
            "Email của bạn đã được xác nhận. Bạn sẽ nhận được thông báo khi có vị trí IT mới phù hợp với bộ lọc đã đăng ký.",
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            ...NO_STORE_HEADERS,
          },
        }
      );
    }

    const status = result.reason === "limit_reached" ? 409 : 400;
    const errorMessage =
      result.reason === "expired"
        ? "Liên kết xác nhận đã hết hạn. Vui lòng đăng ký lại Job Alert mới."
        : result.reason === "limit_reached"
          ? "Email này đã đạt giới hạn tối đa 5 Job Alert đang hoạt động."
          : "Liên kết xác nhận không hợp lệ hoặc đã được sử dụng.";

    if (prefersJson(request)) {
      return NextResponse.json(
        { ok: false, reason: result.reason, error: errorMessage },
        { status, headers: NO_STORE_HEADERS }
      );
    }

    return new NextResponse(
      renderConfirmationHtml({
        ok: false,
        title: "Không thể kích hoạt Job Alert",
        message: errorMessage,
      }),
      {
        status,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          ...NO_STORE_HEADERS,
        },
      }
    );
  } catch (error) {
    logger.error({ err: error }, "Failed to confirm job alert");
    if (prefersJson(request)) {
      return NextResponse.json(
        { ok: false, error: "Không thể xử lý xác nhận lúc này." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }
    return new NextResponse(
      renderConfirmationHtml({
        ok: false,
        title: "Đã xảy ra lỗi hệ thống",
        message: "Không thể xử lý yêu cầu xác nhận Job Alert lúc này. Vui lòng thử lại sau.",
      }),
      {
        status: 500,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          ...NO_STORE_HEADERS,
        },
      }
    );
  }
}
