import type { Metadata } from "next";
import Link from "next/link";
import { Mail, MessageSquareWarning, ShieldAlert, ArrowRight } from "lucide-react";
import { PublicShellServer, getOptionalSessionUser } from "@/components/jobs/public-shell-server";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ContactFeedbackForm } from "@/features/contact/components/contact-feedback-form";
import { APP_DOMAIN, APP_URL_DEFAULT, CONTACT_EMAIL } from "@/lib/constants";
import { getServerI18n } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { locale, t } = await getServerI18n();
  return {
    title: t("staticPages.contactTitle"),
    description: t("staticPages.contactSubtitle"),
    alternates: {
      canonical: `${APP_URL_DEFAULT}/contact`,
    },
    openGraph: {
      title: t("staticPages.contactTitle"),
      description: t("staticPages.contactSubtitle"),
      url: `${APP_URL_DEFAULT}/contact`,
      siteName: "VN.ITJobs",
      type: "website",
      locale: locale === "en" ? "en_US" : "vi_VN",
    },
  };
}

export default async function ContactPage() {
  const [{ t }, user] = await Promise.all([getServerI18n(), getOptionalSessionUser()]);

  return (
    <PublicShellServer>
      <div className="mx-auto max-w-[920px] space-y-8 py-4">
        <header className="space-y-3">
          <Badge variant="coral">
            <MessageSquareWarning className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("staticUi.contactBadge")}</span>
          </Badge>

          <h1 className="font-display text-[30px] font-bold leading-[1.15] tracking-[-0.01em] text-[var(--text-primary)] sm:text-[38px]">
            {t("staticPages.contactTitle")}
          </h1>

          <p className="max-w-[68ch] text-base leading-relaxed text-[var(--text-secondary)]">
            {t("staticPages.contactSubtitle")}
          </p>
        </header>

        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="shadow-[var(--shadow-crisp)] lg:col-span-8">
            <CardHeader>
              <CardTitle>{t("staticUi.contactFormTitle")}</CardTitle>
              <CardDescription className="max-w-[68ch]">
                {t("staticUi.contactFormDesc")}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ContactFeedbackForm
                initialEmail={user?.email ?? null}
                isAuthenticated={Boolean(user)}
              />
            </CardContent>
          </Card>

          <div className="space-y-4 lg:col-span-4">
            <Card className="shadow-[var(--shadow-crisp)]">
              <CardHeader>
                <div className="mb-1 inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[var(--accent-sky)]">
                  <Mail className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                </div>
                <CardTitle className="text-base">{t("staticUi.contactChannelsTitle")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm text-[var(--text-secondary)]">
                <p>
                  {t("staticUi.contactSupportEmail")}{" "}
                  <a
                    href={`mailto:${CONTACT_EMAIL}`}
                    className="font-mono font-medium text-[var(--accent-sky-text)] hover:underline"
                  >
                    {CONTACT_EMAIL}
                  </a>
                </p>
                <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                  {t("staticUi.contactOfficialDomain", { domain: APP_DOMAIN })}
                </p>
              </CardContent>
            </Card>

            <Card className="shadow-[var(--shadow-crisp)]">
              <CardHeader>
                <div className="mb-1 inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#fed7aa] bg-[var(--accent-coral-soft)] text-[var(--accent-coral)]">
                  <ShieldAlert className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                </div>
                <CardTitle className="text-base">{t("staticUi.contactScamCardTitle")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm text-[var(--text-secondary)]">
                <p className="leading-relaxed">
                  {t("staticUi.contactScamCardBodyBefore")}{" "}
                  <strong>{t("staticUi.contactScamCardHighlight")}</strong>{" "}
                  {t("staticUi.contactScamCardBodyAfter")}
                </p>
                <Link
                  href="/privacy"
                  className="inline-flex items-center gap-1 text-sm font-medium text-[var(--accent-primary)] hover:underline"
                >
                  <span>{t("staticUi.contactPrivacyLink")}</span>
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                </Link>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </PublicShellServer>
  );
}
