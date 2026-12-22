import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  Bell,
  Building2,
  CheckCircle2,
  MailWarning,
  Shield,
  ShieldCheck,
} from "lucide-react";
import {
  KpiApplicationsSticker,
  KpiCvVaultSticker,
  KpiInvitesSticker,
  KpiProfileSticker,
  KpiSavedSticker,
  NavCvVaultCraftIcon,
  NavOrgModerationCraftIcon,
  NavPrivacyCraftIcon,
  NavProfileCraftIcon,
  NavSecurityCraftIcon,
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
import { listCandidateApplications } from "@/features/applications/queries";
import { requireSession } from "@/features/auth/guards";
import { listCandidateCvs } from "@/features/candidate/cvs/service";
import { listSavedJobs } from "@/features/candidate/engagement/queries";
import { getCandidateProfile } from "@/features/candidate/profile/service";
import { RecommendedJobsSection } from "@/features/jobs/components/recommended-jobs-section";
import { getPersonalizedJobsForCandidate } from "@/features/jobs/recommendations";
import { listCandidateTalentInvites } from "@/features/talent-pool/queries";
import {
  APPLY_LIMIT_HIGH_24H,
  APPLY_LIMIT_LOW_24H,
  FREE_ACTIVE_JOB_LIMIT,
  FREE_MONTHLY_PUBLISH_CAP,
  MAX_CV_COUNT_PER_CANDIDATE,
} from "@/lib/constants";
import { getServerI18n } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("nav.candidate"),
  };
}

