import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const mockSignInSocial = vi.fn();
const mockLinkSocial = vi.fn();
const mockUpsertProfile = vi.fn();
const mockGeneratePdf = vi.fn();
const mockPreviewGithubSync = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
    replace: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/auth-client", () => ({
  authClient: {
    signIn: {
      email: vi.fn(),
      social: (...args: unknown[]) => mockSignInSocial(...args),
    },
    signUp: {
      email: vi.fn(),
    },
    linkSocial: (...args: unknown[]) => mockLinkSocial(...args),
  },
}));

vi.mock("@/features/candidate/profile/actions", () => ({
  upsertCandidateProfileAction: (...args: unknown[]) => mockUpsertProfile(...args),
  generateProfileCvAction: (...args: unknown[]) => mockGeneratePdf(...args),
  previewGithubProfileSyncAction: (...args: unknown[]) => mockPreviewGithubSync(...args),
}));

import { buildAuthAccountLinkingConfig, buildSocialProviders } from "@/lib/auth";
import { GITHUB_SYNC_TIMEOUT_MS } from "@/lib/constants";
import { getServerEnv } from "@/lib/env";
import { translateAuthError } from "@/features/auth/error-messages";
import { SignInForm } from "@/features/auth/components/sign-in-form";
import { SignUpForm } from "@/features/auth/components/sign-up-form";
import { CandidateProfileForm } from "@/features/candidate/profile/components/candidate-profile-form";
import { mergeGithubSelectionIntoProfileState } from "@/features/candidate/profile/components/github-sync-dialog";
import {
  fetchGithubProfileDraftForCandidate,
  GithubSyncServiceError,
  mapGithubDataToProfileDraft,
  parseGithubUsername,
  resetGithubSyncCacheForTests,
  type GithubCatalogSkill,
  type GithubProfileSyncDraft,
  type GithubRepoPayload,
} from "@/features/candidate/profile/github-sync";
import type { CandidateProfileView } from "@/features/candidate/profile/service";

const EMOJI_REGEX = /\p{Extended_Pictographic}/u;

const VALID_BASE_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: "production",
  APP_URL: "https://vnitjobs.me",
  BETTER_AUTH_URL: "https://vnitjobs.me",
  BETTER_AUTH_SECRET: "prod-super-strong-unique-secret-at-least-32-chars",
  REVIEW_PEPPER_SECRET: "prod-distinct-review-pepper-secret-at-least-32-chars",
  DATABASE_URL:
    "postgresql://postgres:secret@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres",
  DATABASE_DIRECT_URL: "postgresql://postgres:secret@db.example.supabase.co:5432/postgres",
};

const SAMPLE_CATALOG: readonly GithubCatalogSkill[] = [
  { name: "TypeScript", canonicalSlug: "typescript", category: "language", aliases: ["ts"] },
  { name: "JavaScript", canonicalSlug: "javascript", category: "language", aliases: ["js"] },
  { name: "Go", canonicalSlug: "go", category: "language", aliases: ["golang"] },
  { name: "Rust", canonicalSlug: "rust", category: "language", aliases: ["rust-lang"] },
  { name: "C#", canonicalSlug: "csharp", category: "language", aliases: ["c#", "c-sharp"] },
  { name: "C++", canonicalSlug: "cpp", category: "language", aliases: ["c++", "cplusplus"] },
  { name: "Next.js", canonicalSlug: "nextjs", category: "framework", aliases: ["next.js", "next"] },
  { name: "React", canonicalSlug: "react", category: "framework", aliases: ["reactjs"] },
  { name: "PostgreSQL", canonicalSlug: "postgresql", category: "database", aliases: ["postgres"] },
  { name: "Docker", canonicalSlug: "docker", category: "cloud_devops", aliases: ["dockerfile"] },
  { name: "Kubernetes", canonicalSlug: "kubernetes", category: "cloud_devops", aliases: ["k8s"] },
  { name: "Terraform", canonicalSlug: "terraform", category: "cloud_devops", aliases: ["iac"] },
  { name: "Flutter", canonicalSlug: "flutter", category: "mobile", aliases: ["dart"] },
];

