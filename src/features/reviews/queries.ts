import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { publicVisibleReviewWhere } from "@/db/queries/public-visible-review-where";
import {
  companyReviewHelpfulVotes,
  companyReviews,
  organizations,
  type CompanySize,
  type ReviewProofTier,
  type ReviewTrack,
} from "@/db/schema";
import {
  deriveAuthorVaultHash,
  deriveVoterNullifierHash,
  formatReviewDisplayPeriod,
} from "@/features/reviews/crypto";
import {
  evaluateReviewEligibility,
  stripInternalEligibilityFields,
} from "@/features/reviews/eligibility";
import {
  computeCompanyReviewSummary,
  createEmptyCompanyReviewSummary,
  type ReviewScoringInput,
} from "@/features/reviews/scoring";
import type {
  CompanyReviewSummary,
  InterviewSubRatings,
  MyUnburnedReviewItem,
  PublicCompanyReviewItem,
  PublicReviewEligibility,
  WorkplaceSubRatings,
} from "@/features/reviews/types";

const DEFAULT_REVIEWS_PAGE_SIZE = 10;
const MAX_REVIEWS_PAGE_SIZE = 30;

export type CompanyReviewSortOption = "newest" | "helpful" | "highest" | "lowest";

export interface GetCompanyReviewsPageDataParams {
  organizationId: string;
  companySize: CompanySize | string | null;
  viewerUserId?: string | null;
  track?: ReviewTrack | "all";
  verifiedOnly?: boolean;
  sort?: CompanyReviewSortOption;
  page?: number;
  pageSize?: number;
  now?: Date;
}

export interface CompanyReviewsPageData {
  summary: CompanyReviewSummary;
  items: PublicCompanyReviewItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  viewerEligibility: PublicReviewEligibility;
  viewerUnburnedReview: MyUnburnedReviewItem | null;
}

function extractWorkplaceRatings(row: {
  reviewTrack: ReviewTrack;
  ratingSalary: number | null;
  ratingTraining: number | null;
  ratingManagement: number | null;
  ratingCulture: number | null;
  ratingWorkspace: number | null;
}): WorkplaceSubRatings | null {
  if (
    row.reviewTrack !== "workplace" ||
    row.ratingSalary === null ||
    row.ratingTraining === null ||
    row.ratingManagement === null ||
    row.ratingCulture === null ||
    row.ratingWorkspace === null
  ) {
    return null;
  }

  return {
    salary: row.ratingSalary,
    training: row.ratingTraining,
    management: row.ratingManagement,
    culture: row.ratingCulture,
    workspace: row.ratingWorkspace,
  };
}

function extractInterviewRatings(row: {
  reviewTrack: ReviewTrack;
  ratingJdAccuracy: number | null;
  ratingInterviewerRespect: number | null;
  ratingProcessTransparency: number | null;
}): InterviewSubRatings | null {
  if (
    row.reviewTrack !== "interview" ||
    row.ratingJdAccuracy === null ||
    row.ratingInterviewerRespect === null ||
    row.ratingProcessTransparency === null
  ) {
    return null;
  }

  return {
    jdAccuracy: row.ratingJdAccuracy,
    interviewerRespect: row.ratingInterviewerRespect,
    processTransparency: row.ratingProcessTransparency,
  };
}

/**
 * Batch-computes `CompanyReviewSummary` for multiple organizations in a SINGLE SQL query
 * (zero N+1), strictly filtered through `publicVisibleReviewWhere(now)`.
 */
