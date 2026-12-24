import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { PublicShell } from "@/components/layouts/public-shell";
import { CandidateShell } from "@/components/layouts/candidate-shell";
import { WorkspaceShell } from "@/components/layouts/workspace-shell";
import { AdminNavLinks } from "@/app/admin/admin-nav-links";
import { BrandMascot } from "@/components/brand/brand-mascot";
import {
  getTimeOfDayGreeting,
  LoginWelcomeSplash,
} from "@/components/motion/login-welcome-splash";
import { HomeMarqueeBand } from "@/components/home/home-marquee-band";
import { PlayfulBentoGrid } from "@/components/home/playful-bento-grid";
import { PlayfulHeroStage } from "@/components/home/playful-hero-stage";
import { TechLogo } from "@/components/icons/tech-logos";
import { KineticMarquee } from "@/components/motion/kinetic-marquee";
import { getCompanyMonogramTone, getSkillCategoryTone } from "@/lib/brand-color";
import {
  WELCOME_STORAGE_KEY,
  appendWelcomeQuery,
  clearLoginWelcomePending,
  markLoginWelcomePending,
} from "@/lib/welcome-splash";

const mockPush = vi.fn();
const mockRefresh = vi.fn();
const mockSignOut = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    refresh: mockRefresh,
    replace: vi.fn(),
  }),
  usePathname: () => null,
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/auth-client", () => ({
  authClient: {
    signOut: (...args: unknown[]) => mockSignOut(...args),
  },
}));

afterEach(() => {
  cleanup();
  clearLoginWelcomePending();
  window.history.replaceState(null, "", "/");
  vi.clearAllMocks();
});

describe("PublicShell and CopilotDrawer", () => {
  it("renders Trợ lý AI trigger in header without floating z-[9000] button, toggles with Ctrl+K and closes on Escape", async () => {
    const { container } = render(
      <PublicShell>
        <div>Nội dung trang công khai</div>
      </PublicShell>,
    );

    expect(screen.getByRole("link", { name: /VN\.ITJobs/i })).toBeInTheDocument();
    expect(screen.getByText("Nội dung trang công khai")).toBeInTheDocument();

    const trigger = screen.getByRole("button", { name: /Trợ lý AI/i });
    expect(trigger).toBeInTheDocument();
    expect(container.querySelector(".z-\\[9000\\]")).toBeNull();

    // Drawer is initially closed
    expect(screen.queryByRole("dialog", { name: /Trợ lý nghề nghiệp AI/i })).not.toBeInTheDocument();

    // Open with Ctrl+K
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(
      await screen.findByRole("dialog", { name: /Trợ lý nghề nghiệp AI/i }),
    ).toBeInTheDocument();

    // Close with Escape
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: /Trợ lý nghề nghiệp AI/i })).not.toBeInTheDocument();

    // Open by clicking trigger button and close by clicking backdrop
    fireEvent.click(trigger);
    expect(
      await screen.findByRole("dialog", { name: /Trợ lý nghề nghiệp AI/i }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("sheet-backdrop"));
    expect(screen.queryByRole("dialog", { name: /Trợ lý nghề nghiệp AI/i })).not.toBeInTheDocument();
  });

  it("renders the inline SVG BrandMark inside the brand link with a single view-transition-name", () => {
    const { container } = render(
      <PublicShell heroTone="dark">
        <div>Trang chủ</div>
      </PublicShell>,
    );

    const brandLink = screen.getByRole("link", { name: /VN\.ITJobs/i });
    expect(brandLink.querySelector("svg.vn-brand")).not.toBeNull();
    expect(container.querySelector("header")?.getAttribute("data-tone")).toBe("dark");

    const named = Array.from(container.querySelectorAll<SVGElement>("svg.vn-brand")).filter(
      (node) => node.style.getPropertyValue("view-transition-name") === "brand-mark",
    );
    expect(named.length).toBeLessThanOrEqual(1);
  });

  it("exposes a direct Đăng xuất action in the user menu without nested button>a elements", async () => {
    mockSignOut.mockResolvedValue({ data: { success: true }, error: null });

    const { container } = render(
      <PublicShell user={{ name: "Nguyễn Minh", email: "dev.minh@example.com" }}>
        <div>Trang công khai</div>
      </PublicShell>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Nguyễn Minh/i }));
    expect(container.querySelector("button a")).toBeNull();
    expect(screen.getByRole("menuitem", { name: /Ứng viên/i }).tagName).toBe("A");

    const signOutItem = screen.getByRole("menuitem", { name: /Đăng xuất/i });
    expect(signOutItem).toBeInTheDocument();

    fireEvent.click(signOutItem);

    await waitFor(() => {
      expect(mockSignOut).toHaveBeenCalledTimes(1);
      expect(mockPush).toHaveBeenCalledWith("/");
      expect(mockRefresh).toHaveBeenCalledTimes(1);
    });
  });
});

