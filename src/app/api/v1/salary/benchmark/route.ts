import { NextResponse } from "next/server";
import { z } from "zod";
import { JOB_LEVELS } from "@/db/schema/jobs";
import { extractClientIp } from "@/features/agent-readiness/catalog";
import { getSalaryBenchmark } from "@/features/salary/benchmark";
import { PUBLIC_SALARY_CACHE_TTL_SECONDS } from "@/lib/constants";
import { isValidCitySlug } from "@/lib/locations";
import { runWithPublicDataCache } from "@/lib/public-cache";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const PUBLIC_CACHE_HEADERS: Readonly<Record<string, string>> = {
  "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
};

const NO_STORE_HEADERS: Readonly<Record<string, string>> = {
  "Cache-Control": "private, no-store",
};

const benchmarkQuerySchema = z.object({
  level: z.enum(JOB_LEVELS).optional(),
  skill: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9-]+$/i, "Mã kỹ năng không hợp lệ.")
    .optional(),
  city: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .refine((value) => isValidCitySlug(value), { message: "Thành phố không hợp lệ." })
    .optional(),
});

export async function GET(request: Request) {
  const ip = extractClientIp(request);
  const limit = await checkRateLimit("api", ip);
  if (!limit.allowed) {
    const retryAfter = Math.max(1, Math.ceil((limit.resetAt - Date.now()) / 1000));
    return NextResponse.json(
      { success: false, error: "Rate limit exceeded." },
      {
        status: 429,
        headers: {
          ...NO_STORE_HEADERS,
          "Retry-After": String(retryAfter),
        },
      }
    );
  }

  const url = new URL(request.url);
  const rawParams: Record<string, string | undefined> = {};
  const levelParam = url.searchParams.get("level")?.trim();
  const skillParam = url.searchParams.get("skill")?.trim();
  const cityParam = url.searchParams.get("city")?.trim();

  if (levelParam) rawParams.level = levelParam;
  if (skillParam) rawParams.skill = skillParam;
  if (cityParam) rawParams.city = cityParam;

  const parsed = benchmarkQuerySchema.safeParse(rawParams);
  if (!parsed.success) {
    return NextResponse.json(
      {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Tham số truy vấn không hợp lệ.",
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const benchmark = await runWithPublicDataCache(
    [
      "public-salary-benchmark",
      parsed.data.level ?? "all",
      parsed.data.skill?.toLowerCase() ?? "all",
      parsed.data.city?.toLowerCase() ?? "all",
    ],
    PUBLIC_SALARY_CACHE_TTL_SECONDS,
    () =>
      getSalaryBenchmark({
        level: parsed.data.level ?? null,
        skillSlug: parsed.data.skill ?? null,
        citySlug: parsed.data.city ?? null,
      })
  );

  return NextResponse.json(
    {
      success: true,
      ...benchmark,
    },
    {
      status: 200,
      headers: PUBLIC_CACHE_HEADERS,
    }
  );
}
