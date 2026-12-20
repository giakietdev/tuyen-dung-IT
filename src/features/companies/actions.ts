"use server";

import { and, eq, isNull } from "drizzle-orm";
import { headers } from "next/headers";
import { z } from "zod";
import { db } from "@/db";
import { organizations } from "@/db/schema";
import { insertReportFeedbackRecord } from "@/features/admin/report-feedback-internal";
import {
  AuthGuardError,
  UnauthorizedError,
  requireSession,
} from "@/features/auth/guards";
import { logger } from "@/lib/logger";
import { extractTrustedClientIp } from "@/lib/request-ip";

const reportWrongCompanyLocationSchema = z.object({
  organizationId: z.uuid("ID doanh nghiệp không hợp lệ."),
  description: z
    .string()
    .trim()
    .min(10, "Vui lòng mô tả chi tiết vị trí sai (tối thiểu 10 ký tự).")
    .max(2000, "Mô tả tối đa 2.000 ký tự."),
  reporterEmail: z
    .union([z.literal(""), z.string().trim().email("Email liên hệ không hợp lệ.").max(255)])
    .optional()
    .transform((val) => (val && val.length > 0 ? val.toLowerCase() : undefined)),
});

export type ReportWrongCompanyLocationInput = z.input<typeof reportWrongCompanyLocationSchema>;

export type ReportWrongCompanyLocationResult =
  | { ok: true; reportId: string }
  | { ok: false; error: string };

async function resolveRequestHeaders(): Promise<Headers | undefined> {
  try {
    return await headers();
  } catch {
    return undefined;
  }
}

/**
 * Allows guests or signed-in users to report an incorrect company/branch map location.
 * Validates session via `requireSession` (blocking banned users), validates `organizationId`,
 * and calls the internal `insertReportFeedbackRecord` helper with `type: "wrong_company_location"`.
 */
export async function reportWrongCompanyLocationAction(
  rawInput: ReportWrongCompanyLocationInput
): Promise<ReportWrongCompanyLocationResult> {
  try {
    const parsed = reportWrongCompanyLocationSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Thông tin báo cáo vị trí không hợp lệ.",
      };
    }

    const reqHeaders = await resolveRequestHeaders();
    let userId: string | null = null;
    let fallbackEmail: string | null = null;

    if (reqHeaders) {
      try {
        const session = await requireSession({ headers: reqHeaders });
        userId = session.user.id;
        fallbackEmail = session.user.email ?? null;
      } catch (authError) {
        if (!(authError instanceof UnauthorizedError)) {
          throw authError;
        }
      }
    }

    const [org] = await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(and(eq(organizations.id, parsed.data.organizationId), isNull(organizations.deletedAt)))
      .limit(1);

    if (!org) {
      return {
        ok: false,
        error: "Không tìm thấy doanh nghiệp cần báo cáo vị trí.",
      };
    }

    const result = await insertReportFeedbackRecord(
      {
        type: "wrong_company_location",
        targetType: "organization",
        targetId: org.id,
        descriptionPlain: parsed.data.description,
        reporterEmail: parsed.data.reporterEmail,
      },
      {
        userId,
        fallbackEmail,
        clientKey: extractTrustedClientIp(reqHeaders),
      }
    );

    if (!result.ok) {
      return {
        ok: false,
        error: result.error,
      };
    }

    return {
      ok: true,
      reportId: result.reportId,
    };
  } catch (error) {
    if (error instanceof AuthGuardError) {
      return {
        ok: false,
        error: error.message,
      };
    }
    logger.error({ err: error }, "reportWrongCompanyLocationAction failed");
    return {
      ok: false,
      error: "Không thể gửi báo cáo vị trí lúc này. Vui lòng thử lại sau.",
    };
  }
}