export default async function CandidateHomePage() {
  const [{ t }, session] = await Promise.all([getServerI18n(), requireSession()]);
  const isAdmin =
    session.user.platformRole === "admin" || session.user.platformRole === "superadmin";

  // PM-011 pool concurrency budget (<= 4 concurrent queries per batch): 3 + 3
  const [profileView, cvs, applications] = await Promise.all([
    getCandidateProfile(session.user.id),
    listCandidateCvs(session.user.id),
    listCandidateApplications(session.user.id),
  ]);

  const [invites, savedJobs, recommendations] = await Promise.all([
    listCandidateTalentInvites(session.user.id),
    listSavedJobs(session.user.id),
    getPersonalizedJobsForCandidate(session.user.id, { limit: 4 }),
  ]);

  const activeApplicationsCount = applications.filter(
    (item) => item.lifecycleState === "active"
  ).length;
  const pendingInvitesCount = invites.filter((item) => item.status === "pending").length;
  const savedJobsCount = savedJobs.length;
  const completeness = profileView.completeness;

  const kpiCards = [
    {
      href: "/candidate/profile",
      label: t("candidateUi.pages.home.kpiProfileLabel"),
      value: `${completeness.score}%`,
      hint: completeness.highTierUnlocked
        ? t("candidateUi.pages.home.kpiProfileHintUnlocked", { limit: APPLY_LIMIT_HIGH_24H })
        : t("candidateUi.pages.home.kpiProfileHintLocked", {
            high: APPLY_LIMIT_HIGH_24H,
            low: APPLY_LIMIT_LOW_24H,
          }),
      badgeVariant: completeness.highTierUnlocked ? ("success" as const) : ("warning" as const),
      badgeText: completeness.highTierUnlocked
        ? t("candidateUi.pages.home.kpiProfileBadgeUnlocked")
        : t("candidateUi.pages.home.kpiProfileBadgeLocked"),
      sticker: KpiProfileSticker,
      iconWellClass: "border-[#a7f3d0] bg-[var(--accent-primary-soft)]",
      hoverBorderClass: "hover:border-[#6ee7b7]",
    },
    {
      href: "/candidate/cvs",
      label: t("candidate.cvVault"),
      value: `${cvs.length}/${MAX_CV_COUNT_PER_CANDIDATE}`,
      hint:
        cvs.length > 0
          ? t("candidateUi.pages.home.kpiCvHintReady")
          : t("candidateUi.pages.home.kpiCvHintEmpty"),
      badgeVariant: cvs.length > 0 ? ("sky" as const) : ("warning" as const),
      badgeText:
        cvs.length >= MAX_CV_COUNT_PER_CANDIDATE
          ? t("candidateUi.pages.home.kpiCvBadgeFull")
          : t("candidateUi.pages.home.kpiCvBadgePrivate"),
      sticker: KpiCvVaultSticker,
      iconWellClass: "border-[#bae6fd] bg-[var(--accent-sky-soft)]",
      hoverBorderClass: "hover:border-[#7dd3fc]",
    },
    {
      href: "/candidate/applications",
      label: t("candidateUi.pages.home.kpiAppsLabel"),
      value: String(activeApplicationsCount),
      hint: t("candidateUi.pages.home.kpiAppsHint", { count: applications.length }),
      badgeVariant: activeApplicationsCount > 0 ? ("coral" as const) : ("secondary" as const),
      badgeText: t("candidateUi.pages.home.kpiAppsBadge"),
      sticker: KpiApplicationsSticker,
      iconWellClass: "border-[#fed7aa] bg-[var(--accent-coral-soft)]",
      hoverBorderClass: "hover:border-[#fdba74]",
    },
    {
      href: "/candidate/invites",
      label: t("candidateUi.pages.home.kpiInvitesLabel"),
      value: String(pendingInvitesCount),
      hint: profileView.profile.openToWork
        ? t("candidateUi.pages.home.kpiInvitesHintOpen")
        : t("candidateUi.pages.home.kpiInvitesHintClosed"),
      badgeVariant: pendingInvitesCount > 0 ? ("sky" as const) : ("secondary" as const),
      badgeText: profileView.profile.openToWork
        ? t("candidateUi.pages.home.kpiInvitesBadgeOpen")
        : t("candidateUi.pages.home.kpiInvitesBadgeClosed"),
      sticker: KpiInvitesSticker,
      iconWellClass: "border-[#bae6fd] bg-[var(--accent-sky-soft)]",
      hoverBorderClass: "hover:border-[#7dd3fc]",
    },
    {
      href: "/candidate/saved",
      label: t("candidateUi.pages.home.kpiSavedLabel"),
      value: String(savedJobsCount),
      hint: t("candidateUi.pages.home.kpiSavedHint"),
      badgeVariant: "secondary" as const,
      badgeText: t("candidateUi.pages.home.kpiSavedBadge"),
      sticker: KpiSavedSticker,
      iconWellClass: "border-[#fde68a] bg-[#fffbeb]",
      hoverBorderClass: "hover:border-[#fcd34d]",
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
                <NavProfileCraftIcon className="h-3.5 w-3.5" />
                <span>{t("candidateUi.pages.home.badgePortal")}</span>
              </Badge>
              {profileView.profile.openToWork ? (
                <Badge variant="success">{t("candidateUi.pages.home.badgeOpenToWork")}</Badge>
              ) : null}
            </div>
            <h1 className="font-display text-2xl font-extrabold tracking-[-0.015em] text-[var(--text-primary)] sm:text-[26px]">
              {t("common.welcome", { name: session.user.name })}
            </h1>
            <p className="mt-1 max-w-[66ch] text-sm text-[var(--text-secondary)]">
              {t("candidateUi.pages.home.subtitle")}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Link
              href="/search"
              className={buttonVariants({ variant: "default", size: "default" })}
            >
              <span>{t("candidateUi.pages.home.exploreJobsCta")}</span>
              <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      <section aria-label={t("candidateUi.pages.home.kpiAria")} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {kpiCards.map((card) => {
          const Sticker = card.sticker;
          return (
            <Link
              key={card.href}
              href={card.href}
              className={`vn-spring-lift group block rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-crisp)] ${card.hoverBorderClass} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${card.iconWellClass}`}
                >
                  <Sticker className="h-8 w-8" />
                </span>
                <Badge variant={card.badgeVariant} className="shrink-0 whitespace-nowrap">
                  {card.badgeText}
                </Badge>
              </div>
              <div className="mt-3 font-display text-2xl font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
                {card.value}
              </div>
              <div className="mt-1 text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent-primary)]">
                {card.label}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">{card.hint}</p>
            </Link>
          );
        })}
      </section>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-crisp)]">
        <span className="mr-1 text-sm font-semibold text-[var(--text-primary)]">
          {t("candidateUi.pages.home.quickActionsLabel")}
        </span>
        <Link
          href="/candidate/profile"
          className={buttonVariants({ variant: "default", size: "default" })}
        >
          <NavProfileCraftIcon className="h-4 w-4" />
          <span>{t("candidateUi.pages.home.quickEditProfile")}</span>
        </Link>
        <Link
          href="/candidate/cvs"
          className={buttonVariants({ variant: "outline", size: "default" })}
        >
          <NavCvVaultCraftIcon className="h-4 w-4" />
          <span>{t("candidateUi.pages.home.quickManageCv")}</span>
        </Link>
        <Link
          href="/candidate/following"
          className={buttonVariants({ variant: "outline", size: "default" })}
        >
          <Building2 className="h-4 w-4 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
          <span>{t("candidateUi.pages.home.quickFollowing")}</span>
        </Link>
        <Link
          href="/candidate/alerts"
          className={buttonVariants({ variant: "outline", size: "default" })}
        >
          <Bell className="h-4 w-4 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
          <span>{t("candidateUi.pages.home.quickAlerts")}</span>
        </Link>
        <Link
          href="/candidate/settings/privacy"
          className={buttonVariants({ variant: "outline", size: "default" })}
        >
          <NavPrivacyCraftIcon className="h-4 w-4" />
          <span>{t("candidateUi.pages.home.quickPrivacy")}</span>
        </Link>
        <Link
          href="/search"
          className={buttonVariants({ variant: "ghost", size: "default" })}
        >
          <span>{t("candidateUi.pages.home.quickFindJobs")}</span>
          <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        </Link>
      </div>

      <RecommendedJobsSection
        items={recommendations.items}
        hasProfileSignal={recommendations.hasProfileSignal}
        showColdStart
        variant="dashboard"
      />

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="shadow-[var(--shadow-crisp)]">
          <CardHeader>
            <CardTitle className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2">
                <NavSecurityCraftIcon className="h-5 w-5" />
                <span>{t("candidateUi.pages.home.accountStatusTitle")}</span>
              </span>
              <Badge variant={session.user.twoFactorEnabled ? "success" : "warning"}>
                {session.user.twoFactorEnabled
                  ? t("candidateUi.pages.home.twoFaOn")
                  : t("candidateUi.pages.home.twoFaOff")}
              </Badge>
            </CardTitle>
            <CardDescription>{session.user.email}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="flex items-center justify-between rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2.5 text-sm">
              <span className="flex items-center gap-2 text-[var(--text-secondary)]">
                {session.user.emailVerified ? (
                  <CheckCircle2
                    className="h-4 w-4 text-[var(--status-success)]"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                ) : (
                  <MailWarning
                    className="h-4 w-4 text-[var(--status-warning)]"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                )}
                <span>{t("candidateUi.pages.home.emailVerificationLabel")}</span>
              </span>
              {session.user.emailVerified ? (
                <Badge variant="success">{t("candidateUi.pages.home.emailVerifiedBadge")}</Badge>
              ) : (
                <Link
                  href={`/auth/verify-email?email=${encodeURIComponent(session.user.email)}`}
                  className="text-xs font-semibold text-[var(--accent-primary)] hover:underline"
                >
                  {t("candidateUi.pages.home.verifyNowLink")}
                </Link>
              )}
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <Link
                href="/candidate/settings/security"
                className={buttonVariants({ variant: "default", size: "default" })}
              >
                <ShieldCheck className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>{t("candidateUi.pages.home.securitySettingsCta")}</span>
              </Link>
              {isAdmin ? (
                <Link
                  href="/admin"
                  className={buttonVariants({ variant: "outline", size: "default" })}
                >
                  <Shield className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("nav.admin")}</span>
                </Link>
              ) : null}
            </div>
          </CardContent>
        </Card>

        <Card className="shadow-[var(--shadow-crisp)]">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <NavOrgModerationCraftIcon className="h-5 w-5" />
              <span>{t("candidateUi.pages.home.employerCardTitle")}</span>
            </CardTitle>
            <CardDescription>{t("candidateUi.pages.home.employerCardDesc")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-0">
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {t("candidateUi.pages.home.employerQuotaPrefix")}{" "}
              <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                {FREE_ACTIVE_JOB_LIMIT}
              </span>{" "}
              {t("candidateUi.pages.home.employerQuotaMiddle")}{" "}
              <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                {FREE_MONTHLY_PUBLISH_CAP}
              </span>{" "}
              {t("candidateUi.pages.home.employerQuotaSuffix")}
            </p>
            <Link
              href="/workspace"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <span>{t("candidateUi.pages.home.openWorkspaceCta")}</span>
              <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
