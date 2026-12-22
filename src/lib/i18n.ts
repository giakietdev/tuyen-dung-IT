import enMessages from "@/messages/en.json";
import viMessages from "@/messages/vi.json";

export type Locale = "vi" | "en";
export const SUPPORTED_LOCALES = ["vi", "en"] as const;
export const DEFAULT_LOCALE: Locale = "vi";
export const LOCALE_COOKIE_NAME = "vnitjobs_locale";

type NestedKeyOf<T> = T extends object
  ? {
      [K in Extract<keyof T, string>]: T[K] extends object ? `${K}.${NestedKeyOf<T[K]>}` : K;
    }[Extract<keyof T, string>]
  : never;

type AssertExactMessageKeys<A extends string, B extends string> = [
  Exclude<A, B>,
  Exclude<B, A>,
] extends [never, never]
  ? true
  : never;

// Bidirectional compile-time structural parity guard between vi.json and en.json.
const LOCALE_MESSAGE_PARITY_VERIFIED: AssertExactMessageKeys<
  NestedKeyOf<typeof viMessages>,
  NestedKeyOf<typeof enMessages>
> = true;
void LOCALE_MESSAGE_PARITY_VERIFIED;

export type MessageKey = NestedKeyOf<typeof viMessages>;
export type Translator = (key: MessageKey, params?: Record<string, string | number>) => string;

const MESSAGE_BUNDLES: Readonly<Record<Locale, Record<string, unknown>>> = {
  vi: viMessages as unknown as Record<string, unknown>,
  en: enMessages as unknown as Record<string, unknown>,
};

export function normalizeLocale(raw: string | null | undefined): Locale {
  return raw?.trim().toLowerCase() === "en" ? "en" : "vi";
}

export function getIntlLocale(locale: Locale): "vi-VN" | "en-US" {
  return locale === "en" ? "en-US" : "vi-VN";
}

function lookupMessage(locale: Locale, key: string): string {
  const parts = key.split(".");
  let current: unknown = MESSAGE_BUNDLES[locale];

  for (const part of parts) {
    if (typeof current !== "object" || current === null || !(part in current)) {
      return key;
    }
    current = (current as Record<string, unknown>)[part];
  }

  return typeof current === "string" ? current : key;
}

export function translate(
  locale: Locale,
  key: MessageKey,
  params?: Record<string, string | number>
): string {
  const template = lookupMessage(locale, key);
  if (!params) {
    return template;
  }

  return template.replace(/\{(\w+)\}/g, (match, token: string) => {
    if (Object.prototype.hasOwnProperty.call(params, token)) {
      return String(params[token]);
    }
    return match;
  });
}

export function createTranslator(locale: Locale): Translator {
  return (key, params) => translate(locale, key, params);
}

export function t(
  key: MessageKey,
  params?: Record<string, string | number>,
  locale: Locale = DEFAULT_LOCALE
): string {
  return translate(locale, key, params);
}
