import { and, count, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  jobs,
  members,
  organizations,
  reportsFeedbacks,
  users,
  type OrgVerificationStatus,
} from "@/db/schema";
import {
  maxAdminRiskLevel,
  type AdminAiRiskLevel,
  type OrgKybImpersonationMatch,
  type OrgKybOwnerEmailType,
  type OrgKybTaxCodeStatus,
  type OrgKybTier0Flag,
  type OrgKybTier0Summary,
} from "@/features/admin/ai-types";
import {
  extractEmailDomain,
  isDisposableEmailDomain,
  isFreeWebmailDomain,
} from "@/features/workspace/verification/schemas";
import { DISPOSABLE_EMAIL_DOMAINS, FREE_WEBMAIL_DOMAINS } from "@/lib/constants";

const DOMAIN_HOST_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;
const VN_TAX_CODE_RE = /^[0-9]{10}(?:-[0-9]{3})?$/;
const MS_PER_DAY = 86_400_000;
const IMPERSONATION_TRIGRAM_THRESHOLD = 0.55;

const MULTI_LABEL_PUBLIC_SUFFIXES: ReadonlySet<string> = new Set([
  // Vietnam (.vn)
  "com.vn",
  "net.vn",
  "org.vn",
  "edu.vn",
  "gov.vn",
  "biz.vn",
  "int.vn",
  "ac.vn",
  "pro.vn",
  "info.vn",
  "health.vn",
  "name.vn",
  // UK
  "co.uk",
  "org.uk",
  "ac.uk",
  "gov.uk",
  "me.uk",
  // Australia / New Zealand
  "com.au",
  "net.au",
  "org.au",
  "edu.au",
  "gov.au",
  "co.nz",
  "org.nz",
  "net.nz",
  // APAC & Global
  "co.jp",
  "ne.jp",
  "or.jp",
  "ac.jp",
  "go.jp",
  "com.sg",
  "net.sg",
  "org.sg",
  "edu.sg",
  "gov.sg",
  "co.kr",
  "or.kr",
  "ne.kr",
  "go.kr",
  "com.tw",
  "org.tw",
  "net.tw",
  "edu.tw",
  "com.hk",
  "org.hk",
  "edu.hk",
  "com.my",
  "net.my",
  "org.my",
  "co.th",
  "in.th",
  "ac.th",
  "co.id",
  "or.id",
  "web.id",
  "co.in",
  "net.in",
  "org.in",
  "com.br",
  "org.br",
  "net.br",
  "com.cn",
  "net.cn",
  "org.cn",
]);

/**
 * Extracts the registrable apex domain from a URL, email address, or hostname
 * with multi-label public suffix support (`.com.vn`, `.vn`, `.co.uk`, `.com.sg`, etc.).
 * Prevents false-positive subdomain mismatches such as `careers.fpt-software.com.vn` vs `fpt-software.com.vn`.
 */
export function extractRegistrableApexDomain(hostOrUrl: string | null | undefined): string | null {
  if (!hostOrUrl || typeof hostOrUrl !== "string") {
    return null;
  }

  let candidate = hostOrUrl.trim().toLowerCase();
  if (!candidate) {
    return null;
  }

  if (candidate.includes("@")) {
    const atIdx = candidate.lastIndexOf("@");
    candidate = candidate.slice(atIdx + 1).trim();
  } else if (candidate.includes("://")) {
    try {
      candidate = new URL(candidate).hostname.toLowerCase();
    } catch {
      return null;
    }
  } else if (candidate.includes("/")) {
    candidate = candidate.split("/")[0]?.trim() ?? "";
  }

  candidate = candidate.replace(/:\d+$/, "").replace(/^www\./, "").replace(/\.+$/, "");
  if (!candidate || candidate.length > 253 || !DOMAIN_HOST_RE.test(candidate)) {
    return null;
  }

  const labels = candidate.split(".");
  if (labels.length < 2) {
    return null;
  }

  const lastTwo = `${labels[labels.length - 2]}.${labels[labels.length - 1]}`;
  if (MULTI_LABEL_PUBLIC_SUFFIXES.has(lastTwo)) {
    if (labels.length < 3) {
      return null;
    }
    return `${labels[labels.length - 3]}.${lastTwo}`;
  }

  return lastTwo;
}

