import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Scale } from "lucide-react";
import { DuotoneSalaryMark, VerifiedSealIcon } from "@/components/icons/craft-icons";
import { PublicShellServer } from "@/components/jobs/public-shell-server";
import { buttonVariants } from "@/components/ui/button";
import { getSalaryBenchmark } from "@/features/salary/benchmark";
import { SalaryBenchmarkSection } from "@/features/salary/components/salary-benchmark-section";
import { APP_URL_DEFAULT, PUBLIC_SALARY_CACHE_TTL_SECONDS } from "@/lib/constants";
import { getServerI18n } from "@/lib/i18n-server";
import { runWithPublicDataCache } from "@/lib/public-cache";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { locale, t } = await getServerI18n();
  return {
    title: t("salaryPage.metaTitle"),
    description: t("salaryPage.metaDescription"),
    alternates: {
      canonical: `${APP_URL_DEFAULT}/salary`,
    },
    openGraph: {
      title: t("salaryPage.metaTitle"),
      description: t("salaryPage.metaDescription"),
      url: `${APP_URL_DEFAULT}/salary`,
      siteName: "VN.ITJobs",
      type: "website",
      locale: locale === "en" ? "en_US" : "vi_VN",
    },
  };
}

export default async function SalaryCalculatorPage() {
  const [{ t }, initialBenchmark] = await Promise.all([
    getServerI18n(),
    runWithPublicDataCache(
      ["public-salary-benchmark", "all", "all", "all"],
      PUBLIC_SALARY_CACHE_TTL_SECONDS,
      () => getSalaryBenchmark()
    ),
  ]);

  return (
    <PublicShellServer heroTone="light" fullBleed>
      {/* Compact Bright Kinetic Daylight Hero Header */}
      <section className="vn-daylight-hero relative isolate overflow-hidden border-b border-[var(--border-default)] text-[var(--text-primary)]">
        <div aria-hidden="true" className="vn-daylight-mesh pointer-events-none absolute inset-0 -z-10" />
        <div className="mx-auto w-full max-w-[1120px] space-y-3.5 px-4 py-11 sm:px-6 sm:py-14 lg:px-8">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#a7f3d0] bg-white/95 px-3 py-1 text-xs font-semibold text-[#065f46] shadow-2xs">
              <DuotoneSalaryMark className="h-4 w-4" />
              <span>{t("publicUi.salaryLawBadge")}</span>
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#bae6fd] bg-white/95 px-3 py-1 text-xs font-semibold text-[var(--accent-sky-text)] shadow-2xs">
              <Scale className="h-3.5 w-3.5 text-[var(--accent-sky)]" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("publicUi.salaryDecreeBadge")}</span>
            </span>
          </div>

          <h1 className="font-display text-[28px] font-extrabold leading-[1.24] tracking-[-0.015em] text-[var(--text-primary)] sm:text-[38px]">
            {t("salaryPage.title")}
          </h1>

          <p className="max-w-[68ch] text-[15px] leading-relaxed text-[var(--text-secondary)] sm:text-base">
            {t("salaryPage.subtitle")}
          </p>
        </div>
      </section>

      <div className="bg-[var(--bg-canvas)] py-8 sm:py-10">
        <div className="mx-auto max-w-[1120px] space-y-8 px-4 sm:px-6 lg:px-8">
          <SalaryBenchmarkSection initialBenchmark={initialBenchmark} withCalculator />

          <section className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-crisp)]">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div className="max-w-[68ch] space-y-1">
                <div className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
                  <VerifiedSealIcon className="h-4 w-4" />
                  <span>{t("publicUi.salaryCompareTitle")}</span>
                </div>
                <p className="text-sm text-[var(--text-secondary)]">
                  {t("publicUi.salaryCompareDesc")}
                </p>
              </div>
              <Link
                href="/search"
                className={buttonVariants({ variant: "default", size: "default" })}
              >
                <span>{t("publicUi.salaryFindJobsCta")}</span>
                <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </Link>
            </div>
          </section>
        </div>
      </div>
    </PublicShellServer>
  );
}
