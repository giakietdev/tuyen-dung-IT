import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@testing-library/react";
import { AuditLogsTable } from "@/features/admin/components/audit-logs-table";
import { OrgModerationList } from "@/features/admin/components/org-moderation-list";
import { ReportsTriageList } from "@/features/admin/components/reports-triage-list";
import { SkillsManager } from "@/features/admin/components/skills-manager";
import { PdplAccountControls } from "@/features/candidate/privacy/components/pdpl-account-controls";
import type { AdminReportFeedbackItem, AdminSkillItem } from "@/features/admin/ops-service";
import type { AdminAuditLogItem, AdminOrganizationListItem } from "@/features/admin/queries";

const mockPush = vi.fn();
const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    refresh: mockRefresh,
    replace: vi.fn(),
  }),
}));

const mockCreateSkill = vi.fn();
const mockUpdateSkill = vi.fn();
const mockDeleteSkill = vi.fn();
const mockMergeSkills = vi.fn();
const mockUpdateOrgQuota = vi.fn();
const mockUpdateReportStatus = vi.fn();
const mockDeleteCandidateAccount = vi.fn();

vi.mock("@/features/admin/actions", () => ({
  approveOrganizationAction: vi.fn(),
  rejectOrganizationAction: vi.fn(),
  suspendOrganizationAction: vi.fn(),
  unbanOrganizationAction: vi.fn(),
}));

vi.mock("@/features/admin/ops-actions", () => ({
  createSkillAction: (...args: unknown[]) => mockCreateSkill(...args),
  updateSkillAction: (...args: unknown[]) => mockUpdateSkill(...args),
  deleteSkillAction: (...args: unknown[]) => mockDeleteSkill(...args),
  mergeSkillsAction: (...args: unknown[]) => mockMergeSkills(...args),
  updateOrganizationQuotaAction: (...args: unknown[]) => mockUpdateOrgQuota(...args),
  updateReportStatusAction: (...args: unknown[]) => mockUpdateReportStatus(...args),
}));

vi.mock("@/features/candidate/privacy/account-actions", () => ({
  deleteCandidateAccountAction: (...args: unknown[]) => mockDeleteCandidateAccount(...args),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const SKILL_REACTJS: AdminSkillItem = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "ReactJS",
  canonicalSlug: "reactjs",
  category: "framework",
  aliases: ["react.js"],
  isFeaturedSeo: false,
  jobsCountCached: 2,
  jobReferencesCount: 3,
};

const SKILL_REACT: AdminSkillItem = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "React",
  canonicalSlug: "react",
  category: "framework",
  aliases: ["react-ui"],
  isFeaturedSeo: true,
  jobsCountCached: 14,
  jobReferencesCount: 18,
};

const SKILL_ZIG: AdminSkillItem = {
  id: "33333333-3333-4333-8333-333333333333",
  name: "Zig",
  canonicalSlug: "zig",
  category: "language",
  aliases: [],
  isFeaturedSeo: false,
  jobsCountCached: 0,
  jobReferencesCount: 0,
};

const SAMPLE_SKILLS: AdminSkillItem[] = [SKILL_REACTJS, SKILL_REACT, SKILL_ZIG];

const SAMPLE_REPORT: AdminReportFeedbackItem = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  reporterUserId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  reporterName: "Nguyen Van A",
  reporterEmail: "a.nguyen@example.com",
  type: "scam_job",
  targetType: "job",
  targetId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  descriptionPlain: "Tin tuyển dụng yêu cầu ứng viên chuyển tiền đặt cọc thiết bị.",
  status: "open",
  resolvedByUserId: null,
  resolvedByName: null,
  resolvedByEmail: null,
  resolutionNotePlain: null,
  resolvedAt: null,
  createdAt: new Date("2026-07-01T08:00:00.000Z"),
};

const SAMPLE_REPORTS: AdminReportFeedbackItem[] = [SAMPLE_REPORT];

const SAMPLE_AUDIT_LOGS: AdminAuditLogItem[] = [
  {
    id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    action: "skill.merged",
    targetType: "skill",
    targetId: "22222222-2222-4222-8222-222222222222",
    organizationId: null,
    organizationName: null,
    organizationSlug: null,
    actorUserId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    actorName: "Platform Superadmin",
    actorEmail: "admin@vnitjobs.me",
    metadataJson: {
      sourceCanonicalSlug: "reactjs",
      targetCanonicalSlug: "react",
      migratedJobCount: 3,
    },
    createdAt: new Date("2026-07-02T10:30:00.000Z"),
  },
];

