import { describe, expect, it } from "vitest";
import {
  canonicalizeEmailForNullifier,
  computeQuantizedVisibleAt,
  deriveAuthorVaultHash,
  deriveModerationTokenHash,
  deriveOrgScopedNullifier,
  deriveVoterNullifierHash,
  floorToUtcDay,
  floorToUtcHour,
  formatReviewDisplayPeriod,
} from "@/features/reviews/crypto";
import {
  computeCompanyReviewSummary,
  computeReviewTimeDecay,
  type ReviewScoringInput,
} from "@/features/reviews/scoring";
import { buildOrganizationJsonLd } from "@/features/seo/json-ld";

const TEST_PEPPER = "unit-test-review-pepper-at-least-32-chars-long-9999";
const ORG_A = "11111111-1111-4111-8111-111111111111";
const ORG_B = "22222222-2222-4222-8222-222222222222";
const USER_1 = "33333333-3333-4333-8333-333333333333";
const REVIEW_1 = "44444444-4444-4444-8444-444444444444";

describe("Reviews Crypto — HKDF Domain Separation, Email Canonicalization & Time Fuzzing", () => {
  it("canonicalizes Gmail dots, +tags, and googlemail.com while preserving corporate dots", () => {
    expect(canonicalizeEmailForNullifier("  An.Nguyen+spam123@Gmail.com ")).toBe(
      "annguyen@gmail.com"
    );
    expect(canonicalizeEmailForNullifier("a.n.nguyen+work@googlemail.com")).toBe(
      "annguyen@gmail.com"
    );
    expect(canonicalizeEmailForNullifier("an.nguyen@company.vn")).toBe("an.nguyen@company.vn");
    expect(canonicalizeEmailForNullifier("An.Nguyen+tag@outlook.com")).toBe(
      "an.nguyen+tag@outlook.com"
    );
  });

  it("enforces cryptographic domain separation across orgs, scopes, vault, strike token & votes", () => {
    const userNullifierA = deriveOrgScopedNullifier("user", ORG_A, USER_1, TEST_PEPPER);
    const userNullifierB = deriveOrgScopedNullifier("user", ORG_B, USER_1, TEST_PEPPER);
    const emailNullifierA = deriveOrgScopedNullifier(
      "email",
      ORG_A,
      "k.dev+alias@googlemail.com",
      TEST_PEPPER
    );
    const emailNullifierACanon = deriveOrgScopedNullifier(
      "email",
      ORG_A,
      "kdev@gmail.com",
      TEST_PEPPER
    );
    const proofNullifierA = deriveOrgScopedNullifier("proof", ORG_A, USER_1, TEST_PEPPER);
    const vaultHash = deriveAuthorVaultHash(USER_1, TEST_PEPPER);
    const modTokenHash = deriveModerationTokenHash(USER_1, TEST_PEPPER);
    const voterHash = deriveVoterNullifierHash(REVIEW_1, USER_1, TEST_PEPPER);

    expect(userNullifierA).toHaveLength(64);
    expect(userNullifierA).not.toBe(userNullifierB);
    expect(userNullifierA).not.toBe(proofNullifierA);
    expect(userNullifierA).not.toBe(vaultHash);
    expect(vaultHash).not.toBe(modTokenHash);
    expect(vaultHash).not.toBe(voterHash);
    expect(emailNullifierA).toBe(emailNullifierACanon);
  });

  it("floors timestamps to UTC day/hour and quantizes visibleAt to 02:00 UTC (+2..5 days)", () => {
    const now = new Date("2026-06-10T14:37:42.519Z");

    expect(floorToUtcDay(now).toISOString()).toBe("2026-06-10T00:00:00.000Z");
    expect(floorToUtcHour(now).toISOString()).toBe("2026-06-10T14:00:00.000Z");

    const editableUntil = floorToUtcHour(new Date(now.getTime() + 24 * 3_600_000));
    for (let d = 2; d <= 5; d += 1) {
      const visibleAt = computeQuantizedVisibleAt(now, d);
      expect(visibleAt.getUTCHours()).toBe(2);
      expect(visibleAt.getUTCMinutes()).toBe(0);
      expect(visibleAt.getUTCSeconds()).toBe(0);
      expect(visibleAt.getUTCMilliseconds()).toBe(0);
      // Always strictly > editableUntil by at least 24h
      expect(visibleAt.getTime() - editableUntil.getTime()).toBeGreaterThanOrEqual(24 * 3_600_000);
    }

    // Randomized check across 30 runs
    for (let i = 0; i < 30; i += 1) {
      const vis = computeQuantizedVisibleAt(now);
      expect(vis.getUTCHours()).toBe(2);
      expect(vis.getTime()).toBeGreaterThan(now.getTime() + 2 * 86_400_000);
      expect(vis.getTime()).toBeLessThanOrEqual(now.getTime() + 6 * 86_400_000);
    }
  });

  it("formats coarse Vietnamese period labels based on companySize and visibleCount k-anonymity", () => {
    const date = new Date("2026-08-15T02:00:00.000Z");

    // Small company (1_49) ALWAYS uses Quarter regardless of review count
    expect(formatReviewDisplayPeriod(date, "1_49", 50)).toBe("Quý 3/2026");

    // Fewer than 10 visible reviews ALWAYS uses Quarter
    expect(formatReviewDisplayPeriod(date, "150_499", 9)).toBe("Quý 3/2026");

    // Larger company with >= 10 visible reviews uses Month
    expect(formatReviewDisplayPeriod(date, "150_499", 10)).toBe("Tháng 8/2026");
    expect(formatReviewDisplayPeriod(date, "1000_plus", 25)).toBe("Tháng 8/2026");
  });
});

