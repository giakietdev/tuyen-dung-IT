import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SkillsManager } from "@/features/admin/components/skills-manager";
import { UserManagementList } from "@/features/admin/components/user-management-list";
import type { AdminSkillItem } from "@/features/admin/ops-service";
import type { AdminUserListItem } from "@/features/admin/users-service";
import { NotificationBell } from "@/features/notifications/components/notification-bell";

const mockPush = vi.fn();
const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    refresh: mockRefresh,
    replace: vi.fn(),
  }),
  usePathname: () => "/admin/users",
}));

const mockBanUser = vi.fn();
const mockUnbanUser = vi.fn();
const mockUpdateUserRole = vi.fn();
const mockApplySanction = vi.fn();
const mockRevokeSanction = vi.fn();
const mockVerifyStepUp = vi.fn();

vi.mock("@/features/admin/users-actions", () => ({
  banUserAction: (...args: unknown[]) => mockBanUser(...args),
  unbanUserAction: (...args: unknown[]) => mockUnbanUser(...args),
  updateUserPlatformRoleAction: (...args: unknown[]) => mockUpdateUserRole(...args),
}));

vi.mock("@/features/admin/sanctions-actions", () => ({
  applyUserSanctionAction: (...args: unknown[]) => mockApplySanction(...args),
  revokeUserSanctionAction: (...args: unknown[]) => mockRevokeSanction(...args),
}));

vi.mock("@/features/admin/step-up-actions", () => ({
  verifyAdminStepUpAction: (...args: unknown[]) => mockVerifyStepUp(...args),
}));

const mockCreateSkill = vi.fn();
const mockUpdateSkill = vi.fn();
const mockDeleteSkill = vi.fn();
const mockMergeSkills = vi.fn();

