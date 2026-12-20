import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import {
  findAuditActionKeysByLabel,
  formatAuditAction,
  formatAuditTargetType,
} from "@/features/admin/audit-formatters";
import { AuditLogsTable } from "@/features/admin/components/audit-logs-table";
import { OrgModerationList } from "@/features/admin/components/org-moderation-list";
import { ReportsTriageList } from "@/features/admin/components/reports-triage-list";
import {
  PUBLIC_CONTACT_FEEDBACK_TYPES,
  submitContactFeedbackSchema,
} from "@/features/admin/ops-schemas";
import type { AdminReportFeedbackItem } from "@/features/admin/ops-service";
import type {
  AdminAuditLogItem,
  AdminOrganizationListItem,
} from "@/features/admin/queries";
import { CandidateChatPanel } from "@/features/applications/components/candidate-chat-panel";
import { getInFlightFreezeStatus } from "@/features/moderation/in-flight-guard";
import { extractTrustedClientIp } from "@/lib/request-ip";

vi.mock("@/hooks/use-realtime-channel", () => ({
  useRealtimeChannel: () => ({ connected: false, mode: "polling" }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
    replace: vi.fn(),
  }),
  usePathname: () => "/admin/organizations",
}));

vi.mock("@/features/admin/actions", () => ({
  approveOrganizationAction: vi.fn(),
  rejectOrganizationAction: vi.fn(),
  suspendOrganizationAction: vi.fn(),
  unbanOrganizationAction: vi.fn(),
}));