describe("KineticMarquee WCAG 2.2.2 pause control", () => {
  it("renders a keyboard button that flips Tạm dừng / Chạy tiếp without aria-pressed and pauses the track", () => {
    const { container } = render(
      <KineticMarquee
        label="Kỹ năng IT phổ biến"
        items={[
          <a key="ts" href="#typescript">
            TypeScript
          </a>,
          <button key="go" type="button">
            Go
          </button>,
        ]}
      />,
    );

    const region = screen.getByRole("region", { name: "Kỹ năng IT phổ biến" });
    expect(region.getAttribute("data-paused")).toBe("false");

    // Clone row stays hidden from screen readers and tab order via aria-hidden + tabIndex=-1,
    // without `inert` so pointer hover & clicks work 100% across both copies.
    const clone = container.querySelector(".vn-marquee-clone");
    expect(clone?.getAttribute("aria-hidden")).toBe("true");
    expect(clone?.hasAttribute("inert")).toBe(false);
    const clonedInteractive = clone?.querySelectorAll("a, button") ?? [];
    expect(clonedInteractive.length).toBe(2);
    for (const el of clonedInteractive) {
      expect(el.getAttribute("tabindex")).toBe("-1");
    }

    const pauseButton = screen.getByRole("button", { name: "Tạm dừng" });
    expect(pauseButton.tagName).toBe("BUTTON");
    expect(pauseButton.hasAttribute("aria-pressed")).toBe(false);

    fireEvent.click(pauseButton);
    expect(region.getAttribute("data-paused")).toBe("true");

    const resumeButton = screen.getByRole("button", { name: "Chạy tiếp" });
    expect(resumeButton.hasAttribute("aria-pressed")).toBe(false);

    fireEvent.click(resumeButton);
    expect(region.getAttribute("data-paused")).toBe("false");
    expect(screen.getByRole("button", { name: "Tạm dừng" })).toBeInTheDocument();
  });

  it("renders HomeMarqueeBand cleanly without a visible pause button (hover/focus-pause)", () => {
    render(
      <HomeMarqueeBand
        skills={[
          { label: "TypeScript", href: "/viec-lam-it/typescript", category: "language" },
          { label: "Go", href: "/viec-lam-it/go", category: "language" },
        ]}
      />,
    );

    expect(screen.queryByRole("button", { name: /Tạm dừng|Chạy tiếp/i })).toBeNull();
    expect(screen.getByRole("region", { name: "Kỹ năng IT phổ biến" })).toBeInTheDocument();
  });

  it("renders PlayfulHeroStage and PlayfulBentoGrid interactive toys without emojis", () => {
    const emojiRe = /\p{Extended_Pictographic}/u;

    const { container: heroContainer } = render(<PlayfulHeroStage />);
    expect(emojiRe.test(heroContainer.textContent ?? "")).toBe(false);
    const saveDemoBtn = screen.getByRole("button", { name: "Lưu thử tin minh họa" });
    fireEvent.click(saveDemoBtn);
    expect(screen.getByText("Đã lưu!")).toBeInTheDocument();

    cleanup();

    render(
      <PlayfulHeroStage
        jobs={[
          {
            id: "j1",
            href: "/jobs/vng-fullstack",
            title: "Senior Fullstack Engineer",
            companyName: "VNG Corporation",
            companySlug: "vng-corporation",
            companyLogoUrl: "/logos/companies/vng-corporation.svg",
            hasVerifiedDomain: true,
            isPortfolioDemo: true,
            locationLabel: "TP. Hồ Chí Minh · Hybrid",
            salaryPrimary: "45 – 65 triệu",
            salarySubtext: "Gross / tháng · Chuẩn Luật Thuế 2026",
            skills: [{ name: "TypeScript" }],
          },
          {
            id: "j2",
            href: "/jobs/momo-backend-go",
            title: "Staff Backend Engineer (Go)",
            companyName: "MoMo",
            companySlug: "momo",
            companyLogoUrl: "/logos/companies/momo.svg",
            hasVerifiedDomain: true,
            isPortfolioDemo: true,
            locationLabel: "TP. Hồ Chí Minh · Hybrid",
            salaryPrimary: "55 – 80 triệu",
            salarySubtext: "Gross / tháng · Chuẩn Luật Thuế 2026",
            skills: [{ name: "Go" }],
          },
        ]}
      />,
    );
    expect(screen.getByText("Senior Fullstack Engineer")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Xem việc làm 2: Staff Backend Engineer/i }));
    expect(screen.getByText("Staff Backend Engineer (Go)")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Xem ngay/i })).toHaveAttribute(
      "href",
      "/jobs/momo-backend-go",
    );

    cleanup();

    const { container: bentoContainer } = render(<PlayfulBentoGrid />);
    expect(emojiRe.test(bentoContainer.textContent ?? "")).toBe(false);
    expect(bentoContainer.textContent ?? "").not.toContain("NaN");
    fireEvent.click(screen.getByRole("button", { name: "55tr" }));
    expect(screen.getByText("55 triệu ₫")).toBeInTheDocument();
    expect(bentoContainer.textContent ?? "").not.toContain("NaN");

    fireEvent.click(screen.getByRole("radio", { name: /Thứ Sáu/i }));
    expect(screen.getByText(/Đã chốt Thứ Sáu/i)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /Nộp thử Scorecard để mở khóa điểm đồng đội/i }),
    );
    expect(screen.getByText(/Mở khóa nhận xét đồng đội/i)).toBeInTheDocument();
    expect(bentoContainer.querySelector(".lucide-sparkles")).toBeNull();
  });

  it("renders bespoke TechLogo SVG marks and removes generic Lucide Sparkles from PublicShell and Marquee", () => {
    const { container: shellContainer } = render(
      <PublicShell>
        <div>Nội dung</div>
      </PublicShell>,
    );
    expect(shellContainer.querySelector(".lucide-sparkles")).toBeNull();
    cleanup();

    const { container: marqueeContainer } = render(
      <HomeMarqueeBand
        skills={[
          { label: "TypeScript", href: "/viec-lam-it/typescript", category: "language" },
          { label: "PostgreSQL", href: "/viec-lam-it/postgresql", category: "database" },
          { label: "Docker", href: "/viec-lam-it/docker", category: "cloud_devops" },
        ]}
      />,
    );
    expect(marqueeContainer.querySelector(".lucide-sparkles")).toBeNull();
    expect(marqueeContainer.querySelectorAll("svg").length).toBeGreaterThanOrEqual(6);
    cleanup();

    for (const stack of ["TypeScript", "Next.js", "React", "Docker", "Kubernetes", "PostgreSQL", "AWS", "Go", "Rust", "CustomStack"]) {
      const { container } = render(<TechLogo name={stack} />);
      const svg = container.querySelector("svg");
      expect(svg).not.toBeNull();
      expect(svg?.getAttribute("aria-hidden")).toBe("true");
      cleanup();
    }
  });
});

