import type { Metadata } from "next";
import Link from "next/link";
import { and, count, eq, gte, isNull, lt } from "drizzle-orm";
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  Plus,
  ShieldAlert,
  UserPlus,
  Users,
} from "lucide-react";
import { CompanyLogo } from "@/components/companies/company-logo";
import {
  KpiActiveJobsSticker,
  KpiPublishVelocitySticker,
  KpiTalentRadarSticker,
  NavOverviewCraftIcon,
  VerifiedSealIcon,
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
import { db } from "@/db";
import {
  jobs,
  organizations,
  talentInvites,
  type OrgVerificationStatus,
} from "@/db/schema";
import { ForbiddenError, requireOrgMember } from "@/features/auth/guards";
import {
  WORKSPACE_ROLE_BADGE_VARIANTS,
  WORKSPACE_ROLE_LABEL_KEYS,
} from "@/features/workspace/role-meta";
import {
  DAILY_TALENT_INVITE_CAP,
  FREE_ACTIVE_JOB_LIMIT,
  FREE_MONTHLY_PUBLISH_CAP,
} from "@/lib/constants";
import { getVnStartOfDay } from "@/lib/datetime";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: t("workspace.overview"),
};

interface WorkspaceOverviewPageProps {
  params: Promise<{ orgSlug: string }>;
}

function renderVerificationBadge(
  status: OrgVerificationStatus,
  verifiedEmailDomains: readonly string[],
) {
  if (status === "verified" && verifiedEmailDomains.length > 0) {
    return (
      <Badge variant="sky" className="gap-1">
        <VerifiedSealIcon className="h-3.5 w-3.5" />
        <span>Verified Domain</span>
      </Badge>
    );
  }
  if (status === "verified") {
    return (
      <Badge variant="success" className="gap-1">
        <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        <span>Doanh nghiệp đã xác minh</span>
      </Badge>
    );
  }
  if (status === "pending") {
    return (
      <Badge variant="warning" className="gap-1">
        <Clock className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        <span>Chờ xác minh doanh nghiệp</span>
      </Badge>
    );
  }
  if (status === "rejected" || status === "suspended") {
    return (
      <Badge variant="danger" className="gap-1">
        <ShieldAlert className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        <span>{status === "suspended" ? "Tạm khóa" : "Xác minh bị từ chối"}</span>
      </Badge>
    );
  }
  return <Badge variant="outline">Chưa xác minh doanh nghiệp</Badge>;
}

