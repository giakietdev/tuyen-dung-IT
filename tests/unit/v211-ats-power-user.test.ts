import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { CandidateApplicationDetail } from "@/features/applications/queries";
import { ApplicationTimelineView } from "@/features/applications/components/application-timeline-view";
import { CandidateInterviewPicker } from "@/features/applications/components/candidate-interview-picker";
import { computeJobHiringFunnel } from "@/features/ats/applicants/funnel";
import type {
  JobPipelineStageWithCount,
  WorkspaceApplicantListItem,
  WorkspaceApplicationDetail,
  WorkspaceAtsJobSummary,
} from "@/features/ats/applicants/queries";
import {
  bulkMoveApplicationStageSchema,
  bulkRejectApplicationsSchema,
} from "@/features/ats/applicants/schemas";
import { AtsBulkActionBar } from "@/features/ats/components/ats-bulk-action-bar";
import { AtsHiringFunnel } from "@/features/ats/components/ats-hiring-funnel";
import { AtsWorkspace, type AtsWorkspaceProps } from "@/features/ats/components/ats-workspace";
import { resolveAtsShortcutAction } from "@/features/ats/components/use-ats-keyboard-shortcuts";
import type { ApplicationMessagesThreadResult } from "@/features/ats/messages/schemas";
import type { OfferDto } from "@/features/ats/offers/schemas";
import type {
  AssignableOrgMemberItem,
  JobPipelineStageItem,
} from "@/features/ats/pipeline/service";
import type {
  CandidateInterviewRoundItem,
  InterviewRoundItem,
} from "@/features/ats/scheduling/schemas";
import { MAX_BULK_ATS_APPLICATIONS } from "@/lib/constants";
import { buildGoogleCalendarUrl } from "@/lib/ics";

const mockPush = vi.fn();
const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    refresh: mockRefresh,
    replace: vi.fn(),
  }),
}));

const mockMoveStageAction = vi.fn();
const mockRejectAction = vi.fn();
const mockAddNoteAction = vi.fn();
const mockMarkViewedAction = vi.fn();
const mockBulkMoveStageAction = vi.fn();
const mockBulkRejectAction = vi.fn();

vi.mock("@/features/ats/applicants/actions", () => ({
  moveApplicationStageAction: (...args: unknown[]) => mockMoveStageAction(...args),
  rejectApplicationAction: (...args: unknown[]) => mockRejectAction(...args),
  addApplicationInternalNoteAction: (...args: unknown[]) => mockAddNoteAction(...args),
  markApplicationViewedAction: (...args: unknown[]) => mockMarkViewedAction(...args),
  bulkMoveApplicationStageAction: (...args: unknown[]) => mockBulkMoveStageAction(...args),
  bulkRejectApplicationsAction: (...args: unknown[]) => mockBulkRejectAction(...args),
}));

vi.mock("@/features/ats/scorecards/actions", () => ({
  submitInterviewScorecardAction: vi.fn(),
  getRoundScorecardsAction: vi.fn(),
}));

vi.mock("@/features/ats/scheduling/actions", () => ({
  createInterviewRoundAction: vi.fn(),
  completeInterviewRoundAction: vi.fn(),
  cancelInterviewRoundAction: vi.fn(),
  selectInterviewSlotOptionAction: vi.fn(),
  requestRescheduleInterviewRoundAction: vi.fn(),
}));

vi.mock("@/features/ats/messages/actions", () => ({
  sendWorkspaceApplicationMessageAction: vi.fn(),
}));

vi.mock("@/features/ats/offers/actions", () => ({
  sendOfferAction: vi.fn(),
  withdrawOfferAction: vi.fn(),
  respondToOfferAction: vi.fn(),
}));

vi.mock("@/features/ats/pipeline/actions", () => ({
  createCustomPipelineStageAction: vi.fn(),
  renamePipelineStageAction: vi.fn(),
  deleteCustomPipelineStageAction: vi.fn(),
  upsertJobCollaboratorAction: vi.fn(),
  removeJobCollaboratorAction: vi.fn(),
}));

