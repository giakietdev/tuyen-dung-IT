import { cache } from "react";
import { and, eq, isNull } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/db";
import {
  type JobCollaboratorRole,
  type JobStatus,
  type OrgRole,
  type OrgVerificationStatus,
  type PlatformRole,
  jobCollaborators,
  jobs,
  members,
  organizations,
  users,
} from "@/db/schema";
import {
  clearExpiredTimedBanIfDue,
  isUserActivelyBanned,
  isUserTimedBanExpired,
} from "@/features/auth/ban-expiry";
import { auth, getUserSessionRevocationStamp } from "@/lib/auth";

export class AuthGuardError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode: number, code: string) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class UnauthorizedError extends AuthGuardError {
  constructor(message = "Authentication required") {
    super(message, 401, "UNAUTHORIZED");
  }
}

export class ForbiddenError extends AuthGuardError {
  constructor(message = "Access denied") {
    super(message, 403, "FORBIDDEN");
  }
}

export class TwoFactorRequiredError extends AuthGuardError {
  constructor(message = "Two-factor authentication is required for platform administrators") {
    super(message, 403, "TWO_FACTOR_REQUIRED");
  }
}

export interface VerifiedSession {
  session: {
    id: string;
    userId: string;
    expiresAt: Date;
    token: string;
  };
  user: {
    id: string;
    email: string;
    name: string;
    emailVerified: boolean;
    avatarUrl: string | null;
    phone: string | null;
    platformRole: PlatformRole;
    twoFactorEnabled: boolean;
    bannedAt: Date | null;
    banExpiresAt?: Date | null;
    deletedAt: Date | null;
  };
}

export interface OrgAccessContext {
  session: VerifiedSession;
  organization: {
    id: string;
    name: string;
    slug: string;
    verificationStatus: OrgVerificationStatus;
    bannedAt: Date | null;
    deletedAt: Date | null;
  };
  member: {
    id: string;
    role: OrgRole;
    workEmail: string | null;
    workEmailDomain: string | null;
  };
}

export interface JobAccessContext extends OrgAccessContext {
  job: {
    id: string;
    organizationId: string;
    title: string;
    slug: string;
    status: JobStatus;
  };
  collaboratorRole: JobCollaboratorRole | null;
}

export interface GuardHeaderOptions {
  headers?: Headers;
}

export interface PlatformAdminGuardOptions extends GuardHeaderOptions {
  allowRedirect?: boolean;
}

