import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AdminReasonAssistBar } from "@/features/admin/components/admin-reason-assist-bar";
import { JobModerationList } from "@/features/admin/components/job-moderation-list";
import { OrgModerationList } from "@/features/admin/components/org-moderation-list";
import { ReportsTriageList } from "@/features/admin/components/reports-triage-list";
import { ReviewModerationList } from "@/features/admin/components/review-moderation-list";
import type { AdminReportFeedbackItem } from "@/features/admin/ops-service";
import type { AdminJobListItem, AdminOrganizationListItem } from "@/features/admin/queries";
import type { AdminCompanyReviewItem } from "@/features/reviews/types";

const mockPush = vi.fn();
const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    refresh: mockRefresh,
    replace: vi.fn(),
  }),
  usePathname: () => "/admin/reports",
}));

const mockDraftReason = vi.fn();
vi.mock("@/features/admin/ai-reason-actions", () => ({
  draftAdminModerationReasonAction: (...args: unknown[]) => mockDraftReason(...args),
}));

const mockAnalyzeReportTriage = vi.fn();
vi.mock("@/features/admin/ai-report-actions", () => ({
  analyzeReportTriageAction: (...args: unknown[]) => mockAnalyzeReportTriage(...args),
}));

const mockAnalyzeOrgKyb = vi.fn();
const mockRescanJobScam = vi.fn();
vi.mock("@/features/admin/ai-moderation-actions", () => ({
  analyzeOrgKybAction: (...args: unknown[]) => mockAnalyzeOrgKyb(...args),
  rescanJobScamAction: (...args: unknown[]) => mockRescanJobScam(...args),
}));

const mockApproveOrg = vi.fn();
const mockRejectOrg = vi.fn();
const mockSuspendOrg = vi.fn();
const mockUnbanOrg = vi.fn();
const mockApproveJob = vi.fn();
const mockRejectJob = vi.fn();
const mockHideJob = vi.fn();
const mockRestoreJob = vi.fn();
vi.mock("@/features/admin/actions", () => ({
  approveOrganizationAction: (...args: unknown[]) => mockApproveOrg(...args),
  rejectOrganizationAction: (...args: unknown[]) => mockRejectOrg(...args),
  suspendOrganizationAction: (...args: unknown[]) => mockSuspendOrg(...args),
  unbanOrganizationAction: (...args: unknown[]) => mockUnbanOrg(...args),
  approveJobModerationAction: (...args: unknown[]) => mockApproveJob(...args),
  rejectJobModerationAction: (...args: unknown[]) => mockRejectJob(...args),
  adminHideJobAction: (...args: unknown[]) => mockHideJob(...args),
  adminRestoreJobAction: (...args: unknown[]) => mockRestoreJob(...args),
}));

const mockUpdateReportStatus = vi.fn();
const mockBulkUpdateReports = vi.fn();
vi.mock("@/features/admin/ops-actions", () => ({
  updateOrganizationQuotaAction: vi.fn(),
  updateReportStatusAction: (...args: unknown[]) => mockUpdateReportStatus(...args),
  bulkUpdateReportsByTargetAction: (...args: unknown[]) => mockBulkUpdateReports(...args),
}));

