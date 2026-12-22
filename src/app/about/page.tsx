import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  Briefcase,
  Calculator,
  Clock,
  FileCheck2,
  Layers,
  ShieldCheck,
  Users,
} from "lucide-react";
import { CopilotCompassMark } from "@/components/icons/craft-icons";
import { PublicShellServer } from "@/components/jobs/public-shell-server";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  APP_DOMAIN,
  APP_URL_DEFAULT,
  FREE_ACTIVE_JOB_LIMIT,
  FREE_MONTHLY_PUBLISH_CAP,
  TRUST_METRICS_MIN_SAMPLE,
  TRUST_METRICS_RESPONSE_SLA_DAYS,
  TRUST_METRICS_WINDOW_DAYS,
} from "@/lib/constants";
import type { MessageKey } from "@/lib/i18n";
import { getServerI18n } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { locale, t } = await getServerI18n();
  return {
    title: t("staticPages.aboutTitle"),
    description: t("staticPages.aboutSubtitle"),
    alternates: {
      canonical: `${APP_URL_DEFAULT}/about`,
    },
    openGraph: {
      title: t("staticPages.aboutTitle"),
      description: t("staticPages.aboutSubtitle"),
      url: `${APP_URL_DEFAULT}/about`,
      siteName: "VN.ITJobs",
      type: "website",
      locale: locale === "en" ? "en_US" : "vi_VN",
    },
  };
}

const FOUR_PILLARS: ReadonlyArray<{
  icon: typeof Briefcase | typeof CopilotCompassMark;
  isCraftIcon?: true;
  iconBoxClass: string;
  titleKey: MessageKey;
  descriptionKey: MessageKey;
}> = [
  {
    icon: Briefcase,
    iconBoxClass: "border border-[var(--accent-primary)]/20 bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]",
    titleKey: "staticUi.aboutPillar1Title",
    descriptionKey: "staticUi.aboutPillar1Desc",
  },
  {
    icon: FileCheck2,
    iconBoxClass: "border border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[var(--accent-sky)]",
    titleKey: "staticUi.aboutPillar2Title",
    descriptionKey: "staticUi.aboutPillar2Desc",
  },
  {
    icon: Layers,
    iconBoxClass: "border border-[#fed7aa] bg-[var(--accent-coral-soft)] text-[var(--accent-coral)]",
    titleKey: "staticUi.aboutPillar3Title",
    descriptionKey: "staticUi.aboutPillar3Desc",
  },
  {
    icon: CopilotCompassMark,
    isCraftIcon: true,
    iconBoxClass: "border border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[var(--accent-sky)]",
    titleKey: "staticUi.aboutPillar4Title",
    descriptionKey: "staticUi.aboutPillar4Desc",
  },
];