async function resolveVerifiedSession(reqHeaders: Headers): Promise<VerifiedSession> {
  const result = await auth.api.getSession({
    headers: reqHeaders,
  });

  if (!result?.session || !result?.user) {
    throw new UnauthorizedError();
  }

  const [dbUser] = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      emailVerified: users.emailVerified,
      avatarUrl: users.avatarUrl,
      phone: users.phone,
      platformRole: users.platformRole,
      twoFactorEnabled: users.twoFactorEnabled,
      bannedAt: users.bannedAt,
      banExpiresAt: users.banExpiresAt,
      deletedAt: users.deletedAt,
      updatedAt: users.updatedAt,
    })
    .from(users)
    .where(eq(users.id, result.user.id))
    .limit(1);

  if (!dbUser || dbUser.deletedAt !== null) {
    throw new UnauthorizedError("Account is no longer active");
  }

  const now = new Date();
  if (isUserTimedBanExpired(dbUser, now)) {
    const cleared = await clearExpiredTimedBanIfDue(dbUser.id, now);
    if (cleared) {
      dbUser.bannedAt = null;
      dbUser.banExpiresAt = null;
    }
  }

  if (isUserActivelyBanned(dbUser, now)) {
    throw new ForbiddenError("Account has been suspended");
  }

  // Zero-migration stale cookieCache defense: if role drifted, user row changed near/after
  // session creation (ban/unban/demote/delete), or Redis revocation stamp covers this session,
  // verify authoritatively against secondaryStorage (bypassing 5m cookieCache).
  const cookiePlatformRole =
    typeof (result.user as Record<string, unknown>).platformRole === "string"
      ? ((result.user as Record<string, unknown>).platformRole as string)
      : null;
  const sessionCreatedAtMs = result.session.createdAt
    ? new Date(result.session.createdAt).getTime()
    : Number.NaN;

  let needsAuthoritativeCheck =
    cookiePlatformRole !== dbUser.platformRole ||
    !Number.isFinite(sessionCreatedAtMs) ||
    dbUser.updatedAt.getTime() >= sessionCreatedAtMs - 1_000;

  if (!needsAuthoritativeCheck) {
    const revokedBefore = await getUserSessionRevocationStamp(dbUser.id);
    if (revokedBefore !== null && sessionCreatedAtMs <= revokedBefore) {
      needsAuthoritativeCheck = true;
    }
  }

  if (needsAuthoritativeCheck) {
    const authCheck = await auth.api.getSession({
      headers: reqHeaders,
      query: { disableCookieCache: true },
    });
    if (!authCheck?.session) {
      throw new UnauthorizedError("Session has been revoked");
    }
  }

  const { updatedAt: _updatedAt, ...verifiedUser } = dbUser;
  void _updatedAt;

  return {
    session: {
      id: result.session.id,
      userId: result.session.userId,
      expiresAt: new Date(result.session.expiresAt),
      token: result.session.token,
    },
    user: verifiedUser,
  };
}

const getCachedRequestVerifiedSession = cache(async (): Promise<VerifiedSession> => {
  const reqHeaders = await headers();
  return resolveVerifiedSession(reqHeaders);
});

/**
 * Verifies the active Better Auth session and loads authoritative user security fields
 * (platformRole, twoFactorEnabled, bannedAt, deletedAt) from PostgreSQL so cookie-cache
 * lag never delays ban or 2FA enforcement.
 * Deduplicated per RSC request via React.cache() when `options.headers` is omitted.
 */
export async function requireSession(options?: GuardHeaderOptions): Promise<VerifiedSession> {
  if (options?.headers) {
    return resolveVerifiedSession(options.headers);
  }
  return getCachedRequestVerifiedSession();
}

/**
 * Enforces Platform Admin access: requires platformRole IN ('admin', 'superadmin')
 * AND twoFactorEnabled === true. Redirects page requests to 2FA setup when allowRedirect is true.
 */
export async function requirePlatformAdmin(
  options?: PlatformAdminGuardOptions
): Promise<VerifiedSession> {
  const verified = await requireSession({ headers: options?.headers });
  const isAdmin =
    verified.user.platformRole === "admin" || verified.user.platformRole === "superadmin";

  if (!isAdmin) {
    throw new ForbiddenError("Platform administrator access required");
  }

  if (!verified.user.twoFactorEnabled) {
    if (options?.allowRedirect) {
      redirect("/candidate/settings/security?enforce2fa=1");
    }
    throw new TwoFactorRequiredError();
  }

  return verified;
}

/**
 * Enforces Platform Super Administrator access: inherits requirePlatformAdmin (including 2FA)
 * and additionally requires platformRole === "superadmin".
 */
export async function requireSuperAdmin(
  options?: PlatformAdminGuardOptions
): Promise<VerifiedSession> {
  const verified = await requirePlatformAdmin(options);
  if (verified.user.platformRole !== "superadmin") {
    throw new ForbiddenError("Super administrator access required");
  }
  return verified;
}

