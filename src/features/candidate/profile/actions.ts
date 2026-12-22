"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { AuthGuardError, requireSession } from "@/features/auth/guards";
import { CandidateCvServiceError, type CandidateCvItem } from "@/features/candidate/cvs/service";
import {
  fetchGithubProfileDraftForCandidate,
  GithubSyncServiceError,
  type GithubProfileSyncDraft,
  type PreviewGithubSyncInput,
} from "@/features/candidate/profile/github-sync";
import type {
  GenerateProfileCvInput,
  UpsertCandidateProfileInput,
} from "@/features/candidate/profile/schemas";
import {
  CandidateProfileServiceError,
  generateProfileCv,
  upsertCandidateProfile,
  type UpsertCandidateProfileResult,
} from "@/features/candidate/profile/service";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";

export type CandidateProfileActionError = {
  ok: false;
  error: string;
  code: string;
  statusCode: number;
};

export type UpsertCandidateProfileActionResult =
  | { ok: true; data: UpsertCandidateProfileResult }
  | CandidateProfileActionError;

export type GenerateProfileCvActionResult =
  | { ok: true; cv: CandidateCvItem }
  | CandidateProfileActionError;

export type PreviewGithubProfileSyncActionResult =
  | { ok: true; data: GithubProfileSyncDraft }
  | CandidateProfileActionError;

function handleProfileActionError(
  error: unknown,
  actionName: string
): CandidateProfileActionError {
  if (error instanceof AuthGuardError) {
    return {
      ok: false,
      error: error.message,
      code: error.code,
      statusCode: error.statusCode,
    };
  }
  if (
    error instanceof CandidateProfileServiceError ||
    error instanceof CandidateCvServiceError ||
    error instanceof GithubSyncServiceError
  ) {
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
    error: "Không thể cập nhật hồ sơ ứng viên lúc này. Vui lòng thử lại.",
    code: "INTERNAL_ERROR",
    statusCode: 500,
  };
}

function revalidateCandidateProfilePaths(): void {
  revalidatePath("/candidate");
  revalidatePath("/candidate/profile");
  revalidatePath("/candidate/cvs");
}

export async function upsertCandidateProfileAction(
  input: UpsertCandidateProfileInput
): Promise<UpsertCandidateProfileActionResult> {
  try {
    const reqHeaders = await headers();
    const session = await requireSession({ headers: reqHeaders });
    const data = await upsertCandidateProfile(session.user.id, input, { reqHeaders });
    revalidateCandidateProfilePaths();
    return { ok: true, data };
  } catch (error) {
    return handleProfileActionError(error, "upsertCandidateProfileAction");
  }
}

export async function generateProfileCvAction(
  labelOrInput?: string | GenerateProfileCvInput
): Promise<GenerateProfileCvActionResult> {
  try {
    const reqHeaders = await headers();
    const session = await requireSession({ headers: reqHeaders });

    const rateLimit = await checkRateLimit("cv_upload", session.user.id);
    if (!rateLimit.allowed) {
      return {
        ok: false,
        error: "Bạn thao tác tạo/tải CV quá nhanh. Vui lòng thử lại sau ít phút.",
        code: "RATE_LIMIT_EXCEEDED",
        statusCode: 429,
      };
    }

    const normalizedInput: GenerateProfileCvInput =
      typeof labelOrInput === "string"
        ? { label: labelOrInput }
        : (labelOrInput ?? {});

    const cv = await generateProfileCv(session.user.id, normalizedInput);
    revalidateCandidateProfilePaths();
    return { ok: true, cv };
  } catch (error) {
    return handleProfileActionError(error, "generateProfileCvAction");
  }
}

export async function previewGithubProfileSyncAction(
  input: PreviewGithubSyncInput
): Promise<PreviewGithubProfileSyncActionResult> {
  try {
    const reqHeaders = await headers();
    const session = await requireSession({ headers: reqHeaders });
    const data = await fetchGithubProfileDraftForCandidate(session.user.id, input);
    return { ok: true, data };
  } catch (error) {
    return handleProfileActionError(error, "previewGithubProfileSyncAction");
  }
}
