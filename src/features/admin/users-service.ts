import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { db } from "@/db";
import {
  applications,
  auditLogs,
  members,
  notifications,
  organizations,
  sessions,
  users,
  userSanctions,
  type OrgRole,
  type PlatformRole,
  type UserSanctionScope,
} from "@/db/schema";
import type { AdminAuditContext } from "@/features/admin/ops-service";
import {
  banUserSchema,
  listUsersAdminFilterSchema,
  unbanUserSchema,
  updateUserPlatformRoleSchema,
  type BanUserInput,
  type ListUsersAdminFilterInput,
  type UnbanUserInput,
  type UpdateUserPlatformRoleInput,
} from "@/features/admin/users-schemas";
import {
  computeDurationExpiresAt,
  isUserActivelyBanned,
} from "@/features/auth/ban-expiry";
import { revokeUserSecondarySessions } from "@/lib/auth";
import {
  renderUserModerationEmail,
  type RenderUserModerationEmailParams,
} from "@/lib/email-templates";
import { logger } from "@/lib/logger";
import { sendEmail } from "@/lib/mail";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PLATFORM_ROLE_RANK: Record<PlatformRole, number> = {
  user: 0,
  admin: 1,
  superadmin: 2,
};

const PLATFORM_ROLE_VI_LABELS: Record<PlatformRole, string> = {
  user: "Người dùng",
  admin: "Quản trị viên",
  superadmin: "Quản trị cấp cao",
};

type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type AdminUserServiceResult<T extends object = object> =
  | ({ ok: true } & T)
  | { ok: false; error: string; code: string; statusCode: number };

export interface AdminUserOrgMembership {
  organizationId: string;
  name: string;
  slug: string;
  role: OrgRole;
}

export interface AdminUserActiveSanction {
  id: string;
  scope: UserSanctionScope;
  reasonPlain: string;
  startsAt: Date;
  expiresAt: Date | null;
  createdAt: Date;
}

export interface AdminUserListItem {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  emailVerified: boolean;
  platformRole: PlatformRole;
  twoFactorEnabled: boolean;
  bannedAt: Date | null;
  banExpiresAt?: Date | null;
  banReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  memberships: AdminUserOrgMembership[];
  applicationsCount: number;
  activeSanctions?: AdminUserActiveSanction[];
}

export interface AdminUsersCounts {
  all: number;
  active: number;
  banned: number;
  admins: number;
}

export interface PaginatedAdminUsersResult {
  items: AdminUserListItem[];
  total: number;
  page: number;
  pageSize: number;
  counts: AdminUsersCounts;
}

interface LockedUserRow {
  id: string;
  email: string;
  name: string;
  platformRole: PlatformRole;
  twoFactorEnabled: boolean;
  bannedAt: Date | null;
  banExpiresAt: Date | null;
  banReason: string | null;
  deletedAt: Date | null;
}

function escapeIlikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (match) => `\\${match}`);
}

/**
 * Acquires deterministic row-level locks (`ORDER BY id ASC FOR UPDATE`) across
 * `actor`, `target`, and all currently active `superadmin` accounts in a single
 * query so concurrent moderation operations can never deadlock or violate the
 * Last Active Superadmin invariant.
 */
async function lockUsersForModeration(
  tx: DbTx,
  actorUserId: string,
  targetUserId: string
): Promise<LockedUserRow[]> {
  return tx
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      platformRole: users.platformRole,
      twoFactorEnabled: users.twoFactorEnabled,
      bannedAt: users.bannedAt,
      banExpiresAt: users.banExpiresAt,
      banReason: users.banReason,
      deletedAt: users.deletedAt,
    })
    .from(users)
    .where(
      or(
        inArray(users.id, [actorUserId, targetUserId]),
        and(
          eq(users.platformRole, "superadmin"),
          isNull(users.bannedAt),
          isNull(users.deletedAt)
        )
      )
    )
    .orderBy(asc(users.id))
    .for("update");
}

function countActiveSuperadmins(rows: readonly LockedUserRow[], now: Date): number {
  let activeCount = 0;
  for (const row of rows) {
    if (
      row.platformRole === "superadmin" &&
      !isUserActivelyBanned(row, now) &&
      row.deletedAt === null
    ) {
      activeCount += 1;
    }
  }
  return activeCount;
}

