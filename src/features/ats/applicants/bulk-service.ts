import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { applications, jobPipelineStages, type PipelineStageType } from "@/db/schema";
import { assertContextJobAccess } from "@/features/ats/applicants/queries";
import {
  bulkMoveApplicationStageSchema,
  bulkRejectApplicationsSchema,
  type BulkMoveApplicationStageInput,
  type BulkRejectApplicationsInput,
} from "@/features/ats/applicants/schemas";
import {
  ATS_APPLICANT_MUTATION_ROLES,
  AtsApplicantServiceError,
  moveApplicationStage,
  rejectApplication,
} from "@/features/ats/applicants/service";
import { ForbiddenError, type OrgAccessContext } from "@/features/auth/guards";
import type { RejectionReasonCode } from "@/lib/constants";

const TERMINAL_STAGE_TYPES: readonly PipelineStageType[] = [
  "hired",
  "rejected",
  "withdrawn",
] as const;

export interface BulkAtsSkippedItem {
  applicationId: string;
  code: string;
  reason: string;
}

export interface BulkMoveApplicationStageResult {
  jobId: string;
  targetStageId: string;
  targetStageName: string;
  succeededIds: string[];
  skipped: BulkAtsSkippedItem[];
  requestedCount: number;
}

export interface BulkRejectApplicationsResult {
  jobId: string;
  rejectionReasonCode: RejectionReasonCode;
  succeededIds: string[];
  skipped: BulkAtsSkippedItem[];
  requestedCount: number;
  totalCancelledInterviewRounds: number;
  totalReleasedAvailabilitySlots: number;
  totalWithdrawnOffers: number;
}

function assertBulkMutationRole(ctx: OrgAccessContext): void {
  if (!ATS_APPLICANT_MUTATION_ROLES.includes(ctx.member.role)) {
    throw new ForbiddenError(
      "Chỉ Owner, Company Admin hoặc Recruiter mới có quyền thao tác hàng loạt trên hồ sơ."
    );
  }
}

function dedupeAndSortApplicationIds(applicationIds: readonly string[]): string[] {
  return Array.from(new Set(applicationIds)).sort((a, b) => a.localeCompare(b));
}

/**
 * Verifies every requested application ID exists AND strictly belongs to
 * `(ctx.organization.id, jobId)` before mutating any row (zero cross-org / cross-job IDOR).
 */
async function assertAllApplicationsInOrgJob(
  ctx: OrgAccessContext,
  jobId: string,
  uniqueSortedIds: readonly string[]
): Promise<void> {
  await assertContextJobAccess(ctx, jobId);

  const rows = await db
    .select({
      id: applications.id,
      jobId: applications.jobId,
      organizationId: applications.organizationId,
    })
    .from(applications)
    .where(inArray(applications.id, [...uniqueSortedIds]));

  const byId = new Map(rows.map((row) => [row.id, row]));

  for (const id of uniqueSortedIds) {
    const row = byId.get(id);
    if (!row) {
      throw new AtsApplicantServiceError(
        "Một hoặc nhiều hồ sơ ứng tuyển không tồn tại.",
        404,
        "APPLICATION_NOT_FOUND",
        { applicationId: id }
      );
    }
    if (row.organizationId !== ctx.organization.id) {
      throw new ForbiddenError(
        "One or more applications do not belong to this organization workspace"
      );
    }
    if (row.jobId !== jobId) {
      throw new ForbiddenError(
        "One or more applications do not belong to the specified job"
      );
    }
  }
}

/**
 * Moves up to MAX_BULK_ATS_APPLICATIONS (20) applications sequentially within one job.
 * Runs sequentially in ascending applicationId order so locks & Realtime broadcasts remain
 * deterministic with zero unawaited async I/O on Vercel Serverless.
 */
