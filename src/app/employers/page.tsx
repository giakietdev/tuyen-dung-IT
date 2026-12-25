import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { EmployerInteractiveSuite } from "@/components/employers/employer-interactive-suite";
import { VerifiedSealIcon } from "@/components/icons/craft-icons";
import { PublicShellServer } from "@/components/jobs/public-shell-server";
import {
  DAILY_TALENT_INVITE_CAP,
  FREE_ACTIVE_JOB_LIMIT,
  FREE_MONTHLY_PUBLISH_CAP,
} from "@/lib/constants";
import { getServerI18n } from "@/lib/i18n-server";

export async function generateMetadata(): Promise<Metadata> {
  const { locale, t } = await getServerI18n();
  const title = t("employersPage.seoTitle");
  const description = t("employersPage.seoDescription");

  return {
    title,
    description,
    alternates: {
      canonical: "/employers",
    },
    openGraph: {
      title,
      description,
      siteName: t("common.brand"),
      locale: locale === "en" ? "en_US" : "vi_VN",
      type: "website",
      url: "/employers",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
    },
  };
}

export default async function EmployersPage() {
  const { t } = await getServerI18n();

  const specRows = [
    {
      label: t("employersPage.specActiveJobsLabel"),
      value: t("employersPage.specActiveJobsValue", { limit: FREE_ACTIVE_JOB_LIMIT }),
    },
    {
      label: t("employersPage.specMonthlyCapLabel"),
      value: t("employersPage.specMonthlyCapValue", { cap: FREE_MONTHLY_PUBLISH_CAP }),
    },
    {
      label: t("employersPage.specInvitesLabel"),
      value: t("employersPage.specInvitesValue", { cap: DAILY_TALENT_INVITE_CAP }),
    },
    {
      label: t("employersPage.specVerifyLabel"),
      value: t("employersPage.specVerifyValue"),
    },
    {
      label: t("employersPage.specPriceLabel"),
      value: t("employersPage.specPriceValue"),
    },
  ] as const;

  const steps = [
    {
      num: "01",
      title: t("employersPage.step1Title"),
      desc: t("employersPage.step1Desc"),
      accentClass: "border-[#a7f3d0] bg-[#ecfdf5] text-[#065f46]",
    },
    {
      num: "02",
      title: t("employersPage.step2Title"),
      desc: t("employersPage.step2Desc"),
      accentClass: "border-[#bae6fd] bg-[#f0f9ff] text-[#0369a1]",
    },
    {
      num: "03",
      title: t("employersPage.step3Title"),
      desc: t("employersPage.step3Desc"),
      accentClass: "border-[#fed7aa] bg-[#fff7ed] text-[var(--accent-coral-text)]",
    },
  ] as const;

  return (
    <PublicShellServer heroTone="light" fullBleed>
      {/* 1. Employer Hero */}
      <section className="vn-neo-hero relative overflow-hidden border-b border-[var(--border-default)]">
        <div aria-hidden="true" className="vn-neo-dotgrid pointer-events-none absolute inset-0" />
        <div className="relative mx-auto grid w-full max-w-[1200px] items-center gap-10 px-4 py-14 sm:px-6 lg:grid-cols-12 lg:px-8 lg:py-20">
          <div className="lg:col-span-7">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#fed7aa] bg-[#fff7ed] px-3 py-1 text-xs font-semibold text-[var(--accent-coral-text)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-coral)]" aria-hidden="true" />
              <span>{t("employersPage.eyebrow")}</span>
            </span>

            <h1 className="mt-4 font-display text-3xl font-extrabold leading-[1.18] tracking-[-0.025em] text-[var(--text-primary)] sm:text-4xl lg:text-[46px]">
              {t("employersPage.heroTitle")}{" "}
              <span className="mt-2 inline-block max-w-full rounded-xl border-2 border-[#0f172a] bg-[#fff7ed] px-3.5 py-1.5 text-[clamp(1.75rem,3.1vw,2.6rem)] leading-[1.2] text-[var(--accent-coral-text)] shadow-[3px_3px_0_0_rgba(15,23,42,0.14)]">
                {t("employersPage.heroHighlight")}
              </span>
            </h1>

            <p className="mt-5 max-w-xl text-base leading-relaxed text-[var(--text-secondary)]">
              {t("employersPage.heroSubtitle")}
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link
                href="/auth/sign-up?next=%2Fworkspace"
                className="vn-tactile-key inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border-[#0f172a] bg-[#0f172a] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1e293b]"
              >
                <span>{t("employersPage.primaryCta")}</span>
                <ArrowRight className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              </Link>
              <a
                href="#ats-demo"
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border-2 border-[var(--border-strong)] bg-white px-5 py-2.5 text-sm font-semibold text-[var(--text-primary)] transition-colors duration-150 hover:border-[#0f172a] hover:bg-[var(--bg-subtle)]"
              >
                <span>{t("employersPage.secondaryCta")}</span>
              </a>
            </div>
          </div>

          {/* Right: Free Beta Quota & Verification Spec Card */}
          <div className="lg:col-span-5">
            <div className="vn-tactile-frame rounded-2xl bg-white p-6">
              <div className="flex items-start justify-between gap-3 border-b border-[var(--border-default)] pb-4">
                <div className="flex items-center gap-2.5">
                  <VerifiedSealIcon className="h-6 w-6 shrink-0" />
                  <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
                    {t("employersPage.specCardTitle")}
                  </h2>
                </div>
                <span className="shrink-0 rounded-full border border-[#a7f3d0] bg-[#ecfdf5] px-2.5 py-0.5 text-xs font-bold text-[#065f46]">
                  {t("employersPage.specCardBadge")}
                </span>
              </div>

              <dl className="mt-4 divide-y divide-[var(--border-default)]">
                {specRows.map((row) => (
                  <div
                    key={row.label}
                    className="flex items-center justify-between gap-4 py-3 text-sm"
                  >
                    <dt className="flex items-center gap-2 text-[var(--text-secondary)]">
                      <CheckCircle2
                        className="h-4 w-4 shrink-0 text-[var(--accent-primary)]"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>{row.label}</span>
                    </dt>
                    <dd className="text-right font-semibold tabular-nums text-[var(--text-primary)]">
                      {row.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Interactive HR Product Showcase */}
      <EmployerInteractiveSuite />

      {/* 3. 3-Step HR Workflow Strip */}
      <section className="border-y border-[var(--border-default)] bg-white">
        <div className="mx-auto w-full max-w-[1200px] px-4 py-14 sm:px-6 lg:px-8 lg:py-16">
          <div className="max-w-2xl">
            <h2 className="font-display text-2xl font-extrabold tracking-[-0.02em] text-[var(--text-primary)] sm:text-3xl">
              {t("employersPage.stepsHeading")}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
              {t("employersPage.stepsSubtitle")}
            </p>
          </div>

          <div className="mt-8 grid gap-5 md:grid-cols-3">
            {steps.map((step) => (
              <div
                key={step.num}
                className="vn-tactile-frame flex flex-col gap-3 rounded-2xl bg-[var(--bg-canvas)] p-6"
              >
                <span
                  className={`inline-flex h-9 w-11 items-center justify-center rounded-lg border font-mono text-sm font-bold tabular-nums ${step.accentClass}`}
                >
                  {step.num}
                </span>
                <h3 className="font-display text-lg font-bold text-[var(--text-primary)]">
                  {step.title}
                </h3>
                <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                  {step.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4. Bottom CTA Band */}
      <section className="mx-auto w-full max-w-[1200px] px-4 py-14 sm:px-6 lg:px-8 lg:py-16">
        <div className="rounded-2xl border-2 border-[#09090b] bg-[#0f172a] p-8 text-[#f8fafc] shadow-[6px_6px_0_0_rgba(15,23,42,0.16)] sm:p-10">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
            <div className="max-w-xl">
              <h2 className="font-display text-2xl font-extrabold tracking-[-0.02em] text-white sm:text-3xl">
                {t("employersPage.ctaTitle")}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-300 sm:text-base">
                {t("employersPage.ctaSubtitle")}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/auth/sign-up?next=%2Fworkspace"
                className="vn-tactile-key inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border-emerald-300 bg-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400"
              >
                <span>{t("employersPage.ctaPrimary")}</span>
                <ArrowRight className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              </Link>
              <Link
                href="/search"
                className="inline-flex min-h-[46px] items-center justify-center rounded-xl border border-slate-600 bg-slate-800/80 px-5 py-2.5 text-sm font-semibold text-slate-100 transition-colors duration-150 hover:border-slate-400 hover:bg-slate-800"
              >
                {t("employersPage.ctaSecondary")}
              </Link>
            </div>
          </div>
        </div>
      </section>
    </PublicShellServer>
  );
}
