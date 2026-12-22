import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ApplicationTimelineView } from "@/features/applications/components/application-timeline-view";
import { getCachedInterviewPrep } from "@/features/ai/interview-prep";
import { getCandidateApplicationDetail } from "@/features/applications/queries";
import { listCandidateApplicationMessages } from "@/features/ats/messages/queries";
import { listCandidateOffers } from "@/features/ats/offers/queries";
import { listCandidateInterviewRounds } from "@/features/ats/scheduling/queries";
import { requireSession } from "@/features/auth/guards";
import { listCandidateCvs } from "@/features/candidate/cvs/service";
import { getCandidateAiCvConsentStatus } from "@/features/candidate/privacy/ai-consent";
import { getServerI18n } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

type ApplicationDetailParams = Promise<{ applicationId: string }>;

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("applications.timelineTitle"),
  };
}

export default async function CandidateApplicationDetailPage({
  params,
}: {
  params: ApplicationDetailParams;
}) {
  const [{ t }, { applicationId }, session] = await Promise.all([
    getServerI18n(),
    params,
    requireSession(),
  ]);

  // PM-011 pool concurrency budget (<= 4 concurrent queries per batch):
  // Batch 1 validates detail ownership early before loading secondary panels.
  const [detail, availableCvs, aiConsentStatus] = await Promise.all([
    getCandidateApplicationDetail(session.user.id, applicationId),
    listCandidateCvs(session.user.id),
    getCandidateAiCvConsentStatus(session.user.id).catch(() => ({
      granted: false,
      updatedAt: null,
      policyVersion: null,
    })),
  ]);

  if (!detail) {
    notFound();
  }

  const [interviewRounds, offersResult, chatThread, cachedInterviewPrep] = await Promise.all([
    listCandidateInterviewRounds(session.user.id, applicationId).catch(() => []),
    listCandidateOffers(session.user.id, applicationId).catch(() => null),
    listCandidateApplicationMessages(session.user.id, applicationId).catch(() => null),
    getCachedInterviewPrep(session.user.id, applicationId).catch(() => null),
  ]);

  return (
    <div className="flex flex-col gap-5">
      <div>
        <Link
          href="/candidate/applications"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:text-[var(--accent-primary)]"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          <span>{t("applications.title")}</span>
        </Link>
      </div>

      <ApplicationTimelineView
        application={detail}
        availableCvs={availableCvs}
        interviewRounds={interviewRounds}
        offers={offersResult?.offers ?? []}
        chatThread={chatThread ?? undefined}
        initialInterviewPrep={cachedInterviewPrep}
        initialHasAiConsent={aiConsentStatus.granted}
      />
    </div>
  );
}
