import crypto from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { type NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { auditLogs, organizations } from "@/db/schema";
import { AuthGuardError, requireOrgMember } from "@/features/auth/guards";
import { extractRequestConsentMeta } from "@/lib/consent-context";
import { MAX_COMPANY_LOGO_SIZE_BYTES } from "@/lib/constants";
import { getServerEnv } from "@/lib/env";
import { sniffCompanyLogoImage } from "@/lib/image-sniff";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  deletePublicAsset,
  extractManagedLogoStorageKey,
  putPublicAsset,
} from "@/lib/storage";

export const dynamic = "force-dynamic";

const ORG_ADMIN_ROLES = ["owner", "company_admin"] as const;

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
} as const;

function isOriginAllowed(request: NextRequest): boolean {
  const allowedOrigins = new Set<string>([request.nextUrl.origin]);
  try {
    allowedOrigins.add(new URL(getServerEnv().APP_URL).origin);
  } catch {
    // Fallback to request origin only
  }

  const originHeader = request.headers.get("origin")?.trim();
  if (originHeader) {
    try {
      return allowedOrigins.has(new URL(originHeader).origin);
    } catch {
      return false;
    }
  }

  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite === "cross-site") {
    return false;
  }

  return true;
}

function errorJsonResponse(error: unknown, routeLabel: string): NextResponse {
  if (error instanceof AuthGuardError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.statusCode, headers: NO_STORE_HEADERS }
    );
  }
  logger.error({ err: error }, `${routeLabel} failed`);
  return NextResponse.json(
    { error: "Không thể xử lý yêu cầu logo công ty lúc này.", code: "INTERNAL_ERROR" },
    { status: 500, headers: NO_STORE_HEADERS }
  );
}