describe("CandidateShell", () => {
  it("renders BrandMark, all candidate sub-navigation links, and direct sign-out button", () => {
    const { container } = render(
      <CandidateShell
        user={{ name: "Nguyễn Minh", email: "dev.minh@example.com" }}
        currentPath="/candidate/profile"
      >
        <div>Hồ sơ ứng viên</div>
      </CandidateShell>,
    );

    expect(container.querySelector("svg.vn-brand")).not.toBeNull();
    expect(container.querySelector(".lucide-sparkles")).toBeNull();
    expect(container.querySelector(".font-mono")).toBeNull();
    expect(screen.getByRole("link", { name: /Hồ sơ & CV/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Đơn ứng tuyển/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Lời mời/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Bảo mật 2FA/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Đăng xuất/i })).toBeInTheDocument();
  });

  it("renders CandidateShell mobile badge with inner truncate span and hides wordmark below sm", () => {
    const { container } = render(
      <CandidateShell
        user={{ name: "Nguyễn Minh", email: "dev.minh@example.com" }}
        currentPath="/candidate"
      >
        <div>Tổng quan ứng viên</div>
      </CandidateShell>,
    );

    const header = container.querySelector("header");
    expect(header).not.toBeNull();
    const candidateLink = header?.querySelector('a[href="/candidate"]');
    expect(candidateLink).not.toBeNull();

    const badgeText = candidateLink?.querySelector("span.truncate");
    expect(badgeText?.textContent).toBe("Hồ sơ ứng viên");
    expect(badgeText?.parentElement?.className).toContain("whitespace-nowrap");

    const wordmark = header?.querySelector('a[href="/"] span.hidden.sm\\:inline');
    expect(wordmark).not.toBeNull();
  });
});

