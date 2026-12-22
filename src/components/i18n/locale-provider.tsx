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
  createTranslator,
  DEFAULT_LOCALE,
  getIntlLocale,
  type Locale,
  type Translator,
} from "@/lib/i18n";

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
  t: createTranslator(DEFAULT_LOCALE),
  setLocale: async () => {},
  isPending: false,
};

const LocaleContext = createContext<LocaleContextValue>(DEFAULT_CONTEXT_VALUE);

export function LocaleProvider({
  initialLocale,
  children,
}: {
  initialLocale: Locale;
  children: ReactNode;
}) {
  const router = useRouter();
  const [optimistic, setOptimistic] = useState<{ base: Locale; value: Locale } | null>(null);
  const [isPending, startTransition] = useTransition();

  const locale = optimistic && optimistic.base === initialLocale ? optimistic.value : initialLocale;

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback(
    async (next: Locale) => {
      if (next === locale) {
        return;
      }

      setOptimistic({ base: initialLocale, value: next });
      if (typeof document !== "undefined") {
        document.documentElement.lang = next;
      }

      try {
        await setLocaleAction({ locale: next });
        startTransition(() => {
          router.refresh();
        });
      } catch {
        setOptimistic(null);
        if (typeof document !== "undefined") {
          document.documentElement.lang = initialLocale;
        }
      }
    },
    [initialLocale, locale, router]
  );

  const value = useMemo<LocaleContextValue>(
    () => ({
      locale,
      intlLocale: getIntlLocale(locale),
      t: createTranslator(locale),
      setLocale,
      isPending,
    }),
    [locale, setLocale, isPending]
  );

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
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
