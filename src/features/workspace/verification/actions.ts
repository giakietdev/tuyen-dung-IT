"use server";

import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { and, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { auditLogs, members, organizations, verifications } from "@/db/schema";
import { AuthGuardError, requireOrgMember } from "@/features/auth/guards";
import {
  confirmDomainVerificationOtpSchema,
  extractEmailDomain,
  isFreeWebmailDomain,
  requestDomainVerificationOtpSchema,
  updateCompanyProfileSchema,
  type ConfirmDomainVerificationOtpInput,
  type RequestDomainVerificationOtpInput,
  type UpdateCompanyProfileInput,
} from "@/features/workspace/verification/schemas";
import { DOMAIN_OTP_MAX_FAILED_ATTEMPTS } from "@/lib/constants";
import { renderOtpEmail } from "@/lib/email-templates";
import { logger } from "@/lib/logger";
import { sendEmail } from "@/lib/mail";
import { checkRateLimit } from "@/lib/rate-limit";
import { getRedisClient } from "@/lib/redis";
import { sanitizeRichHtml } from "@/lib/sanitize-html";

const ORG_ADMIN_ROLES = ["owner", "company_admin"] as const;
const OTP_EXPIRY_MINUTES = 10;
const OTP_EXPIRY_MS = OTP_EXPIRY_MINUTES * 60 * 1000;
const otpFailedAttemptsFallback = new Map<string, { count: number; expiresAt: number }>();

async function incrementOtpFailedAttempts(
  verificationId: string,
  expiresAt: Date
): Promise<number> {
  const key = `vnitjobs:domain_otp_fails:${verificationId}`;
  const ttlSeconds = Math.max(60, Math.ceil((expiresAt.getTime() - Date.now()) / 1000));
  const redis = getRedisClient();
  if (redis) {
    const count = await redis.incr(key);
    if (count === 1) {
      await redis.expire(key, ttlSeconds);
    }
    return count;
  }

  const now = Date.now();
  const existing = otpFailedAttemptsFallback.get(key);
  if (!existing || existing.expiresAt <= now) {
    otpFailedAttemptsFallback.set(key, {
      count: 1,
      expiresAt: now + ttlSeconds * 1000,
    });
    return 1;
  }

  existing.count += 1;
  return existing.count;
}

async function clearOtpFailedAttempts(verificationId: string): Promise<void> {
  const key = `vnitjobs:domain_otp_fails:${verificationId}`;
  const redis = getRedisClient();
  if (redis) {
    await redis.del(key);
    return;
  }
  otpFailedAttemptsFallback.delete(key);
}

const FREE_WEBMAIL_ERROR =
  "Không chấp nhận dịch vụ email miễn phí hoặc email tạm thời (dùng 1 lần). Vui lòng sử dụng email tên miền riêng của công ty.";
const DOMAIN_ALREADY_CLAIMED_ERROR =
  "Tên miền này đã được xác minh bởi một workspace khác. Vui lòng liên hệ Company Admin của tổ chức hiện hữu để được mời vào nhóm.";

export type VerificationActionErrorResult = {
  ok: false;
  error: string;
  code?: string;
  statusCode?: number;
};

export type UpdateCompanyProfileResult =
  | { ok: true; organization: { id: string; slug: string; name: string } }
  | VerificationActionErrorResult;

export type SubmitOrgForVerificationResult =
  | { ok: true; verificationStatus: "pending" }
  | VerificationActionErrorResult;

export type RequestDomainVerificationOtpResult =
  | { ok: true; domain: string; expiresAt: string }
  | VerificationActionErrorResult;

export type ConfirmDomainVerificationOtpResult =
  | { ok: true; domain: string; verifiedEmailDomains: string[] }
  | VerificationActionErrorResult;

function buildDomainOtpIdentifier(orgId: string, emailLower: string): string {
  return `org_domain_otp:${orgId}:${emailLower}`;
}

function hashOtp(otp: string): string {
  return createHash("sha256").update(otp).digest("hex");
}

function isTimingSafeHashEqual(expectedHex: string, actualHex: string): boolean {
  const expectedBuf = Buffer.from(expectedHex, "hex");
  const actualBuf = Buffer.from(actualHex, "hex");
  if (expectedBuf.length === 0 || expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, actualBuf);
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

function handleVerificationError(
  error: unknown,
  actionName: string
): VerificationActionErrorResult {
  if (error instanceof AuthGuardError) {
    return {
      ok: false,
      error: error.message,
      code: error.code,
      statusCode: error.statusCode,
    };
  }
  logger.error({ err: error }, `${actionName} failed`);
  return {
    ok: false,
    error: "Không thể xử lý yêu cầu lúc này. Vui lòng thử lại.",
    code: "INTERNAL_ERROR",
    statusCode: 500,
  };
}

export async function updateCompanyProfileAction(
  orgSlug: string,
  input: UpdateCompanyProfileInput
): Promise<UpdateCompanyProfileResult> {
  try {
    const ctx = await requireOrgMember(orgSlug, ORG_ADMIN_ROLES);
    const parsed = updateCompanyProfileSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Thông tin hồ sơ công ty không hợp lệ.",
        code: "VALIDATION_ERROR",
        statusCode: 400,
      };
    }

    const data = parsed.data;
    const now = new Date();
    const sanitizedDescription =
      data.descriptionHtml !== undefined
        ? data.descriptionHtml === null
          ? null
          : sanitizeRichHtml(data.descriptionHtml)
        : undefined;

    const updated = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({
          id: organizations.id,
          name: organizations.name,
          previousNames: organizations.previousNames,
        })
        .from(organizations)
        .where(and(eq(organizations.id, ctx.organization.id), isNull(organizations.deletedAt)))
        .for("update");

      if (!existing) {
        return null;
      }

      const nextPreviousNames =
        existing.name !== data.name && !existing.previousNames.includes(existing.name)
          ? [...existing.previousNames, existing.name]
          : existing.previousNames;

      const updateValues: Partial<typeof organizations.$inferInsert> = {
        name: data.name,
        previousNames: nextPreviousNames,
        updatedAt: now,
      };

      if (data.logoUrl !== undefined) updateValues.logoUrl = data.logoUrl;
      if (data.websiteUrl !== undefined) updateValues.websiteUrl = data.websiteUrl;
      if (data.citySlug !== undefined) updateValues.citySlug = data.citySlug;
      if (data.address !== undefined) updateValues.address = data.address;
      if (data.googleMapsUrl !== undefined) updateValues.googleMapsUrl = data.googleMapsUrl;
      if (data.companyModel !== undefined) updateValues.companyModel = data.companyModel;
      if (data.companySize !== undefined) updateValues.companySize = data.companySize;
      if (data.workingTime !== undefined) updateValues.workingTime = data.workingTime;
      if (data.overtimePolicy !== undefined) updateValues.overtimePolicy = data.overtimePolicy;
      if (data.taxCode !== undefined) updateValues.taxCode = data.taxCode;
      if (sanitizedDescription !== undefined) updateValues.descriptionHtml = sanitizedDescription;

      const [row] = await tx
        .update(organizations)
        .set(updateValues)
        .where(eq(organizations.id, existing.id))
        .returning({
          id: organizations.id,
          slug: organizations.slug,
          name: organizations.name,
        });

      await tx.insert(auditLogs).values({
        actorUserId: ctx.session.user.id,
        organizationId: existing.id,
        action: "organization.update_profile",
        targetType: "organization",
        targetId: existing.id,
        metadataJson: { nameChanged: existing.name !== data.name },
      });

      return row ?? null;
    });

    if (!updated) {
      return { ok: false, error: "Không tìm thấy tổ chức.", code: "ORG_NOT_FOUND", statusCode: 404 };
    }

    revalidatePath("/");
    revalidatePath("/search");
    revalidatePath("/companies");
    revalidatePath(`/workspace/${orgSlug}/settings`);
    revalidatePath(`/companies/${orgSlug}`);
    return { ok: true, organization: updated };
  } catch (error) {
    return handleVerificationError(error, "updateCompanyProfileAction");
  }
}