describe("WorkspaceShell", () => {
  it("renders BrandMark, active org name, Vietnamese role label, and hides raw desktop slug pill", () => {
    const { container } = render(
      <WorkspaceShell
        org={{ name: "FPT Software", slug: "fpt-software" }}
        memberRole="recruiter"
        userOrgs={[
          { name: "FPT Software", slug: "fpt-software" },
          { name: "TechViet Labs", slug: "techviet-labs" },
        ]}
      >
        <div>Bảng điều khiển ATS</div>
      </WorkspaceShell>,
    );

    expect(container.querySelector("svg.vn-brand")).not.toBeNull();
    expect(container.querySelector(".lucide-sparkles")).toBeNull();
    expect(screen.getByText("FPT Software")).toBeInTheDocument();
    expect(screen.queryByText("/workspace/fpt-software")).toBeNull();
    expect(screen.getByText("HR Recruiter")).toBeInTheDocument();
    expect(screen.getByText("Bảng điều khiển ATS")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Đăng xuất/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /FPT Software/i }));
    expect(container.querySelector("button a")).toBeNull();
  });

  it("renders AdminNavLinks 9-tab nav with Duotone SVG icons and tabular-nums counters without font-mono or Sparkles", () => {
    const { container } = render(
      <AdminNavLinks
        pendingOrgsCount={3}
        pendingJobsCount={5}
        pendingReviewsCount={2}
        openReportsCount={1}
      />,
    );

    expect(container.querySelector(".lucide-sparkles")).toBeNull();
    expect(container.querySelector(".font-mono")).toBeNull();
    expect(container.querySelectorAll("a")).toHaveLength(9);
    expect(container.querySelectorAll("svg").length).toBeGreaterThanOrEqual(9);
    expect(screen.getByRole("link", { name: /Tổng quan/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Duyệt Công ty/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Duyệt Tin tuyển dụng/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Duyệt Đánh giá/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Người dùng/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Kỹ năng/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Báo cáo & Góp ý/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Nhật ký kiểm toán/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Cài đặt hệ thống/i })).toHaveAttribute(
      "href",
      "/admin/settings",
    );
    expect(screen.getByText("3").className).toContain("tabular-nums");
    expect(screen.getByText("5").className).toContain("tabular-nums");
    expect(screen.getByText("2").className).toContain("tabular-nums");
    expect(screen.getByText("1").className).toContain("tabular-nums");
  });
});