vi.mock("@/hooks/use-realtime-channel", () => ({
  useRealtimeChannel: () => ({ mode: "polling", connected: false }),
}));

vi.mock("@/features/ai/screening-kit-actions", () => ({
  getCachedScreeningAndKitAction: vi.fn().mockResolvedValue({
    ok: true,
    data: {
      applicationId: "44444444-4444-4444-8444-444444444444",
      cvVersionNo: 1,
      cvPurged: false,
      consentRestricted: false,
      summary: null,
      interviewKit: null,
    },
  }),
  generateScreeningSummaryAction: vi.fn(),
  generateInterviewKitAction: vi.fn(),
}));

const JOB_ID = "11111111-1111-4111-8111-111111111111";
const STAGE_APPLIED_ID = "22222222-2222-4222-8222-222222222221";
const STAGE_SCREENING_ID = "22222222-2222-4222-8222-222222222222";
const STAGE_INTERVIEW_ID = "22222222-2222-4222-8222-222222222223";
const STAGE_OFFER_ID = "22222222-2222-4222-8222-222222222224";
const STAGE_HIRED_ID = "22222222-2222-4222-8222-222222222225";
const STAGE_REJECTED_ID = "22222222-2222-4222-8222-222222222226";

const APP_1_ID = "44444444-4444-4444-8444-444444444441";
const APP_2_ID = "44444444-4444-4444-8444-444444444442";
const APP_3_ID = "44444444-4444-4444-8444-444444444443";
const APP_4_ID = "44444444-4444-4444-8444-444444444444";
const APP_5_ID = "44444444-4444-4444-8444-444444444445";
const ROUND_1_ID = "66666666-6666-4666-8666-666666666661";

const NOW = new Date("2026-08-20T09:00:00.000Z");

const STAGES: JobPipelineStageWithCount[] = [
  {
    id: STAGE_APPLIED_ID,
    name: "Đã nộp",
    stageType: "applied",
    sortOrder: 0,
    isSystemLocked: true,
    applicantCount: 1,
    activeCount: 1,
  },
  {
    id: STAGE_SCREENING_ID,
    name: "Sàng lọc CV",
    stageType: "screening",
    sortOrder: 1,
    isSystemLocked: false,
    applicantCount: 1,
    activeCount: 1,
  },
  {
    id: STAGE_INTERVIEW_ID,
    name: "Phỏng vấn Kỹ thuật",
    stageType: "interview",
    sortOrder: 2,
    isSystemLocked: false,
    applicantCount: 1,
    activeCount: 1,
  },
  {
    id: STAGE_OFFER_ID,
    name: "Đề nghị Offer",
    stageType: "offer",
    sortOrder: 3,
    isSystemLocked: true,
    applicantCount: 1,
    activeCount: 1,
  },
  {
    id: STAGE_HIRED_ID,
    name: "Đã tuyển",
    stageType: "hired",
    sortOrder: 4,
    isSystemLocked: true,
    applicantCount: 1,
    activeCount: 0,
  },
  {
    id: STAGE_REJECTED_ID,
    name: "Từ chối",
    stageType: "rejected",
    sortOrder: 5,
    isSystemLocked: true,
    applicantCount: 0,
    activeCount: 0,
  },
];

function makeApplicant(
  overrides: Partial<WorkspaceApplicantListItem> & { id: string; candidateName: string }
): WorkspaceApplicantListItem {
  return {
    jobId: JOB_ID,
    candidateUserId: `user-${overrides.id}`,
    candidateEmail: `${overrides.id}@example.com`,
    candidatePhone: null,
    candidateAvatarUrl: null,
    candidateHeadline: "Senior Backend Engineer",
    candidateLevel: "senior",
    candidateYearsOfExperience: 5,
    source: "direct_apply",
    lifecycleState: "active",
    currentStageId: STAGE_APPLIED_ID,
    currentStageName: "Đã nộp",
    currentStageType: "applied",
    cvVersionNo: 1,
    cvSnapshotFilename: "cv.pdf",
    hasCvSnapshot: true,
    knockoutFailed: false,
    firstViewedAt: null,
    firstRespondedAt: null,
    rejectionReasonCode: null,
    closedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    interviewRoundsCount: 0,
    pendingOfferId: null,
    ...overrides,
  };
}