function makeJsonResponse(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
  });
}

function buildProfileView(
  overrides?: Partial<CandidateProfileView["profile"]>
): CandidateProfileView {
  return {
    user: {
      id: "11111111-1111-4111-8111-111111111111",
      name: "Gia Kiệt",
      email: "kiet@example.com",
      phone: "0901234567",
      avatarUrl: null,
      emailVerified: true,
    },
    profile: {
      userId: "11111111-1111-4111-8111-111111111111",
      headline: "Fullstack Engineer",
      level: "middle",
      yearsOfExperience: 3,
      bio: null,
      githubUrl: null,
      linkedinUrl: null,
      portfolioUrl: null,
      openToWork: false,
      expectedSalaryVndGross: 35_000_000,
      preferredCitySlug: "ho-chi-minh",
      preferredWorkingForm: "hybrid",
      noticePeriod: null,
      skills: [{ slug: "typescript", name: "TypeScript", years: 3 }],
      workExperience: [],
      projects: [
        {
          name: "Existing Internal Tool",
          role: "Author",
          techStack: "TypeScript",
          summary: "Existing project must never be deleted.",
          url: "https://github.com/giakietdev/existing-internal-tool",
        },
      ],
      education: [],
      certificates: [],
      languages: [],
      profileCompletenessScore: 60,
      updatedAt: null,
      ...overrides,
    },
    cvCount: 1,
    completeness: {
      score: 60,
      highTierUnlocked: true,
      checklist: [],
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  resetGithubSyncCacheForTests();
});

afterEach(() => {
  cleanup();
});

describe("PM-012 env sanitization for GitHub OAuth", () => {
  it("strips UTF-8 BOM, CRLF, and whitespace from GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET", () => {
    const env = getServerEnv({
      ...VALID_BASE_ENV,
      GITHUB_CLIENT_ID: "\uFEFF  Iv23liFakeGithubClientId  \r\n",
      GITHUB_CLIENT_SECRET: "\uFEFFgh_secret_value_12345\n",
    });

    expect(env.GITHUB_CLIENT_ID).toBe("Iv23liFakeGithubClientId");
    expect(env.GITHUB_CLIENT_SECRET).toBe("gh_secret_value_12345");

    const blankEnv = getServerEnv({
      ...VALID_BASE_ENV,
      GITHUB_CLIENT_ID: "\uFEFF  \r\n",
      GITHUB_CLIENT_SECRET: "   ",
    });
    expect(blankEnv.GITHUB_CLIENT_ID).toBeUndefined();
    expect(blankEnv.GITHUB_CLIENT_SECRET).toBeUndefined();
  });
});

describe("PM-003 OAuth Pre-Hijacking guard & dynamic socialProviders", () => {
  it("enforces strict PM-003 accountLinking config (trustedProviders=[], requireLocalEmailVerified=true, allowDifferentEmails=false)", () => {
    const config = buildAuthAccountLinkingConfig();
    expect(config).toEqual({
      enabled: true,
      trustedProviders: [],
      requireLocalEmailVerified: true,
      allowDifferentEmails: false,
    });
    expect(config.trustedProviders).toHaveLength(0);
    expect(config.requireLocalEmailVerified).toBe(true);
    expect(config.allowDifferentEmails).toBe(false);
  });

  it("builds dynamic socialProviders for neither, Google-only, GitHub-only, and both", () => {
    expect(
      buildSocialProviders({
        GOOGLE_CLIENT_ID: undefined,
        GOOGLE_CLIENT_SECRET: undefined,
        GITHUB_CLIENT_ID: undefined,
        GITHUB_CLIENT_SECRET: undefined,
      })
    ).toBeUndefined();

    // Partial credentials must not enable a provider
    expect(
      buildSocialProviders({
        GOOGLE_CLIENT_ID: "only-id",
        GOOGLE_CLIENT_SECRET: undefined,
        GITHUB_CLIENT_ID: "only-gh-id",
        GITHUB_CLIENT_SECRET: undefined,
      })
    ).toBeUndefined();

    const googleOnly = buildSocialProviders({
      GOOGLE_CLIENT_ID: "g-id",
      GOOGLE_CLIENT_SECRET: "g-sec",
      GITHUB_CLIENT_ID: undefined,
      GITHUB_CLIENT_SECRET: undefined,
    });
    expect(googleOnly).toEqual({
      google: { clientId: "g-id", clientSecret: "g-sec" },
    });

    const githubOnly = buildSocialProviders({
      GOOGLE_CLIENT_ID: undefined,
      GOOGLE_CLIENT_SECRET: undefined,
      GITHUB_CLIENT_ID: "gh-id",
      GITHUB_CLIENT_SECRET: "gh-sec",
    });
    expect(githubOnly).toEqual({
      github: {
        clientId: "gh-id",
        clientSecret: "gh-sec",
        scope: ["read:user", "user:email"],
      },
    });

    const both = buildSocialProviders({
      GOOGLE_CLIENT_ID: "g-id",
      GOOGLE_CLIENT_SECRET: "g-sec",
      GITHUB_CLIENT_ID: "gh-id",
      GITHUB_CLIENT_SECRET: "gh-sec",
    });
    expect(both).toEqual({
      google: { clientId: "g-id", clientSecret: "g-sec" },
      github: {
        clientId: "gh-id",
        clientSecret: "gh-sec",
        scope: ["read:user", "user:email"],
      },
    });
  });

  it("translates PM-003 account linking OAuth errors cleanly into Vietnamese", () => {
    const notLinked = translateAuthError({ code: "account_not_linked" });
    expect(notLinked).toMatch(/chưa được liên kết/i);
    expect(notLinked).toMatch(/xác thực email/i);

    const emailMismatchCode = translateAuthError({ code: "email_doesn't_match" });
    expect(emailMismatchCode).toMatch(/không khớp/i);

    const emailMismatchMsg = translateAuthError({ message: "email_doesn't_match" });
    expect(emailMismatchMsg).toMatch(/không khớp/i);

    const unverifiedOauth = translateAuthError({ code: "oauth_email_not_verified" });
    expect(unverifiedOauth).toMatch(/chưa được xác thực/i);
  });
});

describe("parseGithubUsername (0 SSRF strict validation)", () => {
  it("accepts valid plain usernames and https://github.com/<username> URLs", () => {
    expect(parseGithubUsername("giakietdev")).toBe("giakietdev");
    expect(parseGithubUsername("  Gia-Kiet-01  ")).toBe("gia-kiet-01");
    expect(parseGithubUsername("a")).toBe("a");
    expect(parseGithubUsername("https://github.com/giakietdev")).toBe("giakietdev");
    expect(parseGithubUsername("https://github.com/giakietdev/")).toBe("giakietdev");
    expect(parseGithubUsername("https://www.github.com/GiaKietDev/")).toBe("giakietdev");
    expect(parseGithubUsername("github.com/giakietdev")).toBe("giakietdev");
  });

  it("rejects non-github hosts, HTTP, IP addresses, path traversal, repo paths, and query/fragment injection", () => {
    const maliciousInputs = [
      "",
      "   ",
      "http://github.com/giakietdev",
      "https://evil.com/giakietdev",
      "https://github.com.evil.com/giakietdev",
      "https://127.0.0.1/giakietdev",
      "https://169.254.169.254/latest/meta-data",
      "https://[::1]/giakietdev",
      "127.0.0.1",
      "169.254.169.254",
      "https://github.com:8443/giakietdev",
      "https://user:pass@github.com/giakietdev",
      "https://github.com/giakietdev/vn-itjobs",
      "https://github.com/giakietdev/../admin",
      "https://github.com/%2e%2e/admin",
      "https://github.com/giakietdev?tab=repositories",
      "https://github.com/giakietdev?",
      "https://github.com/giakietdev#readme",
      "https://github.com/giakietdev#",
      "../etc/passwd",
      "giakietdev/repo",
      "-leading-hyphen",
      "trailing-hyphen-",
      "double--hyphen",
      "a".repeat(40),
      "user@github.com",
      "user name",
      "javascript:alert(1)",
    ];

    for (const input of maliciousInputs) {
      expect(parseGithubUsername(input), `Expected "${input}" to be rejected`).toBeNull();
    }
  });
});

describe("mapGithubDataToProfileDraft (deterministic skill & repo ranking)", () => {
  it("skips fork and archived repos, matches skills deterministically, avoids ambiguous prose false positives, and ranks top 6 repos", () => {
    const repos: GithubRepoPayload[] = [
      {
        name: "forked-huge-repo",
        html_url: "https://github.com/giakietdev/forked-huge-repo",
        description: "Forked Kubernetes repo with 999 stars",
        language: "Rust",
        topics: ["kubernetes"],
        stargazers_count: 999,
        forks_count: 100,
        fork: true,
        archived: false,
        updated_at: "2026-04-10T00:00:00Z",
      },
      {
        name: "archived-legacy",
        html_url: "https://github.com/giakietdev/archived-legacy",
        description: "Archived C++ project",
        language: "C++",
        topics: ["cpp"],
        stargazers_count: 500,
        forks_count: 50,
        fork: false,
        archived: true,
        updated_at: "2026-04-10T00:00:00Z",
      },
      // 7 valid repos to verify top-6 cap & stars*3 + forks + updated_at tie-break
      {
        name: "vn-itjobs",
        html_url: "https://github.com/giakietdev/vn-itjobs",
        description: "Vietnamese IT job board built with Next.js and PostgreSQL",
        language: "TypeScript",
        topics: ["nextjs", "react", "postgres", "docker"],
        stargazers_count: 40, // 40*3 + 5 = 125
        forks_count: 5,
        fork: false,
        archived: false,
        updated_at: "2026-04-01T00:00:00Z",
      },
      {
        name: "go-queue",
        html_url: "https://github.com/giakietdev/go-queue",
        description: "Distributed worker pool in Go with k8s deployment",
        language: "Go",
        topics: ["k8s"],
        stargazers_count: 10, // 10*3 + 30 = 60
        forks_count: 30,
        fork: false,
        archived: false,
        updated_at: "2026-03-15T00:00:00Z",
      },
      {
        name: "tie-newer",
        html_url: "https://github.com/giakietdev/tie-newer",
        description: "Flutter mobile app for tracking habits",
        language: "Dart",
        topics: [],
        stargazers_count: 5, // 5*3 + 2 = 17
        forks_count: 2,
        fork: false,
        archived: false,
        updated_at: "2026-04-18T00:00:00Z",
      },
      {
        name: "tie-older",
        html_url: "https://github.com/giakietdev/tie-older",
        description: "Ready to go to market next week with the rest of our notes",
        language: "C#",
        topics: [],
        stargazers_count: 5, // 5*3 + 2 = 17 (same score, older updated_at)
        forks_count: 2,
        fork: false,
        archived: false,
        updated_at: "2025-01-10T00:00:00Z",
      },
      {
        name: "infra-tf",
        html_url: "https://github.com/giakietdev/infra-tf",
        description: "Cloud provisioning templates",
        language: "HCL",
        topics: ["terraform"],
        stargazers_count: 3, // 9
        forks_count: 0,
        fork: false,
        archived: false,
        updated_at: "2026-02-01T00:00:00Z",
      },
      {
        name: "docker-starter",
        html_url: "https://github.com/giakietdev/docker-starter",
        description: "Minimal container templates",
        language: "Dockerfile",
        topics: [],
        stargazers_count: 1, // 3
        forks_count: 0,
        fork: false,
        archived: false,
        updated_at: "2026-01-01T00:00:00Z",
      },
      {
        name: "lowest-rank-repo",
        html_url: "https://github.com/giakietdev/lowest-rank-repo",
        description: "Small demo",
        language: "JavaScript",
        topics: [],
        stargazers_count: 0, // 0 -> excluded by top 6 cap
        forks_count: 0,
        fork: false,
        archived: false,
        updated_at: "2024-01-01T00:00:00Z",
      },
    ];

    const draft = mapGithubDataToProfileDraft({
      githubUser: {
        login: "GiaKietDev",
        bio: "Backend & Fullstack IT Engineer in Vietnam",
      },
      repos,
      catalogSkills: SAMPLE_CATALOG,
    });

    expect(draft.username).toBe("giakietdev");
    expect(draft.profileUrl).toBe("https://github.com/giakietdev");
    expect(draft.bio).toBe("Backend & Fullstack IT Engineer in Vietnam");
    expect(draft.skippedForkOrArchivedCount).toBe(2);
    expect(draft.scannedRepoCount).toBe(7);

    // Top 6 ordering: vn-itjobs (125) > go-queue (60) > tie-newer (17, 2026) > tie-older (17, 2025) > infra-tf (9) > docker-starter (3)
    expect(draft.projects).toHaveLength(6);
    expect(draft.projects.map((p) => p.name)).toEqual([
      "vn-itjobs",
      "go-queue",
      "tie-newer",
      "tie-older",
      "infra-tf",
      "docker-starter",
    ]);

    const detectedSlugs = new Set(draft.skills.map((s) => s.slug));
    // Rust & C++ came ONLY from fork/archived repos -> MUST NOT be detected
    expect(detectedSlugs.has("rust")).toBe(false);
    expect(detectedSlugs.has("cpp")).toBe(false);
    // Valid skills from language alias map, topics, and descriptions
    expect(detectedSlugs.has("typescript")).toBe(true);
    expect(detectedSlugs.has("nextjs")).toBe(true);
    expect(detectedSlugs.has("react")).toBe(true);
    expect(detectedSlugs.has("postgresql")).toBe(true);
    expect(detectedSlugs.has("docker")).toBe(true);
    expect(detectedSlugs.has("go")).toBe(true);
    expect(detectedSlugs.has("kubernetes")).toBe(true);
    expect(detectedSlugs.has("flutter")).toBe(true);
    expect(detectedSlugs.has("csharp")).toBe(true);
    expect(detectedSlugs.has("terraform")).toBe(true);

    // `tie-older` description had lowercase "go" and "next" prose -> only C# matched on that repo
    const tieOlderProject = draft.projects.find((p) => p.name === "tie-older");
    expect(tieOlderProject?.techStack).toBe("C#");
  });
});

describe("fetchGithubProfileDraftForCandidate (rate-limit, 15m cache, token fallback, timeout)", () => {
  it("enforces github_sync rate limit, caches for 15 minutes, passes AbortSignal timeout, and never exposes accessToken", async () => {
    const signalsSeen: Array<AbortSignal | null | undefined> = [];
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      signalsSeen.push(init?.signal);
      const url = String(input);
      if (url === "https://api.github.com/user") {
        expect((init?.headers as Record<string, string>)?.Authorization).toBe(
          "Bearer gho_secret_user_token_never_leak"
        );
        return makeJsonResponse({ login: "giakietdev", bio: "Building VN.ITJobs" });
      }
      if (url.includes("/users/giakietdev/repos")) {
        return makeJsonResponse([
          {
            name: "vn-itjobs",
            html_url: "https://github.com/giakietdev/vn-itjobs",
            description: "Next.js TypeScript platform",
            language: "TypeScript",
            topics: ["nextjs"],
            stargazers_count: 25,
            forks_count: 3,
            fork: false,
            archived: false,
            updated_at: "2026-04-12T00:00:00Z",
          },
        ]);
      }
      return makeJsonResponse({ message: "Not Found" }, 404);
    });

    let currentNow = 1_700_000_000_000;
    const rateLimitMock = vi.fn(async () => ({
      allowed: true,
      remaining: 9,
      resetAt: currentNow + 3_600_000,
    }));

    const first = await fetchGithubProfileDraftForCandidate(
      "user-1",
      { usernameOrUrl: "https://github.com/GiaKietDev/" },
      {
        fetchImpl: fetchMock,
        loadCatalogSkills: async () => SAMPLE_CATALOG,
        loadGithubAccessToken: async () => "gho_secret_user_token_never_leak",
        checkRateLimitImpl: rateLimitMock,
        now: () => currentNow,
      }
    );

    expect(rateLimitMock).toHaveBeenCalledWith("github_sync", "user-1");
    expect(first.usedAuthenticatedToken).toBe(true);
    expect(first.fromCache).toBe(false);
    expect(first.username).toBe("giakietdev");
    expect(JSON.stringify(first)).not.toContain("gho_secret_user_token_never_leak");
    expect(signalsSeen.length).toBe(2);
    for (const sig of signalsSeen) {
      expect(sig).toBeInstanceOf(AbortSignal);
    }
    expect(GITHUB_SYNC_TIMEOUT_MS).toBe(8_000);

    // 2nd call within 15 minutes hits cache without extra fetch
    currentNow += 5 * 60 * 1000;
    const second = await fetchGithubProfileDraftForCandidate(
      "user-1",
      { usernameOrUrl: "giakietdev" },
      {
        fetchImpl: fetchMock,
        loadCatalogSkills: async () => SAMPLE_CATALOG,
        loadGithubAccessToken: async () => "gho_secret_user_token_never_leak",
        checkRateLimitImpl: rateLimitMock,
        now: () => currentNow,
      }
    );
    expect(second.fromCache).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Rate limit denial returns 429
    await expect(
      fetchGithubProfileDraftForCandidate(
        "user-1",
        { usernameOrUrl: "giakietdev" },
        {
          fetchImpl: fetchMock,
          loadCatalogSkills: async () => SAMPLE_CATALOG,
          loadGithubAccessToken: async () => null,
          checkRateLimitImpl: async () => ({
            allowed: false,
            remaining: 0,
            resetAt: currentNow + 3_600_000,
          }),
          now: () => currentNow,
        }
      )
    ).rejects.toMatchObject({ statusCode: 429, code: "RATE_LIMIT_EXCEEDED" });
  });

  it("gracefully falls back to Public API when user OAuth token returns 401/403", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      const authHeader = (init?.headers as Record<string, string>)?.Authorization;
      if (url === "https://api.github.com/user") {
        return makeJsonResponse({ message: "Bad credentials" }, 401);
      }
      if (url === "https://api.github.com/users/devfallback") {
        expect(authHeader).toBeUndefined();
        return makeJsonResponse({ login: "devfallback", bio: "Public bio" });
      }
      if (url.includes("/users/devfallback/repos")) {
        expect(authHeader).toBeUndefined();
        return makeJsonResponse([
          {
            name: "public-api-repo",
            html_url: "https://github.com/devfallback/public-api-repo",
            description: "Go service",
            language: "Go",
            topics: [],
            stargazers_count: 12,
            forks_count: 1,
            fork: false,
            archived: false,
            updated_at: "2026-04-01T00:00:00Z",
          },
        ]);
      }
      return makeJsonResponse({ message: "Not Found" }, 404);
    });

    const draft = await fetchGithubProfileDraftForCandidate(
      "user-2",
      { usernameOrUrl: "devfallback" },
      {
        fetchImpl: fetchMock,
        loadCatalogSkills: async () => SAMPLE_CATALOG,
        loadGithubAccessToken: async () => "expired_gh_token",
        checkRateLimitImpl: async () => ({ allowed: true, remaining: 9, resetAt: Date.now() + 1000 }),
        bypassCache: true,
      }
    );

    expect(draft.usedAuthenticatedToken).toBe(false);
    expect(draft.username).toBe("devfallback");
    expect(draft.projects).toHaveLength(1);
    expect(draft.projects[0]?.name).toBe("public-api-repo");
    expect(JSON.stringify(draft)).not.toContain("expired_gh_token");
  });

  it("rejects SSRF input with 400 and maps GitHub 404 to 404 GITHUB_USER_NOT_FOUND", async () => {
    const fetchMock = vi.fn<typeof fetch>();

    await expect(
      fetchGithubProfileDraftForCandidate(
        "user-3",
        { usernameOrUrl: "https://169.254.169.254/latest/meta-data" },
        {
          fetchImpl: fetchMock,
          loadCatalogSkills: async () => SAMPLE_CATALOG,
          loadGithubAccessToken: async () => null,
        }
      )
    ).rejects.toBeInstanceOf(GithubSyncServiceError);
    expect(fetchMock).not.toHaveBeenCalled();

    const notFoundFetch = vi.fn<typeof fetch>(async () =>
      makeJsonResponse({ message: "Not Found" }, 404)
    );
    await expect(
      fetchGithubProfileDraftForCandidate(
        "user-3",
        { usernameOrUrl: "nonexistent-user-xyz" },
        {
          fetchImpl: notFoundFetch,
          loadCatalogSkills: async () => SAMPLE_CATALOG,
          loadGithubAccessToken: async () => null,
          checkRateLimitImpl: async () => ({ allowed: true, remaining: 9, resetAt: Date.now() + 1000 }),
          bypassCache: true,
        }
      )
    ).rejects.toMatchObject({ statusCode: 404, code: "GITHUB_USER_NOT_FOUND" });
  });
});

