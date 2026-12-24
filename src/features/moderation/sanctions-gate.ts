import { and, eq, gt, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { userSanctions, type UserSanctionScope } from "@/db/schema";
import { formatVnDateTime } from "@/lib/datetime";

export interface ActiveUserSanction {
  id: string;
  userId: string;
  scope: UserSanctionScope;
  reasonPlain: string;
  startsAt: Date;
  expiresAt: Date | null;
}

const SANCTION_SCOPE_ACTION_LABELS: Readonly<Record<UserSanctionScope, string>> = {
  apply_block: "nộp hồ sơ ứng tuyển",
  chat_mute: "gửi tin nhắn trao đổi tuyển dụng",
  job_post_block: "tạo hoặc xuất bản tin tuyển dụng",
};

/**
 * Lightweight indexed lookup checking whether `userId` currently has an active,
 * unrevoked, unexpired soft sanction for `scope`. Intended strictly for the 3 write gates.
 */
export async function getActiveUserSanction(
  userId: string,
  scope: UserSanctionScope,
  now: Date = new Date()
): Promise<ActiveUserSanction | null> {
  const [row] = await db
    .select({
      id: userSanctions.id,
      userId: userSanctions.userId,
      scope: userSanctions.scope,
      reasonPlain: userSanctions.reasonPlain,
      startsAt: userSanctions.startsAt,
      expiresAt: userSanctions.expiresAt,
    })
    .from(userSanctions)
    .where(
      and(
        eq(userSanctions.userId, userId),
        eq(userSanctions.scope, scope),
        isNull(userSanctions.revokedAt),
        or(isNull(userSanctions.expiresAt), gt(userSanctions.expiresAt, now))
      )
    )
    .limit(1);

  return row ?? null;
}

/**
 * Formats a clear user-facing Vietnamese restriction message explaining the blocked action,
 * expiry timestamp (or permanent duration), and administrator reason.
 */
export function formatSanctionBlockMessage(
  sanction: Pick<ActiveUserSanction, "scope" | "reasonPlain" | "expiresAt">
): string {
  const actionLabel = SANCTION_SCOPE_ACTION_LABELS[sanction.scope];
  const expiryClause = sanction.expiresAt
    ? `đến ${formatVnDateTime(sanction.expiresAt)}`
    : "vô thời hạn";
  const cleanReason = sanction.reasonPlain.trim();
  const reasonClause = cleanReason ? ` Lý do: ${cleanReason}` : "";
  return `Tài khoản của bạn hiện đang bị hạn chế quyền ${actionLabel} (${expiryClause}).${reasonClause}`;
}
