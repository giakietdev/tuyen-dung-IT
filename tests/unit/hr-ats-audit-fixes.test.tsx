import fs from "node:fs";
import path from "node:path";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { WorkspaceShell } from "@/components/layouts/workspace-shell";
import { AtsCvPane, formatScreeningAnswer } from "@/features/ats/components/ats-cv-pane";
import { AtsRightRail } from "@/features/ats/components/ats-right-rail";
import { AtsWorkspace, type AtsWorkspaceProps } from "@/features/ats/components/ats-workspace";
import { SentInvitesTable } from "@/features/talent-pool/components/sent-invites-table";
import type { OrgSentTalentInviteItem } from "@/features/talent-pool/schemas";
import {
  htmlToEditableMarkdown,
  plainTextToSafeHtml,
  RichTextToolbarTextarea,
} from "@/features/workspace/components/rich-text-toolbar-textarea";
import {
  TeamMembersTable,
  type TeamMemberRow,
} from "@/features/workspace/components/team-members-table";
import { JobForm, type SkillOption } from "@/features/workspace/jobs/components/job-form";
import { WorkspaceJobsTable } from "@/features/workspace/jobs/components/workspace-jobs-table";
import type {
  WorkspaceJobDetail,
  WorkspaceJobListItem,
  WorkspaceQuotaUsage,
} from "@/features/workspace/jobs/service";
import { formatSalaryInput, parseSalaryInput } from "@/features/workspace/salary-input";
import { CompanySettingsForm } from "@/features/workspace/verification/components/company-settings-form";

const mockPush = vi.fn();
const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    refresh: mockRefresh,
    replace: vi.fn(),
  }),
  usePathname: () => "/workspace/techviet",
}));

const mockCloseJobAction = vi.fn();
const mockCreateJobAction = vi.fn();
const mockUpdateJobAction = vi.fn();
const mockPublishJobAction = vi.fn();
const mockPauseJobAction = vi.fn();
const mockResumeJobAction = vi.fn();

vi.mock("@/features/workspace/jobs/actions", () => ({
  createWorkspaceJobAction: (...args: unknown[]) => mockCreateJobAction(...args),
  updateWorkspaceJobAction: (...args: unknown[]) => mockUpdateJobAction(...args),
  publishWorkspaceJobAction: (...args: unknown[]) => mockPublishJobAction(...args),
  pauseWorkspaceJobAction: (...args: unknown[]) => mockPauseJobAction(...args),
  resumeWorkspaceJobAction: (...args: unknown[]) => mockResumeJobAction(...args),
  closeWorkspaceJobAction: (...args: unknown[]) => mockCloseJobAction(...args),
}));

const mockUpdateRoleAction = vi.fn();
const mockRemoveMemberAction = vi.fn();
const mockRevokeInviteAction = vi.fn();

vi.mock("@/features/workspace/actions", () => ({
  updateOrgMemberRoleAction: (...args: unknown[]) => mockUpdateRoleAction(...args),
  removeOrgMemberAction: (...args: unknown[]) => mockRemoveMemberAction(...args),
  revokeOrgInvitationAction: (...args: unknown[]) => mockRevokeInviteAction(...args),
}));

const mockUpdateCompanyProfileAction = vi.fn();
const mockSubmitOrgForVerificationAction = vi.fn();

vi.mock("@/features/workspace/verification/actions", () => ({
  updateCompanyProfileAction: (...args: unknown[]) => mockUpdateCompanyProfileAction(...args),
  submitOrgForVerificationAction: (...args: unknown[]) => mockSubmitOrgForVerificationAction(...args),
}));

const mockSendOfferAction = vi.fn();
const mockWithdrawOfferAction = vi.fn();

vi.mock("@/features/ats/offers/actions", () => ({
  sendOfferAction: (...args: unknown[]) => mockSendOfferAction(...args),
  withdrawOfferAction: (...args: unknown[]) => mockWithdrawOfferAction(...args),
}));

