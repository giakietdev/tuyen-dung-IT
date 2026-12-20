import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@testing-library/react";
import { AdminInfoToggletip } from "@/features/admin/components/admin-queue-primitives";
import { OrgModerationList } from "@/features/admin/components/org-moderation-list";
import { JobModerationList } from "@/features/admin/components/job-moderation-list";
import type { AdminJobListItem, AdminOrganizationListItem } from "@/features/admin/queries";
import { t } from "@/lib/i18n";

const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: mockRefresh,
    replace: vi.fn(),
  }),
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

vi.mock("@/features/admin/ops-actions", () => ({
  updateOrganizationQuotaAction: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const SAMPLE_PENDING_ORG: AdminOrganizationListItem = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Hanoi AI Labs",
  slug: "hanoi-ai-labs",
  websiteUrl: "https://hanoiai.vn",
  citySlug: "ha-noi",
  taxCode: "0109876543",
  companyModel: "startup",
  companySize: "50_149",
  verificationStatus: "pending",
  verifiedEmailDomains: ["hanoiai.vn"],
  verifiedAt: null,
  bannedAt: null,
  banReason: null,
  freeActiveJobLimit: 5,
  freeMonthlyPublishCap: 10,
  dailyTalentInviteCap: 10,
  jobsCount: 2,
  membersCount: 4,
  createdAt: new Date("2026-06-01T08:00:00.000Z"),
  updatedAt: new Date("2026-06-02T08:00:00.000Z"),
};

const SAMPLE_SUSPENDED_ORG: AdminOrganizationListItem = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Scam Corp",
  slug: "scam-corp",
  websiteUrl: "https://scamcorp.example",
  citySlug: "ho-chi-minh",
  taxCode: "0301112223",
  companyModel: "outsourcing",
  companySize: "1_49",
  verificationStatus: "suspended",
  verifiedEmailDomains: [],
  verifiedAt: null,
  bannedAt: new Date("2026-06-03T10:00:00.000Z"),
  banReason: "Thu phí ứng viên trái quy định",
  freeActiveJobLimit: 5,
  freeMonthlyPublishCap: 10,
  dailyTalentInviteCap: 10,
  jobsCount: 3,
  membersCount: 1,
  createdAt: new Date("2026-05-15T08:00:00.000Z"),
  updatedAt: new Date("2026-06-03T10:00:00.000Z"),
};

const SAMPLE_SCAM_JOB: AdminJobListItem = {
  id: "33333333-3333-4333-8333-333333333333",
  title: "Tuyển gấp lập trình viên đặt cọc hồ sơ",
  slug: "tuyen-gap-lap-trinh-vien-dat-coc",
  status: "pending_moderation",
  level: "junior",
  workingForm: "remote",
  citySlug: "ho-chi-minh",
  salaryCurrency: "VND",
  salaryType: "gross",
  salaryMin: 20_000_000,
  salaryMax: 30_000_000,
  isNegotiable: false,
  headcount: 2,
  hiredCount: 0,
  pausedByEmployer: false,
  moderationReason: "Phát hiện dấu hiệu yêu cầu đặt cọc phí hồ sơ",
  publishedAt: null,
  firstPublishedAt: null,
  deadlineAt: new Date("2026-08-01T00:00:00.000Z"),
  createdAt: new Date("2026-06-10T09:00:00.000Z"),
  updatedAt: new Date("2026-06-10T09:30:00.000Z"),
  organization: {
    id: SAMPLE_PENDING_ORG.id,
    name: "Hanoi AI Labs",
    slug: "hanoi-ai-labs",
    verificationStatus: "pending",
    verifiedEmailDomains: ["hanoiai.vn"],
    bannedAt: null,
  },
  scamAssessment: {
    riskLevel: "high",
    decision: "require_moderation",
    deterministicOverride: true,
    matchedRules: ["deposit_or_fee_request"],
    reasons: ["Nội dung chứa yêu cầu đặt cọc hoặc thu phí ứng viên."],
    modelName: "deterministic-override",
    createdAt: new Date("2026-06-10T09:30:00.000Z"),
  },
};

const SAMPLE_EMPLOYER_PAUSED_JOB: AdminJobListItem = {
  id: "44444444-4444-4444-8444-444444444444",
  title: "Senior TypeScript Backend Engineer",
  slug: "senior-typescript-backend-engineer",
  status: "paused",
  level: "senior",
  workingForm: "hybrid",
  citySlug: "ha-noi",
  salaryCurrency: "VND",
  salaryType: "gross",
  salaryMin: 45_000_000,
  salaryMax: 65_000_000,
  isNegotiable: false,
  headcount: 1,
  hiredCount: 0,
  pausedByEmployer: true,
  moderationReason: null,
  publishedAt: new Date("2026-06-01T09:00:00.000Z"),
  firstPublishedAt: new Date("2026-06-01T09:00:00.000Z"),
  deadlineAt: new Date("2026-08-01T00:00:00.000Z"),
  createdAt: new Date("2026-06-01T09:00:00.000Z"),
  updatedAt: new Date("2026-06-05T09:00:00.000Z"),
  organization: {
    id: SAMPLE_PENDING_ORG.id,
    name: "TechViet Labs",
    slug: "techviet-labs",
    verificationStatus: "verified",
    verifiedEmailDomains: ["techviet.vn"],
    bannedAt: null,
  },
  scamAssessment: {
    riskLevel: "low",
    decision: "allow",
    deterministicOverride: false,
    matchedRules: [],
    reasons: [],
    modelName: "gemini-3.5-flash-lite",
    createdAt: new Date("2026-06-01T09:00:00.000Z"),
  },
};

const SAMPLE_SHELL_FARM_ORG: AdminOrganizationListItem = {
  ...SAMPLE_PENDING_ORG,
  id: "66666666-6666-4666-8666-666666666666",
  name: "Shell Farm Holding Co",
  slug: "shell-farm-holding",
  websiteUrl: "https://shell-farm.example",
  taxCode: "0109998888",
  verifiedEmailDomains: [],
  kybTier0: {
    deterministicFloor: "critical",
    taxCodeStatus: "duplicate_banned_org",
    ownerEmailDomainType: "free_webmail",
    ownerAccountAgeDays: 1,
    ownerEmailVerified: true,
    hasVerifiedDomain: false,
    hasDisposableOrWebmailVerifiedDomain: false,
    websiteApexDomain: "shell-farm.example",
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
    ],
  },
};

