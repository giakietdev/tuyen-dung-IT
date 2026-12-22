import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  MessageSquareText,
  ShieldCheck,
  Users,
} from "lucide-react";
import {
  KpiActiveJobsSticker,
  KpiPendingJobsSticker,
  KpiPendingOrgsSticker,
  KpiVerifiedOrgsSticker,
  NavAdminConsoleCraftIcon,
  NavAuditLogsCraftIcon,
  NavJobModerationCraftIcon,
  NavOrgModerationCraftIcon,
  NavUsersCraftIcon,
} from "@/components/icons/craft-icons";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  formatAuditAction,
  formatAuditTargetType,
  formatShortUuid,
} from "@/features/admin/audit-formatters";
import { getAdminModerationSummary, listRecentAuditLogs } from "@/features/admin/queries";
import {
  ForbiddenError,
  requirePlatformAdmin,
  UnauthorizedError,
} from "@/features/auth/guards";
import { formatVnDateTime } from "@/lib/datetime";
import { getServerI18n } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: `${t("moderation.overviewTitle")} | ${t("nav.admin")}`,
    robots: {
      index: false,
      follow: false,
    },
  };
}

function extractAuditDetail(metadataJson: Record<string, unknown> | null): string {
  if (!metadataJson) {
    return "—";
  }
  const reason = typeof metadataJson.reason === "string" ? metadataJson.reason.trim() : "";
  if (reason.length > 0) {
    return reason;
  }
  const note = typeof metadataJson.note === "string" ? metadataJson.note.trim() : "";
  if (note.length > 0) {
    return note;
  }
  const domain = typeof metadataJson.domain === "string" ? metadataJson.domain.trim() : "";
  if (domain.length > 0) {
    return `@${domain}`;
  }
  return "—";
}

