import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  Clock,
  Download,
  FileLock2,
  KeyRound,
  Scale,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { CopilotCompassMark } from "@/components/icons/craft-icons";
import { PublicShellServer } from "@/components/jobs/public-shell-server";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  APP_URL_DEFAULT,
  CONTACT_EMAIL,
  CV_SIGNED_URL_TTL_SECONDS,
  PDPL_CV_PURGE_DAYS,
  PDPL_POLICY_VERSION,
} from "@/lib/constants";
import { getServerI18n } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { locale, t } = await getServerI18n();
  return {
    title: t("staticPages.privacyTitle"),
    description: t("staticPages.privacySubtitle"),
    alternates: {
      canonical: `${APP_URL_DEFAULT}/privacy`,
    },
    openGraph: {
      title: t("staticPages.privacyTitle"),
      description: t("staticPages.privacySubtitle"),
      url: `${APP_URL_DEFAULT}/privacy`,
      siteName: "VN.ITJobs",
      type: "website",
      locale: locale === "en" ? "en_US" : "vi_VN",
    },
  };
}

export default async function PrivacyPage() {
  const { t } = await getServerI18n();
  return (
    <PublicShellServer>
      <div className="mx-auto max-w-[920px] space-y-8 py-4">
        <header className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="sky">
              <Scale className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("staticUi.privacyLawBadge")}</span>
            </Badge>
            <Badge variant="outline">
              <span className="font-mono text-xs">
                {t("staticUi.privacyVersionBadge", { version: PDPL_POLICY_VERSION })}
              </span>
            </Badge>
          </div>

          <h1 className="font-display text-[30px] font-bold leading-[1.15] tracking-[-0.01em] text-[var(--text-primary)] sm:text-[38px]">
            {t("staticPages.privacyTitle")}
          </h1>

          <p className="max-w-[68ch] text-base leading-relaxed text-[var(--text-secondary)]">
            {t("staticPages.privacySubtitle")}
          </p>
        </header>

        {/* Core Legal Pillars */}
        <div className="grid gap-4 sm:grid-cols-2">
          <Card className="shadow-[var(--shadow-crisp)]">
            <CardHeader>
              <div className="mb-2 inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[var(--accent-sky)]">
                <CopilotCompassMark className="h-5 w-5" />
              </div>
              <CardTitle className="text-base">{t("staticUi.privacyCard1Title")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm leading-relaxed text-[var(--text-secondary)]">
              <p>
                {t("staticUi.privacyCard1P1Before")}{" "}
                <strong>{t("staticUi.privacyCard1P1Highlight")}</strong>{" "}
                {t("staticUi.privacyCard1P1After")}
              </p>
              <p>{t("staticUi.privacyCard1P2")}</p>
            </CardContent>
          </Card>

          <Card className="shadow-[var(--shadow-crisp)]">
            <CardHeader>
              <div className="mb-2 inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#fed7aa] bg-[var(--accent-coral-soft)] text-[var(--accent-coral)]">
                <Clock className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </div>
              <CardTitle className="text-base">
                {t("staticUi.privacyCard2Title", { days: PDPL_CV_PURGE_DAYS })}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm leading-relaxed text-[var(--text-secondary)]">
              <p>
                {t("staticUi.privacyCard2P1Before")}{" "}
                <strong>
                  {t("staticUi.privacyCard2P1Highlight", { days: PDPL_CV_PURGE_DAYS })}
                </strong>{" "}
                {t("staticUi.privacyCard2P1After")}
              </p>
              <p>{t("staticUi.privacyCard2P2")}</p>
            </CardContent>
          </Card>
        </div>

        {/* Detailed Editorial Sections */}
        <article className="space-y-6 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-crisp)]">
          <section className="max-w-[68ch] space-y-2">
            <div className="flex items-center gap-2">
              <FileLock2 className="h-4 w-4 text-[var(--accent-primary)]" strokeWidth={1.75} aria-hidden="true" />
              <h2 className="font-display text-lg font-semibold text-[var(--text-primary)]">
                {t("staticUi.privacySec1Title")}
              </h2>
            </div>
            <p className="text-[15px] leading-relaxed text-[var(--text-secondary)]">
              {t("staticUi.privacySec1Before")}{" "}
              <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                {t("staticUi.privacySec1Seconds", { seconds: CV_SIGNED_URL_TTL_SECONDS })}
              </span>{" "}
              {t("staticUi.privacySec1After")}{" "}
              <code className="font-mono text-xs">Cache-Control: private, no-store</code>.
            </p>
          </section>

          <section className="max-w-[68ch] space-y-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[var(--accent-sky)]" strokeWidth={1.75} aria-hidden="true" />
              <h2 className="font-display text-lg font-semibold text-[var(--text-primary)]">
                {t("staticUi.privacySec2Title")}
              </h2>
            </div>
            <p className="text-[15px] leading-relaxed text-[var(--text-secondary)]">
              {t("staticUi.privacySec2Before")}{" "}
              <strong>{t("staticUi.privacySec2Highlight")}</strong>.{" "}
              {t("staticUi.privacySec2After")}
            </p>
          </section>

          <section className="max-w-[68ch] space-y-2">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[var(--accent-coral)]" strokeWidth={1.75} aria-hidden="true" />
              <h2 className="font-display text-lg font-semibold text-[var(--text-primary)]">
                {t("staticUi.privacySec3Title")}
              </h2>
            </div>
            <p className="text-[15px] leading-relaxed text-[var(--text-secondary)]">
              {t("staticUi.privacySec3Body")}
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                href="/candidate/settings/privacy"
                className={buttonVariants({ variant: "default" })}
              >
                <Download className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("staticUi.privacyCenterCta")}</span>
                <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </Link>
              <Link
                href="/contact"
                className={buttonVariants({ variant: "outline" })}
              >
                <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("staticUi.privacyContactCta")}</span>
              </Link>
            </div>
            <p className="pt-2 text-xs text-[var(--text-muted)]">
              {t("staticUi.privacyFooterNote")}{" "}
              <a
                href={`mailto:${CONTACT_EMAIL}`}
                className="font-mono font-medium text-[var(--accent-primary)] hover:underline"
              >
                {CONTACT_EMAIL}
              </a>
              .
            </p>
          </section>
        </article>
      </div>
    </PublicShellServer>
  );
}
