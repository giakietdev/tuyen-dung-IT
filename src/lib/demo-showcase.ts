/**
 * Portfolio Demo & Beta Showcase registry.
 *
 * Real-brand Portfolio Demo entries (e.g. VNG, FPT Software, MoMo, Shopee,
 * Viettel Solutions, Grab) are strictly gated with:
 * - Visible "Demo Portfolio" badges & clear non-official disclaimer banners
 * - `robots: noindex, nofollow` on job/company detail pages
 * - Exclusion from sitemaps and Google Jobs JSON-LD
 *
 * This guarantees the public portfolio site never misleads real job seekers
 * or asks search engines to index simulated postings under third-party brands.
 */

import type { Locale } from "@/lib/i18n";

export const PORTFOLIO_DEMO_ORG_SLUGS: ReadonlySet<string> = new Set([
  "fpt-software",
  "vng-corporation",
  "momo",
  "shopee-vietnam",
  "viettel-solutions",
  "grab-vietnam",
]);

export const LEGACY_SHOWCASE_ORG_SLUGS: ReadonlySet<string> = new Set([
  "techviet-labs",
  "saigoncloud",
  "hanoi-ai-labs",
]);

export const PORTFOLIO_DEMO_BADGE_LABEL = "Demo Portfolio" as const;

export function getPortfolioDemoBadgeLabel(locale: Locale = "vi"): string {
  return locale === "en" ? "Demo" : "Mẫu minh họa";
}

export function isPortfolioDemoOrg(slug: string | null | undefined): boolean {
  if (!slug) {
    return false;
  }
  return PORTFOLIO_DEMO_ORG_SLUGS.has(slug.trim().toLowerCase());
}

export function isShowcaseOrg(slug: string | null | undefined): boolean {
  if (!slug) {
    return false;
  }
  const normalized = slug.trim().toLowerCase();
  return PORTFOLIO_DEMO_ORG_SLUGS.has(normalized) || LEGACY_SHOWCASE_ORG_SLUGS.has(normalized);
}
