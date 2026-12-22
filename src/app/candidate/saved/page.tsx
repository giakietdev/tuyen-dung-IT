import type { Metadata } from "next";
import Link from "next/link";
import { Bookmark, Bell, Building2, Search, AlertTriangle } from "lucide-react";
import { JobCard } from "@/components/jobs/job-card";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { requireSession } from "@/features/auth/guards";
import { listSavedJobs } from "@/features/candidate/engagement/queries";
import { getServerI18n } from "@/lib/i18n-server";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("engagement.savedTitle"),
  };
}

export default async function CandidateSavedJobsPage() {
  const [{ t }, session] = await Promise.all([getServerI18n(), requireSession()]);
  const savedItems = await listSavedJobs(session.user.id);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-default)] pb-3">
        <Link
          href="/candidate/saved"
          aria-current="page"
          className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "min-h-[40px] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]")}
        >
          <Bookmark className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          <span>{t("engagement.savedTitle")}</span>
        </Link>
        <Link
          href="/candidate/following"
          className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "min-h-[40px]")}
        >
          <Building2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          <span>{t("engagement.followingTitle")}</span>
        </Link>
        <Link
          href="/candidate/alerts"
          className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "min-h-[40px]")}
        >
          <Bell className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          <span>{t("engagement.alertsTitle")}</span>
        </Link>
      </div>

      <header className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-[-0.01em] text-[var(--text-primary)]">
            {t("engagement.savedTitle")}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {t("candidateUi.pages.saved.subtitle")}
          </p>
        </div>
        <Badge variant="outline" className="tabular-nums">
          {t("candidateUi.pages.saved.countBadge", { count: savedItems.length })}
        </Badge>
      </header>

      {savedItems.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <Bookmark className="h-9 w-9 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {t("engagement.savedEmpty")}
            </h2>
            <Link
              href="/search"
              className={cn(buttonVariants({ variant: "default", size: "default" }), "mt-2 min-h-[40px]")}
            >
              <Search className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("candidateUi.pages.saved.findJobsCta")}</span>
            </Link>
          </CardContent>
        </Card>
      ) : (
        <div className="flex flex-col gap-3">
          {savedItems.map((item) => (
            <div key={item.job.id} className="flex flex-col gap-1.5">
              {!item.isAcceptingApplications ? (
                <div className="inline-flex w-fit items-center gap-1.5 rounded-md bg-[var(--status-warning-soft)] px-2.5 py-1 text-xs font-medium text-[var(--status-warning-text)]">
                  <AlertTriangle className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("jobs.closedNotice")}</span>
                </div>
              ) : null}
              <JobCard
                job={item.job}
                showSaveButton
                isSignedIn
                isSaved
                returnPath="/candidate/saved"
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