const SAMPLE_APPLICANTS: WorkspaceApplicantListItem[] = [
  makeApplicant({
    id: APP_1_ID,
    candidateName: "Nguyễn Minh Khoa",
    currentStageId: STAGE_APPLIED_ID,
    currentStageName: "Đã nộp",
    currentStageType: "applied",
    firstViewedAt: null,
    firstRespondedAt: null,
  }),
  makeApplicant({
    id: APP_2_ID,
    candidateName: "Trần Thị Lan",
    currentStageId: STAGE_SCREENING_ID,
    currentStageName: "Sàng lọc CV",
    currentStageType: "screening",
    firstViewedAt: NOW,
    firstRespondedAt: NOW,
  }),
  makeApplicant({
    id: APP_3_ID,
    candidateName: "Phạm Quốc Bảo",
    currentStageId: STAGE_INTERVIEW_ID,
    currentStageName: "Phỏng vấn Kỹ thuật",
    currentStageType: "interview",
    firstViewedAt: NOW,
    firstRespondedAt: NOW,
    interviewRoundsCount: 1,
  }),
  makeApplicant({
    id: APP_4_ID,
    candidateName: "Lê Thu Hà",
    currentStageId: STAGE_OFFER_ID,
    currentStageName: "Đề nghị Offer",
    currentStageType: "offer",
    firstViewedAt: NOW,
    firstRespondedAt: NOW,
    pendingOfferId: "offer-1",
  }),
  makeApplicant({
    id: APP_5_ID,
    candidateName: "Đỗ Gia Huy",
    lifecycleState: "hired",
    currentStageId: STAGE_HIRED_ID,
    currentStageName: "Đã tuyển",
    currentStageType: "hired",
    firstViewedAt: NOW,
    firstRespondedAt: NOW,
  }),
];

