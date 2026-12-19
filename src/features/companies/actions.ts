"use server";

import { and, eq, isNull } from "drizzle-orm";
import { headers } from "next/headers";
import { z } from "zod";
import { db } from "@/db";
import { organizations } from "@/db/schema";
import { submitContactFeedback } from "@/features/admin/ops-service";
import { auth } from "@/lib/auth";
import { logger } from "@/lib/logger";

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

function extractClientIp(reqHeaders?: Headers): string | undefined {
  if (!reqHeaders) {
    return undefined;
  }
  const vercelForwarded = reqHeaders.get("x-vercel-forwarded-for");
  if (vercelForwarded) {
    const firstIp = vercelForwarded.split(",")[0]?.trim();
    if (firstIp) {
      return firstIp;
    }
  }
  const forwardedFor = reqHeaders.get("x-forwarded-for");
  if (forwardedFor) {
    const firstIp = forwardedFor.split(",")[0]?.trim();
    if (firstIp) {
      return firstIp;
    }
  }
  const realIp = reqHeaders.get("x-real-ip")?.trim();
  return realIp || undefined;
}

/**
 * Allows guests or signed-in users to report an incorrect company/branch map location.
 * Reuses `submitContactFeedback` with `type: "wrong_company_location"` and awaits all I/O.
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

    const reqHeaders = await resolveRequestHeaders();
    let userId: string | null = null;
    let fallbackEmail: string | null = null;

    if (reqHeaders) {
      try {
        const session = await auth.api.getSession({ headers: reqHeaders });
        if (session?.user) {
          userId = session.user.id;
          fallbackEmail = session.user.email ?? null;
        }
      } catch (sessionError) {
        logger.warn({ err: sessionError }, "Optional session lookup failed in reportWrongCompanyLocationAction");
      }
    }

    const result = await submitContactFeedback(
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
        clientKey: extractClientIp(reqHeaders),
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
    logger.error({ err: error }, "reportWrongCompanyLocationAction failed");
    return {
      ok: false,
      error: "Không thể gửi báo cáo vị trí lúc này. Vui lòng thử lại sau.",
    };
  }
}
