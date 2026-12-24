import { and, asc, eq, inArray, isNotNull, isNull, lte } from "drizzle-orm";
import { db } from "@/db";
import {
  auditLogs,
  notifications,
  users,
  userSanctions,
  type PlatformRole,
  type UserSanctionScope,
} from "@/db/schema";
import type { AdminAuditContext } from "@/features/admin/ops-service";
import {
  applyUserSanctionSchema,
  revokeUserSanctionSchema,
  type ApplyUserSanctionInput,
  type RevokeUserSanctionInput,
} from "@/features/admin/sanctions-schemas";
import {
  computeDurationExpiresAt,
  isUserActivelyBanned,
} from "@/features/auth/ban-expiry";
import { formatVnDateTime } from "@/lib/datetime";

export type UserSanctionServiceResult<T extends object = object> =
  | ({ ok: true } & T)
  | { ok: false; error: string; code: string; statusCode: number };

export interface AppliedUserSanctionSummary {
  id: string;
  userId: string;
  scope: UserSanctionScope;
  reasonPlain: string;
  startsAt: Date;
  expiresAt: Date | null;
  createdAt: Date;
}

export interface ExpireTimedBansAndSanctionsResult {
  expiredBansCount: number;
  expiredSanctionsCount: number;
}

const SANCTION_SCOPE_VI_LABELS: Readonly<Record<UserSanctionScope, string>> = {
  apply_block: "nộp hồ sơ ứng tuyển",
  chat_mute: "gửi tin nhắn trao đổi tuyển dụng",
  job_post_block: "tạo hoặc xuất bản tin tuyển dụng",
};

interface LockedSanctionUserRow {
  id: string;
  email: string;
  name: string;
  platformRole: PlatformRole;
  bannedAt: Date | null;
  banExpiresAt: Date | null;
  deletedAt: Date | null;
}

type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function lockActorAndTargetUsers(
  tx: DbTx,
  actorUserId: string,
  targetUserId: string
): Promise<LockedSanctionUserRow[]> {
  return tx
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      platformRole: users.platformRole,
      bannedAt: users.bannedAt,
      banExpiresAt: users.banExpiresAt,
      deletedAt: users.deletedAt,
    })
    .from(users)
    .where(inArray(users.id, [actorUserId, targetUserId]))
    .orderBy(asc(users.id))
    .for("update");
}

function validateSanctionActors(
  actor: LockedSanctionUserRow | undefined,
  target: LockedSanctionUserRow | undefined,
  now: Date
): { ok: true; actor: LockedSanctionUserRow; target: LockedSanctionUserRow } | {
  ok: false;
  error: string;
  code: string;
  statusCode: number;
} {
  if (!actor || actor.deletedAt !== null || isUserActivelyBanned(actor, now)) {
    return {
      ok: false,
      error: "Tài khoản quản trị thực hiện thao tác không còn hoạt động.",
      code: "ACTOR_INACTIVE",
      statusCode: 403,
    };
  }

  if (actor.platformRole !== "admin" && actor.platformRole !== "superadmin") {
    return {
      ok: false,
      error: "Bạn không có quyền quản trị để thực hiện thao tác này.",
      code: "FORBIDDEN",
      statusCode: 403,
    };
  }

  if (!target || target.deletedAt !== null) {
    return {
      ok: false,
      error: "Không tìm thấy tài khoản người dùng trên hệ thống.",
      code: "USER_NOT_FOUND",
      statusCode: 404,
    };
  }

  if (target.platformRole !== "user" && actor.platformRole !== "superadmin") {
    return {
      ok: false,
      error:
        "Chỉ Quản trị cấp cao (Superadmin) mới có quyền áp dụng hoặc gỡ hạn chế trên tài khoản Admin/Superadmin.",
      code: "SUPERADMIN_REQUIRED",
      statusCode: 403,
    };
  }

  return { ok: true, actor, target };
}

/**
 * Applies a scoped soft sanction (`apply_block`, `chat_mute`, `job_post_block`) to a target user.
 * Locks actor and target rows in deterministic `ORDER BY id ASC FOR UPDATE` order, enforces
 * RBAC hierarchy, auto-closes any already-expired row for `(userId, scope)` before conflict
 * check, and writes `audit_logs` + plain-text in-app `notifications` sequentially (PM-011).
 */
