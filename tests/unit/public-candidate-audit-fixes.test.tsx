import { describe, it, expect, afterEach, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@testing-library/react";

const mockPush = vi.fn();
const mockRefresh = vi.fn();
let mockPathname = "/search";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    refresh: mockRefresh,
  }),
  usePathname: () => mockPathname,
}));

const mockUpsertCandidateProfileAction = vi.fn();
const mockGenerateProfileCvAction = vi.fn();
vi.mock("@/features/candidate/profile/actions", () => ({
  upsertCandidateProfileAction: (...args: unknown[]) =>
    mockUpsertCandidateProfileAction(...args),
  generateProfileCvAction: (...args: unknown[]) =>
    mockGenerateProfileCvAction(...args),
}));

const mockSearchOrgsForBlock = vi.fn();
vi.mock("@/features/candidate/privacy/actions", () => ({
  blockCompanyAction: vi.fn(),
  unblockCompanyAction: vi.fn(),
  blockDomainAction: vi.fn(),
  unblockDomainAction: vi.fn(),
  searchOrganizationsForBlockAction: (...args: unknown[]) =>
    mockSearchOrgsForBlock(...args),
}));

const mockDeleteCandidateAccountAction = vi.fn();
vi.mock("@/features/candidate/privacy/account-actions", () => ({
  deleteCandidateAccountAction: (...args: unknown[]) =>
    mockDeleteCandidateAccountAction(...args),
}));

const mockSignInEmail = vi.fn();
const mockSignInSocial = vi.fn();
const mockRequestPasswordReset = vi.fn();
const mockResetPassword = vi.fn();
const mockTwoFactorEnable = vi.fn();

