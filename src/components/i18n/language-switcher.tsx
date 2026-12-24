"use client";

import { useI18n } from "@/components/i18n/locale-provider";
import { SUPPORTED_LOCALES, type Locale } from "@/lib/i18n-core";

export interface LanguageSwitcherProps {
  tone?: "light" | "dark";
  size?: "sm" | "default";
  className?: string;
}

export function LanguageSwitcher({
  tone = "light",
  size = "default",
  className,
}: LanguageSwitcherProps) {
  const { locale, setLocale, isPending, t } = useI18n();

  const containerClasses = [
    "inline-flex shrink-0 items-center rounded-md border p-0.5 transition-colors",
    tone === "dark"
      ? "border-white/15 bg-white/5 text-zinc-300"
      : "border-[var(--border-default)] bg-[var(--bg-muted)]/70 text-[var(--text-secondary)]",
    size === "sm" ? "h-7 text-[11px]" : "h-8 text-xs",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  const getOptionClasses = (code: Locale) => {
    const isActive = locale === code;
    const base =
      "inline-flex h-full min-w-[30px] items-center justify-center rounded-[4px] px-1.5 font-semibold tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] disabled:cursor-wait disabled:opacity-70";

    if (isActive) {
      return tone === "dark"
        ? `${base} bg-white text-zinc-950 shadow-xs`
        : `${base} bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs`;
    }

    return tone === "dark"
      ? `${base} text-zinc-300 hover:text-white`
      : `${base} text-[var(--text-secondary)] hover:text-[var(--text-primary)]`;
  };

  return (
    <div
      role="group"
      aria-label={t("common.switchLanguage")}
      data-testid="language-switcher"
      className={containerClasses}
    >
      {SUPPORTED_LOCALES.map((code) => {
        const label = code.toUpperCase();
        const title = code === "vi" ? t("common.languageVi") : t("common.languageEn");
        return (
          <button
            key={code}
            type="button"
            data-locale-option={code}
            aria-pressed={locale === code}
            aria-label={title}
            title={title}
            disabled={isPending}
            onClick={() => {
              void setLocale(code);
            }}
            className={getOptionClasses(code)}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
