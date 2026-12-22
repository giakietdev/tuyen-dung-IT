import { type NextRequest, NextResponse } from "next/server";
import { AuthGuardError, requireSession } from "@/features/auth/guards";
import { exportBuiltCvPdfBuffer } from "@/features/candidate/cvs/builder-service";
import { CandidateCvServiceError } from "@/features/candidate/cvs/service";
import { MAX_CV_BUILDER_BODY_BYTES, PDF_INLINE_CSP_HEADER } from "@/lib/constants";
import { isOriginAllowed } from "@/lib/csrf";
import { readBodyWithByteLimit } from "@/lib/http-body";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
} as const;

const PDF_DOWNLOAD_SECURITY_HEADERS = {
  "Cache-Control": "private, no-store",
  "Content-Security-Policy": PDF_INLINE_CSP_HEADER,
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "SAMEORIGIN",
} as const;

function buildAttachmentContentDisposition(filename: string): string {
  const cleaned = filename.replace(/[\r\n"\\]/g, "_").trim() || "cv.pdf";
  const asciiFallback = cleaned.replace(/[^\x20-\x7e]/g, "_") || "cv.pdf";
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(cleaned)}`;
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    if (!isOriginAllowed(request)) {
      return NextResponse.json(
        { error: "Nguồn yêu cầu (Origin) không hợp lệ.", code: "INVALID_ORIGIN" },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const session = await requireSession({ headers: request.headers });

    const rate = await checkRateLimit("cv_upload", session.user.id);
    if (!rate.allowed) {
      const retryAfterSeconds = Math.max(1, Math.ceil((rate.resetAt - Date.now()) / 1000));
      return NextResponse.json(
        {
          error: "Bạn xuất PDF CV quá nhanh. Vui lòng thử lại sau ít phút.",
          code: "RATE_LIMIT_EXCEEDED",
        },
        {
          status: 429,
          headers: {
            ...NO_STORE_HEADERS,
            "Retry-After": String(retryAfterSeconds),
          },
        }
      );
    }

    const bodyRead = await readBodyWithByteLimit(request, MAX_CV_BUILDER_BODY_BYTES);
    if (!bodyRead.ok) {
      return NextResponse.json(
        {
          error: "Dữ liệu CV vượt quá giới hạn dung lượng cho phép (64 KB).",
          code: "PAYLOAD_TOO_LARGE",
        },
        { status: 413, headers: NO_STORE_HEADERS }
      );
    }

    let body: unknown;
    try {
      body = JSON.parse(bodyRead.text);
    } catch {
      return NextResponse.json(
        { error: "Nội dung JSON không hợp lệ.", code: "INVALID_JSON" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const { buffer, filename } = await exportBuiltCvPdfBuffer(body);

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        ...PDF_DOWNLOAD_SECURITY_HEADERS,
        "Content-Type": "application/pdf",
        "Content-Length": String(buffer.byteLength),
        "Content-Disposition": buildAttachmentContentDisposition(filename),
      },
    });
  } catch (error) {
    if (error instanceof AuthGuardError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.statusCode, headers: NO_STORE_HEADERS }
      );
    }
    if (error instanceof CandidateCvServiceError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.statusCode, headers: NO_STORE_HEADERS }
      );
    }
    logger.error({ err: error }, "POST /api/candidate/cvs/export-pdf failed");
    return NextResponse.json(
      { error: "Không thể xuất tệp PDF CV lúc này. Vui lòng thử lại.", code: "INTERNAL_ERROR" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
