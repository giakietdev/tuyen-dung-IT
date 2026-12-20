"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { auditLogs, jobScreeningQuestions, jobs } from "@/db/schema";
import { analyzeOrganizationKybBrief } from "@/features/admin/ai-org-kyb";
import type { OrgKybAiBriefResult } from "@/features/admin/ai-types";
import type { AdminJobScamSummary } from "@/features/admin/queries";
import { evaluateJobForScam } from "@/features/ai/scam-moderation";
import { AuthGuardError, requirePlatformAdmin } from "@/features/auth/guards";
import { extractRequestConsentMeta } from "@/lib/consent-context";
import { resolveGeminiModel } from "@/lib/gemini";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";
import { stripHtmlToPlainText } from "@/lib/sanitize-html";

const analyzeOrgKybSchema = z.object({
  organizationId: z.uuid("ID doanh nghiệp không hợp lệ."),
  forceRefresh: z.boolean().optional(),
});

const rescanJobScamSchema = z.object({
  jobId: z.uuid("ID tin tuyển dụng không hợp lệ."),
});

export type AnalyzeOrgKybInput = z.input<typeof analyzeOrgKybSchema>;
export type RescanJobScamInput = z.input<typeof rescanJobScamSchema>;

export type AnalyzeOrgKybActionResult =
  | { ok: true; data: OrgKybAiBriefResult }
  | { ok: false; error: string; code?: string };

export type RescanJobScamActionResult =
  | { ok: true; data: AdminJobScamSummary }
  | { ok: false; error: string; code?: string };

async function resolveRequestHeaders(): Promise<Headers | undefined> {
  try {
    return await headers();
  } catch {
    return undefined;
  }
}

function safeRevalidatePath(path: string): void {
  try {
    revalidatePath(path);
  } catch {
    // No-op outside Next.js request context (e.g. integration tests)
  }
}

export async function analyzeOrgKybAction(
  input: AnalyzeOrgKybInput
): Promise<AnalyzeOrgKybActionResult> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });

    const parsed = analyzeOrgKybSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Dữ liệu phân tích KYB không hợp lệ.",
        code: "VALIDATION_ERROR",
      };
    }

    const rateLimit = await checkRateLimit("ai_admin_assist", `admin:${session.user.id}`);
    if (!rateLimit.allowed) {
      return {
        ok: false,
        error: "Bạn đã vượt hạn mức trợ lý AI quản trị (40 lượt/giờ). Vui lòng thử lại sau.",
        code: "RATE_LIMITED",
      };
    }

    return await analyzeOrganizationKybBrief(parsed.data.organizationId, {
      forceRefresh: parsed.data.forceRefresh,
    });
  } catch (error) {
    if (error instanceof AuthGuardError) {
      return { ok: false, error: error.message, code: error.code };
    }
    logger.error({ err: error }, "analyzeOrgKybAction failed");
    return {
      ok: false,
      error: "Không thể phân tích KYB AI lúc này. Vui lòng thử lại.",
      code: "INTERNAL_ERROR",
    };
  }
}

/**
 * Safely re-runs Gemini Lite scam moderation on a single job with `forceRefresh: true`.
 * - Closes ALL DB reads before calling Gemini.
 * - Persists updated assessment keyed by `job.contentHash` (NEVER mutates `jobs.status`).
 * - Awaits audit log write (`admin.job.ai_rescanned`) before responding.
 */
export async function rescanJobScamAction(
  input: RescanJobScamInput
): Promise<RescanJobScamActionResult> {
  try {
    const reqHeaders = await resolveRequestHeaders();
    const session = await requirePlatformAdmin({ headers: reqHeaders });
    const meta = extractRequestConsentMeta(reqHeaders);

    const parsed = rescanJobScamSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "ID tin tuyển dụng không hợp lệ.",
        code: "VALIDATION_ERROR",
      };
    }

    const rateLimit = await checkRateLimit("ai_admin_assist", `admin:${session.user.id}`);
    if (!rateLimit.allowed) {
      return {
        ok: false,
        error: "Bạn đã vượt hạn mức trợ lý AI quản trị (40 lượt/giờ). Vui lòng thử lại sau.",
        code: "RATE_LIMITED",
      };
    }

    // Step 1: Load job + screening questions and finish ALL DB reads before calling Gemini.
    const [job] = await db
      .select({
        id: jobs.id,
        organizationId: jobs.organizationId,
        title: jobs.title,
        descriptionHtml: jobs.descriptionHtml,
        benefits: jobs.benefits,
        contentHash: jobs.contentHash,
        deletedAt: jobs.deletedAt,
      })
      .from(jobs)
      .where(and(eq(jobs.id, parsed.data.jobId), isNull(jobs.deletedAt)))
      .limit(1);

    if (!job) {
      return {
        ok: false,
        error: "Không tìm thấy tin tuyển dụng cần quét lại.",
        code: "NOT_FOUND",
      };
    }

    const questionRows = await db
      .select({
        questionText: jobScreeningQuestions.questionText,
      })
      .from(jobScreeningQuestions)
      .where(eq(jobScreeningQuestions.jobId, job.id))
      .orderBy(asc(jobScreeningQuestions.sortOrder));

    // Step 2: Run fresh scam evaluation (forceRefresh skips cache read and persists with job.contentHash).
    const now = new Date();
    const evaluation = await evaluateJobForScam(
      {
        title: job.title,
        descriptionPlain: stripHtmlToPlainText(job.descriptionHtml),
        benefits: job.benefits ?? [],
        screeningQuestions: questionRows.map((row) => row.questionText),
      },
      {
        jobId: job.id,
        contentHash: job.contentHash ?? undefined,
        forceRefresh: true,
        now,
      }
    );

    // Step 3: Await audit log insert before responding (no fire-and-forget on Vercel Serverless).
    await db.insert(auditLogs).values({
      actorUserId: session.user.id,
      organizationId: job.organizationId,
      action: "admin.job.ai_rescanned",
      targetType: "job",
      targetId: job.id,
      ipHash: meta.ipHash,
      userAgent: meta.userAgent,
      metadataJson: {
        riskLevel: evaluation.riskLevel,
        decision: evaluation.decision,
        source: evaluation.source,
        matchedRules: evaluation.matchedRules,
      },
    });

    safeRevalidatePath("/admin/jobs");
    safeRevalidatePath("/admin/audit-logs");

    const modelName =
      evaluation.source === "gemini" || evaluation.source === "cache"
        ? resolveGeminiModel("lite")
        : "deterministic-scam-rules";

    return {
      ok: true,
      data: {
        riskLevel: evaluation.riskLevel,
        decision: evaluation.decision,
        deterministicOverride: evaluation.deterministicOverride,
        matchedRules: evaluation.matchedRules,
        reasons: evaluation.reasons,
        modelName,
        createdAt: now,
      },
    };
  } catch (error) {
    if (error instanceof AuthGuardError) {
      return { ok: false, error: error.message, code: error.code };
    }
    logger.error({ err: error }, "rescanJobScamAction failed");
    return {
      ok: false,
      error: "Không thể quét lại AI cho tin tuyển dụng lúc này. Vui lòng thử lại.",
      code: "INTERNAL_ERROR",
    };
  }
}
