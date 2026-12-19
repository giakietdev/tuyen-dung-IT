import type { ReviewProofTier, ReviewTrack } from "@/db/schema/reviews";
import type {
  CompanyReviewSummary,
  InterviewSubRatings,
  ReviewDisplayState,
  WorkplaceSubRatings,
} from "@/features/reviews/types";
import {
  REVIEW_BAYESIAN_C,
  REVIEW_BAYESIAN_PRIOR_M,
  REVIEW_COMMUNITY_LOG_KAPPA,
  REVIEW_COMMUNITY_MIN_TOTAL,
  REVIEW_OFFICIAL_MIN_VERIFIED,
  REVIEW_TIME_DECAY_FACTOR,
  REVIEW_TIME_DECAY_MONTHS,
  REVIEW_WEIGHT_COMMUNITY_DECLARED,
  REVIEW_WEIGHT_VERIFIED_EMPLOYEE,
  REVIEW_WEIGHT_VERIFIED_INTERVIEWEE,
} from "@/lib/constants";

const MS_PER_AVERAGE_MONTH = (365.25 / 12) * 86_400_000;

export interface ReviewScoringInput {
  proofTier: ReviewProofTier;
  reviewTrack: ReviewTrack;
  overallRating: number;
  isRecommended: boolean;
  visibleAt: Date | string;
  ratingSalary?: number | null;
  ratingTraining?: number | null;
  ratingManagement?: number | null;
  ratingCulture?: number | null;
  ratingWorkspace?: number | null;
  ratingJdAccuracy?: number | null;
  ratingInterviewerRespect?: number | null;
  ratingProcessTransparency?: number | null;
}

function roundToOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

function clampStar(rating: number): 1 | 2 | 3 | 4 | 5 {
  const rounded = Math.round(rating);
  if (rounded <= 1) return 1;
  if (rounded >= 5) return 5;
  return rounded as 1 | 2 | 3 | 4 | 5;
}

export function getProofTierBaseWeight(proofTier: ReviewProofTier): number {
  if (proofTier === "verified_employee") {
    return REVIEW_WEIGHT_VERIFIED_EMPLOYEE;
  }
  if (proofTier === "verified_interviewee") {
    return REVIEW_WEIGHT_VERIFIED_INTERVIEWEE;
  }
  return REVIEW_WEIGHT_COMMUNITY_DECLARED;
}

/**
 * Computes the time-decay multiplier `d_i`:
 * `1.0` when `ageMonths <= 24`, `0.6` when `ageMonths > 24`.
 */
export function computeReviewTimeDecay(
  visibleAt: Date | string,
  now: Date = new Date()
): number {
  const visibleDate = typeof visibleAt === "string" ? new Date(visibleAt) : visibleAt;
  const ageMs = Math.max(0, now.getTime() - visibleDate.getTime());
  const ageMonths = ageMs / MS_PER_AVERAGE_MONTH;
  return ageMonths <= REVIEW_TIME_DECAY_MONTHS ? 1.0 : REVIEW_TIME_DECAY_FACTOR;
}

export function resolveReviewDisplayState(
  verifiedCount: number,
  totalCount: number
): ReviewDisplayState {
  if (verifiedCount >= REVIEW_OFFICIAL_MIN_VERIFIED) {
    return "official";
  }
  if (totalCount >= REVIEW_COMMUNITY_MIN_TOTAL) {
    return "community_reference";
  }
  return "insufficient";
}

export function createEmptyCompanyReviewSummary(organizationId: string): CompanyReviewSummary {
  return {
    organizationId,
    displayState: "insufficient",
    bayesianScore: null,
    recommendRate: null,
    totalCount: 0,
    verifiedCount: 0,
    verifiedEmployeeCount: 0,
    verifiedIntervieweeCount: 0,
    communityCount: 0,
    workplaceCount: 0,
    interviewCount: 0,
    workplaceAverages: null,
    interviewAverages: null,
    starDistribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
  };
}

/**
 * Computes the exact Bayesian + Log-Damped company review summary:
 * - Verified weights: `verified_employee = 1.0`, `verified_interviewee = 0.75`
 * - Community weight: `community_declared = 0.35`, log-compressed via
 *   `W_comm_tilde = kappa * ln(1 + W_comm / kappa)` (`kappa = 2.5`) so coordinated
 *   sockpuppet waves cannot overwhelm verified reviews or the Bayesian prior (`C = 5.0`, `m = 3.8`).
 * - Dual-state visibility:
 *   - `official`: `verifiedCount >= 3`
 *   - `community_reference`: `verifiedCount < 3 && totalCount >= 5`
 *   - `insufficient`: otherwise (`bayesianScore = null`, `recommendRate = null`)
 */
