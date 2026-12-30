"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import {
  AuthGuardError,
  UnauthorizedError,
  requirePlatformAdmin,
  requireSession,
  requireSuperAdmin,
} from "@/features/auth/guards";
import type {
  BulkUpdateReportsByTargetInput,
  CreateSkillInput,
  DeleteSkillInput,
  MergeSkillsInput,
  SubmitContactFeedbackInput,
  UpdateOrganizationQuotaInput,
  UpdateReportStatusInput,
  UpdateSkillInput,
} from "@/features/admin/ops-schemas";
import {
  bulkUpdateReportsByTarget,
  createSkill,
  deleteSkill,
  mergeSkills,
  submitContactFeedback,
  updateOrganizationQuota,
  updateReportStatus,
  updateSkill,
  type AdminOpsResult,
  type AdminSkillItem,
  type MergeSkillsStats,
  type OrganizationQuotaSnapshot,
} from "@/features/admin/ops-service";
import type { ReportFeedbackStatus, ReportFeedbackType } from "@/db/schema";
import {
  lookupAdminOrgVietQr,
  type AdminOrgVietQrLookupInput,
  type AdminOrgVietQrLookupResult,
} from "@/features/admin/vietqr-admin-service";
import { verifyBotIdBasic } from "@/lib/botid";
import { extractRequestConsentMeta } from "@/lib/consent-context";
import { logger } from "@/lib/logger";
import { safeInvalidatePublicJobsMetaCache } from "@/lib/public-cache";
import { extractTrustedClientIp } from "@/lib/request-ip";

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

function handleOpsActionError(
  error: unknown,
  actionName: string
): { ok: false; error: string; code: string; statusCode: number } {
  if (error instanceof AuthGuardError) {
    return {
      ok: false,
      error: error.message,
      code: error.code,
      statusCode: error.statusCode,
    };
  }
  logger.error({ err: error, actionName }, "Admin ops server action failed");
  return {
    ok: false,
    error: "Không thể hoàn tất thao tác quản trị lúc này. Vui lòng thử lại.",
    code: "INTERNAL_ERROR",
    statusCode: 500,
  };
}

export async function createSkillAction(
  input: CreateSkillInput
): Promise<AdminOpsResult<{ skill: AdminSkillItem }>> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });
    const meta = extractRequestConsentMeta(reqHeaders);

    const result = await createSkill({
      ...input,
      actorUserId: session.user.id,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });

    if (result.ok) {
      safeInvalidatePublicJobsMetaCache();
      safeRevalidatePath("/admin/skills");
      safeRevalidatePath("/admin/audit-logs");
      safeRevalidatePath("/search");
      safeRevalidatePath("/");
    }

    return result;
  } catch (error) {
    return handleOpsActionError(error, "createSkillAction");
  }
}

export async function updateSkillAction(
  input: UpdateSkillInput
): Promise<AdminOpsResult<{ skill: AdminSkillItem }>> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });
    const meta = extractRequestConsentMeta(reqHeaders);

    const result = await updateSkill({
      ...input,
      actorUserId: session.user.id,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });

    if (result.ok) {
      safeInvalidatePublicJobsMetaCache();
      safeRevalidatePath("/admin/skills");
      safeRevalidatePath("/admin/audit-logs");
      safeRevalidatePath("/search");
      safeRevalidatePath("/");
    }

    return result;
  } catch (error) {
    return handleOpsActionError(error, "updateSkillAction");
  }
}

export async function deleteSkillAction(
  input: DeleteSkillInput
): Promise<AdminOpsResult<{ deletedSkillId: string }>> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requireSuperAdmin({ headers: reqHeaders });
    const meta = extractRequestConsentMeta(reqHeaders);

    const result = await deleteSkill({
      ...input,
      actorUserId: session.user.id,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });

    if (result.ok) {
      safeInvalidatePublicJobsMetaCache();
      safeRevalidatePath("/admin/skills");
      safeRevalidatePath("/admin/audit-logs");
      safeRevalidatePath("/search");
      safeRevalidatePath("/");
    }

    return result;
  } catch (error) {
    return handleOpsActionError(error, "deleteSkillAction");
  }
}

export async function mergeSkillsAction(
  input: MergeSkillsInput
): Promise<AdminOpsResult<{ targetSkill: AdminSkillItem; stats: MergeSkillsStats }>> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requireSuperAdmin({ headers: reqHeaders });
    const meta = extractRequestConsentMeta(reqHeaders);

    const result = await mergeSkills({
      ...input,
      actorUserId: session.user.id,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });

    if (result.ok) {
      safeInvalidatePublicJobsMetaCache();
      safeRevalidatePath("/admin/skills");
      safeRevalidatePath("/admin/audit-logs");
      safeRevalidatePath("/search");
      safeRevalidatePath("/");
    }

    return result;
  } catch (error) {
    return handleOpsActionError(error, "mergeSkillsAction");
  }
}

