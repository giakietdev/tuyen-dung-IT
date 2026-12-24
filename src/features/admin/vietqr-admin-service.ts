import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { organizations } from "@/db/schema";
import {
  lookupBusinessByTaxCode,
  type LookupBusinessByTaxCodeOptions,
  type VietQrBusinessInfo,
} from "@/features/workspace/vietqr-lookup";
import { checkRateLimit, type RateLimitResult } from "@/lib/rate-limit";

export const adminOrgVietQrLookupSchema = z.object({
  organizationId: z.string().uuid("Mã doanh nghiệp không hợp lệ."),
});

export type AdminOrgVietQrLookupInput = z.input<typeof adminOrgVietQrLookupSchema>;

export type VietQrNameMatch = "exact" | "partial" | "mismatch";
export type VietQrCityMatch = "match" | "mismatch" | "unknown";

export interface AdminOrgVietQrComparison {
  status: "found" | "not_found" | "unavailable" | "missing_tax_code";
  cached: boolean;
  orgTaxCode: string | null;
  orgName: string;
  orgCitySlug: string | null;
  business: VietQrBusinessInfo | null;
  nameMatch: VietQrNameMatch | null;
  cityMatch: VietQrCityMatch | null;
}

export type AdminOrgVietQrLookupResult =
  | { ok: true; data: AdminOrgVietQrComparison }
  | { ok: false; error: string; code: string; statusCode: number };

const VIETNAMESE_LEGAL_NOISE_RE =
  /\b(cong ty|tnhh|co phan|cp|mtv|mot thanh vien|trach nhiem huu han|thuong mai|dich vu|dau tu|tap doan|chi nhanh|vpdd|van phong dai dien|ltd|co|inc|corp|corporation|jsc|llc|viet nam|vietnam|vn)\b/g;