export default async function AdminDashboardPage() {
  const { t } = await getServerI18n();
  let session;
  try {
    session = await requirePlatformAdmin({ allowRedirect: true });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      redirect("/auth/sign-in?next=%2Fadmin");
    }
    if (error instanceof ForbiddenError) {
      return null;
    }
    throw error;
  }

  const [summary, recentLogs] = await Promise.all([
    getAdminModerationSummary(),
    listRecentAuditLogs(20),
  ]);

  const roleDisplayLabel =
    session.user.platformRole === "superadmin"
      ? t("adminUi.roleSuperAdmin")
      : t("adminUi.roleAdmin");

  const metrics = [
    {
      label: t("moderation.pendingOrgsCount"),
      href: "/admin/organizations?status=pending",
      value: summary.pendingOrgsCount,
      subtext: t("adminUi.totalOrgsSubtext", { count: summary.totalOrgsCount }),
      sticker: KpiPendingOrgsSticker,
      iconWellClass:
        summary.pendingOrgsCount > 0
          ? "border-[#fed7aa] bg-[var(--accent-coral-soft)]"
          : "border-[#bae6fd] bg-[var(--accent-sky-soft)]",
      hoverBorderClass:
        summary.pendingOrgsCount > 0 ? "hover:border-[#fdba74]" : "hover:border-[#7dd3fc]",
    },
    {
      label: t("moderation.pendingJobsCount"),
      href: "/admin/jobs?status=pending_moderation",
      value: summary.pendingJobsCount,
      subtext: t("adminUi.pausedJobsSubtext", { count: summary.pausedJobsCount }),
      sticker: KpiPendingJobsSticker,
      iconWellClass:
        summary.pendingJobsCount > 0
          ? "border-[#fde68a] bg-[#fffbeb]"
          : "border-[#bae6fd] bg-[var(--accent-sky-soft)]",
      hoverBorderClass:
        summary.pendingJobsCount > 0 ? "hover:border-[#fcd34d]" : "hover:border-[#7dd3fc]",
    },
    {
      label: t("adminUi.pendingReviewsKpi"),
      href: "/admin/reviews?status=pending_moderation",
      value: summary.pendingReviewsCount,
      subtext: t("adminUi.openReportsSubtext", { count: summary.openReportsCount }),
      sticker: MessageSquareText,
      iconWellClass:
        summary.pendingReviewsCount > 0
          ? "border-[#fed7aa] bg-[var(--accent-coral-soft)] text-[var(--accent-coral)]"
          : "border-[#bae6fd] bg-[var(--accent-sky-soft)] text-[var(--accent-sky)]",
      hoverBorderClass:
        summary.pendingReviewsCount > 0 ? "hover:border-[#fdba74]" : "hover:border-[#7dd3fc]",
    },
    {
      label: t("moderation.verifiedOrgsCount"),
      href: "/admin/organizations?status=verified",
      value: summary.verifiedOrgsCount,
      subtext: t("adminUi.suspendedOrgsSubtext", { count: summary.suspendedOrgsCount }),
      sticker: KpiVerifiedOrgsSticker,
      iconWellClass: "border-[#bae6fd] bg-[var(--accent-sky-soft)]",
      hoverBorderClass: "hover:border-[#7dd3fc]",
    },
    {
      label: t("moderation.activeJobsCount"),
      href: "/admin/jobs?status=published",
      value: summary.activeJobsCount,
      subtext: t("adminUi.totalJobsUsersSubtext", {
        jobs: summary.totalJobsCount,
        users: summary.totalUsersCount,
      }),
      sticker: KpiActiveJobsSticker,
      iconWellClass: "border-[#a7f3d0] bg-[var(--accent-primary-soft)]",
      hoverBorderClass: "hover:border-[#6ee7b7]",
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <section className="relative overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-crisp)] sm:p-6">
        <div
          aria-hidden="true"
          className="vn-daylight-mesh pointer-events-none absolute inset-0 opacity-75"
        />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <Badge variant="sky" className="gap-1.5">
                <NavAdminConsoleCraftIcon className="h-3.5 w-3.5" />
                <span>{roleDisplayLabel}</span>
              </Badge>
              <Badge variant="success" className="gap-1">
                <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("adminUi.twoFaBadgeShort")}</span>
              </Badge>
            </div>
            <h1 className="flex items-start gap-2 text-balance font-display text-2xl font-extrabold tracking-[-0.015em] text-[var(--text-primary)] sm:text-[26px]">
              {t("adminUi.dashboardTitle")}
            </h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              {t("adminUi.dashboardSessionPrefix")}{" "}
              <span className="font-medium text-[var(--text-primary)]">{roleDisplayLabel}</span> (
              {session.user.email}) · {t("adminUi.dashboardSessionSuffix")}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Link
              href="/admin/organizations?status=pending"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <NavOrgModerationCraftIcon className="h-4 w-4" />
              <span>{t("adminUi.navOrganizations")}</span>
              <span className="tabular-nums">({summary.pendingOrgsCount})</span>
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            </Link>
            <Link
              href="/admin/jobs?status=pending_moderation"
              className={buttonVariants({ variant: "default", size: "sm" })}
            >
              <NavJobModerationCraftIcon className="h-4 w-4" />
              <span>{t("adminUi.navJobs")}</span>
              <span className="tabular-nums">({summary.pendingJobsCount})</span>
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            </Link>
            <Link
              href="/admin/reviews?status=pending_moderation"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <MessageSquareText className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("adminUi.reviewReviewsAction")}</span>
              <span className="tabular-nums">({summary.pendingReviewsCount})</span>
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            </Link>
            <Link
              href="/admin/users"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <NavUsersCraftIcon className="h-4 w-4" />
              <span>{t("adminOps.navUsers")}</span>
              <span className="tabular-nums">({summary.totalUsersCount})</span>
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {metrics.map(({ label, href, value, subtext, sticker: Sticker, iconWellClass, hoverBorderClass }) => (
          <Link
            key={label}
            href={href}
            className="group block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] focus-visible:ring-offset-2"
          >
            <Card
              className={`h-full vn-spring-lift shadow-[var(--shadow-crisp)] transition-colors duration-150 ${hoverBorderClass}`}
            >
              <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
                <CardDescription className="text-xs font-semibold text-[var(--text-secondary)]">
                  {label}
                </CardDescription>
                <span
                  className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${iconWellClass}`}
                >
                  <Sticker className="h-8 w-8" />
                </span>
              </CardHeader>
              <CardContent className="flex flex-col gap-1">
                <p className="font-display text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                  {value}
                </p>
                <p className="text-xs text-[var(--text-muted)] tabular-nums">{subtext}</p>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>

      <Card className="shadow-[var(--shadow-crisp)]">
        <CardHeader className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="inline-flex items-center gap-2">
              <NavAuditLogsCraftIcon className="h-5 w-5" />
              <span>{t("adminUi.recentAuditLogsTitle")}</span>
            </CardTitle>
            <CardDescription>{t("adminUi.recentAuditLogsDesc")}</CardDescription>
          </div>
          <Badge variant="outline" className="text-xs tabular-nums">
            <Users className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("adminUi.recordsCount", { count: recentLogs.length })}</span>
          </Badge>
        </CardHeader>
        <CardContent>
          {recentLogs.length === 0 ? (
            <p className="py-8 text-center text-sm text-[var(--text-muted)]">
              {t("adminUi.emptyAuditLogs")}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-[var(--border-default)]">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-muted)]">
                    <th className="px-3.5 py-2.5">{t("adminUi.colTime")}</th>
                    <th className="px-3.5 py-2.5">{t("adminUi.colAction")}</th>
                    <th className="px-3.5 py-2.5">{t("adminUi.colTarget")}</th>
                    <th className="px-3.5 py-2.5">{t("adminUi.colActor")}</th>
                    <th className="px-3.5 py-2.5">{t("adminUi.colNoteReason")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-default)] bg-[var(--bg-surface)]">
                  {recentLogs.map((log) => {
                    const actionDisplay = formatAuditAction(log.action);
                    const targetLabel = formatAuditTargetType(log.targetType);
                    const shortId = formatShortUuid(log.targetId);

                    return (
                      <tr
                        key={log.id}
                        className="transition-colors duration-150 hover:bg-[var(--bg-subtle)]/50"
                      >
                        <td className="whitespace-nowrap px-3.5 py-2.5 text-xs text-[var(--text-secondary)] tabular-nums">
                          {formatVnDateTime(log.createdAt)}
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-2.5">
                          <Badge variant={actionDisplay.variant} className="text-[11px]">
                            {actionDisplay.label}
                          </Badge>
                        </td>
                        <td className="px-3.5 py-2.5 text-xs text-[var(--text-primary)]">
                          {log.organizationName ? (
                            <>
                              <div className="font-medium">{log.organizationName}</div>
                              {shortId ? (
                                <div
                                  title={log.targetId ?? undefined}
                                  className="text-[11px] text-[var(--text-muted)]"
                                >
                                  {targetLabel}{" "}
                                  <span className="font-mono">{shortId}</span>
                                </div>
                              ) : null}
                            </>
                          ) : (
                            <div
                              title={log.targetId ?? undefined}
                              className="font-medium text-[var(--text-primary)]"
                            >
                              {targetLabel}
                              {shortId ? (
                                <span className="ml-1.5 font-mono text-[11px] font-normal text-[var(--text-muted)]">
                                  {shortId}
                                </span>
                              ) : null}
                            </div>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
                          <div className="font-medium text-[var(--text-primary)]">
                            {log.actorName ?? t("adminUi.systemActor")}
                          </div>
                          {log.actorEmail ? (
                            <div className="font-mono text-[11px] text-[var(--text-muted)]">
                              {log.actorEmail}
                            </div>
                          ) : null}
                        </td>
                        <td className="max-w-[320px] truncate px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
                          {extractAuditDetail(log.metadataJson)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