export async function applyUserSanction(
  params: ApplyUserSanctionInput &
    AdminAuditContext & {
      actorUserId: string;
      now?: Date;
    }
): Promise<UserSanctionServiceResult<{ sanction: AppliedUserSanctionSummary }>> {
  const parsed = applyUserSanctionSchema.safeParse({
    userId: params.userId,
    scope: params.scope,
    duration: params.duration,
    reason: params.reason,
  });
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Dữ liệu áp dụng hạn chế không hợp lệ.",
      code: "VALIDATION_ERROR",
      statusCode: 400,
    };
  }

  const { userId: targetUserId, scope, duration, reason } = parsed.data;
  if (params.actorUserId === targetUserId) {
    return {
      ok: false,
      error: "Không thể tự áp dụng hạn chế phạm vi lên chính tài khoản của bạn.",
      code: "SELF_ACTION_FORBIDDEN",
      statusCode: 400,
    };
  }

  const now = params.now ?? new Date();
  const expiresAt = computeDurationExpiresAt(duration, now);

  return db.transaction(async (tx) => {
    const lockedRows = await lockActorAndTargetUsers(tx, params.actorUserId, targetUserId);
    const actor = lockedRows.find((row) => row.id === params.actorUserId);
    const target = lockedRows.find((row) => row.id === targetUserId);
    const validation = validateSanctionActors(actor, target, now);
    if (!validation.ok) {
      return validation;
    }

    // Auto-close any already-expired unrevoked sanction for (userId, scope) so the partial
    // unique index `(user_id, scope) WHERE revoked_at IS NULL` stays clean.
    await tx
      .update(userSanctions)
      .set({
        revokedAt: now,
        revokeReasonPlain: "Tự động đóng do đã hết thời hạn áp dụng",
      })
      .where(
        and(
          eq(userSanctions.userId, validation.target.id),
          eq(userSanctions.scope, scope),
          isNull(userSanctions.revokedAt),
          isNotNull(userSanctions.expiresAt),
          lte(userSanctions.expiresAt, now)
        )
      );

    const [existingActive] = await tx
      .select({ id: userSanctions.id })
      .from(userSanctions)
      .where(
        and(
          eq(userSanctions.userId, validation.target.id),
          eq(userSanctions.scope, scope),
          isNull(userSanctions.revokedAt)
        )
      )
      .limit(1);

    if (existingActive) {
      return {
        ok: false as const,
        error: "Người dùng hiện đã có hạn chế đang hiệu lực cho phạm vi này.",
        code: "SANCTION_ALREADY_ACTIVE",
        statusCode: 409,
      };
    }

    const [inserted] = await tx
      .insert(userSanctions)
      .values({
        userId: validation.target.id,
        scope,
        reasonPlain: reason,
        startsAt: now,
        expiresAt,
        createdByUserId: validation.actor.id,
        createdAt: now,
      })
      .returning({
        id: userSanctions.id,
        userId: userSanctions.userId,
        scope: userSanctions.scope,
        reasonPlain: userSanctions.reasonPlain,
        startsAt: userSanctions.startsAt,
        expiresAt: userSanctions.expiresAt,
        createdAt: userSanctions.createdAt,
      });

    if (!inserted) {
      return {
        ok: false as const,
        error: "Không thể lưu hạn chế phạm vi lúc này.",
        code: "SANCTION_INSERT_FAILED",
        statusCode: 500,
      };
    }

    await tx.insert(auditLogs).values({
      actorUserId: validation.actor.id,
      organizationId: null,
      action: "admin.user.sanction_applied",
      targetType: "user_sanction",
      targetId: inserted.id,
      ipHash: params.ipHash ?? null,
      userAgent: params.userAgent ?? null,
      metadataJson: {
        targetUserId: validation.target.id,
        targetEmail: validation.target.email,
        targetName: validation.target.name,
        targetRole: validation.target.platformRole,
        scope,
        duration,
        expiresAt: expiresAt ? expiresAt.toISOString() : null,
        reason,
      },
    });

    const scopeLabel = SANCTION_SCOPE_VI_LABELS[scope];
    const expirySummary = expiresAt
      ? `đến ${formatVnDateTime(expiresAt)}`
      : "vô thời hạn";

    await tx.insert(notifications).values({
      userId: validation.target.id,
      type: "user_sanction_applied",
      title: "Tài khoản nhận hạn chế theo phạm vi",
      bodyPlain: `Quản trị viên đã áp dụng hạn chế quyền ${scopeLabel} (${expirySummary}). Lý do: ${reason}`,
      actionUrl: "/candidate",
      payloadJson: {
        sanctionId: inserted.id,
        scope,
        duration,
        expiresAt: expiresAt ? expiresAt.toISOString() : null,
      },
      createdAt: now,
    });

    return {
      ok: true as const,
      sanction: inserted,
    };
  });
}