async function resolveOrgMembership(
  orgSlug: string,
  verified: VerifiedSession
): Promise<OrgAccessContext> {
  const [row] = await db
    .select({
      organizationId: organizations.id,
      organizationName: organizations.name,
      organizationSlug: organizations.slug,
      verificationStatus: organizations.verificationStatus,
      organizationBannedAt: organizations.bannedAt,
      organizationDeletedAt: organizations.deletedAt,
      memberId: members.id,
      memberRole: members.role,
      workEmail: members.workEmail,
      workEmailDomain: members.workEmailDomain,
    })
    .from(organizations)
    .innerJoin(members, eq(members.organizationId, organizations.id))
    .where(
      and(
        eq(organizations.slug, orgSlug),
        isNull(organizations.deletedAt),
        eq(members.userId, verified.user.id)
      )
    )
    .limit(1);

  if (!row) {
    throw new ForbiddenError("You do not have access to this organization workspace");
  }

  if (row.organizationBannedAt !== null) {
    throw new ForbiddenError("This organization workspace has been suspended");
  }

  return {
    session: verified,
    organization: {
      id: row.organizationId,
      name: row.organizationName,
      slug: row.organizationSlug,
      verificationStatus: row.verificationStatus,
      bannedAt: row.organizationBannedAt,
      deletedAt: row.organizationDeletedAt,
    },
    member: {
      id: row.memberId,
      role: row.memberRole,
      workEmail: row.workEmail,
      workEmailDomain: row.workEmailDomain,
    },
  };
}

const getCachedRequestOrgMembership = cache(
  async (orgSlug: string): Promise<OrgAccessContext> => {
    const verified = await getCachedRequestVerifiedSession();
    return resolveOrgMembership(orgSlug, verified);
  }
);

/**
 * URL-scoped multi-tenant guard.
 * Authorizes (userId, orgSlug) directly against organizations JOIN members.
 * NEVER reads session.activeOrganizationId to prevent cross-tab tenant leakage.
 * Deduplicated per RSC request via React.cache() keyed by `orgSlug` when `options.headers` is omitted.
 */
export async function requireOrgMember(
  orgSlug: string,
  allowedRoles?: readonly OrgRole[],
  options?: GuardHeaderOptions
): Promise<OrgAccessContext> {
  const ctx = options?.headers
    ? await resolveOrgMembership(orgSlug, await resolveVerifiedSession(options.headers))
    : await getCachedRequestOrgMembership(orgSlug);

  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(ctx.member.role)) {
    throw new ForbiddenError("Insufficient role permissions for this workspace action");
  }

  return ctx;
}

/**
 * Job-scoped workspace guard.
 * Owners, company_admins, and recruiters can access all jobs in their organization.
 * Hiring managers MUST have an explicit assignment in job_collaborators for the target job.
 */
export async function requireJobAccess(
  orgSlug: string,
  jobId: string,
  options?: GuardHeaderOptions
): Promise<JobAccessContext> {
  const orgContext = await requireOrgMember(orgSlug, undefined, {
    headers: options?.headers,
  });

  const [job] = await db
    .select({
      id: jobs.id,
      organizationId: jobs.organizationId,
      title: jobs.title,
      slug: jobs.slug,
      status: jobs.status,
    })
    .from(jobs)
    .where(
      and(
        eq(jobs.id, jobId),
        eq(jobs.organizationId, orgContext.organization.id),
        isNull(jobs.deletedAt)
      )
    )
    .limit(1);

  if (!job) {
    throw new ForbiddenError("Job not found in this organization workspace");
  }

  if (orgContext.member.role === "hiring_manager") {
    const [collaborator] = await db
      .select({
        role: jobCollaborators.role,
      })
      .from(jobCollaborators)
      .where(
        and(
          eq(jobCollaborators.jobId, job.id),
          eq(jobCollaborators.userId, orgContext.session.user.id)
        )
      )
      .limit(1);

    if (!collaborator) {
      throw new ForbiddenError("Hiring managers can only access jobs assigned to them");
    }

    return {
      ...orgContext,
      job,
      collaboratorRole: collaborator.role,
    };
  }

  return {
    ...orgContext,
    job,
    collaboratorRole: null,
  };
}
