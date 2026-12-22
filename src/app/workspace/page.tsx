import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { and, asc, eq, isNull } from "drizzle-orm";
import { ArrowRight, CheckCircle2, Clock, ShieldAlert } from "lucide-react";
import { CompanyLogo } from "@/components/companies/company-logo";
import {
  KpiVerifiedOrgsSticker,
  NavOrgModerationCraftIcon,
  VerifiedSealIcon,
} from "@/components/icons/craft-icons";
import { PublicShell } from "@/components/layouts/public-shell";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { db } from "@/db";
import {
  members,
  organizations,
  type OrgVerificationStatus,
} from "@/db/schema";
import { ForbiddenError, requireSession, UnauthorizedError } from "@/features/auth/guards";
import { CreateOrgForm } from "@/features/workspace/components/create-org-form";
import {
  WORKSPACE_ROLE_BADGE_VARIANTS,
  WORKSPACE_ROLE_LABEL_KEYS,
} from "@/features/workspace/role-meta";
import type { Translator } from "@/lib/i18n";
import { getServerI18n } from "@/lib/i18n-server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("nav.workspace"),
    robots: {
      index: false,
      follow: false,
    },
  };
}

function renderVerificationBadge(
  status: OrgVerificationStatus,
  verifiedEmailDomains: readonly string[],
  t: Translator,
) {
  if (status === "verified" && verifiedEmailDomains.length > 0) {
    return (
      <Badge variant="sky" className="gap-1">
        <VerifiedSealIcon className="h-3.5 w-3.5" />
        <span>{t("workspaceUi.verifiedDomainBadge")}</span>
      </Badge>
    );
  }
  if (status === "verified") {
    return (
      <Badge variant="success" className="gap-1">
        <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
        <span>{t("workspaceUi.verifiedBadge")}</span>
      </Badge>
    );
  }
  if (status === "pending") {
    return (
      <Badge variant="warning" className="gap-1">
        <Clock className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
        <span>{t("workspaceUi.pendingBadge")}</span>
      </Badge>
    );
  }
  if (status === "rejected" || status === "suspended") {
    return (
      <Badge variant="danger" className="gap-1">
        <ShieldAlert className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
        <span>
          {status === "suspended" ? t("workspaceUi.suspendedBadge") : t("workspaceUi.rejectedBadge")}
        </span>
      </Badge>
    );
  }
  return <Badge variant="outline">{t("workspaceUi.unverifiedBadge")}</Badge>;
}

