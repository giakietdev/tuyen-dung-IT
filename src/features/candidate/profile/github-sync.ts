import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { accounts, skills as skillsTable } from "@/db/schema";
import {
  normalizeTextForSkillMatching,
  textMatchesSkill,
  type MatchableSkill,
} from "@/features/ai/skill-matcher";
import type { CandidateProjectItem } from "@/features/candidate/profile/schemas";
import { GITHUB_SYNC_TIMEOUT_MS } from "@/lib/constants";
import { t } from "@/lib/i18n";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";
import { getRedisClient, withRedisTimeout } from "@/lib/redis";

const GITHUB_API_BASE = "https://api.github.com";
const GITHUB_API_VERSION = "2022-11-28";
const GITHUB_USER_AGENT = "VN-ITJobs-Profile-Sync/2.11";
const GITHUB_USERNAME_REGEX = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;
const GITHUB_SYNC_CACHE_PREFIX = "vnitjobs:github-sync:v1:";

export const GITHUB_SYNC_CACHE_TTL_SECONDS = 15 * 60;
export const MAX_GITHUB_CACHE_ENTRIES = 500;
export const MAX_SYNCED_GITHUB_PROJECTS = 6;
export const MAX_SYNCED_GITHUB_SKILLS = 25;

export class GithubSyncServiceError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode: number, code: string) {
    super(message);
    this.name = "GithubSyncServiceError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface GithubCatalogSkill extends MatchableSkill {
  category?: string;
}

export interface GithubUserPayload {
  login: string;
  name?: string | null;
  bio?: string | null;
  html_url?: string | null;
  public_repos?: number | null;
}

export interface GithubRepoPayload {
  name: string;
  full_name?: string | null;
  html_url: string;
  description?: string | null;
  language?: string | null;
  topics?: readonly string[] | null;
  stargazers_count?: number | null;
  forks_count?: number | null;
  fork?: boolean | null;
  archived?: boolean | null;
  disabled?: boolean | null;
  pushed_at?: string | null;
  updated_at?: string | null;
  homepage?: string | null;
}

export type GithubSkillMatchSource = "language" | "topic" | "description";

export interface GithubDetectedSkill {
  slug: string;
  name: string;
  category?: string;
  repoCount: number;
  matchedFrom: GithubSkillMatchSource[];
}

export interface GithubSyncedProjectDraft extends CandidateProjectItem {
  stars: number;
  forks: number;
  language: string | null;
  updatedAt: string | null;
}

export interface GithubProfileSyncDraft {
  username: string;
  profileUrl: string;
  bio: string | null;
  skills: GithubDetectedSkill[];
  projects: GithubSyncedProjectDraft[];
  scannedRepoCount: number;
  skippedForkOrArchivedCount: number;
  usedAuthenticatedToken: boolean;
  fromCache: boolean;
}

export interface CandidateGithubConnection {
  connected: boolean;
  accountId: string | null;
}

export const previewGithubSyncInputSchema = z.object({
  usernameOrUrl: z
    .string()
    .trim()
    .min(1, "Vui lòng nhập tên tài khoản hoặc URL GitHub công khai.")
    .max(200, "Đường dẫn GitHub tối đa 200 ký tự."),
});

export type PreviewGithubSyncInput = z.input<typeof previewGithubSyncInputSchema>;

/**
 * Deterministic map from GitHub Linguist language names (lowercased) to canonical
 * VN.ITJobs skill slugs (`src/db/seed/skills.seed.ts`).
 */
export const GITHUB_LANGUAGE_ALIAS_MAP: Readonly<Record<string, readonly string[]>> = {
  typescript: ["typescript"],
  javascript: ["javascript"],
  go: ["go"],
  golang: ["go"],
  rust: ["rust"],
  java: ["java"],
  python: ["python"],
  "c#": ["csharp"],
  csharp: ["csharp"],
  php: ["php"],
  "c++": ["cpp"],
  cpp: ["cpp"],
  sql: ["sql"],
  plpgsql: ["sql", "postgresql"],
  tsql: ["sql"],
  vue: ["vuejs"],
  dockerfile: ["docker"],
  hcl: ["terraform"],
  shell: ["linux"],
  bash: ["linux"],
  dart: ["flutter"],
  swift: ["swift"],
  kotlin: ["kotlin"],
  "jupyter notebook": ["python", "ai-llm"],
  graphql: ["graphql"],
};