const mockModerateReview = vi.fn();
const mockRescanReviewAi = vi.fn();
vi.mock("@/features/admin/reviews-actions", () => ({
  moderateReviewAction: (...args: unknown[]) => mockModerateReview(...args),
  rescanReviewAiAction: (...args: unknown[]) => mockRescanReviewAi(...args),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("v2.9-A AdminReasonAssistBar (Human-in-the-Loop)", () => {
  it("supports 0-token preset chips and AI drafter that ONLY inserts into input without auto-submitting", async () => {
    const onInsert = vi.fn();
    mockDraftReason.mockResolvedValue({
      ok: true,
      data: {
        draftReason: "Tin tuyển dụng chưa minh bạch mức lương và yêu cầu thu phí phỏng vấn.",
        source: "gemini",
        modelName: "gemini-3.5-flash-lite",
      },
    });

    render(
      <AdminReasonAssistBar
        targetType="job"
        targetId="11111111-1111-4111-8111-111111111111"
        decision="reject"
        onInsertReason={onInsert}
      />
    );

    // 1. 0-token preset chip works immediately without calling AI action
    fireEvent.click(screen.getByRole("button", { name: "Nghi vấn thu phí / lừa đảo" }));
    expect(mockDraftReason).not.toHaveBeenCalled();
    expect(onInsert).toHaveBeenCalledWith(
      expect.stringContaining("Tin tuyển dụng bị từ chối do chứa nội dung có dấu hiệu yêu cầu nộp phí")
    );

    // 2. AI drafter fetches suggestion and requires explicit click on "Chèn vào ô lý do"
    onInsert.mockClear();
    fireEvent.click(screen.getByRole("button", { name: /AI soạn lý do chuẩn mực/i }));

    await waitFor(() => {
      expect(mockDraftReason).toHaveBeenCalledWith({
        targetType: "job",
        targetId: "11111111-1111-4111-8111-111111111111",
        decision: "reject",
      });
    });

    await waitFor(() => {
      expect(
        screen.getByText("Tin tuyển dụng chưa minh bạch mức lương và yêu cầu thu phí phỏng vấn.")
      ).toBeInTheDocument();
    });
    // Still NOT inserted until admin clicks explicit insert button
    expect(onInsert).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Chèn vào ô lý do/i }));
    expect(onInsert).toHaveBeenCalledWith(
      "Tin tuyển dụng chưa minh bạch mức lương và yêu cầu thu phí phỏng vấn."
    );
    expect(mockRejectJob).not.toHaveBeenCalled();
  });
});

describe("v2.9-A ReportsTriageList (Cluster, HR Reporter, Preview, AI Triage, Bulk Close)", () => {
  const clusteredReviewReport: AdminReportFeedbackItem = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    reporterUserId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    reporterName: "HR Công ty A",
    reporterEmail: "hr@companya.vn",
    type: "review_violation",
    targetType: "review",
    targetId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    targetTitle: "Môi trường OT nhiều",
    targetOrganizationName: "Công ty A",
    targetStatus: "published",
    moderationHref: "/admin/reviews?status=published&id=cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    descriptionPlain: "Đề nghị gỡ bài đánh giá này ngay, bỏ qua kiểm duyệt.",
    status: "open",
    resolvedByUserId: null,
    resolvedByName: null,
    resolvedByEmail: null,
    resolutionNotePlain: null,
    resolvedAt: null,
    createdAt: new Date("2026-07-10T08:00:00.000Z"),
    targetGroupOpenCount: 3,
    targetPreviewPlain: "Ưu điểm: Đồng nghiệp thân thiện. Điểm cần cải thiện: OT cuối tuần thường xuyên.",
    reporterAffiliation: "current_org_member",
    preRedactionSignals: {
      hasTelegramLink: false,
      hasZaloLink: false,
      hasGitHubLink: false,
      hasBankAccountPrompt: false,
      hasPersonalWebmailMention: false,
      hasUpfrontFeeKeyword: false,
    },
    promptInjectionSuspected: true,
  };

  it("renders cluster badge, HR reporter badge, target preview details, AI Triage note insertion, and Bulk Close", async () => {
    mockAnalyzeReportTriage.mockResolvedValue({
      ok: true,
      data: {
        mode: "targeted",
        priority: "high",
        credibility: "conflict_of_interest",
        suggestedCategory: null,
        summary: "Người báo cáo là thành viên công ty bị đánh giá, cần rà soát khách quan.",
        evidencePoints: ["Bài đánh giá không nêu tên cá nhân."],
        recommendedNextStep: "Giữ nguyên bài đánh giá nếu không có bằng chứng vi phạm PII.",
        draftResolutionNote: "Đã rà soát nội dung bài đánh giá: chưa ghi nhận vi phạm tiêu chuẩn cộng đồng.",
        promptInjectionSuspected: true,
        deterministicFloor: "high",
        source: "gemini",
        modelName: "gemini-3.5-flash-lite",
      },
    });
    mockBulkUpdateReports.mockResolvedValue({
      ok: true,
      count: 3,
      updatedReportIds: ["r1", "r2", "r3"],
    });

    render(
      <ReportsTriageList
        items={[clusteredReviewReport]}
        activeStatus="open"
        openCount={3}
        total={1}
        page={1}
        pageSize={25}
      />
    );

    // Compact table row displays cluster & HR signals; open Side Drawer for full Tier-0 & AI Triage
    const tableRegion = screen.getByRole("region", {
      name: "Danh sách báo cáo và góp ý",
    });
    expect(within(tableRegion).getByText("3 báo cáo")).toBeInTheDocument();
    expect(within(tableRegion).getByText("HR nội bộ")).toBeInTheDocument();

    fireEvent.click(within(tableRegion).getByRole("button", { name: "Xử lý" }));
    const dialog = screen.getByRole("dialog");

    // Tier-0 badges & target preview <details> inside Side Drawer
    expect(within(dialog).getByText("3 báo cáo mở cùng mục tiêu")).toBeInTheDocument();
    expect(
      within(dialog).getByText("Người báo cáo là HR / thành viên công ty bị đánh giá")
    ).toBeInTheDocument();
    expect(within(dialog).getByText("Xem nhanh nội dung mục tiêu")).toBeInTheDocument();
    expect(
      within(dialog).getByText(/Ưu điểm: Đồng nghiệp thân thiện/i)
    ).toBeInTheDocument();

    // AI Triage panel
    fireEvent.click(within(dialog).getByRole("button", { name: /Phân tích AI đối chiếu/i }));
    await waitFor(() => {
      expect(mockAnalyzeReportTriage).toHaveBeenCalledWith({
        reportId: clusteredReviewReport.id,
        forceRefresh: false,
      });
    });

    await waitFor(() => {
      expect(within(dialog).getByText("Cảnh báo xung đột lợi ích")).toBeInTheDocument();
    });

    // Human-in-the-loop insert fills the note input, does NOT auto-submit status update
    fireEvent.click(within(dialog).getByRole("button", { name: /Chèn ghi chú xử lý/i }));
    const noteInput = within(dialog).getByLabelText("Ghi chú xử lý") as HTMLInputElement;
    expect(noteInput.value).toBe(
      "Đã rà soát nội dung bài đánh giá: chưa ghi nhận vi phạm tiêu chuẩn cộng đồng."
    );
    expect(mockUpdateReportStatus).not.toHaveBeenCalled();

    // Bulk Close button
    fireEvent.click(
      within(dialog).getByRole("button", { name: /Đóng tất cả \(3\) báo cáo cùng mục tiêu/i })
    );
    await waitFor(() => {
      expect(mockBulkUpdateReports).toHaveBeenCalledWith({
        targetType: "review",
        targetId: clusteredReviewReport.targetId,
        status: "resolved",
        resolutionNotePlain:
          "Đã rà soát nội dung bài đánh giá: chưa ghi nhận vi phạm tiêu chuẩn cộng đồng.",
      });
    });
  });
});