vi.mock("@/lib/auth-client", () => ({
  authClient: {
    signOut: vi.fn(),
    signIn: {
      email: (...args: unknown[]) => mockSignInEmail(...args),
      social: (...args: unknown[]) => mockSignInSocial(...args),
    },
    signUp: {
      email: vi.fn(),
    },
    emailOtp: {
      requestPasswordReset: (...args: unknown[]) => mockRequestPasswordReset(...args),
      resetPassword: (...args: unknown[]) => mockResetPassword(...args),
      sendVerificationOtp: vi.fn(),
      verifyEmail: vi.fn(),
    },
    twoFactor: {
      enable: (...args: unknown[]) => mockTwoFactorEnable(...args),
      verifyTotp: vi.fn(),
      disable: vi.fn(),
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

import {
  CandidateProfileForm,
  normalizeEducationItems,
  normalizeWorkExperienceItems,
  resolveSkillDisplayName,
} from "@/features/candidate/profile/components/candidate-profile-form";
import type { CandidateProfileView } from "@/features/candidate/profile/service";
import { PublicShell, isPublicNavActive } from "@/components/layouts/public-shell";
import { CandidateShell, isCandidateNavActive } from "@/components/layouts/candidate-shell";
import { translateAuthError } from "@/features/auth/error-messages";
import { resolveDefaultPostLoginPath } from "@/features/auth/post-login";
import { SignInForm } from "@/features/auth/components/sign-in-form";
import { ForgotPasswordForm } from "@/features/auth/components/forgot-password-form";
import { TwoFactorSetupCard } from "@/features/auth/components/two-factor-setup-card";
import { SalaryCalculatorClient } from "@/features/salary/components/salary-calculator-client";
import { BLOG_ARTICLES, getBlogArticleBySlug } from "@/features/blog/articles";
import { formatShortReceiptCode } from "@/features/contact/components/contact-feedback-form";
import { PdplAccountControls } from "@/features/candidate/privacy/components/pdpl-account-controls";
import { PrivacyBlockManager } from "@/features/candidate/privacy/components/privacy-block-manager";
import { CandidateToolkitSection } from "@/components/home/candidate-toolkit-section";
import {
  CopilotDrawer,
  stripRedundantSalaryBullets,
} from "@/features/ai/components/copilot-drawer";

function buildLegacyProfileView(): CandidateProfileView {
  return {
    user: {
      id: "user-1",
      name: "Nguyễn Minh Khoa",
      email: "khoa@example.com",
      phone: "0909123456",
      avatarUrl: null,
      emailVerified: true,
    },
    profile: {
      userId: "user-1",
      headline: "Senior Fullstack Engineer",
      level: "senior",
      yearsOfExperience: 5,
      bio: "Kỹ sư hệ thống TypeScript, Next.js và PostgreSQL tại TP.HCM.",
      githubUrl: "https://github.com/khoa",
      linkedinUrl: null,
      portfolioUrl: null,
      openToWork: false,
      expectedSalaryVndGross: 50_000_000,
      preferredCitySlug: "ho-chi-minh",
      preferredWorkingForm: "hybrid",
      noticePeriod: "30 ngày",
      skills: [{ slug: "typescript", years: 5 }, { slug: "nextjs", years: 3 }],
      workExperience: [
        {
          company: "VNG Corp",
          title: "Senior Engineer",
          from: "2022-03",
          to: "present",
          highlights: ["Tối ưu latency p95 xuống 80ms", "Xây hệ thống Mini-ATS"],
        },
      ],
      projects: [],
      education: [
        {
          school: "ĐH Bách Khoa TP.HCM",
          degree: "Kỹ thuật Phần mềm",
          graduationYear: 2021,
        },
      ],
      certificates: [],
      languages: [],
      profileCompletenessScore: 85,
      updatedAt: new Date("2026-07-01T00:00:00Z"),
    },
    cvCount: 1,
    completeness: {
      score: 85,
      highTierUnlocked: true,
      checklist: [],
    },
  };
}

beforeEach(() => {
  mockPathname = "/search";
  delete document.documentElement.dataset.vnWelcomePending;
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("[P0-2] CandidateProfileForm normalization, skill labels, unsaved state & PDF auto-save", () => {
  it("normalizes legacy seed workExperience and education without dropping data", () => {
    const work = normalizeWorkExperienceItems([
      {
        company: "FPT Software",
        title: "Tech Lead",
        from: "2021-01",
        to: "present",
        highlights: ["Point A", "Point B"],
      },
    ]);
    expect(work[0]?.role).toBe("Tech Lead");
    expect(work[0]?.period).toBe("2021-01 – Hiện tại");
    expect(work[0]?.summary).toBe("Point A\nPoint B");

    const edu = normalizeEducationItems([
      { school: "UIT", degree: "KHMT", graduationYear: 2020 },
    ]);
    expect(edu[0]?.period).toBe("2020");
  });

  it("resolves canonical skill slugs to human-readable display names", () => {
    const map = new Map([
      ["typescript", "TypeScript"],
      ["nextjs", "Next.js"],
    ]);
    expect(resolveSkillDisplayName({ slug: "typescript" }, map)).toBe("TypeScript");
    expect(resolveSkillDisplayName({ slug: "nextjs" }, map)).toBe("Next.js");
    expect(resolveSkillDisplayName({ name: "Go", slug: "go" }, map)).toBe("Go");
  });

  it("renders legacy experience/education, shows unsaved badge on toggle, and auto-saves before PDF export", async () => {
    const initialView = buildLegacyProfileView();
    mockUpsertCandidateProfileAction.mockResolvedValue({
      ok: true,
      data: { view: initialView, consentLogged: true },
    });
    mockGenerateProfileCvAction.mockResolvedValue({
      ok: true,
      cv: { id: "cv-2", label: "CV Hồ sơ IT (2026-07-01)" },
    });

    render(
      <CandidateProfileForm
        initialView={initialView}
        availableSkills={[
          { name: "TypeScript", canonicalSlug: "typescript", category: "language" },
          { name: "Next.js", canonicalSlug: "nextjs", category: "framework" },
        ]}
      />,
    );

    // Normalized legacy fields rendered, never blank
    expect(screen.getByDisplayValue("2022-03 – Hiện tại")).toBeInTheDocument();
    expect(
      (screen.getByLabelText("Mô tả công việc #1") as HTMLTextAreaElement).value,
    ).toBe("Tối ưu latency p95 xuống 80ms\nXây hệ thống Mini-ATS");
    expect(screen.getByDisplayValue("2021")).toBeInTheDocument();

    // Skill labels resolved instead of raw slugs
    expect(screen.getByText("TypeScript")).toBeInTheDocument();
    expect(screen.getByText("Next.js")).toBeInTheDocument();
    const removeTsBtn = screen.getByRole("button", { name: "Xóa kỹ năng TypeScript" });
    expect(removeTsBtn.className).toContain("h-9");
    expect(removeTsBtn.className).toContain("w-9");

    // Toggle Open to Work -> displays unsaved indicators
    const openSwitch = screen.getByRole("switch");
    fireEvent.click(openSwitch);
    expect(screen.getByTestId("open-to-work-unsaved")).toBeInTheDocument();
    expect(screen.getByTestId("profile-unsaved-badge")).toBeInTheDocument();

    // Clicking Generate PDF auto-saves dirty profile before calling generateProfileCvAction
    fireEvent.click(screen.getByRole("button", { name: /Tạo CV PDF từ hồ sơ/i }));
    await waitFor(() => {
      expect(mockUpsertCandidateProfileAction).toHaveBeenCalledTimes(1);
      expect(mockGenerateProfileCvAction).toHaveBeenCalledTimes(1);
    });
  });
});

describe("[P1-SYS-1 & P1-SYS-7] Public & Candidate Navigation", () => {
  it("opens PublicShell mobile Sheet with all 4 nav links + active aria-current", () => {
    mockPathname = "/blog/viet-cv-it-chuan-ats";
    render(
      <PublicShell>
        <div>Body</div>
      </PublicShell>,
    );

    expect(isPublicNavActive("/jobs/senior-go", ["/search", "/jobs", "/viec-lam-it"])).toBe(true);
    expect(isPublicNavActive("/blog/viet-cv-it-chuan-ats", ["/blog"])).toBe(true);

    const desktopNav = screen.getByRole("navigation", { name: "Điều hướng chính" });
    expect(desktopNav.className).toContain("xl:flex");
    expect(desktopNav.className).not.toContain("md:flex");
    const desktopLinks = within(desktopNav).getAllByRole("link");
    for (const link of desktopLinks) {
      expect(link.className).toContain("whitespace-nowrap");
    }

    const menuTrigger = screen.getByRole("button", { name: "Mở menu điều hướng" });
    expect(menuTrigger.className).toContain("xl:hidden");
    fireEvent.click(menuTrigger);

    const mobileNav = screen.getByRole("navigation", { name: "Điều hướng di động" });
    expect(mobileNav).toBeInTheDocument();
    const blogLinks = screen.getAllByRole("link", { name: "Cẩm nang IT" });
    expect(blogLinks.some((link) => link.getAttribute("aria-current") === "page")).toBe(true);
  });

  it("highlights CandidateShell overview, following/alerts under saved tab, and mounts CopilotDrawer", async () => {
    expect(
      isCandidateNavActive("/candidate", { href: "/candidate", exact: true }),
    ).toBe(true);
    expect(
      isCandidateNavActive("/candidate/profile", { href: "/candidate", exact: true }),
    ).toBe(false);
    expect(
      isCandidateNavActive("/candidate/following", {
        href: "/candidate/saved",
        matchPrefixes: ["/candidate/saved", "/candidate/following", "/candidate/alerts"],
      }),
    ).toBe(true);
    expect(
      isCandidateNavActive("/candidate/alerts", {
        href: "/candidate/saved",
        matchPrefixes: ["/candidate/saved", "/candidate/following", "/candidate/alerts"],
      }),
    ).toBe(true);

    render(
      <CandidateShell
        user={{ name: "Dev User", email: "dev@vnitjobs.me" }}
        currentPath="/candidate/following"
      >
        <div>Candidate content</div>
      </CandidateShell>,
    );

    const candidateNav = screen.getByRole("navigation", { name: "Điều hướng ứng viên" });
    expect(candidateNav.className).toContain("vn-no-scrollbar");
    expect(screen.getByRole("link", { name: "Tổng quan" })).toHaveAttribute("href", "/candidate");
    expect(screen.getByRole("link", { name: "Đã lưu" })).toHaveAttribute("aria-current", "page");

    // ⌘K opens CopilotDrawer inside CandidateShell
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });
});

describe("[P1-P1-1] Auth Flows, Vietnamese Errors & Google OAuth Guard", () => {
  it("translates Better Auth English error messages to Vietnamese", () => {
    expect(translateAuthError({ message: "Invalid email or password" })).toBe(
      "Email hoặc mật khẩu không chính xác.",
    );
    expect(translateAuthError({ message: "Invalid origin", status: 403 })).toContain(
      "không khớp tên miền hợp lệ",
    );
    expect(translateAuthError({ message: "Invalid origin", status: 403 })).not.toContain(
      "mật khẩu",
    );
    expect(translateAuthError({ code: "OTP_EXPIRED" })).toContain("hết hạn");
    expect(translateAuthError({ message: "User already exists" })).toContain("đã được đăng ký");

    // Role-aware default post-login redirect resolution
    expect(
      resolveDefaultPostLoginPath({
        platformRole: "admin",
        twoFactorEnabled: true,
        firstOrgSlug: "techviet-labs",
      }),
    ).toBe("/admin");
    expect(
      resolveDefaultPostLoginPath({
        platformRole: "user",
        twoFactorEnabled: false,
        firstOrgSlug: "techviet-labs",
      }),
    ).toBe("/workspace/techviet-labs");
    expect(
      resolveDefaultPostLoginPath({
        platformRole: "user",
        twoFactorEnabled: false,
        firstOrgSlug: null,
      }),
    ).toBe("/candidate");
  });

  it("hides Google OAuth when disabled, shows inline-only VI error, and never sets white-screen veil on Google click", async () => {
    const { rerender } = render(<SignInForm googleAuthEnabled={false} />);
    expect(screen.queryByRole("button", { name: /Tiếp tục với Google/i })).toBeNull();
    expect(screen.getByRole("link", { name: "Quên mật khẩu?" })).toHaveAttribute(
      "href",
      "/auth/forgot-password",
    );

    rerender(<SignInForm googleAuthEnabled={true} />);

    mockSignInEmail.mockResolvedValueOnce({
      error: { message: "Invalid email or password" },
    });

    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "dev@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Mật khẩu"), {
      target: { value: "WrongPass123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Đăng nhập" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Email hoặc mật khẩu không chính xác.");
    expect(mockToastError).not.toHaveBeenCalled();

    // Clicking Google OAuth must NOT set premature welcome veil
    mockSignInSocial.mockResolvedValueOnce({ data: {} });
    fireEvent.click(screen.getByRole("button", { name: /Tiếp tục với Google/i }));
    await waitFor(() => {
      expect(mockSignInSocial).toHaveBeenCalledTimes(1);
    });
    expect(document.documentElement.dataset.vnWelcomePending).toBeUndefined();
  });

  it("sends forget-password OTP and resets password in ForgotPasswordForm", async () => {
    mockRequestPasswordReset.mockResolvedValueOnce({ data: { success: true } });
    mockResetPassword.mockResolvedValueOnce({ data: { success: true } });

    render(<ForgotPasswordForm />);

    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "dev@vnitjobs.me" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Gửi mã OTP/i }));

    await waitFor(() => {
      expect(mockRequestPasswordReset).toHaveBeenCalledWith({ email: "dev@vnitjobs.me" });
    });

    fireEvent.change(screen.getByLabelText(/Mã xác thực OTP/i), {
      target: { value: "123456" },
    });
    fireEvent.change(screen.getByLabelText("Mật khẩu mới"), {
      target: { value: "NewPass2026" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Đặt lại mật khẩu" }));

    await waitFor(() => {
      expect(mockResetPassword).toHaveBeenCalledWith({
        email: "dev@vnitjobs.me",
        otp: "123456",
        password: "NewPass2026",
      });
    });
  });
});

describe("[P1-P1-2, P1-P1-4, P1-P1-5, P1-P1-6, P2-P1-7] Salary, Blog, Privacy & Polish", () => {
  it("renders mobile stacked cards & non-breaking currency formatting in SalaryCalculatorClient", () => {
    render(<SalaryCalculatorClient initialAmountVnd={50_000_000} />);
    expect(screen.getByTestId("pit-brackets-mobile")).toBeInTheDocument();
    expect(screen.getByTestId("employer-cost-mobile")).toBeInTheDocument();
    expect(screen.getByTestId("primary-salary-output").textContent).toContain("\u00A0₫");
  });

  it("provides 3 real Vietnamese IT guides and returns undefined for unknown slugs", () => {
    expect(BLOG_ARTICLES).toHaveLength(3);
    expect(getBlogArticleBySlug("luat-thue-tncn-2026-cho-dev-it")).toBeDefined();
    expect(getBlogArticleBySlug("viet-cv-it-chuan-ats")).toBeDefined();
    expect(getBlogArticleBySlug("deal-luong-product-vs-outsourcing")).toBeDefined();
    expect(getBlogArticleBySlug("unknown-slug-404")).toBeUndefined();
  });

  it("shortens receipt UUID to #XXXXXXXX and trims PDPL delete phrase", async () => {
    expect(formatShortReceiptCode("a1b2c3d4-9999-4999-8999-999999999999")).toBe("#A1B2C3D4");

    mockDeleteCandidateAccountAction.mockResolvedValueOnce({ ok: true, data: {} });
    render(<PdplAccountControls />);
    fireEvent.click(screen.getByRole("button", { name: /Yêu cầu xóa tài khoản/i }));

    const confirmInput = screen.getByLabelText(/XOA TAI KHOAN/i);
    fireEvent.change(confirmInput, { target: { value: "  XOA TAI KHOAN  " } });
    const submitBtn = screen.getByRole("button", { name: /Xóa tài khoản vĩnh viễn/i });
    expect(submitBtn).toBeEnabled();
  });

  it("queries server search in PrivacyBlockManager when typing beyond preloaded 50 orgs", async () => {
    mockSearchOrgsForBlock.mockResolvedValueOnce({
      ok: true,
      items: [
        {
          id: "org-99",
          name: "Zeta Labs Vietnam",
          slug: "zeta-labs",
          verifiedEmailDomains: ["zetalabs.vn"],
        },
      ],
    });

    render(
      <PrivacyBlockManager
        initialBlocks={{ companies: [], domains: [] }}
        verifiedCompanies={[]}
      />,
    );

    fireEvent.change(screen.getByPlaceholderText(/Tìm công ty/i), {
      target: { value: "Zeta" },
    });

    await waitFor(() => {
      expect(mockSearchOrgsForBlock).toHaveBeenCalledWith("Zeta");
      expect(screen.getByText("Zeta Labs Vietnam")).toBeInTheDocument();
    });
  });

  it("hides otpauth:// inside collapsible details and offers Copy All backup codes in TwoFactorSetupCard", async () => {
    mockTwoFactorEnable.mockResolvedValueOnce({
      data: {
        totpURI: "otpauth://totp/VN.ITJobs:dev@vnitjobs.me?secret=JBSWY3DPEHPK3PXP&issuer=VN.ITJobs",
        backupCodes: ["CODE-1111", "CODE-2222"],
      },
    });

    render(<TwoFactorSetupCard initialEnabled={false} userEmail="dev@vnitjobs.me" />);
    expect(screen.getByText("Chưa bật 2FA").className).toContain("whitespace-nowrap");

    fireEvent.change(screen.getByLabelText(/Xác nhận mật khẩu hiện tại/i), {
      target: { value: "SecretPass123" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Bắt đầu thiết lập 2FA/i }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Sao chép tất cả/i })).toBeInTheDocument();
    });
    const detailsEl = screen.getByTestId("totp-uri").closest("details");
    expect(detailsEl).not.toBeNull();
    expect(detailsEl?.open).toBe(false);
  });

  it("wires Bento Tile 3 click to pre-fill CopilotDrawer and strips duplicated salary bullets", () => {
    const cleaned = stripRedundantSalaryBullets(
      "Với lương Gross 45 triệu tại Vùng I (0 người phụ thuộc):\n• Lương Gross: 45.000.000 ₫\n• Bảo hiểm NLĐ: 4.725.000 ₫\n• Thuế TNCN: 3.120.000 ₫\n• Thực nhận (Net): 37.155.000 ₫",
      true,
    );
    expect(cleaned).toBe("Với lương Gross 45 triệu tại Vùng I (0 người phụ thuộc):");

    render(
      <>
        <CandidateToolkitSection />
        <CopilotDrawer open={true} onOpenChange={vi.fn()} />
      </>,
    );

    const starterBtn = screen.getByRole("button", {
      name: /45 triệu Gross theo luật 2026 còn bao nhiêu Net/i,
    });
    fireEvent.click(starterBtn);

    const input = screen.getByRole("textbox", { name: /Trợ lý nghề nghiệp AI/i });
    expect((input as HTMLInputElement).value).toBe(
      "45 triệu Gross theo luật 2026 còn bao nhiêu Net?",
    );
  });
});
