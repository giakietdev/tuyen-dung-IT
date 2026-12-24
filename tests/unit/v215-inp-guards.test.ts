import fs from "node:fs";
import path from "node:path";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LazyCopilotDrawer } from "@/features/ai/components/lazy-copilot-drawer";

vi.mock("next/navigation", () => ({
  usePathname: () => "/search",
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
    replace: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}));

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("v2.15 INP & Bundle Static Guards", () => {
  it("RouteProgressBar contains zero forced synchronous reflow reads", () => {
    const source = readWorkspaceFile("src/components/motion/route-progress-bar.tsx");
    expect(source).not.toMatch(/\boffsetWidth\b/);
    expect(source).not.toMatch(/\boffsetHeight\b/);
    expect(source).not.toMatch(/\bgetBoundingClientRect\b/);
    expect(source).toContain("requestAnimationFrame");
    expect(source).toContain("cancelAnimationFrame");
  });

  it("Shells, SignOutButton, and JobCompareProvider do not statically import heavy drawers or authClient", () => {
    const publicShell = readWorkspaceFile("src/components/layouts/public-shell.tsx");
    const candidateShell = readWorkspaceFile("src/components/layouts/candidate-shell.tsx");
    const workspaceShell = readWorkspaceFile("src/components/layouts/workspace-shell.tsx");
    const signOutButton = readWorkspaceFile("src/components/layouts/sign-out-button.tsx");
    const compareContext = readWorkspaceFile("src/features/jobs/components/job-compare-context.tsx");

    // No static CopilotDrawer import in shells
    expect(publicShell).not.toMatch(/^import\s+.*CopilotDrawer.*from\s+["']@\/features\/ai\/components\/copilot-drawer["']/m);
    expect(candidateShell).not.toMatch(/^import\s+.*CopilotDrawer.*from\s+["']@\/features\/ai\/components\/copilot-drawer["']/m);
    expect(publicShell).toContain("LazyCopilotDrawer");
    expect(publicShell).toContain("preloadCopilotDrawer");
    expect(candidateShell).toContain("LazyCopilotDrawer");
    expect(candidateShell).toContain("preloadCopilotDrawer");

    // No static authClient import in PublicShell or SignOutButton
    expect(publicShell).not.toMatch(/^import\s+.*from\s+["']@\/lib\/auth-client["']/m);
    expect(signOutButton).not.toMatch(/^import\s+.*from\s+["']@\/lib\/auth-client["']/m);
    expect(publicShell).toContain('import("@/lib/auth-client")');
    expect(signOutButton).toContain('import("@/lib/auth-client")');

    // No static LoginWelcomeSplash import in shells
    for (const shellSource of [publicShell, candidateShell, workspaceShell]) {
      expect(shellSource).not.toMatch(/^import\s+.*LoginWelcomeSplash.*from\s+["']@\/components\/motion\/login-welcome-splash["']/m);
    }

    // No static JobCompareDrawer or JobCompareTray import in JobCompareProvider
    expect(compareContext).not.toMatch(/^import\s+.*JobCompareDrawer.*from\s+/m);
    expect(compareContext).not.toMatch(/^import\s+.*JobCompareTray.*from\s+/m);
  });

  it("JobCard sets prefetch={false} on every <Link element", () => {
    const source = readWorkspaceFile("src/components/jobs/job-card.tsx");
    const linkMatches = Array.from(source.matchAll(/<Link\b[\s\S]*?>/g));
    expect(linkMatches.length).toBeGreaterThanOrEqual(4);
    for (const match of linkMatches) {
      expect(match[0]).toContain("prefetch={false}");
    }
  });
});

describe("v2.15 LazyCopilotDrawer Behavioral Guards", () => {
  function LazyCopilotHarness() {
    const [open, setOpen] = React.useState(false);
    return React.createElement(LazyCopilotDrawer, {
      open,
      onOpenChange: setOpen,
    });
  }

  it("renders nothing initially and mounts CopilotDrawer on Ctrl+K", async () => {
    const { container } = render(React.createElement(LazyCopilotHarness));
    expect(container.innerHTML).toBe("");

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });

    const dialog = await screen.findByRole("dialog", { name: /Trợ lý nghề nghiệp AI/i });
    expect(dialog).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: /Trợ lý nghề nghiệp AI/i })).not.toBeInTheDocument();
    });
  });

  it("opens and prefills prompt on vnitjobs:open-copilot custom event", async () => {
    render(React.createElement(LazyCopilotHarness));
    expect(screen.queryByRole("dialog", { name: /Trợ lý nghề nghiệp AI/i })).not.toBeInTheDocument();

    const promptText = "Tìm việc Backend Go lương 50 triệu tại TP.HCM";
    act(() => {
      window.dispatchEvent(
        new CustomEvent("vnitjobs:open-copilot", {
          detail: { prompt: promptText },
        })
      );
    });

    const input = await screen.findByRole("textbox", { name: /Trợ lý nghề nghiệp AI/i });
    await waitFor(() => {
      expect(input).toHaveValue(promptText);
    });
  });
});