export async function getCompanyReviewsSummaryMap(
  orgIds: readonly string[],
  now: Date = new Date()
): Promise<Map<string, CompanyReviewSummary>> {
  const uniqueOrgIds = Array.from(new Set(orgIds.filter(Boolean)));
  const result = new Map<string, CompanyReviewSummary>();

  for (const orgId of uniqueOrgIds) {
    result.set(orgId, createEmptyCompanyReviewSummary(orgId));
  }

  if (uniqueOrgIds.length === 0) {
    return result;
  }

  const rows = await db
    .select({
      organizationId: companyReviews.organizationId,
      proofTier: companyReviews.proofTier,
      reviewTrack: companyReviews.reviewTrack,
      overallRating: companyReviews.overallRating,
      isRecommended: companyReviews.isRecommended,
      visibleAt: companyReviews.visibleAt,
      ratingSalary: companyReviews.ratingSalary,
      ratingTraining: companyReviews.ratingTraining,
      ratingManagement: companyReviews.ratingManagement,
      ratingCulture: companyReviews.ratingCulture,
      ratingWorkspace: companyReviews.ratingWorkspace,
      ratingJdAccuracy: companyReviews.ratingJdAccuracy,
      ratingInterviewerRespect: companyReviews.ratingInterviewerRespect,
      ratingProcessTransparency: companyReviews.ratingProcessTransparency,
    })
    .from(companyReviews)
    .innerJoin(organizations, eq(companyReviews.organizationId, organizations.id))
    .where(and(inArray(companyReviews.organizationId, uniqueOrgIds), publicVisibleReviewWhere(now)));

  const grouped = new Map<string, ReviewScoringInput[]>();
  for (const row of rows) {
    if (!row.visibleAt) {
      continue;
    }
    const list = grouped.get(row.organizationId) ?? [];
    list.push({
      proofTier: row.proofTier,
      reviewTrack: row.reviewTrack,
      overallRating: row.overallRating,
      isRecommended: row.isRecommended,
      visibleAt: row.visibleAt,
      ratingSalary: row.ratingSalary,
      ratingTraining: row.ratingTraining,
      ratingManagement: row.ratingManagement,
      ratingCulture: row.ratingCulture,
      ratingWorkspace: row.ratingWorkspace,
      ratingJdAccuracy: row.ratingJdAccuracy,
      ratingInterviewerRespect: row.ratingInterviewerRespect,
      ratingProcessTransparency: row.ratingProcessTransparency,
    });
    grouped.set(row.organizationId, list);
  }

  for (const [orgId, orgRows] of grouped.entries()) {
    result.set(orgId, computeCompanyReviewSummary(orgId, orgRows, now));
  }

  return result;
}

/**
 * Loads the full public company reviews section payload for `/companies/[slug]`.
 *
 * Security invariants:
 * - Strictly filters visible rows via `publicVisibleReviewWhere(now)`.
 * - NEVER returns raw `createdAt`, `updatedAt`, `visibleAt`, `userId`, `authorVaultHash`,
 *   or any nullifier hash in `PublicCompanyReviewItem` (only coarse `displayPeriodLabel`).
 */