function normalizeCompanyNameForComparison(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stripLegalNoise(normalized: string): string {
  return normalized.replace(VIETNAMESE_LEGAL_NOISE_RE, " ").replace(/\s+/g, " ").trim();
}

function extractCoreTokens(raw: string): string[] {
  const core = stripLegalNoise(normalizeCompanyNameForComparison(raw));
  return core.split(" ").filter((token) => token.length >= 2);
}

/**
 * Deterministically compares an organization's declared name against VietQR legal/short/international names.
 */
export function compareOrgNameWithVietQr(
  orgName: string,
  business: Pick<VietQrBusinessInfo, "legalName" | "shortName" | "internationalName">
): VietQrNameMatch {
  const orgFull = normalizeCompanyNameForComparison(orgName);
  const orgCore = stripLegalNoise(orgFull);
  if (!orgFull) {
    return "mismatch";
  }

  const candidateNames = [
    business.legalName,
    business.shortName,
    business.internationalName,
  ].filter((name): name is string => Boolean(name && name.trim().length > 0));

  for (const candidate of candidateNames) {
    const candFull = normalizeCompanyNameForComparison(candidate);
    const candCore = stripLegalNoise(candFull);
    if (candFull === orgFull || (orgCore && candCore && candCore === orgCore)) {
      return "exact";
    }
  }

  const orgTokens = extractCoreTokens(orgName);
  for (const candidate of candidateNames) {
    const candFull = normalizeCompanyNameForComparison(candidate);
    const candCore = stripLegalNoise(candFull);
    if (
      (orgCore.length >= 3 && candCore.includes(orgCore)) ||
      (candCore.length >= 3 && orgCore.includes(candCore))
    ) {
      return "partial";
    }

    const candTokens = extractCoreTokens(candidate);
    if (orgTokens.length > 0 && candTokens.length > 0) {
      const candSet = new Set(candTokens);
      const overlap = orgTokens.filter((token) => candSet.has(token)).length;
      const minSize = Math.min(orgTokens.length, candTokens.length);
      if (overlap >= 1 && overlap / minSize >= 0.5) {
        return "partial";
      }
    }
  }

  return "mismatch";
}

/**
 * Deterministically compares an organization's `citySlug` with the inferred VietQR city slug.
 */
export function compareOrgCityWithVietQr(
  orgCitySlug: string | null | undefined,
  inferredCitySlug: string | null | undefined
): VietQrCityMatch {
  const left = orgCitySlug?.trim().toLowerCase() || null;
  const right = inferredCitySlug?.trim().toLowerCase() || null;
  if (!left || !right) {
    return "unknown";
  }
  return left === right ? "match" : "mismatch";
}

export interface LookupAdminOrgVietQrDeps {
  checkRateLimitImpl?: (bucket: "vietqr_lookup", key: string) => Promise<RateLimitResult>;
  lookupOptions?: LookupBusinessByTaxCodeOptions;
}

/**
 * Looks up an organization's tax code via VietQR (7d cached, fail-open) for Admin KYB cross-check,
 * computing deterministic `nameMatch` and `cityMatch`.
 */
export async function lookupAdminOrgVietQr(
  params: {
    actorUserId: string;
    organizationId: string;
  },
  deps: LookupAdminOrgVietQrDeps = {}
): Promise<AdminOrgVietQrLookupResult> {
  const parsed = adminOrgVietQrLookupSchema.safeParse({
    organizationId: params.organizationId,
  });
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Mã doanh nghiệp không hợp lệ.",
      code: "VALIDATION_ERROR",
      statusCode: 400,
    };
  }

  const checkRl = deps.checkRateLimitImpl ?? checkRateLimit;
  const rl = await checkRl("vietqr_lookup", `admin:${params.actorUserId}`);
  if (!rl.allowed) {
    return {
      ok: false,
      error: "Đã vượt giới hạn tra cứu VietQR trong giờ qua. Vui lòng thử lại sau ít phút.",
      code: "RATE_LIMITED",
      statusCode: 429,
    };
  }

  const [org] = await db
    .select({
      id: organizations.id,
      name: organizations.name,
      taxCode: organizations.taxCode,
      citySlug: organizations.citySlug,
      deletedAt: organizations.deletedAt,
    })
    .from(organizations)
    .where(eq(organizations.id, parsed.data.organizationId))
    .limit(1);

  if (!org || org.deletedAt !== null) {
    return {
      ok: false,
      error: "Không tìm thấy doanh nghiệp.",
      code: "NOT_FOUND",
      statusCode: 404,
    };
  }

  const trimmedTaxCode = org.taxCode?.trim() || null;
  if (!trimmedTaxCode) {
    return {
      ok: true,
      data: {
        status: "missing_tax_code",
        cached: false,
        orgTaxCode: null,
        orgName: org.name,
        orgCitySlug: org.citySlug,
        business: null,
        nameMatch: null,
        cityMatch: null,
      },
    };
  }

  const lookup = await lookupBusinessByTaxCode(trimmedTaxCode, deps.lookupOptions);
  if (lookup.status === "unavailable") {
    return {
      ok: true,
      data: {
        status: "unavailable",
        cached: false,
        orgTaxCode: trimmedTaxCode,
        orgName: org.name,
        orgCitySlug: org.citySlug,
        business: null,
        nameMatch: null,
        cityMatch: null,
      },
    };
  }

  if (lookup.status === "not_found") {
    return {
      ok: true,
      data: {
        status: "not_found",
        cached: lookup.cached,
        orgTaxCode: trimmedTaxCode,
        orgName: org.name,
        orgCitySlug: org.citySlug,
        business: null,
        nameMatch: null,
        cityMatch: null,
      },
    };
  }

  return {
    ok: true,
    data: {
      status: "found",
      cached: lookup.cached,
      orgTaxCode: trimmedTaxCode,
      orgName: org.name,
      orgCitySlug: org.citySlug,
      business: lookup.business,
      nameMatch: compareOrgNameWithVietQr(org.name, lookup.business),
      cityMatch: compareOrgCityWithVietQr(org.citySlug, lookup.business.inferredCitySlug),
    },
  };
}
