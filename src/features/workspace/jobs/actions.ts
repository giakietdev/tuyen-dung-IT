"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { AuthGuardError, requireOrgMember } from "@/features/auth/guards";
import type {
  CreateWorkspaceJobInput,
  UpdateWorkspaceJobInput,
} from "@/features/workspace/jobs/schemas";
import {
  closeWorkspaceJob,
  createWorkspaceJob,
  findDuplicateActiveJobs,
  getWorkspaceJobPreview,
  JOB_WRITE_ROLES,
  pauseWorkspaceJob,
  publishWorkspaceJob,
  resumeWorkspaceJob,
  updateWorkspaceJob,
  WorkspaceJobServiceError,
  type DuplicateActiveJobSummary,
  type JobStatusTransitionResult,
  type MutatedJobSummary,
  type PublishWorkspaceJobResult,
  type WorkspaceJobPreviewData,
} from "@/features/workspace/jobs/service";
import { extractRequestConsentMeta } from "@/lib/consent-context";
import { isValidCitySlug } from "@/lib/locations";
import { logger } from "@/lib/logger";

const checkDuplicateJobInputSchema = z.object({
  orgSlug: z.string().trim().min(1, "Thiếu mã workspace.").max(100),
  title: z.string().trim().min(1, "Thiếu tiêu đề công việc.").max(160),
  citySlug: z
    .string()
    .trim()
    .toLowerCase()
    .refine(isValidCitySlug, "Địa điểm thành phố không hợp lệ."),
  excludeJobId: z.uuid("Mã tin tuyển dụng không hợp lệ.").nullable().optional(),
});

const getWorkspaceJobPreviewInputSchema = z.object({
  orgSlug: z.string().trim().min(1, "Thiếu mã workspace.").max(100),
  jobId: z.uuid("Mã tin tuyển dụng không hợp lệ."),
});

export type CheckDuplicateJobInput = z.input<typeof checkDuplicateJobInputSchema>;
export type GetWorkspaceJobPreviewInput = z.input<typeof getWorkspaceJobPreviewInputSchema>;

export type CheckDuplicateJobActionResult =
  | { ok: true; duplicates: DuplicateActiveJobSummary[] }
  | JobActionErrorResult;

export type GetWorkspaceJobPreviewActionResult =
  | { ok: true; preview: WorkspaceJobPreviewData }
  | JobActionErrorResult;

export type JobActionErrorResult = {
  ok: false;
  error: string;
  code?: string;
  statusCode?: number;
};

export type CreateWorkspaceJobActionResult =
  | { ok: true; job: MutatedJobSummary }
  | JobActionErrorResult;

export type UpdateWorkspaceJobActionResult =
  | { ok: true; job: MutatedJobSummary }
  | JobActionErrorResult;

export type PublishWorkspaceJobActionResult =
  | { ok: true; result: PublishWorkspaceJobResult }
  | JobActionErrorResult;

export type JobTransitionActionResult =
  | { ok: true; result: JobStatusTransitionResult }
  | JobActionErrorResult;

async function resolveRequestHeaders(): Promise<Headers | undefined> {
  try {
    return await headers();
  } catch {
    return undefined;
  }
}

function handleJobActionError(error: unknown, actionName: string): JobActionErrorResult {
  if (error instanceof AuthGuardError) {
    return {
      ok: false,
      error: error.message,
      code: error.code,
      statusCode: error.statusCode,
    };
  }
  if (error instanceof WorkspaceJobServiceError) {
    return {
      ok: false,
      error: error.message,
      code: error.code,
      statusCode: error.statusCode,
    };
  }
  logger.error({ err: error }, `${actionName} failed`);
  return {
    ok: false,
    error: "Không thể xử lý yêu cầu tin tuyển dụng lúc này. Vui lòng thử lại.",
    code: "INTERNAL_ERROR",
    statusCode: 500,
  };
}

function safeRevalidatePath(path: string): void {
  try {
    revalidatePath(path);
  } catch {
    // No-op outside Next.js request context (e.g. integration tests)
  }
}

function revalidateWorkspaceJobPaths(orgSlug: string, jobSlug?: string): void {
  safeRevalidatePath(`/workspace/${orgSlug}/jobs`);
  safeRevalidatePath("/");
  safeRevalidatePath("/search");
  if (jobSlug) {
    safeRevalidatePath(`/jobs/${jobSlug}`);
  }
}

export async function createWorkspaceJobAction(
  orgSlug: string,
  input: CreateWorkspaceJobInput
): Promise<CreateWorkspaceJobActionResult> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const ctx = await requireOrgMember(orgSlug, JOB_WRITE_ROLES, { headers: reqHeaders });
    const meta = extractRequestConsentMeta(reqHeaders);
    const job = await createWorkspaceJob(ctx, input, {
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });
    revalidateWorkspaceJobPaths(orgSlug, job.slug);
    return { ok: true, job };
  } catch (error) {
    return handleJobActionError(error, "createWorkspaceJobAction");
  }
}

