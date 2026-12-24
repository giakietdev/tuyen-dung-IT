"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import {
  updateMaintenanceMode,
  updateMaintenanceModeSchema,
  type UpdateMaintenanceModeInput,
} from "@/features/admin/maintenance-service";
import { requireAdminStepUp } from "@/features/admin/step-up-service";
import { AuthGuardError, requireSuperAdmin } from "@/features/auth/guards";
import { extractRequestConsentMeta } from "@/lib/consent-context";
import { logger } from "@/lib/logger";
import type { MaintenanceModeState } from "@/lib/maintenance";

export type UpdateMaintenanceModeActionResult =
  | {
      ok: true;
      state: MaintenanceModeState;
      redisSynced: boolean;
    }
  | {
      ok: false;
      error: string;
      code: string;
      statusCode: number;
    };

async function resolveRequestHeaders(): Promise<Headers | undefined> {
  try {
    return await headers();
  } catch {
    return undefined;
  }
}

function safeRevalidatePaths(paths: readonly string[]): void {
  for (const routePath of paths) {
    try {
      revalidatePath(routePath);
    } catch {
      // Safe no-op outside Next.js request context (e.g., Vitest integration tests).
    }
  }
}

export async function updateMaintenanceModeAction(
  input: UpdateMaintenanceModeInput
): Promise<UpdateMaintenanceModeActionResult> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requireSuperAdmin({ headers: reqHeaders });
    await requireAdminStepUp(session);

    const parsed = updateMaintenanceModeSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error:
          parsed.error.issues[0]?.message ?? "Dữ liệu cấu hình chế độ bảo trì không hợp lệ.",
        code: "VALIDATION_ERROR",
        statusCode: 400,
      };
    }

    const meta = extractRequestConsentMeta(reqHeaders);
    const result = await updateMaintenanceMode({
      actorUserId: session.user.id,
      enabled: parsed.data.enabled,
      messageVi: parsed.data.messageVi,
      messageEn: parsed.data.messageEn,
      estimatedEndAt: parsed.data.estimatedEndAt,
      retryAfterSeconds: parsed.data.retryAfterSeconds,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });

    safeRevalidatePaths(["/admin", "/admin/settings", "/maintenance", "/"]);

    return {
      ok: true,
      state: result.state,
      redisSynced: result.redisSynced,
    };
  } catch (error) {
    if (error instanceof AuthGuardError) {
      return {
        ok: false,
        error: error.message,
        code: error.code,
        statusCode: error.statusCode,
      };
    }
    logger.error({ err: error }, "updateMaintenanceModeAction failed");
    return {
      ok: false,
      error: "Không thể cập nhật chế độ bảo trì lúc này. Vui lòng thử lại.",
      code: "INTERNAL_ERROR",
      statusCode: 500,
    };
  }
}
