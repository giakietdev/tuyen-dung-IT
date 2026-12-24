import { and, asc, desc, eq, ilike, or } from "drizzle-orm";
import { db } from "@/db";
import {
  auditLogs,
  moderationFilterRules,
  type ModerationFilterCategory,
  type ModerationFilterSeverity,
} from "@/db/schema";
import {
  createModerationFilterRuleSchema,
  deleteModerationFilterRuleSchema,
  testModerationFilterSampleSchema,
  updateModerationFilterRuleSchema,
  type CreateModerationFilterRuleInput,
  type DeleteModerationFilterRuleInput,
  type UpdateModerationFilterRuleInput,
} from "@/features/moderation/filter-rules-schemas";
import {
  MODERATION_FILTER_CACHE_TTL_SECONDS,
  MODERATION_FILTER_SMART_UNACCENT_MIN_CHARS,
} from "@/lib/constants";
import { logger } from "@/lib/logger";
import { getRedisClient, withRedisTimeout } from "@/lib/redis";

export const MODERATION_FILTER_RULES_REDIS_KEY = "vnitjobs:moderation:filter_rules" as const;

export interface ModerationFilterRuleRecord {
  id: string;
  term: string;
  normalizedTerm: string;
  category: ModerationFilterCategory;
  severity: ModerationFilterSeverity;
  matchUnaccented: boolean;
  reasonTemplate: string | null;
  isActive: boolean;
  createdByUserId: string | null;
  updatedByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ActiveModerationFilterRule {
  id: string;
  term: string;
  normalizedTerm: string;
  category: ModerationFilterCategory;
  severity: ModerationFilterSeverity;
  matchUnaccented: boolean;
  reasonTemplate: string | null;
}

export interface DynamicRuleMatch {
  ruleId: string;
  ruleSlug: string;
  term: string;
  category: ModerationFilterCategory;
  severity: ModerationFilterSeverity;
  matchUnaccented: boolean;
  reason: string;
}

export interface DynamicFilterScanResult {
  matches: DynamicRuleMatch[];
  matchedRuleIds: string[];
  highestSeverity: ModerationFilterSeverity | null;
  reasons: string[];
}

export interface FilterSampleTestResult {
  baselineMatches: string[];
  dynamicMatches: DynamicRuleMatch[];
  decision: "allow" | "require_moderation";
  riskLevel: "low" | "medium" | "high";
  reasons: string[];
}

export type FilterRuleServiceResult<T extends object = object> =
  | ({ ok: true } & T)
  | { ok: false; error: string; code: string; statusCode: number };

export interface FilterRuleAuditContext {
  actorUserId: string;
  ipHash?: string | null;
  userAgent?: string | null;
}

interface FilterRulesRamCacheEntry {
  rules: ActiveModerationFilterRule[];
  expiresAtMs: number;
}

const globalForFilterRules = globalThis as typeof globalThis & {
  __vnitjobsModerationFilterRulesCache?: FilterRulesRamCacheEntry | null;
};

/**
 * Smart Vietnamese diacritic stripping decision:
 * - Multi-word phrases or terms >= 6 chars use unaccented matching to catch diacritic-stripped evasion.
 * - Short single tokens (< 6 chars like "nữ", "nam", "cọc") keep diacritics so "nữ" never matches "menu"/"GNU".
 */
export function shouldUseUnaccentedMatching(term: string): boolean {
  const trimmed = term.trim();
  return trimmed.length >= MODERATION_FILTER_SMART_UNACCENT_MIN_CHARS || /\s/.test(trimmed);
}

/**
 * Normalizes text while stripping Vietnamese diacritics (homoglyph + zero-width resistant).
 */
export function normalizeUnaccentedForFilter(raw: string): string {
  if (!raw) {
    return "";
  }
  return raw
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, "")
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Normalizes text while preserving Vietnamese diacritics (NFKC + strip zero-width + lowercase).
 */
export function normalizeAccentedForFilter(raw: string): string {
  if (!raw) {
    return "";
  }
  return raw
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeTermForRule(term: string, matchUnaccented: boolean): string {
  return matchUnaccented
    ? normalizeUnaccentedForFilter(term)
    : normalizeAccentedForFilter(term);
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildDynamicRulePattern(normalizedTerm: string, matchUnaccented: boolean): RegExp {
  const escaped = escapeRegExp(normalizedTerm).replace(/\s+/g, "\\s+");
  if (matchUnaccented) {
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i");
  }
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?:$|[^\\p{L}\\p{N}])`, "iu");
}

function formatDefaultDynamicReason(rule: ActiveModerationFilterRule): string {
  const custom = rule.reasonTemplate?.trim();
  if (custom) {
    return custom;
  }
  switch (rule.category) {
    case "discrimination":
      return `Nội dung có dấu hiệu phân biệt đối xử trong tuyển dụng ("${rule.term}", Bộ luật Lao động 2019 Điều 8).`;
    case "fee_deposit":
      return `Phát hiện từ khóa thu phí hoặc đặt cọc ("${rule.term}").`;
    case "gambling":
      return `Phát hiện từ khóa liên quan cá cược / cờ bạc ("${rule.term}").`;
    case "classic_scam":
      return `Phát hiện dấu hiệu tin tuyển dụng lừa đảo ("${rule.term}").`;
    case "custom_blocked":
      return `Nội dung khớp từ khóa hạn chế của hệ thống ("${rule.term}").`;
  }
}

function getPgErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }
  const direct = (error as { code?: unknown }).code;
  if (typeof direct === "string") {
    return direct;
  }
  const cause = (error as { cause?: { code?: unknown } }).cause;
  return typeof cause?.code === "string" ? cause.code : undefined;
}

function parseCachedActiveRules(raw: unknown): ActiveModerationFilterRule[] | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  let candidate: unknown = raw;
  if (typeof candidate === "string") {
    try {
      candidate = JSON.parse(candidate) as unknown;
    } catch {
      return null;
    }
  }
  if (!Array.isArray(candidate)) {
    return null;
  }
  return candidate as ActiveModerationFilterRule[];
}

export async function invalidateModerationFilterRulesCache(): Promise<void> {
  globalForFilterRules.__vnitjobsModerationFilterRulesCache = null;
  const redis = getRedisClient();
  if (redis) {
    try {
      await withRedisTimeout(
        redis.del(MODERATION_FILTER_RULES_REDIS_KEY),
        "moderationFilterRules.invalidate"
      );
    } catch (err) {
      logger.warn({ err }, "Failed to invalidate moderation filter rules Redis cache");
    }
  }
}

export function resetModerationFilterRulesCacheForTests(): void {
  globalForFilterRules.__vnitjobsModerationFilterRulesCache = null;
}

/**
 * Loads active dynamic filter rules with 10-minute Redis cache + bounded in-RAM fallback.
 */
export async function getActiveModerationFilterRules(
  options: { bypassCache?: boolean } = {}
): Promise<ActiveModerationFilterRule[]> {
  const nowMs = Date.now();
  if (!options.bypassCache) {
    const ram = globalForFilterRules.__vnitjobsModerationFilterRulesCache;
    if (ram && ram.expiresAtMs > nowMs) {
      return ram.rules;
    }

    const redis = getRedisClient();
    if (redis) {
      try {
        const raw = await withRedisTimeout(
          redis.get<unknown>(MODERATION_FILTER_RULES_REDIS_KEY),
          "moderationFilterRules.get"
        );
        const parsed = parseCachedActiveRules(raw);
        if (parsed) {
          globalForFilterRules.__vnitjobsModerationFilterRulesCache = {
            rules: parsed,
            expiresAtMs: nowMs + MODERATION_FILTER_CACHE_TTL_SECONDS * 1000,
          };
          return parsed;
        }
      } catch (err) {
        logger.warn({ err }, "Failed to read moderation filter rules from Redis; reading DB");
      }
    }
  }

  const rows = await db
    .select({
      id: moderationFilterRules.id,
      term: moderationFilterRules.term,
      normalizedTerm: moderationFilterRules.normalizedTerm,
      category: moderationFilterRules.category,
      severity: moderationFilterRules.severity,
      matchUnaccented: moderationFilterRules.matchUnaccented,
      reasonTemplate: moderationFilterRules.reasonTemplate,
    })
    .from(moderationFilterRules)
    .where(eq(moderationFilterRules.isActive, true))
    .orderBy(asc(moderationFilterRules.category), asc(moderationFilterRules.term));

  globalForFilterRules.__vnitjobsModerationFilterRulesCache = {
    rules: rows,
    expiresAtMs: nowMs + MODERATION_FILTER_CACHE_TTL_SECONDS * 1000,
  };

  const redis = getRedisClient();
  if (redis) {
    try {
      await withRedisTimeout(
        redis.set(MODERATION_FILTER_RULES_REDIS_KEY, JSON.stringify(rows), {
          ex: MODERATION_FILTER_CACHE_TTL_SECONDS,
        }),
        "moderationFilterRules.set"
      );
    } catch (err) {
      logger.warn({ err }, "Failed to write moderation filter rules to Redis cache");
    }
  }

  return rows;
}

/**
 * Pure scanner matching raw text against a provided list of active dynamic rules.
 */
export function matchTextAgainstDynamicRules(
  rawText: string,
  rules: readonly ActiveModerationFilterRule[]
): DynamicFilterScanResult {
  if (!rawText.trim() || rules.length === 0) {
    return { matches: [], matchedRuleIds: [], highestSeverity: null, reasons: [] };
  }

  const unaccentedText = normalizeUnaccentedForFilter(rawText);
  const accentedText = normalizeAccentedForFilter(rawText);

  const matches: DynamicRuleMatch[] = [];
  const reasons: string[] = [];
  let highestSeverity: ModerationFilterSeverity | null = null;

  for (const rule of rules) {
    const normalizedNeedle = normalizeTermForRule(rule.term, rule.matchUnaccented);
    if (!normalizedNeedle) {
      continue;
    }
    const haystack = rule.matchUnaccented ? unaccentedText : accentedText;
    const pattern = buildDynamicRulePattern(normalizedNeedle, rule.matchUnaccented);
    if (!pattern.test(haystack)) {
      continue;
    }

    const reason = formatDefaultDynamicReason(rule);
    matches.push({
      ruleId: rule.id,
      ruleSlug: `dynamic:${rule.category}:${normalizedNeedle.replace(/\s+/g, "_")}`,
      term: rule.term,
      category: rule.category,
      severity: rule.severity,
      matchUnaccented: rule.matchUnaccented,
      reason,
    });
    if (!reasons.includes(reason)) {
      reasons.push(reason);
    }
    if (rule.severity === "severe") {
      highestSeverity = "severe";
    } else if (highestSeverity === null) {
      highestSeverity = "mild";
    }
  }

  return {
    matches,
    matchedRuleIds: matches.map((m) => m.ruleSlug),
    highestSeverity,
    reasons,
  };
}

/**
 * Loads active dynamic rules (cached) and scans text against them.
 */
export async function scanTextAgainstDynamicRules(
  rawText: string,
  options: { bypassCache?: boolean } = {}
): Promise<DynamicFilterScanResult> {
  if (!rawText.trim()) {
    return { matches: [], matchedRuleIds: [], highestSeverity: null, reasons: [] };
  }
  const activeRules = await getActiveModerationFilterRules(options);
  return matchTextAgainstDynamicRules(rawText, activeRules);
}

export async function listModerationFilterRules(filters?: {
  category?: ModerationFilterCategory | "all";
  severity?: ModerationFilterSeverity | "all";
  isActive?: boolean | "all";
  query?: string;
}): Promise<ModerationFilterRuleRecord[]> {
  const predicates = [];
  if (filters?.category && filters.category !== "all") {
    predicates.push(eq(moderationFilterRules.category, filters.category));
  }
  if (filters?.severity && filters.severity !== "all") {
    predicates.push(eq(moderationFilterRules.severity, filters.severity));
  }
  if (typeof filters?.isActive === "boolean") {
    predicates.push(eq(moderationFilterRules.isActive, filters.isActive));
  }
  const trimmedQ = filters?.query?.trim();
  if (trimmedQ) {
    const pattern = `%${trimmedQ}%`;
    predicates.push(
      or(
        ilike(moderationFilterRules.term, pattern),
        ilike(moderationFilterRules.normalizedTerm, pattern),
        ilike(moderationFilterRules.reasonTemplate, pattern)
      )
    );
  }

  return await db
    .select()
    .from(moderationFilterRules)
    .where(predicates.length > 0 ? and(...predicates) : undefined)
    .orderBy(desc(moderationFilterRules.updatedAt), asc(moderationFilterRules.term));
}

export async function createModerationFilterRule(
  input: CreateModerationFilterRuleInput,
  ctx: FilterRuleAuditContext
): Promise<FilterRuleServiceResult<{ rule: ModerationFilterRuleRecord }>> {
  const parsed = createModerationFilterRuleSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Dữ liệu luật lọc không hợp lệ.",
      code: "VALIDATION_ERROR",
      statusCode: 400,
    };
  }

  const data = parsed.data;
  const matchUnaccented =
    data.matchUnaccented !== undefined
      ? data.matchUnaccented
      : shouldUseUnaccentedMatching(data.term);
  const normalizedTerm = normalizeTermForRule(data.term, matchUnaccented);
  if (!normalizedTerm) {
    return {
      ok: false,
      error: "Từ khóa lọc không chứa ký tự hợp lệ.",
      code: "VALIDATION_ERROR",
      statusCode: 400,
    };
  }

  const now = new Date();
  try {
    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(moderationFilterRules)
        .values({
          term: data.term,
          normalizedTerm,
          category: data.category,
          severity: data.severity,
          matchUnaccented,
          reasonTemplate: data.reasonTemplate?.trim() || null,
          isActive: data.isActive,
          createdByUserId: ctx.actorUserId,
          updatedByUserId: ctx.actorUserId,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      if (!row) {
        throw new Error("Failed to insert moderation filter rule");
      }

      await tx.insert(auditLogs).values({
        actorUserId: ctx.actorUserId,
        action: "admin.filter_rule.created",
        targetType: "filter_rule",
        targetId: row.id,
        ipHash: ctx.ipHash ?? null,
        userAgent: ctx.userAgent ?? null,
        metadataJson: {
          term: row.term,
          normalizedTerm: row.normalizedTerm,
          category: row.category,
          severity: row.severity,
          matchUnaccented: row.matchUnaccented,
          isActive: row.isActive,
        },
      });

      return row;
    });

    await invalidateModerationFilterRulesCache();
    return { ok: true, rule: created };
  } catch (error) {
    if (getPgErrorCode(error) === "23505") {
      return {
        ok: false,
        error: "Từ khóa lọc này đã tồn tại trong cùng hạng mục.",
        code: "DUPLICATE_RULE",
        statusCode: 409,
      };
    }
    throw error;
  }
}

export async function updateModerationFilterRule(
  input: UpdateModerationFilterRuleInput,
  ctx: FilterRuleAuditContext
): Promise<FilterRuleServiceResult<{ rule: ModerationFilterRuleRecord }>> {
  const parsed = updateModerationFilterRuleSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Dữ liệu cập nhật luật lọc không hợp lệ.",
      code: "VALIDATION_ERROR",
      statusCode: 400,
    };
  }

  const data = parsed.data;
  const now = new Date();

  try {
    const updated = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(moderationFilterRules)
        .where(eq(moderationFilterRules.id, data.id))
        .for("update");

      if (!existing) {
        return null;
      }

      const nextTerm = data.term ?? existing.term;
      const nextMatchUnaccented =
        data.matchUnaccented !== undefined
          ? data.matchUnaccented
          : data.term !== undefined
            ? shouldUseUnaccentedMatching(nextTerm)
            : existing.matchUnaccented;
      const nextNormalizedTerm = normalizeTermForRule(nextTerm, nextMatchUnaccented);
      const nextCategory = data.category ?? existing.category;
      const nextSeverity = data.severity ?? existing.severity;
      const nextIsActive = data.isActive ?? existing.isActive;
      const nextReasonTemplate =
        data.reasonTemplate !== undefined
          ? data.reasonTemplate?.trim() || null
          : existing.reasonTemplate;

      const [row] = await tx
        .update(moderationFilterRules)
        .set({
          term: nextTerm,
          normalizedTerm: nextNormalizedTerm,
          category: nextCategory,
          severity: nextSeverity,
          matchUnaccented: nextMatchUnaccented,
          reasonTemplate: nextReasonTemplate,
          isActive: nextIsActive,
          updatedByUserId: ctx.actorUserId,
          updatedAt: now,
        })
        .where(eq(moderationFilterRules.id, existing.id))
        .returning();

      if (!row) {
        throw new Error("Failed to update moderation filter rule");
      }

      await tx.insert(auditLogs).values({
        actorUserId: ctx.actorUserId,
        action: "admin.filter_rule.updated",
        targetType: "filter_rule",
        targetId: row.id,
        ipHash: ctx.ipHash ?? null,
        userAgent: ctx.userAgent ?? null,
        metadataJson: {
          before: {
            term: existing.term,
            category: existing.category,
            severity: existing.severity,
            matchUnaccented: existing.matchUnaccented,
            isActive: existing.isActive,
          },
          after: {
            term: row.term,
            category: row.category,
            severity: row.severity,
            matchUnaccented: row.matchUnaccented,
            isActive: row.isActive,
          },
        },
      });

      return row;
    });

    if (!updated) {
      return {
        ok: false,
        error: "Không tìm thấy luật lọc cần cập nhật.",
        code: "NOT_FOUND",
        statusCode: 404,
      };
    }

    await invalidateModerationFilterRulesCache();
    return { ok: true, rule: updated };
  } catch (error) {
    if (getPgErrorCode(error) === "23505") {
      return {
        ok: false,
        error: "Từ khóa lọc này đã tồn tại trong cùng hạng mục.",
        code: "DUPLICATE_RULE",
        statusCode: 409,
      };
    }
    throw error;
  }
}

export async function deleteModerationFilterRule(
  input: DeleteModerationFilterRuleInput,
  ctx: FilterRuleAuditContext
): Promise<FilterRuleServiceResult<{ deletedRuleId: string }>> {
  const parsed = deleteModerationFilterRuleSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Mã luật lọc không hợp lệ.",
      code: "VALIDATION_ERROR",
      statusCode: 400,
    };
  }

  const deleted = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(moderationFilterRules)
      .where(eq(moderationFilterRules.id, parsed.data.id))
      .for("update");

    if (!existing) {
      return null;
    }

    await tx.delete(moderationFilterRules).where(eq(moderationFilterRules.id, existing.id));

    await tx.insert(auditLogs).values({
      actorUserId: ctx.actorUserId,
      action: "admin.filter_rule.deleted",
      targetType: "filter_rule",
      targetId: existing.id,
      ipHash: ctx.ipHash ?? null,
      userAgent: ctx.userAgent ?? null,
      metadataJson: {
        term: existing.term,
        normalizedTerm: existing.normalizedTerm,
        category: existing.category,
        severity: existing.severity,
      },
    });

    return existing;
  });

  if (!deleted) {
    return {
      ok: false,
      error: "Không tìm thấy luật lọc cần xóa.",
      code: "NOT_FOUND",
      statusCode: 404,
    };
  }

  await invalidateModerationFilterRulesCache();
  return { ok: true, deletedRuleId: deleted.id };
}

/**
 * Tests sample text against both the 18 baseline deterministic scam rules and active dynamic DB rules.
 */
export async function testModerationFilterSample(
  sampleText: string
): Promise<FilterRuleServiceResult<{ result: FilterSampleTestResult }>> {
  const parsed = testModerationFilterSampleSchema.safeParse({ sampleText });
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Nội dung kiểm thử không hợp lệ.",
      code: "VALIDATION_ERROR",
      statusCode: 400,
    };
  }

  const { runDeterministicScamScan } = await import("@/features/ai/scam-moderation");
  const baseline = runDeterministicScamScan({
    title: parsed.data.sampleText,
    descriptionPlain: "",
  });
  const dynamic = await scanTextAgainstDynamicRules(parsed.data.sampleText);

  const reasons: string[] = [];
  if (baseline.matchedRules.length > 0) {
    reasons.push(`Phát hiện từ khóa rủi ro nền (${baseline.matchedRules.join(", ")}).`);
  }
  for (const reason of dynamic.reasons) {
    if (!reasons.includes(reason)) {
      reasons.push(reason);
    }
  }

  const hasSevere = baseline.riskLevel === "high" || dynamic.highestSeverity === "severe";
  const hasMild = dynamic.highestSeverity === "mild";
  const riskLevel: "low" | "medium" | "high" = hasSevere ? "high" : hasMild ? "medium" : "low";
  const decision: "allow" | "require_moderation" =
    riskLevel === "low" ? "allow" : "require_moderation";

  return {
    ok: true,
    result: {
      baselineMatches: baseline.matchedRules,
      dynamicMatches: dynamic.matches,
      decision,
      riskLevel,
      reasons,
    },
  };
}