vi.mock("@/features/ats/applicants/actions", () => ({
  markApplicationViewedAction: vi.fn().mockResolvedValue({ ok: true }),
  moveApplicationStageAction: vi.fn().mockResolvedValue({ ok: true }),
  rejectApplicationAction: vi.fn().mockResolvedValue({ ok: true }),
  addApplicationInternalNoteAction: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock("@/features/ats/messages/actions", () => ({
  sendWorkspaceApplicationMessageAction: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock("@/features/ats/scheduling/actions", () => ({
  createInterviewRoundAction: vi.fn().mockResolvedValue({ ok: true }),
  completeInterviewRoundAction: vi.fn().mockResolvedValue({ ok: true }),
  cancelInterviewRoundAction: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock("@/features/ats/scorecards/actions", () => ({
  getRoundScorecardsAction: vi.fn().mockResolvedValue({ ok: true }),
  submitInterviewScorecardAction: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock("@/features/talent-pool/actions", () => ({
  cancelTalentInviteAction: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock("@/hooks/use-realtime-channel", () => ({
  useRealtimeChannel: () => ({ connected: false, status: "polling" }),
}));

const JOB_ID = "11111111-1111-4111-8111-111111111111";
const STAGE_APPLIED_ID = "22222222-2222-4222-8222-222222222221";
const STAGE_SCREENING_ID = "22222222-2222-4222-8222-222222222222";
const APP_1_ID = "33333333-3333-4333-8333-333333333331";
const APP_2_ID = "33333333-3333-4333-8333-333333333332";

function buildAtsProps(overrides: Partial<AtsWorkspaceProps> = {}): AtsWorkspaceProps {
  const now = new Date("2026-08-15T08:00:00Z");
  return {
    orgSlug: "techviet",
    memberRole: "owner",
    routeMode: "job-ats",
    jobs: [
      {
        id: JOB_ID,
        organizationId: "org-1",
        title: "Senior Full-stack TypeScript Engineer",
        slug: "techviet-senior-ts",
        status: "published",
        level: "senior",
        workingForm: "hybrid",
        citySlug: "ho-chi-minh",
        headcount: 2,
        hiredCount: 0,
        publishedAt: now,
        deadlineAt: null,
        createdAt: now,
        activeApplicantsCount: 2,
        totalApplicantsCount: 2,
        unviewedApplicantsCount: 1,
        collaboratorRole: null,
      },
    ],
    activeJob: {
      id: JOB_ID,
      title: "Senior Full-stack TypeScript Engineer",
      headcount: 2,
      hiredCount: 0,
    },
    stagesWithCounts: [
      {
        id: STAGE_APPLIED_ID,
        name: "Mới ứng tuyển",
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
    ],
    applicants: [
      {
        id: APP_1_ID,
        jobId: JOB_ID,
        candidateUserId: "44444444-4444-4444-8444-444444444441",
        candidateName: "Nguyễn Minh Khoa",
        candidateEmail: "khoa@example.vn",
        candidatePhone: "0901234567",
        candidateAvatarUrl: null,
        candidateHeadline: "Senior Backend Engineer",
        candidateLevel: "senior",
        candidateYearsOfExperience: 5,
        currentStageId: STAGE_APPLIED_ID,
        currentStageName: "Mới ứng tuyển",
        currentStageType: "applied",
        lifecycleState: "active",
        source: "direct_apply",
        cvVersionNo: 1,
        cvSnapshotFilename: "khoa-cv.pdf",
        hasCvSnapshot: true,
        knockoutFailed: false,
        firstViewedAt: now,
        firstRespondedAt: now,
        rejectionReasonCode: null,
        closedAt: null,
        interviewRoundsCount: 0,
        pendingOfferId: null,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: APP_2_ID,
        jobId: JOB_ID,
        candidateUserId: "44444444-4444-4444-8444-444444444442",
        candidateName: "Trần Thị Lan",
        candidateEmail: "lan@example.vn",
        candidatePhone: null,
        candidateAvatarUrl: null,
        candidateHeadline: "Full-stack Developer",
        candidateLevel: "middle",
        candidateYearsOfExperience: 3,
        currentStageId: STAGE_SCREENING_ID,
        currentStageName: "Sàng lọc CV",
        currentStageType: "screening",
        lifecycleState: "active",
        source: "talent_invite",
        cvVersionNo: 1,
        cvSnapshotFilename: "lan-cv.pdf",
        hasCvSnapshot: true,
        knockoutFailed: false,
        firstViewedAt: null,
        firstRespondedAt: null,
        rejectionReasonCode: null,
        closedAt: null,
        interviewRoundsCount: 1,
        pendingOfferId: null,
        createdAt: now,
        updatedAt: now,
      },
    ],
    selectedApplication: {
      id: APP_1_ID,
      jobId: JOB_ID,
      jobTitle: "Senior Full-stack TypeScript Engineer",
      jobSlug: "techviet-senior-ts",
      jobStatus: "published",
      jobHeadcount: 2,
      jobHiredCount: 0,
      organizationId: "org-1",
      organizationSlug: "techviet",
      lifecycleState: "active",
      source: "direct_apply",
      knockoutFailed: false,
      cvRetentionConsent: true,
      currentStageId: STAGE_APPLIED_ID,
      currentStageName: "Mới ứng tuyển",
      currentStageType: "applied",
      firstViewedAt: now,
      firstRespondedAt: now,
      coverLetter: null,
      rejectionReasonCode: null,
      rejectionReasonLabel: null,
      rejectionNotePlain: null,
      closedAt: null,
      cvVersionNo: 1,
      hasCvSnapshot: true,
      cvSnapshotFilename: "khoa-cv.pdf",
      cvSnapshotUrl: "/api/workspace/techviet/applications/app-1/cv",
      cvPurgedAt: null,
      createdAt: now,
      updatedAt: now,
      candidate: {
        userId: "44444444-4444-4444-8444-444444444441",
        name: "Nguyễn Minh Khoa",
        email: "khoa@example.vn",
        phone: "0901234567",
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
        profileCompletenessScore: 90,
      },
      screeningAnswers: [
        {
          questionId: "q-1",
          questionText: "Bạn có sẵn sàng làm việc tại TP.HCM không?",
          answerType: "yes_no",
          isRequired: true,
          answer: "yes",
          isKnockout: true,
          knockoutExpectedAnswer: "yes",
          passedKnockout: true,
        },
        {
          questionId: "q-2",
          questionText: "Bạn có yêu cầu visa không?",
          answerType: "yes_no",
          isRequired: true,
          answer: "NO",
          isKnockout: true,
          knockoutExpectedAnswer: "no",
          passedKnockout: true,
        },
      ],
      stages: [
        {
          id: STAGE_APPLIED_ID,
          name: "Mới ứng tuyển",
          stageType: "applied",
          sortOrder: 0,
          isSystemLocked: true,
        },
        {
          id: STAGE_SCREENING_ID,
          name: "Sàng lọc CV",
          stageType: "screening",
          sortOrder: 1,
          isSystemLocked: false,
        },
      ],
      timeline: [],
      interviewRounds: [],
      offers: [],
      chat: {
        messageCount: 0,
        unreadFromCandidateCount: 0,
        lastMessageAt: null,
        isReadOnly: false,
        readOnlyAfter: null,
        canSendMessage: true,
      },
      permissions: {
        canMoveStage: true,
        canReject: true,
        canAddInternalNote: true,
        canExportCsv: true,
      },
    },
    initialScorecards: null,
    initialRounds: [],
    initialMessages: null,
    initialOffers: [],
    pipelineStages: [],
    collaborators: [],
    assignableMembers: [],
    openAvailabilitySlots: [],
    ...overrides,
  };
}

function buildSampleJob(overrides: Partial<WorkspaceJobDetail> = {}): WorkspaceJobDetail {
  const now = new Date("2026-08-10T00:00:00Z");
  return {
    id: JOB_ID,
    title: "Senior TypeScript Engineer",
    slug: "techviet-senior-ts",
    level: "senior",
    workingForm: "hybrid",
    citySlug: "ho-chi-minh",
    address: "Quận 1",
    salaryCurrency: "VND",
    salaryType: "gross",
    salaryMin: 40_000_000,
    salaryMax: 60_000_000,
    isNegotiable: false,
    benefits: [],
    descriptionHtml: "<p>Xây dựng hệ thống web chịu tải cao.</p>",
    headcount: 2,
    hiredCount: 0,
    status: "published",
    pausedByEmployer: false,
    moderationReason: null,
    publishedAt: now,
    firstPublishedAt: now,
    deadlineAt: null,
    viewsCount: 10,
    applicationsCount: 3,
    roleEditLocked: false,
    mustHaveSkillIds: [],
    niceToHaveSkillIds: [],
    screeningQuestions: [],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("WorkspaceShell audit fixes (P0-1, P1-P2-1, P1-SYS-7)", () => {
  it("constrains org switcher label, hides role badge on mobile, hides dropdown raw paths, and highlights ATS on /jobs/[id]/ats", () => {
    const scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock;

    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query === "(max-width: 1439px)",
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });

    const { container } = render(
      <WorkspaceShell
        org={{ name: "Công ty Công nghệ Siêu Dài Việt Nam JSC", slug: "techviet" }}
        memberRole="company_admin"
        currentPath={`/workspace/techviet/jobs/${JOB_ID}/ats`}
        userOrgs={[
          { name: "Công ty Công nghệ Siêu Dài Việt Nam JSC", slug: "techviet" },
          { name: "Other Org", slug: "other-org" },
        ]}
      >
        <div>ATS Content</div>
      </WorkspaceShell>,
    );

    // Auto-collapses sidebar on ATS route at < 1440px without width transition and keeps BrandMark
    const sidebar = screen.getByLabelText("Điều hướng Workspace");
    expect(sidebar.getAttribute("data-collapsed")).toBe("true");
    expect(sidebar.className).toContain("w-[64px]");
    expect(sidebar.className).not.toContain("transition-[width]");
    expect(sidebar.querySelector("svg.vn-brand")).not.toBeNull();

    // Highlights "Ứng viên (ATS)" and NOT "Tin tuyển dụng" on /jobs/[jobId]/ats
    const mobileNav = screen.getByLabelText("Điều hướng Workspace di động");
    expect(mobileNav.className).toContain("vn-no-scrollbar");
    const jobsLink = within(mobileNav).getByRole("link", { name: /Tin tuyển dụng/i });
    const atsLink = within(mobileNav).getByRole("link", { name: /Ứng viên \(ATS\)/i });
    expect(jobsLink.getAttribute("aria-current")).toBeNull();
    expect(atsLink.getAttribute("aria-current")).toBe("page");
    expect(scrollIntoViewMock).toHaveBeenCalledWith({ inline: "center", block: "nearest" });

    // Constrained org label & hidden role badge on < sm
    const orgTrigger = screen.getByRole("button", {
      name: /Công ty Công nghệ Siêu Dài Việt Nam JSC/i,
    });
    expect(orgTrigger.querySelector(".max-w-\\[155px\\]")).not.toBeNull();
    const roleBadge = screen.getByText("Company Admin");
    expect(roleBadge.className).toContain("hidden");
    expect(roleBadge.className).toContain("sm:inline-flex");

    // Dropdown switcher omits raw /workspace/other-org path
    fireEvent.click(orgTrigger);
    expect(screen.queryByText("/workspace/other-org")).toBeNull();
    expect(container.querySelector(".lucide-sparkles")).toBeNull();

    Object.defineProperty(window, "matchMedia", { writable: true, value: originalMatchMedia });
  });
});

describe("ATS Workspace, Applicant List & CV Pane fixes (P0-1, P0-6, P1-P2-1, P2-P2-6)", () => {
  it("stacks top action bar vertically on mobile and filters applicants via stage <select>", () => {
    render(<AtsWorkspace {...buildAtsProps()} />);

    const topBar = screen.getByTestId("ats-top-action-bar");
    expect(topBar.className).toContain("flex-col");
    expect(topBar.className).toContain("sm:flex-row");

    const jobSwitcher = screen.getByLabelText("Chọn vị trí tuyển dụng...");
    expect(jobSwitcher.className).toContain("flex");
    expect(jobSwitcher.className).toContain("items-center");
    expect(jobSwitcher.className).toContain("px-2.5");
    expect(jobSwitcher.className).not.toContain("appearance-none");

    const stageSelect = screen.getByLabelText("Lọc theo vòng tuyển dụng");
    expect(stageSelect.tagName).toBe("SELECT");
    expect(stageSelect.className).toContain("flex");
    expect(stageSelect.className).toContain("items-center");
    expect(stageSelect.className).toContain("px-2.5");
    expect(stageSelect.className).not.toContain("appearance-none");

    fireEvent.change(stageSelect, { target: { value: STAGE_SCREENING_ID } });
    expect(screen.getByText("Trần Thị Lan")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Nguyễn Minh Khoa/i })).toBeNull();
  });

  it("clears PDF loading overlay after 1800ms fallback, renders mobile fallback card, and localizes yes/no screening answers", () => {
    vi.useFakeTimers();
    const props = buildAtsProps();

    render(
      <AtsCvPane
        orgSlug="techviet"
        memberRole="owner"
        application={props.selectedApplication}
        onApplicationMutated={vi.fn()}
      />,
    );

    // Loading overlay present initially and cleared after 1800ms even if iframe.onLoad never fires
    expect(screen.getByTestId("pdf-loading-overlay")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1800);
    });
    expect(screen.queryByTestId("pdf-loading-overlay")).toBeNull();

    // Mobile PDF fallback card
    const mobileCard = screen.getByTestId("mobile-pdf-fallback");
    expect(mobileCard.className).toContain("md:hidden");
    expect(within(mobileCard).getByRole("link", { name: /Mở CV (ở|trong) tab mới/i })).toBeInTheDocument();
    expect(within(mobileCard).getByRole("link", { name: /Tải xuống PDF/i })).toBeInTheDocument();

    // Screening answer & expected answer localization ("yes" -> "Có", "no" -> "Không")
    expect(formatScreeningAnswer("yes")).toBe("Có");
    expect(formatScreeningAnswer("NO")).toBe("Không");
    expect(formatScreeningAnswer(true)).toBe("Có");
    expect(formatScreeningAnswer(false)).toBe("Không");
    expect(formatScreeningAnswer(null)).toBe("Chưa trả lời");
    expect(screen.getByText(/Đáp án kỳ vọng: Có/i)).toBeInTheDocument();
    expect(screen.getByText(/Đáp án kỳ vọng: Không/i)).toBeInTheDocument();
  });

  it("formats Offer salary with thousand separators, parses integer on submit, and aligns 2-col grids with items-end", async () => {
    mockSendOfferAction.mockResolvedValueOnce({ ok: true });
    const props = buildAtsProps();

    render(
      <AtsRightRail
        orgSlug="techviet"
        memberRole="owner"
        application={props.selectedApplication!}
        initialScorecards={null}
        initialRounds={[]}
        initialMessages={null}
        initialOffers={[]}
        assignableMembers={[]}
        openAvailabilitySlots={[]}
        onApplicationMutated={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("tab", { name: /Offer/i }));

    const salaryInput = screen.getByLabelText(/Mức lương đề nghị/i) as HTMLInputElement;
    fireEvent.change(salaryInput, { target: { value: "45000000" } });
    expect(salaryInput.value).toBe("45.000.000");

    const currencyGrid = screen.getByLabelText(/Đơn vị tiền tệ/i).closest(".grid");
    expect(currencyGrid?.className).toContain("items-end");

    fireEvent.click(screen.getByRole("button", { name: /Gửi Offer/i }));
    await waitFor(() => {
      expect(mockSendOfferAction).toHaveBeenCalledWith(
        "techviet",
        expect.objectContaining({
          applicationId: APP_1_ID,
          salaryAmount: 45_000_000,
        }),
      );
    });
  });
});

describe("Workspace Jobs Table, JobForm, RichTextToolbar & CompanySettingsForm (P1-P2-3/4/5, P2-P2-6)", () => {
  const sampleQuota: WorkspaceQuotaUsage = {
    activeJobsUsed: 2,
    activeJobsLimit: 5,
    monthlyPublishesUsed: 2,
    monthlyPublishesCap: 10,
    canPublishNew: true,
    canResumeExisting: true,
  };

  it("filters jobs by title and requires Dialog confirmation before closing a job", async () => {
    mockCloseJobAction.mockResolvedValueOnce({
      ok: true,
      result: { status: "closed_manual", pausedByEmployer: false },
    });

    const jobs: WorkspaceJobListItem[] = [
      buildSampleJob({ id: "job-1", title: "Senior TypeScript Engineer", status: "published" }),
      buildSampleJob({ id: "job-2", title: "Staff Go Engineer", status: "published" }),
    ];

    render(
      <WorkspaceJobsTable
        orgSlug="techviet"
        jobs={jobs}
        quota={sampleQuota}
        canWrite
      />,
    );

    const searchInput = screen.getByLabelText(/Tìm nhanh theo tiêu đề tin tuyển dụng/i);
    fireEvent.change(searchInput, { target: { value: "Go" } });
    expect(screen.getByText("Staff Go Engineer")).toBeInTheDocument();
    expect(screen.queryByText("Senior TypeScript Engineer")).toBeNull();

    // Click Đóng tin -> opens confirm dialog, action NOT called yet
    fireEvent.click(screen.getByRole("button", { name: /Đóng tin/i }));
    expect(mockCloseJobAction).not.toHaveBeenCalled();

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Xác nhận đóng tin tuyển dụng/i)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: /Xác nhận đóng tin/i }));
    await waitFor(() => {
      expect(mockCloseJobAction).toHaveBeenCalledWith("techviet", "job-2");
    });
  });

  it("converts plain-text formatting to clean HTML, preserves pasted HTML, and sanitizes XSS in Preview tab", () => {
    const converted = plainTextToSafeHtml(
      "## Trách nhiệm\n- Thiết kế **API**\n- Tối ưu DB\n\nĐoạn văn cuối <script>alert(1)</script>",
    );
    expect(converted).toContain("<h3>Trách nhiệm</h3>");
    expect(converted).toContain("<ul><li>Thiết kế <strong>API</strong></li><li>Tối ưu DB</li></ul>");
    expect(converted).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");

    const pastedHtml = "<h3>Yêu cầu</h3><ul><li>3 năm kinh nghiệm</li></ul>";
    expect(plainTextToSafeHtml(pastedHtml)).toBe(pastedHtml);

    // Stored HTML converts cleanly to editable Markdown without raw <p>/<h3>/<ul> tags
    const editable = htmlToEditableMarkdown(
      "<p>TechViet Labs là công ty SaaS &amp; Cloud.</p><h3>Yêu cầu</h3><ul><li>3 năm <strong>TypeScript</strong></li><li>PostgreSQL</li></ul>",
    );
    expect(editable).not.toContain("<p>");
    expect(editable).not.toContain("<h3>");
    expect(editable).toContain("TechViet Labs là công ty SaaS & Cloud.");
    expect(editable).toContain("## Yêu cầu");
    expect(editable).toContain("- 3 năm **TypeScript**");
    expect(plainTextToSafeHtml(editable)).toContain("<h3>Yêu cầu</h3>");
    expect(plainTextToSafeHtml(editable)).toContain("<strong>TypeScript</strong>");

    function Harness() {
      const [val, setVal] = React.useState(
        "<p>Xin chào</p><script>window.__xss=1</script><img src=x onerror=alert(1)>",
      );
      return (
        <RichTextToolbarTextarea
          id="jd-test"
          name="descriptionHtml"
          value={val}
          onChange={setVal}
        />
      );
    }

    render(<Harness />);
    fireEvent.click(screen.getByRole("tab", { name: /Xem trước/i }));
    const preview = screen.getByTestId("jd-test-preview");
    expect(preview.textContent).toContain("Xin chào");
    expect(preview.querySelector("script")).toBeNull();
    expect(preview.querySelector("img")).toBeNull();
  });

  it("formats salary inputs with thousand separators and prioritizes popular IT skills in JobForm", () => {
    expect(formatSalaryInput("35000000")).toBe("35.000.000");
    expect(parseSalaryInput("35.000.000")).toBe(35_000_000);

    const unorderedSkills: SkillOption[] = [
      { id: "s-cpp", name: "C++", canonicalSlug: "cpp", category: "language" },
      { id: "s-ts", name: "TypeScript", canonicalSlug: "typescript", category: "language" },
      { id: "s-react", name: "React", canonicalSlug: "react", category: "framework" },
    ];

    render(<JobForm orgSlug="techviet" mode="create" skillsCatalog={unorderedSkills} />);

    const minInput = screen.getByLabelText(/Lương tối thiểu/i) as HTMLInputElement;
    fireEvent.change(minInput, { target: { value: "35000000" } });
    expect(minInput.value).toBe("35.000.000");

    // TypeScript & React must appear before C++ in the sorted picker
    const pickerHtml = screen.getByLabelText(/Tìm kỹ năng trong danh mục/i)
      .closest("div")!
      .parentElement!.textContent!;
    expect(pickerHtml.indexOf("TypeScript")).toBeLessThan(pickerHtml.indexOf("React"));
    expect(pickerHtml.indexOf("React")).toBeLessThan(pickerHtml.indexOf("C++"));
  });

  it("requires confirmation Dialog before deleting company logo in CompanySettingsForm", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));

    render(
      <CompanySettingsForm
        orgSlug="techviet"
        organization={{
          id: "org-1",
          slug: "techviet",
          name: "TechViet Labs",
          logoUrl: "https://cdn.example.vn/logo.png",
          websiteUrl: null,
          citySlug: "ho-chi-minh",
          address: null,
          googleMapsUrl: null,
          companyModel: "product",
          companySize: "50_149",
          workingTime: null,
          overtimePolicy: null,
          taxCode: null,
          descriptionHtml: "<p>Công ty sản phẩm SaaS &amp; Cloud hàng đầu.</p>",
          verificationStatus: "verified",
        }}
      />,
    );

    const descInput = screen.getByLabelText(/Giới thiệu công ty/i) as HTMLTextAreaElement;
    expect(descInput.value).toBe("Công ty sản phẩm SaaS & Cloud hàng đầu.");
    expect(descInput.value).not.toContain("<p>");

    fireEvent.click(screen.getByRole("button", { name: /Gỡ logo/i }));
    expect(fetchSpy).not.toHaveBeenCalled();

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Xác nhận gỡ logo công ty/i)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: /Xác nhận gỡ logo/i }));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "/api/workspace/techviet/logo",
        expect.objectContaining({ method: "DELETE" }),
      );
    });

    fetchSpy.mockRestore();
  });
});

