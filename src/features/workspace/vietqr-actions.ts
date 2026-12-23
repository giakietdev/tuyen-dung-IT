"use server";

import { z } from "zod";
import { AuthGuardError, requireSession } from "@/features/auth/guards";
import {
  isValidVnTaxCode,
  lookupBusinessByTaxCode,
  normalizeTaxCode,
  type VietQrLookupResult,
} from "@/features/workspace/vietqr-lookup";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";

const lookupBusinessTaxCodeSchema = z.object({
  taxCode: z.string().trim().min(1).max(32),
});

export type LookupBusinessTaxCodeInput = z.infer<typeof lookupBusinessTaxCodeSchema>;

export type LookupBusinessTaxCodeActionResult =
  | { ok: true; result: VietQrLookupResult }
  | {
      ok: false;
      code: "UNAUTHORIZED" | "INVALID_TAX_CODE" | "RATE_LIMITED" | "INTERNAL_ERROR";
      error: string;
    };

export async function lookupBusinessTaxCodeAction(
  input: LookupBusinessTaxCodeInput
): Promise<LookupBusinessTaxCodeActionResult> {
  try {
    const session = await requireSession();
    const parsed = lookupBusinessTaxCodeSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        code: "INVALID_TAX_CODE",
        error: "Mã số thuế phải gồm 10 chữ số (hoặc 10 chữ số kèm -3 chữ số chi nhánh).",
      };
    }

    const normalized = normalizeTaxCode(parsed.data.taxCode);
    if (!isValidVnTaxCode(normalized)) {
      return {
        ok: false,
        code: "INVALID_TAX_CODE",
        error: "Mã số thuế phải gồm 10 chữ số (hoặc 10 chữ số kèm -3 chữ số chi nhánh).",
      };
    }

    const rl = await checkRateLimit("vietqr_lookup", session.user.id);
    if (!rl.allowed) {
      return {
        ok: false,
        code: "RATE_LIMITED",
        error: "Bạn đã tra cứu quá nhiều lần trong giờ qua. Vui lòng thử lại sau ít phút.",
      };
    }

    const result = await lookupBusinessByTaxCode(normalized);
    return { ok: true, result };
  } catch (error) {
    if (error instanceof AuthGuardError) {
      return { ok: false, code: "UNAUTHORIZED", error: error.message };
    }
    logger.error({ err: error }, "lookupBusinessTaxCodeAction failed");
    return {
      ok: false,
      code: "INTERNAL_ERROR",
      error: "Không thể tra cứu mã số thuế lúc này. Bạn vẫn có thể nhập thủ công.",
    };
  }
}