/**
 * Deterministic map from normalized GitHub repository topic tags to canonical slugs.
 */
export const GITHUB_TOPIC_ALIAS_MAP: Readonly<Record<string, readonly string[]>> = {
  ts: ["typescript"],
  typescript: ["typescript"],
  js: ["javascript"],
  javascript: ["javascript"],
  go: ["go"],
  golang: ["go"],
  rust: ["rust"],
  "rust-lang": ["rust"],
  java: ["java"],
  python: ["python"],
  python3: ["python"],
  csharp: ["csharp"],
  "c-sharp": ["csharp"],
  dotnet: ["dotnet-core"],
  "dotnet-core": ["dotnet-core"],
  "aspnetcore": ["dotnet-core"],
  "aspnet-core": ["dotnet-core"],
  php: ["php"],
  cpp: ["cpp"],
  cplusplus: ["cpp"],
  sql: ["sql"],
  react: ["react"],
  reactjs: ["react"],
  nextjs: ["nextjs"],
  "next-js": ["nextjs"],
  nodejs: ["nodejs"],
  "node-js": ["nodejs"],
  nestjs: ["nestjs"],
  "nest-js": ["nestjs"],
  vue: ["vuejs"],
  vuejs: ["vuejs"],
  vue3: ["vuejs"],
  angular: ["angular"],
  spring: ["spring-boot"],
  springboot: ["spring-boot"],
  "spring-boot": ["spring-boot"],
  fastapi: ["fastapi"],
  "fast-api": ["fastapi"],
  laravel: ["laravel"],
  postgres: ["postgresql"],
  postgresql: ["postgresql"],
  redis: ["redis"],
  upstash: ["redis"],
  mysql: ["mysql"],
  mariadb: ["mysql"],
  mongodb: ["mongodb"],
  mongo: ["mongodb"],
  elasticsearch: ["elasticsearch"],
  opensearch: ["elasticsearch"],
  kafka: ["kafka"],
  "apache-kafka": ["kafka"],
  docker: ["docker"],
  dockerfile: ["docker"],
  kubernetes: ["kubernetes"],
  k8s: ["kubernetes"],
  aws: ["aws"],
  gcp: ["gcp"],
  "google-cloud": ["gcp"],
  terraform: ["terraform"],
  cicd: ["ci-cd"],
  "ci-cd": ["ci-cd"],
  "github-actions": ["ci-cd"],
  "gitlab-ci": ["ci-cd"],
  linux: ["linux"],
  flutter: ["flutter"],
  dart: ["flutter"],
  "react-native": ["react-native"],
  expo: ["react-native"],
  swift: ["swift"],
  swiftui: ["swift"],
  ios: ["swift"],
  kotlin: ["kotlin"],
  android: ["kotlin"],
  llm: ["ai-llm"],
  genai: ["ai-llm"],
  rag: ["ai-llm"],
  openai: ["ai-llm"],
  "generative-ai": ["ai-llm"],
  pytorch: ["pytorch"],
  spark: ["data-engineering"],
  airflow: ["data-engineering"],
  dbt: ["data-engineering"],
  etl: ["data-engineering"],
  playwright: ["playwright"],
  selenium: ["automation-testing"],
  cypress: ["automation-testing"],
  microservices: ["microservices"],
  graphql: ["graphql"],
};

interface CachedDraftEntry {
  draft: GithubProfileSyncDraft;
  expiresAt: number;
}

const localDraftCache = new Map<string, CachedDraftEntry>();

export function resetGithubSyncCacheForTests(): void {
  localDraftCache.clear();
}

function pruneExpiredCacheEntries(nowMs: number): void {
  for (const [key, entry] of localDraftCache.entries()) {
    if (entry.expiresAt <= nowMs) {
      localDraftCache.delete(key);
    }
  }
}

