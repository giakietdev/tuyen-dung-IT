import { NextResponse, type NextRequest } from "next/server";
import { recordPublicJobView } from "@/features/jobs/views-service";
import { extractRequestConsentMeta } from "@/lib/consent-context";
import { isOriginAllowed } from "@/lib/csrf";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const JOB_SLUG_RE = /^[a-z0-9-]+$/;
const MAX_SLUG_LENGTH = 140;
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" } as const;

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> }
): Promise<NextResponse> {
  const { slug: rawSlug } = await context.params;
  const slug = rawSlug.trim().toLowerCase();

  if (!slug || slug.length > MAX_SLUG_LENGTH || !JOB_SLUG_RE.test(slug)) {
    return NextResponse.json(
      { ok: false, error: "Invalid job slug" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (!isOriginAllowed(request)) {
    return NextResponse.json(
      { ok: false, error: "Forbidden origin" },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const meta = extractRequestConsentMeta(request.headers);
  const ipHash = meta.ipHash ?? "anonymous";

  const rl = await checkRateLimit("job_view_ping", ipHash);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Too many requests" },
      { status: 429, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const result = await recordPublicJobView({
      slug,
      ipHash,
      userAgent: meta.userAgent,
    });

    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: "Job not found" },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { ok: true, counted: result.counted },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    logger.error({ err, slug }, "POST /api/jobs/[slug]/view failed");
    return NextResponse.json(
      { ok: false, error: "Internal server error" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
