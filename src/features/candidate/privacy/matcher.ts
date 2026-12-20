import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  candidateBlockedCompanies,
  candidateBlockedDomains,
  members,
  organizations,
} from "@/db/schema";
import { DISPOSABLE_EMAIL_DOMAINS, FREE_WEBMAIL_DOMAINS } from "@/lib/constants";

export type DbLike = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

const DOMAIN_REGEX = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

/**
 * Normalizes an email address, URL, or bare hostname into a lowercase corporate domain
 * (stripping leading `www.`). Returns `null` if invalid.
 */
export function normalizeEmailDomain(raw: string): string | null {
  if (!raw || typeof raw !== "string") {
    return null;
  }

  let candidate = raw.trim().toLowerCase();
  if (!candidate) {
    return null;
  }

  if (candidate.includes("@")) {
    const parts = candidate.split("@");
    if (parts.length !== 2 || !parts[1]) {
      return null;
    }
    candidate = parts[1].trim();
  } else if (candidate.includes("://")) {
    try {
      const parsed = new URL(candidate);
      candidate = parsed.hostname.toLowerCase();
    } catch {
      return null;
    }
  } else if (candidate.includes("/")) {
    candidate = candidate.split("/")[0]?.trim() ?? "";
  }

  candidate = candidate.replace(/^www\./, "").replace(/\.+$/, "");
  if (!candidate || candidate.length > 253 || !DOMAIN_REGEX.test(candidate)) {
    return null;
  }

  return candidate;
}

/**
 * Computes the normalized non-free corporate domain set for an organization from:
 * 1) `organizations.verifiedEmailDomains`
 * 2) `members.workEmailDomain`
 * 3) hostname of `organizations.websiteUrl` (stripped `www.`)
 */
export async function getOrganizationMatchDomains(
  organizationId: string,
  tx: DbLike = db
): Promise<string[]> {
  const [org] = await tx
    .select({
      verifiedEmailDomains: organizations.verifiedEmailDomains,
      websiteUrl: organizations.websiteUrl,
    })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1);

  if (!org) {
    return [];
  }

  const memberRows = await tx
    .select({ workEmailDomain: members.workEmailDomain })
    .from(members)
    .where(eq(members.organizationId, organizationId));

  const domainSet = new Set<string>();
  const addIfCorporate = (raw: string | null | undefined) => {
    if (!raw) return;
    const normalized = normalizeEmailDomain(raw);
    if (
      normalized &&
      !FREE_WEBMAIL_DOMAINS.has(normalized) &&
      !DISPOSABLE_EMAIL_DOMAINS.has(normalized)
    ) {
      domainSet.add(normalized);
    }
  };

  for (const domain of org.verifiedEmailDomains ?? []) {
    addIfCorporate(domain);
  }
  addIfCorporate(org.websiteUrl);
  for (const row of memberRows) {
    addIfCorporate(row.workEmailDomain);
  }

  return Array.from(domainSet).sort();
}

export interface CandidateBlockCheckResult {
  blocked: boolean;
  reason: "company" | "domain" | null;
  matchedDomain: string | null;
}

/**
 * Checks whether a candidate has blocked an organization either directly by org ID
 * or indirectly by any of the organization's corporate domains.
 */
export async function checkCandidateBlocksOrganization(
  candidateUserId: string,
  organizationId: string,
  tx: DbLike = db
): Promise<CandidateBlockCheckResult> {
  const [companyBlock] = await tx
    .select({ organizationId: candidateBlockedCompanies.organizationId })
    .from(candidateBlockedCompanies)
    .where(
      and(
        eq(candidateBlockedCompanies.candidateUserId, candidateUserId),
        eq(candidateBlockedCompanies.organizationId, organizationId)
      )
    )
    .limit(1);

  if (companyBlock) {
    return { blocked: true, reason: "company", matchedDomain: null };
  }

  const orgDomains = await getOrganizationMatchDomains(organizationId, tx);
  if (orgDomains.length === 0) {
    return { blocked: false, reason: null, matchedDomain: null };
  }

  const [domainBlock] = await tx
    .select({ emailDomain: candidateBlockedDomains.emailDomain })
    .from(candidateBlockedDomains)
    .where(
      and(
        eq(candidateBlockedDomains.candidateUserId, candidateUserId),
        inArray(candidateBlockedDomains.emailDomain, orgDomains)
      )
    )
    .limit(1);

  if (domainBlock) {
    return {
      blocked: true,
      reason: "domain",
      matchedDomain: domainBlock.emailDomain,
    };
  }

  return { blocked: false, reason: null, matchedDomain: null };
}

/**
 * Finds all non-deleted organization IDs whose verified email domains, member work email domains,
 * or website hostname match the given corporate domain.
 */
export async function findOrganizationIdsMatchingDomain(
  domain: string,
  tx: DbLike = db
): Promise<string[]> {
  const normalized = normalizeEmailDomain(domain);
  if (
    !normalized ||
    FREE_WEBMAIL_DOMAINS.has(normalized) ||
    DISPOSABLE_EMAIL_DOMAINS.has(normalized)
  ) {
    return [];
  }

  const likePattern = `%${normalized}%`;

  const matchedOrgs = await tx
    .select({
      id: organizations.id,
      verifiedEmailDomains: organizations.verifiedEmailDomains,
      websiteUrl: organizations.websiteUrl,
    })
    .from(organizations)
    .where(
      and(
        isNull(organizations.deletedAt),
        or(
          sql`${normalized} = ANY(${organizations.verifiedEmailDomains})`,
          sql`lower(${organizations.websiteUrl}) LIKE ${likePattern}`
        )
      )
    );

  const memberMatches = await tx
    .select({ organizationId: members.organizationId })
    .from(members)
    .innerJoin(organizations, eq(members.organizationId, organizations.id))
    .where(
      and(
        isNull(organizations.deletedAt),
        sql`lower(${members.workEmailDomain}) = ${normalized}`
      )
    );

  const ids = new Set<string>();
  for (const org of matchedOrgs) {
    const hasVerified = (org.verifiedEmailDomains ?? []).some(
      (d) => normalizeEmailDomain(d) === normalized
    );
    const websiteDomain = org.websiteUrl ? normalizeEmailDomain(org.websiteUrl) : null;
    if (hasVerified || websiteDomain === normalized) {
      ids.add(org.id);
    }
  }
  for (const row of memberMatches) {
    ids.add(row.organizationId);
  }

  return Array.from(ids);
}
