import { type NextRequest, NextResponse } from "next/server";
import { AuthGuardError, requireSession } from "@/features/auth/guards";
import {
  CandidateCvServiceError,
  listCandidateCvs,
  uploadCandidateCv,
} from "@/features/candidate/cvs/service";
import { setCandidateAiCvConsent } from "@/features/candidate/privacy/ai-consent";
import {
  MAX_CV_COUNT_PER_CANDIDATE,
  MAX_CV_SIZE_BYTES,
} from "@/lib/constants";
import { isOriginAllowed } from "@/lib/csrf";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
} as const;

function parseBooleanFlag(value: FormDataEntryValue | null): boolean {
  if (typeof value !== "string") {
    return false;
  }
  const normalized = value.trim().toLowerCase();
  return normalized === "true" || normalized === "1" || normalized === "on";
}

function errorJsonResponse(error: unknown, routeLabel: string): NextResponse {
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
  logger.error({ err: error }, `${routeLabel} failed`);
  return NextResponse.json(
    { error: "Không thể xử lý yêu cầu Kho CV lúc này.", code: "INTERNAL_ERROR" },
    { status: 500, headers: NO_STORE_HEADERS }
  );
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const session = await requireSession({ headers: request.headers });
    const cvs = await listCandidateCvs(session.user.id);
    return NextResponse.json(
      {
        cvs,
        count: cvs.length,
        limit: MAX_CV_COUNT_PER_CANDIDATE,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    return errorJsonResponse(error, "GET /api/candidate/cvs");
  }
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

    const rateLimit = await checkRateLimit("cv_upload", session.user.id);
    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          error: "Bạn tải lên CV quá nhanh. Vui lòng thử lại sau ít phút.",
          code: "RATE_LIMIT_EXCEEDED",
        },
        { status: 429, headers: NO_STORE_HEADERS }
      );
    }

    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json(
        { error: "Dữ liệu multipart/form-data không hợp lệ.", code: "INVALID_FORM_DATA" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const fileEntry = formData.get("file");
    if (!(fileEntry instanceof File)) {
      return NextResponse.json(
        { error: "Vui lòng chọn tệp PDF CV để tải lên.", code: "MISSING_FILE" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (fileEntry.size <= 0) {
      return NextResponse.json(
        { error: "Tệp PDF CV không được để trống.", code: "EMPTY_FILE" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (fileEntry.size > MAX_CV_SIZE_BYTES) {
      return NextResponse.json(
        { error: "Tệp PDF vượt quá giới hạn dung lượng 4 MB.", code: "PDF_TOO_LARGE" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const labelRaw = formData.get("label");
    const label = typeof labelRaw === "string" && labelRaw.trim().length > 0 ? labelRaw.trim() : undefined;
    const setAsDefault = parseBooleanFlag(formData.get("setAsDefault"));
    const allowAiOcr = parseBooleanFlag(formData.get("allowAiOcr"));
    const buffer = Buffer.from(await fileEntry.arrayBuffer());

    const cv = await uploadCandidateCv(
      session.user.id,
      {
        buffer,
        originalFilename: fileEntry.name || "cv.pdf",
        label,
        setAsDefault,
      },
      {
        allowOcrFallback: allowAiOcr,
      }
    );

    // Record ai_cv_processing consent ONLY when Vision OCR was actually invoked (idempotent)
    if (cv.usedOcr) {
      await setCandidateAiCvConsent({
        userId: session.user.id,
        granted: true,
        targetEntityId: cv.id,
        headers: request.headers,
      });
    }

    return NextResponse.json(
      { cv, ocrSkippedRequiresConsent: cv.ocrSkippedRequiresConsent },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    return errorJsonResponse(error, "POST /api/candidate/cvs");
  }
}