export async function submitOrgForVerificationAction(
  orgSlug: string
): Promise<SubmitOrgForVerificationResult> {
  try {
    const ctx = await requireOrgMember(orgSlug, ORG_ADMIN_ROLES);
    const now = new Date();

    const transitionResult = await db.transaction(async (tx) => {
      const [org] = await tx
        .select({
          id: organizations.id,
          verificationStatus: organizations.verificationStatus,
          bannedAt: organizations.bannedAt,
        })
        .from(organizations)
        .where(and(eq(organizations.id, ctx.organization.id), isNull(organizations.deletedAt)))
        .for("update");

      if (!org) {
        return { error: "Không tìm thấy tổ chức.", code: "ORG_NOT_FOUND", statusCode: 404 };
      }
      if (org.bannedAt !== null || org.verificationStatus === "suspended") {
        return {
          error: "Tổ chức đang bị tạm khóa nên không thể gửi yêu cầu xác thực.",
          code: "ORG_SUSPENDED",
          statusCode: 403,
        };
      }
      if (org.verificationStatus === "verified") {
        return {
          error: "Tổ chức đã được xác thực trước đó.",
          code: "ALREADY_VERIFIED",
          statusCode: 409,
        };
      }
      if (org.verificationStatus === "pending") {
        return {
          error: "Hồ sơ tổ chức đang chờ quản trị viên xét duyệt.",
          code: "ALREADY_PENDING",
          statusCode: 409,
        };
      }

      await tx
        .update(organizations)
        .set({
          verificationStatus: "pending",
          updatedAt: now,
        })
        .where(eq(organizations.id, org.id));

      await tx.insert(auditLogs).values({
        actorUserId: ctx.session.user.id,
        organizationId: org.id,
        action: "organization.submit_verification",
        targetType: "organization",
        targetId: org.id,
        metadataJson: { previousStatus: org.verificationStatus },
      });

      return null;
    });

    if (transitionResult) {
      return { ok: false, ...transitionResult };
    }

    revalidatePath(`/workspace/${orgSlug}/settings`);
    revalidatePath("/admin/organizations");
    return { ok: true, verificationStatus: "pending" };
  } catch (error) {
    return handleVerificationError(error, "submitOrgForVerificationAction");
  }
}