export async function getCompanyReviewsPageData(
  params: GetCompanyReviewsPageDataParams
): Promise<CompanyReviewsPageData> {
  const now = params.now ?? new Date();
  const page =
    typeof params.page === "number" && Number.isFinite(params.page) && params.page >= 1
      ? Math.floor(params.page)
      : 1;
  const rawPageSize =
    typeof params.pageSize === "number" && Number.isFinite(params.pageSize)
      ? Math.floor(params.pageSize)
      : DEFAULT_REVIEWS_PAGE_SIZE;
  const pageSize = Math.min(MAX_REVIEWS_PAGE_SIZE, Math.max(1, rawPageSize));
  const track = params.track ?? "all";
  const verifiedOnly = Boolean(params.verifiedOnly);
  const sort: CompanyReviewSortOption = params.sort ?? "newest";

  const visibleRows = await db
    .select({
      id: companyReviews.id,
      organizationId: companyReviews.organizationId,
      proofTier: companyReviews.proofTier,
      reviewTrack: companyReviews.reviewTrack,
      overallRating: companyReviews.overallRating,
      isRecommended: companyReviews.isRecommended,
      ratingSalary: companyReviews.ratingSalary,
      ratingTraining: companyReviews.ratingTraining,
      ratingManagement: companyReviews.ratingManagement,
      ratingCulture: companyReviews.ratingCulture,
      ratingWorkspace: companyReviews.ratingWorkspace,
      ratingJdAccuracy: companyReviews.ratingJdAccuracy,
      ratingInterviewerRespect: companyReviews.ratingInterviewerRespect,
      ratingProcessTransparency: companyReviews.ratingProcessTransparency,
      titlePlain: companyReviews.titlePlain,
      prosPlain: companyReviews.prosPlain,
      consPlain: companyReviews.consPlain,
      helpfulCount: companyReviews.helpfulCount,
      employerReplyPlain: companyReviews.employerReplyPlain,
      employerRepliedAt: companyReviews.employerRepliedAt,
      visibleAt: companyReviews.visibleAt,
    })
    .from(companyReviews)
    .innerJoin(organizations, eq(companyReviews.organizationId, organizations.id))
    .where(and(eq(companyReviews.organizationId, params.organizationId), publicVisibleReviewWhere(now)));

  const scoringRows: ReviewScoringInput[] = [];
  for (const row of visibleRows) {
    if (!row.visibleAt) continue;
    scoringRows.push({
      proofTier: row.proofTier,
      reviewTrack: row.reviewTrack,
      overallRating: row.overallRating,
      isRecommended: row.isRecommended,
      visibleAt: row.visibleAt,
      ratingSalary: row.ratingSalary,
      ratingTraining: row.ratingTraining,
      ratingManagement: row.ratingManagement,
      ratingCulture: row.ratingCulture,
      ratingWorkspace: row.ratingWorkspace,
      ratingJdAccuracy: row.ratingJdAccuracy,
      ratingInterviewerRespect: row.ratingInterviewerRespect,
      ratingProcessTransparency: row.ratingProcessTransparency,
    });
  }

  const summary = computeCompanyReviewSummary(params.organizationId, scoringRows, now);
  const totalVisibleCount = visibleRows.length;

  const filtered = visibleRows.filter((row) => {
    if (!row.visibleAt) return false;
    if (track !== "all" && row.reviewTrack !== track) return false;
    if (verifiedOnly && row.proofTier === "community_declared") return false;
    return true;
  });

  filtered.sort((a, b) => {
    const visibleA = a.visibleAt?.getTime() ?? 0;
    const visibleB = b.visibleAt?.getTime() ?? 0;
    if (sort === "helpful") {
      if (b.helpfulCount !== a.helpfulCount) return b.helpfulCount - a.helpfulCount;
      if (visibleB !== visibleA) return visibleB - visibleA;
      return b.id.localeCompare(a.id);
    }
    if (sort === "highest") {
      if (b.overallRating !== a.overallRating) return b.overallRating - a.overallRating;
      if (b.helpfulCount !== a.helpfulCount) return b.helpfulCount - a.helpfulCount;
      return visibleB - visibleA;
    }
    if (sort === "lowest") {
      if (a.overallRating !== b.overallRating) return a.overallRating - b.overallRating;
      if (b.helpfulCount !== a.helpfulCount) return b.helpfulCount - a.helpfulCount;
      return visibleB - visibleA;
    }
    // Default "newest": strictly sorts by quantized `visibleAt`, never raw `createdAt`
    if (visibleB !== visibleA) return visibleB - visibleA;
    if (b.helpfulCount !== a.helpfulCount) return b.helpfulCount - a.helpfulCount;
    return b.id.localeCompare(a.id);
  });

  const total = filtered.length;
  const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
  const offset = (page - 1) * pageSize;
  const pageRows = filtered.slice(offset, offset + pageSize);

  const votedReviewIds = new Set<string>();
  if (params.viewerUserId && pageRows.length > 0) {
    const pageReviewIds = pageRows.map((row) => row.id);
    const voterHashes = pageRows.map((row) =>
      deriveVoterNullifierHash(row.id, params.viewerUserId!)
    );

    const voteRows = await db
      .select({ reviewId: companyReviewHelpfulVotes.reviewId })
      .from(companyReviewHelpfulVotes)
      .where(
        and(
          inArray(companyReviewHelpfulVotes.reviewId, pageReviewIds),
          inArray(companyReviewHelpfulVotes.voterNullifierHash, voterHashes)
        )
      );

    for (const vote of voteRows) {
      votedReviewIds.add(vote.reviewId);
    }
  }

  const items: PublicCompanyReviewItem[] = pageRows.map((row) => ({
    id: row.id,
    organizationId: row.organizationId,
    proofTier: row.proofTier,
    reviewTrack: row.reviewTrack,
    overallRating: row.overallRating,
    isRecommended: row.isRecommended,
    workplaceRatings: extractWorkplaceRatings(row),
    interviewRatings: extractInterviewRatings(row),
    titlePlain: row.titlePlain,
    prosPlain: row.prosPlain,
    consPlain: row.consPlain,
    displayPeriodLabel: formatReviewDisplayPeriod(
      row.visibleAt!,
      params.companySize,
      totalVisibleCount
    ),
    helpfulCount: row.helpfulCount,
    viewerHasVotedHelpful: votedReviewIds.has(row.id),
    employerReplyPlain: row.employerReplyPlain,
    employerRepliedPeriodLabel: row.employerRepliedAt
      ? formatReviewDisplayPeriod(
          row.employerRepliedAt,
          params.companySize,
          totalVisibleCount
        )
      : null,
  }));

  const [rawEligibility, viewerUnburnedList] = await Promise.all([
    evaluateReviewEligibility({
      userId: params.viewerUserId ?? null,
      organizationId: params.organizationId,
      now,
    }),
    params.viewerUserId
      ? listMyUnburnedReviews(params.viewerUserId, now, params.organizationId)
      : Promise.resolve([]),
  ]);

  return {
    summary,
    items,
    total,
    page,
    pageSize,
    totalPages,
    viewerEligibility: stripInternalEligibilityFields(rawEligibility),
    viewerUnburnedReview: viewerUnburnedList[0] ?? null,
  };
}

/**
 * Lists the authenticated candidate's non-withdrawn, non-burned reviews via Blind Vault hash.
 * Reviews whose receipt was burned (`author_vault_hash IS NULL`) cannot be looked up.
 */
