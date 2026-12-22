"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import {
  bulkMoveApplicationStage,
  bulkRejectApplications,
  type BulkMoveApplicationStageResult,
  type BulkRejectApplicationsResult,
} from "@/features/ats/applicants/bulk-service";
import {
  getWorkspaceApplicationDetail,
  listJobApplicants,
  listWorkspaceAtsJobs,
  type ListJobApplicantsResult,
  type WorkspaceApplicationDetail,
  type WorkspaceAtsJobSummary,
} from "@/features/ats/applicants/queries";
import type {
  AddApplicationInternalNoteInput,
  BulkMoveApplicationStageInput,
  BulkRejectApplicationsInput,
  ListJobApplicantsFilterInput,
  MoveApplicationStageInput,
  RejectApplicationInput,
} from "@/features/ats/applicants/schemas";
import {
  ATS_APPLICANT_MUTATION_ROLES,
  AtsApplicantServiceError,
  addApplicationInternalNote,
  markApplicationViewed,
  moveApplicationStage,
  rejectApplication,
  type AddApplicationInternalNoteResult,
  type MarkApplicationViewedResult,
  type MoveApplicationStageResult,
  type RejectApplicationResult,
} from "@/features/ats/applicants/service";
import {
  AuthGuardError,
  requireJobAccess,
  requireOrgMember,
} from "@/features/auth/guards";
import { logger } from "@/lib/logger";

export interface AtsApplicantActionErrorResult {
  ok: false;
  error: string;
  code?: string;
  statusCode?: number;
  details?: Record<string, unknown>;
}

export type AtsApplicantActionResult<T> =
  | { ok: true; data: T }
  | AtsApplicantActionErrorResult;

function handleApplicantActionError(
  error: unknown,
  actionName: string
): AtsApplicantActionErrorResult {
  if (error instanceof AuthGuardError) {
    return {
      ok: false,
      error: error.message,
      code: error.code,
      statusCode: error.statusCode,
    };
  }
  if (error instanceof AtsApplicantServiceError) {
    return {
      ok: false,
      error: error.message,
      code: error.code,
      statusCode: error.statusCode,
      details: error.details,
    };
  }
  logger.error({ err: error }, `${actionName} failed`);
  return {
    ok: false,
    error: "Không thể xử lý hồ sơ ứng viên lúc này. Vui lòng thử lại.",
    code: "INTERNAL_ERROR",
    statusCode: 500,
  };
}

function safeRevalidatePath(path: string): void {
  try {
    revalidatePath(path);
  } catch {
    // No-op outside Next.js request context
  }
}

function revalidateApplicantPaths(
  orgSlug: string,
  applicationId: string,
  jobId?: string
): void {
  safeRevalidatePath(`/workspace/${orgSlug}/applicants`);
  safeRevalidatePath(`/workspace/${orgSlug}/applicants/${applicationId}`);
  if (jobId) {
    safeRevalidatePath(`/workspace/${orgSlug}/jobs/${jobId}/ats`);
    safeRevalidatePath(`/workspace/${orgSlug}/jobs/${jobId}/applicants`);
  }
  safeRevalidatePath(`/candidate/applications`);
  safeRevalidatePath(`/candidate/applications/${applicationId}`);
}

export async function listWorkspaceAtsJobsAction(
  orgSlug: string
): Promise<AtsApplicantActionResult<WorkspaceAtsJobSummary[]>> {
  try {
    const reqHeaders = await headers();
    const ctx = await requireOrgMember(orgSlug, undefined, { headers: reqHeaders });
    const data = await listWorkspaceAtsJobs(ctx);
    return { ok: true, data };
  } catch (error) {
    return handleApplicantActionError(error, "listWorkspaceAtsJobsAction");
  }
}

export async function listJobApplicantsAction(
  orgSlug: string,
  jobId: string,
  filters?: ListJobApplicantsFilterInput
): Promise<AtsApplicantActionResult<ListJobApplicantsResult>> {
  try {
    const reqHeaders = await headers();
    const ctx = await requireJobAccess(orgSlug, jobId, { headers: reqHeaders });
    const data = await listJobApplicants(ctx, jobId, filters);
    return { ok: true, data };
  } catch (error) {
    return handleApplicantActionError(error, "listJobApplicantsAction");
  }
}

export async function getWorkspaceApplicationDetailAction(
  orgSlug: string,
  applicationId: string
): Promise<AtsApplicantActionResult<WorkspaceApplicationDetail>> {
  try {
    const reqHeaders = await headers();
    const ctx = await requireOrgMember(orgSlug, undefined, { headers: reqHeaders });
    const detail = await getWorkspaceApplicationDetail(ctx, applicationId);
    if (!detail) {
      return {
        ok: false,
        error: "Không tìm thấy hồ sơ ứng tuyển.",
        code: "APPLICATION_NOT_FOUND",
        statusCode: 404,
      };
    }
    return { ok: true, data: detail };
  } catch (error) {
    return handleApplicantActionError(error, "getWorkspaceApplicationDetailAction");
  }
}