describe("BrandMascot & LoginWelcomeSplash", () => {
  it("renders 3D Clay Puppet BrandMascot with waving arm, live LED visor face, and zero emojis", () => {
    const emojiRe = /\p{Extended_Pictographic}/u;
    const { container } = render(<BrandMascot />);

    const mascot = screen.getByTestId("brand-mascot");
    expect(mascot.getAttribute("data-animate")).toBe("true");
    expect(mascot.getAttribute("data-mood")).toBe("idle");
    expect(screen.getByTestId("brand-mascot-3d-stage")).toBeInTheDocument();
    expect(screen.getByTestId("brand-mascot-puppet-body")).toBeInTheDocument();
    expect(screen.getByTestId("brand-mascot-waving-arm")).toBeInTheDocument();
    expect(screen.getByTestId("brand-mascot-visor-face")).toBeInTheDocument();
    expect(screen.getByTestId("brand-mascot-floor-glow")).toBeInTheDocument();
    expect(screen.getByTestId("brand-mascot-visor-sheen")).toBeInTheDocument();
    expect(mascot.querySelectorAll("svg").length).toBeGreaterThanOrEqual(3);
    expect(container.querySelector(".lucide-sparkles")).toBeNull();
    expect(emojiRe.test(container.textContent ?? "")).toBe(false);

    // Ensure both pre-matted 3D puppet WebP layers exist under public/images/mascot/
    for (const file of ["devbot-puppet-body.webp", "devbot-puppet-arm.webp"]) {
      const fullPath = path.resolve(process.cwd(), "public/images/mascot", file);
      expect(fs.existsSync(fullPath)).toBe(true);
    }
  });

  it("renders LoginWelcomeSplash immediately on Frame 0 when initialOpen is true (zero dashboard flash)", () => {
    render(<LoginWelcomeSplash userName="Nguyễn Minh" role="candidate" initialOpen />);
    const dialog = screen.getByTestId("login-welcome-splash");
    expect(dialog).toBeInTheDocument();
    expect(dialog.getAttribute("data-state")).toBe("visible");
    // Minimalist stage: no cluttered flank cards or bottom tech marquee
    expect(screen.queryByTestId("splash-ambient-cards")).toBeNull();
    expect(screen.queryByTestId("splash-tech-ribbon")).toBeNull();
  });

  it("safely appends ?welcome=1 while preserving query params, hashes, and blocking external paths", () => {
    expect(appendWelcomeQuery("/candidate")).toBe("/candidate?welcome=1");
    expect(appendWelcomeQuery("/search?q=go#results")).toBe("/search?q=go&welcome=1#results");
    expect(appendWelcomeQuery("//evil.example")).toBe("/candidate?welcome=1");
  });

  it("stays hidden when no welcome trigger is present", () => {
    render(<LoginWelcomeSplash userName="Nguyễn Minh" role="candidate" />);
    expect(screen.queryByTestId("login-welcome-splash")).toBeNull();
  });

  it("triggers once from sessionStorage, dismisses via Vào ngay button, and never replays on remount", async () => {
    markLoginWelcomePending();
    expect(window.sessionStorage.getItem(WELCOME_STORAGE_KEY)).toBe("1");

    const { unmount } = render(<LoginWelcomeSplash userName="Nguyễn Minh" role="candidate" />);

    const dialog = await screen.findByTestId("login-welcome-splash");
    expect(dialog).toBeInTheDocument();
    const expectedSalutation = getTimeOfDayGreeting(new Date().getHours()).salutation;
    expect(screen.getByText(`${expectedSalutation}, Nguyễn Minh!`)).toBeInTheDocument();
    expect(screen.getByText("Ứng viên IT")).toBeInTheDocument();
    expect(screen.getByTestId("brand-mascot")).toBeInTheDocument();
    expect(screen.queryByTestId("splash-ambient-cards")).toBeNull();
    expect(screen.queryByTestId("splash-tech-ribbon")).toBeNull();
    // Flag is cleared immediately on consume
    expect(window.sessionStorage.getItem(WELCOME_STORAGE_KEY)).toBeNull();
    expect(document.documentElement.dataset.vnWelcomePending).toBeUndefined();

    // Clicking "Vào ngay" closes overlay immediately
    fireEvent.click(screen.getByRole("button", { name: /Vào ngay/i }));
    expect(screen.queryByTestId("login-welcome-splash")).toBeNull();
    unmount();

    // Remounting (F5 simulation) does NOT replay the splash
    render(<LoginWelcomeSplash userName="Nguyễn Minh" role="candidate" />);
    expect(screen.queryByTestId("login-welcome-splash")).toBeNull();
  });

  it("triggers once from ?welcome=1 query, strips welcome from URL, supports mascot cheer & hover pause, and dismisses on Escape", async () => {
    window.history.replaceState(null, "", "/workspace/fpt-software?tab=jobs&welcome=1#top");

    render(
      <LoginWelcomeSplash
        userName="Trần HR"
        role="workspace"
        roleLabel="Workspace HR · FPT Software"
      />,
    );

    const dialog = await screen.findByTestId("login-welcome-splash");
    expect(dialog).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Bỏ qua/i })).toBeNull();
    expect(screen.getByRole("button", { name: /Vào ngay/i })).toBeInTheDocument();
    const expectedSalutation = getTimeOfDayGreeting(new Date().getHours()).salutation;
    expect(screen.getByText(`${expectedSalutation}, Trần HR!`)).toBeInTheDocument();
    expect(screen.getByText("Workspace HR · FPT Software")).toBeInTheDocument();
    expect(screen.getByTestId("brand-mascot-bubble")).toBeInTheDocument();
    expect(screen.getByText("Mở không gian tuyển dụng")).toBeInTheDocument();
    expect(screen.getByText("Đồng bộ 3-Pane Mini-ATS")).toBeInTheDocument();

    // ?welcome=1 stripped while preserving ?tab=jobs and #top
    expect(window.location.pathname).toBe("/workspace/fpt-software");
    expect(window.location.search).toBe("?tab=jobs");
    expect(window.location.hash).toBe("#top");

    // Combo 3 Easter-egg clicks: (1) Cheer -> (2) Pixel Sunglasses -> (3) Turbo Jetpack
    const mascotBtn = screen.getByRole("button", { name: /Chạm vào linh vật VN\.ITJobs để cổ vũ/i });
    fireEvent.click(mascotBtn);
    expect(screen.getByTestId("brand-mascot").getAttribute("data-cheering")).toBe("true");
    expect(screen.getByTestId("brand-mascot").getAttribute("data-mood")).toBe("cheer");
    expect(screen.getByTestId("brand-mascot-bubble")).toHaveTextContent("Hết mình hôm nay nha!");

    fireEvent.click(mascotBtn);
    expect(screen.getByTestId("brand-mascot").getAttribute("data-mood")).toBe("cool");
    expect(screen.getByTestId("brand-mascot-sunglasses")).toBeInTheDocument();
    expect(screen.getByTestId("brand-mascot-bubble")).toHaveTextContent("Trùm IT lên sóng!");

    fireEvent.click(mascotBtn);
    expect(screen.getByTestId("brand-mascot").getAttribute("data-mood")).toBe("jetpack");
    expect(screen.getByTestId("brand-mascot-jetpack")).toBeInTheDocument();
    expect(screen.getByTestId("brand-mascot-thruster-aura")).toBeInTheDocument();
    expect(screen.getByTestId("brand-mascot-bubble")).toHaveTextContent(
      "Full năng lượng, săn offer xịn thôi!",
    );

    // Hovering pauses auto-dismiss progress; leaving resumes it
    const card = screen.getByTestId("brand-mascot").closest(".vn-splash-card");
    expect(card).not.toBeNull();
    if (card) {
      fireEvent.pointerEnter(card);
      expect(dialog.getAttribute("data-paused")).toBe("true");
      fireEvent.pointerLeave(card);
      expect(dialog.getAttribute("data-paused")).toBe("false");
    }

    // Pressing Escape dismisses overlay immediately
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("login-welcome-splash")).toBeNull();
  });

  it("maps morning, noon, afternoon, evening, and late-night hours to Vietnamese greetings", () => {
    expect(getTimeOfDayGreeting(7).salutation).toBe("Chào buổi sáng");
    expect(getTimeOfDayGreeting(12).salutation).toBe("Chào buổi trưa");
    expect(getTimeOfDayGreeting(15).salutation).toBe("Chào buổi chiều");
    expect(getTimeOfDayGreeting(20).salutation).toBe("Chào buổi tối");
    expect(getTimeOfDayGreeting(2).salutation).toBe("Chào buổi tối");
    expect(getTimeOfDayGreeting(2).bubble).toContain("Cú đêm");
  });
});

