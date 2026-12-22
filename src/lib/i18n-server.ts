import { cache } from "react";
import { cookies } from "next/headers";
import {
  createTranslator,
  DEFAULT_LOCALE,
  getIntlLocale,
  LOCALE_COOKIE_NAME,
  normalizeLocale,
  type Locale,
  type Translator,
} from "@/lib/i18n";

export const getRequestLocale = cache(async (): Promise<Locale> => {
  try {
    const cookieStore = await cookies();
    return normalizeLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  } catch {
    // Safe fallback outside Next.js request scope (e.g., static generation or unit tests).
    return DEFAULT_LOCALE;
  }
});

export const getServerI18n = cache(
  async (): Promise<{
    locale: Locale;
    intlLocale: "vi-VN" | "en-US";
    t: Translator;
  }> => {
    const locale = await getRequestLocale();
    return {
      locale,
      intlLocale: getIntlLocale(locale),
      t: createTranslator(locale),
    };
  }
);