function setLocalCachedDraft(key: string, draft: GithubProfileSyncDraft, nowMs: number): void {
  if (!localDraftCache.has(key) && localDraftCache.size >= MAX_GITHUB_CACHE_ENTRIES) {
    pruneExpiredCacheEntries(nowMs);
    while (localDraftCache.size >= MAX_GITHUB_CACHE_ENTRIES) {
      const oldestKey = localDraftCache.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      localDraftCache.delete(oldestKey);
    }
  }
  localDraftCache.delete(key);
  localDraftCache.set(key, {
    draft,
    expiresAt: nowMs + GITHUB_SYNC_CACHE_TTL_SECONDS * 1000,
  });
}

function getLocalCachedDraft(key: string, nowMs: number): GithubProfileSyncDraft | null {
  const entry = localDraftCache.get(key);
  if (!entry) {
    return null;
  }
  if (entry.expiresAt <= nowMs) {
    localDraftCache.delete(key);
    return null;
  }
  return entry.draft;
}

async function readCachedGithubDraft(
  username: string,
  nowMs: number
): Promise<GithubProfileSyncDraft | null> {
  const cacheKey = `${GITHUB_SYNC_CACHE_PREFIX}${username}`;
  const redis = getRedisClient();

  if (redis) {
    try {
      const raw = await withRedisTimeout(
        redis.get<string | GithubProfileSyncDraft>(cacheKey),
        "githubSync.cache.get"
      );
      if (raw !== null && raw !== undefined) {
        const parsed =
          typeof raw === "string"
            ? (JSON.parse(raw) as GithubProfileSyncDraft)
            : raw;
        if (parsed && typeof parsed.username === "string" && Array.isArray(parsed.projects)) {
          return { ...parsed, fromCache: true };
        }
      }
    } catch (err) {
      logger.warn({ err }, "Upstash Redis githubSync.cache.get failed; falling back to local cache");
    }
  }

  const local = getLocalCachedDraft(cacheKey, nowMs);
  return local ? { ...local, fromCache: true } : null;
}

async function writeCachedGithubDraft(
  username: string,
  draft: GithubProfileSyncDraft,
  nowMs: number
): Promise<void> {
  const cacheKey = `${GITHUB_SYNC_CACHE_PREFIX}${username}`;
  const sanitizedDraft: GithubProfileSyncDraft = {
    username: draft.username,
    profileUrl: draft.profileUrl,
    bio: draft.bio,
    skills: draft.skills,
    projects: draft.projects,
    scannedRepoCount: draft.scannedRepoCount,
    skippedForkOrArchivedCount: draft.skippedForkOrArchivedCount,
    usedAuthenticatedToken: false,
    fromCache: false,
  };

  setLocalCachedDraft(cacheKey, sanitizedDraft, nowMs);

  const redis = getRedisClient();
  if (redis) {
    try {
      await withRedisTimeout(
        redis.set(cacheKey, JSON.stringify(sanitizedDraft), {
          ex: GITHUB_SYNC_CACHE_TTL_SECONDS,
        }),
        "githubSync.cache.set"
      );
    } catch (err) {
      logger.warn({ err }, "Upstash Redis githubSync.cache.set failed; retained local cache entry");
    }
  }
}

/**
 * Strictly parses and normalizes a GitHub username from either a plain handle
 * (`giakietdev`) or an HTTPS profile URL (`https://github.com/giakietdev/`).
 *
 * Security (0 SSRF):
 * - Rejects non-HTTPS schemes, non-github.com hosts, IP addresses, ports, userinfo,
 *   path traversal, nested paths (`/user/repo`), query strings, and URL fragments.
 * - Validates the resulting handle against GitHub's official username grammar
 *   (`/^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i`).
 */
