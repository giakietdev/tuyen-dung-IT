"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  Mail,
  Phone,
  UserCheck,
  XCircle,
} from "lucide-react";
import { useT } from "@/components/i18n/locale-provider";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { TalentInviteStatus } from "@/db/schema";
import { cancelTalentInviteAction } from "@/features/talent-pool/actions";
import type { OrgSentTalentInviteItem } from "@/features/talent-pool/schemas";
import { formatVnDate } from "@/lib/datetime";
import type { Translator } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface SentInvitesTableProps {
  orgSlug: string;
  invites: readonly OrgSentTalentInviteItem[];
  onInviteCancelled?: (inviteId: string) => void;
}

function getStatusBadgeConfig(
  status: TalentInviteStatus,
  t: Translator,
): {
  label: string;
  variant: NonNullable<BadgeProps["variant"]>;
} {
  switch (status) {
    case "pending":
      return { label: t("invites.statuses.pending"), variant: "warning" };
    case "accepted":
      return { label: t("invites.statuses.accepted"), variant: "success" };
    case "declined":
      return { label: t("invites.statuses.declined"), variant: "danger" };
    case "expired":
      return { label: t("invites.statuses.expired"), variant: "secondary" };
    case "cancelled_by_employer":
      return { label: t("invites.statuses.cancelled"), variant: "outline" };
    case "cancelled_by_block":
      return { label: t("invites.statuses.cancelled_by_block"), variant: "danger" };
  }
}

function formatDateVn(value: Date | string): string {
  return formatVnDate(value);
}

export function SentInvitesTable({
  orgSlug,
  invites,
  onInviteCancelled,
}: SentInvitesTableProps) {
  const t = useT();
  const router = useRouter();
  const [cancellingId, setCancellingId] = React.useState<string | null>(null);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  function handleCancel(inviteId: string) {
    setErrorMessage(null);
    setCancellingId(inviteId);

    void (async () => {
      try {
        const response = await cancelTalentInviteAction(orgSlug, inviteId);
        if (!response.ok) {
          setErrorMessage(response.error);
          return;
        }
        onInviteCancelled?.(inviteId);
        router.refresh();
      } finally {
        setCancellingId(null);
      }
    })();
  }

  if (invites.length === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center justify-center gap-2 py-12 text-center">
          <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-muted)]">
            <Mail className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <p className="text-sm font-medium text-[var(--text-primary)]">
            {t("talentPool.emptySent")}
          </p>
          <p className="max-w-md text-xs text-[var(--text-secondary)]">
            {t("candidateUi.talentPool.emptySentHint")}
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {errorMessage ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] p-3 text-sm text-[var(--status-danger-text)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
        <table className="w-full min-w-[760px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs font-semibold text-[var(--text-secondary)]">
              <th className="px-4 py-3">{t("candidateUi.talentPool.colCandidate")}</th>
              <th className="px-4 py-3">{t("candidateUi.talentPool.colJob")}</th>
              <th className="px-4 py-3">{t("candidateUi.talentPool.colStatus")}</th>
              <th className="px-4 py-3">{t("candidateUi.talentPool.colContact")}</th>
              <th className="px-4 py-3">{t("candidateUi.talentPool.colDates")}</th>
              <th className="px-4 py-3 text-right">{t("candidateUi.talentPool.colActions")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-default)]">
            {invites.map((invite) => {
              const statusConfig = getStatusBadgeConfig(invite.status, t);
              // Defense-in-depth: strictly reveal contact details ONLY when status === "accepted"
              const revealedContact = invite.status === "accepted" ? invite.contact : null;
              const isCancelling = cancellingId === invite.id;

              return (
                <tr
                  key={invite.id}
                  data-testid={`sent-invite-row-${invite.id}`}
                  className="align-top transition-colors duration-150 hover:bg-[var(--bg-subtle)]/50"
                >
                  <td className="px-4 py-3.5">
                    <div className="flex flex-col gap-1">
                      <span className="text-xs font-semibold text-[var(--text-primary)] tabular-nums">
                        {invite.anonymizedLabel}
                      </span>
                      {invite.candidateHeadline ? (
                        <span className="text-xs text-[var(--text-secondary)]">
                          {invite.candidateHeadline}
                        </span>
                      ) : null}
                      {invite.candidateLevel ? (
                        <div>
                          <Badge variant="outline">{t(`jobs.levels.${invite.candidateLevel}`)}</Badge>
                        </div>
                      ) : null}
                    </div>
                  </td>

                  <td className="px-4 py-3.5">
                    <div className="flex flex-col gap-1">
                      <Link
                        href={`/jobs/${invite.jobSlug}`}
                        className="font-medium text-[var(--accent-primary)] hover:underline"
                      >
                        {invite.jobTitle}
                      </Link>
                      <p className="line-clamp-2 max-w-xs text-xs text-[var(--text-muted)]">
                        {invite.messagePlain}
                      </p>
                    </div>
                  </td>

                  <td className="px-4 py-3.5">
                    <Badge variant={statusConfig.variant}>{statusConfig.label}</Badge>
                  </td>

                  <td className="px-4 py-3.5">
                    {revealedContact ? (
                      <div className="flex flex-col gap-1 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                          <UserCheck
                            className="h-3.5 w-3.5 shrink-0 text-[var(--status-success)]"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <span>{revealedContact.name}</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                          <Mail className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          <span>{revealedContact.email}</span>
                        </span>
                        {revealedContact.phone ? (
                          <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)] tabular-nums">
                            <Phone
                              className="h-3.5 w-3.5 shrink-0"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            <span>{revealedContact.phone}</span>
                          </span>
                        ) : null}
                      </div>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                        <Lock className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        <span>{t("talentPool.contactHidden")}</span>
                      </span>
                    )}
                  </td>

                  <td className="px-4 py-3.5">
                    <div className="flex flex-col gap-1 text-xs text-[var(--text-secondary)] tabular-nums">
                      <span>
                        {t("candidateUi.talentPool.sentDatePrefix", {
                          date: formatDateVn(invite.createdAt),
                        })}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                        <Clock className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        <span>
                          {t("candidateUi.talentPool.expiryDatePrefix", {
                            date: formatDateVn(invite.expiresAt),
                          })}
                        </span>
                      </span>
                    </div>
                  </td>

                  <td className="px-4 py-3.5 text-right">
                    {invite.status === "pending" ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isCancelling}
                        onClick={() => handleCancel(invite.id)}
                      >
                        {isCancelling ? (
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        ) : (
                          <XCircle className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        )}
                        <span>{t("talentPool.cancelInviteAction")}</span>
                      </Button>
                    ) : invite.status === "accepted" && invite.resultingApplicationId ? (
                      <Link
                        href={`/workspace/${orgSlug}/jobs/${invite.jobId}/ats?appId=${encodeURIComponent(invite.resultingApplicationId)}`}
                        className={cn(
                          buttonVariants({ variant: "outline", size: "sm" }),
                          "border-[#a7f3d0] bg-[var(--accent-primary-soft)] text-[var(--status-success-text)] hover:bg-[var(--accent-primary-soft)]/80",
                        )}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        <span>{t("candidateUi.talentPool.atsCreatedAction")}</span>
                        <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      </Link>
                    ) : (
                      <span className="text-xs text-[var(--text-muted)]">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
