import { describe, expect, it } from "vitest";
import {
  APP_DOMAIN,
  COOLDOWN_DAYS,
  DAILY_TALENT_INVITE_CAP,
  DEV_DEFAULT_BETTER_AUTH_SECRET,
  DEV_DEFAULT_REVIEW_PEPPER_SECRET,
  FREE_ACTIVE_JOB_LIMIT,
  FREE_MONTHLY_PUBLISH_CAP,
  FREE_WEBMAIL_DOMAINS,
  GEMINI_INTERACTION_TIMEOUT_MS,
  GEMINI_LITE_TIMEOUT_MS,
  GEMINI_SMART_TIMEOUT_MS,
  MAX_CV_SIZE_BYTES,
  TALENT_INVITE_EXPIRY_DAYS,
} from "@/lib/constants";
import { getClientEnv, getServerEnv, sanitizeEnvString } from "@/lib/env";
import {
  DEFAULT_GEMINI_LITE_MODEL,
  DEFAULT_GEMINI_SMART_MODEL,
  createBoundedGeminiClient,
  getGeminiRequestOptions,
  isTransientGeminiCapacityError,
  llmBoundedString,
  resolveGeminiModel,
} from "@/lib/gemini";
import { t } from "@/lib/i18n";
import { sanitizeNextPath } from "@/lib/safe-redirect";
import {
  AMBIGUOUS_LOWERCASE_SKILL_TERMS,
  computeDeterministicSkillMatch,
  normalizeTextForSkillMatching,
  textMatchesSkill,
  type JobMatchSkill,
  type MatchableSkill,
} from "@/features/ai/skill-matcher";

const VALID_PROD_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: "production",
  APP_URL: "https://vnitjobs.me",
  BETTER_AUTH_URL: "https://vnitjobs.me",
  BETTER_AUTH_SECRET: "prod-super-strong-unique-secret-at-least-32-chars",
  REVIEW_PEPPER_SECRET: "prod-distinct-review-pepper-secret-at-least-32-chars",
  DATABASE_URL:
    "postgresql://postgres:secret@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres",
  DATABASE_DIRECT_URL: "postgresql://postgres:secret@db.example.supabase.co:5432/postgres",
};

describe("core constants, i18n, and safe redirect", () => {
  it("locks Phase 1 Free Beta quotas and upload limits", () => {
    expect(APP_DOMAIN).toBe("vnitjobs.me");
    expect(MAX_CV_SIZE_BYTES).toBe(4 * 1024 * 1024);
    expect(FREE_ACTIVE_JOB_LIMIT).toBe(5);
    expect(FREE_MONTHLY_PUBLISH_CAP).toBe(10);
    expect(DAILY_TALENT_INVITE_CAP).toBe(10);
    expect(COOLDOWN_DAYS).toBe(30);
    expect(TALENT_INVITE_EXPIRY_DAYS).toBe(14);
    expect(FREE_WEBMAIL_DOMAINS.has("gmail.com")).toBe(true);
    expect(FREE_WEBMAIL_DOMAINS.has("yahoo.com")).toBe(true);
    expect(FREE_WEBMAIL_DOMAINS.has("outlook.com")).toBe(true);
  });

  it("blocks protocol-relative, external, and backslash open redirects", () => {
    expect(sanitizeNextPath("/workspace/fpt-software")).toBe("/workspace/fpt-software");
    expect(sanitizeNextPath("/search?q=nodejs&page=2")).toBe("/search?q=nodejs&page=2");
    expect(sanitizeNextPath("//evil.com/phish")).toBe("/");
    expect(sanitizeNextPath("https://evil.com")).toBe("/");
    expect(sanitizeNextPath("http://evil.com/login")).toBe("/");
    expect(sanitizeNextPath("/\\evil.com")).toBe("/");
    expect(sanitizeNextPath("/foo\r\nbar")).toBe("/");
    expect(sanitizeNextPath("javascript:alert(1)")).toBe("/");
    expect(sanitizeNextPath(undefined, "/candidate")).toBe("/candidate");
    expect(sanitizeNextPath(null, "/candidate")).toBe("/candidate");
  });

  it("interpolates Vietnamese UI strings from vi.json", () => {
    expect(t("common.brand")).toBe("VN.ITJobs");
    expect(t("common.welcome", { name: "Kiệt" })).toBe("Xin chào, Kiệt");
  });
});

