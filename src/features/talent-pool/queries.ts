import crypto from "node:crypto";
import {
  and,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { db } from "@/db";
import {
  candidateBlockedCompanies,
  candidateBlockedDomains,
  candidateProfiles,
  jobs,
  organizations,
  skills,
  talentInvites,
  users,
} from "@/db/schema";
import type { OrgAccessContext } from "@/features/auth/guards";
import {
  getOrganizationMatchDomains,
  type DbLike,
} from "@/features/candidate/privacy/matcher";
import {
  getInFlightFreezeStatus,
  type InFlightFreezeReasonCode,
} from "@/features/moderation/in-flight-guard";
import {
  TALENT_POOL_ROLES,
  TalentPoolServiceError,
  talentPoolSearchSchema,
  type AnonymizedTalentCard,
  type AnonymizedTalentOrgInviteState,
  type AnonymizedTalentSkill,
  type CandidateTalentInviteItem as BaseCandidateTalentInviteItem,
  type DailyTalentInviteQuota,
  type OrgSentTalentInviteItem,
  type TalentPoolRole,
  type TalentPoolSearchInput,
  type TalentPoolSearchResult,
} from "@/features/talent-pool/schemas";
import { COOLDOWN_DAYS, DAILY_TALENT_INVITE_CAP } from "@/lib/constants";
import { getServerEnv } from "@/lib/env";
import { redactCvPii } from "@/lib/pii-redactor";

export interface CandidateTalentInviteItem extends BaseCandidateTalentInviteItem {
  isFrozenByModeration: boolean;
  moderationFreezeReasonCode: InFlightFreezeReasonCode | null;
  moderationFreezeMessage: string | null;
}

export { TALENT_POOL_ROLES, TalentPoolServiceError };
export type {
  AnonymizedTalentCard,
  AnonymizedTalentOrgInviteState,
  AnonymizedTalentSkill,
  DailyTalentInviteQuota,
  OrgSentTalentInviteItem,
  TalentPoolSearchInput,
  TalentPoolSearchResult,
};

const COOLDOWN_MS = COOLDOWN_DAYS * 24 * 60 * 60 * 1000;

export function assertTalentPoolRole(ctx: OrgAccessContext): void {
  if (!(TALENT_POOL_ROLES as readonly string[]).includes(ctx.member.role as TalentPoolRole)) {
    throw new TalentPoolServiceError(
      "Vai trò của bạn không có quyền truy cập Talent Pool.",
      403,
      "FORBIDDEN"
    );
  }
}

export function assertTalentPoolVerifiedOrg(ctx: OrgAccessContext): void {
  assertTalentPoolRole(ctx);
  if (ctx.organization.verificationStatus !== "verified") {
    throw new TalentPoolServiceError(
      "Doanh nghiệp cần hoàn tất xác thực trước khi tìm kiếm Talent Pool hoặc gửi lời mời.",
      403,
      "ORG_NOT_VERIFIED"
    );
  }
}

/**
 * Generates a deterministic, non-reversible anonymized label (`Ứng viên #XXXXXX`)
 * using HMAC-SHA256 so HR cannot correlate candidates across external datasets.
 */
export function formatAnonymizedCandidateLabel(candidateUserId: string): string {
  const hash = crypto
    .createHmac("sha256", getServerEnv().BETTER_AUTH_SECRET)
    .update(`talent-pool:${candidateUserId}`)
    .digest("hex")
    .slice(0, 6)
    .toUpperCase();
  return `Ứng viên #${hash}`;
}

/**
 * SQL expression for the start of the current `Asia/Ho_Chi_Minh` calendar day as timestamptz.
 */
export function vietnamDayStartSql(now: Date): SQL {
  const nowIso = now.toISOString();
  return sql`(date_trunc('day', ${nowIso}::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'Asia/Ho_Chi_Minh')`;
}

/**
 * Lazily transitions any `pending` talent invites past `expires_at` into `expired`.
 */
export async function expireStaleTalentInvites(
  scope: { organizationId?: string; candidateUserId?: string },
  now: Date = new Date(),
  tx: DbLike = db
): Promise<number> {
  const conditions: SQL[] = [
    eq(talentInvites.status, "pending"),
    lte(talentInvites.expiresAt, now),
  ];

  if (scope.organizationId) {
    conditions.push(eq(talentInvites.organizationId, scope.organizationId));
  }
  if (scope.candidateUserId) {
    conditions.push(eq(talentInvites.candidateUserId, scope.candidateUserId));
  }

  const expired = await tx
    .update(talentInvites)
    .set({ status: "expired" })
    .where(and(...conditions))
    .returning({ id: talentInvites.id });

  return expired.length;
}

/**
 * Computes an organization's Talent Pool invite quota for the current `Asia/Ho_Chi_Minh` day.
 */
export async function getOrgDailyInviteQuota(
  organizationId: string,
  now: Date = new Date(),
  tx: DbLike = db
): Promise<DailyTalentInviteQuota> {
  const [org] = await tx
    .select({ dailyTalentInviteCap: organizations.dailyTalentInviteCap })
    .from(organizations)
    .where(and(eq(organizations.id, organizationId), isNull(organizations.deletedAt)))
    .limit(1);

  const cap = org?.dailyTalentInviteCap ?? DAILY_TALENT_INVITE_CAP;
  const dayStart = vietnamDayStartSql(now);

  const [row] = await tx
    .select({ total: count() })
    .from(talentInvites)
    .where(
      and(
        eq(talentInvites.organizationId, organizationId),
        gte(talentInvites.createdAt, dayStart)
      )
    );

  const used = Number(row?.total ?? 0);
  return {
    used,
    cap,
    remaining: Math.max(0, cap - used),
  };
}

function escapeSqlLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function extractRawSkills(
  skillsJson: Record<string, unknown>[] | null
): Array<{ slug: string; fallbackName: string; level: string | null; years: number | null }> {
  if (!Array.isArray(skillsJson)) {
    return [];
  }

  const parsed: Array<{
    slug: string;
    fallbackName: string;
    level: string | null;
    years: number | null;
  }> = [];

  for (const entry of skillsJson) {
    if (!entry || typeof entry !== "object") {
      continue;
    }
    const rawSlug =
      typeof entry.slug === "string"
        ? entry.slug
        : typeof entry.canonicalSlug === "string"
          ? entry.canonicalSlug
          : typeof entry.name === "string"
            ? entry.name
            : "";
    const slug = rawSlug.trim().toLowerCase();
    if (!slug) {
      continue;
    }
    const fallbackName =
      typeof entry.name === "string" && entry.name.trim() ? entry.name.trim() : slug;
    const level =
      typeof entry.level === "string" && entry.level.trim() ? entry.level.trim() : null;
    const years =
      typeof entry.years === "number" && Number.isFinite(entry.years) ? entry.years : null;

    parsed.push({ slug, fallbackName, level, years });
  }

  return parsed;
}

function resolveCandidateInviteState(
  invites: ReadonlyArray<{
    id: string;
    status: string;
    expiresAt: Date;
    respondedAt: Date | null;
    createdAt: Date;
  }>,
  now: Date
): AnonymizedTalentOrgInviteState {
  const pending = invites.find((item) => item.status === "pending" && item.expiresAt > now);
  if (pending) {
    return { status: "pending", inviteId: pending.id, cooldownUntil: null };
  }

  const accepted = invites.find((item) => item.status === "accepted");
  if (accepted) {
    return { status: "accepted", inviteId: accepted.id, cooldownUntil: null };
  }

  const cooldownCutoffMs = now.getTime() - COOLDOWN_MS;
  let latestCooldownEndMs = 0;

  for (const invite of invites) {
    if (invite.status === "declined") {
      const anchorMs = (invite.respondedAt ?? invite.createdAt).getTime();
      if (anchorMs > cooldownCutoffMs) {
        latestCooldownEndMs = Math.max(latestCooldownEndMs, anchorMs + COOLDOWN_MS);
      }
    } else if (invite.status === "expired") {
      const anchorMs = (invite.respondedAt ?? invite.expiresAt).getTime();
      if (anchorMs > cooldownCutoffMs) {
        latestCooldownEndMs = Math.max(latestCooldownEndMs, anchorMs + COOLDOWN_MS);
      }
    }
  }

  if (latestCooldownEndMs > now.getTime()) {
    return {
      status: "cooldown",
      inviteId: null,
      cooldownUntil: new Date(latestCooldownEndMs),
    };
  }

  return { status: null, inviteId: null, cooldownUntil: null };
}

/**
 * Searches anonymized open-to-work IT candidates for a verified organization.
 * Enforces SQL `NOT EXISTS` privacy exclusion by both `candidate_blocked_companies`
 * and `candidate_blocked_domains` (matching all corporate domains of the org).
 * Strictly excludes all candidate PII (name, email, phone, avatar, personal URLs).
 */
export async function searchAnonymizedTalentPool(
  ctx: OrgAccessContext,
  rawFilters: TalentPoolSearchInput = {},
  options: { now?: Date } = {}
): Promise<TalentPoolSearchResult> {
  assertTalentPoolVerifiedOrg(ctx);

  const parsed = talentPoolSearchSchema.safeParse(rawFilters);
  if (!parsed.success) {
    throw new TalentPoolServiceError(
      parsed.error.issues[0]?.message ?? "Bộ lọc tìm kiếm Talent Pool không hợp lệ.",
      400,
      "VALIDATION_ERROR"
    );
  }

  const filters = parsed.data;
  const now = options.now ?? new Date();

  await expireStaleTalentInvites({ organizationId: ctx.organization.id }, now);

  const orgDomains = await getOrganizationMatchDomains(ctx.organization.id);

  const conditions: SQL[] = [
    eq(candidateProfiles.openToWork, true),
    isNull(users.bannedAt),
    isNull(users.deletedAt),
    sql`NOT EXISTS (
      SELECT 1
      FROM ${candidateBlockedCompanies} cbc
      WHERE cbc.candidate_user_id = ${candidateProfiles.userId}
        AND cbc.organization_id = ${ctx.organization.id}
    )`,
  ];

  if (orgDomains.length > 0) {
    const domainListSql = sql.join(
      orgDomains.map((domain) => sql`${domain}`),
      sql`, `
    );
    conditions.push(
      sql`NOT EXISTS (
        SELECT 1
        FROM ${candidateBlockedDomains} cbd
        WHERE cbd.candidate_user_id = ${candidateProfiles.userId}
          AND lower(cbd.email_domain) IN (${domainListSql})
      )`
    );
  }

  if (filters.level) {
    conditions.push(eq(candidateProfiles.level, filters.level));
  }
  if (filters.citySlug) {
    conditions.push(eq(candidateProfiles.preferredCitySlug, filters.citySlug));
  }
  if (filters.workingForm) {
    conditions.push(eq(candidateProfiles.preferredWorkingForm, filters.workingForm));
  }
  if (filters.maxSalaryVndGross !== undefined) {
    conditions.push(lte(candidateProfiles.expectedSalaryVndGross, filters.maxSalaryVndGross));
  }
  if (filters.minYearsOfExperience !== undefined) {
    conditions.push(gte(candidateProfiles.yearsOfExperience, filters.minYearsOfExperience));
  }
  if (filters.skill) {
    const normalizedSkill = filters.skill.trim().toLowerCase();
    const matchedSkillRows = await db
      .select({
        canonicalSlug: skills.canonicalSlug,
        name: skills.name,
        aliases: skills.aliases,
      })
      .from(skills)
      .where(
        or(
          sql`lower(${skills.canonicalSlug}) = ${normalizedSkill}`,
          sql`lower(${skills.name}) = ${normalizedSkill}`,
          sql`EXISTS (
            SELECT 1
            FROM unnest(${skills.aliases}) AS alias_val
            WHERE lower(alias_val) = ${normalizedSkill}
          )`
        )
      );

    const expandedTerms = new Set<string>([normalizedSkill]);
    for (const skillRow of matchedSkillRows) {
      const slugNorm = skillRow.canonicalSlug.trim().toLowerCase();
      if (slugNorm) {
        expandedTerms.add(slugNorm);
      }
      const nameNorm = skillRow.name.trim().toLowerCase();
      if (nameNorm) {
        expandedTerms.add(nameNorm);
      }
      for (const alias of skillRow.aliases ?? []) {
        const aliasNorm = alias.trim().toLowerCase();
        if (aliasNorm) {
          expandedTerms.add(aliasNorm);
        }
      }
    }

    const termListSql = sql.join(
      Array.from(expandedTerms).map((term) => sql`${term}`),
      sql`, `
    );
    conditions.push(
      sql`EXISTS (
        SELECT 1
        FROM jsonb_array_elements(coalesce(${candidateProfiles.skillsJson}, '[]'::jsonb)) AS elem
        WHERE lower(coalesce(elem->>'slug', elem->>'canonicalSlug', elem->>'name', '')) IN (${termListSql})
           OR lower(coalesce(elem->>'canonicalSlug', '')) IN (${termListSql})
           OR lower(coalesce(elem->>'name', '')) IN (${termListSql})
      )`
    );
  }
  if (filters.q) {
    const escapedQ = escapeSqlLikePattern(filters.q);
    conditions.push(
      sql`public.f_unaccent_vn(
        coalesce(${candidateProfiles.headline}, '') || ' ' ||
        coalesce(${candidateProfiles.bio}, '') || ' ' ||
        coalesce(${candidateProfiles.skillsJson}::text, '')
      ) LIKE ('%' || public.f_unaccent_vn(${escapedQ}) || '%') ESCAPE '\\'`
    );
  }

  const whereClause = and(...conditions);
  const offset = (filters.page - 1) * filters.pageSize;

  // NEVER select users.name, users.email, users.phone, users.avatarUrl, githubUrl, linkedinUrl, or portfolioUrl.
  const [[totalRow], rows, dailyQuota] = await Promise.all([
    db
      .select({ total: count() })
      .from(candidateProfiles)
      .innerJoin(users, eq(users.id, candidateProfiles.userId))
      .where(whereClause),
    db
      .select({
        candidateId: candidateProfiles.userId,
        headline: candidateProfiles.headline,
        level: candidateProfiles.level,
        yearsOfExperience: candidateProfiles.yearsOfExperience,
        bio: candidateProfiles.bio,
        expectedSalaryVndGross: candidateProfiles.expectedSalaryVndGross,
        preferredCitySlug: candidateProfiles.preferredCitySlug,
        preferredWorkingForm: candidateProfiles.preferredWorkingForm,
        noticePeriod: candidateProfiles.noticePeriod,
        skillsJson: candidateProfiles.skillsJson,
        profileCompletenessScore: candidateProfiles.profileCompletenessScore,
        updatedAt: candidateProfiles.updatedAt,
      })
      .from(candidateProfiles)
      .innerJoin(users, eq(users.id, candidateProfiles.userId))
      .where(whereClause)
      .orderBy(desc(candidateProfiles.profileCompletenessScore), desc(candidateProfiles.updatedAt))
      .limit(filters.pageSize)
      .offset(offset),
    getOrgDailyInviteQuota(ctx.organization.id, now),
  ]);

  const total = Number(totalRow?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / filters.pageSize));

  if (rows.length === 0) {
    return {
      items: [],
      total,
      page: filters.page,
      pageSize: filters.pageSize,
      totalPages,
      dailyQuota,
    };
  }

  const candidateIds = rows.map((row) => row.candidateId);
  const parsedSkillsByRow = rows.map((row) => extractRawSkills(row.skillsJson));
  const uniqueSlugs = Array.from(
    new Set(parsedSkillsByRow.flatMap((list) => list.map((s) => s.slug)))
  );

  const [skillCatalogRows, orgInviteRows] = await Promise.all([
    uniqueSlugs.length > 0
      ? db
          .select({ canonicalSlug: skills.canonicalSlug, name: skills.name })
          .from(skills)
          .where(inArray(skills.canonicalSlug, uniqueSlugs))
      : Promise.resolve([]),
    db
      .select({
        id: talentInvites.id,
        candidateUserId: talentInvites.candidateUserId,
        status: talentInvites.status,
        expiresAt: talentInvites.expiresAt,
        respondedAt: talentInvites.respondedAt,
        createdAt: talentInvites.createdAt,
      })
      .from(talentInvites)
      .where(
        and(
          eq(talentInvites.organizationId, ctx.organization.id),
          inArray(talentInvites.candidateUserId, candidateIds)
        )
      )
      .orderBy(desc(talentInvites.createdAt)),
  ]);

  const skillNameBySlug = new Map(skillCatalogRows.map((s) => [s.canonicalSlug, s.name]));
  const invitesByCandidateId = new Map<string, typeof orgInviteRows>();
  for (const invite of orgInviteRows) {
    const existing = invitesByCandidateId.get(invite.candidateUserId);
    if (existing) {
      existing.push(invite);
    } else {
      invitesByCandidateId.set(invite.candidateUserId, [invite]);
    }
  }

  const items: AnonymizedTalentCard[] = rows.map((row, index) => {
    const rawSkills = parsedSkillsByRow[index] ?? [];
    const normalizedSkills: AnonymizedTalentSkill[] = rawSkills.map((s) => ({
      slug: s.slug,
      name: skillNameBySlug.get(s.slug) ?? s.fallbackName,
      level: s.level,
      years: s.years,
    }));

    const safeHeadline = row.headline ? redactCvPii(row.headline) : null;
    const safeBio = row.bio ? redactCvPii(row.bio).slice(0, 320) : null;

    return {
      candidateId: row.candidateId,
      anonymizedLabel: formatAnonymizedCandidateLabel(row.candidateId),
      headline: safeHeadline,
      level: row.level,
      yearsOfExperience: row.yearsOfExperience,
      bioSummary: safeBio,
      expectedSalaryVndGross: row.expectedSalaryVndGross,
      preferredCitySlug: row.preferredCitySlug,
      preferredWorkingForm: row.preferredWorkingForm,
      noticePeriod: row.noticePeriod,
      skills: normalizedSkills,
      profileCompletenessScore: row.profileCompletenessScore,
      updatedAt: row.updatedAt,
      orgInviteState: resolveCandidateInviteState(
        invitesByCandidateId.get(row.candidateId) ?? [],
        now
      ),
    };
  });

  return {
    items,
    total,
    page: filters.page,
    pageSize: filters.pageSize,
    totalPages,
    dailyQuota,
  };
}

