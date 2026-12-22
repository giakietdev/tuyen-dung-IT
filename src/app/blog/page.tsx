import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BookOpen, Briefcase, Building2, Clock, Globe } from "lucide-react";
import { PublicShellServer } from "@/components/jobs/public-shell-server";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BLOG_ARTICLES } from "@/features/blog/articles";
import { APP_URL_DEFAULT } from "@/lib/constants";
import type { MessageKey } from "@/lib/i18n";
import { getServerI18n } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("blog.title"),
    description: t("blog.subtitle"),
    alternates: {
      canonical: `${APP_URL_DEFAULT}/blog`,
    },
  };
}

const QUICK_TOOLS: ReadonlyArray<{
  titleKey: MessageKey;
  descriptionKey: MessageKey;
  href: string;
  ctaKey: MessageKey;
  icon: typeof Briefcase;
  iconBoxClass: string;
}> = [
  {
    titleKey: "staticUi.blogTool1Title",
    descriptionKey: "staticUi.blogTool1Desc",
    href: "/search",
    ctaKey: "staticUi.blogTool1Cta",
    icon: Briefcase,
    iconBoxClass:
      "border border-[var(--accent-primary)]/20 bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]",
  },
  {
    titleKey: "staticUi.blogTool2Title",
    descriptionKey: "staticUi.blogTool2Desc",
    href: "/companies",
    ctaKey: "staticUi.blogTool2Cta",
    icon: Building2,
    iconBoxClass:
      "border border-[#fed7aa] bg-[var(--accent-coral-soft)] text-[var(--accent-coral)]",
  },
  {
    titleKey: "staticUi.blogTool3Title",
    descriptionKey: "staticUi.blogTool3Desc",
    href: "/viec-lam-it/remote",
    ctaKey: "staticUi.blogTool3Cta",
    icon: Globe,
    iconBoxClass:
      "border border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[var(--accent-sky)]",
  },
];

export default async function BlogLandingPage() {
  const { t } = await getServerI18n();
  return (
    <PublicShellServer>
      <div className="mx-auto max-w-[960px] space-y-10 py-4">
        <header className="space-y-3">
          <Badge variant="sky">
            <BookOpen className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("staticUi.blogBadge")}</span>
          </Badge>

          <h1 className="font-display text-[30px] font-bold leading-[1.15] tracking-[-0.01em] text-[var(--text-primary)] sm:text-[38px]">
            {t("blog.title")}
          </h1>

          <p className="max-w-[68ch] text-base leading-relaxed text-[var(--text-secondary)]">
            {t("blog.subtitle")}
          </p>
        </header>

        <section aria-label={t("staticUi.blogArticlesAria")} className="grid gap-5 md:grid-cols-3">
          {BLOG_ARTICLES.map((article) => (
            <Card
              key={article.slug}
              className="flex flex-col justify-between shadow-[var(--shadow-crisp)] transition-[border-color,box-shadow] duration-150 hover:border-[var(--border-strong)] hover:shadow-[var(--shadow-raised)]"
            >
              <CardHeader className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge variant={article.badgeVariant}>{article.category}</Badge>
                  <span className="inline-flex items-center gap-1 text-xs tabular-nums text-[var(--text-muted)]">
                    <Clock className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    <span>{t("staticUi.blogReadingTime", { minutes: article.readingMinutes })}</span>
                  </span>
                </div>
                <CardTitle className="font-display text-lg leading-snug">
                  <Link
                    href={`/blog/${article.slug}`}
                    className="transition-colors hover:text-[var(--accent-primary)]"
                  >
                    {article.title}
                  </Link>
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col justify-between gap-4">
                <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                  {article.summary}
                </p>
                <div className="flex items-center justify-between border-t border-[var(--border-default)] pt-3 text-xs">
                  <span className="tabular-nums text-[var(--text-muted)]">
                    {t("staticUi.blogUpdatedAt", { date: article.updatedAt })}
                  </span>
                  <Link
                    href={`/blog/${article.slug}`}
                    className="inline-flex items-center gap-1 font-semibold text-[var(--accent-primary)] hover:underline"
                  >
                    <span>{t("staticUi.blogReadArticle")}</span>
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </Link>
                </div>
              </CardContent>
            </Card>
          ))}
        </section>

        <section className="border-t border-[var(--border-default)] pt-8">
          <h2 className="mb-4 font-display text-xl font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
            {t("blog.featuredTopicsTitle")}
          </h2>

          <div className="grid gap-4 sm:grid-cols-3">
            {QUICK_TOOLS.map(({ titleKey, descriptionKey, href, ctaKey, icon: Icon, iconBoxClass }) => (
              <Card
                key={href}
                className="flex flex-col justify-between shadow-[var(--shadow-crisp)] transition-[border-color,box-shadow] duration-150 hover:border-[var(--border-strong)] hover:shadow-[var(--shadow-raised)]"
              >
                <CardHeader>
                  <div
                    className={`mb-2 inline-flex h-9 w-9 items-center justify-center rounded-lg ${iconBoxClass}`}
                  >
                    <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </div>
                  <CardTitle className="text-base">{t(titleKey)}</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-1 flex-col justify-between gap-4">
                  <p className="text-sm text-[var(--text-secondary)]">{t(descriptionKey)}</p>
                  <Link
                    href={href}
                    className="inline-flex items-center gap-1 text-sm font-medium text-[var(--accent-primary)] hover:underline"
                  >
                    <span>{t(ctaKey)}</span>
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </Link>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      </div>
    </PublicShellServer>
  );
}