describe("mergeGithubSelectionIntoProfileState (non-destructive merge)", () => {
  it("preserves existing skills, projects, githubUrl, and bio while deduplicating new additions", () => {
    const merged = mergeGithubSelectionIntoProfileState(
      {
        bio: "Existing bio.",
        githubUrl: "https://github.com/existing-user",
        skills: [{ slug: "typescript", name: "TypeScript", years: 4 }],
        projects: [
          {
            name: "VN-ITJobs",
            role: "Lead",
            techStack: "Next.js",
            summary: "Original summary",
            url: "https://github.com/giakietdev/vn-itjobs",
          },
        ],
      },
      {
        profileUrl: "https://github.com/giakietdev",
        bio: "GitHub bio snippet.",
        applyBio: true,
        skills: [
          { slug: "typescript", name: "TypeScript" },
          { slug: "go", name: "Go" },
        ],
        projects: [
          {
            name: "vn-itjobs",
            role: "Author",
            techStack: "TypeScript",
            summary: "Duplicate should be skipped",
            url: "https://github.com/giakietdev/vn-itjobs",
          },
          {
            name: "go-queue",
            role: "Author",
            techStack: "Go",
            summary: "New project",
            url: "https://github.com/giakietdev/go-queue",
          },
        ],
      }
    );

    expect(merged.githubUrl).toBe("https://github.com/existing-user");
    expect(merged.bio).toBe("Existing bio.\n\nGitHub bio snippet.");
    expect(merged.skills).toEqual([
      { slug: "typescript", name: "TypeScript", years: 4 },
      { slug: "go", name: "Go" },
    ]);
    expect(merged.projects).toHaveLength(2);
    expect(merged.projects[0]?.summary).toBe("Original summary");
    expect(merged.projects[1]?.name).toBe("go-queue");
  });
});