async function deliverUserModerationEmailSafe(params: {
  targetUserId: string;
  to: string;
  emailParams: RenderUserModerationEmailParams;
}): Promise<void> {
  try {
    const rendered = renderUserModerationEmail(params.emailParams);
    await sendEmail({
      to: params.to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });
  } catch (error) {
    logger.error(
      {
        err: error,
        targetUserId: params.targetUserId,
        decision: params.emailParams.decision,
      },
      "Failed to deliver user moderation email after committed transaction"
    );
  }
}

export async function listUsersForAdminPaginated(
  params: ListUsersAdminFilterInput = {}
): Promise<PaginatedAdminUsersResult> {
  const parsedFilter = listUsersAdminFilterSchema.safeParse(params);
  const resolvedPage = parsedFilter.success
    ? parsedFilter.data.page
    : Number.isFinite(Number(params.page))
      ? Number(params.page)
      : 1;
  const resolvedPageSize = parsedFilter.success
    ? parsedFilter.data.pageSize
    : Number.isFinite(Number(params.pageSize))
      ? Number(params.pageSize)
      : 25;
  const safePage = Math.max(Math.trunc(resolvedPage), 1);
  const safePageSize = Math.min(Math.max(Math.trunc(resolvedPageSize), 1), 100);
  const offset = (safePage - 1) * safePageSize;

  const filters: SQL[] = [isNull(users.deletedAt)];
  const trimmedTargetId = params.targetId?.trim();
  const hasValidTargetId = Boolean(trimmedTargetId && UUID_REGEX.test(trimmedTargetId));

  if (hasValidTargetId && trimmedTargetId) {
    filters.push(eq(users.id, trimmedTargetId));
  } else {
    if (params.status === "active") {
      filters.push(isNull(users.bannedAt));
    } else if (params.status === "banned") {
      filters.push(isNotNull(users.bannedAt));
    }

    if (params.role && params.role !== "all") {
      filters.push(eq(users.platformRole, params.role));
    }
  }

  const trimmedQuery = params.query?.trim();
  if (trimmedQuery) {
    const pattern = `%${escapeIlikePattern(trimmedQuery)}%`;
    const searchCond = or(ilike(users.name, pattern), ilike(users.email, pattern));
    if (searchCond) {
      filters.push(searchCond);
    }
  }

  const whereClause = and(...filters);

  // 3 concurrent queries (strictly within PM-011 <= 4 concurrency budget)
  const [[countRow], [countsRow], rows] = await Promise.all([
    db.select({ total: count() }).from(users).where(whereClause),
    db
      .select({
        all: sql<number>`count(*)::int`,
        active: sql<number>`count(*) filter (where ${isNull(users.bannedAt)})::int`,
        banned: sql<number>`count(*) filter (where ${isNotNull(users.bannedAt)})::int`,
        admins: sql<number>`count(*) filter (where ${inArray(users.platformRole, [
          "admin",
          "superadmin",
        ])})::int`,
      })
      .from(users)
      .where(isNull(users.deletedAt)),
    db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        avatarUrl: users.avatarUrl,
        emailVerified: users.emailVerified,
        platformRole: users.platformRole,
        twoFactorEnabled: users.twoFactorEnabled,
        bannedAt: users.bannedAt,
        banExpiresAt: users.banExpiresAt,
        banReason: users.banReason,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
      })
      .from(users)
      .where(whereClause)
      .orderBy(desc(users.createdAt), asc(users.id))
      .limit(safePageSize)
      .offset(offset),
  ]);

  const counts: AdminUsersCounts = {
    all: countsRow?.all ?? 0,
    active: countsRow?.active ?? 0,
    banned: countsRow?.banned ?? 0,
    admins: countsRow?.admins ?? 0,
  };
  const total = countRow?.total ?? 0;

  if (rows.length === 0) {
    return {
      items: [],
      total,
      page: safePage,
      pageSize: safePageSize,
      counts,
    };
  }

  const now = new Date();
  const userIds = rows.map((row) => row.id);

  // Batch-load memberships, applicationsCount, and activeSanctions for the current page (3 concurrent queries, 0 N+1)
  const [membershipRows, applicationCountRows, activeSanctionRows] = await Promise.all([
    db
      .select({
        userId: members.userId,
        organizationId: organizations.id,
        name: organizations.name,
        slug: organizations.slug,
        role: members.role,
      })
      .from(members)
      .innerJoin(organizations, eq(organizations.id, members.organizationId))
      .where(and(inArray(members.userId, userIds), isNull(organizations.deletedAt)))
      .orderBy(asc(organizations.name)),
    db
      .select({
        userId: applications.candidateUserId,
        total: count(),
      })
      .from(applications)
      .where(inArray(applications.candidateUserId, userIds))
      .groupBy(applications.candidateUserId),
    db
      .select({
        id: userSanctions.id,
        userId: userSanctions.userId,
        scope: userSanctions.scope,
        reasonPlain: userSanctions.reasonPlain,
        startsAt: userSanctions.startsAt,
        expiresAt: userSanctions.expiresAt,
        createdAt: userSanctions.createdAt,
      })
      .from(userSanctions)
      .where(
        and(
          inArray(userSanctions.userId, userIds),
          isNull(userSanctions.revokedAt),
          or(isNull(userSanctions.expiresAt), gt(userSanctions.expiresAt, now))
        )
      )
      .orderBy(desc(userSanctions.createdAt)),
  ]);

  const membershipsByUserId = new Map<string, AdminUserOrgMembership[]>();
  for (const row of membershipRows) {
    const list = membershipsByUserId.get(row.userId) ?? [];
    list.push({
      organizationId: row.organizationId,
      name: row.name,
      slug: row.slug,
      role: row.role,
    });
    membershipsByUserId.set(row.userId, list);
  }

  const applicationsCountByUserId = new Map<string, number>(
    applicationCountRows.map((row) => [row.userId, row.total])
  );

  const activeSanctionsByUserId = new Map<string, AdminUserActiveSanction[]>();
  for (const row of activeSanctionRows) {
    const list = activeSanctionsByUserId.get(row.userId) ?? [];
    list.push({
      id: row.id,
      scope: row.scope,
      reasonPlain: row.reasonPlain,
      startsAt: row.startsAt,
      expiresAt: row.expiresAt,
      createdAt: row.createdAt,
    });
    activeSanctionsByUserId.set(row.userId, list);
  }

  return {
    items: rows.map((row) => ({
      ...row,
      memberships: membershipsByUserId.get(row.id) ?? [],
      applicationsCount: applicationsCountByUserId.get(row.id) ?? 0,
      activeSanctions: activeSanctionsByUserId.get(row.id) ?? [],
    })),
    total,
    page: safePage,
    pageSize: safePageSize,
    counts,
  };
}

