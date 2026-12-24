import type { Redis } from "@upstash/redis";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { auditLogs, platformSettings } from "@/db/schema";
import {
  MAINTENANCE_DEFAULT_RETRY_AFTER_SECONDS,
  MAINTENANCE_REDIS_KEY,
} from "@/lib/constants";
import { logger } from "@/lib/logger";
import {
  parseMaintenanceSettingValue,
  setMaintenanceRamCache,
  type MaintenanceModeState,
} from "@/lib/maintenance";
import { getRedisClient, withRedisTimeout } from "@/lib/redis";

export const MAINTENANCE_SETTINGS_KEY = "maintenance_mode" as const;

const MIN_RETRY_AFTER_SECONDS = 30;
const MAX_RETRY_AFTER_SECONDS = 86_400;
const MAX_MESSAGE_CHARS = 500;

export const updateMaintenanceModeSchema = z.object({
  enabled: z.boolean(),
  messageVi: z.string().trim().max(MAX_MESSAGE_CHARS).nullish(),
  messageEn: z.string().trim().max(MAX_MESSAGE_CHARS).nullish(),
  estimatedEndAt: z
    .string()
    .trim()
    .nullish()
    .refine(
      (value) => {
        if (!value) return true;
        return !Number.isNaN(new Date(value).getTime());
      },
      { message: "Thời điểm dự kiến hoàn tất không hợp lệ." }
    ),
  retryAfterSeconds: z.coerce
    .number()
    .int()
    .min(MIN_RETRY_AFTER_SECONDS, `Retry-After phải từ ${MIN_RETRY_AFTER_SECONDS} giây trở lên.`)
    .max(MAX_RETRY_AFTER_SECONDS, `Retry-After không được vượt quá ${MAX_RETRY_AFTER_SECONDS} giây.`)
    .default(MAINTENANCE_DEFAULT_RETRY_AFTER_SECONDS),
});

export type UpdateMaintenanceModeInput = z.input<typeof updateMaintenanceModeSchema>;

export interface UpdateMaintenanceModeParams extends UpdateMaintenanceModeInput {
  actorUserId: string;
  ipHash?: string | null;
  userAgent?: string | null;
}

export interface UpdateMaintenanceModeDeps {
  getRedisClientImpl?: () => Redis | null;
}

export interface UpdateMaintenanceModeResult {
  ok: true;
  state: MaintenanceModeState;
  redisSynced: boolean;
}

/**
 * Reads the authoritative maintenance state from `platform_settings('maintenance_mode')`.
 * Defaults cleanly to `enabled: false` if the row does not exist or contains invalid JSON.
 */
export async function getMaintenanceStateFromDb(): Promise<MaintenanceModeState> {
  const [row] = await db
    .select({ valueJson: platformSettings.valueJson })
    .from(platformSettings)
    .where(eq(platformSettings.key, MAINTENANCE_SETTINGS_KEY))
    .limit(1);

  return parseMaintenanceSettingValue(row?.valueJson ?? null);
}

/**
 * Persists Maintenance Mode configuration inside a DB transaction (`platform_settings` + `audit_logs`),
 * updates the local per-isolate RAM cache immediately (0ms visibility), and AWAITS syncing the JSON
 * payload to Upstash Redis (`vnitjobs:maintenance`, no TTL) with bounded timeout and fail-safe warning.
 */
export async function updateMaintenanceMode(
  params: UpdateMaintenanceModeParams,
  deps?: UpdateMaintenanceModeDeps
): Promise<UpdateMaintenanceModeResult> {
  const parsed = updateMaintenanceModeSchema.parse({
    enabled: params.enabled,
    messageVi: params.messageVi,
    messageEn: params.messageEn,
    estimatedEndAt: params.estimatedEndAt,
    retryAfterSeconds: params.retryAfterSeconds,
  });

  const nextState = parseMaintenanceSettingValue({
    enabled: parsed.enabled,
    messageVi: parsed.messageVi ?? null,
    messageEn: parsed.messageEn ?? null,
    estimatedEndAt: parsed.estimatedEndAt ?? null,
    retryAfterSeconds: parsed.retryAfterSeconds,
  });

  const now = new Date();
  const valueJson: Record<string, unknown> = {
    enabled: nextState.enabled,
    messageVi: nextState.messageVi,
    messageEn: nextState.messageEn,
    estimatedEndAt: nextState.estimatedEndAt,
    retryAfterSeconds: nextState.retryAfterSeconds,
  };

  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ valueJson: platformSettings.valueJson })
      .from(platformSettings)
      .where(eq(platformSettings.key, MAINTENANCE_SETTINGS_KEY))
      .limit(1);

    const previousState = parseMaintenanceSettingValue(existing?.valueJson ?? null);

    await tx
      .insert(platformSettings)
      .values({
        key: MAINTENANCE_SETTINGS_KEY,
        valueJson,
        updatedByUserId: params.actorUserId,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: {
          valueJson,
          updatedByUserId: params.actorUserId,
          updatedAt: now,
        },
      });

    await tx.insert(auditLogs).values({
      actorUserId: params.actorUserId,
      action: "admin.system.maintenance_updated",
      targetType: "platform_setting",
      targetId: null,
      ipHash: params.ipHash ?? null,
      userAgent: params.userAgent ?? null,
      metadataJson: {
        settingKey: MAINTENANCE_SETTINGS_KEY,
        previousEnabled: previousState.enabled,
        enabled: nextState.enabled,
        retryAfterSeconds: nextState.retryAfterSeconds,
        estimatedEndAt: nextState.estimatedEndAt,
        hasMessageVi: Boolean(nextState.messageVi),
        hasMessageEn: Boolean(nextState.messageEn),
      },
    });
  });

  // Update per-isolate RAM cache immediately so current instance reflects the toggle in 0ms
  setMaintenanceRamCache(nextState, now.getTime());

  let redisSynced = false;
  const redis = (deps?.getRedisClientImpl ?? getRedisClient)();
  if (redis !== null) {
    try {
      await withRedisTimeout(
        redis.set(MAINTENANCE_REDIS_KEY, JSON.stringify(nextState)),
        "maintenance.syncRedis"
      );
      redisSynced = true;
    } catch (err) {
      logger.warn(
        { err, enabled: nextState.enabled },
        "Failed to sync maintenance mode state to Upstash Redis; DB and local RAM cache were updated"
      );
    }
  }

  return {
    ok: true,
    state: nextState,
    redisSynced,
  };
}