describe("Auth Forms & CandidateProfileForm GitHub UI integration", () => {
  it("renders GitHub OAuth button on SignInForm and SignUpForm when githubAuthEnabled=true and triggers social sign-in", async () => {
    mockSignInSocial.mockResolvedValue({ data: { url: "https://github.com/login/oauth" }, error: null });

    // Default SignInForm omits GitHub button
    const { rerender } = render(React.createElement(SignInForm, { nextPath: "/candidate" }));
    expect(screen.queryByTestId("github-oauth-btn")).toBeNull();

    // GitHub-only enabled still renders "hoặc" divider + GitHub button
    rerender(
      React.createElement(SignInForm, {
        nextPath: "/candidate",
        googleAuthEnabled: false,
        githubAuthEnabled: true,
      })
    );
    expect(screen.getByText("hoặc")).toBeInTheDocument();
    const ghBtn = screen.getByTestId("github-oauth-btn");
    expect(ghBtn).toHaveTextContent("Tiếp tục với GitHub");
    fireEvent.click(ghBtn);
    await waitFor(() => {
      expect(mockSignInSocial).toHaveBeenCalledWith({
        provider: "github",
        callbackURL: "/candidate?welcome=1",
      });
    });

    cleanup();

    render(
      React.createElement(SignUpForm, {
        nextPath: "/candidate",
        googleAuthEnabled: false,
        githubAuthEnabled: true,
      })
    );
    expect(screen.getByText("hoặc")).toBeInTheDocument();
    const ghSignUpBtn = screen.getByTestId("github-oauth-btn");
    fireEvent.click(ghSignUpBtn);
    await waitFor(() => {
      expect(mockSignInSocial).toHaveBeenCalledTimes(2);
    });
  });

  it("renders GitHub Sync & Link controls on CandidateProfileForm, merges selected draft non-destructively without auto-save, and uses zero emojis", async () => {
    const sampleSyncDraft: GithubProfileSyncDraft = {
      username: "giakietdev",
      profileUrl: "https://github.com/giakietdev",
      bio: "Fullstack TypeScript & Go Engineer.",
      skills: [
        { slug: "typescript", name: "TypeScript", repoCount: 4, matchedFrom: ["language"] },
        { slug: "go", name: "Go", repoCount: 2, matchedFrom: ["language"] },
      ],
      projects: [
        {
          name: "go-queue",
          role: "Author / Maintainer",
          techStack: "Go, Kubernetes",
          summary: "High-throughput worker queue",
          url: "https://github.com/giakietdev/go-queue",
          stars: 18,
          forks: 4,
          language: "Go",
          updatedAt: "2026-04-10T00:00:00Z",
        },
      ],
      scannedRepoCount: 3,
      skippedForkOrArchivedCount: 1,
      usedAuthenticatedToken: false,
      fromCache: false,
    };

    mockPreviewGithubSync.mockResolvedValue({ ok: true, data: sampleSyncDraft });
    mockLinkSocial.mockResolvedValue({ data: { url: "https://github.com/login/oauth" }, error: null });

    const { container, rerender } = render(
      React.createElement(CandidateProfileForm, {
        initialView: buildProfileView(),
        availableSkills: SAMPLE_CATALOG.map((s) => ({
          name: s.name,
          canonicalSlug: s.canonicalSlug,
          category: s.category ?? "other",
        })),
        githubAuthEnabled: true,
        githubConnected: false,
      })
    );

    expect(EMOJI_REGEX.test(container.textContent ?? "")).toBe(false);

    // Link GitHub button shown when githubAuthEnabled && !githubConnected
    const linkBtn = screen.getByTestId("link-github-account-btn");
    expect(linkBtn).toHaveTextContent("Liên kết GitHub");
    fireEvent.click(linkBtn);
    await waitFor(() => {
      expect(mockLinkSocial).toHaveBeenCalledWith({
        provider: "github",
        callbackURL: "/candidate/profile",
      });
    });

    // Open GitHub Sync dialog, scan, and apply
    fireEvent.click(screen.getByTestId("open-github-sync-btn"));
    const input = screen.getByTestId("github-sync-username-input");
    fireEvent.change(input, { target: { value: "giakietdev" } });
    fireEvent.click(screen.getByTestId("github-sync-scan-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("github-sync-results")).toBeInTheDocument();
    });
    expect(EMOJI_REGEX.test(document.body.textContent ?? "")).toBe(false);

    fireEvent.click(screen.getByTestId("github-sync-apply-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("github-sync-applied-banner")).toBeInTheDocument();
    });

    // Never auto-saves to DB
    expect(mockUpsertProfile).not.toHaveBeenCalled();

    // Existing project preserved + new project added
    expect(screen.getByDisplayValue("Existing Internal Tool")).toBeInTheDocument();
    expect(screen.getByDisplayValue("go-queue")).toBeInTheDocument();
    expect(screen.getByDisplayValue("https://github.com/giakietdev")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Fullstack TypeScript & Go Engineer.")).toBeInTheDocument();

    // Linked badge shown when githubConnected=true and link button hidden
    rerender(
      React.createElement(CandidateProfileForm, {
        initialView: buildProfileView(),
        availableSkills: SAMPLE_CATALOG.map((s) => ({
          name: s.name,
          canonicalSlug: s.canonicalSlug,
          category: s.category ?? "other",
        })),
        githubAuthEnabled: true,
        githubConnected: true,
      })
    );
    expect(screen.getByTestId("github-linked-badge")).toHaveTextContent("Đã liên kết GitHub");
    expect(screen.queryByTestId("link-github-account-btn")).toBeNull();
  });
});
