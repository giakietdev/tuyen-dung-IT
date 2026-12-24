"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import type { PlatformRole } from "@/db/schema";
import { requireAdminStepUp } from "@/features/admin/step-up-service";
import {
  AuthGuardError,
  requirePlatformAdmin,
  requireSuperAdmin,
} from "@/features/auth/guards";
import type {
  BanUserInput,
  UnbanUserInput,
  UpdateUserPlatformRoleInput,
} from "@/features/admin/users-schemas";
import {
  banUser,
  unbanUser,
  updateUserPlatformRole,
  type AdminUserServiceResult,
} from "@/features/admin/users-service";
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

function revalidateUserAdminPaths(): void {
  safeRevalidatePath("/admin");
  safeRevalidatePath("/admin/users");
  safeRevalidatePath("/admin/audit-logs");
}

function handleUserActionError(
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
  logger.error({ err: error, actionName }, "Admin user management server action failed");
  return {
    ok: false,
    error: "Không thể hoàn tất thao tác quản trị người dùng lúc này. Vui lòng thử lại.",
    code: "INTERNAL_ERROR",
    statusCode: 500,
  };
}

export async function banUserAction(
  input: BanUserInput
): Promise<
  AdminUserServiceResult<{
    userId: string;
    bannedAt: Date;
    banExpiresAt: Date | null;
    banReason: string;
  }>
> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });
    await requireAdminStepUp(session);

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
    const result = await banUser({
      ...input,
      actorUserId: session.user.id,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });

    if (result.ok) {
      revalidateUserAdminPaths();
    }

    return result;
  } catch (error) {
    return handleUserActionError(error, "banUserAction");
  }
}

export async function unbanUserAction(
  input: UnbanUserInput
): Promise<AdminUserServiceResult<{ userId: string }>> {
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
    const result = await unbanUser({
      ...input,
      actorUserId: session.user.id,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });

    if (result.ok) {
      revalidateUserAdminPaths();
    }

    return result;
  } catch (error) {
    return handleUserActionError(error, "unbanUserAction");
  }
}

export async function updateUserPlatformRoleAction(
  input: UpdateUserPlatformRoleInput
): Promise<
  AdminUserServiceResult<{
    userId: string;
    previousRole: PlatformRole;
    nextRole: PlatformRole;
    sessionsRevoked: boolean;
  }>
> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requireSuperAdmin({ headers: reqHeaders });
    await requireAdminStepUp(session);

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
    const result = await updateUserPlatformRole({
      ...input,
      actorUserId: session.user.id,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });

    if (result.ok) {
      revalidateUserAdminPaths();
    }

    return result;
  } catch (error) {
    return handleUserActionError(error, "updateUserPlatformRoleAction");
  }
}
