import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ShieldCheck,
  MapPin,
  Briefcase,
  ChevronRight,
  AlertTriangle,
  CheckCircle2,
  Eye,
  HelpCircle,
  Info,
} from "lucide-react";
import { CompanyLogo } from "@/components/companies/company-logo";
import { PublicShellServer } from "@/components/jobs/public-shell-server";
import { JobCard } from "@/components/jobs/job-card";
import { JobDetailSidebar } from "@/components/jobs/job-detail-sidebar";
import { JobViewTracker } from "@/components/jobs/job-view-tracker";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getJobApplyContext } from "@/features/applications/queries";
import { getSavedJobIds } from "@/features/candidate/engagement/queries";
import { getPublicJobBySlug, getRelatedActiveJobs } from "@/features/jobs/queries";
import { buildJobPostingJsonLd, serializeJsonLdSafe } from "@/features/seo/json-ld";
import { auth } from "@/lib/auth";
import { getSkillCategoryTone } from "@/lib/brand-color";
import { APP_URL_DEFAULT, PUBLIC_JOB_VIEWS_MIN_DISPLAY } from "@/lib/constants";
import { getPortfolioDemoBadgeLabel, isPortfolioDemoOrg } from "@/lib/demo-showcase";
import { formatCityLabel } from "@/lib/locations";
import { sanitizeRichHtml, stripHtmlToPlainText } from "@/lib/sanitize-html";
import { getServerI18n } from "@/lib/i18n-server";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const maxDuration = 45;

type JobDetailParams = Promise<{ slug: string }>;

export async function generateMetadata({
  params,
}: {
  params: JobDetailParams;
}): Promise<Metadata> {
  const [{ locale, t }, { slug }] = await Promise.all([getServerI18n(), params]);
  const job = await getPublicJobBySlug(slug);

  if (!job) {
    return {
      title: t("publicUi.jobNotFoundTitle"),
      robots: { index: false, follow: false },
    };
  }

  const plainExcerpt = stripHtmlToPlainText(job.descriptionHtml).slice(0, 155);
  const cityLabel = formatCityLabel(job.citySlug, locale);

  return {
    title: `${job.title} — ${job.organization.name}`,
    description:
      plainExcerpt ||
      t("publicUi.jobFallbackDesc", {
        title: job.title,
        company: job.organization.name,
        city: cityLabel,
      }),
    alternates: {
      canonical: `${APP_URL_DEFAULT}/jobs/${job.slug}`,
    },
    robots:
      job.isAcceptingApplications && !isPortfolioDemoOrg(job.organization.slug)
        ? { index: true, follow: true }
        : { index: false, follow: false },
  };
}

