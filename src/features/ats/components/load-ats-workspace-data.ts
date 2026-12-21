import {
  getWorkspaceApplicationDetail,
  listJobApplicants,
  type ListJobApplicantsResult,
  type WorkspaceApplicationDetail,
} from "@/features/ats/applicants/queries";
import { listWorkspaceApplicationMessages } from "@/features/ats/messages/queries";
import type { ApplicationMessagesThreadResult } from "@/features/ats/messages/schemas";
import { listWorkspaceOffers } from "@/features/ats/offers/queries";
import type { OfferDto } from "@/features/ats/offers/schemas";
import {
  listAssignableOrgMembers,
  listJobCollaborators,
  listJobPipelineStages,
  type AssignableOrgMemberItem,
  type JobCollaboratorItem,
  type JobPipelineStageItem,
} from "@/features/ats/pipeline/service";
import {
  listAvailabilitySlots,
  listJobApplicationInterviewRounds,
} from "@/features/ats/scheduling/queries";
import type {
  AvailabilitySlotItem,
  InterviewRoundItem,
} from "@/features/ats/scheduling/schemas";
import { listApplicationScorecardsSummary } from "@/features/ats/scorecards/queries";
import type { ApplicationScorecardsSummary } from "@/features/ats/scorecards/schemas";
import type { JobAccessContext } from "@/features/auth/guards";

export interface LoadedAtsWorkspaceData {
  applicantsResult: ListJobApplicantsResult;
  selectedApplication: WorkspaceApplicationDetail | null;
  initialScorecards: ApplicationScorecardsSummary | null;
  initialRounds: InterviewRoundItem[];
  initialMessages: ApplicationMessagesThreadResult | null;
  initialOffers: OfferDto[];
  pipelineStages: JobPipelineStageItem[];
  collaborators: JobCollaboratorItem[];
  assignableMembers: AssignableOrgMemberItem[];
  openAvailabilitySlots: AvailabilitySlotItem[];
}

export async function loadAtsWorkspaceData(
  jobCtx: JobAccessContext,
  requestedAppId?: string | null
): Promise<LoadedAtsWorkspaceData> {
  const isHr = jobCtx.member.role !== "hiring_manager";

  // PM-011 pool concurrency budget (<= 4 concurrent queries per batch): 3 + 2
  const [applicantsResult, pipelineStages, collaborators] = await Promise.all([
    listJobApplicants(jobCtx, jobCtx.job.id),
    listJobPipelineStages(jobCtx),
    listJobCollaborators(jobCtx),
  ]);

  const [assignableMembers, openAvailabilitySlots] = await Promise.all([
    listAssignableOrgMembers(jobCtx),
    isHr
      ? listAvailabilitySlots(jobCtx, { status: "open", from: new Date() })
      : Promise.resolve([] as AvailabilitySlotItem[]),
  ]);

  const targetAppId =
    requestedAppId && applicantsResult.applicants.some((a) => a.id === requestedAppId)
      ? requestedAppId
      : (applicantsResult.applicants[0]?.id ?? null);

  if (!targetAppId) {
    return {
      applicantsResult,
      selectedApplication: null,
      initialScorecards: null,
      initialRounds: [],
      initialMessages: null,
      initialOffers: [],
      pipelineStages,
      collaborators,
      assignableMembers,
      openAvailabilitySlots,
    };
  }

  // PM-011 pool concurrency budget (<= 4 concurrent queries per batch): 3 + 2
  const [selectedApplication, initialScorecards, initialRounds] = await Promise.all([
    getWorkspaceApplicationDetail(jobCtx, targetAppId),
    listApplicationScorecardsSummary(jobCtx, targetAppId).catch(() => null),
    listJobApplicationInterviewRounds(jobCtx, targetAppId).catch(() => [] as InterviewRoundItem[]),
  ]);

  const [initialMessages, offersResult] = await Promise.all([
    listWorkspaceApplicationMessages(jobCtx, targetAppId).catch(() => null),
    listWorkspaceOffers(jobCtx, targetAppId).catch(() => ({
      applicationId: targetAppId,
      offers: [] as OfferDto[],
      expiredCount: 0,
    })),
  ]);

  return {
    applicantsResult,
    selectedApplication,
    initialScorecards,
    initialRounds,
    initialMessages,
    initialOffers: offersResult.offers,
    pipelineStages,
    collaborators,
    assignableMembers,
    openAvailabilitySlots,
  };
}
