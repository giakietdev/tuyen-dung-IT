import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { EmployerInteractiveSuite } from "@/components/employers/employer-interactive-suite";
import { LocaleNamespaceProvider, LocaleProvider } from "@/components/i18n/locale-provider";
import { PublicShell } from "@/components/layouts/public-shell";
import { SignUpForm } from "@/features/auth/components/sign-up-form";
import { buildStaticSitemapXml } from "@/features/seo/sitemaps";
import { pickClientMessages } from "@/lib/i18n";
import {
  AUTH_CLIENT_NAMESPACES,
  EMPLOYERS_CLIENT_NAMESPACES,
  ROOT_CLIENT_NAMESPACES,
} from "@/lib/i18n-namespaces";

let mockPathname = "/";
const mockPush = vi.fn();
const mockRefresh = vi.fn();
const mockSignUpEmail = vi.fn();
const mockSignInSocial = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({
    push: mockPush,
    refresh: mockRefresh,
    replace: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/auth-client", () => ({
  authClient: {
    signUp: {
      email: (...args: unknown[]) => mockSignUpEmail(...args),
    },
    signIn: {
      email: vi.fn(),
      social: (...args: unknown[]) => mockSignInSocial(...args),
    },
    signOut: vi.fn(),
  },
}));

const rootMessages = pickClientMessages("vi", ROOT_CLIENT_NAMESPACES);
const employerMessages = pickClientMessages("vi", EMPLOYERS_CLIENT_NAMESPACES);
const authMessages = pickClientMessages("vi", AUTH_CLIENT_NAMESPACES);

afterEach(() => {
  cleanup();
  mockPathname = "/";
  vi.clearAllMocks();
});

describe("PublicShell dual-track navigation", () => {
  it("shows Nhà tuyển dụng (/employers) on / and flips to Dành cho Ứng viên (/) on /employers", () => {
    mockPathname = "/";
    const { unmount } = render(
      <LocaleProvider initialLocale="vi" messages={rootMessages}>
        <PublicShell>
          <div>Home Content</div>
        </PublicShell>
      </LocaleProvider>,
    );

    const header = screen.getByRole("banner");
    const employerLinks = Array.from(header.querySelectorAll('a[href="/employers"]'));
    expect(employerLinks.length).toBeGreaterThanOrEqual(1);
    expect(employerLinks[0]).toHaveTextContent("Nhà tuyển dụng");
    expect(header.querySelector('a[href="/"]')?.textContent).not.toContain("Dành cho Ứng viên");

    // Footer also includes /employers link
    const footer = screen.getByRole("contentinfo");
    expect(footer.querySelector('a[href="/employers"]')).toHaveTextContent("Nhà tuyển dụng");

    unmount();

    mockPathname = "/employers";
    render(
      <LocaleProvider initialLocale="vi" messages={rootMessages}>
        <PublicShell>
          <div>Employers Content</div>
        </PublicShell>
      </LocaleProvider>,
    );

    const employersHeader = screen.getByRole("banner");
    const candidateTrackLinks = Array.from(employersHeader.querySelectorAll('a[href="/"]')).filter(
      (link) => link.textContent?.includes("Dành cho Ứng viên"),
    );
    expect(candidateTrackLinks).toHaveLength(1);
    expect(employersHeader.querySelector('a[href="/employers"]')).toBeNull();
  });
});

describe("EmployerInteractiveSuite Blind Scorecard & .ics slot picker", () => {
  it("updates scorecard average, unlocks team feedback, switches interview slot, and has zero emoji or Sparkles", () => {
    const { container } = render(
      <LocaleProvider initialLocale="vi" messages={rootMessages}>
        <LocaleNamespaceProvider messages={employerMessages}>
          <EmployerInteractiveSuite />
        </LocaleNamespaceProvider>
      </LocaleProvider>,
    );

    // Default scores 4 & 5 -> 4.5/5
    expect(screen.getByText(/Trung bình 4\.5\/5/)).toBeInTheDocument();

    // Update criterion 1 to 5 -> 5.0/5
    fireEvent.click(screen.getByRole("button", { name: /Chọn 5 trên 5 cho tư duy hệ thống/i }));
    expect(screen.getByText(/Trung bình 5\.0\/5/)).toBeInTheDocument();

    // Toggle Blind Scorecard unlock
    const unlockBtn = screen.getByRole("button", {
      name: /Nộp thử Scorecard để mở khóa điểm đồng đội/i,
    });
    expect(unlockBtn).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(unlockBtn);
    expect(unlockBtn).toHaveAttribute("aria-pressed", "true");
    expect(unlockBtn).toHaveTextContent(/Đã mở khóa nhận xét đồng đội/i);

    // Default slot is Thứ Năm 14:30 -> switch to Thứ Sáu 16:00
    expect(screen.getByRole("status")).toHaveTextContent("Đã chốt Thứ Năm lúc 14:30");
    const friSlot = screen.getByRole("radio", { name: /Thứ Sáu/i });
    fireEvent.click(friSlot);
    expect(friSlot).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("status")).toHaveTextContent("Đã chốt Thứ Sáu lúc 16:00");
    expect(screen.getByText(".ics ready")).toBeInTheDocument();

    // Zero emoji & zero Sparkles in source and rendered DOM
    const source = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/employers/employer-interactive-suite.tsx"),
      "utf8",
    );
    expect(source).not.toContain("Sparkles");
    expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});