const SAMPLE_ORG: AdminOrganizationListItem = {
  id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
  name: "VietCloud Systems",
  slug: "vietcloud-systems",
  websiteUrl: "https://vietcloud.vn",
  citySlug: "ho-chi-minh",
  taxCode: "0312345678",
  companyModel: "product",
  companySize: "150_499",
  verificationStatus: "verified",
  verifiedEmailDomains: ["vietcloud.vn"],
  verifiedAt: new Date("2026-06-15T00:00:00.000Z"),
  bannedAt: null,
  banReason: null,
  freeActiveJobLimit: 5,
  freeMonthlyPublishCap: 10,
  dailyTalentInviteCap: 10,
  jobsCount: 4,
  membersCount: 6,
  createdAt: new Date("2026-06-01T08:00:00.000Z"),
  updatedAt: new Date("2026-06-20T08:00:00.000Z"),
};

describe("SkillsManager", () => {
  it("filters skills by search/category and creates a new skill via dialog", async () => {
    mockCreateSkill.mockResolvedValue({
      ok: true,
      skill: {
        id: "44444444-4444-4444-8444-444444444444",
        name: "Rust",
        canonicalSlug: "rust",
        category: "language",
        aliases: ["rust-lang", "cargo"],
        isFeaturedSeo: true,
        jobsCountCached: 0,
        jobReferencesCount: 0,
      },
    });

    render(<SkillsManager skills={SAMPLE_SKILLS} />);

    // Filter by category
    fireEvent.change(screen.getByLabelText("Lọc theo nhóm kỹ năng"), {
      target: { value: "language" },
    });
    expect(screen.getByText("Zig")).toBeInTheDocument();
    expect(screen.queryByText("ReactJS")).not.toBeInTheDocument();

    // Open create skill dialog
    fireEvent.click(screen.getByRole("button", { name: /Thêm kỹ năng mới/i }));
    const dialog = screen.getByRole("dialog");

    fireEvent.change(within(dialog).getByLabelText(/Tên kỹ năng/i), {
      target: { value: "Rust" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Bí danh \/ Aliases/i), {
      target: { value: "rust-lang, cargo" },
    });
    fireEvent.click(within(dialog).getByRole("checkbox"));
    fireEvent.click(within(dialog).getByRole("button", { name: /Thêm kỹ năng mới/i }));

    await waitFor(() => {
      expect(mockCreateSkill).toHaveBeenCalledWith({
        name: "Rust",
        canonicalSlug: "rust",
        category: "language",
        aliases: ["rust-lang", "cargo"],
        isFeaturedSeo: true,
      });
    });
  });

  it("opens Atomic Merge dialog and calls mergeSkillsAction with source and target", async () => {
    mockMergeSkills.mockResolvedValue({
      ok: true,
      targetSkill: SKILL_REACT,
      stats: {
        migratedJobCount: 2,
        deduplicatedJobCount: 1,
        upgradedMustHaveCount: 1,
        jobsCountCached: 15,
      },
    });

    render(<SkillsManager skills={SAMPLE_SKILLS} canManageDestructiveSkills />);

    fireEvent.click(screen.getByRole("button", { name: /^Gộp kỹ năng$/i }));
    const dialog = screen.getByRole("dialog");

    expect(within(dialog).getByText(/tin tuyển dụng đang gắn kỹ năng này/i)).toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText(/Kỹ năng nguồn/i), {
      target: { value: SKILL_REACTJS.id },
    });
    fireEvent.change(within(dialog).getByLabelText(/Kỹ năng đích/i), {
      target: { value: SKILL_REACT.id },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /Xác nhận gộp kỹ năng/i }));

    await waitFor(() => {
      expect(mockMergeSkills).toHaveBeenCalledWith({
        sourceSkillId: SKILL_REACTJS.id,
        targetSkillId: SKILL_REACT.id,
      });
    });
  });

  it("enables delete only for unused skills and calls deleteSkillAction", async () => {
    mockDeleteSkill.mockResolvedValue({ ok: true, deletedSkillId: SKILL_ZIG.id });

    render(<SkillsManager skills={SAMPLE_SKILLS} canManageDestructiveSkills />);

    const deleteButtons = screen.getAllByRole("button", { name: /^Xóa$/i });
    expect(deleteButtons).toHaveLength(3);
    expect(deleteButtons[0]).toBeDisabled();
    expect(deleteButtons[1]).toBeDisabled();
    const zigDeleteButton = deleteButtons[2];
    expect(zigDeleteButton).toBeDefined();
    expect(zigDeleteButton).not.toBeDisabled();

    if (zigDeleteButton) {
      fireEvent.click(zigDeleteButton);
    }
    const confirmDialog = screen.getByRole("dialog");
    fireEvent.click(within(confirmDialog).getByRole("button", { name: /Xác nhận xóa/i }));
    await waitFor(() => {
      expect(mockDeleteSkill).toHaveBeenCalledWith({ skillId: SKILL_ZIG.id });
    });
  });
});

