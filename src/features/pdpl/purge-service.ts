import { and, asc, eq, inArray, isNotNull, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { aiAnalysisCache, applicationEvents, applications } from "@/db/schema";
import { PDPL_CV_PURGE_DAYS, PDPL_PURGE_BATCH_SIZE } from "@/lib/constants";
import { logger } from "@/lib/logger";
import { deletePrivateObject } from "@/lib/storage";

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MAX_PDPL_PURGE_SCAN_LIMIT = 300;

export interface PdplPurgeOptions {
  batchSize?: number;
  retentionDays?: number;
  deleteObject?: (key: string) => Promise<void>;
}

export interface PdplPurgeResult {
  scannedCount: number;
  purgedCount: number;
  storageDeletedCount: number;
  storageFailedCount: number;
  purgedApplicationIds: string[];
  failedApplicationIds: string[];
}

function isStorageNotFoundError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const err = error as {
    status?: unknown;
    statusCode?: unknown;
    code?: unknown;
    message?: unknown;
  };
  if (err.status === 404 || err.statusCode === 404) {
    return true;
  }
  if (err.code === "ENOENT" || err.code === "NoSuchKey") {
    return true;
  }
  if (typeof err.message === "string") {
    return (
      /\b404\b/i.test(err.message) ||
      /not[\s_-]?found/i.test(err.message) ||
      /no\s+such\s+(?:file|key|object)/i.test(err.message) ||
      /\benoent\b/i.test(err.message)
    );
  }
  return false;
}

/**
 * PDPL 91/2025/QH15 Article 25 Auto-Purge (PM-004 compliant):
 * - Keyset-paginated loop ordered deterministically by `(closed_at ASC, id ASC)` up to
 *   `maxScan = Math.min(batchSize * 3, 300)` so head-of-line storage errors never starve
 *   later eligible rows from reaching `batchSize` purged records.
 * - Selects rejected/withdrawn/offer_declined applications older than 30 days without `cv_retention_consent`.
 * - Treats 404 / "not found" storage errors as idempotent already-deleted (`logger.warn`) and
 *   proceeds with DB purge; skips only real 5xx/network storage errors while advancing the cursor.
 * - Atomically scrubs CV fields (`WHERE id = $id AND cv_purged_at IS NULL`), removes linked
 *   `ai_analysis_cache` rows, and logs an `internal_only` `cv_purged_pdpl` event.
 * - Preserves `applications` row metadata (`closedAt`, `lifecycleState`, `firstRespondedAt`) so
 *   30-day reapply cooldown and 90-day Company Trust Metrics remain accurate.
 */