export function parseGithubUsername(raw: string): string | null {
  if (typeof raw !== "string") {
    return null;
  }

  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 200) {
    return null;
  }

  // Block whitespace, control chars, backslashes, userinfo `@`, and encoded/raw traversal
  if (/[\s\\@\u0000-\u001F\u007F]/.test(trimmed)) {
    return null;
  }
  if (/\.\.|%2e|%2f|%5c/i.test(trimmed)) {
    return null;
  }

  const lower = trimmed.toLowerCase();
  const looksLikeUrl =
    lower.includes("://") ||
    lower.startsWith("github.com/") ||
    lower.startsWith("www.github.com/");

  if (looksLikeUrl) {
    const candidate = lower.includes("://") ? trimmed : `https://${trimmed}`;
    let parsed: URL;
    try {
      parsed = new URL(candidate);
    } catch {
      return null;
    }

    if (parsed.protocol !== "https:") {
      return null;
    }

    const host = parsed.hostname.toLowerCase();
    if (host !== "github.com" && host !== "www.github.com") {
      return null;
    }

    if (parsed.port !== "" || parsed.username !== "" || parsed.password !== "") {
      return null;
    }

    if (parsed.search !== "" || parsed.hash !== "") {
      return null;
    }

    // Reject raw `?` or `#` even when empty (e.g. `https://github.com/user?` or `#`)
    if (candidate.includes("?") || candidate.includes("#")) {
      return null;
    }

    const strippedPath = parsed.pathname.replace(/^\/+|\/+$/g, "");
    if (!strippedPath || strippedPath.includes("/")) {
      return null;
    }

    return GITHUB_USERNAME_REGEX.test(strippedPath) ? strippedPath.toLowerCase() : null;
  }

  // Reject anything containing URL delimiters, dots (IPs / domains), or punctuation
  if (/[/:?#.]/.test(trimmed)) {
    return null;
  }

  return GITHUB_USERNAME_REGEX.test(trimmed) ? trimmed.toLowerCase() : null;
}

function buildCatalogIndexes(catalogSkills: readonly GithubCatalogSkill[]) {
  const bySlug = new Map<string, GithubCatalogSkill>();
  const byExactToken = new Map<string, GithubCatalogSkill>();

  for (const skill of catalogSkills) {
    const slug = skill.canonicalSlug.trim().toLowerCase();
    bySlug.set(slug, skill);
    byExactToken.set(slug, skill);
    byExactToken.set(skill.name.trim().toLowerCase(), skill);
    for (const alias of skill.aliases ?? []) {
      const norm = alias.trim().toLowerCase();
      if (norm && norm !== "next" && !byExactToken.has(norm)) {
        byExactToken.set(norm, skill);
      }
    }
  }

  return { bySlug, byExactToken };
}

function recordSkillHit(
  hitMap: Map<string, { skill: GithubCatalogSkill; sources: Set<GithubSkillMatchSource> }>,
  skill: GithubCatalogSkill,
  source: GithubSkillMatchSource
): void {
  const slug = skill.canonicalSlug.trim().toLowerCase();
  const existing = hitMap.get(slug);
  if (existing) {
    existing.sources.add(source);
    return;
  }
  hitMap.set(slug, { skill, sources: new Set([source]) });
}

function detectRepoSkills(
  repo: GithubRepoPayload,
  catalogSkills: readonly GithubCatalogSkill[],
  bySlug: ReadonlyMap<string, GithubCatalogSkill>,
  byExactToken: ReadonlyMap<string, GithubCatalogSkill>
): Map<string, { skill: GithubCatalogSkill; sources: Set<GithubSkillMatchSource> }> {
  const hits = new Map<string, { skill: GithubCatalogSkill; sources: Set<GithubSkillMatchSource> }>();

  // 1. Primary language via deterministic alias map + exact/matcher lookup
  const rawLang = repo.language?.trim() ?? "";
  if (rawLang.length > 0) {
    const langKey = rawLang.toLowerCase();
    const mappedSlugs = GITHUB_LANGUAGE_ALIAS_MAP[langKey] ?? [];
    for (const slug of mappedSlugs) {
      const skill = bySlug.get(slug);
      if (skill) {
        recordSkillHit(hits, skill, "language");
      }
    }

    const directSkill = byExactToken.get(langKey);
    if (directSkill) {
      recordSkillHit(hits, directSkill, "language");
    } else {
      const normalizedLang = normalizeTextForSkillMatching(rawLang);
      for (const skill of catalogSkills) {
        if (textMatchesSkill(rawLang, normalizedLang, skill)) {
          recordSkillHit(hits, skill, "language");
        }
      }
    }
  }

  // 2. Repository topics via alias map + exact token lookup + matcher
  const topics = Array.isArray(repo.topics) ? repo.topics : [];
  for (const rawTopic of topics) {
    const topic = rawTopic.trim().toLowerCase();
    if (!topic) continue;

    const mappedSlugs = GITHUB_TOPIC_ALIAS_MAP[topic] ?? [];
    for (const slug of mappedSlugs) {
      const skill = bySlug.get(slug);
      if (skill) {
        recordSkillHit(hits, skill, "topic");
      }
    }

    const exactSkill = byExactToken.get(topic) ?? byExactToken.get(topic.replace(/-/g, " "));
    if (exactSkill) {
      recordSkillHit(hits, exactSkill, "topic");
    }
  }

  // 3. Description via strict boundary-safe `textMatchesSkill()` (avoids ambiguous prose false positives)
  const rawDescription = repo.description?.trim() ?? "";
  if (rawDescription.length > 0) {
    const normalizedDescription = normalizeTextForSkillMatching(rawDescription);
    for (const skill of catalogSkills) {
      if (textMatchesSkill(rawDescription, normalizedDescription, skill)) {
        recordSkillHit(hits, skill, "description");
      }
    }
  }

  return hits;
}

function sanitizeGithubRepoUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) {
    return null;
  }
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol !== "https:" || (host !== "github.com" && host !== "www.github.com")) {
      return null;
    }
    return parsed.toString().slice(0, 500);
  } catch {
    return null;
  }
}

function getRepoRecencyMs(repo: GithubRepoPayload): number {
  const candidate = repo.updated_at ?? repo.pushed_at ?? null;
  if (!candidate) {
    return 0;
  }
  const ms = Date.parse(candidate);
  return Number.isFinite(ms) ? ms : 0;
}

function buildRepoTechStack(
  repo: GithubRepoPayload,
  repoHits: ReadonlyMap<string, { skill: GithubCatalogSkill; sources: Set<GithubSkillMatchSource> }>
): string | null {
  const labels: string[] = [];
  const seen = new Set<string>();

  const addLabel = (label: string) => {
    const cleaned = label.trim();
    if (!cleaned) return;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    labels.push(cleaned);
  };

  for (const hit of repoHits.values()) {
    addLabel(hit.skill.name);
  }

  if (labels.length === 0 && repo.language?.trim()) {
    addLabel(repo.language);
  }

  if (labels.length === 0) {
    return null;
  }

  return labels.slice(0, 8).join(", ").slice(0, 300);
}

/**
 * Deterministically maps GitHub user + public repositories against the VN.ITJobs skill catalog:
 * - Skips fork, archived, and disabled repositories.
 * - Matches `language`, `topics`, and `description` via deterministic alias maps + `textMatchesSkill()`.
 * - Ranks top 6 repositories by `stars * 3 + forks` descending, breaking ties by `updated_at` recency.
 */