export interface OrgKybBatchInput {
  id: string;
  name: string;
  websiteUrl: string | null;
  taxCode: string | null;
  verifiedEmailDomains: string[];
  previousNames?: string[] | null;
  verificationStatus: OrgVerificationStatus;
  owner?: {
    id?: string | null;
    email?: string | null;
    createdAt?: Date | null;
    emailVerified?: boolean | null;
  } | null;
}

function classifyOwnerEmailDomainType(email: string | null | undefined): OrgKybOwnerEmailType {
  if (!email) {
    return "unknown";
  }
  const domain = extractEmailDomain(email);
  if (!domain) {
    return "unknown";
  }
  if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) {
    return "disposable";
  }
  if (FREE_WEBMAIL_DOMAINS.has(domain)) {
    return "free_webmail";
  }
  return "corporate";
}

function classifyTaxCodeStatus(
  rawTaxCode: string | null | undefined,
  duplicateTotal: number,
  duplicateBanned: number
): OrgKybTaxCodeStatus {
  const trimmed = rawTaxCode?.trim() ?? "";
  if (!trimmed) {
    return "missing";
  }
  if (!VN_TAX_CODE_RE.test(trimmed)) {
    return "invalid_format";
  }
  if (duplicateBanned > 0) {
    return "duplicate_banned_org";
  }
  if (duplicateTotal > 0) {
    return "duplicate_active_org";
  }
  return "valid_format";
}

function isRiskyOrgState(status: OrgVerificationStatus, bannedAt: Date | null): boolean {
  return bannedAt !== null || status === "suspended" || status === "rejected";
}

interface BatchSqlSignals {
  shellFarmLinkedByOrg: Map<string, { total: number; banned: number }>;
  duplicateTaxByOrg: Map<string, { total: number; banned: number }>;
  rejectedJobsByOrg: Map<string, number>;
  openReportsByOrg: Map<string, number>;
}

function countShellFarmLinksForOrg(
  orgId: string,
  userIds: ReadonlySet<string>,
  membershipsByUser: ReadonlyMap<string, ReadonlyArray<{ organizationId: string; risky: boolean }>>
): { total: number; banned: number } {
  const linkedOtherOrgs = new Map<string, boolean>();
  for (const userId of userIds) {
    const userOrgs = membershipsByUser.get(userId) ?? [];
    for (const item of userOrgs) {
      if (item.organizationId === orgId) {
        continue;
      }
      const prev = linkedOtherOrgs.get(item.organizationId) ?? false;
      linkedOtherOrgs.set(item.organizationId, prev || item.risky);
    }
  }

  let bannedCount = 0;
  for (const risky of linkedOtherOrgs.values()) {
    if (risky) {
      bannedCount += 1;
    }
  }

  return {
    total: linkedOtherOrgs.size,
    banned: bannedCount,
  };
}