describe("ReportsTriageList", () => {
  it("renders report details, filter tabs, and submits status + resolution note", async () => {
    mockUpdateReportStatus.mockResolvedValue({
      ok: true,
      reportId: SAMPLE_REPORT.id,
      status: "resolved",
      resolutionNotePlain: "Đã tạm khóa tin tuyển dụng vi phạm.",
      resolvedByUserId: "admin-1",
      resolvedAt: new Date("2026-07-02T00:00:00.000Z"),
    });

    render(
      <ReportsTriageList
        items={SAMPLE_REPORTS}
        activeStatus="open"
        openCount={1}
        total={1}
        page={1}
        pageSize={25}
      />
    );

    const tableRegion = screen.getByRole("region", {
      name: "Danh sách báo cáo và góp ý",
    });
    expect(within(tableRegion).getByText("Nguyen Van A")).toBeInTheDocument();
    expect(
      within(tableRegion).getByText(/yêu cầu ứng viên chuyển tiền đặt cọc/i)
    ).toBeInTheDocument();

    fireEvent.click(within(tableRegion).getByRole("button", { name: "Xử lý" }));
    const dialog = screen.getByRole("dialog");

    expect(within(dialog).getByText("Nguyen Van A")).toBeInTheDocument();
    expect(within(dialog).getByText("a.nguyen@example.com")).toBeInTheDocument();
    expect(
      within(dialog).getByText(/yêu cầu ứng viên chuyển tiền đặt cọc/i)
    ).toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText(/Trạng thái xử lý/i), {
      target: { value: "resolved" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Ghi chú xử lý/i), {
      target: { value: "Đã tạm khóa tin tuyển dụng vi phạm." },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /Cập nhật trạng thái/i }));

    await waitFor(() => {
      expect(mockUpdateReportStatus).toHaveBeenCalledWith({
        reportId: SAMPLE_REPORT.id,
        status: "resolved",
        resolutionNotePlain: "Đã tạm khóa tin tuyển dụng vi phạm.",
      });
    });
  });
});

