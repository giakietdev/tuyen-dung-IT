import { and, eq, isNotNull, lte } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import type { SanctionDurationPreset } from "@/lib/constants";

const DURATION_PRESET_MS: Readonly<Record<Exclude<SanctionDurationPreset, "permanent">, number>> = {
  "24h": 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000,
};

/**
 * Computes the expiry timestamp for a timed ban or soft sanction preset.
 * Returns `null` for `"permanent"`.
 */
export function computeDurationExpiresAt(
  duration: SanctionDurationPreset,
  now: Date = new Date()
): Date | null {
  if (duration === "permanent") {
    return null;
  }
  return new Date(now.getTime() + DURATION_PRESET_MS[duration]);
}

/**
 * Returns true if the user has a timed ban whose expiry timestamp is at or before `now`.
 */
export function isUserTimedBanExpired(
  user: { bannedAt: Date | null; banExpiresAt?: Date | null },
  now: Date = new Date()
): boolean {
  if (user.bannedAt === null || !user.banExpiresAt) {
    return false;
  }
  return user.banExpiresAt.getTime() <= now.getTime();
}

/**
 * Returns true iff the user currently has an active (permanent or unexpired timed) ban.
 */
export function isUserActivelyBanned(
  user: { bannedAt: Date | null; banExpiresAt?: Date | null },
  now: Date = new Date()
): boolean {
  if (user.bannedAt === null) {
    return false;
  }
  if (user.banExpiresAt && user.banExpiresAt.getTime() <= now.getTime()) {
    return false;
  }
  return true;
}

/**
 * Atomically clears an expired timed ban on `users` so the user can sign in immediately
 * without waiting for the daily cron sweep. The WHERE predicate guards against racing
 * with a concurrent re-ban that set a newer future `ban_expires_at` or `NULL`.
 */
export async function clearExpiredTimedBanIfDue(
  userId: string,
  now: Date = new Date()
): Promise<boolean> {
  const updated = await db
    .update(users)
    .set({
      bannedAt: null,
      banExpiresAt: null,
      banReason: null,
      updatedAt: now,
    })
    .where(
      and(
        eq(users.id, userId),
        isNotNull(users.bannedAt),
        isNotNull(users.banExpiresAt),
        lte(users.banExpiresAt, now)
      )
    )
    .returning({ id: users.id });

  return updated.length > 0;
}