async function fetchBatchKybSqlSignals(orgs: readonly OrgKybBatchInput[]): Promise<BatchSqlSignals> {
  const orgIds = orgs.map((org) => org.id);
  const shellFarmLinkedByOrg = new Map<string, { total: number; banned: number }>();
  const duplicateTaxByOrg = new Map<string, { total: number; banned: number }>();
  const rejectedJobsByOrg = new Map<string, number>();
  const openReportsByOrg = new Map<string, number>();

  // 1. Multi-Org Shell Farm via `idx_members_user_id`
  const currentOrgAdminRows = await db
    .select({
      organizationId: members.organizationId,
      userId: members.userId,
    })
    .from(members)
    .where(
      and(
        inArray(members.organizationId, orgIds),
        inArray(members.role, ["owner", "company_admin"])
      )
    );

  const adminUsersByOrg = new Map<string, Set<string>>();
  const allAdminUserIds = new Set<string>();
  for (const row of currentOrgAdminRows) {
    let set = adminUsersByOrg.get(row.organizationId);
    if (!set) {
      set = new Set<string>();
      adminUsersByOrg.set(row.organizationId, set);
    }
    set.add(row.userId);
    allAdminUserIds.add(row.userId);
  }
  for (const org of orgs) {
    if (org.owner?.id) {
      let set = adminUsersByOrg.get(org.id);
      if (!set) {
        set = new Set<string>();
        adminUsersByOrg.set(org.id, set);
      }
      set.add(org.owner.id);
      allAdminUserIds.add(org.owner.id);
    }
  }

  if (allAdminUserIds.size > 0) {
    const linkedRows = await db
      .select({
        userId: members.userId,
        organizationId: members.organizationId,
        verificationStatus: organizations.verificationStatus,
        bannedAt: organizations.bannedAt,
      })
      .from(members)
      .innerJoin(organizations, eq(organizations.id, members.organizationId))
      .where(
        and(
          inArray(members.userId, Array.from(allAdminUserIds)),
          inArray(members.role, ["owner", "company_admin"]),
          isNull(organizations.deletedAt)
        )
      );

    const membershipsByUser = new Map<
      string,
      Array<{ organizationId: string; risky: boolean }>
    >();
    for (const row of linkedRows) {
      const list = membershipsByUser.get(row.userId) ?? [];
      list.push({
        organizationId: row.organizationId,
        risky: isRiskyOrgState(row.verificationStatus, row.bannedAt),
      });
      membershipsByUser.set(row.userId, list);
    }

    for (const org of orgs) {
      const userIds = adminUsersByOrg.get(org.id);
      if (!userIds || userIds.size === 0) {
        continue;
      }
      shellFarmLinkedByOrg.set(
        org.id,
        countShellFarmLinksForOrg(org.id, userIds, membershipsByUser)
      );
    }
  }

  // 2. Duplicate MST across non-deleted organizations
  const taxCodes = Array.from(
    new Set(
      orgs
        .map((org) => org.taxCode?.trim() ?? "")
        .filter((code) => code.length > 0 && VN_TAX_CODE_RE.test(code))
    )
  );

  if (taxCodes.length > 0) {
    const taxMatches = await db
      .select({
        id: organizations.id,
        taxCode: organizations.taxCode,
        verificationStatus: organizations.verificationStatus,
        bannedAt: organizations.bannedAt,
      })
      .from(organizations)
      .where(and(inArray(organizations.taxCode, taxCodes), isNull(organizations.deletedAt)));

    const matchesByCode = new Map<string, typeof taxMatches>();
    for (const match of taxMatches) {
      const key = match.taxCode?.trim();
      if (!key) continue;
      const bucket = matchesByCode.get(key) ?? [];
      bucket.push(match);
      matchesByCode.set(key, bucket);
    }

    for (const org of orgs) {
      const code = org.taxCode?.trim();
      if (!code) continue;
      const others = (matchesByCode.get(code) ?? []).filter((m) => m.id !== org.id);
      const banned = others.filter((m) => isRiskyOrgState(m.verificationStatus, m.bannedAt)).length;
      duplicateTaxByOrg.set(org.id, { total: others.length, banned });
    }
  }

  // 3. Rejected/admin-hidden jobs count + open/in_review reports count (org + org's jobs)
  const [rejectedJobRows, directOrgReportRows, jobReportRows] = await Promise.all([
    db
      .select({
        organizationId: jobs.organizationId,
        total: count(),
      })
      .from(jobs)
      .where(
        and(
          inArray(jobs.organizationId, orgIds),
          isNull(jobs.deletedAt),
          or(
            eq(jobs.status, "rejected_moderation"),
            and(eq(jobs.status, "paused"), eq(jobs.pausedByEmployer, false))
          )
        )
      )
      .groupBy(jobs.organizationId),
    db
      .select({
        organizationId: reportsFeedbacks.targetId,
        total: count(),
      })
      .from(reportsFeedbacks)
      .where(
        and(
          eq(reportsFeedbacks.targetType, "organization"),
          inArray(reportsFeedbacks.targetId, orgIds),
          inArray(reportsFeedbacks.status, ["open", "in_review"])
        )
      )
      .groupBy(reportsFeedbacks.targetId),
    db
      .select({
        organizationId: jobs.organizationId,
        total: count(),
      })
      .from(reportsFeedbacks)
      .innerJoin(jobs, eq(jobs.id, reportsFeedbacks.targetId))
      .where(
        and(
          eq(reportsFeedbacks.targetType, "job"),
          inArray(jobs.organizationId, orgIds),
          inArray(reportsFeedbacks.status, ["open", "in_review"])
        )
      )
      .groupBy(jobs.organizationId),
  ]);

  for (const row of rejectedJobRows) {
    rejectedJobsByOrg.set(row.organizationId, Number(row.total ?? 0));
  }
  for (const row of directOrgReportRows) {
    if (row.organizationId) {
      openReportsByOrg.set(
        row.organizationId,
        (openReportsByOrg.get(row.organizationId) ?? 0) + Number(row.total ?? 0)
      );
    }
  }
  for (const row of jobReportRows) {
    openReportsByOrg.set(
      row.organizationId,
      (openReportsByOrg.get(row.organizationId) ?? 0) + Number(row.total ?? 0)
    );
  }

  return {
    shellFarmLinkedByOrg,
    duplicateTaxByOrg,
    rejectedJobsByOrg,
    openReportsByOrg,
  };
}

