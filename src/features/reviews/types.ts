import type { ReviewProofTier, ReviewStatus, ReviewTrack } from "@/db/schema/reviews";

export type ReviewDisplayState = "official" | "community_reference" | "insufficient";

export interface WorkplaceSubRatings {
  salary: number;
  training: number;
  management: number;
  culture: number;
  workspace: number;
}

export interface InterviewSubRatings {
  jdAccuracy: number;
  interviewerRespect: number;
  processTransparency: number;
}

export interface CompanyReviewSummary {
  organizationId: string;
  displayState: ReviewDisplayState;
  bayesianScore: number | null;
  recommendRate: number | null;
  totalCount: number;
  verifiedCount: number;
  verifiedEmployeeCount: number;
  verifiedIntervieweeCount: number;
  communityCount: number;
  workplaceCount: number;
  interviewCount: number;
  workplaceAverages: WorkplaceSubRatings | null;
  interviewAverages: InterviewSubRatings | null;
  starDistribution: Record<1 | 2 | 3 | 4 | 5, number>;
}

/**
 * Public-safe company review DTO.
 * Security invariant: NEVER contains raw `createdAt`, `updatedAt`, `userId`,
 * `authorVaultHash`, nullifier hashes, or exact submission timestamps.
 */
export interface PublicCompanyReviewItem {
  id: string;
  organizationId: string;
  proofTier: ReviewProofTier;
  reviewTrack: ReviewTrack;
  overallRating: number;
  isRecommended: boolean;
  workplaceRatings: WorkplaceSubRatings | null;
  interviewRatings: InterviewSubRatings | null;
  titlePlain: string;
  prosPlain: string;
  consPlain: string;
  displayPeriodLabel: string;
  helpfulCount: number;
  viewerHasVotedHelpful: boolean;
  employerReplyPlain: string | null;
  employerRepliedPeriodLabel: string | null;
}

export type ReviewEligibilityReason =
  | "UNAUTHENTICATED"
  | "PORTFOLIO_DEMO_LOCKED"
  | "CONFLICT_SELF_ORG"
  | "CONFLICT_COMPETITOR_HR"
  | "MODERATION_COOLDOWN"
  | "COOLING_OFF_72H"
  | "ALREADY_REVIEWED"
  | "COMMUNITY_GATES_UNMET";

export interface CommunityGateStatus {
  emailVerified: boolean;
  nonDisposableEmail: boolean;
  accountAgeMet: boolean;
  profileCompletenessMet: boolean;
  uniqueCvUploaded: boolean;
}

export type ReviewEligibilityResult =
  | {
      eligible: true;
      proofTier: ReviewProofTier;
      reviewTrack: ReviewTrack;
      /**
       * Internal ATS proof key used solely on the server to compute `proofNullifierHash`.
       * Strip before serializing to client components.
       */
      proofKey?: string | null;
    }
  | {
      eligible: false;
      reason: ReviewEligibilityReason;
      message: string;
      cooldownEndsAt?: string | null;
      communityGates?: CommunityGateStatus;
    };

export type PublicReviewEligibility =
  | {
      eligible: true;
      proofTier: ReviewProofTier;
      reviewTrack: ReviewTrack;
    }
  | {
      eligible: false;
      reason: ReviewEligibilityReason;
      message: string;
      cooldownEndsAt?: string | null;
      communityGates?: CommunityGateStatus;
    };

export interface MyUnburnedReviewItem {
  id: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  proofTier: ReviewProofTier;
  reviewTrack: ReviewTrack;
  status: ReviewStatus;
  overallRating: number;
  isRecommended: boolean;
  workplaceRatings: WorkplaceSubRatings | null;
  interviewRatings: InterviewSubRatings | null;
  titlePlain: string;
  prosPlain: string;
  consPlain: string;
  helpfulCount: number;
  employerReplyPlain: string | null;
  displayPeriodLabel: string | null;
  editableUntil: string | null;
  visibleAt: string | null;
  canEdit: boolean;
  canWithdraw: boolean;
  canRetract: boolean;
  isPubliclyVisible: boolean;
  moderationNotePlain: string | null;
}

export type ReviewModerationDecision = "allow" | "reject_inline" | "pending_moderation";

export type ReviewModerationCategory =
  | "clean"
  | "constructive_criticism"
  | "profanity_harassment"
  | "doxxing_pii"
  | "legal_allegation"
  | "coordinated_spam";

export interface ReviewModerationVerdict {
  decision: ReviewModerationDecision;
  category: ReviewModerationCategory;
  reasons: string[];
  riskFlags: string[];
  provider: "gemini" | "deterministic_fallback" | "rule_guard";
  modelName: string | null;
}

export interface AdminCompanyReviewItem {
  id: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  proofTier: ReviewProofTier;
  reviewTrack: ReviewTrack;
  status: ReviewStatus;
  overallRating: number;
  isRecommended: boolean;
  workplaceRatings: WorkplaceSubRatings | null;
  interviewRatings: InterviewSubRatings | null;
  titlePlain: string;
  prosPlain: string;
  consPlain: string;
  riskFlags: string[];
  moderationSummaryJson: Record<string, unknown> | null;
  moderationNotePlain: string | null;
  moderatedByName: string | null;
  moderatedAt: string | null;
  employerReplyPlain: string | null;
  employerRepliedAt: string | null;
  helpfulCount: number;
  hasAbuseEscrowToken: boolean;
  openReportsCount: number;
  visibleAt: string | null;
  createdAt: string;
}