function revalidateOrgLogoPaths(orgSlug: string): void {
  revalidatePath("/");
  revalidatePath("/search");
  revalidatePath("/companies");
  revalidatePath(`/companies/${orgSlug}`);
  revalidatePath(`/workspace/${orgSlug}`);
  revalidatePath(`/workspace/${orgSlug}/settings`);
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ orgSlug: string }> }
): Promise<NextResponse> {
  try {
    if (!isOriginAllowed(request)) {
      return NextResponse.json(
        { error: "Nguồn yêu cầu (Origin) không hợp lệ.", code: "INVALID_ORIGIN" },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const { orgSlug } = await context.params;
    const ctx = await requireOrgMember(orgSlug, ORG_ADMIN_ROLES, {
      headers: request.headers,
    });
    const consentMeta = extractRequestConsentMeta(request.headers);

    const rateLimit = await checkRateLimit(
      "org_logo_upload",
      `${ctx.organization.id}:${ctx.session.user.id}`
    );
    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          error: "Bạn tải lên logo quá nhanh. Vui lòng thử lại sau ít phút.",
          code: "RATE_LIMIT_EXCEEDED",
        },
        { status: 429, headers: NO_STORE_HEADERS }
      );
    }

    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json(
        { error: "Dữ liệu multipart/form-data không hợp lệ.", code: "INVALID_FORM_DATA" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const fileEntry = formData.get("file");
    if (!(fileEntry instanceof File)) {
      return NextResponse.json(
        { error: "Vui lòng chọn tệp ảnh logo (PNG, JPG hoặc WebP).", code: "MISSING_FILE" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (fileEntry.size <= 0) {
      return NextResponse.json(
        { error: "Tệp ảnh logo không được để trống.", code: "EMPTY_FILE" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (fileEntry.size > MAX_COMPANY_LOGO_SIZE_BYTES) {
      return NextResponse.json(
        { error: "Ảnh logo vượt quá giới hạn dung lượng 1 MB.", code: "LOGO_TOO_LARGE" },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const buffer = Buffer.from(await fileEntry.arrayBuffer());
    const sniffed = sniffCompanyLogoImage(buffer);
    if (!sniffed) {
      return NextResponse.json(
        {
          error: "Định dạng ảnh không hợp lệ. Chỉ chấp nhận PNG, JPG hoặc WebP (không hỗ trợ SVG).",
          code: "UNSUPPORTED_IMAGE_FORMAT",
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const storageKey = `orgs/${ctx.organization.id}/logo-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.${sniffed.extension}`;
    const uploaded = await putPublicAsset(storageKey, buffer, sniffed.mimeType);

    const now = new Date();
    let previousLogoUrl: string | null = null;
    try {
      const result = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select({ id: organizations.id, logoUrl: organizations.logoUrl })
          .from(organizations)
          .where(and(eq(organizations.id, ctx.organization.id), isNull(organizations.deletedAt)))
          .for("update");

        if (!existing) {
          return null;
        }

        await tx
          .update(organizations)
          .set({ logoUrl: uploaded.url, updatedAt: now })
          .where(eq(organizations.id, existing.id));

        await tx.insert(auditLogs).values({
          actorUserId: ctx.session.user.id,
          organizationId: existing.id,
          action: "organization.upload_logo",
          targetType: "organization",
          targetId: existing.id,
          metadataJson: {
            mimeType: sniffed.mimeType,
            bytes: buffer.length,
            storageMode: uploaded.mode,
          },
          ipHash: consentMeta.ipHash,
          userAgent: consentMeta.userAgent,
        });

        return { previousLogoUrl: existing.logoUrl };
      });

      if (!result) {
        await deletePublicAsset(storageKey).catch((cleanupErr) => {
          logger.warn({ err: cleanupErr }, "Failed to clean up orphaned uploaded logo");
        });
        return NextResponse.json(
          { error: "Không tìm thấy tổ chức.", code: "ORG_NOT_FOUND" },
          { status: 404, headers: NO_STORE_HEADERS }
        );
      }

      previousLogoUrl = result.previousLogoUrl;
    } catch (dbError) {
      // Roll back uploaded asset if DB update fails (always await on Vercel Serverless)
      await deletePublicAsset(storageKey).catch((cleanupErr) => {
        logger.warn({ err: cleanupErr }, "Failed to roll back uploaded logo after DB error");
      });
      throw dbError;
    }

    const oldKey = extractManagedLogoStorageKey(previousLogoUrl, ctx.organization.id);
    if (oldKey && oldKey !== storageKey) {
      await deletePublicAsset(oldKey).catch((cleanupErr) => {
        logger.warn({ err: cleanupErr, oldKey }, "Failed to remove previous managed company logo");
      });
    }

    revalidateOrgLogoPaths(orgSlug);
    return NextResponse.json(
      { logoUrl: uploaded.url, mode: uploaded.mode },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    return errorJsonResponse(error, "POST /api/workspace/[orgSlug]/logo");
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ orgSlug: string }> }
): Promise<NextResponse> {
  try {
    if (!isOriginAllowed(request)) {
      return NextResponse.json(
        { error: "Nguồn yêu cầu (Origin) không hợp lệ.", code: "INVALID_ORIGIN" },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const { orgSlug } = await context.params;
    const ctx = await requireOrgMember(orgSlug, ORG_ADMIN_ROLES, {
      headers: request.headers,
    });
    const consentMeta = extractRequestConsentMeta(request.headers);

    const now = new Date();
    const removed = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ id: organizations.id, logoUrl: organizations.logoUrl })
        .from(organizations)
        .where(and(eq(organizations.id, ctx.organization.id), isNull(organizations.deletedAt)))
        .for("update");

      if (!existing) {
        return null;
      }

      await tx
        .update(organizations)
        .set({ logoUrl: null, updatedAt: now })
        .where(eq(organizations.id, existing.id));

      await tx.insert(auditLogs).values({
        actorUserId: ctx.session.user.id,
        organizationId: existing.id,
        action: "organization.remove_logo",
        targetType: "organization",
        targetId: existing.id,
        metadataJson: { hadLogo: Boolean(existing.logoUrl) },
        ipHash: consentMeta.ipHash,
        userAgent: consentMeta.userAgent,
      });

      return { previousLogoUrl: existing.logoUrl };
    });

    if (!removed) {
      return NextResponse.json(
        { error: "Không tìm thấy tổ chức.", code: "ORG_NOT_FOUND" },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const oldKey = extractManagedLogoStorageKey(removed.previousLogoUrl, ctx.organization.id);
    if (oldKey) {
      await deletePublicAsset(oldKey).catch((cleanupErr) => {
        logger.warn({ err: cleanupErr, oldKey }, "Failed to remove deleted company logo asset");
      });
    }

    revalidateOrgLogoPaths(orgSlug);
    return NextResponse.json({ logoUrl: null }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (error) {
    return errorJsonResponse(error, "DELETE /api/workspace/[orgSlug]/logo");
  }
}
