import enMessages from "@/messages/en.json";
import viMessages from "@/messages/vi.json";
import {
  createTranslatorFromMap,
  DEFAULT_LOCALE,
  flattenMessageTree,
  getFallbackTranslator,
  getIntlLocale,
  interpolateTemplate,
  LOCALE_COOKIE_NAME,
  normalizeLocale,
  registerFallbackTranslator,
  SUPPORTED_LOCALES,
  type FlatMessageMap,
  type Locale,
  type MessageKey,
  type MessageNamespace,
  type MessageSlice,
  type Translator,
} from "./i18n-core";

export {
  createTranslatorFromMap,
  DEFAULT_LOCALE,
  flattenMessageTree,
  getFallbackTranslator,
  getIntlLocale,
  interpolateTemplate,
  LOCALE_COOKIE_NAME,
  normalizeLocale,
  registerFallbackTranslator,
  SUPPORTED_LOCALES,
  type FlatMessageMap,
  type Locale,
  type MessageKey,
  type MessageNamespace,
  type MessageSlice,
  type Translator,
};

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

function buildNamespaceFlatCache(
  bundle: Record<string, unknown>
): Record<string, Record<string, string>> {
  const byNamespace: Record<string, Record<string, string>> = {};
  for (const [namespace, value] of Object.entries(bundle)) {
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      byNamespace[namespace] = flattenMessageTree(
        value as Record<string, unknown>,
        namespace
      );
    } else if (typeof value === "string") {
      byNamespace[namespace] = { [namespace]: value };
    }
  }
  return byNamespace;
}

const VI_ROOT = viMessages as unknown as Record<string, unknown>;
const EN_ROOT = enMessages as unknown as Record<string, unknown>;

// Pre-flatten both dictionaries once at module load for O(1) runtime lookups.
const FLAT_BUNDLES: Readonly<Record<Locale, Record<string, string>>> = {
  vi: flattenMessageTree(VI_ROOT),
  en: flattenMessageTree(EN_ROOT),
};

const NAMESPACE_FLAT_CACHE: Readonly<
  Record<Locale, Record<string, Record<string, string>>>
> = {
  vi: buildNamespaceFlatCache(VI_ROOT),
  en: buildNamespaceFlatCache(EN_ROOT),
};

const SLICE_CACHE: Readonly<Record<Locale, Map<string, Record<string, string>>>> = {
  vi: new Map(),
  en: new Map(),
};

const TRANSLATORS: Readonly<Record<Locale, Translator>> = {
  vi: createTranslatorFromMap(FLAT_BUNDLES.vi),
  en: createTranslatorFromMap(FLAT_BUNDLES.en),
};

function getSubSliceFlatMap(
  locale: Locale,
  slice: string
): Record<string, string> | undefined {
  const localeCache = SLICE_CACHE[locale];
  const cached = localeCache.get(slice);
  if (cached) {
    return cached;
  }

  const flatBundle = FLAT_BUNDLES[locale];
  if (Object.prototype.hasOwnProperty.call(flatBundle, slice)) {
    const single = { [slice]: flatBundle[slice]! };
    localeCache.set(slice, single);
    return single;
  }

  const dotIdx = slice.indexOf(".");
  if (dotIdx === -1) {
    return undefined;
  }

  const topNs = slice.slice(0, dotIdx);
  const topMap = NAMESPACE_FLAT_CACHE[locale][topNs];
  if (!topMap) {
    return undefined;
  }

  const prefix = `${slice}.`;
  const subMap: Record<string, string> = {};
  for (const [key, value] of Object.entries(topMap)) {
    if (key.startsWith(prefix)) {
      subMap[key] = value;
    }
  }
  localeCache.set(slice, subMap);
  return subMap;
}

/**
 * Extracts a minimal flat key-value message slice for the given locale and namespaces
 * (top-level `MessageNamespace` or dotted sub-slices/keys). Intended for server layouts
 * passing scoped props into `<LocaleProvider>` / `<LocaleNamespaceProvider>`.
 */
export function pickClientMessages(
  locale: Locale,
  namespaces: readonly MessageSlice[]
): Record<string, string> {
  const resolvedLocale: Locale = locale === "en" ? "en" : "vi";
  const namespaceMap = NAMESPACE_FLAT_CACHE[resolvedLocale];
  const result: Record<string, string> = {};

  for (const slice of namespaces) {
    if (Object.prototype.hasOwnProperty.call(namespaceMap, slice)) {
      Object.assign(result, namespaceMap[slice]);
      continue;
    }

    const subMap = getSubSliceFlatMap(resolvedLocale, slice);
    if (subMap) {
      Object.assign(result, subMap);
    }
  }

  return result;
}

export function translate(
  locale: Locale,
  key: MessageKey,
  params?: Record<string, string | number>
): string {
  const flatBundle = Object.prototype.hasOwnProperty.call(FLAT_BUNDLES, locale)
    ? FLAT_BUNDLES[locale]
    : undefined;
  if (!flatBundle || !Object.prototype.hasOwnProperty.call(flatBundle, key)) {
    return key;
  }
  return interpolateTemplate(flatBundle[key]!, params);
}

export function createTranslator(locale: Locale): Translator {
  if (Object.prototype.hasOwnProperty.call(TRANSLATORS, locale)) {
    return TRANSLATORS[locale];
  }
  return (key, params) => translate(locale, key, params);
}

export function t(
  key: MessageKey,
  params?: Record<string, string | number>,
  locale: Locale = DEFAULT_LOCALE
): string {
  return translate(locale, key, params);
}
