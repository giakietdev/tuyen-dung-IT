import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { symmetricDecrypt } from "better-auth/crypto";
import { AdminNavLinks } from "@/app/admin/admin-nav-links";
import {
  encryptSeedTwoFactorPayload,
  SEED_ADMIN_BACKUP_CODES,
  SEED_ADMIN_TOTP_SECRET,
} from "@/db/seed/users-orgs.seed";
import {
  formatAuditAction,
  formatAuditTargetType,
  formatShortUuid,
} from "@/features/admin/audit-formatters";
import { AuditLogsTable } from "@/features/admin/components/audit-logs-table";
import { JobModerationList } from "@/features/admin/components/job-moderation-list";
import { OrgModerationList } from "@/features/admin/components/org-moderation-list";
import { ReportsTriageList } from "@/features/admin/components/reports-triage-list";
import { SkillsManager } from "@/features/admin/components/skills-manager";
import type { AdminReportFeedbackItem, AdminSkillItem } from "@/features/admin/ops-service";
import type {
  AdminAuditLogItem,
  AdminJobListItem,
  AdminOrganizationListItem,
} from "@/features/admin/queries";
import {
  TWO_FACTOR_INVALID_CODE_MESSAGE,
  TWO_FACTOR_SERVER_ERROR_MESSAGE,
  TwoFactorChallengeForm,
} from "@/features/auth/components/two-factor-challenge-form";
import { t } from "@/lib/i18n";

const mockPush = vi.fn();
const mockRefresh = vi.fn();
const mockPathname = vi.fn(() => "/admin/reports");

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    refresh: mockRefresh,
    replace: vi.fn(),
  }),
  usePathname: () => mockPathname(),
}));

const mockVerifyTotp = vi.fn();
const mockVerifyBackupCode = vi.fn();

vi.mock("@/lib/auth-client", () => ({
  authClient: {
    twoFactor: {
      verifyTotp: (...args: unknown[]) => mockVerifyTotp(...args),
      verifyBackupCode: (...args: unknown[]) => mockVerifyBackupCode(...args),
    },
  },
}));

const mockToastError = vi.fn();
const mockToastSuccess = vi.fn();

vi.mock("sonner", () => ({
  toast: {
    error: (...args: unknown[]) => mockToastError(...args),
    success: (...args: unknown[]) => mockToastSuccess(...args),
  },
}));

const mockDeleteSkill = vi.fn();
const mockMergeSkills = vi.fn();

vi.mock("@/features/admin/actions", () => ({
  approveOrganizationAction: vi.fn(),
  rejectOrganizationAction: vi.fn(),
  suspendOrganizationAction: vi.fn(),
  unbanOrganizationAction: vi.fn(),
  approveJobModerationAction: vi.fn(),
  rejectJobModerationAction: vi.fn(),
  adminHideJobAction: vi.fn(),
  adminRestoreJobAction: vi.fn(),
}));