export async function listMyUnburnedReviews(
  userId: string,
  now: Date = new Date(),
  organizationIdFilter?: string
): Promise<MyUnburnedReviewItem[]> {
  const vaultHash = deriveAuthorVaultHash(userId);

  const conditions = [
    eq(companyReviews.authorVaultHash, vaultHash),
    ne(companyReviews.status, "withdrawn"),
  ];
  if (organizationIdFilter) {
    conditions.push(eq(companyReviews.organizationId, organizationIdFilter));
  }

  const rows = await db
    .select({
      id: companyReviews.id,
      organizationId: companyReviews.organizationId,
      organizationName: organizations.name,
      organizationSlug: organizations.slug,
      companySize: organizations.companySize,
      proofTier: companyReviews.proofTier,
      reviewTrack: companyReviews.reviewTrack,
      status: companyReviews.status,
      overallRating: companyReviews.overallRating,
      isRecommended: companyReviews.isRecommended,
      ratingSalary: companyReviews.ratingSalary,
      ratingTraining: companyReviews.ratingTraining,
      ratingManagement: companyReviews.ratingManagement,
      ratingCulture: companyReviews.ratingCulture,
      ratingWorkspace: companyReviews.ratingWorkspace,
      ratingJdAccuracy: companyReviews.ratingJdAccuracy,
      ratingInterviewerRespect: companyReviews.ratingInterviewerRespect,
      ratingProcessTransparency: companyReviews.ratingProcessTransparency,
      titlePlain: companyReviews.titlePlain,
      prosPlain: companyReviews.prosPlain,
      consPlain: companyReviews.consPlain,
      helpfulCount: companyReviews.helpfulCount,
      employerReplyPlain: companyReviews.employerReplyPlain,
      editableUntil: companyReviews.editableUntil,
      visibleAt: companyReviews.visibleAt,
      moderationNotePlain: companyReviews.moderationNotePlain,
    })
    .from(companyReviews)
    .innerJoin(organizations, eq(companyReviews.organizationId, organizations.id))
    .where(and(...conditions))
    .orderBy(desc(companyReviews.updatedAt), desc(companyReviews.id));

  if (rows.length === 0) {
    return [];
  }

  const orgIds = Array.from(new Set(rows.map((row) => row.organizationId)));
  const visibleCountRows = await db
    .select({
      organizationId: companyReviews.organizationId,
      cnt: sql<number>`count(*)::int`,
    })
    .from(companyReviews)
    .innerJoin(organizations, eq(companyReviews.organizationId, organizations.id))
    .where(and(inArray(companyReviews.organizationId, orgIds), publicVisibleReviewWhere(now)))
    .groupBy(companyReviews.organizationId);

  const visibleCountByOrg = new Map<string, number>(
    visibleCountRows.map((row) => [row.organizationId, row.cnt])
  );

  return rows.map((row) => {
    const inGraceWindow =
      row.editableUntil !== null &&
      now.getTime() < row.editableUntil.getTime() &&
      (row.status === "published" || row.status === "pending_moderation");

    const isPubliclyVisible =
      row.status === "published" &&
      row.visibleAt !== null &&
      row.visibleAt.getTime() <= now.getTime();

    const canRetract =
      !inGraceWindow &&
      (row.status === "published" ||
        row.status === "pending_moderation" ||
        row.status === "hidden");

    const orgVisibleCount = visibleCountByOrg.get(row.organizationId) ?? 0;

    return {
      id: row.id,
      organizationId: row.organizationId,
      organizationName: row.organizationName,
      organizationSlug: row.organizationSlug,
      proofTier: row.proofTier as ReviewProofTier,
      reviewTrack: row.reviewTrack,
      status: row.status,
      overallRating: row.overallRating,
      isRecommended: row.isRecommended,
      workplaceRatings: extractWorkplaceRatings(row),
      interviewRatings: extractInterviewRatings(row),
      titlePlain: row.titlePlain,
      prosPlain: row.prosPlain,
      consPlain: row.consPlain,
      helpfulCount: row.helpfulCount,
      employerReplyPlain: row.employerReplyPlain,
      displayPeriodLabel: row.visibleAt
        ? formatReviewDisplayPeriod(row.visibleAt, row.companySize, orgVisibleCount)
        : null,
      editableUntil: row.editableUntil?.toISOString() ?? null,
      visibleAt: row.visibleAt?.toISOString() ?? null,
      canEdit: inGraceWindow,
      canWithdraw: inGraceWindow,
      canRetract,
      isPubliclyVisible,
      moderationNotePlain: row.moderationNotePlain,
    };
  });
}