describe("getServerEnv production fail-fast & pool configuration", () => {
  it("accepts a valid production configuration", () => {
    const env = getServerEnv(VALID_PROD_ENV);
    expect(env.NODE_ENV).toBe("production");
    expect(env.APP_URL).toBe("https://vnitjobs.me");
    expect(env.DATABASE_POOL_MAX).toBeUndefined();
  });

  it("rejects DEV_DEFAULT_BETTER_AUTH_SECRET in production runtime", () => {
    expect(() =>
      getServerEnv({
        ...VALID_PROD_ENV,
        BETTER_AUTH_SECRET: DEV_DEFAULT_BETTER_AUTH_SECRET,
      })
    ).toThrow(/BETTER_AUTH_SECRET/i);

    // Also rejects when BETTER_AUTH_SECRET is omitted (falls back to dev default)
    const withoutSecret = { ...VALID_PROD_ENV };
    delete withoutSecret.BETTER_AUTH_SECRET;
    expect(() => getServerEnv(withoutSecret)).toThrow(/BETTER_AUTH_SECRET/i);
  });

  it("rejects default or reused REVIEW_PEPPER_SECRET in production runtime", () => {
    expect(() =>
      getServerEnv({
        ...VALID_PROD_ENV,
        REVIEW_PEPPER_SECRET: DEV_DEFAULT_REVIEW_PEPPER_SECRET,
      })
    ).toThrow(/REVIEW_PEPPER_SECRET/i);

    const withoutPepper = { ...VALID_PROD_ENV };
    delete withoutPepper.REVIEW_PEPPER_SECRET;
    expect(() => getServerEnv(withoutPepper)).toThrow(/REVIEW_PEPPER_SECRET/i);

    expect(() =>
      getServerEnv({
        ...VALID_PROD_ENV,
        REVIEW_PEPPER_SECRET: VALID_PROD_ENV.BETTER_AUTH_SECRET,
      })
    ).toThrow(/REVIEW_PEPPER_SECRET/i);
  });

  it("rejects localhost/127.0.0.1 URLs in production runtime unless ALLOW_LOCAL_PROD_SMOKE=true", () => {
    expect(() =>
      getServerEnv({
        ...VALID_PROD_ENV,
        APP_URL: "http://localhost:3000",
      })
    ).toThrow(/APP_URL/);

    expect(() =>
      getServerEnv({
        ...VALID_PROD_ENV,
        BETTER_AUTH_URL: "http://127.0.0.1:3000",
      })
    ).toThrow(/BETTER_AUTH_URL/);

    expect(() =>
      getServerEnv({
        ...VALID_PROD_ENV,
        DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:5432/vn_itjobs_v2",
      })
    ).toThrow(/DATABASE_URL/);

    // Allowed for local prod smoke runs when ALLOW_LOCAL_PROD_SMOKE=true (with unique secret)
    const smokeEnv = getServerEnv({
      ...VALID_PROD_ENV,
      APP_URL: "http://localhost:3000",
      BETTER_AUTH_URL: "http://localhost:3000",
      DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:5432/vn_itjobs_v2",
      ALLOW_LOCAL_PROD_SMOKE: "true",
    });
    expect(smokeEnv.ALLOW_LOCAL_PROD_SMOKE).toBe("true");

    // Still rejects DEV_DEFAULT_BETTER_AUTH_SECRET even when ALLOW_LOCAL_PROD_SMOKE=true
    expect(() =>
      getServerEnv({
        ...VALID_PROD_ENV,
        BETTER_AUTH_SECRET: DEV_DEFAULT_BETTER_AUTH_SECRET,
        ALLOW_LOCAL_PROD_SMOKE: "true",
      })
    ).toThrow(/BETTER_AUTH_SECRET/i);
  });

  it("exempts Next.js production build phase from runtime fail-fast checks", () => {
    const buildEnv = getServerEnv({
      NODE_ENV: "production",
      NEXT_PHASE: "phase-production-build",
      APP_URL: "http://localhost:3000",
      BETTER_AUTH_URL: "http://localhost:3000",
      DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:5432/vn_itjobs_v2",
      BETTER_AUTH_SECRET: DEV_DEFAULT_BETTER_AUTH_SECRET,
      REVIEW_PEPPER_SECRET: DEV_DEFAULT_REVIEW_PEPPER_SECRET,
    });
    expect(buildEnv.NODE_ENV).toBe("production");
    expect(buildEnv.BETTER_AUTH_SECRET).toBe(DEV_DEFAULT_BETTER_AUTH_SECRET);
    expect(buildEnv.REVIEW_PEPPER_SECRET).toBe(DEV_DEFAULT_REVIEW_PEPPER_SECRET);
  });

  it("validates optional DATABASE_POOL_MAX coerced integer in [1..50]", () => {
    expect(getServerEnv({ ...VALID_PROD_ENV, DATABASE_POOL_MAX: "" }).DATABASE_POOL_MAX).toBe(
      undefined
    );
    expect(getServerEnv({ ...VALID_PROD_ENV, DATABASE_POOL_MAX: "1" }).DATABASE_POOL_MAX).toBe(1);
    expect(getServerEnv({ ...VALID_PROD_ENV, DATABASE_POOL_MAX: "8" }).DATABASE_POOL_MAX).toBe(8);
    expect(getServerEnv({ ...VALID_PROD_ENV, DATABASE_POOL_MAX: "50" }).DATABASE_POOL_MAX).toBe(50);

    expect(() => getServerEnv({ ...VALID_PROD_ENV, DATABASE_POOL_MAX: "0" })).toThrow();
    expect(() => getServerEnv({ ...VALID_PROD_ENV, DATABASE_POOL_MAX: "51" })).toThrow();
    expect(() => getServerEnv({ ...VALID_PROD_ENV, DATABASE_POOL_MAX: "3.5" })).toThrow();
  });

  it("strips UTF-8 BOM and CRLF/whitespace from secrets and model env vars", () => {
    expect(sanitizeEnvString("\uFEFF  hello \r\n")).toBe("hello");
    expect(sanitizeEnvString(undefined)).toBeUndefined();

    const env = getServerEnv({
      ...VALID_PROD_ENV,
      APP_URL: "\uFEFFhttps://vnitjobs.me\r\n",
      GEMINI_API_KEY: "\uFEFFAIzaSyFakeKey1234567890\r\n",
      RESEND_API_KEY: "  \uFEFFre_live_1234567890  \r\n",
      CRON_SECRET: "\uFEFFsuper-secret-cron-token-2026\n",
      GEMINI_LITE_MODEL: "\uFEFFgemini-3.5-flash-lite \r\n",
      GEMINI_SMART_MODEL: " gemini-4-hydrogen\r\n",
      GEMINI_MODEL: "\uFEFFgemini-3.8-flash\n",
    });

    expect(env.APP_URL).toBe("https://vnitjobs.me");
    expect(env.GEMINI_API_KEY).toBe("AIzaSyFakeKey1234567890");
    expect(env.RESEND_API_KEY).toBe("re_live_1234567890");
    expect(env.CRON_SECRET).toBe("super-secret-cron-token-2026");
    expect(env.GEMINI_LITE_MODEL).toBe("gemini-3.5-flash-lite");
    expect(env.GEMINI_SMART_MODEL).toBe("gemini-4-hydrogen");
    expect(env.GEMINI_MODEL).toBe("gemini-3.8-flash");

    // BOM + whitespace-only optional secrets collapse to undefined
    const blankSecretsEnv = getServerEnv({
      ...VALID_PROD_ENV,
      GEMINI_API_KEY: "\uFEFF  \r\n",
      RESEND_API_KEY: "\uFEFF",
      CRON_SECRET: "   \n",
    });
    expect(blankSecretsEnv.GEMINI_API_KEY).toBeUndefined();
    expect(blankSecretsEnv.RESEND_API_KEY).toBeUndefined();
    expect(blankSecretsEnv.CRON_SECRET).toBeUndefined();

    // Client env also strips BOM & CRLF
    const clientEnv = getClientEnv({
      NEXT_PUBLIC_APP_URL: "\uFEFFhttps://vnitjobs.me\r\n",
      NEXT_PUBLIC_SUPABASE_URL: " \uFEFFhttps://abc.supabase.co\r\n ",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "\uFEFFanon-key-123\n",
    });
    expect(clientEnv.NEXT_PUBLIC_APP_URL).toBe("https://vnitjobs.me");
    expect(clientEnv.NEXT_PUBLIC_SUPABASE_URL).toBe("https://abc.supabase.co");
    expect(clientEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY).toBe("anon-key-123");
  });
});

