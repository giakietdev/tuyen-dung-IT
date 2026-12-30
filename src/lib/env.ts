import { z } from "zod";
import {
  APP_URL_DEFAULT,
  DEFAULT_COMPANY_LOGO_BUCKET,
  DEFAULT_CV_BUCKET,
  DEFAULT_USD_TO_VND_RATE,
  DEV_DEFAULT_BETTER_AUTH_SECRET,
  DEV_DEFAULT_REVIEW_PEPPER_SECRET,
} from "@/lib/constants";

const ENV_BOM_AND_WHITESPACE_REGEX = /^[\uFEFF\s]+|[\uFEFF\s]+$/g;

/**
 * Strips leading/trailing UTF-8 BOM (`\uFEFF`), whitespace, and CRLF line endings
 * from environment variable values (guards against Vercel/Windows copy-paste BOMs).
 */
export function sanitizeEnvString(value: unknown): unknown {
  if (typeof value !== "string") {
    return value;
  }
  return value.replace(ENV_BOM_AND_WHITESPACE_REGEX, "");
}

const emptyToUndefined = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => {
    const cleaned = sanitizeEnvString(value);
    return cleaned === "" ? undefined : cleaned;
  }, schema.optional());

const withDefault = <T extends z.ZodType>(defaultValue: unknown, schema: T) =>
  z.preprocess((value) => {
    const cleaned = sanitizeEnvString(value);
    return cleaned === "" || cleaned === undefined ? defaultValue : cleaned;
  }, schema);

function isLocalHostUrl(rawUrl: string): boolean {
  try {
    const hostname = new URL(rawUrl).hostname.toLowerCase();
    return (
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "::1" ||
      hostname === "[::1]"
    );
  } catch {
    return false;
  }
}

const serverEnvSchema = z.object({
  NODE_ENV: z.preprocess(
    sanitizeEnvString,
    z.enum(["development", "test", "production"]).default("development")
  ),
  APP_URL: withDefault(APP_URL_DEFAULT, z.url()),
  DATABASE_URL: z.preprocess(
    sanitizeEnvString,
    z.string().min(1).default("postgresql://postgres:postgres@127.0.0.1:5432/vn_itjobs_v2")
  ),
  DATABASE_DIRECT_URL: z.preprocess(
    sanitizeEnvString,
    z.string().min(1).default("postgresql://postgres:postgres@127.0.0.1:5432/vn_itjobs_v2")
  ),
  DATABASE_POOL_MAX: emptyToUndefined(z.coerce.number().int().min(1).max(50)),
  ALLOW_LOCAL_PROD_SMOKE: emptyToUndefined(z.string()),
  BETTER_AUTH_SECRET: z.preprocess(
    sanitizeEnvString,
    z.string().min(32).default(DEV_DEFAULT_BETTER_AUTH_SECRET)
  ),
  REVIEW_PEPPER_SECRET: z.preprocess(
    sanitizeEnvString,
    z.string().min(32).default(DEV_DEFAULT_REVIEW_PEPPER_SECRET)
  ),
  BETTER_AUTH_URL: withDefault("http://localhost:3000", z.url()),
  GOOGLE_CLIENT_ID: emptyToUndefined(z.string().min(1)),
  GOOGLE_CLIENT_SECRET: emptyToUndefined(z.string().min(1)),
  GITHUB_CLIENT_ID: emptyToUndefined(z.string().min(1)),
  GITHUB_CLIENT_SECRET: emptyToUndefined(z.string().min(1)),
  UPSTASH_REDIS_REST_URL: emptyToUndefined(z.url()),
  UPSTASH_REDIS_REST_TOKEN: emptyToUndefined(z.string().min(1)),
  RESEND_API_KEY: emptyToUndefined(z.string().min(1)),
  MAIL_FROM: withDefault("VN.ITJobs <no-reply@vnitjobs.me>", z.string().min(3)),
  CRON_SECRET: emptyToUndefined(z.string().min(16)),
  GEMINI_API_KEY: emptyToUndefined(z.string().min(1)),
  GEMINI_LITE_MODEL: emptyToUndefined(z.string().min(1)),
  GEMINI_SMART_MODEL: emptyToUndefined(z.string().min(1)),
  GEMINI_MODEL: emptyToUndefined(z.string().min(1)),
  SUPABASE_URL: emptyToUndefined(z.url()),
  SUPABASE_SERVICE_ROLE_KEY: emptyToUndefined(z.string().min(1)),
  SUPABASE_CV_BUCKET: withDefault(DEFAULT_CV_BUCKET, z.string().min(1)),
  SUPABASE_LOGO_BUCKET: withDefault(DEFAULT_COMPANY_LOGO_BUCKET, z.string().min(1)),
  LOCAL_CV_STORAGE_DIR: emptyToUndefined(z.string().min(1)),
  USD_TO_VND_RATE: withDefault(DEFAULT_USD_TO_VND_RATE, z.coerce.number().finite().positive()),
  BOTID_MODE: withDefault("enforce", z.enum(["enforce", "log", "off"])),
  LOG_LEVEL: z.preprocess(
    sanitizeEnvString,
    z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info")
  ),
});

const clientEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: withDefault(APP_URL_DEFAULT, z.url()),
  NEXT_PUBLIC_SUPABASE_URL: emptyToUndefined(z.url()),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: emptyToUndefined(z.string().min(1)),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;
export type ClientEnv = z.infer<typeof clientEnvSchema>;

export function getServerEnv(source: NodeJS.ProcessEnv = process.env): ServerEnv {
  const parsed = serverEnvSchema.parse(source);

  // Fail fast in production runtime (exempt Next.js build phase where runtime secrets may be absent)
  if (
    parsed.NODE_ENV === "production" &&
    sanitizeEnvString(source.NEXT_PHASE) !== "phase-production-build"
  ) {
    if (parsed.BETTER_AUTH_SECRET === DEV_DEFAULT_BETTER_AUTH_SECRET) {
      throw new Error(
        "Production runtime requires a strong unique BETTER_AUTH_SECRET (default dev secret is forbidden)."
      );
    }

    if (parsed.REVIEW_PEPPER_SECRET === DEV_DEFAULT_REVIEW_PEPPER_SECRET) {
      throw new Error(
        "Production runtime requires a strong unique REVIEW_PEPPER_SECRET (default dev secret is forbidden)."
      );
    }

    if (parsed.REVIEW_PEPPER_SECRET === parsed.BETTER_AUTH_SECRET) {
      throw new Error(
        "Production runtime requires REVIEW_PEPPER_SECRET to be distinct from BETTER_AUTH_SECRET."
      );
    }

    if (parsed.ALLOW_LOCAL_PROD_SMOKE !== "true") {
      const localVars: string[] = [];
      if (isLocalHostUrl(parsed.APP_URL)) {
        localVars.push("APP_URL");
      }
      if (isLocalHostUrl(parsed.BETTER_AUTH_URL)) {
        localVars.push("BETTER_AUTH_URL");
      }
      if (isLocalHostUrl(parsed.DATABASE_URL)) {
        localVars.push("DATABASE_URL");
      }

      if (localVars.length > 0) {
        throw new Error(
          `Production runtime forbids localhost/127.0.0.1 for ${localVars.join(", ")}. Set ALLOW_LOCAL_PROD_SMOKE=true for local smoke runs.`
        );
      }
    }
  }

  return parsed;
}

export function getClientEnv(
  source: Pick<
    NodeJS.ProcessEnv,
    "NEXT_PUBLIC_APP_URL" | "NEXT_PUBLIC_SUPABASE_URL" | "NEXT_PUBLIC_SUPABASE_ANON_KEY"
  > = {
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  }
): ClientEnv {
  return clientEnvSchema.parse(source);
}
