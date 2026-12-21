"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Briefcase, Download, Settings2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { OrgRole } from "@/db/schema";
import { markApplicationViewedAction } from "@/features/ats/applicants/actions";
import type {
  JobPipelineStageWithCount,
  WorkspaceApplicantListItem,
  WorkspaceApplicationDetail,
  WorkspaceAtsJobSummary,
} from "@/features/ats/applicants/queries";
import type {
  ApplicantSortOption,
  KnockoutFilterOption,
} from "@/features/ats/applicants/schemas";
import { AtsApplicantList } from "@/features/ats/components/ats-applicant-list";
import { AtsCvPane } from "@/features/ats/components/ats-cv-pane";
import { AtsRightRail } from "@/features/ats/components/ats-right-rail";
import { PipelineCollaboratorsDialog } from "@/features/ats/components/pipeline-collaborators-dialog";
import type { ApplicationMessagesThreadResult } from "@/features/ats/messages/schemas";
import type { OfferDto } from "@/features/ats/offers/schemas";
import type {
  AssignableOrgMemberItem,
  JobCollaboratorItem,
  JobPipelineStageItem,
} from "@/features/ats/pipeline/service";
import type {
  AvailabilitySlotItem,
  InterviewRoundItem,
} from "@/features/ats/scheduling/schemas";
import type { ApplicationScorecardsSummary } from "@/features/ats/scorecards/schemas";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface AtsWorkspaceProps {
  orgSlug: string;
  memberRole: OrgRole;
  routeMode: "applicants" | "job-ats";
  jobs: readonly WorkspaceAtsJobSummary[];
  activeJob: {
    id: string;
    title: string;
    headcount: number;
    hiredCount: number;
  };
  stagesWithCounts: readonly JobPipelineStageWithCount[];
  applicants: readonly WorkspaceApplicantListItem[];
  selectedApplication: WorkspaceApplicationDetail | null;
  initialScorecards: ApplicationScorecardsSummary | null;
  initialRounds: readonly InterviewRoundItem[];
  initialMessages: ApplicationMessagesThreadResult | null;
  initialOffers: readonly OfferDto[];
  pipelineStages: readonly JobPipelineStageItem[];
  collaborators: readonly JobCollaboratorItem[];
  assignableMembers: readonly AssignableOrgMemberItem[];
  openAvailabilitySlots: readonly AvailabilitySlotItem[];
}

