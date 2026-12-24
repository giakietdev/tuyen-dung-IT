"use server";

import { headers } from "next/headers";
import { z } from "zod";
import {
  getAdminStepUpStatus,
  verifyAdminStepUpTotp,
  type AdminStepUpStatus,
  type VerifyAdminStepUpResult,
} from "@/features/admin/step-up-service";
import { AuthGuardError, requirePlatformAdmin } from "@/features/auth/guards";
import { extractRequestConsentMeta } from "@/lib/consent-context";
import { logger } from "@/lib/logger";

const verifyAdminStepUpSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Mã xác thực 2FA phải gồm đúng 6 chữ số."),
});

async function resolveRequestHeaders(): Promise<Headers | undefined> {
  try {
    return await headers();
  } catch {
    return undefined;
  }
}

function handleStepUpActionError(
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
  logger.error({ err: error, actionName }, "Admin step-up server action failed");
  return {
    ok: false,
    error: "Không thể xác thực lại 2FA lúc này. Vui lòng thử lại.",
    code: "INTERNAL_ERROR",
    statusCode: 500,
  };
}

export async function verifyAdminStepUpAction(input: {
  code: string;
}): Promise<VerifyAdminStepUpResult> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });

    const parsed = verifyAdminStepUpSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Mã xác thực 2FA phải gồm đúng 6 chữ số.",
        code: "INVALID_TOTP_FORMAT",
        statusCode: 400,
      };
    }

    const meta = extractRequestConsentMeta(reqHeaders);
    return await verifyAdminStepUpTotp({
      session,
      code: parsed.data.code,
      headers: reqHeaders,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
    });
  } catch (error) {
    return handleStepUpActionError(error, "verifyAdminStepUpAction");
  }
}

export async function getAdminStepUpStatusAction(): Promise<
  | { ok: true; data: AdminStepUpStatus }
  | { ok: false; error: string; code: string; statusCode: number }
> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });
    const data = await getAdminStepUpStatus(session);
    return { ok: true, data };
  } catch (error) {
    return handleStepUpActionError(error, "getAdminStepUpStatusAction");
  }
}