export async function bulkMoveApplicationStage(
  ctx: OrgAccessContext,
  rawInput: BulkMoveApplicationStageInput,
  options: { now?: Date } = {}
): Promise<BulkMoveApplicationStageResult> {
  assertBulkMutationRole(ctx);

  const parsed = bulkMoveApplicationStageSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AtsApplicantServiceError(
      parsed.error.issues[0]?.message ?? "Dữ liệu chuyển vòng hàng loạt không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }

  const input = parsed.data;
  const uniqueSortedIds = dedupeAndSortApplicationIds(input.applicationIds);
  await assertAllApplicationsInOrgJob(ctx, input.jobId, uniqueSortedIds);

  const [targetStage] = await db
    .select({
      id: jobPipelineStages.id,
      name: jobPipelineStages.name,
      stageType: jobPipelineStages.stageType,
    })
    .from(jobPipelineStages)
    .where(
      and(
        eq(jobPipelineStages.id, input.targetStageId),
        eq(jobPipelineStages.jobId, input.jobId)
      )
    )
    .limit(1);

  if (!targetStage) {
    throw new AtsApplicantServiceError(
      "Vòng tuyển dụng đích không tồn tại trong tin tuyển dụng này.",
      404,
      "STAGE_NOT_FOUND"
    );
  }

  if (TERMINAL_STAGE_TYPES.includes(targetStage.stageType)) {
    throw new AtsApplicantServiceError(
      "Không thể chuyển hàng loạt vào vòng kết thúc (Đã tuyển / Từ chối / Rút đơn). Vui lòng dùng thao tác Từ chối hàng loạt.",
      409,
      "TERMINAL_STAGE_NOT_ALLOWED"
    );
  }

  const succeededIds: string[] = [];
  const skipped: BulkAtsSkippedItem[] = [];

  for (const applicationId of uniqueSortedIds) {
    try {
      await moveApplicationStage(
        ctx,
        {
          applicationId,
          targetStageId: targetStage.id,
          internalNote: input.internalNote,
        },
        options
      );
      succeededIds.push(applicationId);
    } catch (error) {
      if (error instanceof AtsApplicantServiceError) {
        skipped.push({
          applicationId,
          code: error.code,
          reason: error.message,
        });
        continue;
      }
      throw error;
    }
  }

  return {
    jobId: input.jobId,
    targetStageId: targetStage.id,
    targetStageName: targetStage.name,
    succeededIds,
    skipped,
    requestedCount: uniqueSortedIds.length,
  };
}

/**
 * Rejects up to MAX_BULK_ATS_APPLICATIONS (20) applications sequentially within one job.
 * Delegates each application to `rejectApplication()` so active interviews are cancelled,
 * booked slots are released in `ORDER BY id ASC` order, pending offers are withdrawn,
 * candidate-visible events + notifications are inserted, and emails + Realtime broadcasts
 * are awaited post-commit with zero unawaited I/O.
 */
export async function bulkRejectApplications(
  ctx: OrgAccessContext,
  rawInput: BulkRejectApplicationsInput,
  options: { now?: Date } = {}
): Promise<BulkRejectApplicationsResult> {
  assertBulkMutationRole(ctx);

  const parsed = bulkRejectApplicationsSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AtsApplicantServiceError(
      parsed.error.issues[0]?.message ?? "Dữ liệu từ chối hàng loạt không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }

  const input = parsed.data;
  const uniqueSortedIds = dedupeAndSortApplicationIds(input.applicationIds);
  await assertAllApplicationsInOrgJob(ctx, input.jobId, uniqueSortedIds);

  const succeededIds: string[] = [];
  const skipped: BulkAtsSkippedItem[] = [];
  let totalCancelledInterviewRounds = 0;
  let totalReleasedAvailabilitySlots = 0;
  let totalWithdrawnOffers = 0;

  for (const applicationId of uniqueSortedIds) {
    try {
      const result = await rejectApplication(
        ctx,
        {
          applicationId,
          rejectionReasonCode: input.rejectionReasonCode,
          rejectionNotePlain: input.rejectionNotePlain,
        },
        options
      );
      succeededIds.push(applicationId);
      totalCancelledInterviewRounds += result.cancelledInterviewRoundsCount;
      totalReleasedAvailabilitySlots += result.releasedAvailabilitySlotsCount;
      totalWithdrawnOffers += result.withdrawnOffersCount;
    } catch (error) {
      if (error instanceof AtsApplicantServiceError) {
        skipped.push({
          applicationId,
          code: error.code,
          reason: error.message,
        });
        continue;
      }
      throw error;
    }
  }

  return {
    jobId: input.jobId,
    rejectionReasonCode: input.rejectionReasonCode,
    succeededIds,
    skipped,
    requestedCount: uniqueSortedIds.length,
    totalCancelledInterviewRounds,
    totalReleasedAvailabilitySlots,
    totalWithdrawnOffers,
  };
}