export default async function WorkspaceIndexPage() {
  const { t } = await getServerI18n();
  let session;
  try {
    session = await requireSession();
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      redirect("/auth/sign-in?next=%2Fworkspace");
    }
    if (error instanceof ForbiddenError) {
      return (
        <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center px-4 text-center">
          <h1 className="text-xl font-bold text-[var(--text-primary)]">
            {t("workspaceUi.cannotAccessTitle")}
          </h1>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">{error.message}</p>
        </main>
      );
    }
    throw error;
  }

  const userWorkspaces = await db
    .select({
      id: organizations.id,
      name: organizations.name,
      slug: organizations.slug,
      logoUrl: organizations.logoUrl,
      verificationStatus: organizations.verificationStatus,
      verifiedEmailDomains: organizations.verifiedEmailDomains,
      bannedAt: organizations.bannedAt,
      banReason: organizations.banReason,
      role: members.role,
    })
    .from(members)
    .innerJoin(organizations, eq(organizations.id, members.organizationId))
    .where(and(eq(members.userId, session.user.id), isNull(organizations.deletedAt)))
    .orderBy(asc(organizations.name));

  return (
    <PublicShell
      user={{
        name: session.user.name,
        email: session.user.email,
        platformRole: session.user.platformRole,
      }}
    >
      <div className="flex flex-col gap-7">
        <section className="relative overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-crisp)] sm:p-6">
          <div
            aria-hidden="true"
            className="vn-daylight-mesh pointer-events-none absolute inset-0 opacity-75"
          />
          <div className="relative flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <Badge variant="success" className="gap-1.5">
                  <NavOrgModerationCraftIcon className="h-3.5 w-3.5" />
                  <span>{t("workspaceUi.heroBadge")}</span>
                </Badge>
                <Badge variant="sky" className="tabular-nums">
                  {t("workspaceUi.joinedOrgsCount", { count: userWorkspaces.length })}
                </Badge>
              </div>
              <h1 className="font-display text-2xl font-extrabold tracking-[-0.015em] text-[var(--text-primary)] sm:text-[26px]">
                {t("workspaceUi.heroTitle")}
              </h1>
              <p className="mt-1 max-w-[66ch] text-sm text-[var(--text-secondary)]">
                {t("workspaceUi.heroSubtitle")}
              </p>
            </div>
            <div className="hidden h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-[#bae6fd] bg-white/90 shadow-[var(--shadow-crisp)] sm:inline-flex">
              <KpiVerifiedOrgsSticker className="h-10 w-10" />
            </div>
          </div>
        </section>

        <div className="grid gap-6 lg:grid-cols-12">
          <section className="flex flex-col gap-4 lg:col-span-7">
            <h2 className="text-base font-semibold text-[var(--text-primary)] tabular-nums">
              {t("workspaceUi.yourCompaniesTitle", { count: userWorkspaces.length })}
            </h2>

            {userWorkspaces.length === 0 ? (
              <Card className="shadow-[var(--shadow-crisp)]">
                <CardContent className="flex flex-col items-center justify-center gap-2.5 py-10 text-center">
                  <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-[#bae6fd] bg-[var(--accent-sky-soft)]">
                    <KpiVerifiedOrgsSticker className="h-9 w-9" />
                  </span>
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    {t("workspaceUi.emptyOrgsTitle")}
                  </p>
                  <p className="max-w-sm text-xs text-[var(--text-muted)]">
                    {t("workspaceUi.emptyOrgsDesc")}
                  </p>
                </CardContent>
              </Card>
            ) : (
              <div className="flex flex-col gap-3">
                {userWorkspaces.map((org) => {
                  const isSuspended =
                    org.bannedAt !== null || org.verificationStatus === "suspended";
                  const isRejectedWithReason =
                    !isSuspended &&
                    org.verificationStatus === "rejected" &&
                    Boolean(org.banReason?.trim());

                  return (
                    <Link
                      key={org.id}
                      href={`/workspace/${org.slug}`}
                      className="vn-spring-lift group flex flex-col gap-3 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-crisp)] hover:border-[#7dd3fc]"
                    >
                      <div className="flex items-center justify-between gap-4">
                        <div className="flex min-w-0 flex-1 items-center gap-3.5">
                          <CompanyLogo
                            name={org.name}
                            slug={org.slug}
                            logoUrl={org.logoUrl}
                            size="sm"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="truncate text-base font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent-primary)]">
                                {org.name}
                              </span>
                              {renderVerificationBadge(
                                org.verificationStatus,
                                org.verifiedEmailDomains,
                                t,
                              )}
                            </div>
                            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                              <Badge variant={WORKSPACE_ROLE_BADGE_VARIANTS[org.role]}>
                                {t(WORKSPACE_ROLE_LABEL_KEYS[org.role])}
                              </Badge>
                            </div>
                          </div>
                        </div>

                        <ArrowRight
                          className="h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[var(--accent-primary)]"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      </div>

                      {isSuspended ? (
                        <div
                          role="alert"
                          className="flex items-start gap-2 rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] px-3 py-2 text-xs text-[var(--status-danger-text)]"
                        >
                          <ShieldAlert
                            className="mt-0.5 h-3.5 w-3.5 shrink-0"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <p className="leading-relaxed">
                            <span className="font-semibold">
                              {t("workspace.suspendedReasonLabel")}{" "}
                            </span>
                            <span>
                              {org.banReason?.trim() || t("workspace.suspendedDefaultReason")}
                            </span>
                          </p>
                        </div>
                      ) : isRejectedWithReason ? (
                        <div className="flex items-start gap-2 rounded-xl border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] px-3 py-2 text-xs text-[var(--status-warning-text)]">
                          <ShieldAlert
                            className="mt-0.5 h-3.5 w-3.5 shrink-0"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <p className="leading-relaxed">
                            <span className="font-semibold">
                              {t("workspace.rejectedReasonLabel")}{" "}
                            </span>
                            <span>{org.banReason?.trim()}</span>
                          </p>
                        </div>
                      ) : null}
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          <section className="lg:col-span-5">
            <Card className="shadow-[var(--shadow-crisp)]">
              <CardHeader>
                <CardTitle>{t("workspace.createOrganization")}</CardTitle>
                <CardDescription>
                  {t("workspaceUi.createOrgCardDesc")}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <CreateOrgForm />
              </CardContent>
            </Card>
          </section>
        </div>
      </div>
    </PublicShell>
  );
}