export default async function AboutPage() {
  const { t } = await getServerI18n();
  return (
    <PublicShellServer>
      <div className="mx-auto max-w-[920px] space-y-10 py-4">
        <header className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="success">
              <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("staticUi.aboutBadge")}</span>
            </Badge>
            <Badge variant="sky">
              <span className="font-mono">{APP_DOMAIN}</span>
            </Badge>
          </div>

          <h1 className="font-display text-[30px] font-bold leading-[1.15] tracking-[-0.01em] text-[var(--text-primary)] sm:text-[38px]">
            {t("staticPages.aboutTitle")}
          </h1>

          <p className="max-w-[68ch] text-base leading-relaxed text-[var(--text-secondary)]">
            {t("staticPages.aboutSubtitle")}
          </p>
        </header>

        {/* Phase 1 Free Beta Commitment */}
        <section className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-crisp)]">
          <h2 className="font-display text-2xl font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
            {t("staticUi.aboutWhyTitle")}
          </h2>
          <div className="mt-3 max-w-[68ch] space-y-3 text-[15px] leading-relaxed text-[var(--text-secondary)]">
            <p>{t("staticUi.aboutWhyP1")}</p>
            <p>
              {t("staticUi.aboutWhyP2Before")}{" "}
              <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                {FREE_ACTIVE_JOB_LIMIT}
              </span>{" "}
              {t("staticUi.aboutWhyP2Mid")}{" "}
              <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                {FREE_MONTHLY_PUBLISH_CAP}
              </span>{" "}
              {t("staticUi.aboutWhyP2After")}
            </p>
          </div>
        </section>

        {/* 4 Pillars */}
        <section className="space-y-4">
          <h2 className="font-display text-2xl font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
            {t("staticUi.aboutPillarsTitle")}
          </h2>

          <div className="grid gap-4 sm:grid-cols-2">
            {FOUR_PILLARS.map((pillar) => {
              const Icon = pillar.icon;
              return (
                <Card key={pillar.titleKey} className="shadow-[var(--shadow-crisp)]">
                  <CardHeader>
                    <div className={`mb-2 inline-flex h-9 w-9 items-center justify-center rounded-lg ${pillar.iconBoxClass}`}>
                      {pillar.isCraftIcon ? (
                        <Icon className="h-5 w-5" />
                      ) : (
                        <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                      )}
                    </div>
                    <CardTitle className="text-base">{t(pillar.titleKey)}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-secondary)]">
                      {t(pillar.descriptionKey)}
                    </p>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </section>

        {/* 90-day SLA Transparency */}
        <section className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-crisp)]">
          <div className="flex items-center gap-2">
            <Clock className="h-5 w-5 text-[var(--accent-coral)]" strokeWidth={1.75} aria-hidden="true" />
            <h2 className="font-display text-2xl font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
              {t("staticUi.aboutSlaTitle", { days: TRUST_METRICS_WINDOW_DAYS })}
            </h2>
          </div>

          <div className="mt-3 max-w-[68ch] space-y-3 text-[15px] leading-relaxed text-[var(--text-secondary)]">
            <p>
              {t("staticUi.aboutSlaIntroBefore")}{" "}
              <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                {t("staticUi.aboutSlaIntroDays", { days: TRUST_METRICS_WINDOW_DAYS })}
              </span>{" "}
              {t("staticUi.aboutSlaIntroAfter")}
            </p>
            <ul className="list-disc space-y-1.5 pl-5 text-sm">
              <li>
                <strong>
                  {t("staticUi.aboutSlaBullet1Lead", { days: TRUST_METRICS_RESPONSE_SLA_DAYS })}
                </strong>{" "}
                {t("staticUi.aboutSlaBullet1Body", { days: TRUST_METRICS_RESPONSE_SLA_DAYS })}
              </li>
              <li>
                <strong>{t("staticUi.aboutSlaBullet2Lead")}</strong>{" "}
                {t("staticUi.aboutSlaBullet2Body")}
              </li>
              <li>
                <strong>{t("staticUi.aboutSlaBullet3Lead")}</strong>{" "}
                {t("staticUi.aboutSlaBullet3Before")}{" "}
                <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                  {TRUST_METRICS_MIN_SAMPLE}
                </span>{" "}
                {t("staticUi.aboutSlaBullet3After", { days: TRUST_METRICS_WINDOW_DAYS })}
              </li>
            </ul>
          </div>
        </section>

        {/* Quick Actions */}
        <section className="flex flex-wrap items-center gap-3">
          <Link href="/search" className={buttonVariants({ variant: "default" })}>
            <Users className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("staticUi.aboutCtaSearch")}</span>
            <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </Link>
          <Link href="/salary" className={buttonVariants({ variant: "outline" })}>
            <Calculator className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("staticUi.aboutCtaSalary")}</span>
          </Link>
          <Link href="/contact" className={buttonVariants({ variant: "ghost" })}>
            <span>{t("staticUi.aboutCtaContact")}</span>
          </Link>
        </section>
      </div>
    </PublicShellServer>
  );
}
