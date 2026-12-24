import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { FilterRulesManager } from "@/features/admin/components/filter-rules-manager";
import { MaintenanceModeCard } from "@/features/admin/components/maintenance-mode-card";
import type { ModerationFilterRuleRecord } from "@/features/moderation/filter-rules-service";

const mockRefresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: mockRefresh,
    replace: vi.fn(),
  }),
  usePathname: () => "/admin/settings",
}));

const mockUpdateMaintenance = vi.fn();
const mockVerifyStepUp = vi.fn();
const mockUpdateTrustGraduation = vi.fn();
const mockCreateRule = vi.fn();
const mockUpdateRule = vi.fn();
const mockDeleteRule = vi.fn();
const mockTestSample = vi.fn();

vi.mock("@/features/admin/maintenance-actions", () => ({
  updateMaintenanceModeAction: (...args: unknown[]) => mockUpdateMaintenance(...args),
}));

vi.mock("@/features/admin/step-up-actions", () => ({
  verifyAdminStepUpAction: (...args: unknown[]) => mockVerifyStepUp(...args),
}));

vi.mock("@/features/admin/filter-settings-actions", () => ({
  updateTrustGraduationAction: (...args: unknown[]) => mockUpdateTrustGraduation(...args),
  createModerationFilterRuleAction: (...args: unknown[]) => mockCreateRule(...args),
  updateModerationFilterRuleAction: (...args: unknown[]) => mockUpdateRule(...args),
  deleteModerationFilterRuleAction: (...args: unknown[]) => mockDeleteRule(...args),
  testModerationFilterSampleAction: (...args: unknown[]) => mockTestSample(...args),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("v2.14-B Admin Settings UI (MaintenanceModeCard Step-Up Retry & FilterRulesManager)", () => {
  it("retries updateMaintenanceModeAction after AdminStepUpDialog verifies TOTP without wiping pending payload ref", async () => {
    mockUpdateMaintenance
      .mockResolvedValueOnce({
        ok: false,
        code: "ADMIN_STEP_UP_REQUIRED",
        error: "Cần xác thực lại mã 2FA.",
        statusCode: 403,
      })
      .mockResolvedValueOnce({
        ok: true,
        redisSynced: true,
        state: {
          enabled: true,
          messageVi: "Đang bảo trì hệ thống",
          messageEn: null,
          estimatedEndAt: null,
          retryAfterSeconds: 300,
        },
      });
    mockVerifyStepUp.mockResolvedValueOnce({
      ok: true,
      expiresAt: new Date(Date.now() + 900_000).toISOString(),
      ttlSeconds: 900,
    });

    render(
      <MaintenanceModeCard
        isSuperAdmin
        initialState={{
          enabled: false,
          messageVi: null,
          messageEn: null,
          estimatedEndAt: null,
          retryAfterSeconds: 300,
        }}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Bật chế độ bảo trì" }));
    fireEvent.change(screen.getByLabelText("Thông báo bảo trì (Tiếng Việt)"), {
      target: { value: "Đang bảo trì hệ thống" },
    });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Lưu cấu hình bảo trì" }));

    const totpInput = await screen.findByLabelText("Mã xác thực 6 chữ số (TOTP)");
    fireEvent.change(totpInput, { target: { value: "654321" } });
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận & Tiếp tục" }));

    await waitFor(() => {
      expect(mockVerifyStepUp).toHaveBeenCalledWith({ code: "654321" });
      expect(mockUpdateMaintenance).toHaveBeenCalledTimes(2);
      expect(mockUpdateMaintenance).toHaveBeenLastCalledWith({
        enabled: true,
        messageVi: "Đang bảo trì hệ thống",
        messageEn: null,
        estimatedEndAt: null,
        retryAfterSeconds: 300,
      });
    });

    expect(await screen.findByRole("status")).toBeInTheDocument();
  });

  it("renders FilterRulesManager with Trust Graduation threshold, rules table, and zero Sparkles/emojis", async () => {
    const sampleRules: ModerationFilterRuleRecord[] = [
      {
        id: "11111111-1111-4111-8111-111111111111",
        term: "chỉ tuyển nam",
        normalizedTerm: "chi tuyen nam",
        category: "discrimination",
        severity: "severe",
        matchUnaccented: true,
        reasonTemplate: "Phân biệt giới tính (Điều 8 BLLĐ 2019).",
        isActive: true,
        createdByUserId: null,
        updatedByUserId: null,
        createdAt: new Date("2026-08-01T00:00:00.000Z"),
        updatedAt: new Date("2026-08-01T00:00:00.000Z"),
      },
    ];

    mockUpdateTrustGraduation.mockResolvedValueOnce({
      ok: true,
      firstNJobsRequireReview: 3,
    });

    const { container } = render(
      <FilterRulesManager initialRules={sampleRules} initialFirstNJobsRequireReview={2} />
    );

    const emojiRe = /\p{Extended_Pictographic}/u;
    expect(container.querySelector(".lucide-sparkles")).toBeNull();
    expect(emojiRe.test(container.textContent ?? "")).toBe(false);
    expect(screen.getByText("chỉ tuyển nam")).toBeInTheDocument();
    expect(screen.getByDisplayValue("2")).toBeInTheDocument();

    fireEvent.change(screen.getByDisplayValue("2"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu ngưỡng duyệt" }));

    await waitFor(() => {
      expect(mockUpdateTrustGraduation).toHaveBeenCalledWith({ firstNJobsRequireReview: 3 });
    });
  });
});