function normalizeLocationToken(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u0110\u0111]/g, "d")
    .replace(/^tp\.?\s*/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function formatJobLocationLine(cityLabel: string, address: string | null): string {
  const trimmedAddress = address?.trim() ?? "";
  if (!trimmedAddress) {
    return cityLabel;
  }
  const normalizedCity = normalizeLocationToken(cityLabel);
  const normalizedAddress = normalizeLocationToken(trimmedAddress);
  if (normalizedCity.length > 0 && normalizedAddress.includes(normalizedCity)) {
    return trimmedAddress;
  }
  return `${cityLabel} · ${trimmedAddress}`;
}

async function getOptionalAuthUser(): Promise<{ id: string; email: string } | null> {
  try {
    const result = await auth.api.getSession({ headers: await headers() });
    if (!result?.user) {
      return null;
    }
    return { id: result.user.id, email: result.user.email };
  } catch {
    return null;
  }
}

export default async function JobDetailPage({
  params,
}: {
  params: JobDetailParams;
}) {
  const [{ locale, t }, { slug }] = await Promise.all([getServerI18n(), params]);
  const [job, sessionUser] = await Promise.all([
    getPublicJobBySlug(slug),
    getOptionalAuthUser(),
  ]);

  if (!job) {
    notFound();
  }

  const [relatedJobs, applyContext] = await Promise.all([
    getRelatedActiveJobs({
      jobId: job.id,
      citySlug: job.citySlug,
      skillIds: job.skills.map((s) => s.id),
      limit: 4,
    }),
    sessionUser ? getJobApplyContext(sessionUser.id, job.id) : Promise.resolve(null),
  ]);

  const savedJobIdList = sessionUser
    ? await getSavedJobIds(sessionUser.id, [job.id, ...relatedJobs.map((r) => r.id)])
    : [];
  const savedJobIds = new Set(savedJobIdList);

  const mustHaveSkills = job.skills.filter((s) => s.requirementType === "must_have");
  const niceToHaveSkills = job.skills.filter((s) => s.requirementType === "nice_to_have");
  const sanitizedDescription = sanitizeRichHtml(job.descriptionHtml);
  const cityLabel = formatCityLabel(job.citySlug, locale);
  const workingFormLabel = t(`jobs.workingForms.${job.workingForm}`);
  const levelLabel = t(`jobs.levels.${job.level}`);

  const isDemoJob = isPortfolioDemoOrg(job.organization.slug);
  const jsonLdScript =
    job.isAcceptingApplications && !isDemoJob
      ? serializeJsonLdSafe(buildJobPostingJsonLd(job))
      : null;

  return (
    <PublicShellServer>
      {job.status === "published" ? <JobViewTracker slug={job.slug} /> : null}
      {jsonLdScript ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLdScript }}
        />
      ) : null}

      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="mb-5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)]">
        <Link href="/" className="hover:text-[var(--accent-primary)]">
          {t("seo.breadcrumbHome")}
        </Link>
        <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        <Link href="/search" className="hover:text-[var(--accent-primary)]">
          {t("seo.breadcrumbJobs")}
        </Link>
        <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        <span className="truncate font-medium text-[var(--text-primary)]">{job.title}</span>
      </nav>

      {/* Portfolio Demo Disclaimer */}
      {isDemoJob ? (
        <div
          role="note"
          className="mb-5 flex items-start gap-2.5 rounded-xl border border-[#bae6fd] bg-[var(--accent-sky-soft)]/70 px-4 py-3 text-sm text-[var(--accent-sky-text)]"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <p className="leading-relaxed">
            <strong>{getPortfolioDemoBadgeLabel(locale)}:</strong>{" "}
            {t("publicUi.jobDemoNotice", { company: job.organization.name })}
          </p>
        </div>
      ) : null}

      {/* Graceful Closed / Paused Banner */}
      {!job.isAcceptingApplications ? (
        <div
          role="status"
          className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] p-4 text-sm text-[var(--status-warning-text)]"
        >
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <div>
              <p className="font-semibold">{t("jobs.closedNotice")}</p>
              <p className="text-xs opacity-90">
                {t("publicUi.jobClosedDetail", { status: t(`jobs.statuses.${job.status}`) })}
              </p>
            </div>
          </div>
          <Link
            href="/search"
            className="text-xs font-semibold underline underline-offset-4 hover:opacity-80"
          >
            {t("publicUi.browseOpenJobs")}
          </Link>
        </div>
      ) : null}

      {/* 2-Column 8/4 Layout */}
      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left Column (8/12) */}
        <div className="flex flex-col gap-6 lg:col-span-8">
          {/* Job Header Card */}
          <Card className="shadow-[var(--shadow-crisp)]">
            <CardContent className="p-6">
              <div className="flex items-start gap-4">
                <Link
                  href={`/companies/${job.organization.slug}`}
                  className="shrink-0"
                >
                  <CompanyLogo
                    name={job.organization.name}
                    slug={job.organization.slug}
                    logoUrl={job.organization.logoUrl}
                    size="lg"
                  />
                </Link>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="font-display text-2xl font-bold leading-snug tracking-[-0.01em] text-[var(--text-primary)] sm:text-[30px]">
                      {job.title}
                    </h1>
                    {job.organization.hasVerifiedDomain ? (
                      <Badge variant="sky">
                        <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        Verified Domain
                      </Badge>
                    ) : null}
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-[var(--text-secondary)]">
                    <Link
                      href={`/companies/${job.organization.slug}`}
                      className="font-semibold text-[var(--text-primary)] hover:text-[var(--accent-primary)]"
                    >
                      {job.organization.name}
                    </Link>

                    <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                      <MapPin className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <span>{formatJobLocationLine(cityLabel, job.address)}</span>
                    </span>

                    <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                      <Briefcase className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <span>
                        {workingFormLabel} · {levelLabel}
                      </span>
                    </span>

                    {job.viewsCount >= PUBLIC_JOB_VIEWS_MIN_DISPLAY ? (
                      <span
                        className="inline-flex items-center gap-1 rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs font-medium tabular-nums text-[var(--text-secondary)]"
                        aria-label={t("jobAnalytics.publicViewsAria", { count: job.viewsCount })}
                      >
                        <Eye className="h-3.5 w-3.5 shrink-0 text-[var(--accent-sky)]" strokeWidth={1.75} aria-hidden="true" />
                        <span>{t("jobAnalytics.publicViewsPill", { count: job.viewsCount })}</span>
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>

              {/* Skills Breakdown */}
              {(mustHaveSkills.length > 0 || niceToHaveSkills.length > 0) ? (
                <div className="mt-5 flex flex-col gap-3 border-t border-[var(--border-default)] pt-5">
                  {mustHaveSkills.length > 0 ? (
                    <div>
                      <p className="mb-2 text-xs font-semibold text-[var(--text-muted)]">
                        {t("jobs.mustHaveSkills")}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {mustHaveSkills.map((skill) => {
                          const tone = getSkillCategoryTone(skill.category, skill.name);
                          return (
                            <Link
                              key={skill.id}
                              href={`/viec-lam-it/${skill.canonicalSlug}`}
                              className={cn(
                                "inline-flex items-center gap-1.5 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] shadow-[0_1px_2px_rgba(9,9,11,0.03)] transition-colors duration-150",
                                tone.hoverLight,
                              )}
                            >
                              <span className={cn("h-1.5 w-1.5 rounded-full", tone.dotLight)} aria-hidden="true" />
                              {skill.name}
                            </Link>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}

                  {niceToHaveSkills.length > 0 ? (
                    <div>
                      <p className="mb-2 text-xs font-semibold text-[var(--text-muted)]">
                        {t("jobs.niceToHaveSkills")}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {niceToHaveSkills.map((skill) => {
                          const tone = getSkillCategoryTone(skill.category, skill.name);
                          return (
                            <Link
                              key={skill.id}
                              href={`/viec-lam-it/${skill.canonicalSlug}`}
                              className={cn(
                                "inline-flex items-center gap-1.5 rounded-md bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--border-default)]",
                                tone.hoverLight,
                              )}
                            >
                              <span className={cn("h-1.5 w-1.5 rounded-full opacity-75", tone.dotLight)} aria-hidden="true" />
                              {skill.name}
                            </Link>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </CardContent>
          </Card>

          {/* Editorial JD Content (max-w-[68ch]) */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{t("jobs.descriptionTitle")}</CardTitle>
            </CardHeader>
            <CardContent>
              <div
                className="max-w-[68ch] space-y-3 text-[15px] leading-[1.65] text-[var(--text-secondary)] [&_a]:text-[var(--accent-primary)] [&_a]:underline [&_h2]:mt-5 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-[var(--text-primary)] [&_h3]:mt-4 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:text-[var(--text-primary)] [&_li]:ml-5 [&_ol]:list-decimal [&_strong]:font-semibold [&_strong]:text-[var(--text-primary)] [&_ul]:list-disc"
                dangerouslySetInnerHTML={{ __html: sanitizedDescription }}
              />
            </CardContent>
          </Card>

          {/* Benefits */}
          {job.benefits.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">{t("jobs.benefitsTitle")}</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="grid gap-2.5 sm:grid-cols-2">
                  {job.benefits.map((benefit, index) => (
                    <li
                      key={`${benefit}-${index}`}
                      className="flex items-start gap-2 text-sm text-[var(--text-secondary)]"
                    >
                      <CheckCircle2
                        className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-success)]"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>{benefit}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}

          {/* Screening Questions Preview */}
          {job.screeningQuestions.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <HelpCircle className="h-5 w-5 text-[var(--accent-sky)]" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("jobs.screeningPreviewTitle")}</span>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ol className="flex flex-col gap-3">
                  {job.screeningQuestions.map((question, idx) => (
                    <li
                      key={question.id}
                      className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3.5 text-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-medium text-[var(--text-primary)]">
                          <span className="mr-1.5 font-mono text-xs text-[var(--text-muted)]">
                            {idx + 1}.
                          </span>
                          {question.questionText}
                        </p>
                        {question.isRequired ? (
                          <Badge variant="outline">{t("publicUi.requiredBadge")}</Badge>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ol>
              </CardContent>
            </Card>
          ) : null}
        </div>

        {/* Right Column (4/12): Sticky Sidebar */}
        <div className="lg:col-span-4">
          <JobDetailSidebar
            job={job}
            isSignedIn={Boolean(sessionUser)}
            userEmail={sessionUser?.email ?? null}
            applyContext={applyContext}
            isSaved={savedJobIds.has(job.id)}
          />
        </div>
      </div>

      {/* Related Active Jobs */}
      {relatedJobs.length > 0 ? (
        <section aria-label={t("jobs.relatedJobs")} className="mt-12">
          <h2 className="mb-4 font-display text-2xl font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
            {t("jobs.relatedJobs")}
          </h2>
          <div className="flex flex-col gap-3">
            {relatedJobs.map((related) => (
              <JobCard
                key={related.id}
                job={related}
                showSaveButton
                isSignedIn={Boolean(sessionUser)}
                isSaved={savedJobIds.has(related.id)}
                returnPath={`/jobs/${job.slug}`}
              />
            ))}
          </div>
        </section>
      ) : null}
    </PublicShellServer>
  );
}