describe("TeamMembersTable & SentInvitesTable fixes (P1-P2-5, P2-P2-6)", () => {
  const members: TeamMemberRow[] = [
    {
      id: "m-owner",
      userId: "u-owner",
      name: "Nguyễn Owner",
      email: "owner@techviet.vn",
      role: "owner",
      workEmail: "owner@techviet.vn",
      joinedAt: "2026-08-01T00:00:00Z",
    },
    {
      id: "m-recruiter",
      userId: "u-recruiter",
      name: "Lê Recruiter",
      email: "hr@techviet.vn",
      role: "recruiter",
      workEmail: null,
      joinedAt: "2026-08-05T00:00:00Z",
    },
  ];

  it("allows owner to update role and confirm-remove non-owner while protecting last owner", async () => {
    mockUpdateRoleAction.mockResolvedValueOnce({
      ok: true,
      memberId: "m-recruiter",
      role: "company_admin",
    });
    mockRemoveMemberAction.mockResolvedValueOnce({
      ok: true,
      memberId: "m-recruiter",
    });

    render(
      <TeamMembersTable
        orgSlug="techviet"
        canManageTeam
        currentUserId="u-owner"
        currentUserRole="owner"
        membersList={members}
        pendingInvitations={[]}
      />,
    );

    // Last owner cannot be edited or removed
    expect(screen.queryByLabelText(/Đổi vai trò của Nguyễn Owner/i)).toBeNull();

    // Owner changes Recruiter -> Company Admin
    const roleSelect = screen.getByLabelText("Đổi vai trò của Lê Recruiter");
    fireEvent.change(roleSelect, { target: { value: "company_admin" } });
    await waitFor(() => {
      expect(mockUpdateRoleAction).toHaveBeenCalledWith({
        orgSlug: "techviet",
        memberId: "m-recruiter",
        role: "company_admin",
      });
    });

    // Owner clicks Xóa -> confirm dialog -> removeOrgMemberAction
    const recruiterRow = screen.getByTestId("team-member-row-m-recruiter");
    fireEvent.click(within(recruiterRow).getByRole("button", { name: /^Xóa$/i }));
    expect(mockRemoveMemberAction).not.toHaveBeenCalled();

    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /Xác nhận xóa thành viên/i }));
    await waitFor(() => {
      expect(mockRemoveMemberAction).toHaveBeenCalledWith({
        orgSlug: "techviet",
        memberId: "m-recruiter",
      });
    });
  });

  it("prevents company_admin from modifying or removing an owner", () => {
    render(
      <TeamMembersTable
        orgSlug="techviet"
        canManageTeam
        currentUserId="u-admin"
        currentUserRole="company_admin"
        membersList={members}
        pendingInvitations={[]}
      />,
    );

    expect(screen.queryByLabelText(/Đổi vai trò của Nguyễn Owner/i)).toBeNull();
    const ownerRow = screen.getByTestId("team-member-row-m-owner");
    expect(within(ownerRow).queryByRole("button", { name: /Xóa/i })).toBeNull();
  });

  it("turns accepted Talent Pool invite ATS status into a direct link to Mini-ATS", () => {
    const acceptedInvite: OrgSentTalentInviteItem = {
      id: "inv-1",
      jobId: JOB_ID,
      jobTitle: "Senior Backend Engineer",
      jobSlug: "techviet-senior-backend",
      candidateUserId: "u-cand-1",
      anonymizedLabel: "Ứng viên #A1B2",
      candidateHeadline: "Go / Kubernetes",
      candidateLevel: "senior",
      status: "accepted",
      messagePlain: "Mời bạn trao đổi vị trí Senior Backend.",
      resultingApplicationId: APP_1_ID,
      invitedByName: "HR",
      expiresAt: new Date("2026-09-01T00:00:00Z"),
      respondedAt: new Date("2026-08-16T00:00:00Z"),
      createdAt: new Date("2026-08-15T00:00:00Z"),
      contact: {
        name: "Nguyễn Văn Minh",
        email: "minh@example.vn",
        phone: "0901234567",
      },
    };

    render(<SentInvitesTable orgSlug="techviet" invites={[acceptedInvite]} />);

    const atsLink = screen.getByRole("link", { name: /Đã tạo hồ sơ ATS/i });
    expect(atsLink).toHaveAttribute(
      "href",
      `/workspace/techviet/jobs/${JOB_ID}/ats?appId=${encodeURIComponent(APP_1_ID)}`,
    );
  });
});

describe("Workspace Server Component audit invariants (P1-P2-2, P1-SYS-5, P2-P2-6)", () => {
  it("verifies workspace overview, index, and invitation page guardrails", () => {
    const overviewSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/workspace/[orgSlug]/page.tsx"),
      "utf8",
    );
    expect(overviewSrc).toContain("getVnStartOfDay");
    expect(overviewSrc).not.toContain("setUTCHours");
    expect(overviewSrc).toContain("CompanyLogo");
    expect(overviewSrc).toContain("verifiedEmailDomains.length > 0");
    expect(overviewSrc).toContain("Mở danh sách ứng viên (ATS)");
    expect(overviewSrc).toContain("Cập nhật lịch trống PV");

    const inviteSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/workspace/invitations/[token]/page.tsx"),
      "utf8",
    );
    expect(inviteSrc).toContain("BrandMark");
    expect(inviteSrc).toContain("SignOutButton");
    expect(inviteSrc).toContain("INVITATION_STATUS_LABELS");

    const indexSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/workspace/page.tsx"),
      "utf8",
    );
    expect(indexSrc).toContain("WORKSPACE_ROLE_BADGE_VARIANTS");
    expect(indexSrc).not.toContain("/workspace/{org.slug}");
  });
});
