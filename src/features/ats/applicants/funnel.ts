import type { PipelineStageType } from "@/db/schema";
import type {
  JobPipelineStageWithCount,
  WorkspaceApplicantListItem,
} from "@/features/ats/applicants/queries";

export type HiringFunnelStepKey =
  | "total"
  | "screening"
  | "interview"
  | "offer"
  | "hired";

export interface HiringFunnelStep {
  key: HiringFunnelStepKey;
  stageType: PipelineStageType | null;
  stageId: string | null;
  count: number;
  currentCount: number;
  conversionPct: number;
  stepConversionPct: number;
}

export interface JobHiringFunnelMetrics {
  totalApplicants: number;
  viewedCount: number;
  viewedRatePct: number;
  respondedCount: number;
  respondedRatePct: number;
  steps: readonly HiringFunnelStep[];
}

function toRoundedPct(numerator: number, denominator: number): number {
  if (denominator <= 0 || numerator <= 0) {
    return 0;
  }
  return Math.min(100, Math.round((numerator / denominator) * 100));
}

function resolveApplicantFunnelRank(applicant: WorkspaceApplicantListItem): number {
  if (applicant.lifecycleState === "hired" || applicant.currentStageType === "hired") {
    return 4;
  }
  if (applicant.currentStageType === "offer" || applicant.pendingOfferId !== null) {
    return 3;
  }
  if (
    applicant.currentStageType === "interview" ||
    applicant.interviewRoundsCount > 0
  ) {
    return 2;
  }
  if (applicant.currentStageType === "screening") {
    return 1;
  }
  return 0;
}

/**
 * Computes a deterministic, zero-DB-query hiring conversion funnel from the already-loaded
 * `stagesWithCounts` and `applicants` payload for a single job.
 */
export function computeJobHiringFunnel(
  stagesWithCounts: readonly JobPipelineStageWithCount[],
  applicants: readonly WorkspaceApplicantListItem[]
): JobHiringFunnelMetrics {
  const sortedStages = [...stagesWithCounts].sort((a, b) => a.sortOrder - b.sortOrder);

  const firstStageIdByType = new Map<PipelineStageType, string>();
  const currentCountByType = new Map<PipelineStageType, number>();
  let totalStageCount = 0;

  for (const stage of sortedStages) {
    if (!firstStageIdByType.has(stage.stageType)) {
      firstStageIdByType.set(stage.stageType, stage.id);
    }
    currentCountByType.set(
      stage.stageType,
      (currentCountByType.get(stage.stageType) ?? 0) + stage.applicantCount
    );
    totalStageCount += stage.applicantCount;
  }

  let total = 0;
  let screeningCount = 0;
  let interviewCount = 0;
  let offerCount = 0;
  let hiredCount = 0;
  let viewedCount = 0;
  let respondedCount = 0;

  if (applicants.length > 0) {
    total = applicants.length;
    for (const applicant of applicants) {
      const rank = resolveApplicantFunnelRank(applicant);
      if (rank >= 1) {
        screeningCount += 1;
      }
      if (rank >= 2) {
        interviewCount += 1;
      }
      if (rank >= 3) {
        offerCount += 1;
      }
      if (rank >= 4) {
        hiredCount += 1;
      }
      if (applicant.firstViewedAt !== null) {
        viewedCount += 1;
      }
      if (applicant.firstRespondedAt !== null) {
        respondedCount += 1;
      }
    }
  } else if (totalStageCount > 0) {
    total = totalStageCount;
    hiredCount = currentCountByType.get("hired") ?? 0;
    offerCount = hiredCount + (currentCountByType.get("offer") ?? 0);
    interviewCount = offerCount + (currentCountByType.get("interview") ?? 0);
    screeningCount = interviewCount + (currentCountByType.get("screening") ?? 0);
  }

  const rawSteps: Array<{
    key: HiringFunnelStepKey;
    stageType: PipelineStageType | null;
    stageId: string | null;
    count: number;
    currentCount: number;
  }> = [
    {
      key: "total",
      stageType: null,
      stageId: null,
      count: total,
      currentCount: total,
    },
    {
      key: "screening",
      stageType: "screening",
      stageId: firstStageIdByType.get("screening") ?? null,
      count: screeningCount,
      currentCount: currentCountByType.get("screening") ?? 0,
    },
    {
      key: "interview",
      stageType: "interview",
      stageId: firstStageIdByType.get("interview") ?? null,
      count: interviewCount,
      currentCount: currentCountByType.get("interview") ?? 0,
    },
    {
      key: "offer",
      stageType: "offer",
      stageId: firstStageIdByType.get("offer") ?? null,
      count: offerCount,
      currentCount: currentCountByType.get("offer") ?? 0,
    },
    {
      key: "hired",
      stageType: "hired",
      stageId: firstStageIdByType.get("hired") ?? null,
      count: hiredCount,
      currentCount: currentCountByType.get("hired") ?? 0,
    },
  ];

  const steps: HiringFunnelStep[] = rawSteps.map((step, index) => {
    const prevStep = index > 0 ? rawSteps[index - 1] : null;
    const stepConversionPct =
      index === 0
        ? total > 0
          ? 100
          : 0
        : toRoundedPct(step.count, prevStep?.count ?? 0);

    return {
      ...step,
      conversionPct: toRoundedPct(step.count, total),
      stepConversionPct,
    };
  });

  return {
    totalApplicants: total,
    viewedCount,
    viewedRatePct: toRoundedPct(viewedCount, total),
    respondedCount,
    respondedRatePct: toRoundedPct(respondedCount, total),
    steps,
  };
}
