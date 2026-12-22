import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, ChevronRight, Clock, Lightbulb } from "lucide-react";
import { PublicShellServer } from "@/components/jobs/public-shell-server";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BLOG_ARTICLES, getBlogArticleBySlug } from "@/features/blog/articles";
import { APP_URL_DEFAULT } from "@/lib/constants";
import { getServerI18n } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

type BlogArticleParams = Promise<{ slug: string }>;

export async function generateMetadata({
  params,
}: {
  params: BlogArticleParams;
}): Promise<Metadata> {
  const [{ locale, t }, { slug }] = await Promise.all([getServerI18n(), params]);
  const article = getBlogArticleBySlug(slug);

  if (!article) {
    return {
      title: t("staticUi.blogNotFoundTitle"),
      robots: { index: false, follow: false },
    };
  }

  return {
    title: article.title,
    description: article.summary,
    alternates: {
      canonical: `${APP_URL_DEFAULT}/blog/${article.slug}`,
    },
    openGraph: {
      title: article.title,
      description: article.summary,
      url: `${APP_URL_DEFAULT}/blog/${article.slug}`,
      siteName: "VN.ITJobs",
      type: "article",
      locale: locale === "en" ? "en_US" : "vi_VN",
    },
  };
}

export default async function BlogArticleDetailPage({
  params,
}: {
  params: BlogArticleParams;
}) {
  const [{ t }, { slug }] = await Promise.all([getServerI18n(), params]);
  const article = getBlogArticleBySlug(slug);

  if (!article) {
    notFound();
  }

  const relatedArticles = BLOG_ARTICLES.filter((item) => item.slug !== article.slug);

  return (
    <PublicShellServer>
      <div className="mx-auto max-w-[820px] space-y-8 py-4">
        <nav
          aria-label="Breadcrumb"
          className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)]"
        >
          <Link href="/" className="hover:text-[var(--accent-primary)]">
            {t("common.home")}
          </Link>
          <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          <Link href="/blog" className="hover:text-[var(--accent-primary)]">
            {t("staticUi.blogBreadcrumbBlog")}
          </Link>
          <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          <span className="truncate font-medium text-[var(--text-primary)]">{article.category}</span>
        </nav>

        <article className="space-y-6">
          <header className="space-y-3">
            <div className="flex flex-wrap items-center gap-2.5 text-xs text-[var(--text-muted)]">
              <Badge variant={article.badgeVariant}>{article.category}</Badge>
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Clock className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("staticUi.blogReadingTime", { minutes: article.readingMinutes })}</span>
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {t("staticUi.blogUpdatedAt", { date: article.updatedAt })}
              </span>
            </div>

            <h1 className="font-display text-[28px] font-bold leading-[1.18] tracking-[-0.015em] text-[var(--text-primary)] sm:text-[36px]">
              {article.title}
            </h1>

            <p className="max-w-[68ch] text-base leading-relaxed text-[var(--text-secondary)]">
              {article.summary}
            </p>
          </header>

          <div className="flex items-start gap-3 rounded-xl border border-[#bae6fd] bg-[var(--accent-sky-soft)]/50 p-4 text-sm leading-relaxed text-[var(--text-primary)]">
            <Lightbulb
              className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent-sky)]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <div>
              <p className="font-semibold text-[var(--accent-sky-text)]">
                {t("staticUi.blogKeyTakeaway")}
              </p>
              <p className="mt-1 text-[var(--text-secondary)]">{article.keyTakeaway}</p>
            </div>
          </div>

          <div className="space-y-6 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-crisp)]">
            {article.sections.map((section) => (
              <section key={section.heading} className="space-y-3">
                <h2 className="font-display text-xl font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                  {section.heading}
                </h2>
                {section.paragraphs.map((paragraph) => (
                  <p
                    key={paragraph}
                    className="max-w-[68ch] text-[15px] leading-relaxed text-[var(--text-secondary)]"
                  >
                    {paragraph}
                  </p>
                ))}
                {section.bullets && section.bullets.length > 0 ? (
                  <ul className="list-disc space-y-2 pl-5 text-[15px] leading-relaxed text-[var(--text-secondary)]">
                    {section.bullets.map((bullet) => (
                      <li key={bullet}>{bullet}</li>
                    ))}
                  </ul>
                ) : null}
              </section>
            ))}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-default)] pt-5">
              <Link
                href="/blog"
                className={buttonVariants({ variant: "ghost", size: "default" })}
              >
                <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("staticUi.blogAllGuides")}</span>
              </Link>
              <Link
                href={article.ctaHref}
                className={buttonVariants({ variant: "default", size: "default" })}
              >
                <span>{article.ctaLabel}</span>
                <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </Link>
            </div>
          </div>
        </article>

        <section className="space-y-4 border-t border-[var(--border-default)] pt-8">
          <h2 className="font-display text-lg font-semibold text-[var(--text-primary)]">
            {t("staticUi.blogRelatedArticles")}
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {relatedArticles.map((related) => (
              <Card key={related.slug} className="shadow-[var(--shadow-crisp)]">
                <CardHeader className="pb-2">
                  <Badge variant={related.badgeVariant} className="w-fit">
                    {related.category}
                  </Badge>
                  <CardTitle className="mt-2 text-base leading-snug">
                    <Link
                      href={`/blog/${related.slug}`}
                      className="transition-colors hover:text-[var(--accent-primary)]"
                    >
                      {related.title}
                    </Link>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                    {related.summary}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      </div>
    </PublicShellServer>
  );
}
