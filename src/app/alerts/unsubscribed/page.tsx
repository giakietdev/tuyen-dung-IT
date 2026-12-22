import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, AlertTriangle, Search, Bell } from "lucide-react";
import { PublicShellServer } from "@/components/jobs/public-shell-server";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { getServerI18n } from "@/lib/i18n-server";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("engagement.unsubscribedTitle"),
    robots: { index: false, follow: false },
  };
}

type UnsubscribedSearchParams = Promise<{ status?: string }>;

export default async function AlertsUnsubscribedPage({
  searchParams,
}: {
  searchParams: UnsubscribedSearchParams;
}) {
  const [{ t }, { status }] = await Promise.all([getServerI18n(), searchParams]);
  const isSuccess = status === "ok";

  return (
    <PublicShellServer>
      <div className="mx-auto max-w-lg py-10">
        <Card>
          <CardContent className="flex flex-col items-center gap-4 p-8 text-center">
            {isSuccess ? (
              <>
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--status-success-soft)] text-[var(--status-success)]">
                  <CheckCircle2 className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
                </div>
                <h1 className="text-xl font-bold tracking-[-0.01em] text-[var(--text-primary)]">
                  {t("engagement.unsubscribedTitle")}
                </h1>
                <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                  {t("engagement.unsubscribedDescription")}
                </p>
              </>
            ) : (
              <>
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--status-warning-soft)] text-[var(--status-warning)]">
                  <AlertTriangle className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
                </div>
                <h1 className="text-xl font-bold tracking-[-0.01em] text-[var(--text-primary)]">
                  {t("staticUi.unsubInvalidTitle")}
                </h1>
                <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                  {t("staticUi.unsubInvalidDesc")}
                </p>
              </>
            )}

            <div className="mt-2 flex flex-wrap items-center justify-center gap-2.5">
              <Link
                href="/search"
                className={cn(buttonVariants({ variant: "default", size: "default" }), "min-h-[40px]")}
              >
                <Search className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("staticUi.unsubFindJobs")}</span>
              </Link>
              <Link
                href="/candidate/alerts"
                className={cn(buttonVariants({ variant: "outline", size: "default" }), "min-h-[40px]")}
              >
                <Bell className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("staticUi.unsubManageAlerts")}</span>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </PublicShellServer>
  );
}
