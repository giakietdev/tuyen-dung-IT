import { and, asc, desc, eq, inArray, ne, sql, type SQL } from "drizzle-orm";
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
import { MAX_PUBLIC_REVIEWS_PAGE } from "@/lib/constants";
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
  precomputedSummary?: CompanyReviewSummary;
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

function buildReviewListOrderBy(sort: CompanyReviewSortOption): SQL[] {
  if (sort === "helpful") {
    return [
      desc(companyReviews.helpfulCount),
      desc(companyReviews.visibleAt),
      desc(companyReviews.id),
    ];
  }
  if (sort === "highest") {
    return [
      desc(companyReviews.overallRating),
      desc(companyReviews.visibleAt),
      desc(companyReviews.helpfulCount),
      desc(companyReviews.id),
    ];
  }
  if (sort === "lowest") {
    return [
      asc(companyReviews.overallRating),
      desc(companyReviews.visibleAt),
      desc(companyReviews.helpfulCount),
      desc(companyReviews.id),
    ];
  }
  // Default "newest": strictly sorts by quantized `visibleAt`, never raw `createdAt`
  return [
    desc(companyReviews.visibleAt),
    desc(companyReviews.helpfulCount),
    desc(companyReviews.id),
  ];
}

/**
 * Loads the full public company reviews section payload for `/companies/[slug]`.
 *
 * Security & scalability invariants:
 * - Strictly filters visible rows via `publicVisibleReviewWhere(now)`.
 * - Executes filtering, sorting, `COUNT(*)`, `LIMIT`, and `OFFSET` in PostgreSQL (P2-07).
 * - Evaluates viewer eligibility in `passive_ui` mode so burned receipts never leak (P0-01).
 * - NEVER returns raw `createdAt`, `updatedAt`, `visibleAt`, `userId`, `authorVaultHash`,
 *   or any nullifier hash in `PublicCompanyReviewItem` (only coarse `displayPeriodLabel`).
 */
export async function getCompanyReviewsPageData(
  params: GetCompanyReviewsPageDataParams
): Promise<CompanyReviewsPageData> {
  const now = params.now ?? new Date();
  const page =
    typeof params.page === "number" && Number.isFinite(params.page) && params.page >= 1
      ? Math.min(MAX_PUBLIC_REVIEWS_PAGE, Math.floor(params.page))
      : 1;
  const rawPageSize =
    typeof params.pageSize === "number" && Number.isFinite(params.pageSize)
      ? Math.floor(params.pageSize)
      : DEFAULT_REVIEWS_PAGE_SIZE;
  const pageSize = Math.min(MAX_REVIEWS_PAGE_SIZE, Math.max(1, rawPageSize));
  const track = params.track ?? "all";
  const verifiedOnly = Boolean(params.verifiedOnly);
  const sort: CompanyReviewSortOption = params.sort ?? "newest";
  const offset = (page - 1) * pageSize;

  const listConditions: SQL[] = [
    eq(companyReviews.organizationId, params.organizationId),
    publicVisibleReviewWhere(now),
  ];
  if (track !== "all") {
    listConditions.push(eq(companyReviews.reviewTrack, track));
  }
  if (verifiedOnly) {
    listConditions.push(ne(companyReviews.proofTier, "community_declared"));
  }
  const listWhere = and(...listConditions);
  const orderByClauses = buildReviewListOrderBy(sort);

  const [summary, [countRow], pageRows, rawEligibility, viewerUnburnedList] = await Promise.all([
    params.precomputedSummary
      ? Promise.resolve(params.precomputedSummary)
      : getCompanyReviewsSummaryMap([params.organizationId], now).then(
          (map) =>
            map.get(params.organizationId) ??
            createEmptyCompanyReviewSummary(params.organizationId)
        ),
    db
      .select({ cnt: sql<number>`count(*)::int` })
      .from(companyReviews)
      .innerJoin(organizations, eq(companyReviews.organizationId, organizations.id))
      .where(listWhere),
    db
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
      .where(listWhere)
      .orderBy(...orderByClauses)
      .limit(pageSize)
      .offset(offset),
    evaluateReviewEligibility({
      userId: params.viewerUserId ?? null,
      organizationId: params.organizationId,
      mode: "passive_ui",
      now,
    }),
    params.viewerUserId
      ? listMyUnburnedReviews(params.viewerUserId, now, params.organizationId)
      : Promise.resolve([]),
  ]);

  const totalVisibleCount = summary.totalCount;
  const total = countRow?.cnt ?? 0;
  const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);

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