function buildOrgKybSummary(
  org: OrgKybBatchInput,
  signals: BatchSqlSignals,
  impersonationMatches: OrgKybImpersonationMatch[],
  now: Date
): OrgKybTier0Summary {
  const shellFarm = signals.shellFarmLinkedByOrg.get(org.id) ?? { total: 0, banned: 0 };
  const dupTax = signals.duplicateTaxByOrg.get(org.id) ?? { total: 0, banned: 0 };
  const rejectedOrHiddenJobsCount = signals.rejectedJobsByOrg.get(org.id) ?? 0;
  const openReportsCount = signals.openReportsByOrg.get(org.id) ?? 0;
  const previousNamesCount = (org.previousNames ?? []).length;

  const taxCodeStatus = classifyTaxCodeStatus(org.taxCode, dupTax.total, dupTax.banned);
  const ownerEmailDomainType = classifyOwnerEmailDomainType(org.owner?.email);
  const ownerAccountAgeDays = org.owner?.createdAt
    ? Math.max(0, Math.floor((now.getTime() - org.owner.createdAt.getTime()) / MS_PER_DAY))
    : null;
  const ownerEmailVerified =
    typeof org.owner?.emailVerified === "boolean" ? org.owner.emailVerified : null;

  const normalizedVerifiedDomains = (org.verifiedEmailDomains ?? [])
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
  const hasVerifiedDomain = normalizedVerifiedDomains.length > 0;
  const hasDisposableOrWebmailVerifiedDomain = normalizedVerifiedDomains.some(
    (d) => isFreeWebmailDomain(d) || isDisposableEmailDomain(d)
  );

  const websiteApexDomain = extractRegistrableApexDomain(org.websiteUrl);
  const verifiedApexDomains = Array.from(
    new Set(
      normalizedVerifiedDomains
        .map((d) => extractRegistrableApexDomain(d))
        .filter((d): d is string => Boolean(d))
    )
  );
  const websiteDomainMismatch = Boolean(
    websiteApexDomain &&
      verifiedApexDomains.length > 0 &&
      !verifiedApexDomains.includes(websiteApexDomain)
  );

  const flags: OrgKybTier0Flag[] = [];
  let deterministicFloor: AdminAiRiskLevel = "low";

  if (shellFarm.banned > 0) {
    flags.push({
      code: "linked_to_suspended_org",
      label: `Shell Farm: liên kết ${shellFarm.banned} org bị khóa/từ chối`,
      severity: "critical",
    });
    deterministicFloor = maxAdminRiskLevel(deterministicFloor, "critical");
  } else if (shellFarm.total >= 2) {
    flags.push({
      code: "multi_org_owner",
      label: `Quản trị cùng lúc ${shellFarm.total + 1} tổ chức`,
      severity: "warning",
    });
    deterministicFloor = maxAdminRiskLevel(deterministicFloor, "medium");
  }

  if (taxCodeStatus === "duplicate_banned_org") {
    flags.push({
      code: "duplicate_tax_code_with_banned_org",
      label: `Trùng MST với ${dupTax.banned} org bị khóa/từ chối`,
      severity: "critical",
    });
    deterministicFloor = maxAdminRiskLevel(deterministicFloor, "critical");
  } else if (taxCodeStatus === "duplicate_active_org") {
    flags.push({
      code: "duplicate_tax_code",
      label: `Trùng MST với ${dupTax.total} tổ chức khác`,
      severity: "high",
    });
    deterministicFloor = maxAdminRiskLevel(deterministicFloor, "high");
  } else if (taxCodeStatus === "invalid_format") {
    flags.push({
      code: "invalid_tax_code_format",
      label: "Định dạng MST không chuẩn",
      severity: "warning",
    });
    deterministicFloor = maxAdminRiskLevel(deterministicFloor, "medium");
  }

  if (hasDisposableOrWebmailVerifiedDomain) {
    flags.push({
      code: "disposable_verified_domain",
      label: "Tên miền xác minh là webmail/email tạm",
      severity: "high",
    });
    deterministicFloor = maxAdminRiskLevel(deterministicFloor, "high");
  }

  if (ownerEmailDomainType === "disposable") {
    flags.push({
      code: "disposable_owner_email",
      label: "Owner dùng email tạm thời (dùng 1 lần)",
      severity: "high",
    });
    deterministicFloor = maxAdminRiskLevel(deterministicFloor, "high");
  } else if (ownerEmailDomainType === "free_webmail" && !hasVerifiedDomain) {
    flags.push({
      code: "free_webmail_unverified",
      label: "Owner dùng webmail cá nhân & chưa xác minh domain",
      severity: "warning",
    });
    deterministicFloor = maxAdminRiskLevel(deterministicFloor, "medium");
  }

  if (ownerAccountAgeDays !== null && ownerAccountAgeDays < 3) {
    flags.push({
      code: "new_owner_account",
      label: `Tài khoản owner mới (${ownerAccountAgeDays} ngày)`,
      severity: "warning",
    });
    deterministicFloor = maxAdminRiskLevel(deterministicFloor, "medium");
  }

  if (ownerEmailVerified === false) {
    flags.push({
      code: "owner_email_unverified",
      label: "Email owner chưa xác thực",
      severity: "warning",
    });
    deterministicFloor = maxAdminRiskLevel(deterministicFloor, "medium");
  }

  // Strictly warning severity: conglomerates may legitimately operate across multiple apex domains.
  if (websiteDomainMismatch) {
    flags.push({
      code: "website_domain_mismatch",
      label: "Website khác apex domain với email đã xác minh",
      severity: "warning",
      detail: `${websiteApexDomain} ≠ ${verifiedApexDomains.join(", ")}`,
    });
  }

  if (rejectedOrHiddenJobsCount >= 2) {
    flags.push({
      code: "repeat_rejected_jobs",
      label: `${rejectedOrHiddenJobsCount} tin từng bị từ chối/tạm ẩn`,
      severity: "high",
    });
    deterministicFloor = maxAdminRiskLevel(deterministicFloor, "high");
  } else if (rejectedOrHiddenJobsCount === 1) {
    flags.push({
      code: "has_rejected_job",
      label: "1 tin từng bị từ chối/tạm ẩn",
      severity: "warning",
    });
    deterministicFloor = maxAdminRiskLevel(deterministicFloor, "medium");
  }

  if (openReportsCount >= 3) {
    flags.push({
      code: "high_open_reports",
      label: `${openReportsCount} báo cáo đang mở`,
      severity: "high",
    });
    deterministicFloor = maxAdminRiskLevel(deterministicFloor, "high");
  } else if (openReportsCount >= 1) {
    flags.push({
      code: "has_open_reports",
      label: `${openReportsCount} báo cáo đang mở`,
      severity: "warning",
    });
    deterministicFloor = maxAdminRiskLevel(deterministicFloor, "medium");
  }

  if (previousNamesCount >= 2) {
    flags.push({
      code: "frequent_name_changes",
      label: `Đã đổi tên công ty ${previousNamesCount} lần`,
      severity: "warning",
    });
    deterministicFloor = maxAdminRiskLevel(deterministicFloor, "medium");
  }

  if (impersonationMatches.length > 0) {
    const topMatch = impersonationMatches[0]!;
    flags.push({
      code: "suspected_brand_impersonation",
      label: `Tên gần giống DN đã xác thực: ${topMatch.name} (${Math.round(topMatch.similarity * 100)}%)`,
      severity: "high",
    });
    deterministicFloor = maxAdminRiskLevel(deterministicFloor, "high");
  }

  return {
    deterministicFloor,
    taxCodeStatus,
    ownerEmailDomainType,
    ownerAccountAgeDays,
    ownerEmailVerified,
    hasVerifiedDomain,
    hasDisposableOrWebmailVerifiedDomain,
    websiteApexDomain,
    verifiedApexDomains,
    websiteDomainMismatch,
    shellFarmLinkedOrgCount: shellFarm.total,
    shellFarmLinkedBannedOrgCount: shellFarm.banned,
    duplicateTaxCodeOrgCount: dupTax.total,
    duplicateTaxCodeBannedOrgCount: dupTax.banned,
    rejectedOrHiddenJobsCount,
    openReportsCount,
    previousNamesCount,
    impersonationMatches,
    flags,
  };
}

