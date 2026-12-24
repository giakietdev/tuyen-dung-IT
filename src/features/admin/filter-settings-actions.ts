"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { AuthGuardError, requirePlatformAdmin } from "@/features/auth/guards";
import type {
  CreateModerationFilterRuleInput,
  DeleteModerationFilterRuleInput,
  TestModerationFilterSampleInput,
  UpdateModerationFilterRuleInput,
  UpdateTrustGraduationInput,
} from "@/features/moderation/filter-rules-schemas";
import {
  createModerationFilterRule,
  deleteModerationFilterRule,
  listModerationFilterRules,
  testModerationFilterSample,
  updateModerationFilterRule,
  type FilterRuleServiceResult,
  type FilterSampleTestResult,
  type ModerationFilterRuleRecord,
} from "@/features/moderation/filter-rules-service";
import {
  updateFirstNJobsRequireReview,
  type UpdateTrustGraduationResult,
} from "@/features/moderation/trust-graduation";
import { extractRequestConsentMeta } from "@/lib/consent-context";
import { logger } from "@/lib/logger";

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
    // No-op outside Next.js request context
  }
}

function handleFilterActionError(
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
  logger.error({ err: error, actionName }, "Admin filter settings action failed");
  return {
    ok: false,
    error: "Không thể hoàn tất thao tác cấu hình kiểm duyệt lúc này. Vui lòng thử lại.",
    code: "INTERNAL_ERROR",
    statusCode: 500,
  };
}

export async function listModerationFilterRulesAction(): Promise<
  FilterRuleServiceResult<{ rules: ModerationFilterRuleRecord[] }>
> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    await requirePlatformAdmin({ headers: reqHeaders });
    const rules = await listModerationFilterRules();
    return { ok: true, rules };
  } catch (error) {
    return handleFilterActionError(error, "listModerationFilterRulesAction");
  }
}

export async function createModerationFilterRuleAction(
  input: CreateModerationFilterRuleInput
): Promise<FilterRuleServiceResult<{ rule: ModerationFilterRuleRecord }>> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });
    const meta = extractRequestConsentMeta(reqHeaders);

    const result = await createModerationFilterRule(input, {
      actorUserId: session.user.id,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });

    if (result.ok) {
      safeRevalidatePath("/admin/settings");
      safeRevalidatePath("/admin/audit-logs");
    }

    return result;
  } catch (error) {
    return handleFilterActionError(error, "createModerationFilterRuleAction");
  }
}

export async function updateModerationFilterRuleAction(
  input: UpdateModerationFilterRuleInput
): Promise<FilterRuleServiceResult<{ rule: ModerationFilterRuleRecord }>> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });
    const meta = extractRequestConsentMeta(reqHeaders);

    const result = await updateModerationFilterRule(input, {
      actorUserId: session.user.id,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });

    if (result.ok) {
      safeRevalidatePath("/admin/settings");
      safeRevalidatePath("/admin/audit-logs");
    }

    return result;
  } catch (error) {
    return handleFilterActionError(error, "updateModerationFilterRuleAction");
  }
}

export async function deleteModerationFilterRuleAction(
  input: DeleteModerationFilterRuleInput
): Promise<FilterRuleServiceResult<{ deletedRuleId: string }>> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });
    const meta = extractRequestConsentMeta(reqHeaders);

    const result = await deleteModerationFilterRule(input, {
      actorUserId: session.user.id,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });

    if (result.ok) {
      safeRevalidatePath("/admin/settings");
      safeRevalidatePath("/admin/audit-logs");
    }

    return result;
  } catch (error) {
    return handleFilterActionError(error, "deleteModerationFilterRuleAction");
  }
}

export async function testModerationFilterSampleAction(
  input: TestModerationFilterSampleInput
): Promise<FilterRuleServiceResult<{ result: FilterSampleTestResult }>> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    await requirePlatformAdmin({ headers: reqHeaders });
    return await testModerationFilterSample(input.sampleText);
  } catch (error) {
    return handleFilterActionError(error, "testModerationFilterSampleAction");
  }
}

export async function updateTrustGraduationAction(
  input: UpdateTrustGraduationInput
): Promise<UpdateTrustGraduationResult> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });
    const meta = extractRequestConsentMeta(reqHeaders);

    const result = await updateFirstNJobsRequireReview({
      actorUserId: session.user.id,
      firstNJobsRequireReview: input.firstNJobsRequireReview,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });

    if (result.ok) {
      safeRevalidatePath("/admin/settings");
      safeRevalidatePath("/admin/audit-logs");
    }

    return result;
  } catch (error) {
    return handleFilterActionError(error, "updateTrustGraduationAction");
  }
}