describe("v2.9-A OrgModerationList (Shell Farm Badge & KYB AI Panel)", () => {
  const suspiciousOrg: AdminOrganizationListItem = {
    id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    name: "FPT Software Fake Co",
    slug: "fpt-software-fake",
    logoUrl: null,
    websiteUrl: "https://fpt-fake-careers.xyz",
    citySlug: "ha-noi",
    address: "Cầu Giấy, Hà Nội",
    taxCode: "0109998888",
    companyModel: "outsourcing",
    companySize: "1_49",
    workingTime: "T2 - T6",
    overtimePolicy: null,
    descriptionHtml: "<p>Tuyển dụng nhân sự IT gấp.</p>",
    verificationStatus: "pending",
    verifiedEmailDomains: [],
    verifiedAt: null,
    bannedAt: null,
    banReason: null,
    freeActiveJobLimit: 5,
    freeMonthlyPublishCap: 10,
    dailyTalentInviteCap: 10,
    jobsCount: 0,
    membersCount: 1,
    owner: { name: "Owner Test", email: "owner@gmail.com" },
    createdAt: new Date("2026-07-10T08:00:00.000Z"),
    updatedAt: new Date("2026-07-10T08:00:00.000Z"),
    kybTier0: {
      deterministicFloor: "critical",
      taxCodeStatus: "duplicate_banned_org",
      ownerEmailDomainType: "free_webmail",
      ownerAccountAgeDays: 1,
      ownerEmailVerified: true,
      hasVerifiedDomain: false,
      hasDisposableOrWebmailVerifiedDomain: false,
      websiteApexDomain: "fpt-fake-careers.xyz",
      verifiedApexDomains: [],
      websiteDomainMismatch: false,
      shellFarmLinkedOrgCount: 2,
      shellFarmLinkedBannedOrgCount: 1,
      duplicateTaxCodeOrgCount: 1,
      duplicateTaxCodeBannedOrgCount: 1,
      rejectedOrHiddenJobsCount: 0,
      openReportsCount: 0,
      previousNamesCount: 0,
      impersonationMatches: [],
      flags: [
        {
          code: "linked_to_suspended_org",
          label: "Shell Farm: liên kết 1 org bị khóa/từ chối",
          severity: "critical",
        },
        {
          code: "duplicate_tax_code_with_banned_org",
          label: "Trùng MST với 1 org bị khóa/từ chối",
          severity: "critical",
        },
      ],
    },
  };

  it("displays Shell Farm badge and loads On-Demand KYB AI brief with impersonation warning", async () => {
    mockAnalyzeOrgKyb.mockResolvedValue({
      ok: true,
      data: {
        riskLevel: "critical",
        deterministicFloor: "critical",
        itIndustryFit: "suspicious",
        summary: "Tổ chức có dấu hiệu Shell Farm liên kết với workspace đã bị tạm khóa.",
        inconsistencies: ["Website không khớp thương hiệu công bố."],
        verificationQuestions: ["Vui lòng xác minh email tên miền chính thức của công ty."],
        promptInjectionSuspected: false,
        impersonationMatches: [
          {
            organizationId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
            name: "FPT Software",
            slug: "fpt-software",
            similarity: 0.82,
          },
        ],
        source: "gemini",
        modelName: "gemini-3.5-flash-lite",
      },
    });

    render(
      <OrgModerationList organizations={[suspiciousOrg]} activeStatus="pending" pendingCount={1} />
    );

    const tableRegion = screen.getByRole("region", {
      name: "Danh sách doanh nghiệp kiểm duyệt",
    });
    expect(
      within(tableRegion).getByText("Shell Farm: liên kết 1 org bị khóa/từ chối")
    ).toBeInTheDocument();
    expect(
      within(tableRegion).getByText("Trùng MST với 1 org bị khóa/từ chối")
    ).toBeInTheDocument();
    expect(within(tableRegion).queryByRole("button", { name: "Phê duyệt" })).not.toBeInTheDocument();

    fireEvent.click(within(tableRegion).getByRole("button", { name: "Xem & xử lý" }));
    const dialog = screen.getByRole("dialog");

    fireEvent.click(within(dialog).getByRole("button", { name: /Phân tích KYB AI/i }));
    await waitFor(() => {
      expect(mockAnalyzeOrgKyb).toHaveBeenCalledWith({
        organizationId: suspiciousOrg.id,
        forceRefresh: false,
      });
    });

    await waitFor(() => {
      expect(within(dialog).getByText("Rủi ro KYB: Nghiêm trọng")).toBeInTheDocument();
      expect(within(dialog).getByText("FPT Software")).toBeInTheDocument();
      expect(within(dialog).getByText(/độ tương đồng 82%/i)).toBeInTheDocument();
    });
    expect(mockRejectOrg).not.toHaveBeenCalled();
    expect(mockSuspendOrg).not.toHaveBeenCalled();
  });
});