describe("AuditLogsTable", () => {
  it("renders audit log rows, toggles expandable JSON metadata, and navigates on filter submit", () => {
    render(
      <AuditLogsTable
        items={SAMPLE_AUDIT_LOGS}
        total={1}
        page={1}
        pageSize={25}
        filters={{
          action: "",
          targetType: "",
          actorQuery: "",
          dateFrom: "",
          dateTo: "",
        }}
      />
    );

    expect(screen.getAllByText("Gộp kỹ năng").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Platform Superadmin").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/"sourceCanonicalSlug"/i)).not.toBeInTheDocument();

    // Expand JSON metadata
    fireEvent.click(screen.getByRole("button", { name: /Xem JSON/i }));
    expect(screen.getAllByText(/"sourceCanonicalSlug"/i).length).toBeGreaterThanOrEqual(1);

    // Filter submit
    fireEvent.change(screen.getByLabelText("Hành động"), {
      target: { value: "skill.merged" },
    });
    fireEvent.change(screen.getByLabelText("Loại đối tượng"), {
      target: { value: "skill" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Lọc nhật ký/i }));

    expect(mockPush).toHaveBeenCalledWith(
      "/admin/audit-logs?action=skill.merged&targetType=skill"
    );
  });
});

describe("OrgModerationList Quota Override", () => {
  it("displays quota badges and submits updateOrganizationQuotaAction with reason", async () => {
    mockUpdateOrgQuota.mockResolvedValue({
      ok: true,
      organizationId: SAMPLE_ORG.id,
      orgSlug: SAMPLE_ORG.slug,
      before: { freeActiveJobLimit: 5, freeMonthlyPublishCap: 10, dailyTalentInviteCap: 10 },
      after: { freeActiveJobLimit: 20, freeMonthlyPublishCap: 30, dailyTalentInviteCap: 25 },
    });

    render(
      <OrgModerationList
        organizations={[SAMPLE_ORG]}
        activeStatus="verified"
        pendingCount={0}
      />
    );

    const tableRegion = screen.getByRole("region", {
      name: "Danh sách doanh nghiệp kiểm duyệt",
    });
    expect(within(tableRegion).queryByText("Quota tùy chỉnh")).not.toBeInTheDocument();

    fireEvent.click(within(tableRegion).getByRole("button", { name: "Chi tiết" }));
    const dialog = screen.getByRole("dialog");

    expect(within(dialog).getByText("Tin đang mở: 5")).toBeInTheDocument();
    expect(within(dialog).getByText("Đăng trong 30 ngày: 10")).toBeInTheDocument();
    expect(within(dialog).getByText("Lời mời ứng viên/ngày: 10")).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: /Điều chỉnh hạn mức/i }));

    fireEvent.change(within(dialog).getByLabelText(/Số tin đang mở đồng thời/i), {
      target: { value: "20" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Lượt xuất bản trong 30 ngày/i), {
      target: { value: "30" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Lượt mời Talent Pool mỗi ngày/i), {
      target: { value: "25" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Lý do điều chỉnh/i), {
      target: { value: "Đối tác tuyển dụng Fresher Q3" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /Lưu hạn mức/i }));

    await waitFor(() => {
      expect(mockUpdateOrgQuota).toHaveBeenCalledWith({
        organizationId: SAMPLE_ORG.id,
        freeActiveJobLimit: 20,
        freeMonthlyPublishCap: 30,
        dailyTalentInviteCap: 25,
        reason: "Đối tác tuyển dụng Fresher Q3",
      });
    });
  });
});

describe("PdplAccountControls", () => {
  it("renders JSON export download link and enforces exact XOA TAI KHOAN guard before deleting", async () => {
    mockDeleteCandidateAccount.mockResolvedValue({
      ok: true,
      data: {
        userId: "user-1",
        revokedSessionsCount: 2,
        deletedCvsCount: 1,
        withdrawnApplicationsCount: 0,
      },
    });

    render(<PdplAccountControls />);

    const exportLink = screen.getByRole("link", { name: /Tải dữ liệu cá nhân \(JSON\)/i });
    expect(exportLink).toHaveAttribute("href", "/api/candidate/export-data");

    fireEvent.click(screen.getByRole("button", { name: /Yêu cầu xóa tài khoản/i }));
    const dialog = screen.getByRole("dialog");
    const confirmBtn = within(dialog).getByRole("button", {
      name: /Xóa tài khoản vĩnh viễn/i,
    });
    const phraseInput = within(dialog).getByPlaceholderText("XOA TAI KHOAN");

    // Disabled initially and on wrong phrase
    expect(confirmBtn).toBeDisabled();
    fireEvent.change(phraseInput, { target: { value: "xoa tai khoan" } });
    expect(confirmBtn).toBeDisabled();

    // Enabled only on exact match "XOA TAI KHOAN"
    fireEvent.change(phraseInput, { target: { value: "XOA TAI KHOAN" } });
    expect(confirmBtn).not.toBeDisabled();

    fireEvent.click(confirmBtn);
    await waitFor(() => {
      expect(mockDeleteCandidateAccount).toHaveBeenCalledWith({
        confirmationPhrase: "XOA TAI KHOAN",
      });
    });
    expect(mockPush).toHaveBeenCalledWith("/");
  });

  it("displays clear SOLE_ORG_OWNER error without redirecting when blocked", async () => {
    mockDeleteCandidateAccount.mockResolvedValue({
      ok: false,
      code: "SOLE_ORG_OWNER",
      statusCode: 409,
      error: "Sole owner error",
    });

    render(<PdplAccountControls />);

    fireEvent.click(screen.getByRole("button", { name: /Yêu cầu xóa tài khoản/i }));
    const dialog = screen.getByRole("dialog");

    fireEvent.change(within(dialog).getByPlaceholderText("XOA TAI KHOAN"), {
      target: { value: "XOA TAI KHOAN" },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: /Xóa tài khoản vĩnh viễn/i })
    );

    await waitFor(() => {
      expect(
        screen.getByText(/Chủ sở hữu \(Owner\) duy nhất/i)
      ).toBeInTheDocument();
    });
    expect(mockPush).not.toHaveBeenCalled();
  });
});