export function mapGithubDataToProfileDraft(params: {
  githubUser: GithubUserPayload;
  repos: readonly GithubRepoPayload[];
  catalogSkills: readonly GithubCatalogSkill[];
}): Omit<GithubProfileSyncDraft, "usedAuthenticatedToken" | "fromCache"> {
  const canonicalUsername =
    parseGithubUsername(params.githubUser.login) ?? params.githubUser.login.trim().toLowerCase();
  const profileUrl = `https://github.com/${canonicalUsername}`;
  const bio = params.githubUser.bio?.trim().slice(0, 2000) || null;

  const { bySlug, byExactToken } = buildCatalogIndexes(params.catalogSkills);

  const aggregatedSkills = new Map<
    string,
    {
      skill: GithubCatalogSkill;
      repoCount: number;
      sources: Set<GithubSkillMatchSource>;
    }
  >();

  let skippedForkOrArchivedCount = 0;
  const eligibleRepos: Array<{
    repo: GithubRepoPayload;
    hits: Map<string, { skill: GithubCatalogSkill; sources: Set<GithubSkillMatchSource> }>;
    popularityScore: number;
    recencyMs: number;
  }> = [];

  for (const repo of params.repos) {
    if (repo.fork === true || repo.archived === true || repo.disabled === true) {
      skippedForkOrArchivedCount += 1;
      continue;
    }

    const repoName = repo.name?.trim();
    if (!repoName) {
      continue;
    }

    const hits = detectRepoSkills(repo, params.catalogSkills, bySlug, byExactToken);
    for (const [slug, hit] of hits.entries()) {
      const existing = aggregatedSkills.get(slug);
      if (existing) {
        existing.repoCount += 1;
        for (const src of hit.sources) {
          existing.sources.add(src);
        }
      } else {
        aggregatedSkills.set(slug, {
          skill: hit.skill,
          repoCount: 1,
          sources: new Set(hit.sources),
        });
      }
    }

    const stars = Math.max(0, Math.trunc(repo.stargazers_count ?? 0));
    const forks = Math.max(0, Math.trunc(repo.forks_count ?? 0));
    eligibleRepos.push({
      repo,
      hits,
      popularityScore: stars * 3 + forks,
      recencyMs: getRepoRecencyMs(repo),
    });
  }

  eligibleRepos.sort((a, b) => {
    if (b.popularityScore !== a.popularityScore) {
      return b.popularityScore - a.popularityScore;
    }
    if (b.recencyMs !== a.recencyMs) {
      return b.recencyMs - a.recencyMs;
    }
    return a.repo.name.localeCompare(b.repo.name);
  });

  const projects: GithubSyncedProjectDraft[] = eligibleRepos
    .slice(0, MAX_SYNCED_GITHUB_PROJECTS)
    .map(({ repo, hits }) => ({
      name: repo.name.trim().slice(0, 140),
      role: "Author / Maintainer",
      techStack: buildRepoTechStack(repo, hits),
      summary: repo.description?.trim().slice(0, 1000) || null,
      url: sanitizeGithubRepoUrl(repo.html_url),
      stars: Math.max(0, Math.trunc(repo.stargazers_count ?? 0)),
      forks: Math.max(0, Math.trunc(repo.forks_count ?? 0)),
      language: repo.language?.trim() || null,
      updatedAt: repo.updated_at ?? repo.pushed_at ?? null,
    }));

  const skills: GithubDetectedSkill[] = Array.from(aggregatedSkills.values())
    .sort((a, b) => {
      if (b.repoCount !== a.repoCount) {
        return b.repoCount - a.repoCount;
      }
      return a.skill.name.localeCompare(b.skill.name);
    })
    .slice(0, MAX_SYNCED_GITHUB_SKILLS)
    .map((entry) => ({
      slug: entry.skill.canonicalSlug,
      name: entry.skill.name,
      ...(entry.skill.category ? { category: entry.skill.category } : {}),
      repoCount: entry.repoCount,
      matchedFrom: Array.from(entry.sources),
    }));

  return {
    username: canonicalUsername,
    profileUrl,
    bio,
    skills,
    projects,
    scannedRepoCount: eligibleRepos.length,
    skippedForkOrArchivedCount,
  };
}

/**
 * Checks whether a candidate has a linked GitHub OAuth account.
 * NEVER returns `accessToken` or refresh tokens to callers/UI.
 */
export async function getCandidateGithubConnection(
  userId: string
): Promise<CandidateGithubConnection> {
  const [row] = await db
    .select({ accountId: accounts.accountId })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), eq(accounts.providerId, "github")))
    .limit(1);

  if (!row) {
    return { connected: false, accountId: null };
  }

  return {
    connected: true,
    accountId: row.accountId,
  };
}

async function defaultLoadGithubAccessToken(userId: string): Promise<string | null> {
  const [row] = await db
    .select({ accessToken: accounts.accessToken })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), eq(accounts.providerId, "github")))
    .limit(1);

  const token = row?.accessToken?.trim();
  return token && token.length > 0 ? token : null;
}

async function defaultLoadCatalogSkills(): Promise<readonly GithubCatalogSkill[]> {
  return await db
    .select({
      name: skillsTable.name,
      canonicalSlug: skillsTable.canonicalSlug,
      category: skillsTable.category,
      aliases: skillsTable.aliases,
    })
    .from(skillsTable);
}

