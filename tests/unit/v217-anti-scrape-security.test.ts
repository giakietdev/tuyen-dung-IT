import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/candidate/engagement/service", () => ({
  confirmJobAlertByToken: vi.fn(async () => ({
    ok: false,
    code: "INVALID_TOKEN",
    error: "Invalid token",
  })),
  unsubscribeJobAlertByToken: vi.fn(async () => ({
    ok: false,
    code: "INVALID_TOKEN",
  })),
}));

import { POST as postAiCopilot } from "@/app/api/ai/copilot/route";
import { GET as getAlertsUnsubscribe } from "@/app/api/alerts/unsubscribe/route";
import { GET as getJobAlertsConfirm } from "@/app/api/job-alerts/confirm/route";
import { extractClientIp } from "@/features/agent-readiness/catalog";
import { translateAuthError } from "@/features/auth/error-messages";
import { parseJobSearchParams } from "@/features/jobs/schemas";
import { auth } from "@/lib/auth";
import { setBotIdCheckerForTests, verifyBotIdBasic } from "@/lib/botid";
import {
  BOTID_PROTECTED_ROUTES,
  isBotIdProtectedAuthPath,
} from "@/lib/botid-config";
import {
  MAX_PUBLIC_COMPANIES_PAGE,
  MAX_PUBLIC_REVIEWS_PAGE,
  MAX_PUBLIC_SEARCH_PAGE,
  MAX_SITEMAP_JOBS_PAGE,
} from "@/lib/constants";
import { resetInMemoryRateLimitStore } from "@/lib/rate-limit";

const REPO_ROOT = process.cwd();
const SRC_ROOT = path.join(REPO_ROOT, "src");

function walkTsFiles(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) {
    return out;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkTsFiles(fullPath, out);
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      out.push(fullPath);
    }
  }
  return out;
}

function toPosixRelative(absPath: string): string {
  return path.relative(REPO_ROOT, absPath).replace(/\\/g, "/");
}

function matchesBotIdPattern(pattern: string, pathname: string): boolean {
  const escaped = pattern.replace(/[.?+^$[\]\\(){}|-]/g, "\\$&").split("*").join(".*");
  return new RegExp(`^${escaped}$`).test(pathname);
}

