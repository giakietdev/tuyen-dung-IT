"use server";

import { cookies } from "next/headers";
import { z } from "zod";
import { DEFAULT_LOCALE, LOCALE_COOKIE_NAME, normalizeLocale, type Locale } from "@/lib/i18n";

const setLocaleInputSchema = z.object({
  locale: z.string().optional(),
});

const LOCALE_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

export async function setLocaleAction(input: {
  locale: Locale;
}): Promise<{ ok: true; locale: Locale }> {
  const parsed = setLocaleInputSchema.safeParse(input);
  const locale = parsed.success ? normalizeLocale(parsed.data.locale) : DEFAULT_LOCALE;
  const cookieStore = await cookies();

  cookieStore.set(LOCALE_COOKIE_NAME, locale, {
    path: "/",
    maxAge: LOCALE_COOKIE_MAX_AGE_SECONDS,
    sameSite: "lax",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
  });

  return { ok: true, locale };
}