export async function banUser(
  params: BanUserInput & AdminAuditContext & { actorUserId: string }
): Promise<
  AdminUserServiceResult<{
    userId: string;
    bannedAt: Date;
    banExpiresAt: Date | null;
    banReason: string;
  }>
> {
  const parsed = banUserSchema.safeParse({
    userId: params.userId,
    duration: params.duration,
    reason: params.reason,
  });
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Dữ liệu tạm khóa tài khoản không hợp lệ.",
      code: "VALIDATION_ERROR",
      statusCode: 400,
    };
  }

  const { userId: targetUserId, duration, reason } = parsed.data;
  if (params.actorUserId === targetUserId) {
    return {
      ok: false,
      error: "Không thể tự tạm khóa chính tài khoản quản trị của bạn.",
      code: "SELF_ACTION_FORBIDDEN",
      statusCode: 400,
    };
  }

  const now = new Date();
  const banExpiresAt = computeDurationExpiresAt(duration, now);
  const txResult = await db.transaction(async (tx) => {
    const lockedRows = await lockUsersForModeration(tx, params.actorUserId, targetUserId);
    const actor = lockedRows.find((row) => row.id === params.actorUserId);
    const target = lockedRows.find((row) => row.id === targetUserId);

    if (!actor || actor.deletedAt !== null) {
      return {
        ok: false as const,
        error: "Tài khoản quản trị thực hiện thao tác không còn hoạt động.",
        code: "ACTOR_INACTIVE",
        statusCode: 403,
      };
    }

    if (actor.platformRole !== "admin" && actor.platformRole !== "superadmin") {
      return {
        ok: false as const,
        error: "Bạn không có quyền quản trị để thực hiện thao tác này.",
        code: "FORBIDDEN",
        statusCode: 403,
      };
    }

    if (!target || target.deletedAt !== null) {
      return {
        ok: false as const,
        error: "Không tìm thấy tài khoản người dùng trên hệ thống.",
        code: "USER_NOT_FOUND",
        statusCode: 404,
      };
    }

    if (target.platformRole !== "user" && actor.platformRole !== "superadmin") {
      return {
        ok: false as const,
        error:
          "Chỉ Quản trị cấp cao (Superadmin) mới có quyền tạm khóa tài khoản Admin hoặc Superadmin.",
        code: "SUPERADMIN_REQUIRED",
        statusCode: 403,
      };
    }

    if (isUserActivelyBanned(target, now)) {
      return {
        ok: false as const,
        error: "Tài khoản này hiện đã ở trạng thái tạm khóa.",
        code: "ALREADY_BANNED",
        statusCode: 409,
      };
    }

    if (target.platformRole === "superadmin" && countActiveSuperadmins(lockedRows, now) <= 1) {
      return {
        ok: false as const,
        error:
          "Không thể tạm khóa Quản trị cấp cao đang hoạt động cuối cùng của hệ thống.",
        code: "LAST_SUPERADMIN_PROTECTED",
        statusCode: 409,
      };
    }

    if (isUserActivelyBanned(actor, now)) {
      return {
        ok: false as const,
        error: "Tài khoản quản trị thực hiện thao tác đã bị tạm khóa.",
        code: "ACTOR_INACTIVE",
        statusCode: 403,
      };
    }

    // Strictly sequential queries on `tx` (PM-011)
    await tx
      .update(users)
      .set({
        bannedAt: now,
        banExpiresAt,
        banReason: reason,
        updatedAt: now,
      })
      .where(eq(users.id, target.id));

    await tx.delete(sessions).where(eq(sessions.userId, target.id));

    await tx.insert(auditLogs).values({
      actorUserId: actor.id,
      organizationId: null,
      action: "admin.user.banned",
      targetType: "user",
      targetId: target.id,
      ipHash: params.ipHash ?? null,
      userAgent: params.userAgent ?? null,
      metadataJson: {
        reason,
        duration,
        banExpiresAt: banExpiresAt ? banExpiresAt.toISOString() : null,
        targetEmail: target.email,
        targetName: target.name,
        targetRole: target.platformRole,
      },
    });

    return {
      ok: true as const,
      targetEmail: target.email,
      targetName: target.name,
    };
  });

  if (!txResult.ok) {
    return txResult;
  }

  // Post-commit awaited side effects (Serverless-safe)
  await revokeUserSecondarySessions(targetUserId);
  await deliverUserModerationEmailSafe({
    targetUserId,
    to: txResult.targetEmail,
    emailParams: {
      recipientName: txResult.targetName,
      decision: "banned",
      reasonPlain: reason,
      banExpiresAt,
      actionUrl: "/contact",
    },
  });

  return {
    ok: true,
    userId: targetUserId,
    bannedAt: now,
    banExpiresAt,
    banReason: reason,
  };
}