/**
 * Lists all Opt-In Talent Pool invites sent by an organization.
 * Reveals `contact: { name, email, phone }` STRICTLY when `status === "accepted"`, else `null`.
 */
export async function listOrgSentTalentInvites(
  ctx: OrgAccessContext,
  options: { now?: Date } = {}
): Promise<OrgSentTalentInviteItem[]> {
  assertTalentPoolRole(ctx);

  const now = options.now ?? new Date();
  await expireStaleTalentInvites({ organizationId: ctx.organization.id }, now);

  const rows = await db
    .select({
      id: talentInvites.id,
      jobId: talentInvites.jobId,
      jobTitle: jobs.title,
      jobSlug: jobs.slug,
      candidateUserId: talentInvites.candidateUserId,
      candidateHeadline: candidateProfiles.headline,
      candidateLevel: candidateProfiles.level,
      candidateName: users.name,
      candidateEmail: users.email,
      candidatePhone: users.phone,
      invitedByUserId: talentInvites.invitedByUserId,
      status: talentInvites.status,
      messagePlain: talentInvites.messagePlain,
      resultingApplicationId: talentInvites.resultingApplicationId,
      expiresAt: talentInvites.expiresAt,
      respondedAt: talentInvites.respondedAt,
      createdAt: talentInvites.createdAt,
    })
    .from(talentInvites)
    .innerJoin(jobs, eq(jobs.id, talentInvites.jobId))
    .innerJoin(users, eq(users.id, talentInvites.candidateUserId))
    .leftJoin(candidateProfiles, eq(candidateProfiles.userId, talentInvites.candidateUserId))
    .where(eq(talentInvites.organizationId, ctx.organization.id))
    .orderBy(desc(talentInvites.createdAt));

  if (rows.length === 0) {
    return [];
  }

  const inviterIds = Array.from(
    new Set(
      rows
        .map((row) => row.invitedByUserId)
        .filter((id): id is string => typeof id === "string" && id.length > 0)
    )
  );

  const inviterRows =
    inviterIds.length > 0
      ? await db
          .select({ id: users.id, name: users.name })
          .from(users)
          .where(inArray(users.id, inviterIds))
      : [];

  const inviterNameById = new Map(inviterRows.map((u) => [u.id, u.name]));

  return rows.map((row) => {
    const isAccepted = row.status === "accepted";
    return {
      id: row.id,
      jobId: row.jobId,
      jobTitle: row.jobTitle,
      jobSlug: row.jobSlug,
      candidateUserId: row.candidateUserId,
      anonymizedLabel: formatAnonymizedCandidateLabel(row.candidateUserId),
      candidateHeadline: row.candidateHeadline ? redactCvPii(row.candidateHeadline) : null,
      candidateLevel: row.candidateLevel,
      status: row.status,
      messagePlain: row.messagePlain,
      resultingApplicationId: row.resultingApplicationId,
      invitedByName: row.invitedByUserId ? (inviterNameById.get(row.invitedByUserId) ?? null) : null,
      expiresAt: row.expiresAt,
      respondedAt: row.respondedAt,
      createdAt: row.createdAt,
      // Zero contact reveal until candidate explicitly accepts the opt-in invite
      contact: isAccepted
        ? {
            name: row.candidateName,
            email: row.candidateEmail,
            phone: row.candidatePhone,
          }
        : null,
    };
  });
}

