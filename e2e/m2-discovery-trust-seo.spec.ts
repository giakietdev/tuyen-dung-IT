import crypto from "node:crypto";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import * as OTPAuth from "otpauth";
import postgres from "postgres";
import { SEED_JOB_IDS } from "../src/db/seed/jobs.seed";
import { SEED_DEFAULT_PASSWORD, SEED_ORG_IDS, SEED_USER_IDS } from "../src/db/seed/users-orgs.seed";

const RUN_ID = crypto.randomBytes(4).toString("hex");
const DATABASE_URL =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5432/vn_itjobs_v2";
const ARTIFACT_DIR =
  "C:\\Users\\admin\\.gemini\\antigravity\\brain\\1678ab97-b483-4867-9d2d-5559edb3e276";

const sql = postgres(DATABASE_URL, { prepare: false, max: 2 });

const createdUserEmails: string[] = [];
const createdOrgSlugs: string[] = [];
const createdJobTitleTokens: string[] = [];

function uniqueEmail(prefix: string): string {
  const email = `e2e-m2-${prefix}-${RUN_ID}@example.com`;
  createdUserEmails.push(email);
  return email;
}

async function signUpCandidate(
  page: Page,
  params: { name: string; email: string; password: string },
) {
  await page.goto("/auth/sign-up");
  await expect(page.getByRole("heading", { name: "Tạo tài khoản VN.ITJobs" })).toBeVisible();

  await page.getByLabel("Họ và tên").fill(params.name);
  await page.getByLabel("Email", { exact: true }).fill(params.email);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(params.password);
  await page.getByRole("button", { name: "Đăng ký" }).click();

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

test.describe("VN.ITJobs v2 — Milestone 2 Discovery, Trust & SEO E2E", () => {
  test.afterAll(async () => {
    try {
      // 1. Always restore any seeded TechViet Labs job paused during Flow 3
      await sql`
        UPDATE jobs
        SET status = 'published', paused_by_employer = false, updated_at = NOW()
        WHERE id = ${SEED_JOB_IDS.tvInternFrontend}
      `;

      // 2. Clean up audit logs created by our test users or targeting test orgs
      if (createdUserEmails.length > 0) {
        await sql`
          DELETE FROM audit_logs
          WHERE actor_user_id IN (
            SELECT id FROM users WHERE email = ANY(${createdUserEmails})
          )
        `;
      }

      if (createdOrgSlugs.length > 0) {
        await sql`
          DELETE FROM audit_logs
          WHERE organization_id IN (
            SELECT id FROM organizations WHERE slug = ANY(${createdOrgSlugs})
          )
        `;
      }

      // 3. Delete test jobs created on seeded orgs (e.g. Flow 3 on techviet-labs)
      for (const token of createdJobTitleTokens) {
        const pattern = `%${token}%`;
        await sql`DELETE FROM jobs WHERE title LIKE ${pattern}`;
      }

      // 4. Delete test organizations (cascades jobs, members, trust metrics)
      if (createdOrgSlugs.length > 0) {
        await sql`DELETE FROM organizations WHERE slug = ANY(${createdOrgSlugs})`;
      }

      // 5. Delete test users (cascades sessions, accounts, two_factors)
      if (createdUserEmails.length > 0) {
        await sql`DELETE FROM users WHERE email = ANY(${createdUserEmails})`;
      }
    } finally {
      await sql.end();
    }
  });

  test("Flow 1: Vietnamese FTS, typo, skill alias, Gross/Net salary filter, JSON-LD & 90d SLA", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    const searchRes = await page.goto("/search");
    expect(searchRes?.status()).toBe(200);
    await expect(page.getByText("Senior Fullstack Engineer (Next.js / TypeScript)")).toBeVisible();

    // Capture clean full-window desktop screenshot of /search (1440x900)
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "m2-search-desktop.png"),
      fullPage: false,
    });

    const searchBox = page.locator('input[name="q"]');
    const searchSubmit = page.locator('form button[type="submit"]').first();

    // 1a. Vietnamese unaccented FTS ("ky su" -> matches "Kỹ sư Phần mềm" via f_unaccent_vn)
    const vnFtsTitle = `Kỹ sư Phần mềm Phân tán E2E-${RUN_ID}`;
    createdJobTitleTokens.push(`E2E-${RUN_ID}`);
    const [vnFtsJob] = await sql<{ id: string }[]>`
      INSERT INTO jobs (
        organization_id, created_by_user_id, title, slug, level, working_form,
        city_slug, salary_currency, salary_type, is_negotiable, description_html,
        headcount, status, published_at, first_published_at, deadline_at
      )
      VALUES (
        ${SEED_ORG_IDS.saigonCloud}, ${SEED_USER_IDS.hrLead}, ${vnFtsTitle},
        ${`e2e-ky-su-phan-mem-${RUN_ID}`}, 'senior', 'remote', 'ho-chi-minh',
        'VND', 'gross', true, '<p>Tuyển kỹ sư phần mềm xây dựng hệ thống phân tán chịu tải cao.</p>',
        1, 'published', NOW(), NOW(), NOW() + INTERVAL '30 days'
      )
      RETURNING id
    `;
    try {
      await searchBox.fill("ky su");
      await searchSubmit.click();
      await page.waitForURL(/q=ky(\+|%20)su/i);
      await expect(page.getByText(vnFtsTitle)).toBeVisible();
    } finally {
      if (vnFtsJob?.id) {
        await sql`DELETE FROM jobs WHERE id = ${vnFtsJob.id}`;
      }
    }

    // 1b. Typo tolerance ("typscript")
    await searchBox.fill("typscript");
    await searchSubmit.click();
    await page.waitForURL(/q=typscript/i);
    await expect(page.getByText("Senior Fullstack Engineer (Next.js / TypeScript)")).toBeVisible();

    // 1c. Skill alias ("golang" -> Go job)
    await searchBox.fill("golang");
    await searchSubmit.click();
    await page.waitForURL(/q=golang/i);
    await expect(page.getByText("Middle Backend Engineer (Go / PostgreSQL)")).toBeVisible();

    // 1d. Reset, apply Gross/Net salary filter (>= 60M Gross VND), verify USD Net job matches, then remove Filter Token (×)
    await page.getByRole("button", { name: "Đặt lại" }).click();
    await page.waitForURL(/\/search$/);

    await page.getByLabel("Mức lương tối thiểu (VND Gross)").selectOption("60000000");
    await page.waitForURL(/salaryMinVnd=60000000/);

    // Matches both VND Gross (45-65M) and USD Net ($2,200-$3,200 -> ~96M Gross equiv)
    await expect(page.getByText("Senior Fullstack Engineer (Next.js / TypeScript)")).toBeVisible();
    await expect(page.getByText("Senior Java Spring Boot Engineer")).toBeVisible();

    const removeSalaryTokenBtn = page.getByRole("button", {
      name: "Xóa bộ lọc Lương tối thiểu: 60 triệu Gross",
    });
    await expect(removeSalaryTokenBtn).toBeVisible();
    await removeSalaryTokenBtn.click();
    await page.waitForURL(/\/search$/);

    // 1e. Open USD Remote job detail page -> verify JSON-LD & 90d SLA (87.1%)
    const detailRes = await page.goto("/jobs/saigoncloud-senior-java-spring-boot");
    expect(detailRes?.status()).toBe(200);
    await expect(
      page.getByRole("heading", { name: "Senior Java Spring Boot Engineer" }),
    ).toBeVisible();

    // Capture clean full-window desktop screenshot of /jobs/saigoncloud-senior-java-spring-boot (1440x900)
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "m2-job-detail-desktop.png"),
      fullPage: false,
    });

    const jsonLdRaw = await page.locator('script[type="application/ld+json"]').first().textContent();
    expect(jsonLdRaw).toBeTruthy();
    expect(jsonLdRaw).not.toContain("vn-itjobs.com");

    const parsedJsonLd = JSON.parse(jsonLdRaw ?? "{}") as {
      "@type"?: string;
      baseSalary?: { currency?: string };
      jobLocationType?: string;
      applicantLocationRequirements?: { name?: string };
    };
    expect(parsedJsonLd["@type"]).toBe("JobPosting");
    expect(parsedJsonLd.baseSalary?.currency).toBe("USD");
    expect(parsedJsonLd.jobLocationType).toBe("TELECOMMUTE");
    expect(parsedJsonLd.applicantLocationRequirements?.name).toBe("VN");

    // 90-day SLA for SaigonCloud
    await expect(page.getByText(/87\.1%/).first()).toBeVisible();
  });

  test("Flow 2: Programmatic SEO thresholds, Sitemaps, robots.txt & /blog redirects", async ({
    page,
    request,
  }) => {
    // >= 3 active jobs -> indexable (no noindex)
    const tsSeoRes = await page.goto("/viec-lam-it/typescript");
    expect(tsSeoRes?.status()).toBe(200);
    const tsRobotsMeta = await page
      .locator('meta[name="robots"]')
      .getAttribute("content")
      .catch(() => null);
    expect((tsRobotsMeta ?? "").toLowerCase()).not.toContain("noindex");

    // < 3 active jobs -> noindex, follow
    const danangSeoRes = await page.goto("/viec-lam-it/tai-da-nang");
    expect(danangSeoRes?.status()).toBe(200);
    const danangRobotsMeta = await page.locator('meta[name="robots"]').getAttribute("content");
    expect((danangRobotsMeta ?? "").toLowerCase()).toContain("noindex");
    expect((danangRobotsMeta ?? "").toLowerCase()).toContain("follow");

    // /sitemap.xml index
    const sitemapIndexRes = await request.get("/sitemap.xml");
    expect(sitemapIndexRes.status()).toBe(200);
    const sitemapIndexXml = await sitemapIndexRes.text();
    expect(sitemapIndexXml).toContain("/sitemaps/jobs-1.xml");
    expect(sitemapIndexXml).toContain("/sitemaps/seo-landings.xml");
    expect(sitemapIndexXml).not.toContain("vn-itjobs.com");

    // /sitemaps/jobs-1.xml
    const jobsSitemapRes = await request.get("/sitemaps/jobs-1.xml");
    expect(jobsSitemapRes.status()).toBe(200);
    const jobsSitemapXml = await jobsSitemapRes.text();
    expect(jobsSitemapXml).toContain("/jobs/saigoncloud-senior-java-spring-boot");
    expect(jobsSitemapXml).not.toContain("techviet-rust-systems-engineer");
    expect(jobsSitemapXml).not.toContain("vn-itjobs.com");

    // /sitemaps/seo-landings.xml
    const seoSitemapRes = await request.get("/sitemaps/seo-landings.xml");
    expect(seoSitemapRes.status()).toBe(200);
    const seoSitemapXml = await seoSitemapRes.text();
    expect(seoSitemapXml).toContain("/viec-lam-it/typescript");
    expect(seoSitemapXml).not.toContain("/viec-lam-it/tai-da-nang");

    // /robots.txt
    const robotsRes = await request.get("/robots.txt");
    expect(robotsRes.status()).toBe(200);
    const robotsTxt = await robotsRes.text();
    expect(robotsTxt).toContain("Content-Signal: ai-train=no, search=yes, ai-input=yes");
    expect(robotsTxt).toContain("Disallow: /admin");
    expect(robotsTxt).toContain("Disallow: /workspace");

    // /blog (200), live article detail (200), & unknown slug /blog/legacy-post (404)
    const blogRes = await request.get("/blog");
    expect(blogRes.status()).toBe(200);

    const blogArticleRes = await request.get("/blog/luat-thue-tncn-2026-cho-dev-it");
    expect(blogArticleRes.status()).toBe(200);

    const legacyBlogRes = await request.get("/blog/legacy-post", { maxRedirects: 0 });
    expect(legacyBlogRes.status()).toBe(404);
  });

  test("Flow 3: Employer draft with skills + Knockout, 5/5 Free Quota -> pause -> publish & Hiring Manager 403", async ({
    browser,
  }) => {
    const jobToken = `E2E-QUOTA-${RUN_ID}`;
    const jobTitle = `Senior Platform ${jobToken}`;
    createdJobTitleTokens.push(jobToken);

    // Context A: Recruiter creates draft, hits 5/5 quota, pauses 1 seeded job, then publishes
    const recruiterContext = await browser.newContext();
    const recruiterPage = await recruiterContext.newPage();

    await signInWithEmail(recruiterPage, {
      email: "recruiter@techviet.vn",
      password: SEED_DEFAULT_PASSWORD,
      nextPath: "/workspace/techviet-labs/jobs/new",
    });
    await recruiterPage.waitForURL(/\/workspace\/techviet-labs\/jobs\/new/);

    await recruiterPage.getByLabel("Tiêu đề công việc *").fill(jobTitle);
    await recruiterPage.getByLabel("Lương tối thiểu (VND)").fill("40000000");
    await recruiterPage.getByLabel("Lương tối đa (VND)").fill("55000000");

    // Select TypeScript as Must-have skill
    await recruiterPage.getByLabel("Tìm kỹ năng trong danh mục").fill("TypeScript");
    await recruiterPage.getByRole("button", { name: "Bắt buộc" }).first().click();

    // Fill description
    await recruiterPage
      .getByLabel("Mô tả công việc & Yêu cầu *")
      .fill("<p>Vị trí kiểm thử E2E luồng tạo tin nháp, câu hỏi Knockout và hạn mức Free Quota 5/5.</p>");

    // Add Screening Question with Knockout enabled
    await recruiterPage.getByRole("button", { name: "Thêm câu hỏi" }).click();
    await recruiterPage
      .getByLabel("Nội dung câu hỏi *")
      .fill("Bạn có tối thiểu 3 năm kinh nghiệm TypeScript production không?");
    await recruiterPage.getByLabel("Bật Knockout (loại nếu không khớp)").check();
    await expect(recruiterPage.getByLabel("Đáp án kỳ vọng (Knockout) *")).toBeVisible();

    // Save draft
    await recruiterPage.getByRole("button", { name: "Lưu bản nháp" }).click();
    await recruiterPage.waitForURL(/\/workspace\/techviet-labs\/jobs$/);

    // Verify 5/5 active quota displayed
    await expect(recruiterPage.getByText(/5\/5 tin đang mở/)).toBeVisible();

    // Attempt to publish our draft -> blocked by 5/5 Free Quota
    const draftRow = recruiterPage.locator("tr", { hasText: jobTitle });
    await expect(draftRow).toBeVisible();
    await draftRow.getByRole("button", { name: "Xuất bản tin" }).click();
    await expect(
      recruiterPage.getByRole("alert").filter({ hasText: /5/ }),
    ).toBeVisible();

    // Pause 1 seeded published job (Frontend Intern (React / TypeScript))
    const seededRow = recruiterPage.locator("tr", { hasText: "Frontend Intern (React / TypeScript)" });
    await expect(seededRow).toBeVisible();
    await seededRow.getByRole("button", { name: "Tạm dừng tin" }).click();
    await expect(
      recruiterPage.getByRole("status").filter({ hasText: /Đã tạm dừng tin/ }),
    ).toBeVisible();

    // Publish our test draft -> now succeeds!
    await draftRow.getByRole("button", { name: "Xuất bản tin" }).click();
    await expect(
      recruiterPage.getByRole("status").filter({ hasText: /Đã xuất bản tin/ }),
    ).toBeVisible();

    await recruiterContext.close();

    // Context B: Hiring Manager (techlead@techviet.vn) sees 403 on /workspace/techviet-labs/jobs/new
    const hmContext = await browser.newContext();
    const hmPage = await hmContext.newPage();

    await signInWithEmail(hmPage, {
      email: "techlead@techviet.vn",
      password: SEED_DEFAULT_PASSWORD,
      nextPath: "/workspace/techviet-labs/jobs/new",
    });
    await hmPage.waitForURL(/\/workspace\/techviet-labs\/jobs\/new/);
    await expect(
      hmPage.getByRole("heading", { name: "403 — Không có quyền chỉnh sửa tin tuyển dụng" }),
    ).toBeVisible();

    await hmContext.close();
  });

  test("Flow 4: Verified Domain blocks gmail.com & techviet.vn, scam job routes to pending_moderation", async ({
    page,
  }) => {
    const email = uniqueEmail("employer");
    const password = `Employer!${RUN_ID}99`;
    const orgSlug = `e2e-trust-org-${RUN_ID}`;
    const orgName = `E2E Trust Org ${RUN_ID}`;
    const scamTitle = `E2E Scam Trap ${RUN_ID}`;
    createdOrgSlugs.push(orgSlug);
    createdJobTitleTokens.push(scamTitle);

    await signUpCandidate(page, { name: "Nguyễn E2E HR", email, password });

    // Create new organization on /workspace
    await page.goto("/workspace");
    await page.getByLabel("Tên công ty", { exact: true }).fill(orgName);
    await page.getByLabel("Đường dẫn Workspace (URL Slug)").fill(orgSlug);
    await page.getByRole("button", { name: "Tạo không gian công ty" }).click();
    await page.waitForURL(new RegExp(`/workspace/${orgSlug}$`));

    // Visit settings -> Verified Domain checks
    await page.goto(`/workspace/${orgSlug}/settings`);
    const workEmailInput = page.getByLabel("Email doanh nghiệp");
    const sendOtpBtn = page.getByRole("button", { name: "Gửi mã OTP" });

    // 4a. Block free webmail (gmail.com)
    await workEmailInput.fill("hr@gmail.com");
    await sendOtpBtn.click();
    await expect(
      page.getByRole("alert").filter({ hasText: /email miễn phí/i }),
    ).toBeVisible();

    // 4b. Block anti-squatting (techviet.vn already claimed)
    await workEmailInput.fill("hr@techviet.vn");
    await sendOtpBtn.click();
    await expect(
      page.getByRole("alert").filter({ hasText: /đã được xác minh bởi một workspace khác/i }),
    ).toBeVisible();

    // 4c. Submit scam job ("thu phí hồ sơ / đặt cọc") -> pending_moderation & hidden from /search
    await page.goto(`/workspace/${orgSlug}/jobs/new`);
    await page.getByLabel("Tiêu đề công việc *").fill(scamTitle);
    await page.getByLabel(/Thỏa thuận/).check();
    await page
      .getByLabel("Mô tả công việc & Yêu cầu *")
      .fill("<p>Tuyển gấp lập trình viên, yêu cầu thu phí hồ sơ / đặt cọc 500k trước khi nhận việc.</p>");
    await page.getByRole("button", { name: "Lưu & Xuất bản" }).click();
    await page.waitForURL(new RegExp(`/workspace/${orgSlug}/jobs$`));

    const scamRow = page.locator("tr", { hasText: scamTitle });
    await expect(scamRow).toBeVisible();
    await expect(scamRow.getByText("Chờ duyệt")).toBeVisible();

    // Must NOT appear on public /search
    await page.goto(`/search?q=${encodeURIComponent(scamTitle)}`);
    await expect(page.locator("article", { hasText: scamTitle })).toHaveCount(0);
  });

  test("Flow 5: Admin 2FA TOTP moderation on /admin/organizations & /admin/jobs + audit_logs on /admin", async ({
    page,
  }) => {
    const adminEmail = uniqueEmail("admin");
    const adminPassword = `Admin2FA!${RUN_ID}99`;
    const adminName = "Trần E2E Admin";

    // Create dedicated pending org + pending_moderation job in DB so Flow 5 is self-contained
    const targetOrgSlug = `e2e-mod-org-${RUN_ID}`;
    const targetOrgName = `E2E Pending Corp ${RUN_ID}`;
    const targetJobTitle = `E2E Pending Scam Job ${RUN_ID}`;
    const rejectReason = `Từ chối tin vi phạm thu phí E2E-${RUN_ID}`;
    createdOrgSlugs.push(targetOrgSlug);
    createdJobTitleTokens.push(targetJobTitle);

    await signUpCandidate(page, { name: adminName, email: adminEmail, password: adminPassword });

    // Enable real TOTP 2FA on /candidate/settings/security
    await page.goto("/candidate/settings/security");
    await expect(page.getByText("Chưa bật 2FA")).toBeVisible();

    await page.getByLabel("Xác nhận mật khẩu hiện tại").fill(adminPassword);
    await page.getByRole("button", { name: "Bắt đầu thiết lập 2FA" }).click();

    await page.locator("details:has([data-testid='totp-uri']) > summary").click();
    const totpUriEl = page.getByTestId("totp-uri");
    await expect(totpUriEl).toBeVisible();
    const totpUri = (await totpUriEl.textContent())?.trim() ?? "";
    const parsedTotp = OTPAuth.URI.parse(totpUri);

    await page.getByLabel("Bước 2: Nhập mã 6 chữ số từ ứng dụng").fill(parsedTotp.generate());
    await page.getByRole("button", { name: "Xác nhận và kích hoạt 2FA" }).click();
    await expect(page.getByText("Đang bật 2FA")).toBeVisible();

    // Promote test user to platform_role = 'admin' and seed isolated moderation targets
    const [promoted] = await sql<{ id: string }[]>`
      UPDATE users
      SET platform_role = 'admin'
      WHERE email = ${adminEmail}
      RETURNING id
    `;
    expect(promoted?.id).toBeTruthy();

    const [insertedOrg] = await sql<{ id: string }[]>`
      INSERT INTO organizations (name, slug, verification_status, city_slug)
      VALUES (${targetOrgName}, ${targetOrgSlug}, 'pending', 'ho-chi-minh')
      RETURNING id
    `;
    expect(insertedOrg?.id).toBeTruthy();

    await sql`
      INSERT INTO jobs (
        organization_id, created_by_user_id, title, slug, level, working_form,
        city_slug, salary_currency, salary_type, is_negotiable, description_html,
        headcount, status, moderation_reason
      )
      VALUES (
        ${insertedOrg!.id}, ${promoted!.id}, ${targetJobTitle}, ${`e2e-pending-job-${RUN_ID}`},
        'senior', 'remote', 'ho-chi-minh', 'VND', 'gross', true,
        '<p>Tin chờ duyệt E2E có dấu hiệu thu phí hồ sơ.</p>',
        1, 'pending_moderation', 'Cảnh báo từ khóa thu phí E2E'
      )
    `;

    // Sign out and sign back in with 2FA challenge to /admin
    await page.goto("/candidate");
    await page.getByRole("button", { name: "Đăng xuất" }).click();
    await page.waitForURL(/\/auth\/sign-in/);

    await signInWithEmail(page, {
      email: adminEmail,
      password: adminPassword,
      nextPath: "/admin",
    });
    await page.waitForURL(/\/auth\/2fa/);
    await page.getByLabel("Mã xác thực 6 chữ số (TOTP)").fill(parsedTotp.generate());
    await page.getByRole("button", { name: "Xác nhận mã 2FA" }).click();

    await page.waitForURL(/\/admin(\?|$)/);
    await expect(page.getByRole("heading", { name: "Trung tâm Quản trị Hệ thống" })).toBeVisible();

    // Approve test pending organization on /admin/organizations (1-click quick approve for clean org)
    await page.goto("/admin/organizations?status=pending");
    const orgRow = page.locator("[data-queue-row]", { hasText: targetOrgName }).first();
    await expect(orgRow).toBeVisible();
    await orgRow.getByRole("button", { name: "Phê duyệt" }).click();
    await expect(page.getByText("Đã phê duyệt doanh nghiệp thành công.").first()).toBeVisible();

    // Reject test pending job on /admin/jobs via Side Drawer
    await page.goto("/admin/jobs?status=pending_moderation");
    const jobRow = page.locator("[data-queue-row]", { hasText: targetJobTitle }).first();
    await expect(jobRow).toBeVisible();
    await jobRow.getByRole("button", { name: /Xem & xử lý|Chi tiết/ }).click();
    const jobDrawer = page.getByRole("dialog");
    await expect(jobDrawer).toBeVisible();
    await jobDrawer.getByRole("button", { name: "Từ chối" }).click();
    await jobDrawer.getByLabel(/Lý do thao tác/).fill(rejectReason);
    await jobDrawer.getByRole("button", { name: "Xác nhận từ chối" }).click();
    await expect(
      jobDrawer.getByText("Đã từ chối tin tuyển dụng và thông báo tới doanh nghiệp."),
    ).toBeVisible();

    // Verify audit_logs render on /admin
    await page.goto("/admin");
    await expect(page.getByText("Nhật ký kiểm toán gần đây")).toBeVisible();
    await expect(page.getByText(rejectReason)).toBeVisible();
  });
});