/**
 * Computes Tier-0 deterministic KYB risk summaries for a page of organizations
 * using 3 index-backed batch SQL queries (<20ms, 0 LLM tokens).
 */
export async function computeOrgKybTier0ForBatch(
  orgs: readonly OrgKybBatchInput[],
  options: { now?: Date } = {}
): Promise<Map<string, OrgKybTier0Summary>> {
  const result = new Map<string, OrgKybTier0Summary>();
  if (orgs.length === 0) {
    return result;
  }

  const now = options.now ?? new Date();
  const sqlSignals = await fetchBatchKybSqlSignals(orgs);

  for (const org of orgs) {
    result.set(org.id, buildOrgKybSummary(org, sqlSignals, [], now));
  }

  return result;
}

/**
 * Computes full Tier-0 KYB summary for a single organization including `pg_trgm`
 * brand impersonation detection (`similarity >= 0.55`) against verified organizations.
 * Intended for On-Demand KYB AI Brief.
 */
export async function computeOrgKybTier0ForSingleOrg(
  organizationId: string,
  options: { now?: Date } = {}
): Promise<OrgKybTier0Summary | null> {
  const now = options.now ?? new Date();

  const [org] = await db
    .select({
      id: organizations.id,
      name: organizations.name,
      websiteUrl: organizations.websiteUrl,
      taxCode: organizations.taxCode,
      verifiedEmailDomains: organizations.verifiedEmailDomains,
      previousNames: organizations.previousNames,
      verificationStatus: organizations.verificationStatus,
    })
    .from(organizations)
    .where(and(eq(organizations.id, organizationId), isNull(organizations.deletedAt)))
    .limit(1);

  if (!org) {
    return null;
  }

  const [ownerRow] = await db
    .select({
      id: users.id,
      email: users.email,
      createdAt: users.createdAt,
      emailVerified: users.emailVerified,
    })
    .from(members)
    .innerJoin(users, eq(users.id, members.userId))
    .where(
      and(
        eq(members.organizationId, org.id),
        eq(members.role, "owner"),
        isNull(users.deletedAt)
      )
    )
    .limit(1);

  const input: OrgKybBatchInput = {
    id: org.id,
    name: org.name,
    websiteUrl: org.websiteUrl,
    taxCode: org.taxCode,
    verifiedEmailDomains: org.verifiedEmailDomains,
    previousNames: org.previousNames,
    verificationStatus: org.verificationStatus,
    owner: ownerRow
      ? {
          id: ownerRow.id,
          email: ownerRow.email,
          createdAt: ownerRow.createdAt,
          emailVerified: ownerRow.emailVerified,
        }
      : null,
  };

  const [sqlSignals, impersonationRows] = await Promise.all([
    fetchBatchKybSqlSignals([input]),
    db
      .select({
        organizationId: organizations.id,
        name: organizations.name,
        slug: organizations.slug,
        similarity: sql<number>`similarity(public.f_unaccent_vn(${organizations.name}), public.f_unaccent_vn(${org.name}))::double precision`,
      })
      .from(organizations)
      .where(
        and(
          ne(organizations.id, org.id),
          eq(organizations.verificationStatus, "verified"),
          isNull(organizations.bannedAt),
          isNull(organizations.deletedAt),
          sql`similarity(public.f_unaccent_vn(${organizations.name}), public.f_unaccent_vn(${org.name})) >= ${IMPERSONATION_TRIGRAM_THRESHOLD}`
        )
      )
      .orderBy(
        desc(
          sql`similarity(public.f_unaccent_vn(${organizations.name}), public.f_unaccent_vn(${org.name}))`
        )
      )
      .limit(5),
  ]);

  const impersonationMatches: OrgKybImpersonationMatch[] = impersonationRows.map((row) => ({
    organizationId: row.organizationId,
    name: row.name,
    slug: row.slug,
    similarity: Number(Number(row.similarity ?? 0).toFixed(3)),
  }));

  return buildOrgKybSummary(input, sqlSignals, impersonationMatches, now);
}
