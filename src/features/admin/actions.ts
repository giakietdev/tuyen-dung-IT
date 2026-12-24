"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { AuthGuardError, requirePlatformAdmin } from "@/features/auth/guards";
import { requireAdminStepUp } from "@/features/admin/step-up-service";
import {
  adminHideJob,
  adminRestoreJob,
  approveJobModeration,
  approveOrganization,
  rejectJobModeration,
  rejectOrganization,
  suspendOrganization,
  unbanOrganization,
} from "@/features/admin/moderation";
import {
  adminHideJobSchema,
  adminRestoreJobSchema,
  approveJobModerationSchema,
  approveOrganizationSchema,
  rejectJobModerationSchema,
  rejectOrganizationSchema,
  suspendOrganizationSchema,
  unbanOrganizationSchema,
  type AdminHideJobInput,
  type AdminRestoreJobInput,
  type ApproveJobModerationInput,
  type ApproveOrganizationInput,
  type RejectJobModerationInput,
  type RejectOrganizationInput,
  type SuspendOrganizationInput,
  type UnbanOrganizationInput,
} from "@/features/admin/schemas";
import { extractRequestConsentMeta } from "@/lib/consent-context";
import { logger } from "@/lib/logger";

export type AdminActionResult = { ok: true } | { ok: false; error: string; code?: string };

async function resolveRequestHeaders(): Promise<Headers | undefined> {
  try {
    return await headers();
  } catch {
    return undefined;
  }
}

function safeRevalidatePath(path: string): void {
  try {
    revalidatePath(path);
  } catch {
    // No-op outside Next.js request context (e.g. integration tests)
  }
}

function revalidateAdminAndDiscoveryPaths(options?: {
  orgSlug?: string;
  jobSlug?: string;
}): void {
  safeRevalidatePath("/admin");
  safeRevalidatePath("/admin/organizations");
  safeRevalidatePath("/admin/jobs");
  safeRevalidatePath("/admin/reports");
  safeRevalidatePath("/admin/audit-logs");
  safeRevalidatePath("/workspace");
  safeRevalidatePath("/");
  safeRevalidatePath("/search");
  safeRevalidatePath("/companies");

  if (options?.orgSlug) {
    safeRevalidatePath(`/companies/${options.orgSlug}`);
    safeRevalidatePath(`/workspace/${options.orgSlug}`);
    safeRevalidatePath(`/workspace/${options.orgSlug}/jobs`);
    safeRevalidatePath(`/workspace/${options.orgSlug}/settings`);
  }
  if (options?.jobSlug) {
    safeRevalidatePath(`/jobs/${options.jobSlug}`);
  }
}

function handleActionError(
  error: unknown,
  actionName: string
): { ok: false; error: string; code?: string } {
  if (error instanceof AuthGuardError) {
    return { ok: false, error: error.message, code: error.code };
  }
  logger.error({ err: error, actionName }, "Admin moderation server action failed");
  return {
    ok: false,
    error: "Không thể hoàn tất thao tác kiểm duyệt lúc này. Vui lòng thử lại.",
  };
}

export async function approveOrganizationAction(
  input: ApproveOrganizationInput
): Promise<AdminActionResult> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });
    const meta = extractRequestConsentMeta(reqHeaders);
    const parsed = approveOrganizationSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Dữ liệu phê duyệt doanh nghiệp không hợp lệ.",
      };
    }

    const result = await approveOrganization({
      actorUserId: session.user.id,
      organizationId: parsed.data.organizationId,
      note: parsed.data.note,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });

    if (!result.ok) {
      return result;
    }

    revalidateAdminAndDiscoveryPaths({ orgSlug: result.orgSlug });
    return { ok: true };
  } catch (error) {
    return handleActionError(error, "approveOrganizationAction");
  }
}

export async function rejectOrganizationAction(
  input: RejectOrganizationInput
): Promise<AdminActionResult> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });
    const meta = extractRequestConsentMeta(reqHeaders);
    const parsed = rejectOrganizationSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Dữ liệu từ chối doanh nghiệp không hợp lệ.",
      };
    }

    const result = await rejectOrganization({
      actorUserId: session.user.id,
      organizationId: parsed.data.organizationId,
      reason: parsed.data.reason,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });

    if (!result.ok) {
      return result;
    }

    revalidateAdminAndDiscoveryPaths({ orgSlug: result.orgSlug });
    return { ok: true };
  } catch (error) {
    return handleActionError(error, "rejectOrganizationAction");
  }
}