export async function requestDomainVerificationOtpAction(
  input: { orgSlug: string; workEmail: string }
): Promise<RequestDomainVerificationOtpResult>;
export async function requestDomainVerificationOtpAction(
  orgSlug: string,
  input: RequestDomainVerificationOtpInput
): Promise<RequestDomainVerificationOtpResult>;
export async function requestDomainVerificationOtpAction(
  orgSlugOrInput: string | { orgSlug: string; workEmail: string },
  maybeInput?: RequestDomainVerificationOtpInput
): Promise<RequestDomainVerificationOtpResult> {
  try {
    const orgSlug =
      typeof orgSlugOrInput === "string" ? orgSlugOrInput : orgSlugOrInput.orgSlug;
    const rawPayload =
      typeof orgSlugOrInput === "string"
        ? (maybeInput ?? { workEmail: "" })
        : { workEmail: orgSlugOrInput.workEmail };

    const ctx = await requireOrgMember(orgSlug, ORG_ADMIN_ROLES);
    const parsed = requestDomainVerificationOtpSchema.safeParse(rawPayload);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Email doanh nghiệp không hợp lệ.",
        code: "VALIDATION_ERROR",
        statusCode: 400,
      };
    }

    const emailLower = parsed.data.workEmail;
    const domain = extractEmailDomain(emailLower);

    const rateLimit = await checkRateLimit(
      "auth",
      `org_domain_otp:${ctx.organization.id}:${ctx.session.user.id}`
    );
    if (!rateLimit.allowed) {
      return {
        ok: false,
        error: "Bạn đã gửi quá nhiều yêu cầu OTP. Vui lòng thử lại sau ít phút.",
        code: "RATE_LIMITED",
        statusCode: 429,
      };
    }

    if (!domain || isFreeWebmailDomain(domain)) {
      return {
        ok: false,
        error: FREE_WEBMAIL_ERROR,
        code: "FREE_WEBMAIL_BLOCKED",
        statusCode: 400,
      };
    }

    // Pre-check active organizations claiming this domain (never leak conflicting org info)
    const [conflictingOrg] = await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(
        and(
          ne(organizations.id, ctx.organization.id),
          isNull(organizations.deletedAt),
          sql`EXISTS (
            SELECT 1
            FROM unnest(${organizations.verifiedEmailDomains}) AS existing_domain
            WHERE lower(btrim(existing_domain)) = ${domain}
          )`
        )
      )
      .limit(1);

    if (conflictingOrg) {
      return {
        ok: false,
        error: DOMAIN_ALREADY_CLAIMED_ERROR,
        code: "DOMAIN_ALREADY_CLAIMED",
        statusCode: 409,
      };
    }

    const otp = randomInt(0, 1_000_000).toString().padStart(6, "0");
    const otpHash = hashOtp(otp);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + OTP_EXPIRY_MS);
    const identifier = buildDomainOtpIdentifier(ctx.organization.id, emailLower);

    await db.transaction(async (tx) => {
      await tx.delete(verifications).where(eq(verifications.identifier, identifier));
      await tx.insert(verifications).values({
        identifier,
        value: otpHash,
        expiresAt,
        createdAt: now,
        updatedAt: now,
      });
    });

    const rendered = renderOtpEmail({
      otp,
      purpose: `Xác minh tên miền doanh nghiệp @${domain} cho ${ctx.organization.name}`,
      expiresMinutes: OTP_EXPIRY_MINUTES,
    });

    // Always await transactional email delivery on Vercel Serverless
    await sendEmail({
      to: emailLower,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });

    await db.insert(auditLogs).values({
      actorUserId: ctx.session.user.id,
      organizationId: ctx.organization.id,
      action: "organization.request_domain_otp",
      targetType: "organization",
      targetId: ctx.organization.id,
      metadataJson: { domain },
    });

    return { ok: true, domain, expiresAt: expiresAt.toISOString() };
  } catch (error) {
    return handleVerificationError(error, "requestDomainVerificationOtpAction");
  }
}