describe("SignUpForm candidate/employer intent toggle", () => {
  it("pre-selects employer for /workspace, updates callbackURL & signInHref on toggle, and preserves deep candidate paths", async () => {
    mockSignUpEmail.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    mockSignInSocial.mockResolvedValue({ data: { url: "/workspace" }, error: null });

    const { unmount } = render(
      <LocaleProvider initialLocale="vi" messages={rootMessages}>
        <LocaleNamespaceProvider messages={authMessages}>
          <SignUpForm nextPath="/workspace" googleAuthEnabled />
        </LocaleNamespaceProvider>
      </LocaleProvider>,
    );

    const candidateRadio = screen.getByRole("radio", { name: /Tôi tìm việc IT/i });
    const employerRadio = screen.getByRole("radio", { name: /Tôi tuyển nhân sự IT/i });
    expect(employerRadio).toHaveAttribute("aria-checked", "true");
    expect(candidateRadio).toHaveAttribute("aria-checked", "false");

    const signInLink = screen.getByRole("link", { name: "Đăng nhập" });
    expect(signInLink).toHaveAttribute("href", "/auth/sign-in?next=%2Fworkspace");

    // Social sign-up uses /workspace
    fireEvent.click(screen.getByRole("button", { name: /Tiếp tục với Google/i }));
    await waitFor(() => {
      expect(mockSignInSocial).toHaveBeenCalledWith({
        provider: "google",
        callbackURL: "/workspace?welcome=1",
      });
    });

    // Switch to candidate -> updates signInHref to /auth/sign-in and email callbackURL to /candidate
    fireEvent.click(candidateRadio);
    expect(candidateRadio).toHaveAttribute("aria-checked", "true");
    expect(signInLink).toHaveAttribute("href", "/auth/sign-in");

    fireEvent.change(screen.getByLabelText(/Họ và tên/i), { target: { value: "Nguyễn Văn A" } });
    fireEvent.change(screen.getByLabelText(/Email/i), { target: { value: "dev@example.com" } });
    fireEvent.change(screen.getByLabelText(/^Mật khẩu/i), { target: { value: "Password123" } });
    fireEvent.click(screen.getByRole("button", { name: "Đăng ký" }));

    await waitFor(() => {
      expect(mockSignUpEmail).toHaveBeenCalledWith({
        name: "Nguyễn Văn A",
        email: "dev@example.com",
        password: "Password123",
        callbackURL: "/candidate",
      });
    });

    unmount();

    // Preserves deep candidate path like /jobs/senior-go when toggling employer -> candidate
    render(
      <LocaleProvider initialLocale="vi" messages={rootMessages}>
        <LocaleNamespaceProvider messages={authMessages}>
          <SignUpForm nextPath="/jobs/senior-go" googleAuthEnabled />
        </LocaleNamespaceProvider>
      </LocaleProvider>,
    );

    const deepCandidateRadio = screen.getByRole("radio", { name: /Tôi tìm việc IT/i });
    const deepEmployerRadio = screen.getByRole("radio", { name: /Tôi tuyển nhân sự IT/i });
    const deepSignInLink = screen.getByRole("link", { name: "Đăng nhập" });

    expect(deepCandidateRadio).toHaveAttribute("aria-checked", "true");
    expect(deepSignInLink).toHaveAttribute("href", "/auth/sign-in?next=%2Fjobs%2Fsenior-go");

    fireEvent.click(deepEmployerRadio);
    expect(deepSignInLink).toHaveAttribute("href", "/auth/sign-in?next=%2Fworkspace");

    fireEvent.click(deepCandidateRadio);
    expect(deepSignInLink).toHaveAttribute("href", "/auth/sign-in?next=%2Fjobs%2Fsenior-go");
  });
});

describe("buildStaticSitemapXml", () => {
  it("includes /employers entry", () => {
    const xml = buildStaticSitemapXml("https://vnitjobs.me");
    expect(xml).toContain("<loc>https://vnitjobs.me/employers</loc>");
    expect(xml).toContain("<changefreq>weekly</changefreq>");
    expect(xml).toContain("<priority>0.8</priority>");
  });
});