vi.mock("@/features/admin/ops-actions", () => ({
  updateOrganizationQuotaAction: vi.fn(),
  updateReportStatusAction: vi.fn(),
  bulkUpdateReportsByTargetAction: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("v2.8.2 P2-06d: extractTrustedClientIp", () => {
  it("prioritizes x-vercel-forwarded-for (leftmost valid) over cf/real/xff", () => {
    const h = new Headers({
      "x-vercel-forwarded-for": "invalid-token, 203.0.113.5, 198.51.100.9",
      "cf-connecting-ip": "198.51.100.20",
      "x-real-ip": "198.51.100.30",
      "x-forwarded-for": "1.2.3.4, 198.51.100.40",
    });
    expect(extractTrustedClientIp(h)).toBe("203.0.113.5");
  });

  it("falls back to cf-connecting-ip then x-real-ip then rightmost valid x-forwarded-for", () => {
    expect(
      extractTrustedClientIp(
        new Headers({
          "cf-connecting-ip": "198.51.100.20",
          "x-real-ip": "198.51.100.30",
          "x-forwarded-for": "9.9.9.9, 198.51.100.40",
        })
      )
    ).toBe("198.51.100.20");

    expect(
      extractTrustedClientIp(
        new Headers({
          "x-real-ip": "198.51.100.30:443",
          "x-forwarded-for": "9.9.9.9, 198.51.100.40",
        })
      )
    ).toBe("198.51.100.30");

    // Resists client-spoofed leftmost x-forwarded-for IP by picking rightmost valid hop
    expect(
      extractTrustedClientIp(
        new Headers({
          "x-forwarded-for": "1.1.1.1, 203.0.113.77, not-an-ip",
        })
      )
    ).toBe("203.0.113.77");
  });

  it("handles IPv6 literals, bracketed IPv6 with port, and rejects malformed headers", () => {
    expect(
      extractTrustedClientIp(new Headers({ "x-forwarded-for": "[2001:db8::1]:8443" }))
    ).toBe("2001:db8::1");
    expect(extractTrustedClientIp(new Headers({ "x-real-ip": "2001:db8::abcd" }))).toBe(
      "2001:db8::abcd"
    );
    expect(extractTrustedClientIp(new Headers({ "x-forwarded-for": "999.999.999.999, junk" }))).toBeNull();
    expect(extractTrustedClientIp(undefined)).toBeNull();
  });
});

describe("v2.8.2 P1-03: getInFlightFreezeStatus", () => {
  const healthyTarget = {
    orgVerificationStatus: "verified" as const,
    orgBannedAt: null,
    orgDeletedAt: null,
    jobStatus: "published" as const,
    jobPausedByEmployer: false,
    jobDeletedAt: null,
  };

  it("allows healthy published jobs and employer-paused jobs", () => {
    expect(getInFlightFreezeStatus(healthyTarget)).toEqual({
      isFrozen: false,
      reasonCode: null,
      message: null,
    });

    expect(
      getInFlightFreezeStatus({
        ...healthyTarget,
        jobStatus: "paused",
        jobPausedByEmployer: true,
      })
    ).toEqual({
      isFrozen: false,
      reasonCode: null,
      message: null,
    });
  });

  it("enforces freeze priority order ORG_SUSPENDED -> ORG_UNVERIFIED -> JOB_DELETED -> JOB_ADMIN_HIDDEN", () => {
    const suspended = getInFlightFreezeStatus({
      ...healthyTarget,
      orgVerificationStatus: "suspended",
      orgBannedAt: new Date("2026-06-01T00:00:00Z"),
      jobStatus: "paused",
      jobPausedByEmployer: false,
      jobDeletedAt: new Date("2026-06-01T00:00:00Z"),
    });
    expect(suspended.isFrozen).toBe(true);
    expect(suspended.reasonCode).toBe("ORG_SUSPENDED");
    expect(suspended.message).toBeTruthy();

    const deletedOrg = getInFlightFreezeStatus({
      ...healthyTarget,
      orgDeletedAt: new Date("2026-06-01T00:00:00Z"),
    });
    expect(deletedOrg.reasonCode).toBe("ORG_SUSPENDED");

    const unverified = getInFlightFreezeStatus({
      ...healthyTarget,
      orgVerificationStatus: "pending",
      jobDeletedAt: new Date("2026-06-01T00:00:00Z"),
    });
    expect(unverified.isFrozen).toBe(true);
    expect(unverified.reasonCode).toBe("ORG_UNVERIFIED");

    const deletedJob = getInFlightFreezeStatus({
      ...healthyTarget,
      jobDeletedAt: new Date("2026-06-01T00:00:00Z"),
      jobStatus: "paused",
      jobPausedByEmployer: false,
    });
    expect(deletedJob.isFrozen).toBe(true);
    expect(deletedJob.reasonCode).toBe("JOB_DELETED");

    const adminHidden = getInFlightFreezeStatus({
      ...healthyTarget,
      jobStatus: "paused",
      jobPausedByEmployer: false,
    });
    expect(adminHidden.isFrozen).toBe(true);
    expect(adminHidden.reasonCode).toBe("JOB_ADMIN_HIDDEN");
  });
});

describe("v2.8.2 P2-04: audit-formatters localization & Vietnamese label search", () => {
  it("formats newly added job and workspace member actions plus member target type", () => {
    expect(formatAuditAction("job.publish")).toEqual({
      label: "Xuất bản tin tuyển dụng",
      variant: "success",
    });
    expect(formatAuditAction("job.submit_moderation")).toEqual({
      label: "Gửi tin chờ kiểm duyệt",
      variant: "warning",
    });
    expect(formatAuditAction("workspace.member_role_updated")).toEqual({
      label: "Cập nhật vai trò thành viên",
      variant: "warning",
    });
    expect(formatAuditAction("workspace.member_removed")).toEqual({
      label: "Xóa thành viên khỏi Workspace",
      variant: "danger",
    });
    expect(formatAuditTargetType("member")).toBe("Thành viên Workspace");
    expect(formatAuditTargetType("review")).toBe("Đánh giá công ty");
  });

  it("matches audit action keys by accented and unaccented Vietnamese labels", () => {
    expect(findAuditActionKeysByLabel("xuất bản")).toContain("job.publish");
    expect(findAuditActionKeysByLabel("xuat ban tin")).toContain("job.publish");
    expect(findAuditActionKeysByLabel("phe duyet tin")).toContain("admin.job.approved");
    expect(findAuditActionKeysByLabel("tam khoa doanh nghiep")).toContain(
      "admin.organization.suspended"
    );
    expect(findAuditActionKeysByLabel("   ")).toEqual([]);
  });
});

describe("v2.8.2 P1-02: submitContactFeedbackSchema public lockdown", () => {
  it("accepts only the 5 public contact types and strips/rejects internal target injection", () => {
    expect(PUBLIC_CONTACT_FEEDBACK_TYPES).toEqual([
      "bug_report",
      "feature_feedback",
      "scam_job",
      "spam_company",
      "abuse_message",
    ]);

    const rejectedReview = submitContactFeedbackSchema.safeParse({
      type: "review_violation",
      descriptionPlain: "Trying to forge a review violation report from public form",
    });
    expect(rejectedReview.success).toBe(false);

    const rejectedLocation = submitContactFeedbackSchema.safeParse({
      type: "wrong_company_location",
      descriptionPlain: "Trying to forge wrong company location from public form",
    });
    expect(rejectedLocation.success).toBe(false);

    const parsed = submitContactFeedbackSchema.safeParse({
      type: "bug_report",
      descriptionPlain: "Trang tìm kiếm bị lỗi nhẹ khi gõ bộ lọc mới.",
      reporterEmail: "User@Example.COM",
      targetType: "review",
      targetId: "11111111-1111-4111-8111-111111111111",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.reporterEmail).toBe("user@example.com");
      expect("targetType" in parsed.data).toBe(false);
      expect("targetId" in parsed.data).toBe(false);
    }
  });
});

describe("v2.8.2 P3-01 & P2-04 UI Polish Components", () => {
  it("deduplicates city suffix in OrgModerationList profile sheet (no 'Hà Nội, Hà Nội')", () => {
    const hanoiOrg: AdminOrganizationListItem = {
      id: "11111111-1111-4111-8111-111111111111",
      name: "Hanoi AI Labs",
      slug: "hanoi-ai-labs",
      logoUrl: null,
      websiteUrl: "https://hanoiailabs.vn",
      citySlug: "ha-noi",
      address: "18 Duy Tân, Cầu Giấy, Hà Nội",
      taxCode: "0109998888",
      companyModel: "startup",
      companySize: "1_49",
      workingTime: "Thứ 2 – Thứ 6",
      overtimePolicy: "Không OT",
      descriptionHtml: "<p>Phòng lab AI tại Hà Nội.</p>",
      verificationStatus: "pending",
      verifiedEmailDomains: [],
      verifiedAt: null,
      bannedAt: null,
      banReason: null,
      freeActiveJobLimit: 5,
      freeMonthlyPublishCap: 10,
      dailyTalentInviteCap: 10,
      jobsCount: 1,
      membersCount: 2,
      owner: { name: "Lê Minh", email: "minh@hanoiailabs.vn" },
      createdAt: new Date("2026-07-01T08:00:00.000Z"),
      updatedAt: new Date("2026-07-01T08:00:00.000Z"),
    };

    render(
      <OrgModerationList organizations={[hanoiOrg]} activeStatus="pending" pendingCount={1} />
    );

    const tableRegion = screen.getByRole("region", {
      name: "Danh sách doanh nghiệp kiểm duyệt",
    });
    fireEvent.click(within(tableRegion).getByRole("button", { name: "Chi tiết" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("18 Duy Tân, Cầu Giấy, Hà Nội")).toBeInTheDocument();
    expect(within(dialog).queryByText(/Hà Nội,\s*Hà Nội/i)).not.toBeInTheDocument();
  });

  it("renders review/member filter options and expands forensics (IP Hash & User-Agent) in AuditLogsTable", () => {
    const logItem: AdminAuditLogItem = {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      action: "job.publish",
      targetType: "job",
      targetId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      organizationId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      organizationName: "TechViet Labs",
      organizationSlug: "techviet-labs",
      actorUserId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      actorName: "HR Owner",
      actorEmail: "hr@techviet.vn",
      ipHash: "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
      userAgent: "Mozilla/5.0 (Playwright-v282-Audit)",
      metadataJson: { status: "published" },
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

    expect(screen.getByRole("option", { name: "Đánh giá công ty" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Thành viên Workspace" })).toBeInTheDocument();
    expect(screen.getAllByText("Xuất bản tin tuyển dụng").length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getAllByRole("button", { name: /Xem chi tiết/i })[0]!);
    expect(screen.getAllByText("9f86d081884c7d65…").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Mozilla/5.0 (Playwright-v282-Audit)").length).toBeGreaterThanOrEqual(
      1
    );
  });

  it("renders review report card with review icon and deep-link id in ReportsTriageList", () => {
    const reviewReport: AdminReportFeedbackItem = {
      id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
      reporterUserId: null,
      reporterName: null,
      reporterEmail: "reporter@example.com",
      type: "review_violation",
      targetType: "review",
      targetId: "ffffffff-ffff-4fff-8fff-ffffffffffff",
      targetTitle: "Môi trường áp lực nhưng học hỏi nhiều",
      targetOrganizationName: "TechViet Labs",
      targetStatus: "published",
      moderationHref:
        "/admin/reviews?status=published&id=ffffffff-ffff-4fff-8fff-ffffffffffff",
      descriptionPlain: "Nội dung có nêu tên cá nhân cụ thể trong công ty.",
      status: "open",
      resolvedByUserId: null,
      resolvedByName: null,
      resolvedByEmail: null,
      resolutionNotePlain: null,
      resolvedAt: null,
      createdAt: new Date("2026-07-02T11:00:00.000Z"),
    };

    const { container } = render(
      <ReportsTriageList
        items={[reviewReport]}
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
    expect(
      within(tableRegion).getByText("Môi trường áp lực nhưng học hỏi nhiều")
    ).toBeInTheDocument();
    const modLink = within(tableRegion).getByRole("link", { name: /Mở trong Kiểm duyệt/i });
    expect(modLink).toHaveAttribute(
      "href",
      "/admin/reviews?status=published&id=ffffffff-ffff-4fff-8fff-ffffffffffff"
    );

    fireEvent.click(within(tableRegion).getByRole("button", { name: "Xử lý" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog.querySelector("svg.lucide-message-square-text")).not.toBeNull();
    expect(container.querySelector("svg.lucide-message-square-text")).not.toBeNull();
  });

  it("shows moderation soft-freeze read-only copy instead of 14-day archive copy in CandidateChatPanel", () => {
    render(
      <CandidateChatPanel
        applicationId="11111111-1111-4111-8111-111111111111"
        organizationName="TechViet Labs"
        initialThread={{
          applicationId: "11111111-1111-4111-8111-111111111111",
          messages: [],
          unreadCount: 0,
          isReadOnly: true,
          readOnlyReason: "moderation_frozen",
          readOnlyAt: null,
        }}
      />
    );

    const banner = screen.getByTestId("chat-readonly-banner");
    expect(banner).toHaveTextContent(
      "Hội thoại đang tạm chuyển sang chế độ chỉ đọc do tin tuyển dụng hoặc doanh nghiệp đang được quản trị viên rà soát."
    );
    expect(banner).not.toHaveTextContent("quá 14 ngày");
  });
});