export async function confirmDomainVerificationOtpAction(
  input: { orgSlug: string; workEmail: string; otp: string }
): Promise<ConfirmDomainVerificationOtpResult>;
export async function confirmDomainVerificationOtpAction(
  orgSlug: string,
  input: ConfirmDomainVerificationOtpInput
): Promise<ConfirmDomainVerificationOtpResult>;
export async function confirmDomainVerificationOtpAction(
  orgSlugOrInput: string | { orgSlug: string; workEmail: string; otp: string },
  maybeInput?: ConfirmDomainVerificationOtpInput
): Promise<ConfirmDomainVerificationOtpResult> {
  try {
    const orgSlug =
      typeof orgSlugOrInput === "string" ? orgSlugOrInput : orgSlugOrInput.orgSlug;
    const rawPayload =
      typeof orgSlugOrInput === "string"
        ? (maybeInput ?? { workEmail: "", otp: "" })
        : { workEmail: orgSlugOrInput.workEmail, otp: orgSlugOrInput.otp };

    const ctx = await requireOrgMember(orgSlug, ORG_ADMIN_ROLES);
    const parsed = confirmDomainVerificationOtpSchema.safeParse(rawPayload);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Mã OTP hoặc email không hợp lệ.",
        code: "VALIDATION_ERROR",
        statusCode: 400,
      };
    }

    const emailLower = parsed.data.workEmail;
    const otp = parsed.data.otp;
    const domain = extractEmailDomain(emailLower);

    const rateLimit = await checkRateLimit(
      "auth",
      `org_domain_otp_confirm:${ctx.organization.id}`
    );
    if (!rateLimit.allowed) {
      return {
        ok: false,
        error: "Bạn đã thử xác thực quá nhiều lần. Vui lòng chờ ít phút.",
        code: "RATE_LIMITED",
        statusCode: 429,
      };
    }

    if (!domain || isFreeWebmailDomain(domain)) {
      return {
        ok: false,
        error: FREE_WEBMAIL_ERROR,
        code: "FREE_WEBMAIL_BLOCKED",
        statusCode: 400,
      };
    }

    const identifier = buildDomainOtpIdentifier(ctx.organization.id, emailLower);
    const now = new Date();

    const [verificationRow] = await db
      .select({
        id: verifications.id,
        value: verifications.value,
        expiresAt: verifications.expiresAt,
      })
      .from(verifications)
      .where(eq(verifications.identifier, identifier))
      .orderBy(desc(verifications.createdAt))
      .limit(1);

    if (!verificationRow) {
      return {
        ok: false,
        error: "Không tìm thấy mã OTP đang hiệu lực. Vui lòng yêu cầu gửi lại mã.",
        code: "OTP_NOT_FOUND",
        statusCode: 400,
      };
    }

    if (verificationRow.expiresAt <= now) {
      await db.delete(verifications).where(eq(verifications.identifier, identifier));
      return {
        ok: false,
        error: "Mã OTP đã hết hạn. Vui lòng yêu cầu gửi mã mới.",
        code: "OTP_EXPIRED",
        statusCode: 400,
      };
    }

    const submittedHash = hashOtp(otp);
    if (!isTimingSafeHashEqual(verificationRow.value, submittedHash)) {
      const failedAttempts = await incrementOtpFailedAttempts(
        verificationRow.id,
        verificationRow.expiresAt
      );
      if (failedAttempts >= DOMAIN_OTP_MAX_FAILED_ATTEMPTS) {
        await db.delete(verifications).where(eq(verifications.id, verificationRow.id));
        await clearOtpFailedAttempts(verificationRow.id);
        return {
          ok: false,
          error: "Bạn đã nhập sai mã OTP quá nhiều lần. Mã OTP đã bị hủy, vui lòng yêu cầu mã mới.",
          code: "OTP_MAX_ATTEMPTS_EXCEEDED",
          statusCode: 400,
        };
      }
      return {
        ok: false,
        error: "Mã OTP không chính xác. Vui lòng kiểm tra lại.",
        code: "OTP_INVALID",
        statusCode: 400,
      };
    }

    const verifiedDomains = await db.transaction(async (tx) => {
      const [org] = await tx
        .select({
          id: organizations.id,
          verifiedEmailDomains: organizations.verifiedEmailDomains,
        })
        .from(organizations)
        .where(and(eq(organizations.id, ctx.organization.id), isNull(organizations.deletedAt)))
        .for("update");

      if (!org) {
        return null;
      }

      const normalizedExisting = org.verifiedEmailDomains.map((d) => d.trim().toLowerCase());
      const nextDomains = normalizedExisting.includes(domain)
        ? org.verifiedEmailDomains
        : [...org.verifiedEmailDomains, domain];

      await tx
        .update(organizations)
        .set({
          verifiedEmailDomains: nextDomains,
          updatedAt: now,
        })
        .where(eq(organizations.id, org.id));

      await tx
        .update(members)
        .set({
          workEmail: emailLower,
          workEmailDomain: domain,
          workEmailVerifiedAt: now,
        })
        .where(eq(members.id, ctx.member.id));

      await tx.delete(verifications).where(eq(verifications.identifier, identifier));

      await tx.insert(auditLogs).values({
        actorUserId: ctx.session.user.id,
        organizationId: org.id,
        action: "organization.verify_domain",
        targetType: "organization",
        targetId: org.id,
        metadataJson: { domain },
      });

      return nextDomains;
    });

    if (!verifiedDomains) {
      return { ok: false, error: "Không tìm thấy tổ chức.", code: "ORG_NOT_FOUND", statusCode: 404 };
    }

    await clearOtpFailedAttempts(verificationRow.id);

    revalidatePath("/");
    revalidatePath("/search");
    revalidatePath("/companies");
    revalidatePath(`/workspace/${orgSlug}/settings`);
    revalidatePath(`/companies/${orgSlug}`);
    return { ok: true, domain, verifiedEmailDomains: verifiedDomains };
  } catch (error) {
    // Atomic anti-squatting race guard from PostgreSQL trigger trg_organizations_unique_verified_domains
    if (getPgErrorCode(error) === "23505") {
      return {
        ok: false,
        error: DOMAIN_ALREADY_CLAIMED_ERROR,
        code: "DOMAIN_ALREADY_CLAIMED",
        statusCode: 409,
      };
    }
    return handleVerificationError(error, "confirmDomainVerificationOtpAction");
  }
}