export function AtsWorkspace({
  orgSlug,
  memberRole,
  routeMode,
  jobs,
  activeJob,
  stagesWithCounts,
  applicants,
  selectedApplication,
  initialScorecards,
  initialRounds,
  initialMessages,
  initialOffers,
  pipelineStages,
  collaborators,
  assignableMembers,
  openAvailabilitySlots,
}: AtsWorkspaceProps) {
  const router = useRouter();
  const [selectedStageId, setSelectedStageId] = React.useState<string | null>(null);
  const [knockoutFilter, setKnockoutFilter] = React.useState<KnockoutFilterOption>("all");
  const [sortBy, setSortBy] = React.useState<ApplicantSortOption>("newest");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [selectedAppOverride, setSelectedAppOverride] = React.useState<string | null>(null);
  const [mobileStep, setMobileStep] = React.useState<"list" | "detail">(
    selectedApplication ? "detail" : "list"
  );
  const [rightSheetOpen, setRightSheetOpen] = React.useState(false);
  const [pipelineDialogOpen, setPipelineDialogOpen] = React.useState(false);

  const selectedAppId =
    selectedApplication?.id ?? selectedAppOverride ?? applicants[0]?.id ?? null;

  React.useEffect(() => {
    if (selectedApplication && selectedApplication.firstViewedAt === null) {
      void markApplicationViewedAction(orgSlug, selectedApplication.id);
    }
  }, [orgSlug, selectedApplication]);

  const canManagePipeline = memberRole !== "hiring_manager";
  const canExportCsv = memberRole === "owner" || memberRole === "company_admin";

  const filteredApplicants = React.useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const filtered = applicants.filter((item) => {
      if (selectedStageId && item.currentStageId !== selectedStageId) {
        return false;
      }
      if (knockoutFilter === "passed" && item.knockoutFailed) {
        return false;
      }
      if (knockoutFilter === "failed" && !item.knockoutFailed) {
        return false;
      }
      if (query) {
        const matchesName = item.candidateName.toLowerCase().includes(query);
        const matchesEmail = item.candidateEmail.toLowerCase().includes(query);
        if (!matchesName && !matchesEmail) {
          return false;
        }
      }
      return true;
    });

    if (sortBy !== "best_match") {
      return filtered;
    }

    return [...filtered].sort((a, b) => {
      const aHasSignal = a.skillMatch?.hasSignal ? 1 : 0;
      const bHasSignal = b.skillMatch?.hasSignal ? 1 : 0;
      if (bHasSignal !== aHasSignal) {
        return bHasSignal - aHasSignal;
      }

      const aScore = a.skillMatch?.hasSignal ? a.skillMatch.score : -1;
      const bScore = b.skillMatch?.hasSignal ? b.skillMatch.score : -1;
      if (bScore !== aScore) {
        return bScore - aScore;
      }

      const aMust = a.skillMatch?.hasSignal ? a.skillMatch.mustHaveMatched : -1;
      const bMust = b.skillMatch?.hasSignal ? b.skillMatch.mustHaveMatched : -1;
      if (bMust !== aMust) {
        return bMust - aMust;
      }

      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [applicants, selectedStageId, knockoutFilter, searchQuery, sortBy]);

  const handleJobSwitch = (nextJobId: string) => {
    if (!nextJobId || nextJobId === activeJob.id) {
      return;
    }
    if (routeMode === "job-ats") {
      router.push(`/workspace/${orgSlug}/jobs/${nextJobId}/ats`);
    } else {
      router.push(`/workspace/${orgSlug}/applicants?jobId=${encodeURIComponent(nextJobId)}`);
    }
  };

  const handleSelectApplicant = (appId: string) => {
    setSelectedAppOverride(appId);
    setMobileStep("detail");
    if (routeMode === "job-ats") {
      router.push(`/workspace/${orgSlug}/jobs/${activeJob.id}/ats?appId=${encodeURIComponent(appId)}`);
    } else {
      router.push(
        `/workspace/${orgSlug}/applicants?jobId=${encodeURIComponent(activeJob.id)}&appId=${encodeURIComponent(appId)}`
      );
    }
  };

  const handleMutated = () => {
    router.refresh();
  };

  return (
    <div className="flex min-h-[calc(100dvh-3.5rem)] flex-col bg-[var(--bg-canvas)] xl:h-[calc(100dvh-3.5rem)] xl:overflow-hidden">
      <h1 className="sr-only">
        {t("ats.title")} — {activeJob.title}
      </h1>
      {/* Top ATS Action Bar */}
      <div
        data-testid="ats-top-action-bar"
        className="flex shrink-0 flex-col items-stretch gap-2 border-b border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
      >
        <div className="flex min-w-0 flex-1 flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:gap-2.5">
          <div className="flex w-full min-w-0 max-w-full flex-1 items-center gap-2 text-sm font-semibold text-[var(--text-primary)] sm:max-w-[400px]">
            <Briefcase
              className="h-4 w-4 shrink-0 text-[var(--accent-sky)]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <label htmlFor="ats-job-switcher" className="sr-only">
              {t("ats.selectJobPlaceholder")}
            </label>
            <div className="min-w-0 flex-1">
              <select
                id="ats-job-switcher"
                aria-label={t("ats.selectJobPlaceholder")}
                value={activeJob.id}
                onChange={(event) => handleJobSwitch(event.target.value)}
                className="flex h-9 w-full min-w-0 cursor-pointer items-center overflow-hidden whitespace-nowrap text-ellipsis rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-sm font-semibold leading-normal text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
              >
                {jobs.map((job) => (
                  <option key={job.id} value={job.id}>
                    {job.title} ({job.totalApplicantsCount} HS)
                  </option>
                ))}
              </select>
            </div>
          </div>

          <Badge variant="sky" className="w-fit shrink-0 text-xs tabular-nums">
            Tuyển {activeJob.hiredCount}/{activeJob.headcount}
          </Badge>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {canManagePipeline ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPipelineDialogOpen(true)}
              className="min-h-[40px] whitespace-nowrap xl:min-h-[36px]"
            >
              <Settings2 className="h-4 w-4 text-[var(--accent-sky)]" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("ats.pipelineSettingsAction")}</span>
            </Button>
          ) : null}

          {canExportCsv ? (
            <a
              href={`/api/workspace/${orgSlug}/jobs/${activeJob.id}/export-csv`}
              className={cn(
                buttonVariants({ variant: "outline", size: "sm" }),
                "min-h-[40px] whitespace-nowrap xl:min-h-[36px]"
              )}
            >
              <Download className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>{t("ats.exportCsvAction")}</span>
            </a>
          ) : null}
        </div>
      </div>

      {/* 3-Pane Responsive Grid — center CV pane >= 560px at 1280x720 with 64px collapsed sidebar */}
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[256px_minmax(0,1fr)_316px] 2xl:grid-cols-[300px_minmax(0,1fr)_360px]">
        {/* Left Pane: Applicant List */}
        <div
          className={cn(
            "min-h-0 min-w-0 border-r border-[var(--border-default)] lg:block",
            mobileStep === "list" ? "block" : "hidden"
          )}
        >
          <AtsApplicantList
            stagesWithCounts={stagesWithCounts}
            applicants={filteredApplicants}
            selectedStageId={selectedStageId}
            onSelectStage={setSelectedStageId}
            knockoutFilter={knockoutFilter}
            onKnockoutFilterChange={setKnockoutFilter}
            sortBy={sortBy}
            onSortByChange={setSortBy}
            searchQuery={searchQuery}
            onSearchQueryChange={setSearchQuery}
            selectedAppId={selectedAppId}
            onSelectApplicant={handleSelectApplicant}
          />
        </div>

        {/* Center Pane: CV Viewer + Screening + Actions */}
        <div
          className={cn(
            "min-h-0 min-w-0 xl:border-r xl:border-[var(--border-default)] lg:block",
            mobileStep === "detail" ? "block" : "hidden"
          )}
        >
          <AtsCvPane
            key={selectedApplication?.id ?? "empty"}
            orgSlug={orgSlug}
            memberRole={memberRole}
            application={selectedApplication}
            onApplicationMutated={handleMutated}
            onOpenRightRail={selectedApplication ? () => setRightSheetOpen(true) : undefined}
            onBackToList={() => setMobileStep("list")}
          />
        </div>

        {/* Right Pane: Desktop >= 1280px Inline */}
        <div className="hidden min-h-0 min-w-0 xl:block">
          {selectedApplication ? (
            <AtsRightRail
              key={selectedApplication.id}
              orgSlug={orgSlug}
              memberRole={memberRole}
              application={selectedApplication}
              initialScorecards={initialScorecards}
              initialRounds={initialRounds}
              initialMessages={initialMessages}
              initialOffers={initialOffers}
              assignableMembers={assignableMembers}
              openAvailabilitySlots={openAvailabilitySlots}
              onApplicationMutated={handleMutated}
            />
          ) : (
            <div className="flex h-full items-center justify-center bg-[var(--bg-surface)] p-6 text-center text-xs text-[var(--text-muted)]">
              Chọn ứng viên để xem Timeline, Scorecard, Lịch PV, Chat 1-1 và Offer.
            </div>
          )}
        </div>
      </div>

      {/* Tablet & Mobile Slide-Over Sheet for Right Rail (< 1280px) */}
      {selectedApplication ? (
        <Sheet open={rightSheetOpen} onOpenChange={setRightSheetOpen}>
          <SheetContent side="right" className="p-0">
            <SheetHeader>
              <SheetTitle>{selectedApplication.candidate.name}</SheetTitle>
              <SheetDescription>
                Timeline, Blind Scorecard, Lịch phỏng vấn, Chat 1-1 và Timed Offer
              </SheetDescription>
            </SheetHeader>
            <div className="min-h-0 flex-1 overflow-hidden">
              <AtsRightRail
                key={`sheet-${selectedApplication.id}`}
                orgSlug={orgSlug}
                memberRole={memberRole}
                application={selectedApplication}
                initialScorecards={initialScorecards}
                initialRounds={initialRounds}
                initialMessages={initialMessages}
                initialOffers={initialOffers}
                assignableMembers={assignableMembers}
                openAvailabilitySlots={openAvailabilitySlots}
                onApplicationMutated={handleMutated}
              />
            </div>
          </SheetContent>
        </Sheet>
      ) : null}

      {/* Pipeline & Collaborators Dialog (HR / Admin only) */}
      {canManagePipeline ? (
        <PipelineCollaboratorsDialog
          key={activeJob.id}
          open={pipelineDialogOpen}
          onOpenChange={setPipelineDialogOpen}
          orgSlug={orgSlug}
          jobId={activeJob.id}
          jobTitle={activeJob.title}
          initialStages={pipelineStages}
          initialCollaborators={collaborators}
          assignableMembers={assignableMembers}
          onUpdated={handleMutated}
        />
      ) : null}
    </div>
  );
}