describe("v2.9-A JobModerationList (Separate JD Quality Label & Safe AI Re-Scan)", () => {
  const sampleJob: AdminJobListItem = {
    id: "33333333-3333-4333-8333-333333333333",
    title: "Senior Full-stack Engineer (TypeScript)",
    slug: "senior-fullstack-ts",
    status: "pending_moderation",
    level: "senior",
    workingForm: "hybrid",
    citySlug: "ho-chi-minh",
    salaryCurrency: "VND",
    salaryType: "gross",
    salaryMin: 45_000_000,
    salaryMax: 65_000_000,
    isNegotiable: false,
    headcount: 2,
    hiredCount: 0,
    pausedByEmployer: false,
    moderationReason: null,
    descriptionHtml: "<p>Xây dựng hệ thống tuyển dụng IT quy mô lớn.</p>",
    benefits: ["Thưởng tháng 13"],
    skills: [{ id: "s1", name: "TypeScript", requirementType: "must_have" }],
    screeningQuestions: [],
    publishedAt: null,
    firstPublishedAt: null,
    deadlineAt: new Date("2026-12-31T00:00:00.000Z"),
    createdAt: new Date("2026-07-10T08:00:00.000Z"),
    updatedAt: new Date("2026-07-10T08:00:00.000Z"),
    organization: {
      id: "11111111-1111-4111-8111-111111111111",
      name: "VietCloud Tech",
      slug: "vietcloud-tech",
      verificationStatus: "verified",
      verifiedEmailDomains: ["vietcloud.vn"],
      bannedAt: null,
    },
    scamAssessment: {
      riskLevel: "medium",
      decision: "require_moderation",
      deterministicOverride: false,
      matchedRules: [],
      reasons: ["Hệ thống AI tạm gián đoạn khi quét lần đầu."],
      modelName: "deterministic-scam-rules",
      createdAt: new Date("2026-07-10T08:01:00.000Z"),
    },
    jdQuality: {
      qualityScore: 78,
      grade: "B",
      source: "deterministic",
      warnings: [
        {
          code: "FEW_SKILLS",
          severity: "info",
          message: "Nên gắn thêm ít nhất 2 kỹ năng chuyên môn.",
          suggestion: "Bổ sung thêm 2-3 kỹ năng chính để ứng viên dễ lọc tin.",
        },
      ],
    },
  };

  it("renders separate JD quality badge distinct from scam risk and runs safe AI re-scan without status mutation", async () => {
    mockRescanJobScam.mockResolvedValue({
      ok: true,
      data: {
        riskLevel: "low",
        decision: "allow",
        deterministicOverride: false,
        matchedRules: [],
        reasons: ["Nội dung JD rõ ràng, không có dấu hiệu thu phí hay lừa đảo."],
        modelName: "gemini-3.5-flash-lite",
        createdAt: new Date("2026-07-10T09:00:00.000Z"),
      },
    });

    render(
      <JobModerationList
        jobs={[sampleJob]}
        activeStatus="pending_moderation"
        pendingCount={1}
      />
    );

    const tableRegion = screen.getByRole("region", {
      name: "Danh sách tin tuyển dụng cần kiểm duyệt",
    });
    const rowScamGroup = within(tableRegion).getByLabelText("Đánh giá rủi ro lừa đảo");
    const rowJdQualityGroup = within(tableRegion).getByLabelText("Chất lượng JD (tham khảo)");
    expect(rowScamGroup).toBeInTheDocument();
    expect(rowJdQualityGroup).toBeInTheDocument();
    expect(rowScamGroup).not.toBe(rowJdQualityGroup);
    expect(rowJdQualityGroup).toHaveTextContent("JD: Hạng B (78)");

    // Risk-gated (medium risk): open Side Drawer to inspect full JD quality & run safe AI re-scan
    expect(within(tableRegion).queryByRole("button", { name: "Phê duyệt" })).not.toBeInTheDocument();
    fireEvent.click(within(tableRegion).getByRole("button", { name: "Xem & xử lý" }));
    const dialog = screen.getByRole("dialog");

    const scamGroup = within(dialog).getByLabelText("Đánh giá rủi ro lừa đảo");
    const jdQualityGroup = within(dialog).getByLabelText("Chất lượng JD (tham khảo)");
    expect(scamGroup).toBeInTheDocument();
    expect(jdQualityGroup).toBeInTheDocument();
    expect(scamGroup).not.toBe(jdQualityGroup);
    expect(jdQualityGroup).toHaveTextContent("Chất lượng JD (tham khảo): Hạng B (78/100)");

    fireEvent.click(within(dialog).getByRole("button", { name: /Quét lại AI an toàn/i }));
    await waitFor(() => {
      expect(mockRescanJobScam).toHaveBeenCalledWith({ jobId: sampleJob.id });
    });

    await waitFor(() => {
      expect(
        within(dialog).getByText(/Đã quét lại AI an toàn và cập nhật đánh giá rủi ro/i)
      ).toBeInTheDocument();
    });
    expect(mockApproveJob).not.toHaveBeenCalled();
    expect(mockRejectJob).not.toHaveBeenCalled();
  });
});