export async function markApplicationViewedAction(
  orgSlug: string,
  applicationId: string
): Promise<AtsApplicantActionResult<MarkApplicationViewedResult>> {
  try {
    const reqHeaders = await headers();
    const ctx = await requireOrgMember(orgSlug, undefined, { headers: reqHeaders });
    const data = await markApplicationViewed(ctx, applicationId);
    if (data.newlyViewed) {
      revalidateApplicantPaths(orgSlug, applicationId);
    }
    return { ok: true, data };
  } catch (error) {
    return handleApplicantActionError(error, "markApplicationViewedAction");
  }
}

export async function moveApplicationStageAction(
  orgSlug: string,
  input: MoveApplicationStageInput
): Promise<AtsApplicantActionResult<MoveApplicationStageResult>> {
  try {
    const reqHeaders = await headers();
    const ctx = await requireOrgMember(orgSlug, ATS_APPLICANT_MUTATION_ROLES, {
      headers: reqHeaders,
    });
    const data = await moveApplicationStage(ctx, input);
    revalidateApplicantPaths(orgSlug, data.applicationId, data.jobId);
    return { ok: true, data };
  } catch (error) {
    return handleApplicantActionError(error, "moveApplicationStageAction");
  }
}

export async function addApplicationInternalNoteAction(
  orgSlug: string,
  input: AddApplicationInternalNoteInput
): Promise<AtsApplicantActionResult<AddApplicationInternalNoteResult>> {
  try {
    const reqHeaders = await headers();
    const ctx = await requireOrgMember(orgSlug, undefined, { headers: reqHeaders });
    const data = await addApplicationInternalNote(ctx, input);
    revalidateApplicantPaths(orgSlug, data.applicationId, data.jobId);
    return { ok: true, data };
  } catch (error) {
    return handleApplicantActionError(error, "addApplicationInternalNoteAction");
  }
}

export async function rejectApplicationAction(
  orgSlug: string,
  input: RejectApplicationInput
): Promise<AtsApplicantActionResult<RejectApplicationResult>> {
  try {
    const reqHeaders = await headers();
    const ctx = await requireOrgMember(orgSlug, ATS_APPLICANT_MUTATION_ROLES, {
      headers: reqHeaders,
    });
    const data = await rejectApplication(ctx, input);
    revalidateApplicantPaths(orgSlug, data.applicationId, data.jobId);
    return { ok: true, data };
  } catch (error) {
    return handleApplicantActionError(error, "rejectApplicationAction");
  }
}

export async function bulkMoveApplicationStageAction(
  orgSlug: string,
  input: BulkMoveApplicationStageInput
): Promise<AtsApplicantActionResult<BulkMoveApplicationStageResult>> {
  try {
    const reqHeaders = await headers();
    const ctx = await requireOrgMember(orgSlug, ATS_APPLICANT_MUTATION_ROLES, {
      headers: reqHeaders,
    });
    const data = await bulkMoveApplicationStage(ctx, input);
    safeRevalidatePath(`/workspace/${orgSlug}/applicants`);
    safeRevalidatePath(`/workspace/${orgSlug}/jobs/${data.jobId}/ats`);
    safeRevalidatePath(`/workspace/${orgSlug}/jobs/${data.jobId}/applicants`);
    safeRevalidatePath("/candidate/applications");
    for (const applicationId of data.succeededIds) {
      safeRevalidatePath(`/workspace/${orgSlug}/applicants/${applicationId}`);
      safeRevalidatePath(`/candidate/applications/${applicationId}`);
    }
    return { ok: true, data };
  } catch (error) {
    return handleApplicantActionError(error, "bulkMoveApplicationStageAction");
  }
}

export async function bulkRejectApplicationsAction(
  orgSlug: string,
  input: BulkRejectApplicationsInput
): Promise<AtsApplicantActionResult<BulkRejectApplicationsResult>> {
  try {
    const reqHeaders = await headers();
    const ctx = await requireOrgMember(orgSlug, ATS_APPLICANT_MUTATION_ROLES, {
      headers: reqHeaders,
    });
    const data = await bulkRejectApplications(ctx, input);
    safeRevalidatePath(`/workspace/${orgSlug}/applicants`);
    safeRevalidatePath(`/workspace/${orgSlug}/jobs/${data.jobId}/ats`);
    safeRevalidatePath(`/workspace/${orgSlug}/jobs/${data.jobId}/applicants`);
    safeRevalidatePath("/candidate/applications");
    for (const applicationId of data.succeededIds) {
      safeRevalidatePath(`/workspace/${orgSlug}/applicants/${applicationId}`);
      safeRevalidatePath(`/candidate/applications/${applicationId}`);
    }
    return { ok: true, data };
  } catch (error) {
    return handleApplicantActionError(error, "bulkRejectApplicationsAction");
  }
}