export async function suspendOrganizationAction(
  input: SuspendOrganizationInput
): Promise<AdminActionResult> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });
    await requireAdminStepUp(session);
    const meta = extractRequestConsentMeta(reqHeaders);
    const parsed = suspendOrganizationSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Dữ liệu tạm khóa doanh nghiệp không hợp lệ.",
      };
    }

    const result = await suspendOrganization({
      actorUserId: session.user.id,
      organizationId: parsed.data.organizationId,
      reason: parsed.data.reason,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });

    if (!result.ok) {
      return result;
    }

    revalidateAdminAndDiscoveryPaths({ orgSlug: result.orgSlug });
    return { ok: true };
  } catch (error) {
    return handleActionError(error, "suspendOrganizationAction");
  }
}

export async function unbanOrganizationAction(
  input: UnbanOrganizationInput
): Promise<AdminActionResult> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });
    const meta = extractRequestConsentMeta(reqHeaders);
    const parsed = unbanOrganizationSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Dữ liệu mở khóa doanh nghiệp không hợp lệ.",
      };
    }

    const result = await unbanOrganization({
      actorUserId: session.user.id,
      organizationId: parsed.data.organizationId,
      note: parsed.data.note,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });

    if (!result.ok) {
      return result;
    }

    revalidateAdminAndDiscoveryPaths({ orgSlug: result.orgSlug });
    return { ok: true };
  } catch (error) {
    return handleActionError(error, "unbanOrganizationAction");
  }
}

export async function approveJobModerationAction(
  input: ApproveJobModerationInput
): Promise<AdminActionResult> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });
    const meta = extractRequestConsentMeta(reqHeaders);
    const parsed = approveJobModerationSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Dữ liệu duyệt tin tuyển dụng không hợp lệ.",
      };
    }

    const result = await approveJobModeration({
      actorUserId: session.user.id,
      jobId: parsed.data.jobId,
      note: parsed.data.note,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });

    if (!result.ok) {
      return result;
    }

    revalidateAdminAndDiscoveryPaths({ orgSlug: result.orgSlug, jobSlug: result.jobSlug });
    return { ok: true };
  } catch (error) {
    return handleActionError(error, "approveJobModerationAction");
  }
}

export async function rejectJobModerationAction(
  input: RejectJobModerationInput
): Promise<AdminActionResult> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });
    const meta = extractRequestConsentMeta(reqHeaders);
    const parsed = rejectJobModerationSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Dữ liệu từ chối tin tuyển dụng không hợp lệ.",
      };
    }

    const result = await rejectJobModeration({
      actorUserId: session.user.id,
      jobId: parsed.data.jobId,
      reason: parsed.data.reason,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });

    if (!result.ok) {
      return result;
    }

    revalidateAdminAndDiscoveryPaths({ orgSlug: result.orgSlug, jobSlug: result.jobSlug });
    return { ok: true };
  } catch (error) {
    return handleActionError(error, "rejectJobModerationAction");
  }
}

export async function adminHideJobAction(
  input: AdminHideJobInput
): Promise<AdminActionResult> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });
    const meta = extractRequestConsentMeta(reqHeaders);
    const parsed = adminHideJobSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Dữ liệu tạm ẩn tin tuyển dụng không hợp lệ.",
      };
    }

    const result = await adminHideJob({
      actorUserId: session.user.id,
      jobId: parsed.data.jobId,
      reason: parsed.data.reason,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });

    if (!result.ok) {
      return result;
    }

    revalidateAdminAndDiscoveryPaths({ orgSlug: result.orgSlug, jobSlug: result.jobSlug });
    return { ok: true };
  } catch (error) {
    return handleActionError(error, "adminHideJobAction");
  }
}

export async function adminRestoreJobAction(
  input: AdminRestoreJobInput
): Promise<AdminActionResult> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });
    const meta = extractRequestConsentMeta(reqHeaders);
    const parsed = adminRestoreJobSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Dữ liệu khôi phục tin tuyển dụng không hợp lệ.",
      };
    }

    const result = await adminRestoreJob({
      actorUserId: session.user.id,
      jobId: parsed.data.jobId,
      note: parsed.data.note,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });

    if (!result.ok) {
      return result;
    }

    revalidateAdminAndDiscoveryPaths({ orgSlug: result.orgSlug, jobSlug: result.jobSlug });
    return { ok: true };
  } catch (error) {
    return handleActionError(error, "adminRestoreJobAction");
  }
}