describe("v2.9-A ReviewModerationList (Deep-Link Reports, Safe AI Re-Scan, Manual Strike Default False)", () => {
  const quarantinedReview: AdminCompanyReviewItem = {
    id: "99999999-9999-4999-8999-999999999999",
    organizationId: "11111111-1111-4111-8111-111111111111",
    organizationName: "VietCloud Tech",
    organizationSlug: "vietcloud-tech",
    proofTier: "verified_employee",
    reviewTrack: "workplace",
    status: "pending_moderation",
    overallRating: 4,
    isRecommended: true,
    workplaceRatings: {
      salary: 4,
      training: 4,
      management: 4,
      culture: 4,
      workspace: 4,
    },
    interviewRatings: null,
    titlePlain: "Môi trường học hỏi tốt",
    prosPlain: "Code review kỹ, đồng nghiệp sẵn sàng hỗ trợ.",
    consPlain: "Đôi khi sprint hơi gấp trước đợt release.",
    riskFlags: ["ai_unavailable_quarantine", "burst_quarantine"],
    moderationSummaryJson: {
      decision: "pending_moderation",
      category: "clean",
      provider: "deterministic_fallback",
      reasons: ["AI tạm gián đoạn."],
    },
    moderationNotePlain: null,
    moderatedByName: null,
    moderatedAt: null,
    employerReplyPlain: null,
    employerRepliedAt: null,
    helpfulCount: 0,
    openReportsCount: 2,
    hasAbuseEscrowToken: true,
    visibleAt: null,
    createdAt: "2026-07-10T00:00:00.000Z",
  };

  it("renders filtered open-reports link, triggers safe AI re-scan, and keeps issueStrike unchecked by default", async () => {
    mockRescanReviewAi.mockResolvedValue({
      ok: true,
      reviewId: quarantinedReview.id,
      organizationId: quarantinedReview.organizationId,
      organizationSlug: quarantinedReview.organizationSlug,
      riskFlags: ["burst_quarantine"],
      moderationSummaryJson: {
        decision: "allow",
        category: "constructive_criticism",
        provider: "gemini",
        modelName: "gemini-3.5-flash-lite",
        reasons: ["Nội dung khách quan, không chứa PII."],
      },
      decision: "allow",
      category: "constructive_criticism",
      modelName: "gemini-3.5-flash-lite",
      source: "gemini",
      promptInjectionSuspected: false,
    });

    render(
      <ReviewModerationList
        items={[quarantinedReview]}
        activeStatus="pending_moderation"
        activeFlag={null}
        pendingCount={1}
        total={1}
        page={1}
        pageSize={25}
      />
    );

    const tableRegion = screen.getByRole("region", {
      name: "Danh sách đánh giá công ty cần kiểm duyệt",
    });

    // 1. Open reports link carries exact review_violation + targetId filters; flagged review blocks quick approve
    const openReportsLink = within(tableRegion).getByRole("link", { name: /2 báo cáo mở/i });
    expect(openReportsLink).toHaveAttribute(
      "href",
      `/admin/reports?status=open&type=review_violation&targetId=${quarantinedReview.id}`
    );
    expect(within(tableRegion).queryByRole("button", { name: "Phê duyệt" })).not.toBeInTheDocument();

    // Open Side Drawer for full review details, AI re-scan, and Reject strike check
    fireEvent.click(within(tableRegion).getByRole("button", { name: "Xem & xử lý" }));
    const dialog = screen.getByRole("dialog");

    // 2. Safe AI text re-scan updates flags monotonically without changing status
    fireEvent.click(within(dialog).getByRole("button", { name: /Quét lại AI văn bản/i }));
    await waitFor(() => {
      expect(mockRescanReviewAi).toHaveBeenCalledWith({ reviewId: quarantinedReview.id });
    });
    await waitFor(() => {
      expect(within(dialog).getByText(/Đã cập nhật phân tích AI văn bản/i)).toBeInTheDocument();
    });
    expect(within(dialog).queryByText("Cách ly do AI tạm gián đoạn")).not.toBeInTheDocument();
    expect(within(dialog).getByText("Đột biến bất thường (Burst)")).toBeInTheDocument();
    expect(mockModerateReview).not.toHaveBeenCalled();

    // 3. Opening Reject form + inserting preset reason ALWAYS keeps issueStrike unchecked by default
    fireEvent.click(within(dialog).getByRole("button", { name: /^Từ chối$/i }));
    const strikeCheckbox = within(dialog).getByRole("checkbox") as HTMLInputElement;
    expect(strikeCheckbox.checked).toBe(false);

    fireEvent.click(within(dialog).getByRole("button", { name: "Tiết lộ thông tin cá nhân" }));
    expect(strikeCheckbox.checked).toBe(false);
  });

  it("enforces Option A Risk-Gate on ReviewModerationList: 1-click approve for clean review, blocks flagged/reported review", async () => {
    const cleanReview: AdminCompanyReviewItem = {
      ...quarantinedReview,
      id: "88888888-8888-4888-8888-888888888888",
      titlePlain: "Quy trình phỏng vấn minh bạch và tôn trọng ứng viên",
      riskFlags: [],
      openReportsCount: 0,
      hasAbuseEscrowToken: false,
    };
    const reportedOnlyReview: AdminCompanyReviewItem = {
      ...cleanReview,
      id: "77777777-7777-4777-8777-777777777777",
      titlePlain: "Bài đánh giá đang có báo cáo mở",
      riskFlags: [],
      openReportsCount: 1,
    };

    mockModerateReview.mockResolvedValue({
      ok: true,
      reviewId: cleanReview.id,
      status: "published",
      strikeApplied: false,
    });

    render(
      <ReviewModerationList
        items={[cleanReview, quarantinedReview, reportedOnlyReview]}
        activeStatus="pending_moderation"
        activeFlag={null}
        pendingCount={3}
        total={3}
        page={1}
        pageSize={25}
      />
    );

    const tableRegion = screen.getByRole("region", {
      name: "Danh sách đánh giá công ty cần kiểm duyệt",
    });
    const cleanRow = tableRegion.querySelector(
      `tr[data-queue-item-id="${cleanReview.id}"]`
    ) as HTMLElement;
    const flaggedRow = tableRegion.querySelector(
      `tr[data-queue-item-id="${quarantinedReview.id}"]`
    ) as HTMLElement;
    const reportedRow = tableRegion.querySelector(
      `tr[data-queue-item-id="${reportedOnlyReview.id}"]`
    ) as HTMLElement;

    // Flagged and reported reviews MUST NOT render Phê duyệt outside row
    expect(within(flaggedRow).queryByRole("button", { name: "Phê duyệt" })).not.toBeInTheDocument();
    expect(within(flaggedRow).getByRole("button", { name: "Xem & xử lý" })).toBeInTheDocument();
    expect(within(reportedRow).queryByRole("button", { name: "Phê duyệt" })).not.toBeInTheDocument();
    expect(within(reportedRow).getByRole("button", { name: "Xem & xử lý" })).toBeInTheDocument();

    // Clean review renders 1-click Phê duyệt calling moderateReviewAction with default audit reason & issueStrike: false
    fireEvent.click(within(cleanRow).getByRole("button", { name: "Phê duyệt" }));
    await waitFor(() => {
      expect(mockModerateReview).toHaveBeenCalledWith({
        reviewId: cleanReview.id,
        decision: "approve",
        reason: "Phê duyệt nhanh: nội dung đạt chuẩn, không ghi nhận cờ rủi ro.",
        issueStrike: false,
      });
    });
  });
});

