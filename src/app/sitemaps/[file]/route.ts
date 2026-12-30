import { type NextRequest, NextResponse } from "next/server";
import {
  buildCompaniesSitemapXml,
  buildJobsSitemapXml,
  buildSeoLandingsSitemapXml,
  buildStaticSitemapXml,
  SITEMAP_RESPONSE_HEADERS,
} from "@/features/seo/sitemaps";
import { MAX_SITEMAP_JOBS_PAGE } from "@/lib/constants";

export const dynamic = "force-dynamic";

const JOBS_SITEMAP_RE = /^jobs-([1-9]\d*)\.xml$/;

function notFoundResponse(): NextResponse {
  return new NextResponse("Not Found", {
    status: 404,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
    },
  });
}

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ file: string }> }
): Promise<NextResponse> {
  const { file } = await context.params;

  if (file === "static.xml") {
    const xml = buildStaticSitemapXml();
    return new NextResponse(xml, { status: 200, headers: SITEMAP_RESPONSE_HEADERS });
  }

  if (file === "companies.xml") {
    const xml = await buildCompaniesSitemapXml();
    return new NextResponse(xml, { status: 200, headers: SITEMAP_RESPONSE_HEADERS });
  }

  if (file === "seo-landings.xml") {
    const xml = await buildSeoLandingsSitemapXml();
    return new NextResponse(xml, { status: 200, headers: SITEMAP_RESPONSE_HEADERS });
  }

  const jobsMatch = JOBS_SITEMAP_RE.exec(file);
  if (jobsMatch?.[1]) {
    const page = Number.parseInt(jobsMatch[1], 10);
    if (!Number.isSafeInteger(page) || page < 1 || page > MAX_SITEMAP_JOBS_PAGE) {
      return notFoundResponse();
    }
    const xml = await buildJobsSitemapXml(undefined, page);
    if (xml === null) {
      return notFoundResponse();
    }
    return new NextResponse(xml, { status: 200, headers: SITEMAP_RESPONSE_HEADERS });
  }

  return notFoundResponse();
}
