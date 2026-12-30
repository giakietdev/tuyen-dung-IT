import crypto from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import * as OTPAuth from "otpauth";
import { SEED_DEFAULT_PASSWORD } from "../src/db/seed/users-orgs.seed";

const RUN_ID = crypto.randomBytes(4).toString("hex");

function uniqueEmail(prefix: string): string {
  return `e2e-${prefix}-${RUN_ID}@example.com`;
}

async function signUpCandidate(page: Page, params: { name: string; email: string; password: string }) {
  await page.goto("/auth/sign-up");
  await expect(page.getByRole("heading", { name: "Tạo tài khoản VN.ITJobs" })).toBeVisible();

  await page.getByLabel("Họ và tên").fill(params.name);
  await page.getByLabel("Email", { exact: true }).fill(params.email);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(params.password);
  await page.getByRole("button", { name: "Đăng ký" }).click();

  // Production Better Auth rate-limits /sign-up/email to 3 req/10s per IP; if hit during
  // consecutive E2E flows on localhost, wait out the 10s window and submit once more.
  const rateLimitAlert = page
    .getByRole("alert")
    .filter({ hasText: /Too many requests|thao tác quá nhanh|quá nhiều yêu cầu/i });
  if (await rateLimitAlert.isVisible({ timeout: 1_500 }).catch(() => false)) {
    await page.waitForTimeout(10_500);
    await page.getByRole("button", { name: "Đăng ký" }).click();
  }

  await page.waitForURL(/\/candidate(\?|$)/);
  await expect(page.getByRole("heading", { name: new RegExp(`Xin chào, ${params.name}`) })).toBeVisible();
}

async function signInWithEmail(
  page: Page,
  params: { email: string; password: string; nextPath?: string },
) {
  const targetUrl = params.nextPath
    ? `/auth/sign-in?next=${encodeURIComponent(params.nextPath)}`
    : "/auth/sign-in";
  await page.goto(targetUrl);
  await expect(page.getByRole("heading", { name: "Đăng nhập VN.ITJobs" })).toBeVisible();

  await page.getByLabel("Email", { exact: true }).fill(params.email);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(params.password);
  await page.getByRole("button", { name: "Đăng nhập" }).click();

  // Production Better Auth rate-limits /sign-in/email to 3 req/10s per IP; if hit during
  // consecutive E2E flows on localhost, wait out the 10s window and submit once more.
  const rateLimitAlert = page
    .getByRole("alert")
    .filter({ hasText: /Too many requests|thao tác quá nhanh|quá nhiều yêu cầu/i });
  if (await rateLimitAlert.isVisible({ timeout: 1_500 }).catch(() => false)) {
    await page.waitForTimeout(10_500);
    await page.getByRole("button", { name: "Đăng nhập" }).click();
  }
}