export function computeCompanyReviewSummary(
  organizationId: string,
  reviews: readonly ReviewScoringInput[],
  now: Date = new Date()
): CompanyReviewSummary {
  if (reviews.length === 0) {
    return createEmptyCompanyReviewSummary(organizationId);
  }

  let verifiedEmployeeCount = 0;
  let verifiedIntervieweeCount = 0;
  let communityCount = 0;
  let recommendedCount = 0;

  let verifiedWeightSum = 0;
  let verifiedWeightedRatingSum = 0;
  let communityWeightSum = 0;
  let communityWeightedRatingSum = 0;

  let workplaceCount = 0;
  let salarySum = 0;
  let trainingSum = 0;
  let managementSum = 0;
  let cultureSum = 0;
  let workspaceSum = 0;

  let interviewCount = 0;
  let jdAccuracySum = 0;
  let interviewerRespectSum = 0;
  let processTransparencySum = 0;

  const starDistribution: Record<1 | 2 | 3 | 4 | 5, number> = {
    1: 0,
    2: 0,
    3: 0,
    4: 0,
    5: 0,
  };

  for (const review of reviews) {
    const rating = clampStar(review.overallRating);
    starDistribution[rating] += 1;

    if (review.isRecommended) {
      recommendedCount += 1;
    }

    const decay = computeReviewTimeDecay(review.visibleAt, now);
    const weight = getProofTierBaseWeight(review.proofTier) * decay;

    if (review.proofTier === "verified_employee") {
      verifiedEmployeeCount += 1;
      verifiedWeightSum += weight;
      verifiedWeightedRatingSum += weight * rating;
    } else if (review.proofTier === "verified_interviewee") {
      verifiedIntervieweeCount += 1;
      verifiedWeightSum += weight;
      verifiedWeightedRatingSum += weight * rating;
    } else {
      communityCount += 1;
      communityWeightSum += weight;
      communityWeightedRatingSum += weight * rating;
    }

    if (
      review.reviewTrack === "workplace" &&
      typeof review.ratingSalary === "number" &&
      typeof review.ratingTraining === "number" &&
      typeof review.ratingManagement === "number" &&
      typeof review.ratingCulture === "number" &&
      typeof review.ratingWorkspace === "number"
    ) {
      workplaceCount += 1;
      salarySum += review.ratingSalary;
      trainingSum += review.ratingTraining;
      managementSum += review.ratingManagement;
      cultureSum += review.ratingCulture;
      workspaceSum += review.ratingWorkspace;
    } else if (
      review.reviewTrack === "interview" &&
      typeof review.ratingJdAccuracy === "number" &&
      typeof review.ratingInterviewerRespect === "number" &&
      typeof review.ratingProcessTransparency === "number"
    ) {
      interviewCount += 1;
      jdAccuracySum += review.ratingJdAccuracy;
      interviewerRespectSum += review.ratingInterviewerRespect;
      processTransparencySum += review.ratingProcessTransparency;
    }
  }

  const totalCount = reviews.length;
  const verifiedCount = verifiedEmployeeCount + verifiedIntervieweeCount;
  const displayState = resolveReviewDisplayState(verifiedCount, totalCount);

  let bayesianScore: number | null = null;
  let recommendRate: number | null = null;

  if (displayState !== "insufficient") {
    const compressedCommunityWeight =
      communityWeightSum > 0
        ? REVIEW_COMMUNITY_LOG_KAPPA *
          Math.log(1 + communityWeightSum / REVIEW_COMMUNITY_LOG_KAPPA)
        : 0;
    const communityMean =
      communityWeightSum > 0 ? communityWeightedRatingSum / communityWeightSum : 0;

    const numerator =
      REVIEW_BAYESIAN_C * REVIEW_BAYESIAN_PRIOR_M +
      verifiedWeightedRatingSum +
      compressedCommunityWeight * communityMean;
    const denominator =
      REVIEW_BAYESIAN_C + verifiedWeightSum + compressedCommunityWeight;

    bayesianScore = roundToOneDecimal(numerator / denominator);
    recommendRate = Math.round((recommendedCount / totalCount) * 100);
  }

  const workplaceAverages: WorkplaceSubRatings | null =
    workplaceCount > 0
      ? {
          salary: roundToOneDecimal(salarySum / workplaceCount),
          training: roundToOneDecimal(trainingSum / workplaceCount),
          management: roundToOneDecimal(managementSum / workplaceCount),
          culture: roundToOneDecimal(cultureSum / workplaceCount),
          workspace: roundToOneDecimal(workspaceSum / workplaceCount),
        }
      : null;

  const interviewAverages: InterviewSubRatings | null =
    interviewCount > 0
      ? {
          jdAccuracy: roundToOneDecimal(jdAccuracySum / interviewCount),
          interviewerRespect: roundToOneDecimal(interviewerRespectSum / interviewCount),
          processTransparency: roundToOneDecimal(processTransparencySum / interviewCount),
        }
      : null;

  return {
    organizationId,
    displayState,
    bayesianScore,
    recommendRate,
    totalCount,
    verifiedCount,
    verifiedEmployeeCount,
    verifiedIntervieweeCount,
    communityCount,
    workplaceCount,
    interviewCount,
    workplaceAverages,
    interviewAverages,
    starDistribution,
  };
}
