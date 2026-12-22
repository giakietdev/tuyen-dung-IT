import type { Metadata } from "next";
import Link from "next/link";
import {
  Briefcase,
  Building2,
  MapPin,
  FileText,
  Clock,
  ChevronRight,
  Eye,
  Search,
} from "lucide-react";
import { CompanyLogo } from "@/components/companies/company-logo";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { ApplicationLifecycleState } from "@/db/schema";
import { listCandidateApplications } from "@/features/applications/queries";
import { requireSession } from "@/features/auth/guards";
import { formatVnDate, formatVnMonthDay, VN_TIME_ZONE } from "@/lib/datetime";
import { getServerI18n } from "@/lib/i18n-server";
import { formatCityLabel } from "@/lib/locations";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("applications.title"),
  };
}

const VN_TIME_HM_FORMATTER = new Intl.DateTimeFormat("vi-VN", {
  timeZone: VN_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function formatReadReceiptTimestamp(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return `${formatVnMonthDay(date, "")} ${VN_TIME_HM_FORMATTER.format(date)}`;
}

function getLifecycleVariant(
  state: ApplicationLifecycleState,
): "sky" | "success" | "warning" | "danger" | "secondary" {
  switch (state) {
    case "active":
      return "sky";
    case "hired":
      return "success";
    case "offer_declined":
      return "warning";
    case "rejected":
    case "withdrawn":
      return "danger";
    default:
      return "secondary";
  }
}

export default async function CandidateApplicationsPage() {
  const [{ locale, t }, session] = await Promise.all([getServerI18n(), requireSession()]);
  const applications = await listCandidateApplications(session.user.id);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-[-0.01em] text-[var(--text-primary)]">
            {t("applications.title")}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {t("applications.subtitle")}
          </p>
        </div>
        <Badge variant="outline" className="w-fit tabular-nums">
          {t("candidateUi.pages.applications.countBadge", { count: applications.length })}
        </Badge>
      </header>

      {applications.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <Briefcase className="h-9 w-9 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {t("applications.emptyTitle")}
            </h2>
            <p className="max-w-md text-sm text-[var(--text-secondary)]">
              {t("applications.emptyDescription")}
            </p>
            <Link
              href="/search"
              className={cn(buttonVariants({ variant: "default", size: "default" }), "mt-2 min-h-[40px]")}
            >
              <Search className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("candidateUi.pages.applications.exploreJobsCta")}</span>
            </Link>
          </CardContent>
        </Card>
      ) : (
        <div className="flex flex-col gap-3">
          {applications.map((app) => (
            <Card
              key={app.id}
              className="transition-colors duration-150 hover:border-[var(--border-strong)]"
            >
              <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 flex-1 items-start gap-3.5">
                  <CompanyLogo
                    name={app.organizationName}
                    slug={app.organizationSlug}
                    logoUrl={app.organizationLogoUrl}
                    size="sm"
                    decorative
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={getLifecycleVariant(app.lifecycleState)}>
                        {t(`applications.lifecycle.${app.lifecycleState}`)}
                      </Badge>
                      {app.currentStageName ? (
                        <Badge variant="outline">{app.currentStageName}</Badge>
                      ) : null}
                      <Badge variant="secondary" className="tabular-nums">
                        <FileText className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                        CV v{app.cvVersionNo}
                      </Badge>
                      {app.firstViewedAt !== null ? (
                        <Badge
                          variant="sky"
                          data-testid={`read-receipt-viewed-${app.id}`}
                          className="tabular-nums"
                        >
                          <Eye className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                          <span>
                            {t("applications.readReceiptViewedAt", {
                              time: formatReadReceiptTimestamp(app.firstViewedAt),
                            })}
                          </span>
                        </Badge>
                      ) : app.lifecycleState === "active" ? (
                        <Badge
                          variant="outline"
                          data-testid={`read-receipt-pending-${app.id}`}
                          className="text-[var(--text-muted)]"
                        >
                          <Clock className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                          <span>{t("applications.readReceiptPending")}</span>
                        </Badge>
                      ) : null}
                    </div>

                    <h2 className="mt-2 text-base font-semibold text-[var(--text-primary)]">
                      <Link
                        href={`/candidate/applications/${app.id}`}
                        className="transition-colors duration-150 hover:text-[var(--accent-primary)]"
                      >
                        {app.jobTitle}
                      </Link>
                    </h2>

                    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
                      <span className="inline-flex items-center gap-1 font-medium text-[var(--text-primary)]">
                        <Building2 className="h-3.5 w-3.5 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
                        <span>{app.organizationName}</span>
                      </span>
                      <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                        <MapPin className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        <span>
                          {formatCityLabel(app.jobCitySlug, locale)} ·{" "}
                          {t(`jobs.workingForms.${app.jobWorkingForm}`)}
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums text-[var(--text-muted)]">
                        <Clock className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        <span>
                          {t("candidateUi.pages.applications.submittedAt", {
                            date: formatVnDate(app.createdAt),
                          })}
                        </span>
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 flex-row items-center justify-between gap-3 border-t border-[var(--border-default)] pt-3 sm:flex-col sm:items-end sm:border-t-0 sm:pt-0">
                  <p className="text-sm font-semibold tabular-nums text-[var(--status-success-text)]">
                    {app.salarySummary}
                  </p>
                  <Link
                    href={`/candidate/applications/${app.id}`}
                    className={cn(buttonVariants({ variant: "outline", size: "sm" }), "min-h-[40px]")}
                  >
                    <span>{t("candidateUi.pages.applications.viewTimeline")}</span>
                    <ChevronRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </Link>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
