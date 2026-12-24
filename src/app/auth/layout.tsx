import * as React from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import { AuthKineticStream, AuthSpotlight } from "@/components/auth/auth-kinetic-stream";
import { BrandMark, BrandWordmark } from "@/components/brand/brand-mark";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { LocaleNamespaceProvider } from "@/components/i18n/locale-provider";
import { VerifiedSealIcon } from "@/components/icons/craft-icons";
import { AUTH_CLIENT_NAMESPACES } from "@/lib/i18n-namespaces";
import { getClientMessages, getServerI18n } from "@/lib/i18n-server";

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

/**
 * Split-screen auth: Obsidian storytelling pane (desktop only) + crisp white
 * form pane. The left pane is sticky at 100dvh so long forms (sign-up) scroll
 * on the right while the kinetic stream stays put.
 */
export default async function AuthLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const [{ t }, authMessages] = await Promise.all([
    getServerI18n(),
    getClientMessages(AUTH_CLIENT_NAMESPACES),
  ]);

  return (
    <LocaleNamespaceProvider messages={authMessages}>
      <div className="min-h-dvh bg-[var(--bg-surface)] text-[var(--text-primary)] lg:grid lg:grid-cols-[1.12fr_1fr]">
      <AuthSpotlight className="vn-daylight-hero hidden border-r border-[var(--border-default)] text-[var(--text-primary)] lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:px-10 lg:py-9 xl:px-14">
        <div aria-hidden="true" className="vn-daylight-mesh pointer-events-none absolute inset-0 -z-20" />

        <Link
          href="/"
          className="flex items-center gap-3 self-start rounded-md text-[var(--text-primary)]"
        >
          <BrandMark variant="light" size={36} viewTransitionName />
          <BrandWordmark className="text-[22px]" />
        </Link>

        <div className="mt-10 max-w-[36ch]">
          <span className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-[#a7f3d0] bg-white/90 px-3 py-1 text-xs font-semibold text-[#065f46] shadow-xs">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-signal)]" aria-hidden="true" />
            <span>{t("authUi.layout.betaBadge")}</span>
          </span>
          <p className="font-display text-[32px] font-extrabold leading-[1.28] tracking-[-0.015em] text-[var(--text-primary)] xl:text-[38px]">
            {t("authUi.layout.heroPrefix")}{" "}
            <span className="relative inline-block bg-gradient-to-r from-[#059669] to-[#0284c7] bg-clip-text text-transparent">
              {t("authUi.layout.heroHighlight")}
              <svg
                aria-hidden="true"
                viewBox="0 0 180 14"
                fill="none"
                preserveAspectRatio="none"
                className="pointer-events-none absolute -bottom-1.5 left-0 h-2.5 w-full"
              >
                <path
                  d="M3 10C46 3.5 112 3 177 8.5"
                  stroke="#34d399"
                  strokeWidth="4"
                  strokeLinecap="round"
                  className="vn-scribble-path"
                />
              </svg>
            </span>{" "}
            {t("authUi.layout.heroSuffix")}
          </p>
          <p className="mt-5 text-[15px] leading-relaxed text-[var(--text-secondary)]">
            {t("authUi.layout.heroSubtitle")}
          </p>
        </div>

        <div className="mt-10 min-h-0 flex-1">
          <AuthKineticStream />
        </div>
      </AuthSpotlight>

      <div className="flex min-h-dvh flex-col">
        <header className="flex h-16 items-center justify-between gap-4 border-b border-[var(--border-default)] px-4 sm:px-8 lg:border-b-0">
          <Link
            href="/"
            className="flex items-center gap-2.5 rounded-md text-[var(--text-primary)] lg:hidden"
          >
            <BrandMark size={30} />
            <BrandWordmark className="text-[18px]" />
          </Link>
          <div className="ml-auto flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-md text-[13px] font-medium text-[var(--text-muted)] transition-colors duration-150 hover:text-[var(--text-primary)]"
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("authUi.layout.backHome")}</span>
            </Link>
            <LanguageSwitcher size="sm" />
          </div>
        </header>

        <main className="mx-auto flex w-full max-w-[440px] flex-1 flex-col justify-center px-4 py-10">
          {children}
        </main>

        <footer className="flex items-center justify-center gap-2 px-4 py-5 text-[13px] text-[var(--text-muted)]">
          <VerifiedSealIcon className="h-4 w-4" />
          <span>{t("footer.copyright")}</span>
        </footer>
      </div>
    </div>
    </LocaleNamespaceProvider>
  );
}