const SAMPLE_CLEAN_PENDING_JOB: AdminJobListItem = {
  id: "77777777-7777-4777-8777-777777777777",
  title: "Senior Frontend Engineer (Next.js)",
  slug: "senior-frontend-engineer-nextjs",
  status: "pending_moderation",
  level: "senior",
  workingForm: "hybrid",
  citySlug: "ha-noi",
  salaryCurrency: "VND",
  salaryType: "gross",
  salaryMin: 40_000_000,
  salaryMax: 55_000_000,
  isNegotiable: false,
  headcount: 2,
  hiredCount: 0,
  pausedByEmployer: false,
  moderationReason: null,
  publishedAt: null,
  firstPublishedAt: null,
  deadlineAt: new Date("2026-08-15T00:00:00.000Z"),
  createdAt: new Date("2026-06-11T09:00:00.000Z"),
  updatedAt: new Date("2026-06-11T09:30:00.000Z"),
  organization: {
    id: SAMPLE_PENDING_ORG.id,
    name: "TechViet Labs",
    slug: "techviet-labs",
    verificationStatus: "verified",
    verifiedEmailDomains: ["techviet.vn"],
    bannedAt: null,
  },
  scamAssessment: {
    riskLevel: "low",
    decision: "allow",
    deterministicOverride: false,
    matchedRules: [],
    reasons: [],
    modelName: "gemini-3.5-flash-lite",
    createdAt: new Date("2026-06-11T09:30:00.000Z"),
  },
};

const SAMPLE_ADMIN_HIDDEN_JOB: AdminJobListItem = {
  ...SAMPLE_EMPLOYER_PAUSED_JOB,
  id: "55555555-5555-4555-8555-555555555555",
  title: "DevOps Engineer (Admin Paused)",
  slug: "devops-engineer-admin-paused",
  pausedByEmployer: false,
  moderationReason: "Tạm ẩn để xác minh thông tin doanh nghiệp",
};

