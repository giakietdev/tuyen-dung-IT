import { and, asc, eq, inArray } from "drizzle-orm";
import type { db } from "@/db";
import { interviewerAvailabilitySlots } from "@/db/schema";

export type SlotReleaseTx =
  | typeof db
  | Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Releases booked interviewer availability slots for the given interview rounds
 * using strict deterministic global lock ordering (`ORDER BY id ASC FOR UPDATE`).
 *
 * Matches Panel booking (`selectInterviewSlotOption` in `scheduling/service.ts`)
 * so concurrent booking vs. cancel/reject/withdraw/account-delete transactions
 * acquire row locks in identical ascending `id` order and cannot AB-BA deadlock (`40P01`).
 */
export async function releaseBookedSlotsOrdered(
  tx: SlotReleaseTx,
  roundIds: readonly string[]
): Promise<string[]> {
  const uniqueRoundIds = Array.from(new Set(roundIds));
  if (uniqueRoundIds.length === 0) {
    return [];
  }

  const lockedSlots = await tx
    .select({ id: interviewerAvailabilitySlots.id })
    .from(interviewerAvailabilitySlots)
    .where(
      and(
        inArray(interviewerAvailabilitySlots.bookedByRoundId, uniqueRoundIds),
        eq(interviewerAvailabilitySlots.status, "booked")
      )
    )
    .orderBy(asc(interviewerAvailabilitySlots.id))
    .for("update");

  if (lockedSlots.length === 0) {
    return [];
  }

  const lockedIds = lockedSlots.map((slot) => slot.id);
  const released = await tx
    .update(interviewerAvailabilitySlots)
    .set({
      status: "open",
      bookedByRoundId: null,
    })
    .where(inArray(interviewerAvailabilitySlots.id, lockedIds))
    .returning({ id: interviewerAvailabilitySlots.id });

  return released.map((slot) => slot.id);
}