function buildGithubHeaders(accessToken?: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": GITHUB_API_VERSION,
    "User-Agent": GITHUB_USER_AGENT,
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  return headers;
}

async function fetchGithubJson<T>(
  fetchImpl: typeof fetch,
  url: string,
  accessToken?: string | null
): Promise<{ status: number; data: T | null; rateLimited: boolean }> {
  const response = await fetchImpl(url, {
    method: "GET",
    headers: buildGithubHeaders(accessToken),
    signal: AbortSignal.timeout(GITHUB_SYNC_TIMEOUT_MS),
    cache: "no-store",
  });

  const remainingHeader = response.headers.get("x-ratelimit-remaining");
  const rateLimited =
    response.status === 429 ||
    (response.status === 403 && remainingHeader === "0");

  if (!response.ok) {
    return { status: response.status, data: null, rateLimited };
  }

  const data = (await response.json()) as T;
  return { status: response.status, data, rateLimited: false };
}

function mapGithubHttpFailure(status: number, rateLimited: boolean): GithubSyncServiceError {
  if (status === 404) {
    return new GithubSyncServiceError(
      t("githubSync.errorNotFound"),
      404,
      "GITHUB_USER_NOT_FOUND"
    );
  }
  if (rateLimited || status === 429) {
    return new GithubSyncServiceError(
      t("githubSync.errorRateLimited"),
      429,
      "GITHUB_RATE_LIMITED"
    );
  }
  return new GithubSyncServiceError(
    t("githubSync.errorGeneric"),
    502,
    "GITHUB_UPSTREAM_ERROR"
  );
}

async function fetchGithubUserAndRepos(params: {
  username: string;
  userAccessToken: string | null;
  fetchImpl: typeof fetch;
}): Promise<{
  githubUser: GithubUserPayload;
  repos: GithubRepoPayload[];
  usedAuthenticatedToken: boolean;
}> {
  const encodedUsername = encodeURIComponent(params.username);
  const publicUserUrl = `${GITHUB_API_BASE}/users/${encodedUsername}`;
  const reposUrl = `${GITHUB_API_BASE}/users/${encodedUsername}/repos?type=owner&sort=updated&per_page=100`;

  // Optional: when candidate has a linked GitHub token and is syncing their own profile,
  // use it for higher GitHub API quota with graceful fallback to Public API if 401/403.
  if (params.userAccessToken) {
    try {
      const authUserRes = await fetchGithubJson<GithubUserPayload>(
        params.fetchImpl,
        `${GITHUB_API_BASE}/user`,
        params.userAccessToken
      );

      if (
        authUserRes.status === 200 &&
        authUserRes.data &&
        authUserRes.data.login.toLowerCase() === params.username
      ) {
        const authReposRes = await fetchGithubJson<GithubRepoPayload[]>(
          params.fetchImpl,
          reposUrl,
          params.userAccessToken
        );

        if (authReposRes.status === 200 && Array.isArray(authReposRes.data)) {
          return {
            githubUser: authUserRes.data,
            repos: authReposRes.data,
            usedAuthenticatedToken: true,
          };
        }

        if (authReposRes.status !== 401 && authReposRes.status !== 403) {
          throw mapGithubHttpFailure(authReposRes.status, authReposRes.rateLimited);
        }
      }
    } catch (err) {
      if (err instanceof GithubSyncServiceError) {
        throw err;
      }
      logger.warn(
        { err },
        "Authenticated GitHub sync attempt failed; falling back to public GitHub API"
      );
    }
  }

  // Public GitHub API (unauthenticated)
  let userRes: { status: number; data: GithubUserPayload | null; rateLimited: boolean };
  let reposRes: { status: number; data: GithubRepoPayload[] | null; rateLimited: boolean };
  try {
    [userRes, reposRes] = await Promise.all([
      fetchGithubJson<GithubUserPayload>(params.fetchImpl, publicUserUrl, null),
      fetchGithubJson<GithubRepoPayload[]>(params.fetchImpl, reposUrl, null),
    ]);
  } catch (err) {
    logger.warn({ err }, "Public GitHub API fetch failed or timed out");
    throw new GithubSyncServiceError(t("githubSync.errorGeneric"), 502, "GITHUB_UPSTREAM_ERROR");
  }

  if (userRes.status !== 200 || !userRes.data) {
    throw mapGithubHttpFailure(userRes.status, userRes.rateLimited);
  }
  if (reposRes.status !== 200 || !Array.isArray(reposRes.data)) {
    throw mapGithubHttpFailure(reposRes.status, reposRes.rateLimited);
  }

  return {
    githubUser: userRes.data,
    repos: reposRes.data,
    usedAuthenticatedToken: false,
  };
}

