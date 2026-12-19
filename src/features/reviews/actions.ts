"use server";

import type {
  ReportCompanyReviewInput,
  ReviewIdInput,
  SubmitCompanyReviewInput,
  SubmitEmployerReviewReplyInput,
  UpdateMyReviewInput,
} from "@/features/reviews/schemas";
import {
  burnReviewReceiptAction as burnReviewReceiptService,
  reportCompanyReviewAction as reportCompanyReviewService,
  retractPublishedReviewAction as retractPublishedReviewService,
  submitCompanyReviewAction as submitCompanyReviewService,
  submitEmployerReviewReplyAction as submitEmployerReviewReplyService,
  toggleReviewHelpfulAction as toggleReviewHelpfulService,
  updateMyReviewAction as updateMyReviewService,
  withdrawMyReviewAction as withdrawMyReviewService,
  type ReportCompanyReviewActionResult,
  type ReviewActionFailure,
  type SimpleReviewMutationResult,
  type SubmitCompanyReviewActionResult,
  type SubmitEmployerReviewReplyActionResult,
  type ToggleReviewHelpfulActionResult,
  type UpdateMyReviewActionResult,
} from "@/features/reviews/service";

export type PublicSubmitCompanyReviewActionResult =
  | Omit<Extract<SubmitCompanyReviewActionResult, { ok: true }>, "riskFlags">
  | ReviewActionFailure;

export type {
  ReportCompanyReviewActionResult,
  ReviewActionFailure,
  SimpleReviewMutationResult,
  SubmitCompanyReviewActionResult,
  SubmitEmployerReviewReplyActionResult,
  ToggleReviewHelpfulActionResult,
  UpdateMyReviewActionResult,
} from "@/features/reviews/service";

/**
 * Hardened Next.js Server Action entrypoints (P1-01, P2-03):
 * - Strictly accept ONLY the validated 1-argument client payload so RSC Flight callers
 *   can never inject spoofed `options.now`, custom AI clients, or cache-bypass flags.
 * - Strip internal `riskFlags` from `submitCompanyReviewAction` before returning to client.
 */
export async function submitCompanyReviewAction(
  input: SubmitCompanyReviewInput
): Promise<PublicSubmitCompanyReviewActionResult> {
  const result = await submitCompanyReviewService(input);
  if (!result.ok) {
    return result;
  }
  return {
    ok: true,
    reviewId: result.reviewId,
    status: result.status,
    proofTier: result.proofTier,
    reviewTrack: result.reviewTrack,
    receiptBurned: result.receiptBurned,
    editableUntil: result.editableUntil,
    visibleAt: result.visibleAt,
  };
}

export async function updateMyReviewAction(
  input: UpdateMyReviewInput
): Promise<UpdateMyReviewActionResult> {
  return updateMyReviewService(input);
}

export async function withdrawMyReviewAction(
  input: ReviewIdInput
): Promise<SimpleReviewMutationResult> {
  return withdrawMyReviewService(input);
}

export async function burnReviewReceiptAction(
  input: ReviewIdInput
): Promise<SimpleReviewMutationResult> {
  return burnReviewReceiptService(input);
}

export async function retractPublishedReviewAction(
  input: ReviewIdInput
): Promise<SimpleReviewMutationResult> {
  return retractPublishedReviewService(input);
}

export async function toggleReviewHelpfulAction(
  input: ReviewIdInput
): Promise<ToggleReviewHelpfulActionResult> {
  return toggleReviewHelpfulService(input);
}

export async function submitEmployerReviewReplyAction(
  input: SubmitEmployerReviewReplyInput
): Promise<SubmitEmployerReviewReplyActionResult> {
  return submitEmployerReviewReplyService(input);
}

export async function reportCompanyReviewAction(
  input: ReportCompanyReviewInput
): Promise<ReportCompanyReviewActionResult> {
  return reportCompanyReviewService(input);
}