describe("shared Gemini client factory, timeouts, and llmBoundedString", () => {
  it("exports bounded lite and smart timeout constants", () => {
    expect(GEMINI_LITE_TIMEOUT_MS).toBe(12_000);
    expect(GEMINI_SMART_TIMEOUT_MS).toBe(22_000);
    expect(GEMINI_INTERACTION_TIMEOUT_MS).toBe(GEMINI_LITE_TIMEOUT_MS);
  });

  it("resolves default and overridden Gemini models per tier", () => {
    expect(resolveGeminiModel("lite", {})).toBe(DEFAULT_GEMINI_LITE_MODEL);
    expect(resolveGeminiModel("smart", {})).toBe(DEFAULT_GEMINI_SMART_MODEL);
    expect(
      resolveGeminiModel("lite", {
        GEMINI_LITE_MODEL: "gemini-custom-lite",
        GEMINI_SMART_MODEL: "gemini-custom-smart",
      })
    ).toBe("gemini-custom-lite");
    expect(
      resolveGeminiModel("smart", {
        GEMINI_LITE_MODEL: "gemini-custom-lite",
        GEMINI_SMART_MODEL: "gemini-custom-smart",
      })
    ).toBe("gemini-custom-smart");

    const client = createBoundedGeminiClient("test-api-key", GEMINI_LITE_TIMEOUT_MS);
    expect(client).toBeDefined();
    expect(getGeminiRequestOptions(GEMINI_SMART_TIMEOUT_MS)).toEqual({
      timeout: GEMINI_SMART_TIMEOUT_MS,
      maxRetries: 0,
    });
  });

  it("truncates long Vietnamese LLM strings safely without throwing ZodError", () => {
    const schema = llmBoundedString(5, 40);
    const longVietnamese =
      "   Ứng viên có kinh nghiệm chuyên sâu phát triển hệ thống backend microservices hiệu năng cao bằng Go và PostgreSQL.   ";
    const parsed = schema.parse(longVietnamese);
    expect(parsed.length).toBeLessThanOrEqual(40);
    expect(parsed.length).toBeGreaterThanOrEqual(5);
    expect(parsed.startsWith("Ứng viên")).toBe(true);

    expect(() => schema.parse("   ")).toThrow();
    expect(() => schema.parse("ngắn")).toThrow();
  });

  it("detects transient 503/429 Gemini capacity errors while ignoring auth/validation errors", () => {
    expect(isTransientGeminiCapacityError({ status: 503 })).toBe(true);
    expect(isTransientGeminiCapacityError({ statusCode: 429 })).toBe(true);
    expect(
      isTransientGeminiCapacityError({
        error: { error: { code: "service_unavailable", message: "high demand" } },
      })
    ).toBe(true);
    expect(
      isTransientGeminiCapacityError(
        new Error("503 gemini-4-hydrogen is currently experiencing high demand")
      )
    ).toBe(true);
    expect(isTransientGeminiCapacityError({ status: 400, message: "Invalid argument" })).toBe(
      false
    );
    expect(isTransientGeminiCapacityError({ status: 401, message: "API key not valid" })).toBe(
      false
    );
    expect(isTransientGeminiCapacityError(null)).toBe(false);
  });
});