export async function unbanUser(
  params: UnbanUserInput & AdminAuditContext & { actorUserId: string }
): Promise<AdminUserServiceResult<{ userId: string }>> {
  const parsed = unbanUserSchema.safeParse({
    userId: params.userId,
    reason: params.reason,
  });
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Dữ liệu mở khóa tài khoản không hợp lệ.",
      code: "VALIDATION_ERROR",
      statusCode: 400,
    };
  }

  const { userId: targetUserId, reason } = parsed.data;
  if (params.actorUserId === targetUserId) {
    return {
      ok: false,
      error: "Không thể tự mở khóa chính tài khoản của bạn.",
      code: "SELF_ACTION_FORBIDDEN",
      statusCode: 400,
    };
  }

  const now = new Date();
  const txResult = await db.transaction(async (tx) => {
    const lockedRows = await lockUsersForModeration(tx, params.actorUserId, targetUserId);
    const actor = lockedRows.find((row) => row.id === params.actorUserId);
    const target = lockedRows.find((row) => row.id === targetUserId);

    if (!actor || actor.deletedAt !== null || isUserActivelyBanned(actor, now)) {
      return {
        ok: false as const,
        error: "Tài khoản quản trị thực hiện thao tác không còn hoạt động.",
        code: "ACTOR_INACTIVE",
        statusCode: 403,
      };
    }

    if (actor.platformRole !== "admin" && actor.platformRole !== "superadmin") {
      return {
        ok: false as const,
        error: "Bạn không có quyền quản trị để thực hiện thao tác này.",
        code: "FORBIDDEN",
        statusCode: 403,
      };
    }

    if (!target || target.deletedAt !== null) {
      return {
        ok: false as const,
        error: "Không tìm thấy tài khoản người dùng trên hệ thống.",
        code: "USER_NOT_FOUND",
        statusCode: 404,
      };
    }

    if (target.platformRole !== "user" && actor.platformRole !== "superadmin") {
      return {
        ok: false as const,
        error:
          "Chỉ Quản trị cấp cao (Superadmin) mới có quyền mở khóa tài khoản Admin hoặc Superadmin.",
        code: "SUPERADMIN_REQUIRED",
        statusCode: 403,
      };
    }

    if (target.bannedAt === null) {
      return {
        ok: false as const,
        error: "Tài khoản này hiện không ở trạng thái tạm khóa.",
        code: "NOT_BANNED",
        statusCode: 409,
      };
    }

    // Strictly sequential queries on `tx` (PM-011)
    await tx
      .update(users)
      .set({
        bannedAt: null,
        banExpiresAt: null,
        banReason: null,
        updatedAt: now,
      })
      .where(eq(users.id, target.id));

    await tx.insert(auditLogs).values({
      actorUserId: actor.id,
      organizationId: null,
      action: "admin.user.unbanned",
      targetType: "user",
      targetId: target.id,
      ipHash: params.ipHash ?? null,
      userAgent: params.userAgent ?? null,
      metadataJson: {
        ...(reason ? { reason } : {}),
        previousBanReason: target.banReason,
        targetEmail: target.email,
        targetName: target.name,
        targetRole: target.platformRole,
      },
    });

    await tx.insert(notifications).values({
      userId: target.id,
      type: "user_unbanned",
      title: "Tài khoản của bạn đã được mở khóa",
      bodyPlain: reason
        ? `Quản trị viên đã mở khóa tài khoản của bạn. Ghi chú: ${reason}`
        : "Quản trị viên đã mở khóa tài khoản của bạn. Bạn có thể đăng nhập lại và tiếp tục sử dụng hệ thống.",
      actionUrl: "/candidate",
      payloadJson: {
        decision: "unbanned",
        ...(reason ? { reason } : {}),
      },
    });

    return {
      ok: true as const,
      targetEmail: target.email,
      targetName: target.name,
    };
  });

  if (!txResult.ok) {
    return txResult;
  }

  // Post-commit awaited side effects (Serverless-safe)
  await deliverUserModerationEmailSafe({
    targetUserId,
    to: txResult.targetEmail,
    emailParams: {
      recipientName: txResult.targetName,
      decision: "unbanned",
      reasonPlain: reason ?? null,
      actionUrl: "/auth/sign-in",
    },
  });

  return {
    ok: true,
    userId: targetUserId,
  };
}