export default async function WorkspaceOverviewPage({ params }: WorkspaceOverviewPageProps) {
  const { orgSlug } = await params;
  let ctx;
  try {
    ctx = await requireOrgMember(orgSlug);
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return null;
    }
    throw error;
  }

  const now = new Date();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const startOfToday = getVnStartOfDay(now);

  const [[orgDetails], [activeJobsAgg], [monthlyPublishedAgg], [dailyInvitesAgg]] =
    await Promise.all([
      db
        .select({
          logoUrl: organizations.logoUrl,
          freeActiveJobLimit: organizations.freeActiveJobLimit,
          freeMonthlyPublishCap: organizations.freeMonthlyPublishCap,
          dailyTalentInviteCap: organizations.dailyTalentInviteCap,
          verifiedEmailDomains: organizations.verifiedEmailDomains,
        })
        .from(organizations)
        .where(eq(organizations.id, ctx.organization.id))
        .limit(1),
      db
        .select({ total: count() })
        .from(jobs)
        .where(
          and(
            eq(jobs.organizationId, ctx.organization.id),
            eq(jobs.status, "published"),
            isNull(jobs.deletedAt),
            lt(jobs.hiredCount, jobs.headcount),
          ),
        ),
      db
        .select({ total: count() })
        .from(jobs)
        .where(
          and(
            eq(jobs.organizationId, ctx.organization.id),
            gte(jobs.firstPublishedAt, thirtyDaysAgo),
          ),
        ),
      db
        .select({ total: count() })
        .from(talentInvites)
        .where(
          and(
            eq(talentInvites.organizationId, ctx.organization.id),
            gte(talentInvites.createdAt, startOfToday),
          ),
        ),
    ]);

  const activeJobLimit = orgDetails?.freeActiveJobLimit ?? FREE_ACTIVE_JOB_LIMIT;
  const monthlyPublishCap = orgDetails?.freeMonthlyPublishCap ?? FREE_MONTHLY_PUBLISH_CAP;
  const dailyInviteCap = orgDetails?.dailyTalentInviteCap ?? DAILY_TALENT_INVITE_CAP;

  const activeJobsCount = activeJobsAgg?.total ?? 0;
  const monthlyPublishedCount = monthlyPublishedAgg?.total ?? 0;
  const dailyInvitesCount = dailyInvitesAgg?.total ?? 0;
  const verifiedDomains = orgDetails?.verifiedEmailDomains ?? [];

  const isHiringManager = ctx.member.role === "hiring_manager";
  const canManageTeam = ctx.member.role === "owner" || ctx.member.role === "company_admin";
  const basePath = `/workspace/${ctx.organization.slug}`;

  const quotaMeters = [
    {
      href: `${basePath}/jobs`,
      label: "Tin tuyển dụng đang mở",
      used: activeJobsCount,
      limit: activeJobLimit,
      unitText: `${activeJobsCount}/${activeJobLimit} tin đang mở`,
      sticker: KpiActiveJobsSticker,
      iconWellClass: "border-[#a7f3d0] bg-[var(--accent-primary-soft)]",
      barColor: "bg-[var(--accent-primary)]",
      hoverBorderClass: "hover:border-[#6ee7b7]",
    },
    {
      href: `${basePath}/jobs`,
      label: "Lượt đăng mới trong 30 ngày",
      used: monthlyPublishedCount,
      limit: monthlyPublishCap,
      unitText: `${monthlyPublishedCount}/${monthlyPublishCap} lượt đăng / 30 ngày`,
      sticker: KpiPublishVelocitySticker,
      iconWellClass: "border-[#fed7aa] bg-[var(--accent-coral-soft)]",
      barColor: "bg-[var(--accent-coral)]",
      hoverBorderClass: "hover:border-[#fdba74]",
    },
    ...(!isHiringManager
      ? [
          {
            href: `${basePath}/talent`,
            label: "Lời mời Talent Pool hôm nay",
            used: dailyInvitesCount,
            limit: dailyInviteCap,
            unitText: `${dailyInvitesCount}/${dailyInviteCap} lời mời Talent Pool / ngày`,
            sticker: KpiTalentRadarSticker,
            iconWellClass: "border-[#bae6fd] bg-[var(--accent-sky-soft)]",
            barColor: "bg-[var(--accent-sky)]",
            hoverBorderClass: "hover:border-[#7dd3fc]",
          },
        ]
      : []),
  ];

  return (
    <div className="flex flex-col gap-6">
      <section className="relative overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-crisp)] sm:p-6">
        <div
          aria-hidden="true"
          className="vn-daylight-mesh pointer-events-none absolute inset-0 opacity-75"
        />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-3.5">
            <CompanyLogo
              name={ctx.organization.name}
              slug={ctx.organization.slug}
              logoUrl={orgDetails?.logoUrl ?? null}
              size="lg"
              className="mt-0.5"
            />
            <div className="min-w-0">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <Badge variant="success" className="gap-1.5">
                  <NavOverviewCraftIcon className="h-3.5 w-3.5" />
                  <span>Tổng quan Workspace</span>
                </Badge>
                {renderVerificationBadge(ctx.organization.verificationStatus, verifiedDomains)}
                <Badge variant={WORKSPACE_ROLE_BADGE_VARIANTS[ctx.member.role]}>
                  {t(WORKSPACE_ROLE_LABEL_KEYS[ctx.member.role])}
                </Badge>
              </div>
              <h1 className="font-display text-2xl font-extrabold tracking-[-0.015em] text-[var(--text-primary)] sm:text-[26px]">
                {ctx.organization.name}
              </h1>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                Hạn mức Phase 1 Free Beta và tình trạng vận hành tuyển dụng của{" "}
                <span className="font-semibold text-[var(--text-primary)]">
                  {ctx.organization.name}
                </span>
                .
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {isHiringManager ? (
              <>
                <Link
                  href={`${basePath}/availability`}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  <CalendarClock className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>Cập nhật lịch trống PV</span>
                </Link>
                <Link
                  href={`${basePath}/applicants`}
                  className={buttonVariants({ variant: "default", size: "sm" })}
                >
                  <Users className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>Mở danh sách ứng viên (ATS)</span>
                </Link>
              </>
            ) : (
              <>
                {canManageTeam ? (
                  <Link
                    href={`${basePath}/team`}
                    className={buttonVariants({ variant: "outline", size: "sm" })}
                  >
                    <UserPlus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    <span>Quản lý thành viên</span>
                  </Link>
                ) : null}
                <Link
                  href={`${basePath}/jobs/new`}
                  className={buttonVariants({ variant: "default", size: "sm" })}
                >
                  <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>Đăng tin mới</span>
                </Link>
              </>
            )}
          </div>
        </div>
      </section>

      <div className={isHiringManager ? "grid gap-4 md:grid-cols-2" : "grid gap-4 md:grid-cols-3"}>
        {quotaMeters.map(
          ({
            href,
            label,
            used,
            limit,
            unitText,
            sticker: Sticker,
            iconWellClass,
            barColor,
            hoverBorderClass,
          }) => {
            const isExceeded = (limit === 0 && used > 0) || (limit > 0 && used > limit);
            const pct =
              limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : used > 0 ? 100 : 0;
            const ariaMax = Math.max(1, limit);
            const ariaNow = limit === 0 && used > 0 ? ariaMax : Math.min(used, ariaMax);
            const resolvedBarColor = isExceeded ? "bg-[var(--status-danger)]" : barColor;
            return (
              <Link
                key={label}
                href={href}
                className="group block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/30"
              >
                <Card
                  className={`vn-spring-lift h-full shadow-[var(--shadow-crisp)] ${hoverBorderClass}`}
                >
                  <CardHeader className="flex flex-row items-center justify-between gap-3 pb-2">
                    <CardDescription className="text-xs font-semibold text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]">
                      {label}
                    </CardDescription>
                    <span
                      className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${iconWellClass}`}
                    >
                      <Sticker className="h-8 w-8" />
                    </span>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-3">
                    <p className="font-display text-lg font-bold text-[var(--text-primary)] tabular-nums">
                      {unitText}
                    </p>
                    <div
                      role="progressbar"
                      aria-label={label}
                      aria-valuenow={ariaNow}
                      aria-valuemin={0}
                      aria-valuemax={ariaMax}
                      className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]"
                    >
                      <div
                        className={`h-full rounded-full ${resolvedBarColor}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </CardContent>
                </Card>
              </Link>
            );
          },
        )}
      </div>

      <Card className="shadow-[var(--shadow-crisp)]">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <VerifiedSealIcon className="h-5 w-5" />
            <span>Xác minh tên miền doanh nghiệp (Verified Domain)</span>
          </CardTitle>
          <CardDescription>
            Công ty đã xác minh tên miền email sẽ hiển thị huy hiệu Verified Domain và được xuất
            bản tin tuyển dụng ngay lập tức.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2 text-sm">
          {orgDetails && orgDetails.verifiedEmailDomains.length > 0 ? (
            orgDetails.verifiedEmailDomains.map((domain) => (
              <Badge key={domain} variant="sky" className="font-mono">
                @{domain}
              </Badge>
            ))
          ) : (
            <span className="text-[var(--text-muted)]">
              Chưa có tên miền email doanh nghiệp nào được xác minh.
            </span>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