describe("AdminInfoToggletip", () => {
  it("reveals reactivationSafetyNote on click and closes on Escape", () => {
    render(
      <AdminInfoToggletip
        triggerLabel={t("adminOps.orgUnlockRuleTrigger")}
        content={t("moderation.reactivationSafetyNote")}
      />
    );

    const trigger = screen.getByRole("button", { name: "Quy tắc mở khóa" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByText(/không tự kích hoạt lại tin đã bị HR chủ động tạm dừng/i)
    ).not.toBeInTheDocument();

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByText(/không tự kích hoạt lại tin đã bị HR chủ động tạm dừng/i)
    ).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByText(/không tự kích hoạt lại tin đã bị HR chủ động tạm dừng/i)
    ).not.toBeInTheDocument();
  });
});

describe("OrgModerationList", () => {
  it("renders compact row metadata and reveals websiteUrl, banReason, and reactivation safety notice in Side Drawer", () => {
    render(
      <OrgModerationList
        organizations={[SAMPLE_PENDING_ORG, SAMPLE_SUSPENDED_ORG]}
        activeStatus="all"
        pendingCount={1}
      />
    );

    const tableRegion = screen.getByRole("region", {
      name: "Danh sách doanh nghiệp kiểm duyệt",
    });
    const pendingRow = tableRegion.querySelector(
      `tr[data-queue-item-id="${SAMPLE_PENDING_ORG.id}"]`
    ) as HTMLElement;
    const suspendedRow = tableRegion.querySelector(
      `tr[data-queue-item-id="${SAMPLE_SUSPENDED_ORG.id}"]`
    ) as HTMLElement;

    expect(within(pendingRow).getByText("Hanoi AI Labs")).toBeInTheDocument();
    expect(within(pendingRow).getByText("@hanoiai.vn")).toBeInTheDocument();
    expect(within(pendingRow).getByText(/0109876543/)).toBeInTheDocument();
    expect(within(pendingRow).getByText("Đang chờ Admin duyệt")).toBeInTheDocument();

    expect(within(suspendedRow).getByText("Scam Corp")).toBeInTheDocument();
    expect(within(suspendedRow).getByText("Đang tạm khóa")).toBeInTheDocument();

    // Filter tabs
    expect(screen.getByRole("link", { name: /Chờ duyệt/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Đã xác thực/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Tạm khóa/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Tất cả/i })).toBeInTheDocument();

    // Open Side Drawer for pending org -> website link visible
    fireEvent.click(within(pendingRow).getByRole("button", { name: "Chi tiết" }));
    const pendingDialog = screen.getByRole("dialog");
    expect(within(pendingDialog).getByRole("link", { name: /hanoiai\.vn/i })).toHaveAttribute(
      "href",
      "https://hanoiai.vn/"
    );

    // Close and open Side Drawer for suspended org -> banReason + reactivationSafetyNote visible
    fireEvent.click(within(pendingDialog).getAllByRole("button", { name: "Đóng" })[0]!);
    fireEvent.click(within(suspendedRow).getByRole("button", { name: "Xem & xử lý" }));
    const suspendedDialog = screen.getByRole("dialog");
    expect(within(suspendedDialog).getByText(/Thu phí ứng viên trái quy định/)).toBeInTheDocument();
    expect(
      within(suspendedDialog).getByText(/không tự kích hoạt lại tin đã bị HR chủ động tạm dừng/i)
    ).toBeInTheDocument();
  });

  it("enforces Option A Risk-Gate: allows 1-click approve for clean org, blocks outside approve for Shell Farm org until Side Drawer opens", async () => {
    mockApproveOrg.mockResolvedValue({ ok: true });

    render(
      <OrgModerationList
        organizations={[SAMPLE_PENDING_ORG, SAMPLE_SHELL_FARM_ORG]}
        activeStatus="pending"
        pendingCount={2}
      />
    );

    const tableRegion = screen.getByRole("region", {
      name: "Danh sách doanh nghiệp kiểm duyệt",
    });
    const cleanRow = tableRegion.querySelector(
      `tr[data-queue-item-id="${SAMPLE_PENDING_ORG.id}"]`
    ) as HTMLElement;
    const shellFarmRow = tableRegion.querySelector(
      `tr[data-queue-item-id="${SAMPLE_SHELL_FARM_ORG.id}"]`
    ) as HTMLElement;

    // Clean pending org has 1-click Phê duyệt button outside row
    expect(within(cleanRow).getByRole("button", { name: "Phê duyệt" })).toBeInTheDocument();

    // Shell Farm / critical KYB org MUST NOT render Phê duyệt outside row
    expect(within(shellFarmRow).queryByRole("button", { name: "Phê duyệt" })).not.toBeInTheDocument();
    expect(within(shellFarmRow).getByText("Shell Farm: liên kết 1 org bị khóa/từ chối")).toBeInTheDocument();

    // Must open Side Drawer via "Xem & xử lý" to inspect and approve
    fireEvent.click(within(shellFarmRow).getByRole("button", { name: "Xem & xử lý" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Phê duyệt" }));

    await waitFor(() => {
      expect(mockApproveOrg).toHaveBeenCalledWith({
        organizationId: SAMPLE_SHELL_FARM_ORG.id,
      });
    });
  });

  it("enforces required reason validation (>= 3 chars) on Reject and Suspend inside Side Drawer", async () => {
    mockRejectOrg.mockResolvedValue({ ok: true });
    mockSuspendOrg.mockResolvedValue({ ok: true });

    render(
      <OrgModerationList
        organizations={[SAMPLE_PENDING_ORG]}
        activeStatus="pending"
        pendingCount={1}
      />
    );

    const tableRegion = screen.getByRole("region", {
      name: "Danh sách doanh nghiệp kiểm duyệt",
    });
    fireEvent.click(within(tableRegion).getByRole("button", { name: "Chi tiết" }));
    const dialog = screen.getByRole("dialog");

    // Open Reject form inside Side Drawer
    fireEvent.click(within(dialog).getByRole("button", { name: /Từ chối/i }));
    const confirmRejectBtn = within(dialog).getByRole("button", { name: /Xác nhận từ chối/i });

    // Submit empty reason -> blocked with validation error
    fireEvent.click(confirmRejectBtn);
    expect(within(dialog).getByText(/tối thiểu 3 ký tự/i)).toBeInTheDocument();
    expect(mockRejectOrg).not.toHaveBeenCalled();

    // Enter valid reason -> calls rejectOrganizationAction
    const reasonInput = within(dialog).getByLabelText(/Lý do thao tác/i);
    fireEvent.change(reasonInput, { target: { value: "Thiếu thông tin giấy phép" } });
    fireEvent.click(confirmRejectBtn);

    await waitFor(() => {
      expect(mockRejectOrg).toHaveBeenCalledWith({
        organizationId: SAMPLE_PENDING_ORG.id,
        reason: "Thiếu thông tin giấy phép",
      });
    });

    // Open Suspend form inside Side Drawer and check validation
    fireEvent.click(within(dialog).getByRole("button", { name: /Tạm khóa/i }));
    const confirmSuspendBtn = within(dialog).getByRole("button", { name: /Xác nhận tạm khóa/i });
    fireEvent.click(confirmSuspendBtn);
    expect(within(dialog).getByText(/tối thiểu 3 ký tự/i)).toBeInTheDocument();
    expect(mockSuspendOrg).not.toHaveBeenCalled();
  });

  it("supports 1-click approve for clean org and Side Drawer unban for suspended org", async () => {
    mockApproveOrg.mockResolvedValue({ ok: true });
    mockUnbanOrg.mockResolvedValue({ ok: true });

    render(
      <OrgModerationList
        organizations={[SAMPLE_PENDING_ORG, SAMPLE_SUSPENDED_ORG]}
        activeStatus="all"
        pendingCount={1}
      />
    );

    const tableRegion = screen.getByRole("region", {
      name: "Danh sách doanh nghiệp kiểm duyệt",
    });
    const pendingRow = tableRegion.querySelector(
      `tr[data-queue-item-id="${SAMPLE_PENDING_ORG.id}"]`
    ) as HTMLElement;
    const suspendedRow = tableRegion.querySelector(
      `tr[data-queue-item-id="${SAMPLE_SUSPENDED_ORG.id}"]`
    ) as HTMLElement;

    // 1-click quick approve on clean pending row
    fireEvent.click(within(pendingRow).getByRole("button", { name: "Phê duyệt" }));
    await waitFor(() => {
      expect(mockApproveOrg).toHaveBeenCalledWith({
        organizationId: SAMPLE_PENDING_ORG.id,
      });
    });

    // Suspended org opens Side Drawer to Unban
    expect(within(suspendedRow).queryByRole("button", { name: /Mở khóa/i })).not.toBeInTheDocument();
    fireEvent.click(within(suspendedRow).getByRole("button", { name: "Xem & xử lý" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /Mở khóa/i }));
    await waitFor(() => {
      expect(mockUnbanOrg).toHaveBeenCalledWith({
        organizationId: SAMPLE_SUSPENDED_ORG.id,
      });
    });
  });
});

describe("JobModerationList", () => {
  it("enforces Option A Risk-Gate for high-risk vs clean pending jobs and guards pausedByEmployer restore", async () => {
    mockApproveJob.mockResolvedValue({ ok: true });

    render(
      <JobModerationList
        jobs={[
          SAMPLE_SCAM_JOB,
          SAMPLE_CLEAN_PENDING_JOB,
          SAMPLE_EMPLOYER_PAUSED_JOB,
          SAMPLE_ADMIN_HIDDEN_JOB,
        ]}
        activeStatus="all"
        pendingCount={2}
      />
    );

    const tableRegion = screen.getByRole("region", {
      name: "Danh sách tin tuyển dụng cần kiểm duyệt",
    });
    const scamRow = tableRegion.querySelector(
      `tr[data-queue-item-id="${SAMPLE_SCAM_JOB.id}"]`
    ) as HTMLElement;
    const cleanRow = tableRegion.querySelector(
      `tr[data-queue-item-id="${SAMPLE_CLEAN_PENDING_JOB.id}"]`
    ) as HTMLElement;
    const employerPausedRow = tableRegion.querySelector(
      `tr[data-queue-item-id="${SAMPLE_EMPLOYER_PAUSED_JOB.id}"]`
    ) as HTMLElement;
    const adminPausedRow = tableRegion.querySelector(
      `tr[data-queue-item-id="${SAMPLE_ADMIN_HIDDEN_JOB.id}"]`
    ) as HTMLElement;

    // High-risk / deterministicOverride job MUST NOT render Phê duyệt outside row
    expect(within(scamRow).getByText("Rủi ro cao")).toBeInTheDocument();
    expect(within(scamRow).getByText("Từ khóa")).toBeInTheDocument();
    expect(within(scamRow).queryByRole("button", { name: "Phê duyệt" })).not.toBeInTheDocument();
    expect(within(scamRow).getByRole("button", { name: "Xem & xử lý" })).toBeInTheDocument();

    // Clean low-risk pending job renders 1-click Phê duyệt outside row
    expect(within(cleanRow).getByText("An toàn")).toBeInTheDocument();
    fireEvent.click(within(cleanRow).getByRole("button", { name: "Phê duyệt" }));
    await waitFor(() => {
      expect(mockApproveJob).toHaveBeenCalledWith({
        jobId: SAMPLE_CLEAN_PENDING_JOB.id,
      });
    });

    // Open Side Drawer for scam job -> full scam details visible
    fireEvent.click(within(scamRow).getByRole("button", { name: "Xem & xử lý" }));
    const scamDialog = screen.getByRole("dialog");
    expect(within(scamDialog).getByText(/Rủi ro lừa đảo: Cao/i)).toBeInTheDocument();
    expect(within(scamDialog).getByText("Cảnh báo từ khóa tất định")).toBeInTheDocument();
    expect(
      within(scamDialog).getByText(/Phát hiện dấu hiệu yêu cầu đặt cọc phí hồ sơ/i)
    ).toBeInTheDocument();
    fireEvent.click(within(scamDialog).getAllByRole("button", { name: "Đóng" })[0]!);

    // pausedByEmployer badge & restore guard (no quick restore outside; disabled inside Drawer)
    expect(within(employerPausedRow).getByText(/HR chủ động tạm dừng/i)).toBeInTheDocument();
    expect(
      within(employerPausedRow).queryByRole("button", { name: /Khôi phục tin/i })
    ).not.toBeInTheDocument();

    fireEvent.click(within(employerPausedRow).getByRole("button", { name: "Chi tiết" }));
    const pausedDialog = screen.getByRole("dialog");
    expect(within(pausedDialog).getByRole("button", { name: /Khôi phục tin/i })).toBeDisabled();
    fireEvent.click(within(pausedDialog).getAllByRole("button", { name: "Đóng" })[0]!);

    // Admin-paused job (pausedByEmployer=false) keeps enabled quick restore button outside row
    expect(within(adminPausedRow).getByRole("button", { name: /Khôi phục tin/i })).not.toBeDisabled();
  });

  it("validates required reason on Reject in Side Drawer and calls approveJobModerationAction / adminRestoreJobAction", async () => {
    mockApproveJob.mockResolvedValue({ ok: true });
    mockRejectJob.mockResolvedValue({ ok: true });
    mockRestoreJob.mockResolvedValue({ ok: true });

    render(
      <JobModerationList
        jobs={[SAMPLE_SCAM_JOB, SAMPLE_ADMIN_HIDDEN_JOB]}
        activeStatus="all"
        pendingCount={1}
      />
    );

    const tableRegion = screen.getByRole("region", {
      name: "Danh sách tin tuyển dụng cần kiểm duyệt",
    });
    const scamRow = tableRegion.querySelector(
      `tr[data-queue-item-id="${SAMPLE_SCAM_JOB.id}"]`
    ) as HTMLElement;
    const adminPausedRow = tableRegion.querySelector(
      `tr[data-queue-item-id="${SAMPLE_ADMIN_HIDDEN_JOB.id}"]`
    ) as HTMLElement;

    // Open Side Drawer for high-risk scam job
    fireEvent.click(within(scamRow).getByRole("button", { name: "Xem & xử lý" }));
    const dialog = screen.getByRole("dialog");

    // Reject requires reason >= 3 chars
    fireEvent.click(within(dialog).getByRole("button", { name: /Từ chối/i }));
    fireEvent.click(within(dialog).getByRole("button", { name: /Xác nhận từ chối/i }));
    expect(within(dialog).getByText(/tối thiểu 3 ký tự/i)).toBeInTheDocument();
    expect(mockRejectJob).not.toHaveBeenCalled();

    const reasonInput = within(dialog).getByLabelText(/Lý do thao tác/i);
    fireEvent.change(reasonInput, { target: { value: "Vi phạm chính sách chống thu phí" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /Xác nhận từ chối/i }));

    await waitFor(() => {
      expect(mockRejectJob).toHaveBeenCalledWith({
        jobId: SAMPLE_SCAM_JOB.id,
        reason: "Vi phạm chính sách chống thu phí",
      });
    });

    // Approve pending job inside Side Drawer
    fireEvent.click(within(dialog).getByRole("button", { name: /Phê duyệt/i }));
    await waitFor(() => {
      expect(mockApproveJob).toHaveBeenCalledWith({
        jobId: SAMPLE_SCAM_JOB.id,
      });
    });

    // Close Drawer and restore admin-paused job via quick restore button on row
    fireEvent.click(within(dialog).getAllByRole("button", { name: "Đóng" })[0]!);
    fireEvent.click(within(adminPausedRow).getByRole("button", { name: /Khôi phục tin/i }));
    await waitFor(() => {
      expect(mockRestoreJob).toHaveBeenCalledWith({
        jobId: SAMPLE_ADMIN_HIDDEN_JOB.id,
      });
    });
  });
});