/**
 * Lists incoming Opt-In Talent Pool invites for a candidate, lazily expiring overdue pending invites.
 */
export async function listCandidateTalentInvites(
  userId: string,
  options: { now?: Date } = {}
): Promise<CandidateTalentInviteItem[]> {
  const now = options.now ?? new Date();
  await expireStaleTalentInvites({ candidateUserId: userId }, now);

  const rows = await db
    .select({
      id: talentInvites.id,
      status: talentInvites.status,
      messagePlain: talentInvites.messagePlain,
      resultingApplicationId: talentInvites.resultingApplicationId,
      invitedByUserId: talentInvites.invitedByUserId,
      expiresAt: talentInvites.expiresAt,
      respondedAt: talentInvites.respondedAt,
      createdAt: talentInvites.createdAt,
      orgId: organizations.id,
      orgName: organizations.name,
      orgSlug: organizations.slug,
      orgLogoUrl: organizations.logoUrl,
      orgCitySlug: organizations.citySlug,
      orgVerificationStatus: organizations.verificationStatus,
      orgVerifiedEmailDomains: organizations.verifiedEmailDomains,
      orgBannedAt: organizations.bannedAt,
      orgDeletedAt: organizations.deletedAt,
      jobId: jobs.id,
      jobTitle: jobs.title,
      jobSlug: jobs.slug,
      jobLevel: jobs.level,
      jobWorkingForm: jobs.workingForm,
      jobCitySlug: jobs.citySlug,
      jobSalaryCurrency: jobs.salaryCurrency,
      jobSalaryType: jobs.salaryType,
      jobSalaryMin: jobs.salaryMin,
      jobSalaryMax: jobs.salaryMax,
      jobIsNegotiable: jobs.isNegotiable,
      jobStatus: jobs.status,
      jobPausedByEmployer: jobs.pausedByEmployer,
      jobDeadlineAt: jobs.deadlineAt,
      jobDeletedAt: jobs.deletedAt,
      jobHeadcount: jobs.headcount,
      jobHiredCount: jobs.hiredCount,
    })
    .from(talentInvites)
    .innerJoin(organizations, eq(organizations.id, talentInvites.organizationId))
    .innerJoin(jobs, eq(jobs.id, talentInvites.jobId))
    .where(eq(talentInvites.candidateUserId, userId))
    .orderBy(
      sql`CASE WHEN ${talentInvites.status} = 'pending' THEN 0 ELSE 1 END`,
      desc(talentInvites.createdAt)
    );

  if (rows.length === 0) {
    return [];
  }

  const inviterIds = Array.from(
    new Set(
      rows
        .map((row) => row.invitedByUserId)
        .filter((id): id is string => typeof id === "string" && id.length > 0)
    )
  );

  const inviterRows =
    inviterIds.length > 0
      ? await db
          .select({ id: users.id, name: users.name })
          .from(users)
          .where(inArray(users.id, inviterIds))
      : [];

  const inviterNameById = new Map(inviterRows.map((u) => [u.id, u.name]));

  return rows.map((row) => {
    const freeze = getInFlightFreezeStatus({
      orgVerificationStatus: row.orgVerificationStatus,
      orgBannedAt: row.orgBannedAt,
      orgDeletedAt: row.orgDeletedAt,
      jobStatus: row.jobStatus,
      jobPausedByEmployer: row.jobPausedByEmployer,
      jobDeletedAt: row.jobDeletedAt,
    });

    const isAcceptingApplications =
      !freeze.isFrozen &&
      row.jobStatus === "published" &&
      row.jobDeletedAt === null &&
      (row.jobDeadlineAt === null || row.jobDeadlineAt > now) &&
      row.jobHiredCount < row.jobHeadcount &&
      row.orgVerificationStatus === "verified" &&
      row.orgBannedAt === null &&
      row.orgDeletedAt === null;

    return {
      id: row.id,
      status: row.status,
      messagePlain: row.messagePlain,
      resultingApplicationId: row.resultingApplicationId,
      invitedByName: row.invitedByUserId ? (inviterNameById.get(row.invitedByUserId) ?? null) : null,
      expiresAt: row.expiresAt,
      respondedAt: row.respondedAt,
      createdAt: row.createdAt,
      isFrozenByModeration: freeze.isFrozen,
      moderationFreezeReasonCode: freeze.reasonCode,
      moderationFreezeMessage: freeze.message,
      organization: {
        id: row.orgId,
        name: row.orgName,
        slug: row.orgSlug,
        logoUrl: row.orgLogoUrl,
        citySlug: row.orgCitySlug,
        verificationStatus: row.orgVerificationStatus,
        hasVerifiedDomain: (row.orgVerifiedEmailDomains?.length ?? 0) > 0,
        verifiedEmailDomains: row.orgVerifiedEmailDomains ?? [],
      },
      job: {
        id: row.jobId,
        title: row.jobTitle,
        slug: row.jobSlug,
        level: row.jobLevel,
        workingForm: row.jobWorkingForm,
        citySlug: row.jobCitySlug,
        salaryCurrency: row.jobSalaryCurrency,
        salaryType: row.jobSalaryType,
        salaryMin: row.jobSalaryMin,
        salaryMax: row.jobSalaryMax,
        isNegotiable: row.jobIsNegotiable,
        status: row.jobStatus,
        deadlineAt: row.jobDeadlineAt,
        isAcceptingApplications,
      },
    };
  });
}