export async function purgeExpiredRejectedCvs(
  now: Date = new Date(),
  options: PdplPurgeOptions = {}
): Promise<PdplPurgeResult> {
  const batchSize = Math.min(
    Math.max(Math.trunc(options.batchSize ?? PDPL_PURGE_BATCH_SIZE), 1),
    PDPL_PURGE_BATCH_SIZE
  );
  const maxScan = Math.min(batchSize * 3, MAX_PDPL_PURGE_SCAN_LIMIT);
  const retentionDays = Math.max(1, Math.trunc(options.retentionDays ?? PDPL_CV_PURGE_DAYS));
  const deleteObject = options.deleteObject ?? deletePrivateObject;
  const cutoff = new Date(now.getTime() - retentionDays * MS_PER_DAY);

  const baseWhere = and(
    inArray(applications.lifecycleState, ["rejected", "withdrawn", "offer_declined"]),
    eq(applications.cvRetentionConsent, false),
    isNull(applications.cvPurgedAt),
    isNotNull(applications.closedAt),
    lte(applications.closedAt, cutoff),
    or(
      isNotNull(applications.cvSnapshotStorageKey),
      isNotNull(applications.cvExtractedTextSnapshot),
      isNotNull(applications.coverLetter),
      isNotNull(applications.screeningAnswersJson)
    )
  );

  let scannedCount = 0;
  let purgedCount = 0;
  let storageDeletedCount = 0;
  let storageFailedCount = 0;
  const purgedApplicationIds: string[] = [];
  const failedApplicationIds: string[] = [];

  // Preserve full Postgres microsecond precision in cursor text to avoid JS Date ms truncation loops.
  let cursorClosedAtText: string | null = null;
  let cursorId: string | null = null;

  while (purgedCount < batchSize && scannedCount < maxScan) {
    const pageLimit = Math.min(batchSize - purgedCount, maxScan - scannedCount);
    const cursorWhere: SQL | undefined =
      cursorClosedAtText !== null && cursorId !== null
        ? sql`(${applications.closedAt}, ${applications.id}) > (${cursorClosedAtText}::timestamptz, ${cursorId}::uuid)`
        : undefined;

    const candidates = await db
      .select({
        id: applications.id,
        lifecycleState: applications.lifecycleState,
        closedAt: applications.closedAt,
        closedAtText: sql<string>`${applications.closedAt}::text`,
        cvSnapshotStorageKey: applications.cvSnapshotStorageKey,
        cvExtractedTextSnapshot: applications.cvExtractedTextSnapshot,
      })
      .from(applications)
      .where(cursorWhere ? and(baseWhere, cursorWhere) : baseWhere)
      .orderBy(asc(applications.closedAt), asc(applications.id))
      .limit(pageLimit);

    if (candidates.length === 0) {
      break;
    }

    for (const row of candidates) {
      scannedCount += 1;
      cursorClosedAtText = row.closedAtText;
      cursorId = row.id;

      if (row.cvSnapshotStorageKey) {
        const storageOk = await deleteCvStorageForPurge(
          deleteObject,
          row.id,
          row.cvSnapshotStorageKey
        );
        if (storageOk === "failed") {
          storageFailedCount += 1;
          failedApplicationIds.push(row.id);
          continue;
        }
        if (storageOk === "deleted") {
          storageDeletedCount += 1;
        }
      }

      const wasPurged = await db.transaction(async (tx) => {
        const [updated] = await tx
          .update(applications)
          .set({
            cvSnapshotStorageKey: null,
            cvSnapshotFilename: null,
            cvSnapshotSha256: null,
            cvExtractedTextSnapshot: null,
            coverLetter: null,
            screeningAnswersJson: null,
            cvPurgedAt: now,
            updatedAt: now,
          })
          .where(and(eq(applications.id, row.id), isNull(applications.cvPurgedAt)))
          .returning({ id: applications.id });

        if (!updated) {
          return false;
        }

        await tx
          .delete(aiAnalysisCache)
          .where(eq(aiAnalysisCache.applicationId, row.id));

        await tx.insert(applicationEvents).values({
          applicationId: row.id,
          eventType: "cv_purged_pdpl",
          visibility: "internal_only",
          actorUserId: null,
          payloadJson: {
            policy: "PDPL_91_2025_QH15_ART_25",
            retentionDays,
            lifecycleState: row.lifecycleState,
            closedAt: row.closedAt?.toISOString() ?? null,
            hadStorageKey: row.cvSnapshotStorageKey !== null,
            hadExtractedText: row.cvExtractedTextSnapshot !== null,
            purgedAt: now.toISOString(),
          },
          createdAt: now,
        });

        return true;
      });

      if (wasPurged) {
        purgedCount += 1;
        purgedApplicationIds.push(row.id);
      }
    }

    if (candidates.length < pageLimit) {
      break;
    }
  }

  return {
    scannedCount,
    purgedCount,
    storageDeletedCount,
    storageFailedCount,
    purgedApplicationIds,
    failedApplicationIds,
  };
}

async function deleteCvStorageForPurge(
  deleteObject: (key: string) => Promise<void>,
  applicationId: string,
  storageKey: string
): Promise<"deleted" | "already_missing" | "failed"> {
  try {
    await deleteObject(storageKey);
    return "deleted";
  } catch (storageError) {
    if (isStorageNotFoundError(storageError)) {
      logger.warn(
        {
          err: storageError,
          applicationId,
          storageKey,
        },
        "PDPL purge: storage object already missing (404/not found); proceeding with idempotent DB purge"
      );
      return "already_missing";
    }
    logger.error(
      {
        err: storageError,
        applicationId,
        storageKey,
      },
      "PDPL purge: failed to delete CV storage object; skipping row and advancing cursor"
    );
    return "failed";
  }
}

export interface ExpiredAiCachePurgeOptions {
  batchSize?: number;
}

export interface ExpiredAiCachePurgeResult {
  deletedCount: number;
}

/**
 * Deletes expired rows from `ai_analysis_cache` (`expires_at IS NOT NULL AND expires_at <= now`)
 * in a bounded deterministic batch so daily cron keeps cache storage lean without long table locks.
 */
export async function purgeExpiredAiAnalysisCache(
  now: Date = new Date(),
  options: ExpiredAiCachePurgeOptions = {}
): Promise<ExpiredAiCachePurgeResult> {
  const batchSize = Math.min(Math.max(Math.trunc(options.batchSize ?? 500), 1), 1_000);

  const expiredRows = await db
    .select({ id: aiAnalysisCache.id })
    .from(aiAnalysisCache)
    .where(and(isNotNull(aiAnalysisCache.expiresAt), lte(aiAnalysisCache.expiresAt, now)))
    .orderBy(asc(aiAnalysisCache.expiresAt), asc(aiAnalysisCache.id))
    .limit(batchSize);

  if (expiredRows.length === 0) {
    return { deletedCount: 0 };
  }

  const deleted = await db
    .delete(aiAnalysisCache)
    .where(
      inArray(
        aiAnalysisCache.id,
        expiredRows.map((row) => row.id)
      )
    )
    .returning({ id: aiAnalysisCache.id });

  return { deletedCount: deleted.length };
}