describe("v2.17 Anti-Scrape, BotID Basic & Security Guardrails", () => {
  const originalEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    originalEnv.VERCEL = process.env.VERCEL;
    originalEnv.BOTID_MODE = process.env.BOTID_MODE;
    originalEnv.UPSTASH_REDIS_REST_URL = process.env.UPSTASH_REDIS_REST_URL;
    originalEnv.UPSTASH_REDIS_REST_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.VERCEL;
    delete process.env.BOTID_MODE;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    setBotIdCheckerForTests(null);
    resetInMemoryRateLimitStore();
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
    setBotIdCheckerForTests(null);
    resetInMemoryRateLimitStore();
  });

  describe("Trusted Client IP Extraction & Static Fix-the-Class Guard", () => {
    it("extractClientIp ignores spoofed leftmost X-Forwarded-For and prioritizes x-vercel-forwarded-for", () => {
      const spoofedXffRequest = new Request("https://vnitjobs.me/api/v1/jobs/search", {
        headers: {
          "x-forwarded-for": "1.2.3.4, 198.51.100.77",
        },
      });
      expect(extractClientIp(spoofedXffRequest)).toBe("198.51.100.77");

      const vercelEdgeRequest = new Request("https://vnitjobs.me/api/v1/jobs/search", {
        headers: {
          "x-vercel-forwarded-for": "203.0.113.42",
          "cf-connecting-ip": "198.51.100.11",
          "x-real-ip": "198.51.100.22",
          "x-forwarded-for": "9.9.9.9, 198.51.100.33",
        },
      });
      expect(extractClientIp(vercelEdgeRequest)).toBe("203.0.113.42");

      const noIpRequest = new Request("https://vnitjobs.me/api/v1/jobs/search");
      expect(extractClientIp(noIpRequest)).toBe("anonymous");
    });

    it("has 0 files outside src/lib/request-ip.ts (and src/lib/auth.ts header config) directly reading x-forwarded-for", () => {
      const files = walkTsFiles(SRC_ROOT);
      const allowedFiles = new Set(["src/lib/request-ip.ts", "src/lib/auth.ts"]);
      const violations: string[] = [];

      for (const file of files) {
        const rel = toPosixRelative(file);
        if (allowedFiles.has(rel)) {
          continue;
        }
        const content = fs.readFileSync(file, "utf8");
        if (/x-forwarded-for/i.test(content)) {
          violations.push(rel);
        }
      }

      expect(violations).toEqual([]);

      // Also assert src/lib/auth.ts only mentions x-forwarded-for inside the ipAddressHeaders config array
      const authSource = fs.readFileSync(path.join(REPO_ROOT, "src/lib/auth.ts"), "utf8");
      expect(authSource).not.toMatch(/\.get\(\s*["']x-forwarded-for["']\s*\)/i);
      expect(authSource).not.toMatch(/x-forwarded-for[\s\S]{0,80}\.split\(/i);
    });

    it("Better Auth configures x-vercel-forwarded-for as the highest-priority ipAddressHeader", () => {
      const headers = auth.options.advanced?.ipAddress?.ipAddressHeaders;
      expect(Array.isArray(headers)).toBe(true);
      expect(headers?.[0]).toBe("x-vercel-forwarded-for");
      expect(headers).toEqual([
        "x-vercel-forwarded-for",
        "cf-connecting-ip",
        "x-real-ip",
        "x-forwarded-for",
      ]);
    });
  });

  describe("Vercel BotID Basic Server Guard (`verifyBotIdBasic`)", () => {
    it("bypasses outside Vercel when VERCEL is unset", async () => {
      const checker = vi.fn(async () => ({ isBot: true }));
      setBotIdCheckerForTests(checker);

      const verdict = await verifyBotIdBasic("test:non-vercel");
      expect(verdict).toEqual({
        allowed: true,
        isBot: false,
        bypassed: true,
        mode: "bypassed_non_vercel",
      });
      expect(checker).not.toHaveBeenCalled();
    });

    it("blocks bots on Vercel when BOTID_MODE=enforce and allows humans", async () => {
      process.env.VERCEL = "1";
      process.env.BOTID_MODE = "enforce";

      setBotIdCheckerForTests(async () => ({ isBot: true }));
      const blocked = await verifyBotIdBasic("test:enforce-bot");
      expect(blocked).toEqual({
        allowed: false,
        isBot: true,
        bypassed: false,
        mode: "enforce",
      });

      setBotIdCheckerForTests(async () => ({ isBot: false, bypassed: false }));
      const allowed = await verifyBotIdBasic("test:enforce-human");
      expect(allowed).toEqual({
        allowed: true,
        isBot: false,
        bypassed: false,
        mode: "enforce",
      });
    });

    it("allows bots on Vercel when BOTID_MODE=log (shadow telemetry mode)", async () => {
      process.env.VERCEL = "1";
      process.env.BOTID_MODE = "log";
      setBotIdCheckerForTests(async () => ({ isBot: true }));

      const verdict = await verifyBotIdBasic("test:log-mode");
      expect(verdict).toEqual({
        allowed: true,
        isBot: true,
        bypassed: false,
        mode: "log",
      });
    });

    it("skips checker completely on Vercel when BOTID_MODE=off", async () => {
      process.env.VERCEL = "1";
      process.env.BOTID_MODE = "off";
      const checker = vi.fn(async () => ({ isBot: true }));
      setBotIdCheckerForTests(checker);

      const verdict = await verifyBotIdBasic("test:off-mode");
      expect(verdict).toEqual({
        allowed: true,
        isBot: false,
        bypassed: true,
        mode: "off",
      });
      expect(checker).not.toHaveBeenCalled();
    });

    it("fails open safely to downstream rate limits if checker throws", async () => {
      process.env.VERCEL = "1";
      process.env.BOTID_MODE = "enforce";
      setBotIdCheckerForTests(async () => {
        throw new Error("Simulated BotID network failure");
      });

      const verdict = await verifyBotIdBasic("test:error-fail-open");
      expect(verdict).toEqual({
        allowed: true,
        isBot: false,
        bypassed: true,
        mode: "error_fail_open",
      });
    });
  });

  describe("BotID Route Config & Client Instrumentation Sync", () => {
    it("keeps BOTID_PROTECTED_ROUTES /api/auth/* entries in sync with isBotIdProtectedAuthPath", () => {
      const authRoutes = BOTID_PROTECTED_ROUTES.filter((route) =>
        route.path.startsWith("/api/auth/")
      );
      expect(authRoutes.length).toBe(6);

      for (const route of authRoutes) {
        expect(route.method).toBe("POST");
        expect(route.advancedOptions.checkLevel).toBe("basic");
        const samplePath = route.path.endsWith("/*")
          ? `${route.path.slice(0, -1)}sample-subpath`
          : route.path;
        expect(isBotIdProtectedAuthPath(samplePath)).toBe(true);
      }
    });

    it("does NOT BotID-gate public agent APIs, MCP, or OAuth callback routes", () => {
      const nonGatedPaths = [
        "/api/v1/jobs/search",
        "/api/v1/salary/benchmark",
        "/mcp",
        "/api/auth/callback/google",
        "/api/auth/callback/github",
        "/api/auth/get-session",
      ];

      for (const pathname of nonGatedPaths) {
        expect(isBotIdProtectedAuthPath(pathname)).toBe(false);
        const matchedClientRoute = BOTID_PROTECTED_ROUTES.some((route) =>
          matchesBotIdPattern(route.path, pathname)
        );
        expect(matchedClientRoute).toBe(false);
      }
    });

    it("keeps botid-config.ts free of server imports and guards instrumentation-client.ts for Vercel runtime", () => {
      const configSource = fs.readFileSync(
        path.join(REPO_ROOT, "src/lib/botid-config.ts"),
        "utf8"
      );
      expect(configSource).not.toContain("botid/server");
      expect(configSource).not.toContain("@/db");
      expect(configSource).not.toContain("@/lib/env");

      const instrumentationSource = fs.readFileSync(
        path.join(REPO_ROOT, "src/instrumentation-client.ts"),
        "utf8"
      );
      expect(instrumentationSource).toContain("NEXT_PUBLIC_VERCEL_RUNTIME");
      expect(instrumentationSource).toContain("initBotId");
    });
  });

  describe("POST /api/ai/copilot Origin & BotID Guard", () => {
    it("rejects foreign Origin with 403 FORBIDDEN_ORIGIN and private, no-store", async () => {
      const req = new Request("https://vnitjobs.me/api/ai/copilot", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://evil-scraper.example",
        },
        body: JSON.stringify({ message: "Tìm việc React" }),
      });

      const res = await postAiCopilot(req);
      expect(res.status).toBe(403);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      const json = (await res.json()) as { ok: boolean; code: string };
      expect(json.ok).toBe(false);
      expect(json.code).toBe("FORBIDDEN_ORIGIN");
    });

    it("rejects Sec-Fetch-Site: cross-site with 403 FORBIDDEN_ORIGIN", async () => {
      const req = new Request("https://vnitjobs.me/api/ai/copilot", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Sec-Fetch-Site": "cross-site",
        },
        body: JSON.stringify({ message: "Tìm việc React" }),
      });

      const res = await postAiCopilot(req);
      expect(res.status).toBe(403);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      const json = (await res.json()) as { ok: boolean; code: string };
      expect(json.ok).toBe(false);
      expect(json.code).toBe("FORBIDDEN_ORIGIN");
    });

    it("rejects BotID bot verdict on Vercel with 403 BOT_DETECTED", async () => {
      process.env.VERCEL = "1";
      process.env.BOTID_MODE = "enforce";
      setBotIdCheckerForTests(async () => ({ isBot: true }));

      const req = new Request("https://vnitjobs.me/api/ai/copilot", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://vnitjobs.me",
        },
        body: JSON.stringify({ message: "Tìm việc React" }),
      });

      const res = await postAiCopilot(req);
      expect(res.status).toBe(403);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      const json = (await res.json()) as { ok: boolean; code: string; error: string };
      expect(json.ok).toBe(false);
      expect(json.code).toBe("BOT_DETECTED");
      expect(json.error.length).toBeGreaterThan(10);
    });
  });

  describe("Pagination Clamping & SSOT Limits", () => {
    it("clamps absurd search page numbers to MAX_PUBLIC_SEARCH_PAGE (100)", () => {
      expect(MAX_PUBLIC_SEARCH_PAGE).toBe(100);
      expect(MAX_PUBLIC_COMPANIES_PAGE).toBe(50);
      expect(MAX_PUBLIC_REVIEWS_PAGE).toBe(50);
      expect(MAX_SITEMAP_JOBS_PAGE).toBe(100);

      expect(parseJobSearchParams({ page: "999999999999999" }).page).toBe(100);
      expect(parseJobSearchParams({ page: "101" }).page).toBe(100);
      expect(parseJobSearchParams({ page: "0" }).page).toBe(1);
      expect(parseJobSearchParams({ page: "-5" }).page).toBe(1);
    });

    it("uses SSOT pagination caps across all public listing and sitemap routes", () => {
      const expectedCaps: ReadonlyArray<readonly [string, string]> = [
        ["src/features/jobs/schemas.ts", "MAX_PUBLIC_SEARCH_PAGE"],
        ["src/app/viec-lam-it/[slug]/page.tsx", "MAX_PUBLIC_SEARCH_PAGE"],
        ["src/app/viec-lam-it/[slug]/[city]/page.tsx", "MAX_PUBLIC_SEARCH_PAGE"],
        ["src/app/viec-lam-it/remote/page.tsx", "MAX_PUBLIC_SEARCH_PAGE"],
        ["src/app/companies/page.tsx", "MAX_PUBLIC_COMPANIES_PAGE"],
        ["src/features/companies/queries.ts", "MAX_PUBLIC_COMPANIES_PAGE"],
        ["src/app/companies/[slug]/page.tsx", "MAX_PUBLIC_REVIEWS_PAGE"],
        ["src/features/reviews/queries.ts", "MAX_PUBLIC_REVIEWS_PAGE"],
        ["src/app/sitemaps/[file]/route.ts", "MAX_SITEMAP_JOBS_PAGE"],
      ];

      for (const [relPath, constantName] of expectedCaps) {
        const content = fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
        expect(content, `${relPath} should reference ${constantName}`).toContain(constantName);
      }
    });
  });

  describe("Token Verify Rate-Limit (20 req/60s by Trusted IP)", () => {
    it("GET /api/job-alerts/confirm returns 429 + Retry-After + private, no-store on the 21st request", async () => {
      const makeRequest = (attempt: number) =>
        new Request(`https://vnitjobs.me/api/job-alerts/confirm?token=probe-${attempt}`, {
          method: "GET",
          headers: {
            Accept: "application/json",
            "x-vercel-forwarded-for": "203.0.113.88",
            "x-forwarded-for": `10.0.0.${attempt}, 203.0.113.88`,
          },
        });

      for (let i = 1; i <= 20; i += 1) {
        const res = await getJobAlertsConfirm(makeRequest(i));
        expect(res.status).not.toBe(429);
      }

      const blocked = await getJobAlertsConfirm(makeRequest(21));
      expect(blocked.status).toBe(429);
      expect(blocked.headers.get("cache-control")).toBe("private, no-store");
      const retryAfter = Number(blocked.headers.get("retry-after"));
      expect(Number.isFinite(retryAfter) && retryAfter >= 1).toBe(true);
    });

    it("GET /api/alerts/unsubscribe returns 429 + Retry-After + private, no-store on the 21st request", async () => {
      const makeRequest = (attempt: number) =>
        new Request(`https://vnitjobs.me/api/alerts/unsubscribe?token=probe-${attempt}`, {
          method: "GET",
          headers: {
            "x-vercel-forwarded-for": "203.0.113.99",
            "x-forwarded-for": `10.0.1.${attempt}, 203.0.113.99`,
          },
        });

      for (let i = 1; i <= 20; i += 1) {
        const res = await getAlertsUnsubscribe(makeRequest(i));
        expect(res.status).not.toBe(429);
      }

      const blocked = await getAlertsUnsubscribe(makeRequest(21));
      expect(blocked.status).toBe(429);
      expect(blocked.headers.get("cache-control")).toBe("private, no-store");
      const retryAfter = Number(blocked.headers.get("retry-after"));
      expect(Number.isFinite(retryAfter) && retryAfter >= 1).toBe(true);
    });
  });

  describe("Localized Auth Error Translation (`BOT_DETECTED`)", () => {
    it("translates BOT_DETECTED to localized VI and EN messages", () => {
      const viMessage = translateAuthError({ code: "BOT_DETECTED" }, "Fallback", "vi");
      const enMessage = translateAuthError({ code: "BOT_DETECTED" }, "Fallback", "en");

      expect(viMessage).toContain("xác minh phiên trình duyệt");
      expect(viMessage).not.toBe("Fallback");

      expect(enMessage).toContain("verify your browser session");
      expect(enMessage).not.toBe("Fallback");
      expect(enMessage).not.toMatch(/[À-ỹ]/u);
    });
  });
});