describe("deterministic IT skill matcher & weighted 70/30 scorer", () => {
  const DOTNET: MatchableSkill = {
    name: ".NET",
    canonicalSlug: "dotnet-core",
    aliases: ["dotnet", ".net", "asp.net core"],
  };
  const CPP: MatchableSkill = {
    name: "C++",
    canonicalSlug: "cpp",
    aliases: ["c++", "cplusplus"],
  };
  const CSHARP: MatchableSkill = {
    name: "C#",
    canonicalSlug: "csharp",
    aliases: ["c#", "c-sharp", "c sharp"],
  };
  const C_LANG: MatchableSkill = {
    name: "C",
    canonicalSlug: "c",
    aliases: [],
  };
  const GO: MatchableSkill = {
    name: "Go",
    canonicalSlug: "go",
    aliases: ["golang", "go lang"],
  };
  const NEXTJS: MatchableSkill = {
    name: "Next.js",
    canonicalSlug: "nextjs",
    aliases: ["next.js", "next"],
  };
  const NODEJS: MatchableSkill = {
    name: "Node.js",
    canonicalSlug: "nodejs",
    aliases: ["node.js"],
  };

  it("handles symbol-heavy skills (.NET, C++, C#, Node.js, Next.js) and ambiguous terms (Go, next)", () => {
    expect(AMBIGUOUS_LOWERCASE_SKILL_TERMS.has("go")).toBe(true);
    expect(AMBIGUOUS_LOWERCASE_SKILL_TERMS.has("next")).toBe(true);

    const techText = "Senior .NET / C# / C++ Engineer building Node.js & Next.js apps with Go";
    const normTech = normalizeTextForSkillMatching(techText);
    expect(textMatchesSkill(techText, normTech, DOTNET)).toBe(true);
    expect(textMatchesSkill(techText, normTech, CSHARP)).toBe(true);
    expect(textMatchesSkill(techText, normTech, CPP)).toBe(true);
    expect(textMatchesSkill(techText, normTech, NODEJS)).toBe(true);
    expect(textMatchesSkill(techText, normTech, NEXTJS)).toBe(true);
    expect(textMatchesSkill(techText, normTech, GO)).toBe(true);
    // Bare C must not falsely match C# or C++
    expect(textMatchesSkill(techText, normTech, C_LANG)).toBe(false);

    // Non-IT prose & domain names must not trigger false matches
    const nonItText =
      "Visit example.net before next month. Ready to go to work and handle express delivery in spring.";
    const normNonIt = normalizeTextForSkillMatching(nonItText);
    expect(textMatchesSkill(nonItText, normNonIt, DOTNET)).toBe(false);
    expect(textMatchesSkill(nonItText, normNonIt, NEXTJS)).toBe(false);
    expect(textMatchesSkill(nonItText, normNonIt, GO)).toBe(false);
  });

  it("computes weighted 70% must-have + 30% nice-to-have score and detects signal/non-IT", () => {
    const jobSkills: JobMatchSkill[] = [
      { ...NEXTJS, requirementType: "must_have" },
      { ...NODEJS, requirementType: "must_have" },
      { ...GO, requirementType: "nice_to_have" },
      { ...DOTNET, requirementType: "nice_to_have" },
    ];
    const catalog: MatchableSkill[] = [NEXTJS, NODEJS, GO, DOTNET, CPP, CSHARP];

    // 1/2 must-have (35) + 1/2 nice-to-have (15) = 50
    const halfMatch = computeDeterministicSkillMatch({
      rawText: "Kinh nghiệm 4 năm Next.js và dịch vụ Go microservices.",
      jobSkills,
      allCatalogSkills: catalog,
    });
    expect(halfMatch.score).toBe(50);
    expect(halfMatch.matchedMustCount).toBe(1);
    expect(halfMatch.totalMustCount).toBe(2);
    expect(halfMatch.matchedNiceCount).toBe(1);
    expect(halfMatch.totalNiceCount).toBe(2);
    expect(halfMatch.mustHaveMatched).toEqual(["Next.js"]);
    expect(halfMatch.mustHaveMissing).toEqual(["Node.js"]);
    expect(halfMatch.niceToHaveMatched).toEqual(["Go"]);
    expect(halfMatch.niceToHaveMissing).toEqual([".NET"]);
    expect(halfMatch.hasSignal).toBe(true);
    expect(halfMatch.isNonIt).toBe(false);

    // 2/2 must-have (70) + 0/2 nice-to-have (0) = 70
    const mustOnlyMatch = computeDeterministicSkillMatch({
      rawText: "Fullstack Next.js and Node.js developer",
      jobSkills,
      allCatalogSkills: catalog,
    });
    expect(mustOnlyMatch.score).toBe(70);
    expect(mustOnlyMatch.hasSignal).toBe(true);
    expect(mustOnlyMatch.isNonIt).toBe(false);

    // Non-IT CV: 0 score, isNonIt = true
    const nonItResult = computeDeterministicSkillMatch({
      rawText: "Quản lý nhà hàng khách sạn, ready to go to work next week.",
      jobSkills,
      allCatalogSkills: catalog,
    });
    expect(nonItResult.score).toBe(0);
    expect(nonItResult.hasSignal).toBe(true);
    expect(nonItResult.isNonIt).toBe(true);

    // Empty text or zero job skills -> hasSignal = false
    const emptyTextResult = computeDeterministicSkillMatch({
      rawText: "   ",
      jobSkills,
    });
    expect(emptyTextResult.hasSignal).toBe(false);
    expect(emptyTextResult.score).toBe(0);

    const noJobSkillsResult = computeDeterministicSkillMatch({
      rawText: "Senior Go and Next.js engineer",
      jobSkills: [],
    });
    expect(noJobSkillsResult.hasSignal).toBe(false);
    expect(noJobSkillsResult.score).toBe(0);
  });
});