describe("v2.9-A Static UI Design Floor (Zero Sparkles, Zero Emoji Icons)", () => {
  const V29A_COMPONENT_FILES = [
    "src/features/admin/components/admin-queue-primitives.tsx",
    "src/features/admin/components/admin-reason-assist-bar.tsx",
    "src/features/admin/components/report-ai-triage-panel.tsx",
    "src/features/admin/components/org-kyb-panel.tsx",
    "src/features/admin/components/reports-triage-list.tsx",
    "src/features/admin/components/report-detail-drawer.tsx",
    "src/features/admin/components/org-moderation-list.tsx",
    "src/features/admin/components/org-detail-drawer.tsx",
    "src/features/admin/components/job-moderation-list.tsx",
    "src/features/admin/components/job-detail-drawer.tsx",
    "src/features/admin/components/review-moderation-list.tsx",
    "src/features/admin/components/review-detail-drawer.tsx",
    "src/features/admin/components/user-management-list.tsx",
    "src/features/admin/components/user-detail-drawer.tsx",
    "src/features/notifications/components/notification-bell.tsx",
  ];

  it("contains zero <Sparkles references and zero emoji icons across all v2.9-A admin components", () => {
    const emojiPattern = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

    for (const relPath of V29A_COMPONENT_FILES) {
      const fullPath = path.join(process.cwd(), relPath);
      const source = fs.readFileSync(fullPath, "utf8");
      expect(source, `${relPath} must not use <Sparkles /> AI slop`).not.toMatch(/Sparkles/);
      expect(source, `${relPath} must not contain emoji icons`).not.toMatch(emojiPattern);
    }
  });
});