test.describe("VN.ITJobs v2 — Milestone 1 Foundation E2E", () => {
  test("Flow 1: Public landing SEO, Copilot drawer Ctrl+K/Escape, and v1->v2 redirects", async ({
    page,
    request,
  }) => {
    const landingResponse = await page.goto("/", { waitUntil: "networkidle" });
    expect(landingResponse).not.toBeNull();
    expect(landingResponse?.status()).toBe(200);

    const robotsHeader = landingResponse?.headers()["x-robots-tag"] ?? "";
    expect(robotsHeader.toLowerCase()).not.toContain("noindex");
    await expect(page.getByRole("link", { name: /VN\.ITJobs/i }).first()).toBeVisible();
    await expect(page.locator("header").getByRole("button", { name: /Trợ lý AI/i })).toBeVisible();

    // Open Copilot drawer via Control+k and close with Escape
    await page.keyboard.press("Control+k");
    const copilotHeading = page.getByRole("heading", { name: "Trợ lý nghề nghiệp AI" });
    await expect(copilotHeading).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(copilotHeading).toBeHidden();

    // Legacy v1 -> v2 redirects (Next.js permanent: true -> 301/308, permanent: false -> 302/307)
    const legacyLoginRes = await request.get("/candidate/login", { maxRedirects: 0 });
    expect([301, 308]).toContain(legacyLoginRes.status());
    expect(legacyLoginRes.headers()["location"]).toMatch(/\/auth\/sign-in$/);

    const legacyEmployerRes = await request.get("/employer/dashboard", { maxRedirects: 0 });
    expect([302, 307]).toContain(legacyEmployerRes.status());
    expect(legacyEmployerRes.headers()["location"]).toMatch(/\/workspace$/);
  });

  test("Flow 2: Email Sign-Up -> Reload keeps session -> Sign-Out -> Sign-In", async ({ page }) => {
    const email = uniqueEmail("candidate");
    const password = `Candidate!${RUN_ID}99`;
    const fullName = "Nguyễn E2E Minh";

    await signUpCandidate(page, { name: fullName, email, password });

    // Reload must preserve authenticated session
    await page.reload();
    await expect(page).toHaveURL(/\/candidate(\?|$)/);
    await expect(page.getByRole("heading", { name: new RegExp(`Xin chào, ${fullName}`) })).toBeVisible();

    // Sign out
    await page.getByRole("button", { name: "Đăng xuất" }).click();
    await page.waitForURL(/\/auth\/sign-in/);

    // Verify /candidate is now gated
    await page.goto("/candidate");
    await page.waitForURL(/\/auth\/sign-in\?next=%2Fcandidate/);

    // Sign back in with the newly registered account
    await signInWithEmail(page, { email, password });
    await page.waitForURL(/\/candidate(\?|$)/);
    await expect(page.getByRole("heading", { name: new RegExp(`Xin chào, ${fullName}`) })).toBeVisible();
  });

  test("Flow 3: Candidate 2FA TOTP setup via otpauth and sign-in challenge at /auth/2fa", async ({
    page,
  }) => {
    const email = uniqueEmail("2fa");
    const password = `TwoFactor!${RUN_ID}99`;
    const fullName = "Trần Bảo Mật";

    await signUpCandidate(page, { name: fullName, email, password });

    await page.goto("/candidate/settings/security");
    await expect(page.getByText("Chưa bật 2FA")).toBeVisible();

    // Start 2FA setup by confirming current password
    await page.getByLabel("Xác nhận mật khẩu hiện tại").fill(password);
    await page.getByRole("button", { name: "Bắt đầu thiết lập 2FA" }).click();

    await page.locator("details:has([data-testid='totp-uri']) > summary").click();
    const totpUriEl = page.getByTestId("totp-uri");
    await expect(totpUriEl).toBeVisible();
    const totpUri = (await totpUriEl.textContent())?.trim() ?? "";
    expect(totpUri).toContain("otpauth://totp/");

    const parsedTotp = OTPAuth.URI.parse(totpUri);
    const setupCode = parsedTotp.generate();

    await page.getByLabel("Bước 2: Nhập mã 6 chữ số từ ứng dụng").fill(setupCode);
    await page.getByRole("button", { name: "Xác nhận và kích hoạt 2FA" }).click();
    await expect(page.getByText("Đang bật 2FA")).toBeVisible();

    // Sign out from /candidate
    await page.goto("/candidate");
    await page.getByRole("button", { name: "Đăng xuất" }).click();
    await page.waitForURL(/\/auth\/sign-in/);

    // Sign back in -> must redirect to /auth/2fa
    await signInWithEmail(page, { email, password });
    await page.waitForURL(/\/auth\/2fa/);

    const challengeCode = parsedTotp.generate();
    await page.getByLabel("Mã xác thực 6 chữ số (TOTP)").fill(challengeCode);
    await page.getByRole("button", { name: "Xác nhận mã 2FA" }).click();

    await page.waitForURL(/\/candidate(\?|$)/);
    await expect(page.getByText("2FA đã bật")).toBeVisible();
  });

  test("Flow 4: Admin 2FA guard and private X-Robots-Tag noindex on /admin & /workspace", async ({
    page,
    request,
  }) => {
    // Unauthenticated private routes must redirect to sign-in AND send X-Robots-Tag: noindex, nofollow
    const adminUnauth = await request.get("/admin", { maxRedirects: 0 });
    expect(adminUnauth.status()).toBe(307);
    expect(adminUnauth.headers()["location"]).toContain("/auth/sign-in?next=%2Fadmin");
    expect(adminUnauth.headers()["x-robots-tag"]).toBe("noindex, nofollow");

    const workspaceUnauth = await request.get("/workspace", { maxRedirects: 0 });
    expect(workspaceUnauth.status()).toBe(307);
    expect(workspaceUnauth.headers()["location"]).toContain("/auth/sign-in?next=%2Fworkspace");
    expect(workspaceUnauth.headers()["x-robots-tag"]).toBe("noindex, nofollow");

    // Non-admin authenticated user must be blocked from /admin with 403 UI and noindex header
    await signInWithEmail(page, {
      email: "dev.minh@example.com",
      password: SEED_DEFAULT_PASSWORD,
      nextPath: "/candidate",
    });
    await page.waitForURL(/\/candidate(\?|$)/);

    const forbiddenAdminRes = await page.goto("/admin");
    expect(forbiddenAdminRes?.headers()["x-robots-tag"]).toBe("noindex, nofollow");
    await expect(
      page.getByRole("heading", { name: "403 — Không có quyền Quản trị hệ thống" }),
    ).toBeVisible();

    // Sign out and verify seeded superadmin requires 2FA challenge on sign-in
    await page.goto("/candidate");
    await page.getByRole("button", { name: "Đăng xuất" }).click();
    await page.waitForURL(/\/auth\/sign-in/);

    await signInWithEmail(page, {
      email: "admin@vnitjobs.me",
      password: SEED_DEFAULT_PASSWORD,
      nextPath: "/admin",
    });
    await page.waitForURL(/\/auth\/2fa/);
    await expect(page.getByLabel("Mã xác thực 6 chữ số (TOTP)")).toBeVisible();
  });

  test("Flow 5: Employer team invite, acceptance, and multi-tenant URL isolation", async ({
    browser,
  }) => {
    const invitedEmail = uniqueEmail("invited-hr");
    const invitedPassword = `InvitedHr!${RUN_ID}99`;
    const invitedName = "Lê Thành Viên Mới";

    // Context A: Seeded Company Admin (hr-lead@techviet.vn) invites a new member to techviet-labs
    const adminContext = await browser.newContext();
    const adminPage = await adminContext.newPage();

    await signInWithEmail(adminPage, {
      email: "hr-lead@techviet.vn",
      password: SEED_DEFAULT_PASSWORD,
      nextPath: "/workspace/techviet-labs/team",
    });
    await adminPage.waitForURL(/\/workspace\/techviet-labs\/team/);
    await expect(
      adminPage.getByRole("heading", { name: /Quản lý thành viên — TechViet Labs/i }),
    ).toBeVisible();

    await adminPage.getByRole("button", { name: "Mời thành viên" }).click();
    await adminPage.getByLabel("Email người được mời").fill(invitedEmail);
    await adminPage.getByLabel("Vai trò trong workspace").selectOption("recruiter");
    await adminPage.getByRole("button", { name: "Gửi lời mời" }).click();

    const acceptPathEl = adminPage.getByTestId("invite-accept-path");
    await expect(acceptPathEl).toBeVisible();
    const acceptPath = (await acceptPathEl.textContent())?.trim() ?? "";
    expect(acceptPath).toMatch(/^\/workspace\/invitations\/.+$/);

    await adminContext.close();

    // Context B: Invited user signs up, accepts invitation, accesses techviet-labs, and is blocked on saigoncloud
    const inviteeContext = await browser.newContext();
    const inviteePage = await inviteeContext.newPage();

    await signUpCandidate(inviteePage, {
      name: invitedName,
      email: invitedEmail,
      password: invitedPassword,
    });

    await inviteePage.goto(acceptPath);
    await expect(inviteePage.getByText("TechViet Labs")).toBeVisible();
    await inviteePage.getByRole("button", { name: "Chấp nhận lời mời" }).click();

    await inviteePage.waitForURL(/\/workspace\/techviet-labs(\?|$)/);
    await expect(inviteePage.getByText("TechViet Labs").first()).toBeVisible();

    // Multi-tenant URL isolation: accessing another organization's URL must be blocked
    const otherOrgRes = await inviteePage.goto("/workspace/saigoncloud");
    expect(otherOrgRes?.headers()["x-robots-tag"]).toBe("noindex, nofollow");
    await expect(
      inviteePage.getByRole("heading", { name: "403 — Không có quyền truy cập Workspace" }),
    ).toBeVisible();

    await inviteeContext.close();
  });
});
