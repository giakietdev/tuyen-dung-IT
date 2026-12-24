import type { Metadata } from "next";
import Link from "next/link";
import { Clock, RefreshCw, ShieldCheck, Wrench } from "lucide-react";
import { BrandMark, BrandWordmark } from "@/components/brand/brand-mark";
import { buttonVariants } from "@/components/ui/button";
import { getMaintenanceStateFromDb } from "@/features/admin/maintenance-service";
import { getServerI18n } from "@/lib/i18n-server";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("maintenance.metaTitle"),
    robots: {
      index: false,
      follow: false,
    },
  };
}

function formatEstimatedEndAt(isoString: string, intlLocale: "vi-VN" | "en-US"): string | null {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return new Intl.DateTimeFormat(intlLocale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(date);
}

export default async function MaintenancePage() {
  const [{ locale, intlLocale, t }, maintenance] = await Promise.all([
    getServerI18n(),
    getMaintenanceStateFromDb(),
  ]);

  const customMessage =
    locale === "en"
      ? maintenance.messageEn || maintenance.messageVi || t("maintenance.defaultMessage")
      : maintenance.messageVi || maintenance.messageEn || t("maintenance.defaultMessage");

  const formattedEnd = maintenance.estimatedEndAt
    ? formatEstimatedEndAt(maintenance.estimatedEndAt, intlLocale)
    : null;

  return (
    <main className="vn-daylight-mesh relative flex min-h-dvh flex-col items-center justify-center px-4 py-16">
      <div className="w-full max-w-lg rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-8 text-center shadow-[0_0_0_1px_rgba(9,9,11,0.03),0_12px_32px_-12px_rgba(9,9,11,0.12)] sm:p-10">
        <div className="mb-6 flex items-center justify-center gap-2.5">
          <BrandMark size={32} animated={false} />
          <BrandWordmark className="text-lg text-[var(--text-primary)]" />
        </div>

        <div className="mx-auto mb-5 inline-flex items-center gap-2 rounded-full border border-[#fed7aa] bg-[var(--accent-coral-soft)] px-3.5 py-1 text-xs font-semibold text-[var(--accent-coral-text)]">
          <Wrench className="h-3.5 w-3.5" strokeWidth={1.85} aria-hidden="true" />
          <span>{t("maintenance.badge")}</span>
        </div>

        <h1 className="font-display text-2xl font-extrabold tracking-[-0.02em] text-[var(--text-primary)] sm:text-3xl">
          {t("maintenance.title")}
        </h1>

        <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-[var(--text-secondary)]">
          {customMessage}
        </p>

        {formattedEnd ? (
          <div className="mt-5 inline-flex items-center gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 py-2.5 text-xs font-medium text-[var(--text-secondary)]">
            <Clock
              className="h-4 w-4 shrink-0 text-[var(--accent-coral)]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>{t("maintenance.estimatedEndLabel")}:</span>
            <span className="font-semibold text-[var(--text-primary)] tabular-nums">
              {formattedEnd} (GMT+7)
            </span>
          </div>
        ) : null}

        <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link
            href="/"
            className={cn(buttonVariants({ variant: "default" }), "w-full sm:w-auto")}
          >
            <RefreshCw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("maintenance.retryButton")}</span>
          </Link>
          <Link
            href="/admin"
            className={cn(buttonVariants({ variant: "outline" }), "w-full sm:w-auto")}
          >
            <ShieldCheck className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("nav.admin")}</span>
          </Link>
        </div>

        <p className="mt-6 text-xs text-[var(--text-muted)]">
          {t("maintenance.contactHint")}
        </p>
      </div>
    </main>
  );
}
