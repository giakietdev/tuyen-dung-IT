import Link from "next/link";
import { Compass, Home, Search } from "lucide-react";
import { BrandMark, BrandWordmark } from "@/components/brand/brand-mark";
import { buttonVariants } from "@/components/ui/button";
import { getServerI18n } from "@/lib/i18n-server";
import { cn } from "@/lib/utils";

export default async function NotFound() {
  const { t } = await getServerI18n();
  return (
    <main className="vn-daylight-mesh relative flex min-h-dvh flex-col items-center justify-center px-4 py-16">
      <div className="w-full max-w-lg rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-8 text-center shadow-[0_0_0_1px_rgba(9,9,11,0.03),0_12px_32px_-12px_rgba(9,9,11,0.12)] sm:p-10">
        <div className="mb-6 flex items-center justify-center gap-2.5">
          <BrandMark size={32} animated={false} />
          <BrandWordmark className="text-lg text-[var(--text-primary)]" />
        </div>

        <div className="mx-auto mb-5 inline-flex items-center gap-2 rounded-full border border-[var(--border-default)] bg-[var(--accent-sky-soft)] px-3.5 py-1 text-xs font-semibold text-[var(--accent-sky-text)]">
          <Compass className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          <span className="font-mono tracking-tight">{t("staticUi.notFoundBadge")}</span>
        </div>

        <h1 className="font-display text-2xl font-extrabold tracking-[-0.02em] text-[var(--text-primary)] sm:text-3xl">
          {t("staticUi.notFoundTitle")}
        </h1>

        <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)]">
          {t("staticUi.notFoundDesc")}
        </p>

        <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link href="/search" className={cn(buttonVariants({ variant: "default" }), "w-full sm:w-auto")}>
            <Search className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            {t("staticUi.notFoundSearch")}
          </Link>
          <Link href="/" className={cn(buttonVariants({ variant: "outline" }), "w-full sm:w-auto")}>
            <Home className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            {t("staticUi.notFoundHome")}
          </Link>
        </div>
      </div>
    </main>
  );
}
