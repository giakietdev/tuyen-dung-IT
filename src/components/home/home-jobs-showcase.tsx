"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useT } from "@/components/i18n/locale-provider";
import { JobCard } from "@/components/jobs/job-card";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import type { PublicJobCardItem } from "@/features/jobs/queries";
import { cn } from "@/lib/utils";

type JobsTabId = "newest" | "salary" | "remote";

export interface HomeJobsShowcaseProps {
  newestJobs: PublicJobCardItem[];
  salaryJobs: PublicJobCardItem[];
  remoteJobs: PublicJobCardItem[];
  hasShowcaseData: boolean;
}

/**
 * Interactive 3-tab job showcase placed immediately below Hero/Telemetry so
 * candidates can browse newest, highest-paying, and Remote IT jobs with zero
 * additional network latency.
 */
export function HomeJobsShowcase({
  newestJobs,
  salaryJobs,
  remoteJobs,
  hasShowcaseData,
}: HomeJobsShowcaseProps) {
  const t = useT();
  const [activeTab, setActiveTab] = React.useState<JobsTabId>("newest");

  const tabs: ReadonlyArray<{
    id: JobsTabId;
    label: string;
    jobs: PublicJobCardItem[];
    viewAllHref: string;
    count?: number;
  }> = [
    {
      id: "newest",
      label: t("homeUi.jobsTabNewest"),
      jobs: newestJobs,
      viewAllHref: "/search",
    },
    {
      id: "salary",
      label: t("homeUi.jobsTabSalary"),
      jobs: salaryJobs,
      viewAllHref: "/search?sort=salary_desc",
    },
    {
      id: "remote",
      label: t("homeUi.jobsTabRemote"),
      jobs: remoteJobs,
      viewAllHref: "/viec-lam-it/remote",
      count: remoteJobs.length > 0 ? remoteJobs.length : undefined,
    },
  ];

  const currentTab = tabs.find((tab) => tab.id === activeTab) ?? tabs[0]!;

  return (
    <section aria-label={t("homeUi.featuredJobsAria")} className="vn-reveal">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-[60ch]">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-display text-[26px] font-bold leading-[1.25] tracking-[-0.012em] text-[var(--text-primary)] sm:text-[31px]">
              {t("homeUi.featuredJobsTitle")}
            </h2>
            {hasShowcaseData ? (
              <Badge variant="sky" title={t("homeUi.betaShowcaseTitle")}>
                {t("homeUi.betaShowcaseBadge")}
              </Badge>
            ) : null}
          </div>
          <p className="mt-2 text-[15px] leading-relaxed text-[var(--text-secondary)]">
            {t("homeUi.featuredJobsDesc")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            role="tablist"
            aria-label={t("homeUi.featuredJobsAria")}
            className="inline-flex items-center gap-1.5"
          >
            {tabs.map((tab) => {
              const selected = tab.id === currentTab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  id={`home-jobs-tab-${tab.id}`}
                  aria-selected={selected}
                  aria-controls={`home-jobs-panel-${tab.id}`}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "vn-tactile-key inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold",
                    selected
                      ? "border-[#059669] bg-[#ecfdf5] text-[#065f46] [--vn-key-lip:#059669]"
                      : "border-[var(--border-strong)] bg-white text-[var(--text-secondary)] [--vn-key-lip:rgba(9,9,11,0.12)] hover:border-[#6ee7b7] hover:text-[var(--text-primary)]",
                  )}
                >
                  <span>{tab.label}</span>
                  {tab.count !== undefined ? (
                    <span
                      className={cn(
                        "rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums leading-none",
                        selected
                          ? "bg-[#059669] text-white"
                          : "bg-[var(--bg-subtle)] text-[var(--text-muted)]",
                      )}
                    >
                      {tab.count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          <Link
            href={currentTab.viewAllHref}
            prefetch={false}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <span>{t("homeUi.viewAll")}</span>
            <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </Link>
        </div>
      </div>

      <div
        key={currentTab.id}
        role="tabpanel"
        id={`home-jobs-panel-${currentTab.id}`}
        aria-labelledby={`home-jobs-tab-${currentTab.id}`}
        className="vn-panel-in"
      >
        {currentTab.jobs.length > 0 ? (
          <div className="grid gap-4 md:grid-cols-2">
            {currentTab.jobs.map((job) => (
              <JobCard key={job.id} job={job} layout="grid" />
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-6 sm:flex-row sm:items-center">
            <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
              {t("homeUi.jobsEmptyRemote")}
            </p>
            <Link
              href="/search"
              prefetch={false}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <span>{t("homeUi.viewAll")}</span>
              <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}
