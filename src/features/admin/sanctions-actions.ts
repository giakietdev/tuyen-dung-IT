"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import type { UserSanctionScope } from "@/db/schema";
import type {
  ApplyUserSanctionInput,
  RevokeUserSanctionInput,
} from "@/features/admin/sanctions-schemas";
import {
  applyUserSanction,
  revokeUserSanction,
  type AppliedUserSanctionSummary,
  type UserSanctionServiceResult,
} from "@/features/admin/sanctions-service";
import { AuthGuardError, requirePlatformAdmin } from "@/features/auth/guards";
import { extractRequestConsentMeta } from "@/lib/consent-context";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";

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

function revalidateSanctionAdminPaths(): void {
  safeRevalidatePath("/admin");
  safeRevalidatePath("/admin/users");
  safeRevalidatePath("/admin/audit-logs");
}

function handleSanctionActionError(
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
  logger.error({ err: error, actionName }, "Admin user sanction server action failed");
  return {
    ok: false,
    error: "Không thể cập nhật hạn chế người dùng lúc này. Vui lòng thử lại.",
    code: "INTERNAL_ERROR",
    statusCode: 500,
  };
}

export async function applyUserSanctionAction(
  input: ApplyUserSanctionInput
): Promise<UserSanctionServiceResult<{ sanction: AppliedUserSanctionSummary }>> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });

    const rateLimit = await checkRateLimit("admin_user_ops", session.user.id);
    if (!rateLimit.allowed) {
      return {
        ok: false,
        error: "Bạn đã vượt hạn mức thao tác quản trị người dùng. Vui lòng thử lại sau.",
        code: "RATE_LIMITED",
        statusCode: 429,
      };
    }

    const meta = extractRequestConsentMeta(reqHeaders);
    const result = await applyUserSanction({
      ...input,
      actorUserId: session.user.id,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });

    if (result.ok) {
      revalidateSanctionAdminPaths();
    }

    return result;
  } catch (error) {
    return handleSanctionActionError(error, "applyUserSanctionAction");
  }
}

export async function revokeUserSanctionAction(
  input: RevokeUserSanctionInput
): Promise<
  UserSanctionServiceResult<{
    sanctionId: string;
    userId: string;
    scope: UserSanctionScope;
    revokedAt: Date;
  }>
> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });

    const rateLimit = await checkRateLimit("admin_user_ops", session.user.id);
    if (!rateLimit.allowed) {
      return {
        ok: false,
        error: "Bạn đã vượt hạn mức thao tác quản trị người dùng. Vui lòng thử lại sau.",
        code: "RATE_LIMITED",
        statusCode: 429,
      };
    }

    const meta = extractRequestConsentMeta(reqHeaders);
    const result = await revokeUserSanction({
      ...input,
      actorUserId: session.user.id,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });

    if (result.ok) {
      revalidateSanctionAdminPaths();
    }

    return result;
  } catch (error) {
    return handleSanctionActionError(error, "revokeUserSanctionAction");
  }
}
