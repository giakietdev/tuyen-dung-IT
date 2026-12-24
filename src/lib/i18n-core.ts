import type viMessages from "@/messages/vi.json";

export type Locale = "vi" | "en";
export const SUPPORTED_LOCALES = ["vi", "en"] as const;
export const DEFAULT_LOCALE: Locale = "vi";
export const LOCALE_COOKIE_NAME = "vnitjobs_locale";

type NestedKeyOf<T> = T extends object
  ? {
      [K in Extract<keyof T, string>]: T[K] extends object ? `${K}.${NestedKeyOf<T[K]>}` : K;
    }[Extract<keyof T, string>]
  : never;

export type MessageKey = NestedKeyOf<typeof viMessages>;
export type MessageNamespace = Extract<keyof typeof viMessages, string>;
export type MessageSlice = MessageNamespace | `${MessageNamespace}.${string}`;
export type FlatMessageMap = Readonly<Record<string, string>>;
export type Translator = (key: MessageKey, params?: Record<string, string | number>) => string;

export function normalizeLocale(raw: string | null | undefined): Locale {
  return raw?.trim().toLowerCase() === "en" ? "en" : "vi";
}

export function getIntlLocale(locale: Locale): "vi-VN" | "en-US" {
  return locale === "en" ? "en-US" : "vi-VN";
}

export function interpolateTemplate(
  template: string,
  params?: Record<string, string | number>
): string {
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

export function flattenMessageTree(
  node: Record<string, unknown>,
  prefix = "",
  out: Record<string, string> = {}
): Record<string, string> {
  for (const [key, value] of Object.entries(node)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") {
      out[fullKey] = value;
    } else if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      flattenMessageTree(value as Record<string, unknown>, fullKey, out);
    }
  }
  return out;
}

/**
 * O(1) direct flat-map translator — avoids splitting dot-paths per render.
 */
export function createTranslatorFromMap(messages: FlatMessageMap): Translator {
  return (key, params) => {
    const template = Object.prototype.hasOwnProperty.call(messages, key)
      ? messages[key]
      : undefined;
    if (typeof template !== "string") {
      return key;
    }
    return interpolateTemplate(template, params);
  };
}

const IDENTITY_TRANSLATOR: Translator = (key, params) => interpolateTemplate(key, params);

let registeredFallbackTranslator: Translator = IDENTITY_TRANSLATOR;
let registeredLocaleTranslatorFactory: ((locale: Locale) => Translator) | null = null;

/**
 * Registers a runtime fallback translator used only when client components render
 * outside `<LocaleProvider>` (e.g., isolated Vitest component tests via `vitest.setup.ts`).
 * Production bundles never call this, keeping client chunks 100% free of static JSON.
 */
export function registerFallbackTranslator(
  translator: Translator,
  localeFactory?: (locale: Locale) => Translator
): void {
  registeredFallbackTranslator = translator;
  registeredLocaleTranslatorFactory = localeFactory ?? null;
}

export function getFallbackTranslator(locale?: Locale): Translator {
  if (locale && registeredLocaleTranslatorFactory) {
    return registeredLocaleTranslatorFactory(locale);
  }
  return registeredFallbackTranslator;
}
