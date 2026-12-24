"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { setLocaleAction } from "@/features/i18n/actions";
import {
  createTranslatorFromMap,
  DEFAULT_LOCALE,
  getFallbackTranslator,
  getIntlLocale,
  type FlatMessageMap,
  type Locale,
  type Translator,
} from "@/lib/i18n-core";

export interface LocaleContextValue {
  locale: Locale;
  intlLocale: "vi-VN" | "en-US";
  t: Translator;
  setLocale: (next: Locale) => Promise<void>;
  isPending: boolean;
}

const DEFAULT_CONTEXT_VALUE: LocaleContextValue = {
  locale: DEFAULT_LOCALE,
  intlLocale: getIntlLocale(DEFAULT_LOCALE),
  t: (key, params) => getFallbackTranslator(DEFAULT_LOCALE)(key, params),
  setLocale: async () => {},
  isPending: false,
};

const LocaleContext = createContext<LocaleContextValue>(DEFAULT_CONTEXT_VALUE);
const LocaleMessagesContext = createContext<FlatMessageMap | null>(null);

export function LocaleProvider({
  initialLocale,
  messages,
  children,
}: {
  initialLocale: Locale;
  messages?: FlatMessageMap;
  children?: ReactNode;
}) {
  const router = useRouter();
  const [selectedLocale, setSelectedLocale] = useState<{
    base: Locale;
    value: Locale;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  const locale =
    selectedLocale && selectedLocale.base === initialLocale
      ? selectedLocale.value
      : initialLocale;

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback(
    async (next: Locale) => {
      if (next === locale) {
        return;
      }

      try {
        await setLocaleAction({ locale: next });
        setSelectedLocale({ base: initialLocale, value: next });
        if (typeof document !== "undefined") {
          document.documentElement.lang = next;
        }
        startTransition(() => {
          router.refresh();
        });
      } catch {
        // Preserve current locale when the server action fails.
      }
    },
    [initialLocale, locale, router]
  );

  const translator = useMemo<Translator>(() => {
    if (messages) {
      return createTranslatorFromMap(messages);
    }
    return getFallbackTranslator(locale);
  }, [messages, locale]);

  const value = useMemo<LocaleContextValue>(
    () => ({
      locale,
      intlLocale: getIntlLocale(locale),
      t: translator,
      setLocale,
      isPending,
    }),
    [locale, translator, setLocale, isPending]
  );

  return (
    <LocaleMessagesContext.Provider value={messages ?? null}>
      <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
    </LocaleMessagesContext.Provider>
  );
}

/**
 * Overlays route-scoped namespaces (e.g., `/auth`, `/candidate`, `/workspace`, `/admin`)
 * onto the parent `<LocaleProvider>` map without duplicating root messages.
 */
export function LocaleNamespaceProvider({
  messages,
  children,
}: {
  messages: FlatMessageMap;
  children?: ReactNode;
}) {
  const parent = useContext(LocaleContext);
  const parentMessages = useContext(LocaleMessagesContext);

  const mergedMessages = useMemo<FlatMessageMap>(() => {
    if (!parentMessages) {
      return messages;
    }
    return { ...parentMessages, ...messages };
  }, [parentMessages, messages]);

  const translator = useMemo<Translator>(
    () => createTranslatorFromMap(mergedMessages),
    [mergedMessages]
  );

  const value = useMemo<LocaleContextValue>(
    () => ({
      ...parent,
      t: translator,
    }),
    [parent, translator]
  );

  return (
    <LocaleMessagesContext.Provider value={mergedMessages}>
      <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
    </LocaleMessagesContext.Provider>
  );
}

export function useI18n(): LocaleContextValue {
  return useContext(LocaleContext);
}

export function useLocale(): Locale {
  return useContext(LocaleContext).locale;
}

export function useT(): Translator {
  return useContext(LocaleContext).t;
}