export async function updateUserPlatformRole(
  params: UpdateUserPlatformRoleInput & AdminAuditContext & { actorUserId: string }
): Promise<
  AdminUserServiceResult<{
    userId: string;
    previousRole: PlatformRole;
    nextRole: PlatformRole;
    sessionsRevoked: boolean;
  }>
> {
  const parsed = updateUserPlatformRoleSchema.safeParse({
    userId: params.userId,
    nextRole: params.nextRole,
    reason: params.reason,
  });
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Dữ liệu cập nhật vai trò không hợp lệ.",
      code: "VALIDATION_ERROR",
      statusCode: 400,
    };
  }

  const { userId: targetUserId, nextRole, reason } = parsed.data;
  if (params.actorUserId === targetUserId) {
    return {
      ok: false,
      error: "Không thể tự thay đổi vai trò hệ thống của chính bạn.",
      code: "SELF_ACTION_FORBIDDEN",
      statusCode: 400,
    };
  }

  const now = new Date();
  const txResult = await db.transaction(async (tx) => {
    const lockedRows = await lockUsersForModeration(tx, params.actorUserId, targetUserId);
    const actor = lockedRows.find((row) => row.id === params.actorUserId);
    const target = lockedRows.find((row) => row.id === targetUserId);

    if (!actor || actor.deletedAt !== null) {
      return {
        ok: false as const,
        error: "Tài khoản quản trị thực hiện thao tác không còn hoạt động.",
        code: "ACTOR_INACTIVE",
        statusCode: 403,
      };
    }

    if (actor.platformRole !== "superadmin") {
      return {
        ok: false as const,
        error: "Chỉ Quản trị cấp cao (Superadmin) mới có quyền thay đổi vai trò hệ thống.",
        code: "SUPERADMIN_REQUIRED",
        statusCode: 403,
      };
    }

    if (!target || target.deletedAt !== null) {
      return {
        ok: false as const,
        error: "Không tìm thấy tài khoản người dùng trên hệ thống.",
        code: "USER_NOT_FOUND",
        statusCode: 404,
      };
    }

    if (target.platformRole === nextRole) {
      return {
        ok: false as const,
        error: "Tài khoản này đã sở hữu vai trò hệ thống được chọn.",
        code: "ROLE_UNCHANGED",
        statusCode: 409,
      };
    }

    if (
      target.platformRole === "superadmin" &&
      nextRole !== "superadmin" &&
      !isUserActivelyBanned(target, now) &&
      countActiveSuperadmins(lockedRows, now) <= 1
    ) {
      return {
        ok: false as const,
        error:
          "Không thể hạ quyền Quản trị cấp cao đang hoạt động cuối cùng của hệ thống.",
        code: "LAST_SUPERADMIN_PROTECTED",
        statusCode: 409,
      };
    }

    if (isUserActivelyBanned(actor, now)) {
      return {
        ok: false as const,
        error: "Tài khoản quản trị thực hiện thao tác đã bị tạm khóa.",
        code: "ACTOR_INACTIVE",
        statusCode: 403,
      };
    }

    const previousRole = target.platformRole;
    const isDowngrade = PLATFORM_ROLE_RANK[nextRole] < PLATFORM_ROLE_RANK[previousRole];

    // Strictly sequential queries on `tx` (PM-011)
    await tx
      .update(users)
      .set({
        platformRole: nextRole,
        updatedAt: now,
      })
      .where(eq(users.id, target.id));

    if (isDowngrade) {
      await tx.delete(sessions).where(eq(sessions.userId, target.id));
    }

    await tx.insert(auditLogs).values({
      actorUserId: actor.id,
      organizationId: null,
      action: "admin.user.role_updated",
      targetType: "user",
      targetId: target.id,
      ipHash: params.ipHash ?? null,
      userAgent: params.userAgent ?? null,
      metadataJson: {
        beforeRole: previousRole,
        afterRole: nextRole,
        reason,
        isDowngrade,
        sessionsRevoked: isDowngrade,
        targetEmail: target.email,
        targetName: target.name,
      },
    });

    await tx.insert(notifications).values({
      userId: target.id,
      type: "user_role_updated",
      title: "Vai trò hệ thống tài khoản đã được cập nhật",
      bodyPlain: `Quản trị cấp cao đã cập nhật vai trò hệ thống của bạn từ ${PLATFORM_ROLE_VI_LABELS[previousRole]} sang ${PLATFORM_ROLE_VI_LABELS[nextRole]}. Lý do: ${reason}`,
      actionUrl: nextRole === "user" ? "/candidate" : "/admin",
      payloadJson: {
        beforeRole: previousRole,
        afterRole: nextRole,
        reason,
      },
    });

    return {
      ok: true as const,
      previousRole,
      isDowngrade,
      targetEmail: target.email,
      targetName: target.name,
      targetTwoFactorEnabled: target.twoFactorEnabled,
    };
  });

  if (!txResult.ok) {
    return txResult;
  }

  // Post-commit awaited side effects (Serverless-safe)
  if (txResult.isDowngrade) {
    await revokeUserSecondarySessions(targetUserId);
  }

  const emailActionUrl =
    nextRole === "user"
      ? "/candidate"
      : txResult.targetTwoFactorEnabled
        ? "/admin"
        : "/candidate/settings/security?enforce2fa=1";

  await deliverUserModerationEmailSafe({
    targetUserId,
    to: txResult.targetEmail,
    emailParams: {
      recipientName: txResult.targetName,
      decision: "role_updated",
      reasonPlain: reason,
      newRole: nextRole,
      actionUrl: emailActionUrl,
    },
  });

  return {
    ok: true,
    userId: targetUserId,
    previousRole: txResult.previousRole,
    nextRole,
    sessionsRevoked: txResult.isDowngrade,
  };
}
