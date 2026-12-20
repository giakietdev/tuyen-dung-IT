import { NextResponse } from "next/server";
import { getInterviewRoundIcsRecord } from "@/features/ats/scheduling/queries";
import { SchedulingServiceError, uuidSchema } from "@/features/ats/scheduling/schemas";
import { buildInterviewRoundIcsDocument } from "@/features/ats/scheduling/service";
import { AuthGuardError, requireJobAccess, requireSession } from "@/features/auth/guards";
import { getInFlightFreezeStatus } from "@/features/moderation/in-flight-guard";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
} as const;

/**
 * Authorized RFC 5545 `.ics` download for a scheduled (or cancelled) interview round.
 * Permitted ONLY for the candidate who owns the application OR an authorized organization member
 * verified via `requireJobAccess(orgSlug, jobId)`.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ roundId: string }> }
): Promise<NextResponse> {
  try {
    const session = await requireSession({ headers: request.headers });
    const { roundId } = await context.params;

    if (!uuidSchema.safeParse(roundId).success) {
      return NextResponse.json(
        { error: "Mã vòng phỏng vấn không hợp lệ.", code: "INVALID_ROUND_ID" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const record = await getInterviewRoundIcsRecord(roundId);
    if (!record) {
      return NextResponse.json(
        { error: "Không tìm thấy vòng phỏng vấn.", code: "ROUND_NOT_FOUND" },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const isCandidateOwner = record.candidateUserId === session.user.id;
    if (isCandidateOwner) {
      const freeze = getInFlightFreezeStatus({
        orgVerificationStatus: record.orgVerificationStatus,
        orgBannedAt: record.orgBannedAt,
        orgDeletedAt: record.orgDeletedAt,
        jobStatus: record.jobStatus,
        jobPausedByEmployer: record.jobPausedByEmployer,
        jobDeletedAt: record.jobDeletedAt,
      });
      if (freeze.isFrozen) {
        return NextResponse.json(
          {
            error:
              freeze.message ??
              "Doanh nghiệp hoặc tin tuyển dụng đang tạm đóng băng kiểm duyệt nên không thể tải tệp lịch phỏng vấn.",
            code: "INTERVIEW_FROZEN_BY_MODERATION",
          },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
    } else {
      await requireJobAccess(record.orgSlug, record.jobId, {
        headers: request.headers,
      });
    }

    const icsContent = buildInterviewRoundIcsDocument(record);
    const safeFilename = `interview-round-${record.roundNumber}.ics`;

    return new NextResponse(icsContent, {
      status: 200,
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": `attachment; filename="${safeFilename}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof AuthGuardError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.statusCode, headers: NO_STORE_HEADERS }
      );
    }
    if (error instanceof SchedulingServiceError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.statusCode, headers: NO_STORE_HEADERS }
      );
    }
    logger.error({ err: error }, "Failed to generate interview ICS download");
    return NextResponse.json(
      { error: "Không thể xuất tệp lịch phỏng vấn lúc này.", code: "INTERNAL_ERROR" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