describe("Reviews Scoring Engine — Bayesian + Log-Damped Anti-Manipulation & Dual-State", () => {
  const now = new Date("2026-06-01T00:00:00.000Z");

  function makeWorkplaceReview(
    proofTier: "verified_employee" | "community_declared",
    rating: number,
    monthsAgo = 1,
    isRecommended = rating >= 4
  ): ReviewScoringInput {
    return {
      proofTier,
      reviewTrack: "workplace",
      overallRating: rating,
      isRecommended,
      visibleAt: new Date(now.getTime() - monthsAgo * 30.4375 * 86_400_000),
      ratingSalary: rating,
      ratingTraining: rating,
      ratingManagement: rating,
      ratingCulture: rating,
      ratingWorkspace: rating,
    };
  }

  function makeInterviewReview(
    rating: number,
    monthsAgo = 1,
    isRecommended = rating >= 4
  ): ReviewScoringInput {
    return {
      proofTier: "verified_interviewee",
      reviewTrack: "interview",
      overallRating: rating,
      isRecommended,
      visibleAt: new Date(now.getTime() - monthsAgo * 30.4375 * 86_400_000),
      ratingJdAccuracy: rating,
      ratingInterviewerRespect: Math.min(5, rating + 1),
      ratingProcessTransparency: Math.max(1, rating - 1),
    };
  }

  it("returns insufficient state (< 3 verified and < 5 total) with null bayesianScore & recommendRate", () => {
    const summary = computeCompanyReviewSummary(
      ORG_A,
      [
        makeWorkplaceReview("verified_employee", 5),
        makeInterviewReview(4),
        makeWorkplaceReview("community_declared", 5),
        makeWorkplaceReview("community_declared", 4),
      ],
      now
    );

    expect(summary.displayState).toBe("insufficient");
    expect(summary.bayesianScore).toBeNull();
    expect(summary.recommendRate).toBeNull();
    expect(summary.verifiedCount).toBe(2);
    expect(summary.communityCount).toBe(2);
    expect(summary.totalCount).toBe(4);
  });

  it("returns community_reference state when < 3 verified and >= 5 total", () => {
    const summary = computeCompanyReviewSummary(
      ORG_A,
      [
        makeWorkplaceReview("community_declared", 2),
        makeWorkplaceReview("community_declared", 2),
        makeWorkplaceReview("community_declared", 1),
        makeWorkplaceReview("community_declared", 2),
        makeWorkplaceReview("community_declared", 1),
      ],
      now
    );

    expect(summary.displayState).toBe("community_reference");
    expect(summary.verifiedCount).toBe(0);
    expect(summary.communityCount).toBe(5);
    expect(summary.bayesianScore).not.toBeNull();
    // Heavily damped toward Bayesian prior m=3.8 rather than crashing to 1.6
    expect(summary.bayesianScore!).toBeGreaterThan(3.0);
    expect(summary.bayesianScore!).toBeLessThan(3.8);
    expect(summary.recommendRate).toBe(0);
  });

  it("resists 50 coordinated 1-star community sockpuppets against 5 verified 5-star reviews via log-damping", () => {
    const reviews: ReviewScoringInput[] = [
      ...Array.from({ length: 5 }, () => makeWorkplaceReview("verified_employee", 5, 2, true)),
      ...Array.from({ length: 50 }, () => makeWorkplaceReview("community_declared", 1, 1, false)),
    ];

    const summary = computeCompanyReviewSummary(ORG_A, reviews, now);

    // Exact math check:
    // W_ver = 5 * 1.0 = 5.0, R_ver = 25.0
    // W_comm = 50 * 0.35 = 17.5 -> W_comm_tilde = 2.5 * ln(1 + 17.5 / 2.5) = 2.5 * ln(8) = 5.1986
    // S = (5.0 * 3.8 + 25.0 + 5.1986 * 1.0) / (5.0 + 5.0 + 5.1986) = 49.1986 / 15.1986 = 3.237 -> 3.2
    expect(summary.displayState).toBe("official");
    expect(summary.verifiedEmployeeCount).toBe(5);
    expect(summary.communityCount).toBe(50);
    expect(summary.bayesianScore).toBe(3.2);
  });

  it("applies 0.6x time decay strictly after 24 months and computes per-track sub-rating averages", () => {
    expect(
      computeReviewTimeDecay(new Date(now.getTime() - 23 * 30.4375 * 86_400_000), now)
    ).toBe(1.0);
    expect(
      computeReviewTimeDecay(new Date(now.getTime() - 25 * 30.4375 * 86_400_000), now)
    ).toBe(0.6);

    const freshSummary = computeCompanyReviewSummary(
      ORG_A,
      [
        makeWorkplaceReview("verified_employee", 5, 2, true),
        makeWorkplaceReview("verified_employee", 5, 3, true),
        makeInterviewReview(4, 1, true),
      ],
      now
    );

    const agedSummary = computeCompanyReviewSummary(
      ORG_A,
      [
        makeWorkplaceReview("verified_employee", 5, 30, true),
        makeWorkplaceReview("verified_employee", 5, 32, true),
        makeInterviewReview(4, 28, true),
      ],
      now
    );

    expect(freshSummary.displayState).toBe("official");
    expect(agedSummary.displayState).toBe("official");
    // Aged 5-star reviews pull less strongly above the 3.8 prior than fresh 5-star reviews
    expect(freshSummary.bayesianScore!).toBeGreaterThan(agedSummary.bayesianScore!);
    expect(freshSummary.workplaceAverages).toEqual({
      salary: 5,
      training: 5,
      management: 5,
      culture: 5,
      workspace: 5,
    });
    expect(freshSummary.interviewAverages).toEqual({
      jdAccuracy: 4,
      interviewerRespect: 5,
      processTransparency: 3,
    });
    expect(freshSummary.recommendRate).toBe(100);
  });
});

