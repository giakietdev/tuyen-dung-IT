import { checkBotId } from "botid/server";
import { getServerEnv } from "@/lib/env";
import { logger } from "@/lib/logger";

export type BotIdGuardResult = {
  allowed: boolean;
  isBot: boolean;
  bypassed: boolean;
  mode: "enforce" | "log" | "off" | "bypassed_non_vercel" | "error_fail_open";
};

export type BotIdCheckInput = Parameters<typeof checkBotId>[0];

export interface BotIdCheckOutput {
  isBot: boolean;
  isVerifiedBot?: boolean;
  bypassed?: boolean;
}

export type BotIdChecker = (input?: BotIdCheckInput) => Promise<BotIdCheckOutput>;

let botIdCheckerOverride: BotIdChecker | null = null;

/**
 * Pure unit-test DI hook to override `checkBotId`. Pass `null` to restore
 * the real `botid/server` checker.
 */
export function setBotIdCheckerForTests(checker: BotIdChecker | null): void {
  botIdCheckerOverride = checker;
}

/**
 * Verifies the current request against Vercel BotID Basic.
 * - Bypasses outside Vercel (`process.env.VERCEL !== "1"`) so local dev/Vitest/Playwright stay live.
 * - Respects `BOTID_MODE` (`enforce` | `log` | `off`).
 * - Fails open to downstream rate limits if BotID throws unexpectedly.
 */
export async function verifyBotIdBasic(contextLabel: string): Promise<BotIdGuardResult> {
  if (process.env.VERCEL !== "1") {
    return {
      allowed: true,
      isBot: false,
      bypassed: true,
      mode: "bypassed_non_vercel",
    };
  }

  const mode = getServerEnv().BOTID_MODE;
  if (mode === "off") {
    return {
      allowed: true,
      isBot: false,
      bypassed: true,
      mode: "off",
    };
  }

  const checker: BotIdChecker = botIdCheckerOverride ?? checkBotId;
  try {
    const result = await checker({ advancedOptions: { checkLevel: "basic" } });
    if (result.isBot) {
      logger.warn(
        {
          contextLabel,
          mode,
          isVerifiedBot: Boolean(result.isVerifiedBot),
        },
        "BotID Basic detected automated traffic"
      );
      return {
        allowed: mode === "log",
        isBot: true,
        bypassed: false,
        mode,
      };
    }

    return {
      allowed: true,
      isBot: false,
      bypassed: Boolean(result.bypassed),
      mode,
    };
  } catch (err) {
    logger.warn(
      { err, contextLabel },
      "BotID check failed; failing open to downstream rate limits"
    );
    return {
      allowed: true,
      isBot: false,
      bypassed: true,
      mode: "error_fail_open",
    };
  }
}