export interface FetchGithubProfileDraftOptions {
  fetchImpl?: typeof fetch;
  loadCatalogSkills?: () => Promise<readonly GithubCatalogSkill[]>;
  loadGithubAccessToken?: (userId: string) => Promise<string | null>;
  checkRateLimitImpl?: typeof checkRateLimit;
  bypassCache?: boolean;
  now?: () => number;
}

/**
 * Fetches a candidate's public GitHub profile & repositories, maps languages/topics/descriptions
 * against the VN.ITJobs skill catalog, and returns a reviewable draft (0 Gemini LLM tokens).
 *
 * Guardrails:
 * - Strict SSRF-safe username validation (`parseGithubUsername`).
 * - Per-user rate limit (`github_sync`: 10/hour).
 * - 15-minute cache per normalized username (Upstash Redis + bounded local fallback).
 * - Uses user's own GitHub token when syncing their own profile with 401/403 public fallback;
 *   NEVER exposes `accessToken` in return payload or cache.
 * - Every HTTP fetch uses `AbortSignal.timeout(GITHUB_SYNC_TIMEOUT_MS)` (8_000ms <= 10s).
 */
export async function fetchGithubProfileDraftForCandidate(
  userId: string,
  rawInput: PreviewGithubSyncInput,
  options?: FetchGithubProfileDraftOptions
): Promise<GithubProfileSyncDraft> {
  const parsed = previewGithubSyncInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message ?? "Tên tài khoản GitHub không hợp lệ.";
    throw new GithubSyncServiceError(firstIssue, 400, "INVALID_GITHUB_USERNAME");
  }

  const normalizedUsername = parseGithubUsername(parsed.data.usernameOrUrl);
  if (!normalizedUsername) {
    throw new GithubSyncServiceError(
      "Tên tài khoản hoặc URL GitHub không hợp lệ. Chỉ chấp nhận tên tài khoản hoặc https://github.com/<username>.",
      400,
      "INVALID_GITHUB_USERNAME"
    );
  }

  const checkRateLimitFn = options?.checkRateLimitImpl ?? checkRateLimit;
  const rateLimit = await checkRateLimitFn("github_sync", userId);
  if (!rateLimit.allowed) {
    throw new GithubSyncServiceError(
      t("githubSync.errorRateLimited"),
      429,
      "RATE_LIMIT_EXCEEDED"
    );
  }

  const nowMs = (options?.now ?? Date.now)();
  if (!options?.bypassCache) {
    const cached = await readCachedGithubDraft(normalizedUsername, nowMs);
    if (cached) {
      return cached;
    }
  }

  const loadTokenFn = options?.loadGithubAccessToken ?? defaultLoadGithubAccessToken;
  const loadSkillsFn = options?.loadCatalogSkills ?? defaultLoadCatalogSkills;
  const fetchImpl = options?.fetchImpl ?? fetch;

  const [userAccessToken, catalogSkills] = await Promise.all([
    loadTokenFn(userId),
    loadSkillsFn(),
  ]);

  const { githubUser, repos, usedAuthenticatedToken } = await fetchGithubUserAndRepos({
    username: normalizedUsername,
    userAccessToken,
    fetchImpl,
  });

  const mapped = mapGithubDataToProfileDraft({
    githubUser,
    repos,
    catalogSkills,
  });

  const draft: GithubProfileSyncDraft = {
    ...mapped,
    usedAuthenticatedToken,
    fromCache: false,
  };

  if (!options?.bypassCache) {
    await writeCachedGithubDraft(normalizedUsername, draft, nowMs);
  }

  return draft;
}