function buildWorkspaceProps(
  overrides: Partial<AtsWorkspaceProps> = {}
): AtsWorkspaceProps {
  const memberRole = overrides.memberRole ?? "owner";
  const isHr = memberRole !== "hiring_manager";

  const jobs: WorkspaceAtsJobSummary[] = [
    {
      id: JOB_ID,
      organizationId: "org-1",
      title: "Senior TypeScript Engineer",
      slug: "senior-typescript-engineer",
      status: "published",
      level: "senior",
      workingForm: "hybrid",
      citySlug: "ho-chi-minh",
      headcount: 2,
      hiredCount: 1,
      publishedAt: NOW,
      deadlineAt: null,
      createdAt: NOW,
      activeApplicantsCount: 4,
      totalApplicantsCount: 5,
      unviewedApplicantsCount: 1,
      collaboratorRole: null,
    },
  ];

  const selectedApplication: WorkspaceApplicationDetail = {
    id: APP_1_ID,
    jobId: JOB_ID,
    jobTitle: "Senior TypeScript Engineer",
    jobSlug: "senior-typescript-engineer",
    jobStatus: "published",
    jobHeadcount: 2,
    jobHiredCount: 1,
    organizationId: "org-1",
    organizationSlug: "techviet",
    source: "direct_apply",
    lifecycleState: "active",
    currentStageId: STAGE_APPLIED_ID,
    currentStageName: "Đã nộp",
    currentStageType: "applied",
    cvVersionNo: 1,
    cvSnapshotFilename: "khoa-cv.pdf",
    hasCvSnapshot: true,
    cvSnapshotUrl: `/api/workspace/techviet/applications/${APP_1_ID}/cv`,
    cvPurgedAt: null,
    coverLetter: null,
    knockoutFailed: false,
    cvRetentionConsent: true,
    firstViewedAt: NOW,
    firstRespondedAt: null,
    rejectionReasonCode: null,
    rejectionReasonLabel: null,
    rejectionNotePlain: null,
    closedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    candidate: {
      userId: "user-1",
      name: "Nguyễn Minh Khoa",
      email: "khoa@example.com",
      phone: null,
      avatarUrl: null,
      headline: "Senior Backend Engineer",
      level: "senior",
      yearsOfExperience: 5,
      bio: null,
      githubUrl: null,
      linkedinUrl: null,
      portfolioUrl: null,
      preferredCitySlug: "ho-chi-minh",
      preferredWorkingForm: "hybrid",
      expectedSalaryVndGross: 50_000_000,
      noticePeriod: "30 ngày",
      profileCompletenessScore: 85,
    },
    stages: STAGES.map(({ id, name, stageType, sortOrder, isSystemLocked }) => ({
      id,
      name,
      stageType,
      sortOrder,
      isSystemLocked,
    })),
    screeningAnswers: [],
    timeline: [],
    interviewRounds: [],
    offers: [],
    chat: {
      messageCount: 0,
      unreadFromCandidateCount: 0,
      lastMessageAt: null,
      isReadOnly: !isHr,
      readOnlyAfter: null,
      canSendMessage: isHr,
    },
    permissions: {
      canMoveStage: isHr,
      canReject: isHr,
      canAddInternalNote: true,
      canExportCsv: memberRole === "owner" || memberRole === "company_admin",
    },
  };

  const initialRounds: InterviewRoundItem[] = [
    {
      id: ROUND_1_ID,
      applicationId: APP_1_ID,
      stageId: STAGE_INTERVIEW_ID,
      roundNumber: 1,
      title: "Phỏng vấn Kỹ thuật",
      locationType: "online",
      meetingLink: "https://meet.google.com/vnit-round1",
      locationAddress: null,
      notesPlain: "Chuẩn bị trao đổi System Design.",
      status: "scheduled",
      scheduledStartAt: new Date("2026-08-25T02:00:00.000Z"),
      scheduledEndAt: new Date("2026-08-25T03:00:00.000Z"),
      icsUid: "round-1@vnitjobs.me",
      icsSequence: 1,
      minNoticeHours: 4,
      invitationExpiresAt: null,
      reminder24hSentAt: null,
      reminder2hSentAt: null,
      createdByUserId: "hr-1",
      createdAt: NOW,
      interviewers: [
        {
          userId: "hm-1",
          name: "Lê Kỹ Thuật",
          email: "hm@techviet.vn",
          avatarUrl: null,
        },
      ],
      slotOptions: [],
    },
  ];

  const initialMessages: ApplicationMessagesThreadResult = {
    applicationId: APP_1_ID,
    messages: [],
    unreadCount: 0,
    isReadOnly: !isHr,
    readOnlyReason: isHr ? null : "hiring_manager_readonly",
    readOnlyAt: null,
  };

  const initialOffers: OfferDto[] = [];
  const pipelineStages: JobPipelineStageItem[] = STAGES.map((s) => ({
    ...s,
    jobId: JOB_ID,
  }));
  const assignableMembers: AssignableOrgMemberItem[] = [];

  return {
    orgSlug: "techviet",
    memberRole,
    routeMode: "job-ats",
    jobs,
    activeJob: {
      id: JOB_ID,
      title: "Senior TypeScript Engineer",
      headcount: 2,
      hiredCount: 1,
    },
    stagesWithCounts: STAGES,
    applicants: SAMPLE_APPLICANTS,
    selectedApplication,
    initialScorecards: null,
    initialRounds,
    initialMessages,
    initialOffers,
    pipelineStages,
    collaborators: [],
    assignableMembers,
    openAvailabilitySlots: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("resolveAtsShortcutAction (pure keyboard shortcut resolver)", () => {
  const baseState = {
    hasOpenOverlay: false,
    canMutate: true,
    hasActiveApplicant: true,
  };

  it("maps J/ArrowDown, K/ArrowUp, S, R, and ? cleanly", () => {
    expect(resolveAtsShortcutAction({ key: "j" }, baseState)).toBe("next_applicant");
    expect(resolveAtsShortcutAction({ key: "J" }, baseState)).toBe("next_applicant");
    expect(resolveAtsShortcutAction({ key: "ArrowDown" }, baseState)).toBe("next_applicant");
    expect(resolveAtsShortcutAction({ key: "k" }, baseState)).toBe("prev_applicant");
    expect(resolveAtsShortcutAction({ key: "ArrowUp" }, baseState)).toBe("prev_applicant");
    expect(resolveAtsShortcutAction({ key: "s" }, baseState)).toBe("focus_stage_select");
    expect(resolveAtsShortcutAction({ key: "r" }, baseState)).toBe("open_reject_dialog");
    expect(resolveAtsShortcutAction({ key: "?", shiftKey: true }, baseState)).toBe("toggle_help");
  });

  it("ignores shortcuts inside INPUT, TEXTAREA, SELECT, or [contenteditable='true']", () => {
    for (const tagName of ["INPUT", "TEXTAREA", "SELECT"]) {
      expect(resolveAtsShortcutAction({ key: "j", target: { tagName } }, baseState)).toBeNull();
      expect(resolveAtsShortcutAction({ key: "r", target: { tagName } }, baseState)).toBeNull();
    }

    expect(
      resolveAtsShortcutAction(
        { key: "j", target: { tagName: "DIV", isContentEditable: true } },
        baseState
      )
    ).toBeNull();

    expect(
      resolveAtsShortcutAction(
        {
          key: "s",
          target: {
            tagName: "SPAN",
            getAttribute: (attr) => (attr === "contenteditable" ? "true" : null),
          },
        },
        baseState
      )
    ).toBeNull();
  });

  it("ignores shortcuts when Ctrl, Meta, or Alt modifier is held or when an overlay is open", () => {
    expect(resolveAtsShortcutAction({ key: "j", ctrlKey: true }, baseState)).toBeNull();
    expect(resolveAtsShortcutAction({ key: "k", metaKey: true }, baseState)).toBeNull();
    expect(resolveAtsShortcutAction({ key: "r", altKey: true }, baseState)).toBeNull();

    const openOverlayState = { ...baseState, hasOpenOverlay: true };
    expect(resolveAtsShortcutAction({ key: "j" }, openOverlayState)).toBeNull();
    expect(resolveAtsShortcutAction({ key: "s" }, openOverlayState)).toBeNull();
    expect(resolveAtsShortcutAction({ key: "r" }, openOverlayState)).toBeNull();
    expect(resolveAtsShortcutAction({ key: "?" }, openOverlayState)).toBeNull();
  });

  it("restricts S and R to HR mutation roles and requires an active applicant for R", () => {
    const hmState = { hasOpenOverlay: false, canMutate: false, hasActiveApplicant: true };
    expect(resolveAtsShortcutAction({ key: "j" }, hmState)).toBe("next_applicant");
    expect(resolveAtsShortcutAction({ key: "s" }, hmState)).toBeNull();
    expect(resolveAtsShortcutAction({ key: "r" }, hmState)).toBeNull();

    const closedAppState = { hasOpenOverlay: false, canMutate: true, hasActiveApplicant: false };
    expect(resolveAtsShortcutAction({ key: "s" }, closedAppState)).toBe("focus_stage_select");
    expect(resolveAtsShortcutAction({ key: "r" }, closedAppState)).toBeNull();
  });
});

describe("computeJobHiringFunnel (pure zero-DB-query funnel computation)", () => {
  it("computes monotonically non-increasing funnel steps plus CV Viewed % and Responded %", () => {
    const result = computeJobHiringFunnel(STAGES, SAMPLE_APPLICANTS);

    expect(result.totalApplicants).toBe(5);
    expect(result.viewedCount).toBe(4);
    expect(result.viewedRatePct).toBe(80);
    expect(result.respondedCount).toBe(4);
    expect(result.respondedRatePct).toBe(80);

    expect(result.steps.map((s) => ({ key: s.key, count: s.count, pct: s.conversionPct }))).toEqual([
      { key: "total", count: 5, pct: 100 },
      { key: "screening", count: 4, pct: 80 },
      { key: "interview", count: 3, pct: 60 },
      { key: "offer", count: 2, pct: 40 },
      { key: "hired", count: 1, pct: 20 },
    ]);

    expect(result.steps.find((s) => s.key === "screening")?.stageId).toBe(STAGE_SCREENING_ID);
    expect(result.steps.find((s) => s.key === "interview")?.stageId).toBe(STAGE_INTERVIEW_ID);
    expect(result.steps.find((s) => s.key === "offer")?.stageId).toBe(STAGE_OFFER_ID);
    expect(result.steps.find((s) => s.key === "hired")?.stageId).toBe(STAGE_HIRED_ID);
  });

  it("handles 0 applicants cleanly without NaN", () => {
    const result = computeJobHiringFunnel([], []);
    expect(result.totalApplicants).toBe(0);
    expect(result.viewedRatePct).toBe(0);
    expect(result.respondedRatePct).toBe(0);
    for (const step of result.steps) {
      expect(step.count).toBe(0);
      expect(step.conversionPct).toBe(0);
      expect(step.stepConversionPct).toBe(0);
    }
  });
});

describe("buildGoogleCalendarUrl (src/lib/ics.ts)", () => {
  it("builds a valid Google Calendar template URL using UTC timestamps and Asia/Ho_Chi_Minh ctz", () => {
    const url = buildGoogleCalendarUrl({
      title: "Phỏng vấn Senior Backend — Vòng 1",
      startAt: new Date("2026-08-25T02:00:00.000Z"),
      endAt: new Date("2026-08-25T03:00:00.000Z"),
      location: "https://meet.google.com/abc-defg-hij",
      details: "Trao đổi kiến trúc hệ thống.\nLiên kết: https://meet.google.com/abc-defg-hij",
    });

    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe("https://calendar.google.com/calendar/render");
    expect(parsed.searchParams.get("action")).toBe("TEMPLATE");
    expect(parsed.searchParams.get("text")).toBe("Phỏng vấn Senior Backend — Vòng 1");
    expect(parsed.searchParams.get("dates")).toBe("20260825T020000Z/20260825T030000Z");
    expect(parsed.searchParams.get("ctz")).toBe("Asia/Ho_Chi_Minh");
    expect(parsed.searchParams.get("location")).toBe("https://meet.google.com/abc-defg-hij");
    expect(parsed.searchParams.get("details")).toContain("Trao đổi kiến trúc hệ thống.");
  });

  it("caps details strictly to <= 1500 characters", () => {
    const url = buildGoogleCalendarUrl({
      title: "Interview",
      startAt: "2026-08-25T02:00:00.000Z",
      endAt: "2026-08-25T03:00:00.000Z",
      details: "x".repeat(2_500),
    });

    const parsed = new URL(url);
    const details = parsed.searchParams.get("details") ?? "";
    expect(details.length).toBeLessThanOrEqual(1_500);
    expect(details.endsWith("...")).toBe(true);
  });
});

describe("Bulk ATS Zod schemas (MAX_BULK_ATS_APPLICATIONS = 20)", () => {
  const validUuids = Array.from(
    { length: MAX_BULK_ATS_APPLICATIONS + 1 },
    (_, i) => `44444444-4444-4444-8444-${String(i + 1).padStart(12, "0")}`
  );

  it("accepts up to 20 applicationIds and rejects empty or > 20 arrays", () => {
    expect(
      bulkMoveApplicationStageSchema.safeParse({
        jobId: JOB_ID,
        applicationIds: validUuids.slice(0, MAX_BULK_ATS_APPLICATIONS),
        targetStageId: STAGE_SCREENING_ID,
      }).success
    ).toBe(true);

    expect(
      bulkMoveApplicationStageSchema.safeParse({
        jobId: JOB_ID,
        applicationIds: [],
        targetStageId: STAGE_SCREENING_ID,
      }).success
    ).toBe(false);

    expect(
      bulkMoveApplicationStageSchema.safeParse({
        jobId: JOB_ID,
        applicationIds: validUuids,
        targetStageId: STAGE_SCREENING_ID,
      }).success
    ).toBe(false);

    expect(
      bulkRejectApplicationsSchema.safeParse({
        jobId: JOB_ID,
        applicationIds: validUuids,
        rejectionReasonCode: "skills_mismatch",
      }).success
    ).toBe(false);
  });
});

describe("ATS Power-User UI (Shortcuts, Funnel, Bulk Bar, Google Calendar & Read-Receipt)", () => {
  it("supports keyboard J/K navigation, ? help dialog, Funnel stage filter, and hides bulk checkboxes from hiring_manager", () => {
    const { rerender } = render(
      React.createElement(AtsWorkspace, buildWorkspaceProps({ memberRole: "owner" }))
    );

    // J navigates to next applicant (APP_2_ID)
    fireEvent.keyDown(window, { key: "j" });
    expect(mockPush).toHaveBeenCalledWith(
      `/workspace/techviet/jobs/${JOB_ID}/ats?appId=${encodeURIComponent(APP_2_ID)}`
    );

    // ? opens Shortcuts Help dialog
    fireEvent.keyDown(window, { key: "?", shiftKey: true });
    expect(screen.getByTestId("ats-shortcuts-dialog")).toBeInTheDocument();

    // Toggle Mini Hiring Funnel and click Interview step to filter list
    fireEvent.click(screen.getByTestId("ats-funnel-toggle"));
    expect(screen.getByTestId("ats-hiring-funnel")).toBeInTheDocument();
    expect(screen.getByTestId("funnel-viewed-rate")).toHaveTextContent("80%");
    expect(screen.getByTestId("funnel-responded-rate")).toHaveTextContent("80%");

    fireEvent.click(screen.getByTestId("funnel-step-interview"));
    expect(screen.getByText("Phạm Quốc Bảo")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Trần Thị Lan/i })).toBeNull();

    // Owner sees bulk checkboxes
    expect(screen.getByTestId(`bulk-select-${APP_3_ID}`)).toBeInTheDocument();

    // Google Calendar link appears next to .ics in Interviews tab
    fireEvent.click(screen.getByRole("tab", { name: /Lịch PV/i }));
    const gcalLink = screen.getByTestId(`ats-gcal-link-${ROUND_1_ID}`);
    expect(gcalLink).toHaveAttribute(
      "href",
      expect.stringContaining("https://calendar.google.com/calendar/render")
    );

    // Hiring Manager does NOT see bulk checkboxes
    rerender(
      React.createElement(AtsWorkspace, buildWorkspaceProps({ memberRole: "hiring_manager" }))
    );
    expect(screen.queryByTestId(`bulk-select-${APP_3_ID}`)).toBeNull();
  });

  it("renders AtsHiringFunnel and calls onSelectStage when clicking a step", () => {
    const onSelectStage = vi.fn();
    render(
      React.createElement(AtsHiringFunnel, {
        stagesWithCounts: STAGES,
        applicants: SAMPLE_APPLICANTS,
        selectedStageId: null,
        onSelectStage,
      })
    );

    fireEvent.click(screen.getByTestId("funnel-step-offer"));
    expect(onSelectStage).toHaveBeenCalledWith(STAGE_OFFER_ID);
  });

  it("executes bulk move and bulk reject from AtsBulkActionBar and displays summary", async () => {
    const onBulkMoveStage = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        jobId: JOB_ID,
        targetStageId: STAGE_SCREENING_ID,
        targetStageName: "Sàng lọc CV",
        succeededIds: [APP_1_ID, APP_2_ID],
        skipped: [],
        requestedCount: 2,
      },
    });
    const onClearSelection = vi.fn();
    const onCompleted = vi.fn();

    render(
      React.createElement(AtsBulkActionBar, {
        orgSlug: "techviet",
        jobId: JOB_ID,
        selectedIds: [APP_1_ID, APP_2_ID],
        stagesWithCounts: STAGES,
        onClearSelection,
        onCompleted,
        onBulkMoveStage,
      })
    );

    fireEvent.change(screen.getByLabelText("Chuyển vòng hàng loạt..."), {
      target: { value: STAGE_SCREENING_ID },
    });
    fireEvent.click(screen.getByRole("button", { name: "Chuyển vòng" }));

    await waitFor(() => {
      expect(onBulkMoveStage).toHaveBeenCalledWith("techviet", {
        jobId: JOB_ID,
        applicationIds: [APP_1_ID, APP_2_ID],
        targetStageId: STAGE_SCREENING_ID,
      });
    });

    expect(await screen.findByTestId("ats-bulk-feedback")).toHaveTextContent(
      "Hoàn tất: thành công 2, bỏ qua 0 hồ sơ."
    );
    expect(onClearSelection).toHaveBeenCalledTimes(1);
    expect(onCompleted).toHaveBeenCalledTimes(1);
  });

  it("renders Read-Receipt status card on ApplicationTimelineView and Google Calendar link on CandidateInterviewPicker", () => {
    const appDetail: CandidateApplicationDetail = {
      id: APP_1_ID,
      jobId: JOB_ID,
      jobSlug: "senior-typescript-engineer",
      jobTitle: "Senior TypeScript Engineer",
      jobLevel: "senior",
      jobWorkingForm: "hybrid",
      jobCitySlug: "ho-chi-minh",
      salarySummary: "45 – 65 triệu (Gross)",
      organizationId: "org-1",
      organizationName: "TechViet Labs",
      organizationSlug: "techviet-labs",
      organizationLogoUrl: null,
      source: "direct_apply",
      lifecycleState: "active",
      currentStageId: STAGE_SCREENING_ID,
      currentStageName: "Sàng lọc CV",
      currentStageType: "screening",
      cvSourceId: "cv-1",
      cvVersionNo: 1,
      cvSnapshotFilename: "cv.pdf",
      hasCvSnapshot: true,
      cvSnapshotDownloadUrl: `/api/candidate/applications/${APP_1_ID}/cv`,
      coverLetter: null,
      cvRetentionConsent: false,
      knockoutFailed: false,
      firstViewedAt: new Date("2026-08-20T09:15:00.000Z"),
      firstRespondedAt: new Date("2026-08-21T03:00:00.000Z"),
      rejectionReasonCode: null,
      rejectionNotePlain: null,
      closedAt: null,
      createdAt: NOW,
      updatedAt: NOW,
      canSwapCv: false,
      canWithdraw: true,
      latestEventType: "application_viewed",
      latestEventAt: new Date("2026-08-20T09:15:00.000Z"),
      screeningAnswers: [],
      events: [],
    };

    const round: CandidateInterviewRoundItem = {
      id: ROUND_1_ID,
      applicationId: APP_1_ID,
      roundNumber: 1,
      title: "Phỏng vấn Kỹ thuật",
      locationType: "online",
      meetingLink: "https://meet.google.com/vnit-round1",
      locationAddress: null,
      notesPlain: null,
      status: "scheduled",
      scheduledStartAt: new Date("2026-08-25T02:00:00.000Z"),
      scheduledEndAt: new Date("2026-08-25T03:00:00.000Z"),
      icsUid: "round-1@vnitjobs.me",
      icsSequence: 1,
      minNoticeHours: 4,
      invitationExpiresAt: null,
      createdAt: NOW,
      interviewers: [{ userId: "hm-1", name: "Lê Kỹ Thuật", avatarUrl: null }],
      slotOptions: [],
    };

    render(
      React.createElement(ApplicationTimelineView, {
        application: appDetail,
        availableCvs: [],
        interviewRounds: [round],
      })
    );

    expect(screen.getByTestId("application-read-receipt-card")).toBeInTheDocument();
    expect(screen.getByTestId("read-receipt-status-badge")).toHaveTextContent("NTD đã xem CV");
    expect(screen.getByTestId("read-receipt-first-viewed")).not.toHaveTextContent("Chưa ghi nhận");
    expect(screen.getByTestId("read-receipt-first-responded")).not.toHaveTextContent("Chưa ghi nhận");

    const candidateGcalLink = screen.getByTestId(`candidate-gcal-link-${ROUND_1_ID}`);
    expect(candidateGcalLink).toHaveAttribute(
      "href",
      expect.stringContaining("dates=20260825T020000Z%2F20260825T030000Z")
    );

    cleanup();

    render(
      React.createElement(CandidateInterviewPicker, {
        rounds: [round],
        jobTitle: "Senior TypeScript Engineer",
        organizationName: "TechViet Labs",
      })
    );
    expect(screen.getByTestId(`candidate-gcal-link-${ROUND_1_ID}`)).toBeInTheDocument();
  });
});