describe("globals.css design system tokens (v2.1 Kinetic Tri-Tone)", () => {
  const cssPath = path.resolve(process.cwd(), "src/app/globals.css");
  const css = fs.readFileSync(cssPath, "utf8");
  const lower = css.toLowerCase();

  it("contains all required v2.1 Kinetic Tri-Tone semantic CSS custom properties", () => {
    const requiredTokens = [
      "--bg-canvas: #fafafa",
      "--bg-surface: #ffffff",
      "--bg-subtle: #f4f4f5",
      "--border-default: #e4e4e7",
      "--border-strong: #d4d4d8",
      "--text-primary: #09090b",
      "--text-secondary: #3f3f46",
      "--text-muted: #52525b",
      "--stage-bg: #0b101b",
      "--stage-surface: #111827",
      "--stage-elevated: #1a2234",
      "--stage-text: #fafafa",
      "--stage-text-muted: #a1a1aa",
      "--accent-primary: #059669",
      "--accent-primary-hover: #047857",
      "--accent-primary-soft: #ecfdf5",
      "--accent-signal: #10b981",
      "--accent-signal-bright: #34d399",
      "--accent-sky: #0284c7",
      "--accent-sky-hover: #0369a1",
      "--accent-sky-soft: #e0f2fe",
      "--accent-sky-text: #075985",
      "--accent-sky-bright: #38bdf8",
      "--accent-coral: #ea580c",
      "--accent-coral-hover: #c2410c",
      "--accent-coral-soft: #fff7ed",
      "--accent-coral-text: #9a3412",
      "--accent-coral-bright: #fb923c",
      "--accent-amber-bright: #fbbf24",
      "--on-primary: #ffffff",
      "--status-success: #059669",
      "--status-warning: #d97706",
      "--status-danger: #dc2626",
      "--ease-out-expo: cubic-bezier(0.22, 1, 0.36, 1)",
      "--font-display: var(--font-jakarta)",
    ];

    for (const token of requiredTokens) {
      expect(lower).toContain(token);
    }

    // Spring easing: linear() upgrade with a cubic-bezier fallback.
    expect(css).toMatch(/--ease-spring:\s*cubic-bezier\(/);
    expect(css).toMatch(/--ease-spring:\s*linear\(/);
    expect(css).toContain(":user-invalid");
    expect(css).toMatch(/html,\s*body\s*\{\s*overflow-x:\s*clip;/);
  });

  it("maps deterministic company monogram and skill category tones cleanly", () => {
    const toneA = getCompanyMonogramTone("techviet-labs");
    const toneB = getCompanyMonogramTone("techviet-labs");
    expect(toneA).toEqual(toneB);
    expect(toneA.bg).toMatch(/^bg-\[#/);
    expect(toneA.text).toMatch(/^text-\[#/);
    expect(toneA.border).toMatch(/^border-\[#/);

    expect(getSkillCategoryTone("TypeScript").family).toBe("sky");
    expect(getSkillCategoryTone("language", "Next.js").family).toBe("sky");
    expect(getSkillCategoryTone("Go").family).toBe("emerald");
    expect(getSkillCategoryTone("database", "PostgreSQL").family).toBe("emerald");
    expect(getSkillCategoryTone("cloud_devops", "Docker").family).toBe("coral");
    expect(getSkillCategoryTone("Kubernetes").family).toBe("coral");
    expect(getSkillCategoryTone("Python AI").family).toBe("amber");
    expect(getSkillCategoryTone("ai_data", "Kafka").family).toBe("amber");
  });

  it("uses opt-in reduced motion instead of the global 0.01ms override", () => {
    expect(css).toContain("prefers-reduced-motion: reduce");
    expect(css).toContain("prefers-reduced-motion: no-preference");
    expect(css).not.toContain("animation-duration: 0.01ms");
    expect(css).not.toMatch(/transition:\s*all/);
    expect(css).not.toContain("@view-transition");
    expect(css).toMatch(/::view-transition-old\(\*\)[\s\S]*animation:\s*none\s*!important/);
  });

  it("declares GPU-only kinetic keyframes and scroll-driven reveal with timeline after shorthand", () => {
    for (const name of [
      "vn-marquee-x",
      "vn-marquee-y",
      "vn-page-enter",
      "vn-shake",
      "vn-logo-draw",
      "vn-scroll-reveal",
      "vn-puppet-arm-wave",
      "vn-puppet-arm-jetpack",
      "vn-mascot-3d-float",
      "vn-mascot-3d-shadow",
      "vn-mascot-3d-cheer",
      "vn-mascot-3d-swap",
      "vn-mascot-visor-sheen",
      "vn-mascot-visor-aura",
      "vn-mascot-jetpack-aura",
      "vn-mascot-poof-left",
      "vn-mascot-shockwave",
      "vn-splash-orbit-cw",
      "vn-splash-orbit-ccw",
      "vn-splash-glyph-drift",
      "vn-mascot-hop",
      "vn-mascot-cheer-hop",
      "vn-mascot-jetpack-float",
      "vn-mascot-thruster",
      "vn-mascot-shades-drop",
      "vn-mascot-wave",
      "vn-mascot-signal-ripple",
      "vn-mascot-confetti-burst",
      "vn-splash-progress-fill",
    ]) {
      expect(css).toContain(`@keyframes ${name}`);
    }

    expect(css).toContain("@supports ((animation-timeline: view()) and (animation-range: entry))");
    const revealBlock = css.slice(css.indexOf(".vn-reveal {"));
    const shorthandIdx = revealBlock.indexOf("animation: vn-scroll-reveal");
    const timelineIdx = revealBlock.indexOf("animation-timeline: view()");
    const rangeIdx = revealBlock.indexOf("animation-range:");
    expect(shorthandIdx).toBeGreaterThanOrEqual(0);
    expect(timelineIdx).toBeGreaterThan(shorthandIdx);
    expect(rangeIdx).toBeGreaterThan(shorthandIdx);
  });
});