/**
 * Revokes an active scoped soft sanction immediately, recording audit trail and
 * notifying the user in-app.
 */
export async function revokeUserSanction(
  params: RevokeUserSanctionInput &
    AdminAuditContext & {
      actorUserId: string;
      now?: Date;
    }
): Promise<
  UserSanctionServiceResult<{
    sanctionId: string;
    userId: string;
    scope: UserSanctionScope;
    revokedAt: Date;
  }>
> {
  const parsed = revokeUserSanctionSchema.safeParse({
    sanctionId: params.sanctionId,
    reason: params.reason,
  });
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Dữ liệu gỡ hạn chế không hợp lệ.",
      code: "VALIDATION_ERROR",
      statusCode: 400,
    };
  }

  const { sanctionId, reason } = parsed.data;
  const now = params.now ?? new Date();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        id: userSanctions.id,
        userId: userSanctions.userId,
        scope: userSanctions.scope,
        revokedAt: userSanctions.revokedAt,
      })
      .from(userSanctions)
      .where(eq(userSanctions.id, sanctionId))
      .limit(1);

    if (!existing) {
      return {
        ok: false as const,
        error: "Không tìm thấy bản ghi hạn chế trên hệ thống.",
        code: "SANCTION_NOT_FOUND",
        statusCode: 404,
      };
    }

    if (existing.revokedAt !== null) {
      return {
        ok: false as const,
        error: "Hạn chế này đã được gỡ bỏ hoặc đã hết hạn trước đó.",
        code: "SANCTION_ALREADY_REVOKED",
        statusCode: 409,
      };
    }

    if (existing.userId === params.actorUserId) {
      return {
        ok: false as const,
        error: "Không thể tự gỡ hạn chế trên chính tài khoản của bạn.",
        code: "SELF_ACTION_FORBIDDEN",
        statusCode: 400,
      };
    }

    const lockedRows = await lockActorAndTargetUsers(tx, params.actorUserId, existing.userId);
    const actor = lockedRows.find((row) => row.id === params.actorUserId);
    const target = lockedRows.find((row) => row.id === existing.userId);
    const validation = validateSanctionActors(actor, target, now);
    if (!validation.ok) {
      return validation;
    }

    const [updated] = await tx
      .update(userSanctions)
      .set({
        revokedAt: now,
        revokedByUserId: validation.actor.id,
        revokeReasonPlain: reason ?? null,
      })
      .where(and(eq(userSanctions.id, existing.id), isNull(userSanctions.revokedAt)))
      .returning({ id: userSanctions.id });

    if (!updated) {
      return {
        ok: false as const,
        error: "Hạn chế này đã được gỡ bỏ trước đó.",
        code: "SANCTION_ALREADY_REVOKED",
        statusCode: 409,
      };
    }

    await tx.insert(auditLogs).values({
      actorUserId: validation.actor.id,
      organizationId: null,
      action: "admin.user.sanction_revoked",
      targetType: "user_sanction",
      targetId: existing.id,
      ipHash: params.ipHash ?? null,
      userAgent: params.userAgent ?? null,
      metadataJson: {
        targetUserId: validation.target.id,
        targetEmail: validation.target.email,
        targetName: validation.target.name,
        targetRole: validation.target.platformRole,
        scope: existing.scope,
        ...(reason ? { reason } : {}),
      },
    });

    const scopeLabel = SANCTION_SCOPE_VI_LABELS[existing.scope];
    await tx.insert(notifications).values({
      userId: validation.target.id,
      type: "user_sanction_revoked",
      title: "Hạn chế phạm vi tài khoản đã được gỡ bỏ",
      bodyPlain: reason
        ? `Quản trị viên đã gỡ bỏ hạn chế quyền ${scopeLabel} cho tài khoản của bạn. Ghi chú: ${reason}`
        : `Quản trị viên đã gỡ bỏ hạn chế quyền ${scopeLabel} cho tài khoản của bạn. Bạn có thể sử dụng lại bình thường.`,
      actionUrl: "/candidate",
      payloadJson: {
        sanctionId: existing.id,
        scope: existing.scope,
        ...(reason ? { reason } : {}),
      },
      createdAt: now,
    });

    return {
      ok: true as const,
      sanctionId: existing.id,
      userId: validation.target.id,
      scope: existing.scope,
      revokedAt: now,
    };
  });
}