export async function updateOrganizationQuotaAction(
  input: UpdateOrganizationQuotaInput
): Promise<
  AdminOpsResult<{
    organizationId: string;
    orgSlug: string;
    before: OrganizationQuotaSnapshot;
    after: OrganizationQuotaSnapshot;
  }>
> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });
    const meta = extractRequestConsentMeta(reqHeaders);

    const result = await updateOrganizationQuota({
      ...input,
      actorUserId: session.user.id,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });

    if (result.ok) {
      safeRevalidatePath("/admin/organizations");
      safeRevalidatePath("/admin/audit-logs");
      safeRevalidatePath(`/workspace/${result.orgSlug}`);
      safeRevalidatePath(`/workspace/${result.orgSlug}/jobs`);
      safeRevalidatePath(`/workspace/${result.orgSlug}/talent`);
    }

    return result;
  } catch (error) {
    return handleOpsActionError(error, "updateOrganizationQuotaAction");
  }
}

export async function updateReportStatusAction(
  input: UpdateReportStatusInput
): Promise<
  AdminOpsResult<{
    reportId: string;
    status: ReportFeedbackStatus;
    resolutionNotePlain: string | null;
    resolvedByUserId: string | null;
    resolvedAt: Date | null;
  }>
> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });
    const meta = extractRequestConsentMeta(reqHeaders);

    const result = await updateReportStatus({
      ...input,
      actorUserId: session.user.id,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });

    if (result.ok) {
      safeRevalidatePath("/admin");
      safeRevalidatePath("/admin/reports");
      safeRevalidatePath("/admin/audit-logs");
    }

    return result;
  } catch (error) {
    return handleOpsActionError(error, "updateReportStatusAction");
  }
}

export async function bulkUpdateReportsByTargetAction(
  input: BulkUpdateReportsByTargetInput
): Promise<
  AdminOpsResult<{
    targetType: string;
    targetId: string;
    status: "resolved" | "dismissed";
    updatedReportIds: string[];
    count: number;
    resolutionNotePlain: string | null;
    resolvedByUserId: string;
    resolvedAt: Date;
  }>
> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });
    const meta = extractRequestConsentMeta(reqHeaders);

    const result = await bulkUpdateReportsByTarget({
      ...input,
      actorUserId: session.user.id,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });

    if (result.ok) {
      safeRevalidatePath("/admin");
      safeRevalidatePath("/admin/reports");
      safeRevalidatePath("/admin/reviews");
      safeRevalidatePath("/admin/audit-logs");
    }

    return result;
  } catch (error) {
    return handleOpsActionError(error, "bulkUpdateReportsByTargetAction");
  }
}

export type SubmitContactFeedbackActionInput = Omit<SubmitContactFeedbackInput, "type"> & {
  type?: ReportFeedbackType;
};

/**
 * Public contact/feedback submission action (works for both signed-in users and guests with email).
 * Strictly strips any internal target fields and delegates validation to `submitContactFeedback`.
 * Rate-limited via the `contact_feedback` bucket.
 */
export async function submitContactFeedbackAction(
  input: SubmitContactFeedbackActionInput
): Promise<
  AdminOpsResult<{
    reportId: string;
    status: ReportFeedbackStatus;
    createdAt: Date;
  }>
> {
  try {
    const botCheck = await verifyBotIdBasic("action:submit_contact_feedback");
    if (!botCheck.allowed) {
      return {
        ok: false,
        code: "BOT_DETECTED",
        statusCode: 403,
        error:
          "Không thể xác minh phiên trình duyệt hợp lệ. Vui lòng tải lại trang hoặc tắt tiện ích chặn script rồi thử lại.",
      };
    }

    const reqHeaders = await resolveRequestHeaders();
    let userId: string | null = null;
    let fallbackEmail: string | null = null;

    if (reqHeaders) {
      try {
        const session = await requireSession({ headers: reqHeaders });
        userId = session.user.id;
        fallbackEmail = session.user.email;
      } catch (authError) {
        if (!(authError instanceof UnauthorizedError)) {
          throw authError;
        }
      }
    }

    const result = await submitContactFeedback(
      {
        type: input.type as SubmitContactFeedbackInput["type"],
        title: input.title,
        descriptionPlain: input.descriptionPlain,
        reporterEmail: input.reporterEmail,
      },
      {
        userId,
        fallbackEmail,
        clientKey: extractTrustedClientIp(reqHeaders) ?? undefined,
      }
    );

    if (result.ok) {
      safeRevalidatePath("/admin");
      safeRevalidatePath("/admin/reports");
    }

    return result;
  } catch (error) {
    return handleOpsActionError(error, "submitContactFeedbackAction");
  }
}

export async function lookupAdminOrgVietQrAction(
  input: AdminOrgVietQrLookupInput
): Promise<AdminOrgVietQrLookupResult> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });
    return await lookupAdminOrgVietQr({
      actorUserId: session.user.id,
      organizationId: input.organizationId,
    });
  } catch (error) {
    return handleOpsActionError(error, "lookupAdminOrgVietQrAction");
  }
}