describe("SEO JSON-LD — buildOrganizationJsonLd AggregateRating Gates", () => {
  const officialSummary = computeCompanyReviewSummary(
    ORG_A,
    [
      {
        proofTier: "verified_employee",
        reviewTrack: "workplace",
        overallRating: 5,
        isRecommended: true,
        visibleAt: new Date("2026-05-01T02:00:00Z"),
        ratingSalary: 5,
        ratingTraining: 5,
        ratingManagement: 5,
        ratingCulture: 5,
        ratingWorkspace: 5,
      },
      {
        proofTier: "verified_employee",
        reviewTrack: "workplace",
        overallRating: 4,
        isRecommended: true,
        visibleAt: new Date("2026-05-02T02:00:00Z"),
        ratingSalary: 4,
        ratingTraining: 4,
        ratingManagement: 4,
        ratingCulture: 4,
        ratingWorkspace: 4,
      },
      {
        proofTier: "verified_interviewee",
        reviewTrack: "interview",
        overallRating: 4,
        isRecommended: true,
        visibleAt: new Date("2026-05-03T02:00:00Z"),
        ratingJdAccuracy: 4,
        ratingInterviewerRespect: 5,
        ratingProcessTransparency: 4,
      },
    ],
    new Date("2026-06-01T00:00:00Z")
  );

  const communityRefSummary = computeCompanyReviewSummary(
    ORG_A,
    Array.from({ length: 5 }, (_, idx) => ({
      proofTier: "community_declared" as const,
      reviewTrack: "workplace" as const,
      overallRating: 4,
      isRecommended: true,
      visibleAt: new Date(`2026-05-0${idx + 1}T02:00:00Z`),
      ratingSalary: 4,
      ratingTraining: 4,
      ratingManagement: 4,
      ratingCulture: 4,
      ratingWorkspace: 4,
    })),
    new Date("2026-06-01T00:00:00Z")
  );

  it("emits aggregateRating ONLY when displayState === official and org is NOT showcase/demo", () => {
    const realCompanyLd = buildOrganizationJsonLd(
      {
        name: "Acme Tech Vietnam",
        slug: "acme-tech-vietnam",
        websiteUrl: "https://acme.vn",
        logoUrl: "/logos/acme.png",
        citySlug: "ho-chi-minh",
        address: "Quận 1, TP.HCM",
      },
      officialSummary,
      "https://vnitjobs.me"
    );

    expect(realCompanyLd["@type"]).toBe("Organization");
    expect(realCompanyLd.aggregateRating).toEqual({
      "@type": "AggregateRating",
      ratingValue: officialSummary.bayesianScore,
      bestRating: 5,
      worstRating: 1,
      ratingCount: 3,
    });

    // community_reference MUST NOT emit aggregateRating
    const communityOnlyLd = buildOrganizationJsonLd(
      {
        name: "Acme Tech Vietnam",
        slug: "acme-tech-vietnam",
        websiteUrl: "https://acme.vn",
        logoUrl: null,
        citySlug: "ho-chi-minh",
        address: null,
      },
      communityRefSummary,
      "https://vnitjobs.me"
    );
    expect(communityOnlyLd.aggregateRating).toBeUndefined();

    // Portfolio demo & legacy showcase orgs MUST NEVER emit aggregateRating
    const portfolioDemoLd = buildOrganizationJsonLd(
      {
        name: "VNG Corporation",
        slug: "vng-corporation",
        websiteUrl: "https://vng.com.vn",
        logoUrl: null,
        citySlug: "ho-chi-minh",
        address: null,
      },
      officialSummary,
      "https://vnitjobs.me"
    );
    expect(portfolioDemoLd.aggregateRating).toBeUndefined();

    const legacyShowcaseLd = buildOrganizationJsonLd(
      {
        name: "TechViet Labs",
        slug: "techviet-labs",
        websiteUrl: null,
        logoUrl: null,
        citySlug: "ha-noi",
        address: null,
      },
      officialSummary,
      "https://vnitjobs.me"
    );
    expect(legacyShowcaseLd.aggregateRating).toBeUndefined();
  });
});