vi.mock("@/features/admin/ops-actions", () => ({
  createSkillAction: (...args: unknown[]) => mockCreateSkill(...args),
  updateSkillAction: (...args: unknown[]) => mockUpdateSkill(...args),
  deleteSkillAction: (...args: unknown[]) => mockDeleteSkill(...args),
  mergeSkillsAction: (...args: unknown[]) => mockMergeSkills(...args),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const SAMPLE_USERS: AdminUserListItem[] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    email: "actor@vnitjobs.me",
    name: "Quản trị Hiện tại",
    avatarUrl: null,
    emailVerified: true,
    platformRole: "admin",
    twoFactorEnabled: true,
    bannedAt: null,
    banReason: null,
    createdAt: new Date("2026-07-01T08:00:00.000Z"),
    updatedAt: new Date("2026-07-01T08:00:00.000Z"),
    memberships: [],
    applicationsCount: 0,
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    email: "peer-admin@vnitjobs.me",
    name: "Đồng nghiệp Admin",
    avatarUrl: null,
    emailVerified: true,
    platformRole: "admin",
    twoFactorEnabled: true,
    bannedAt: null,
    banReason: null,
    createdAt: new Date("2026-07-02T08:00:00.000Z"),
    updatedAt: new Date("2026-07-02T08:00:00.000Z"),
    memberships: [
      {
        organizationId: "99999999-9999-4999-8999-999999999999",
        name: "VietCloud Tech",
        slug: "vietcloud-tech",
        role: "owner",
      },
    ],
    applicationsCount: 1,
  },
  {
    id: "33333333-3333-4333-8333-333333333333",
    email: "candidate-no2fa@vnitjobs.me",
    name: "Ứng viên Chưa Bật 2FA",
    avatarUrl: null,
    emailVerified: true,
    platformRole: "user",
    twoFactorEnabled: false,
    bannedAt: null,
    banReason: null,
    createdAt: new Date("2026-07-03T08:00:00.000Z"),
    updatedAt: new Date("2026-07-03T08:00:00.000Z"),
    memberships: [],
    applicationsCount: 4,
  },
];

describe("v2.9-B UserManagementList & UserDetailDrawer (RBAC Gating, 2FA Warning, Self-Lock, Drawer Nav)", () => {
  it("enforces self-account lock, admin vs superadmin gating, and prev/next drawer navigation", async () => {
    mockBanUser.mockResolvedValue({
      ok: true,
      userId: SAMPLE_USERS[2]!.id,
      bannedAt: new Date(),
      banReason: "Tài khoản phát tán tin nhắn rác.",
    });

    render(
      <UserManagementList
        users={SAMPLE_USERS}
        counts={{ all: 3, active: 3, banned: 0, admins: 2 }}
        currentActorId={SAMPLE_USERS[0]!.id}
        currentActorRole="admin"
        activeStatus="all"
        activeRole="all"
        total={3}
        page={1}
        pageSize={25}
      />
    );

    const tableRegion = screen.getByRole("region", { name: "Danh sách người dùng hệ thống" });

    // 1. Open own account -> Self-account lock notice, no Ban or Role forms
    const selfRow = tableRegion.querySelector(
      `tr[data-queue-item-id="${SAMPLE_USERS[0]!.id}"]`
    ) as HTMLElement;
    fireEvent.click(within(selfRow).getByRole("button", { name: "Chi tiết" }));

    let dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/Bạn đang xem chính tài khoản của mình/i)).toBeInTheDocument();
    expect(within(dialog).queryByText("Tạm khóa tài khoản")).not.toBeInTheDocument();
    expect(within(dialog).queryByText("Phân quyền vai trò hệ thống")).not.toBeInTheDocument();

    // 2. Navigate next -> peer-admin (index 1). Regular admin MUST see superadmin-only lock notice
    fireEvent.click(within(dialog).getByRole("button", { name: "Mục tiếp theo" }));
    dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Đồng nghiệp Admin")).toBeInTheDocument();
    expect(
      within(dialog).getByText(/Chỉ Quản trị cấp cao \(Superadmin\) mới có quyền tạm khóa/i)
    ).toBeInTheDocument();
    expect(within(dialog).queryByText("Phân quyền vai trò hệ thống")).not.toBeInTheDocument();

    // 3. Navigate next -> regular user (index 2). Regular admin CAN ban regular user, but CANNOT change role
    fireEvent.click(within(dialog).getByRole("button", { name: "Mục tiếp theo" }));
    dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Ứng viên Chưa Bật 2FA")).toBeInTheDocument();
    expect(within(dialog).getByRole("heading", { name: "Tạm khóa tài khoản" })).toBeInTheDocument();
    expect(within(dialog).queryByText("Phân quyền vai trò hệ thống")).not.toBeInTheDocument();

    // Click 0-token preset + check confirm box -> submit calls banUserAction
    fireEvent.click(within(dialog).getByRole("button", { name: "Spam / Lạm dụng" }));
    fireEvent.click(within(dialog).getByRole("checkbox"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Tạm khóa tài khoản" }));
    await waitFor(() => {
      expect(mockBanUser).toHaveBeenCalledWith({
        userId: SAMPLE_USERS[2]!.id,
        duration: "permanent",
        reason: expect.stringContaining("tin nhắn rác"),
      });
    });

    // 4. Navigate prev -> back to peer-admin (index 1)
    fireEvent.click(within(dialog).getByRole("button", { name: "Mục trước" }));
    expect(within(screen.getByRole("dialog")).getByText("Đồng nghiệp Admin")).toBeInTheDocument();
  });

  it("allows superadmin to see Role section and displays 2FA warning when promoting user without 2FA", async () => {
    mockUpdateUserRole.mockResolvedValue({
      ok: true,
      userId: SAMPLE_USERS[2]!.id,
      previousRole: "user",
      nextRole: "admin",
      sessionsRevoked: false,
    });

    render(
      <UserManagementList
        users={SAMPLE_USERS}
        counts={{ all: 3, active: 3, banned: 0, admins: 2 }}
        currentActorId={SAMPLE_USERS[0]!.id}
        currentActorRole="superadmin"
        activeStatus="all"
        activeRole="all"
        total={3}
        page={1}
        pageSize={25}
      />
    );

    const tableRegion = screen.getByRole("region", { name: "Danh sách người dùng hệ thống" });
    const candidateRow = tableRegion.querySelector(
      `tr[data-queue-item-id="${SAMPLE_USERS[2]!.id}"]`
    ) as HTMLElement;
    fireEvent.click(within(candidateRow).getByRole("button", { name: "Chi tiết" }));

    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByRole("heading", { name: "Phân quyền vai trò hệ thống" })
    ).toBeInTheDocument();

    // Select "admin" for a user with twoFactorEnabled: false -> MUST render 2FA promotion warning
    const roleSelect = within(dialog).getByLabelText("Vai trò hệ thống mới");
    fireEvent.change(roleSelect, { target: { value: "admin" } });

    expect(within(dialog).getByText(/Cảnh báo 2FA:/i)).toBeInTheDocument();

    const reasonInput = within(dialog).getByLabelText("Lý do thay đổi vai trò (bắt buộc)");
    fireEvent.change(reasonInput, {
      target: { value: "Cấp quyền kiểm duyệt cho thành viên vận hành mới." },
    });

    const roleCheckbox = within(dialog).getByLabelText(
      /Tôi xác nhận đã kiểm tra đúng tài khoản và hiểu rõ tác động phân quyền hệ thống/i
    );
    fireEvent.click(roleCheckbox);

    fireEvent.click(within(dialog).getByRole("button", { name: "Cập nhật vai trò" }));

    await waitFor(() => {
      expect(mockUpdateUserRole).toHaveBeenCalledWith({
        userId: SAMPLE_USERS[2]!.id,
        nextRole: "admin",
        reason: "Cấp quyền kiểm duyệt cho thành viên vận hành mới.",
      });
    });
  });

  it("supports timed ban duration, AdminStepUpDialog retry on ADMIN_STEP_UP_REQUIRED, and soft sanctions apply/revoke", async () => {
    const sanctionedUsers: AdminUserListItem[] = [
      ...SAMPLE_USERS.slice(0, 2),
      {
        ...SAMPLE_USERS[2]!,
        activeSanctions: [
          {
            id: "44444444-4444-4444-8444-444444444444",
            scope: "chat_mute",
            reasonPlain: "Gửi tin nhắn quảng cáo nhiều lần.",
            startsAt: new Date("2026-07-03T08:00:00.000Z"),
            expiresAt: new Date("2026-07-10T08:00:00.000Z"),
            createdAt: new Date("2026-07-03T08:00:00.000Z"),
          },
        ],
      },
    ];

    mockBanUser
      .mockResolvedValueOnce({
        ok: false,
        error: "Cần xác thực lại mã 2FA (TOTP).",
        code: "ADMIN_STEP_UP_REQUIRED",
        statusCode: 403,
      })
      .mockResolvedValueOnce({
        ok: true,
        userId: sanctionedUsers[2]!.id,
        bannedAt: new Date(),
        banExpiresAt: new Date("2026-07-10T08:00:00.000Z"),
        banReason: "Tài khoản phát tán tin nhắn rác.",
      });
    mockVerifyStepUp.mockResolvedValue({
      ok: true,
      expiresAt: new Date("2026-07-03T08:15:00.000Z").toISOString(),
      ttlSeconds: 900,
    });
    mockRevokeSanction.mockResolvedValue({
      ok: true,
      sanctionId: "44444444-4444-4444-8444-444444444444",
      userId: sanctionedUsers[2]!.id,
      scope: "chat_mute",
      revokedAt: new Date(),
    });
    mockApplySanction.mockResolvedValue({
      ok: true,
      sanction: {
        id: "55555555-5555-4555-8555-555555555555",
        userId: sanctionedUsers[2]!.id,
        scope: "apply_block",
        reasonPlain: "Spam nộp hồ sơ hàng loạt.",
        startsAt: new Date(),
        expiresAt: new Date("2026-07-04T08:00:00.000Z"),
        createdAt: new Date(),
      },
    });

    render(
      <UserManagementList
        users={sanctionedUsers}
        counts={{ all: 3, active: 3, banned: 0, admins: 2 }}
        currentActorId={sanctionedUsers[0]!.id}
        currentActorRole="admin"
        activeStatus="all"
        activeRole="all"
        total={3}
        page={1}
        pageSize={25}
      />
    );

    const tableRegion = screen.getByRole("region", { name: "Danh sách người dùng hệ thống" });
    const targetRow = tableRegion.querySelector(
      `tr[data-queue-item-id="${sanctionedUsers[2]!.id}"]`
    ) as HTMLElement;
    expect(within(targetRow).getByText("1 hạn chế đang hiệu lực")).toBeInTheDocument();

    fireEvent.click(within(targetRow).getByRole("button", { name: "Chi tiết" }));
    const drawer = screen.getByRole("dialog");

    // 1. Revoke existing chat_mute sanction
    expect(within(drawer).getByText("Gửi tin nhắn quảng cáo nhiều lần.")).toBeInTheDocument();
    fireEvent.click(within(drawer).getByRole("button", { name: "Gỡ hạn chế" }));
    await waitFor(() => {
      expect(mockRevokeSanction).toHaveBeenCalledWith({
        sanctionId: "44444444-4444-4444-8444-444444444444",
      });
    });

    // 2. Apply apply_block soft sanction
    fireEvent.change(within(drawer).getByLabelText("Thời hạn áp dụng"), {
      target: { value: "24h" },
    });
    fireEvent.change(within(drawer).getByLabelText("Lý do áp dụng"), {
      target: { value: "Spam nộp hồ sơ hàng loạt." },
    });
    fireEvent.click(within(drawer).getByRole("button", { name: "Áp dụng hạn chế" }));
    await waitFor(() => {
      expect(mockApplySanction).toHaveBeenCalledWith({
        userId: sanctionedUsers[2]!.id,
        scope: "apply_block",
        duration: "24h",
        reason: "Spam nộp hồ sơ hàng loạt.",
      });
    });

    // 3. Submit 7d timed ban -> hits ADMIN_STEP_UP_REQUIRED -> opens TOTP dialog -> verifies -> retries banUserAction
    fireEvent.change(within(drawer).getByLabelText("Thời hạn khóa tài khoản"), {
      target: { value: "7d" },
    });
    fireEvent.click(within(drawer).getByRole("button", { name: "Spam / Lạm dụng" }));
    fireEvent.click(within(drawer).getByRole("checkbox"));
    fireEvent.click(within(drawer).getByRole("button", { name: "Tạm khóa tài khoản" }));

    const totpInput = await screen.findByLabelText("Mã xác thực 6 chữ số (TOTP)");
    fireEvent.change(totpInput, { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận & Tiếp tục" }));

    await waitFor(() => {
      expect(mockVerifyStepUp).toHaveBeenCalledWith({ code: "123456" });
      expect(mockBanUser).toHaveBeenCalledTimes(2);
      expect(mockBanUser).toHaveBeenLastCalledWith({
        userId: sanctionedUsers[2]!.id,
        duration: "7d",
        reason: expect.stringContaining("tin nhắn rác"),
      });
    });
  });
});

describe("v2.9-B SkillsManager Destructive Superadmin Guard", () => {
  const sampleSkills: AdminSkillItem[] = [
    {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      name: "TypeScript",
      canonicalSlug: "typescript",
      category: "language",
      aliases: ["ts"],
      jobsCountCached: 0,
      jobReferencesCount: 0,
      isFeaturedSeo: true,
    },
    {
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      name: "Go",
      canonicalSlug: "go",
      category: "language",
      aliases: ["golang"],
      jobsCountCached: 0,
      jobReferencesCount: 0,
      isFeaturedSeo: false,
    },
  ];

  it("disables Merge & Delete buttons with superadmin explanation when canManageDestructiveSkills={false}", () => {
    render(
      <SkillsManager
        skills={sampleSkills}
        allSkillsForMerge={sampleSkills}
        canManageDestructiveSkills={false}
      />
    );

    const expectedNotice =
      "Chỉ Quản trị cấp cao (Superadmin) mới có quyền gộp hoặc xóa kỹ năng.";
    expect(screen.getByRole("note")).toHaveTextContent(expectedNotice);

    // Header Merge button is disabled with explanatory title
    const headerMergeBtn = screen.getByRole("button", { name: "Gộp kỹ năng" });
    expect(headerMergeBtn).toBeDisabled();
    expect(headerMergeBtn).toHaveAttribute("title", expectedNotice);

    // Row Merge & Delete buttons are disabled even for skills with 0 references
    const rowMergeBtns = screen.getAllByRole("button", { name: /^Gộp$/ });
    const rowDeleteBtns = screen.getAllByRole("button", { name: /^Xóa$/ });
    expect(rowMergeBtns.length).toBe(2);
    expect(rowDeleteBtns.length).toBe(2);
    for (const btn of [...rowMergeBtns, ...rowDeleteBtns]) {
      expect(btn).toBeDisabled();
      expect(btn).toHaveAttribute("title", expectedNotice);
    }

    // Create & Edit remain enabled for regular admin
    expect(screen.getByRole("button", { name: "Thêm kỹ năng mới" })).not.toBeDisabled();
    for (const editBtn of screen.getAllByRole("button", { name: /^Sửa$/ })) {
      expect(editBtn).not.toBeDisabled();
    }
  });
});

describe("v2.9-B NotificationBell (Lazy Load, Optimistic Mark-Read, Tabs, Mark-All, 60s Visibility Throttle, Zero setInterval)", () => {
  const sampleNotifs = [
    {
      id: "11111111-aaaa-4111-8111-111111111111",
      type: "offer_sent",
      title: "Bạn nhận được Offer từ VietCloud",
      bodyPlain: "Xem chi tiết mức lương và thời hạn phản hồi.",
      actionUrl: "/candidate/applications/123",
      readAt: null,
      createdAt: new Date("2026-08-01T10:00:00.000Z").toISOString(),
    },
    {
      id: "22222222-bbbb-4222-8222-222222222222",
      type: "application_submitted",
      title: "Hồ sơ đã được tiếp nhận",
      bodyPlain: "Nhà tuyển dụng đã nhận được CV của bạn.",
      actionUrl: null,
      readAt: new Date("2026-08-01T09:00:00.000Z").toISOString(),
      createdAt: new Date("2026-08-01T08:00:00.000Z").toISOString(),
    },
  ];

  it("does not fetch on mount, lazy-fetches on open, supports tabs, optimistic mark-read + navigate, mark-all-read, and never calls setInterval", async () => {
    const setIntervalSpy = vi.spyOn(globalThis, "setInterval");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/notifications?filter=all") {
        return new Response(
          JSON.stringify({ ok: true, items: sampleNotifs, unreadCount: 2, nextCursor: null }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url === "/api/notifications?filter=unread") {
        return new Response(
          JSON.stringify({ ok: true, items: [sampleNotifs[0]], unreadCount: 2, nextCursor: null }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url.endsWith("/read") && init?.method === "PATCH") {
        return new Response(
          JSON.stringify({
            ok: true,
            id: sampleNotifs[0]!.id,
            readAt: new Date().toISOString(),
            unreadCount: 1,
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url === "/api/notifications/read-all" && init?.method === "POST") {
        return new Response(
          JSON.stringify({ ok: true, updatedCount: 1, unreadCount: 0 }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ ok: false }), { status: 404 });
    });

    render(<NotificationBell initialUnreadCount={2} />);

    // Zero fetch on mount + zero setInterval
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(setIntervalSpy).not.toHaveBeenCalled();

    const trigger = screen.getByRole("button", { name: "Thông báo (2 chưa đọc)" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).not.toHaveAttribute("aria-haspopup", "menu");

    // Open bell -> lazy fetches ?filter=all
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");

    const panel = await screen.findByRole("region", { name: "Bảng thông báo tài khoản" });
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "/api/notifications?filter=all",
        expect.objectContaining({ method: "GET" })
      );
      expect(within(panel).getByText("Bạn nhận được Offer từ VietCloud")).toBeInTheDocument();
      expect(within(panel).getByText("Hồ sơ đã được tiếp nhận")).toBeInTheDocument();
    });

    // Switch to "Chưa đọc" tab
    fireEvent.click(within(panel).getByRole("button", { name: "Chưa đọc" }));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "/api/notifications?filter=unread",
        expect.objectContaining({ method: "GET" })
      );
      expect(within(panel).queryByText("Hồ sơ đã được tiếp nhận")).not.toBeInTheDocument();
    });

    // Switch back to "Tất cả" tab
    fireEvent.click(within(panel).getByRole("button", { name: "Tất cả" }));
    await waitFor(() => {
      expect(within(panel).getByText("Hồ sơ đã được tiếp nhận")).toBeInTheDocument();
    });

    // Click unread notification with actionUrl -> optimistic decrement, PATCH /read, closes panel, navigates
    fireEvent.click(within(panel).getByText("Bạn nhận được Offer từ VietCloud"));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        `/api/notifications/${sampleNotifs[0]!.id}/read`,
        expect.objectContaining({ method: "PATCH" })
      );
    });
    expect(mockPush).toHaveBeenCalledWith("/candidate/applications/123");
    expect(screen.queryByRole("region", { name: "Bảng thông báo tài khoản" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Thông báo (1 chưa đọc)" })).toBeInTheDocument();

    // Reopen bell & click "Đánh dấu tất cả đã đọc"
    fireEvent.click(screen.getByRole("button", { name: "Thông báo (1 chưa đọc)" }));
    const reopenedPanel = await screen.findByRole("region", { name: "Bảng thông báo tài khoản" });
    await waitFor(() => {
      expect(within(reopenedPanel).getByRole("button", { name: "Đánh dấu tất cả đã đọc" })).not.toBeDisabled();
    });
    fireEvent.click(within(reopenedPanel).getByRole("button", { name: "Đánh dấu tất cả đã đọc" }));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "/api/notifications/read-all",
        expect.objectContaining({ method: "POST" })
      );
      expect(screen.getByRole("button", { name: "Thông báo" })).toBeInTheDocument();
    });

    // Filter out @testing-library/dom waitFor's internal checkRealTimersCallback polling
    const appIntervals = setIntervalSpy.mock.calls.filter(
      ([fn]) => !(typeof fn === "function" && fn.name === "checkRealTimersCallback")
    );
    expect(appIntervals).toHaveLength(0);

    // Static check: notification-bell.tsx MUST NOT contain setInterval
    const bellSource = fs.readFileSync(
      path.join(process.cwd(), "src/features/notifications/components/notification-bell.tsx"),
      "utf8"
    );
    expect(bellSource).not.toMatch(/\bsetInterval\b/);
  });

  it("throttles visibilitychange summaryOnly=1 badge refresh to 60 seconds", async () => {
    const baseNow = new Date("2026-08-01T12:00:00.000Z").getTime();
    let currentNow = baseNow;
    vi.spyOn(Date, "now").mockImplementation(() => currentNow);

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      return new Response(JSON.stringify({ ok: true, unreadCount: 5 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "visible",
    });

    render(<NotificationBell initialUnreadCount={1} />);

    // 30s later -> MUST be throttled (no fetch)
    currentNow = baseNow + 30_000;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(fetchSpy).not.toHaveBeenCalled();

    // 61s later -> MUST trigger summaryOnly=1 fetch and update unread badge to 5
    currentNow = baseNow + 61_000;
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(fetchSpy).toHaveBeenCalledWith(
        "/api/notifications?summaryOnly=1",
        expect.objectContaining({ method: "GET" })
      );
      expect(screen.getByRole("button", { name: "Thông báo (5 chưa đọc)" })).toBeInTheDocument();
    });

    // 10s after that sync -> throttled again
    currentNow = baseNow + 71_000;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