export async function updateWorkspaceJobAction(
  orgSlug: string,
  jobId: string,
  input: UpdateWorkspaceJobInput
): Promise<UpdateWorkspaceJobActionResult> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const ctx = await requireOrgMember(orgSlug, JOB_WRITE_ROLES, { headers: reqHeaders });
    const meta = extractRequestConsentMeta(reqHeaders);
    const job = await updateWorkspaceJob(ctx, jobId, input, {
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });
    revalidateWorkspaceJobPaths(orgSlug, job.slug);
    safeRevalidatePath(`/workspace/${orgSlug}/jobs/${jobId}/edit`);
    return { ok: true, job };
  } catch (error) {
    return handleJobActionError(error, "updateWorkspaceJobAction");
  }
}

export async function publishWorkspaceJobAction(
  orgSlug: string,
  jobId: string
): Promise<PublishWorkspaceJobActionResult> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const ctx = await requireOrgMember(orgSlug, JOB_WRITE_ROLES, { headers: reqHeaders });
    const meta = extractRequestConsentMeta(reqHeaders);
    const result = await publishWorkspaceJob(ctx, jobId, {
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });
    revalidateWorkspaceJobPaths(orgSlug, result.slug);
    safeRevalidatePath("/admin/jobs");
    return { ok: true, result };
  } catch (error) {
    return handleJobActionError(error, "publishWorkspaceJobAction");
  }
}

export async function pauseWorkspaceJobAction(
  orgSlug: string,
  jobId: string
): Promise<JobTransitionActionResult> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const ctx = await requireOrgMember(orgSlug, JOB_WRITE_ROLES, { headers: reqHeaders });
    const meta = extractRequestConsentMeta(reqHeaders);
    const result = await pauseWorkspaceJob(ctx, jobId, {
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });
    revalidateWorkspaceJobPaths(orgSlug);
    return { ok: true, result };
  } catch (error) {
    return handleJobActionError(error, "pauseWorkspaceJobAction");
  }
}

export async function resumeWorkspaceJobAction(
  orgSlug: string,
  jobId: string
): Promise<JobTransitionActionResult> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const ctx = await requireOrgMember(orgSlug, JOB_WRITE_ROLES, { headers: reqHeaders });
    const meta = extractRequestConsentMeta(reqHeaders);
    const result = await resumeWorkspaceJob(ctx, jobId, {
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });
    revalidateWorkspaceJobPaths(orgSlug);
    return { ok: true, result };
  } catch (error) {
    return handleJobActionError(error, "resumeWorkspaceJobAction");
  }
}

export async function closeWorkspaceJobAction(
  orgSlug: string,
  jobId: string
): Promise<JobTransitionActionResult> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const ctx = await requireOrgMember(orgSlug, JOB_WRITE_ROLES, { headers: reqHeaders });
    const meta = extractRequestConsentMeta(reqHeaders);
    const result = await closeWorkspaceJob(ctx, jobId, {
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });
    revalidateWorkspaceJobPaths(orgSlug);
    return { ok: true, result };
  } catch (error) {
    return handleJobActionError(error, "closeWorkspaceJobAction");
  }
}

export async function checkDuplicateJobAction(
  input: CheckDuplicateJobInput
): Promise<CheckDuplicateJobActionResult> {
  const parsed = checkDuplicateJobInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Dữ liệu kiểm tra trùng lặp không hợp lệ.",
      code: "VALIDATION_ERROR",
      statusCode: 400,
    };
  }

  try {
    const reqHeaders = await resolveRequestHeaders();
    const ctx = await requireOrgMember(parsed.data.orgSlug, JOB_WRITE_ROLES, {
      headers: reqHeaders,
    });
    const duplicates = await findDuplicateActiveJobs(ctx.organization.id, {
      title: parsed.data.title,
      citySlug: parsed.data.citySlug,
      excludeJobId: parsed.data.excludeJobId ?? null,
    });
    return { ok: true, duplicates };
  } catch (error) {
    return handleJobActionError(error, "checkDuplicateJobAction");
  }
}

export async function getWorkspaceJobPreviewAction(
  input: GetWorkspaceJobPreviewInput
): Promise<GetWorkspaceJobPreviewActionResult> {
  const parsed = getWorkspaceJobPreviewInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Mã tin tuyển dụng không hợp lệ.",
      code: "VALIDATION_ERROR",
      statusCode: 400,
    };
  }

  try {
    const reqHeaders = await resolveRequestHeaders();
    const ctx = await requireOrgMember(parsed.data.orgSlug, undefined, {
      headers: reqHeaders,
    });
    const preview = await getWorkspaceJobPreview(ctx, parsed.data.jobId);
    return { ok: true, preview };
  } catch (error) {
    return handleJobActionError(error, "getWorkspaceJobPreviewAction");
  }
}
