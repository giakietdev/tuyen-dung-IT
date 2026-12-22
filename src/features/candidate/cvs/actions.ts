"use server";

import { revalidatePath } from "next/cache";
import { AuthGuardError, requireSession } from "@/features/auth/guards";
import { saveBuiltCvToVault } from "@/features/candidate/cvs/builder-service";
import type { CvBuilderSaveInput } from "@/features/candidate/cvs/builder-types";
import {
  CandidateCvServiceError,
  deleteCv,
  renameCv,
  setDefaultCv,
  type CandidateCvItem,
  type DeleteCvResult,
} from "@/features/candidate/cvs/service";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";

export type CandidateCvActionError = {
  ok: false;
  error: string;
  code: string;
  statusCode: number;
};

export type MutateCvActionResult =
  | { ok: true; cv: CandidateCvItem }
  | CandidateCvActionError;

export type DeleteCvActionResult =
  | { ok: true; result: DeleteCvResult }
  | CandidateCvActionError;

function handleCvActionError(error: unknown, actionName: string): CandidateCvActionError {
  if (error instanceof AuthGuardError) {
    return {
      ok: false,
      error: error.message,
      code: error.code,
      statusCode: error.statusCode,
    };
  }
  if (error instanceof CandidateCvServiceError) {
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
    error: "Không thể xử lý yêu cầu Kho CV lúc này. Vui lòng thử lại.",
    code: "INTERNAL_ERROR",
    statusCode: 500,
  };
}

function revalidateCvVaultPaths(): void {
  revalidatePath("/candidate");
  revalidatePath("/candidate/cvs");
  revalidatePath("/candidate/profile");
}

export async function setDefaultCvAction(cvId: string): Promise<MutateCvActionResult> {
  try {
    const session = await requireSession();
    const cv = await setDefaultCv(session.user.id, cvId);
    revalidateCvVaultPaths();
    return { ok: true, cv };
  } catch (error) {
    return handleCvActionError(error, "setDefaultCvAction");
  }
}

export async function renameCvAction(cvId: string, label: string): Promise<MutateCvActionResult> {
  try {
    const session = await requireSession();
    const cv = await renameCv(session.user.id, cvId, label);
    revalidateCvVaultPaths();
    return { ok: true, cv };
  } catch (error) {
    return handleCvActionError(error, "renameCvAction");
  }
}

export async function deleteCvAction(cvId: string): Promise<DeleteCvActionResult> {
  try {
    const session = await requireSession();
    const result = await deleteCv(session.user.id, cvId);
    revalidateCvVaultPaths();
    return { ok: true, result };
  } catch (error) {
    return handleCvActionError(error, "deleteCvAction");
  }
}

export async function saveBuiltCvToVaultAction(
  input: CvBuilderSaveInput
): Promise<MutateCvActionResult> {
  try {
    const session = await requireSession();
    const rate = await checkRateLimit("cv_upload", session.user.id);
    if (!rate.allowed) {
      return {
        ok: false,
        error: "Bạn tạo hoặc tải lên CV quá nhanh. Vui lòng thử lại sau ít phút.",
        code: "RATE_LIMIT_EXCEEDED",
        statusCode: 429,
      };
    }

    const cv = await saveBuiltCvToVault(session.user.id, input);
    revalidateCvVaultPaths();
    revalidatePath("/candidate/cvs/builder");
    return { ok: true, cv };
  } catch (error) {
    return handleCvActionError(error, "saveBuiltCvToVaultAction");
  }
}