vi.mock("@/features/admin/ops-actions", () => ({
  createSkillAction: vi.fn(),
  updateSkillAction: vi.fn(),
  deleteSkillAction: (...args: unknown[]) => mockDeleteSkill(...args),
  mergeSkillsAction: (...args: unknown[]) => mockMergeSkills(...args),
  updateOrganizationQuotaAction: vi.fn(),
  updateReportStatusAction: vi.fn(),
  bulkUpdateReportsByTargetAction: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("[P0-7] Seed Admin TOTP Encryption", () => {
  it("encrypts secret and backupCodes using Better Auth symmetricEncrypt and decrypts back identically", async () => {
    const testSecretKey = "test-better-auth-secret-key-at-least-32-chars-long";
    const payload = await encryptSeedTwoFactorPayload(testSecretKey);

    expect(payload.secret).not.toBe(SEED_ADMIN_TOTP_SECRET);
    expect(payload.backupCodes).not.toBe(JSON.stringify(SEED_ADMIN_BACKUP_CODES));

    const decryptedSecret = await symmetricDecrypt({
      key: testSecretKey,
      data: payload.secret,
    });
    const decryptedBackupCodes = JSON.parse(
      await symmetricDecrypt({
        key: testSecretKey,
        data: payload.backupCodes,
      })
    );

    expect(decryptedSecret).toBe(`base32:${SEED_ADMIN_TOTP_SECRET}`);
    expect(decryptedBackupCodes).toEqual([...SEED_ADMIN_BACKUP_CODES]);
  });
});

describe("[P0-7] TwoFactorChallengeForm error handling", () => {
  it("renders server 500 error inline without firing duplicate toast", async () => {
    mockVerifyTotp.mockResolvedValue({
      error: { status: 500, message: "Internal Server Error" },
    });

    render(<TwoFactorChallengeForm nextPath="/admin" />);
    fireEvent.change(screen.getByLabelText(/Mã xác thực 6 chữ số/i), {
      target: { value: "123456" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Xác nhận mã 2FA/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(TWO_FACTOR_SERVER_ERROR_MESSAGE);
    });
    expect(mockToastError).not.toHaveBeenCalled();
  });

  it("renders 4xx invalid OTP message inline without firing duplicate toast", async () => {
    mockVerifyTotp.mockResolvedValue({
      error: { status: 400, message: "Invalid code" },
    });

    render(<TwoFactorChallengeForm nextPath="/admin" />);
    fireEvent.change(screen.getByLabelText(/Mã xác thực 6 chữ số/i), {
      target: { value: "654321" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Xác nhận mã 2FA/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(TWO_FACTOR_INVALID_CODE_MESSAGE);
    });
    expect(mockToastError).not.toHaveBeenCalled();
  });
});

describe("[P0-3] & [P1-P3-4] JobModerationList JD Sheet & visibility badge", () => {
  const sampleJob: AdminJobListItem = {
    id: "33333333-3333-4333-8333-333333333333",
    title: "Senior Backend Engineer (Go/Postgres)",
    slug: "senior-backend-engineer",
    status: "published",
    level: "senior",
    workingForm: "hybrid",
    citySlug: "ho-chi-minh",
    salaryCurrency: "VND",
    salaryType: "gross",
    salaryMin: 40_000_000,
    salaryMax: 60_000_000,
    isNegotiable: false,
    headcount: 2,
    hiredCount: 0,
    pausedByEmployer: false,
    moderationReason: null,
    descriptionHtml: "<p>Xây dựng hệ thống phân tán hiệu năng cao.</p>",
    benefits: ["Thưởng tháng 13", "Bảo hiểm sức khỏe cao cấp"],
    skills: [{ id: "s1", name: "Go", requirementType: "must_have" }],
    screeningQuestions: [
      {
        id: "q1",
        questionText: "Bạn có trên 3 năm kinh nghiệm Go không?",
        answerType: "yes_no",
        optionsJson: null,
        isRequired: true,
        isKnockout: true,
        knockoutExpectedAnswer: "yes",
      },
    ],
    publishedAt: new Date("2026-06-10T09:00:00.000Z"),
    firstPublishedAt: new Date("2026-06-10T09:00:00.000Z"),
    deadlineAt: new Date("2026-08-01T00:00:00.000Z"),
    createdAt: new Date("2026-06-10T09:00:00.000Z"),
    updatedAt: new Date("2026-06-10T09:30:00.000Z"),
    organization: {
      id: "11111111-1111-4111-8111-111111111111",
      name: "Pending Startup",
      slug: "pending-startup",
      verificationStatus: "pending",
      verifiedEmailDomains: [],
      bannedAt: null,
    },
    scamAssessment: {
      riskLevel: "medium",
      decision: "manual_review",
      deterministicOverride: false,
      matchedRules: ["RULE_UNVERIFIED_DOMAIN"],
      reasons: ["Tên miền doanh nghiệp chưa được xác minh."],
      modelName: "gemini-2.5-flash",
      createdAt: new Date("2026-06-10T09:05:00.000Z"),
    },
  };

  it("shows amber visibility badge for published job under unverified org and opens JD Side Drawer", () => {
    render(
      <JobModerationList jobs={[sampleJob]} activeStatus="published" pendingCount={0} />
    );

    const tableRegion = screen.getByRole("region", {
      name: "Danh sách tin tuyển dụng cần kiểm duyệt",
    });
    expect(within(tableRegion).getByText("Ẩn công khai (Chờ duyệt công ty)")).toBeInTheDocument();

    fireEvent.click(within(tableRegion).getByRole("button", { name: "Chi tiết" }));
    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByText("Xây dựng hệ thống phân tán hiệu năng cao.")).toBeInTheDocument();
    expect(within(sheet).getByText("Go (Bắt buộc)")).toBeInTheDocument();
    expect(within(sheet).getByText("Thưởng tháng 13")).toBeInTheDocument();
    expect(within(sheet).getByText(/Bạn có trên 3 năm kinh nghiệm Go không/i)).toBeInTheDocument();
    expect(within(sheet).getByText("RULE_UNVERIFIED_DOMAIN")).toBeInTheDocument();
  });
});

describe("[P0-4] & [P1-P3-4] OrgModerationList Profile Sheet, Logo & Verified buttons", () => {
  const verifiedOrg: AdminOrganizationListItem = {
    id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
    name: "VietCloud Systems",
    slug: "vietcloud-systems",
    logoUrl: null,
    websiteUrl: "https://vietcloud.vn",
    citySlug: "ho-chi-minh",
    address: "123 Nguyễn Huệ, Quận 1",
    taxCode: "0312345678",
    companyModel: "product",
    companySize: "150_499",
    workingTime: "Thứ 2 – Thứ 6 (09:00 – 18:00)",
    overtimePolicy: "Không OT",
    descriptionHtml: "<p>Nền tảng hạ tầng đám mây hàng đầu Việt Nam.</p>",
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
    owner: {
      name: "Trần Thu Hà",
      email: "ha.tran@vietcloud.vn",
    },
    createdAt: new Date("2026-06-01T08:00:00.000Z"),
    updatedAt: new Date("2026-06-20T08:00:00.000Z"),
  };

  it("renders owner info, localized quota badges, hides Reject on verified org, and shows full profile in Side Drawer", () => {
    render(
      <OrgModerationList organizations={[verifiedOrg]} activeStatus="verified" pendingCount={0} />
    );

    const tableRegion = screen.getByRole("region", {
      name: "Danh sách doanh nghiệp kiểm duyệt",
    });
    expect(within(tableRegion).getByText("VietCloud Systems")).toBeInTheDocument();
    expect(within(tableRegion).queryByRole("button", { name: /^Từ chối$/i })).not.toBeInTheDocument();

    fireEvent.click(within(tableRegion).getByRole("button", { name: "Chi tiết" }));
    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByText("Trần Thu Hà")).toBeInTheDocument();
    expect(within(sheet).getByText("(ha.tran@vietcloud.vn)")).toBeInTheDocument();
    expect(within(sheet).getByText("Tin đang mở: 5")).toBeInTheDocument();
    expect(within(sheet).getByText("Đăng trong 30 ngày: 10")).toBeInTheDocument();
    expect(within(sheet).queryByRole("button", { name: /^Từ chối$/i })).not.toBeInTheDocument();
    expect(within(sheet).getByRole("button", { name: /Tạm khóa/i })).toBeInTheDocument();
    expect(within(sheet).getByText("Nền tảng hạ tầng đám mây hàng đầu Việt Nam.")).toBeInTheDocument();
    expect(within(sheet).getByText(/123 Nguyễn Huệ, Quận 1/i)).toBeInTheDocument();
    expect(within(sheet).getByText(/Không OT/i)).toBeInTheDocument();
  });
});

describe("[P0-5] ReportsTriageList enriched target & moderation link", () => {
  const report: AdminReportFeedbackItem = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    reporterUserId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    reporterName: "Nguyễn Văn A",
    reporterEmail: "a@example.com",
    type: "scam_job",
    targetType: "job",
    targetId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    targetTitle: "Tuyển React Developer Lương 5000$",
    targetOrganizationName: "Scam Labs",
    targetStatus: "pending_moderation",
    moderationHref: "/admin/jobs?status=pending_moderation",
    descriptionPlain: "Tin nghi vấn lừa đảo đặt cọc.",
    status: "open",
    resolvedByUserId: null,
    resolvedByName: null,
    resolvedByEmail: null,
    resolutionNotePlain: null,
    resolvedAt: null,
    createdAt: new Date("2026-07-01T08:00:00.000Z"),
  };

  it("renders target title, company name, status badge, and link to moderation in compact row and Side Drawer", () => {
    render(
      <ReportsTriageList
        items={[report]}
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
    expect(within(tableRegion).getByText("Tuyển React Developer Lương 5000$")).toBeInTheDocument();
    expect(within(tableRegion).getByText(/Scam Labs/)).toBeInTheDocument();
    expect(within(tableRegion).queryByText(/job:cccccccc/i)).not.toBeInTheDocument();

    const rowModLink = within(tableRegion).getByRole("link", { name: /Mở trong Kiểm duyệt/i });
    expect(rowModLink).toHaveAttribute("href", "/admin/jobs?status=pending_moderation");

    fireEvent.click(within(tableRegion).getByRole("button", { name: "Xử lý" }));
    const drawer = screen.getByRole("dialog");
    expect(within(drawer).getAllByText("Tuyển React Developer Lương 5000$").length).toBeGreaterThanOrEqual(1);
    expect(within(drawer).getByText(/Scam Labs/)).toBeInTheDocument();
    expect(within(drawer).getByText(t("jobs.statuses.pending_moderation"))).toBeInTheDocument();
    expect(within(drawer).queryByText(/job:cccccccc/i)).not.toBeInTheDocument();
    const drawerModLink = within(drawer).getByRole("link", { name: /Mở trong Kiểm duyệt/i });
    expect(drawerModLink).toHaveAttribute("href", "/admin/jobs?status=pending_moderation");
  });
});

describe("[P1-SYS-7] AdminNavLinks active tab auto-scroll", () => {
  it("scrolls the active nav link into view on mount", () => {
    const scrollIntoViewMock = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: scrollIntoViewMock,
    });

    render(<AdminNavLinks pendingOrgsCount={1} pendingJobsCount={2} openReportsCount={3} />);

    expect(scrollIntoViewMock).toHaveBeenCalledWith({
      inline: "center",
      block: "nearest",
      behavior: "smooth",
    });
  });
});

describe("[P1-P3-2] AuditLogsTable localization, UUID shortening & severity", () => {
  it("maps action dot-enums and targetTypes to Vietnamese labels with semantic variants", () => {
    expect(formatAuditAction("admin.job.approved")).toEqual({
      label: "Phê duyệt tin tuyển dụng",
      variant: "success",
    });
    expect(formatAuditAction("admin.organization.suspended")).toEqual({
      label: "Tạm khóa doanh nghiệp",
      variant: "danger",
    });
    expect(formatAuditAction("organization.quota_updated")).toEqual({
      label: "Điều chỉnh hạn mức doanh nghiệp",
      variant: "warning",
    });
    expect(formatAuditTargetType("report_feedback")).toBe("Báo cáo & Góp ý");
    expect(formatAuditTargetType("job_skills")).toBe("Kỹ năng trên tin tuyển dụng");
    expect(formatShortUuid("22222222-2222-4222-8222-222222222222")).toBe("#22222222");
  });

  it("renders localized labels and shortened UUIDs in AuditLogsTable", () => {
    const logItem: AdminAuditLogItem = {
      id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      action: "admin.job.approved",
      targetType: "report_feedback",
      targetId: "22222222-2222-4222-8222-222222222222",
      organizationId: null,
      organizationName: null,
      organizationSlug: null,
      actorUserId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
      actorName: "Platform Superadmin",
      actorEmail: "admin@vnitjobs.me",
      metadataJson: { note: "OK" },
      createdAt: new Date("2026-07-02T10:30:00.000Z"),
    };

    render(
      <AuditLogsTable
        items={[logItem]}
        total={1}
        page={1}
        pageSize={25}
        filters={{ action: "", targetType: "", actorQuery: "", dateFrom: "", dateTo: "" }}
      />
    );

    expect(screen.getAllByText("Phê duyệt tin tuyển dụng").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("#22222222").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("22222222-2222-4222-8222-222222222222")).not.toBeInTheDocument();
  });
});

describe("[P1-P3-3] SkillsManager safe merge & delete confirmation", () => {
  const skills: AdminSkillItem[] = [
    {
      id: "11111111-1111-4111-8111-111111111111",
      name: "ReactJS",
      canonicalSlug: "reactjs",
      category: "framework",
      aliases: ["react.js"],
      isFeaturedSeo: false,
      jobsCountCached: 2,
      jobReferencesCount: 3,
    },
    {
      id: "22222222-2222-4222-8222-222222222222",
      name: "React",
      canonicalSlug: "react",
      category: "framework",
      aliases: [],
      isFeaturedSeo: true,
      jobsCountCached: 10,
      jobReferencesCount: 12,
    },
    {
      id: "33333333-3333-4333-8333-333333333333",
      name: "Zig",
      canonicalSlug: "zig",
      category: "language",
      aliases: [],
      isFeaturedSeo: false,
      jobsCountCached: 0,
      jobReferencesCount: 0,
    },
  ];

  it("defaults to fail-closed when canManageDestructiveSkills is omitted", () => {
    render(<SkillsManager skills={skills} />);

    expect(screen.getByRole("button", { name: /^Gộp kỹ năng$/i })).toBeDisabled();
    for (const deleteBtn of screen.getAllByRole("button", { name: /^Xóa$/i })) {
      expect(deleteBtn).toBeDisabled();
    }
    expect(screen.getByRole("note")).toHaveTextContent(/Superadmin/i);
  });

  it("initializes merge target to empty placeholder, disables submit until selected, and avoids raw SQL text", () => {
    render(<SkillsManager skills={skills} canManageDestructiveSkills />);

    fireEvent.click(screen.getByRole("button", { name: /^Gộp kỹ năng$/i }));
    const dialog = screen.getByRole("dialog");

    expect(within(dialog).queryByText(/job_skills/i)).not.toBeInTheDocument();
    expect(within(dialog).getByText(/tin tuyển dụng đang gắn kỹ năng này/i)).toBeInTheDocument();

    const targetSelect = within(dialog).getByLabelText(/Kỹ năng đích/i) as HTMLSelectElement;
    expect(targetSelect.value).toBe("");
    expect(
      within(dialog).getByRole("option", { name: /-- Chọn kỹ năng đích cần giữ lại --/i })
    ).toBeInTheDocument();

    const confirmBtn = within(dialog).getByRole("button", { name: /Xác nhận gộp kỹ năng/i });
    expect(confirmBtn).toBeDisabled();

    fireEvent.change(targetSelect, { target: { value: skills[1]!.id } });
    expect(confirmBtn).not.toBeDisabled();
  });

  it("requires confirmation dialog before deleting an unused skill", async () => {
    mockDeleteSkill.mockResolvedValue({ ok: true, deletedSkillId: skills[2]!.id });

    render(<SkillsManager skills={skills} canManageDestructiveSkills />);

    const deleteButtons = screen.getAllByRole("button", { name: /^Xóa$/i });
    fireEvent.click(deleteButtons[2]!);

    expect(mockDeleteSkill).not.toHaveBeenCalled();

    const confirmDialog = screen.getByRole("dialog");
    expect(within(confirmDialog).getByText("Xác nhận xóa kỹ năng")).toBeInTheDocument();

    fireEvent.click(within(confirmDialog).getByRole("button", { name: /Xác nhận xóa/i }));

    await waitFor(() => {
      expect(mockDeleteSkill).toHaveBeenCalledWith({ skillId: skills[2]!.id });
    });
  });
});
