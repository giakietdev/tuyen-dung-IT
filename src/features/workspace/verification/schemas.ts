import { z } from "zod";
import { COMPANY_MODELS, COMPANY_SIZES } from "@/db/schema/workspace";
import { DISPOSABLE_EMAIL_DOMAINS, FREE_WEBMAIL_DOMAINS } from "@/lib/constants";
import { validateGoogleMapsInput } from "@/lib/google-maps";
import { isValidCitySlug } from "@/lib/locations";

const HTTP_URL_RE = /^https?:\/\//i;
const VN_TAX_CODE_RE = /^[0-9]{10}(?:-[0-9]{3})?$/;
const OTP_SIX_DIGITS_RE = /^\d{6}$/;

const optionalNullableUrl = (label: string) =>
  z
    .string()
    .trim()
    .nullable()
    .optional()
    .transform((val) => {
      if (val === undefined) {
        return undefined;
      }
      return val === null || val.length === 0 ? null : val;
    })
    .refine(
      (val) => {
        if (val === undefined || val === null) {
          return true;
        }
        if (!HTTP_URL_RE.test(val)) {
          return false;
        }
        try {
          new URL(val);
          return true;
        } catch {
          return false;
        }
      },
      `${label} không hợp lệ (cần bắt đầu bằng https:// hoặc http://).`
    );

const optionalNullableText = (maxLength: number) =>
  z
    .string()
    .trim()
    .max(maxLength)
    .nullable()
    .optional()
    .transform((val) => {
      if (val === undefined) {
        return undefined;
      }
      return val === null || val.length === 0 ? null : val;
    });

const SAFE_LOCAL_LOGO_PATH_RE = /^\/(?:logos\/companies|uploads\/[a-z0-9_-]+)\/[a-zA-Z0-9/._-]+$/;

const optionalNullableLogoUrl = z
  .string()
  .trim()
  .max(500, "Đường dẫn logo quá dài (tối đa 500 ký tự).")
  .nullable()
  .optional()
  .transform((val) => {
    if (val === undefined) {
      return undefined;
    }
    return val === null || val.length === 0 ? null : val;
  })
  .refine(
    (val) => {
      if (val === undefined || val === null) {
        return true;
      }
      if (SAFE_LOCAL_LOGO_PATH_RE.test(val) && !val.includes("..")) {
        return true;
      }
      if (!HTTP_URL_RE.test(val)) {
        return false;
      }
      try {
        const parsed = new URL(val);
        return parsed.protocol === "https:" || parsed.protocol === "http:";
      } catch {
        return false;
      }
    },
    "URL logo không hợp lệ (cần bắt đầu bằng https:// hoặc tải ảnh trực tiếp)."
  );

const optionalNullableGoogleMapsUrl = z
  .string()
  .trim()
  .max(2048, "Liên kết hoặc mã nhúng Google Maps tối đa 2.048 ký tự.")
  .nullable()
  .optional()
  .transform((val, ctx) => {
    if (val === undefined) {
      return undefined;
    }
    if (val === null || val.length === 0) {
      return null;
    }
    const validation = validateGoogleMapsInput(val);
    if (!validation.ok) {
      ctx.addIssue({
        code: "custom",
        message: validation.error,
      });
      return z.NEVER;
    }
    return validation.normalizedUrl;
  });

export const updateCompanyProfileSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Tên công ty cần tối thiểu 2 ký tự.")
    .max(120, "Tên công ty tối đa 120 ký tự."),
  logoUrl: optionalNullableLogoUrl,
  websiteUrl: optionalNullableUrl("URL website"),
  citySlug: z
    .string()
    .trim()
    .toLowerCase()
    .nullable()
    .optional()
    .transform((val) => {
      if (val === undefined) {
        return undefined;
      }
      return val === null || val.length === 0 ? null : val;
    })
    .refine(
      (val) => val === undefined || val === null || isValidCitySlug(val),
      "Thành phố không hợp lệ."
    ),
  address: optionalNullableText(240),
  googleMapsUrl: optionalNullableGoogleMapsUrl,
  companyModel: z.enum(COMPANY_MODELS).nullable().optional(),
  companySize: z.enum(COMPANY_SIZES).nullable().optional(),
  workingTime: optionalNullableText(160),
  overtimePolicy: optionalNullableText(300),
  taxCode: optionalNullableText(32).refine(
    (val) => val === undefined || val === null || VN_TAX_CODE_RE.test(val),
    "Mã số thuế không đúng định dạng (10 chữ số hoặc 10-3 chữ số)."
  ),
  descriptionHtml: optionalNullableText(30_000),
});

export const requestDomainVerificationOtpSchema = z.object({
  workEmail: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Vui lòng nhập email doanh nghiệp.")
    .pipe(z.email("Địa chỉ email không đúng định dạng.")),
});

export const confirmDomainVerificationOtpSchema = z.object({
  workEmail: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Vui lòng nhập email doanh nghiệp.")
    .pipe(z.email("Địa chỉ email không đúng định dạng.")),
  otp: z
    .string()
    .trim()
    .regex(OTP_SIX_DIGITS_RE, "Mã xác thực OTP phải gồm đúng 6 chữ số."),
});

export function extractEmailDomain(email: string): string {
  const normalized = email.trim().toLowerCase();
  const atIndex = normalized.lastIndexOf("@");
  if (atIndex === -1 || atIndex === normalized.length - 1) {
    return "";
  }
  return normalized.slice(atIndex + 1).trim();
}

export function isDisposableEmailDomain(domain: string): boolean {
  return DISPOSABLE_EMAIL_DOMAINS.has(domain.trim().toLowerCase());
}

export function isFreeWebmailDomain(domain: string): boolean {
  const normalized = domain.trim().toLowerCase();
  return FREE_WEBMAIL_DOMAINS.has(normalized) || DISPOSABLE_EMAIL_DOMAINS.has(normalized);
}

export type UpdateCompanyProfileInput = z.input<typeof updateCompanyProfileSchema>;
export type RequestDomainVerificationOtpInput = z.input<
  typeof requestDomainVerificationOtpSchema
>;
export type ConfirmDomainVerificationOtpInput = z.input<
  typeof confirmDomainVerificationOtpSchema
>;