/**
 * Daily cron sweep that batch-clears expired timed account bans (`users.ban_expires_at <= now`)
 * and batch-closes expired scoped sanctions (`user_sanctions.expires_at <= now`), recording
 * system audit logs and in-app notifications sequentially (Vercel Serverless & PM-011 safe).
 */
export async function expireTimedBansAndSanctions(
  now: Date = new Date()
): Promise<ExpireTimedBansAndSanctionsResult> {
  const expiredBans = await db
    .update(users)
    .set({
      bannedAt: null,
      banExpiresAt: null,
      banReason: null,
      updatedAt: now,
    })
    .where(
      and(
        isNotNull(users.bannedAt),
        isNotNull(users.banExpiresAt),
        lte(users.banExpiresAt, now)
      )
    )
    .returning({
      id: users.id,
      name: users.name,
      email: users.email,
    });

  if (expiredBans.length > 0) {
    await db.insert(auditLogs).values(
      expiredBans.map((row) => ({
        actorUserId: null,
        organizationId: null,
        action: "system.user.ban_expired",
        targetType: "user",
        targetId: row.id,
        ipHash: null,
        userAgent: "cron/daily",
        metadataJson: {
          targetEmail: row.email,
          targetName: row.name,
          expiredAt: now.toISOString(),
        },
        createdAt: now,
      }))
    );

    await db.insert(notifications).values(
      expiredBans.map((row) => ({
        userId: row.id,
        type: "user_ban_expired",
        title: "Thời hạn tạm khóa tài khoản đã kết thúc",
        bodyPlain:
          "Thời hạn tạm khóa tài khoản của bạn đã kết thúc. Bạn có thể đăng nhập lại và sử dụng VN.ITJobs bình thường.",
        actionUrl: "/candidate",
        payloadJson: {
          expiredAt: now.toISOString(),
        },
        createdAt: now,
      }))
    );
  }

  const expiredSanctions = await db
    .update(userSanctions)
    .set({
      revokedAt: now,
      revokeReasonPlain: "Hết thời hạn áp dụng (hệ thống tự động gỡ)",
    })
    .where(
      and(
        isNull(userSanctions.revokedAt),
        isNotNull(userSanctions.expiresAt),
        lte(userSanctions.expiresAt, now)
      )
    )
    .returning({
      id: userSanctions.id,
      userId: userSanctions.userId,
      scope: userSanctions.scope,
    });

  if (expiredSanctions.length > 0) {
    await db.insert(auditLogs).values(
      expiredSanctions.map((row) => ({
        actorUserId: null,
        organizationId: null,
        action: "system.user.sanction_expired",
        targetType: "user_sanction",
        targetId: row.id,
        ipHash: null,
        userAgent: "cron/daily",
        metadataJson: {
          targetUserId: row.userId,
          scope: row.scope,
          expiredAt: now.toISOString(),
        },
        createdAt: now,
      }))
    );

    await db.insert(notifications).values(
      expiredSanctions.map((row) => ({
        userId: row.userId,
        type: "user_sanction_expired",
        title: "Hạn chế theo phạm vi đã hết hiệu lực",
        bodyPlain: `Thời hạn hạn chế quyền ${SANCTION_SCOPE_VI_LABELS[row.scope]} cho tài khoản của bạn đã kết thúc. Bạn có thể sử dụng lại bình thường.`,
        actionUrl: "/candidate",
        payloadJson: {
          sanctionId: row.id,
          scope: row.scope,
          expiredAt: now.toISOString(),
        },
        createdAt: now,
      }))
    );
  }

  return {
    expiredBansCount: expiredBans.length,
    expiredSanctionsCount: expiredSanctions.length,
  };
}
