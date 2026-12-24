"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { BarChart3, Briefcase, Download, Keyboard, Settings2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { AtsBulkActionBar } from "@/features/ats/components/ats-bulk-action-bar";
import { AtsCvPane } from "@/features/ats/components/ats-cv-pane";
import { AtsHiringFunnel } from "@/features/ats/components/ats-hiring-funnel";
import { AtsRightRail } from "@/features/ats/components/ats-right-rail";
import { PipelineCollaboratorsDialog } from "@/features/ats/components/pipeline-collaborators-dialog";
import { useAtsKeyboardShortcuts } from "@/features/ats/components/use-ats-keyboard-shortcuts";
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
import { MAX_BULK_ATS_APPLICATIONS } from "@/lib/constants";
import { useT } from "@/components/i18n/locale-provider";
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
  const t = useT();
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
  const [showFunnel, setShowFunnel] = React.useState(false);
  const [shortcutsHelpOpen, setShortcutsHelpOpen] = React.useState(false);
  const [rejectDialogOpen, setRejectDialogOpen] = React.useState(false);
  const [bulkSelectedIds, setBulkSelectedIds] = React.useState<string[]>([]);
  const [trackedJobId, setTrackedJobId] = React.useState(activeJob.id);

  if (trackedJobId !== activeJob.id) {
    setTrackedJobId(activeJob.id);
    setBulkSelectedIds([]);
    setSelectedStageId(null);
    setRejectDialogOpen(false);
  }

  const selectedAppId =
    selectedApplication?.id ?? selectedAppOverride ?? applicants[0]?.id ?? null;

  const validApplicantIds = React.useMemo(
    () => new Set(applicants.map((item) => item.id)),
    [applicants]
  );

  const effectiveBulkSelectedIds = React.useMemo(
    () => bulkSelectedIds.filter((id) => validApplicantIds.has(id)),
    [bulkSelectedIds, validApplicantIds]
  );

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

  const handleSelectApplicant = React.useCallback(
    (appId: string) => {
      setSelectedAppOverride(appId);
      setMobileStep("detail");
      if (routeMode === "job-ats") {
        router.push(
          `/workspace/${orgSlug}/jobs/${activeJob.id}/ats?appId=${encodeURIComponent(appId)}`
        );
      } else {
        router.push(
          `/workspace/${orgSlug}/applicants?jobId=${encodeURIComponent(activeJob.id)}&appId=${encodeURIComponent(appId)}`
        );
      }
    },
    [activeJob.id, orgSlug, routeMode, router]
  );

  const handleToggleBulkSelect = React.useCallback((appId: string) => {
    setBulkSelectedIds((prev) => {
      if (prev.includes(appId)) {
        return prev.filter((id) => id !== appId);
      }
      if (prev.length >= MAX_BULK_ATS_APPLICATIONS) {
        return prev;
      }
      return [...prev, appId];
    });
  }, []);

  const handleSelectAllFiltered = React.useCallback(() => {
    setBulkSelectedIds(
      filteredApplicants.slice(0, MAX_BULK_ATS_APPLICATIONS).map((item) => item.id)
    );
  }, [filteredApplicants]);

  const handleClearBulkSelection = React.useCallback(() => {
    setBulkSelectedIds([]);
  }, []);

  const handleNextApplicant = React.useCallback(() => {
    if (filteredApplicants.length === 0) {
      return;
    }
    const currentIndex = filteredApplicants.findIndex((item) => item.id === selectedAppId);
    const nextIndex =
      currentIndex < 0 ? 0 : Math.min(filteredApplicants.length - 1, currentIndex + 1);
    const nextApplicant = filteredApplicants[nextIndex];
    if (nextApplicant && nextApplicant.id !== selectedAppId) {
      handleSelectApplicant(nextApplicant.id);
    }
  }, [filteredApplicants, selectedAppId, handleSelectApplicant]);

  const handlePrevApplicant = React.useCallback(() => {
    if (filteredApplicants.length === 0) {
      return;
    }
    const currentIndex = filteredApplicants.findIndex((item) => item.id === selectedAppId);
    const prevIndex = currentIndex <= 0 ? 0 : currentIndex - 1;
    const prevApplicant = filteredApplicants[prevIndex];
    if (prevApplicant && prevApplicant.id !== selectedAppId) {
      handleSelectApplicant(prevApplicant.id);
    }
  }, [filteredApplicants, selectedAppId, handleSelectApplicant]);

  const handleFocusStageSelect = React.useCallback(() => {
    const stageSelect = document.getElementById("ats-stage-select");
    if (stageSelect instanceof HTMLSelectElement && !stageSelect.disabled) {
      stageSelect.focus();
    }
  }, []);

  const handleOpenRejectShortcut = React.useCallback(() => {
    if (
      canManagePipeline &&
      selectedApplication &&
      selectedApplication.permissions.canReject &&
      selectedApplication.lifecycleState === "active"
    ) {
      setRejectDialogOpen(true);
    }
  }, [canManagePipeline, selectedApplication]);

  const handleToggleShortcutsHelp = React.useCallback(() => {
    setShortcutsHelpOpen((prev) => !prev);
  }, []);

  useAtsKeyboardShortcuts({
    hasOpenOverlay:
      rightSheetOpen || pipelineDialogOpen || shortcutsHelpOpen || rejectDialogOpen,
    canMutate: canManagePipeline,
    hasActiveApplicant: Boolean(
      selectedApplication && selectedApplication.lifecycleState === "active"
    ),
    onNextApplicant: handleNextApplicant,
    onPrevApplicant: handlePrevApplicant,
    onFocusStageSelect: handleFocusStageSelect,
    onOpenRejectDialog: handleOpenRejectShortcut,
    onToggleHelp: handleToggleShortcutsHelp,
  });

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
        className="flex shrink-0 flex-col items-stretch gap-2 border-b border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-2.5"
      >
        <div className="flex min-w-[260px] flex-1 flex-wrap items-center gap-2 sm:flex-nowrap sm:gap-2.5">
          <div className="flex min-w-[200px] flex-1 items-center gap-2 text-sm font-semibold text-[var(--text-primary)] xl:max-w-[400px]">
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
                    {job.title} ({t("wsFull.common.hsCount", { count: job.totalApplicantsCount })})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <Badge variant="sky" className="w-fit shrink-0 text-xs tabular-nums">
            {t("wsFull.common.hiredRatio", {
              hired: activeJob.hiredCount,
              headcount: activeJob.headcount,
            })}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={showFunnel ? "default" : "outline"}
            size="sm"
            aria-pressed={showFunnel}
            data-testid="ats-funnel-toggle"
            onClick={() => setShowFunnel((prev) => !prev)}
            className="min-h-[40px] whitespace-nowrap xl:min-h-[36px]"
          >
            <BarChart3
              className={cn(
                "h-4 w-4",
                showFunnel ? "text-current" : "text-[var(--accent-sky)]"
              )}
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>{t("ats.funnelToggle")}</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="ats-shortcuts-trigger"
            onClick={() => setShortcutsHelpOpen(true)}
            className="min-h-[40px] whitespace-nowrap xl:min-h-[36px]"
          >
            <Keyboard className="h-4 w-4 text-[var(--text-muted)]" strokeWidth={1.75} aria-hidden="true" />
            <span>{t("ats.shortcutsTrigger")}</span>
          </Button>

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

      {/* Collapsible Mini Hiring Funnel */}
      {showFunnel ? (
        <AtsHiringFunnel
          stagesWithCounts={stagesWithCounts}
          applicants={applicants}
          selectedStageId={selectedStageId}
          onSelectStage={setSelectedStageId}
        />
      ) : null}

      {/* Bulk Action Bar (HR / Admin only) */}
      {canManagePipeline ? (
        <AtsBulkActionBar
          orgSlug={orgSlug}
          jobId={activeJob.id}
          selectedIds={effectiveBulkSelectedIds}
          stagesWithCounts={stagesWithCounts}
          onClearSelection={handleClearBulkSelection}
          onCompleted={handleMutated}
        />
      ) : null}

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
            canBulkSelect={canManagePipeline}
            selectedBulkIds={effectiveBulkSelectedIds}
            onToggleBulkSelect={handleToggleBulkSelect}
            onSelectAllFiltered={handleSelectAllFiltered}
            onClearBulkSelection={handleClearBulkSelection}
            maxBulkSelection={MAX_BULK_ATS_APPLICATIONS}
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
            rejectOpen={rejectDialogOpen}
            onRejectOpenChange={setRejectDialogOpen}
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
              {t("wsFull.atsWorkspace.selectApplicantRightRail")}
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
                {t("wsFull.atsWorkspace.rightRailSheetDescription")}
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

      {/* ATS Power-User Keyboard Shortcuts Help Dialog */}
      <Dialog open={shortcutsHelpOpen} onOpenChange={setShortcutsHelpOpen}>
        <DialogContent data-testid="ats-shortcuts-dialog">
          <DialogHeader>
            <DialogTitle>{t("ats.shortcutsTitle")}</DialogTitle>
            <DialogDescription>
              {t("wsFull.atsWorkspace.shortcutsDescription")}
            </DialogDescription>
          </DialogHeader>

          <dl className="mt-4 divide-y divide-[var(--border-default)] rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] text-sm">
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
              <dt className="text-[var(--text-secondary)]">{t("ats.shortcutsNext")}</dt>
              <dd className="flex items-center gap-1.5">
                <kbd className="rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-xs font-semibold text-[var(--text-primary)]">
                  J
                </kbd>
                <span className="text-xs text-[var(--text-muted)]">/</span>
                <kbd className="rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-xs font-semibold text-[var(--text-primary)]">
                  ↓
                </kbd>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
              <dt className="text-[var(--text-secondary)]">{t("ats.shortcutsPrev")}</dt>
              <dd className="flex items-center gap-1.5">
                <kbd className="rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-xs font-semibold text-[var(--text-primary)]">
                  K
                </kbd>
                <span className="text-xs text-[var(--text-muted)]">/</span>
                <kbd className="rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-xs font-semibold text-[var(--text-primary)]">
                  ↑
                </kbd>
              </dd>
            </div>
            {canManagePipeline ? (
              <>
                <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                  <dt className="text-[var(--text-secondary)]">{t("ats.shortcutsStage")}</dt>
                  <dd>
                    <kbd className="rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-xs font-semibold text-[var(--text-primary)]">
                      S
                    </kbd>
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                  <dt className="text-[var(--text-secondary)]">{t("ats.shortcutsReject")}</dt>
                  <dd>
                    <kbd className="rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-xs font-semibold text-[var(--text-primary)]">
                      R
                    </kbd>
                  </dd>
                </div>
              </>
            ) : null}
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
              <dt className="text-[var(--text-secondary)]">{t("ats.shortcutsHelp")}</dt>
              <dd>
                <kbd className="rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-xs font-semibold text-[var(--text-primary)]">
                  ?
                </kbd>
              </dd>
            </div>
          </dl>
        </DialogContent>
      </Dialog>
    </div>
  );
}
