import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { SEED_DEFAULT_PASSWORD } from "../src/db/seed/users-orgs.seed";
import { generateCandidateProfilePdf } from "../src/lib/pdf-generator";

const RUN_ID = crypto.randomBytes(4).toString("hex");
const DATABASE_URL =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5432/vn_itjobs_v2";
const LOCAL_STORAGE_ROOT = path.resolve(
  process.env.LOCAL_CV_STORAGE_DIR ?? path.join(process.cwd(), "storage", "private", "cv")
);

const sql = postgres(DATABASE_URL, { prepare: false, max: 2 });

const createdUserEmails: string[] = [];
const createdGuestAlertEmails: string[] = [];

function uniqueEmail(prefix: string): string {
  const email = `e2e-m3-${prefix}-${RUN_ID}@example.com`;
  createdUserEmails.push(email);
  return email;
}

function buildMaliciousJsPdfBuffer(): Buffer {
  return Buffer.from(
    [
      "%PDF-1.7",
      "1 0 obj",
      "<< /Type /Catalog /Pages 2 0 R /OpenAction << /S /JavaScript /JS (app.alert('xss')) >> >>",
      "endobj",
      "2 0 obj",
      "<< /Type /Pages /Kids [] /Count 0 >>",
      "endobj",
      "%%EOF",
    ].join("\n"),
    "utf8"
  );
}

async function signUpCandidate(
  page: Page,
  params: { name: string; email: string; password: string }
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
  const outcome = await Promise.race([
    page.waitForURL(/\/candidate(\?|$)/, { timeout: 15_000 }).then(() => "navigated" as const),
    rateLimitAlert.waitFor({ state: "visible", timeout: 15_000 }).then(() => "rate_limited" as const),
  ]);
  if (outcome === "rate_limited") {
    await page.waitForTimeout(10_500);
    await page.getByRole("button", { name: "Đăng ký" }).click();
    await page.waitForURL(/\/candidate(\?|$)/, { timeout: 15_000 });
  }

  await expect(
    page.getByRole("heading", { name: new RegExp(`Xin chào, ${params.name}`) })
  ).toBeVisible();
}

async function signInWithEmail(
  page: Page,
  params: { email: string; password: string; nextPath?: string }
) {
  const targetUrl = params.nextPath
    ? `/auth/sign-in?next=${encodeURIComponent(params.nextPath)}`
    : "/auth/sign-in";
  await page.goto(targetUrl);
  await expect(page.getByRole("heading", { name: "Đăng nhập VN.ITJobs" })).toBeVisible();

  await page.getByLabel("Email", { exact: true }).fill(params.email);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(params.password);
  await page.getByRole("button", { name: "Đăng nhập" }).click();

  // Production Better Auth rate-limits /sign-in/email to 3 req/10s per IP; race navigation
  // against the localized 429 alert so slow CI responses never miss a retry.
  const rateLimitAlert = page
    .getByRole("alert")
    .filter({ hasText: /Too many requests|thao tác quá nhanh|quá nhiều yêu cầu/i });
  const outcome = await Promise.race([
    page
      .waitForURL((url) => !url.pathname.startsWith("/auth/sign-in"), { timeout: 15_000 })
      .then(() => "navigated" as const),
    rateLimitAlert.waitFor({ state: "visible", timeout: 15_000 }).then(() => "rate_limited" as const),
  ]);
  if (outcome === "rate_limited") {
    await page.waitForTimeout(10_500);
    await page.getByRole("button", { name: "Đăng nhập" }).click();
    await page.waitForURL((url) => !url.pathname.startsWith("/auth/sign-in"), { timeout: 15_000 });
  }
}

async function uploadCvViaApi(
  page: Page,
  params: { filename: string; label: string; buffer: Buffer; setAsDefault?: boolean }
) {
  const res = await page.request.post("/api/candidate/cvs", {
    multipart: {
      file: {
        name: params.filename,
        mimeType: "application/pdf",
        buffer: params.buffer,
      },
      label: params.label,
      setAsDefault: params.setAsDefault ? "true" : "false",
    },
  });
  expect(res.status()).toBe(201);
  return (await res.json()) as { cv: { id: string; label: string } };
}

async function collectAndDeleteTestUsers(emails: string[], storageKeysToDelete: Set<string>) {
  if (emails.length === 0) {
    return;
  }

  const userRows = await sql<{ id: string }[]>`
    SELECT id FROM users WHERE email = ANY(${emails})
  `;
  const userIds = userRows.map((row) => row.id);
  if (userIds.length === 0) {
    return;
  }

  const cvRows = await sql<{ storage_key: string }[]>`
    SELECT storage_key FROM candidate_cvs WHERE candidate_user_id = ANY(${userIds})
  `;
  for (const row of cvRows) {
    if (row.storage_key) storageKeysToDelete.add(row.storage_key);
  }

  const appRows = await sql<{ cv_snapshot_storage_key: string | null }[]>`
    SELECT cv_snapshot_storage_key FROM applications WHERE candidate_user_id = ANY(${userIds})
  `;
  for (const row of appRows) {
    if (row.cv_snapshot_storage_key) {
      storageKeysToDelete.add(row.cv_snapshot_storage_key);
    }
  }

  // Delete dependent records cleanly before deleting users
  await sql`DELETE FROM ai_analysis_cache WHERE application_id IN (SELECT id FROM applications WHERE candidate_user_id = ANY(${userIds}))`;
  await sql`DELETE FROM talent_invites WHERE candidate_user_id = ANY(${userIds})`;
  await sql`DELETE FROM applications WHERE candidate_user_id = ANY(${userIds})`;
  await sql`DELETE FROM data_consent_logs WHERE user_id = ANY(${userIds})`;
  await sql`DELETE FROM notifications WHERE user_id = ANY(${userIds})`;
  await sql`DELETE FROM saved_jobs WHERE candidate_user_id = ANY(${userIds})`;
  await sql`DELETE FROM company_follows WHERE candidate_user_id = ANY(${userIds})`;
  await sql`DELETE FROM job_alerts WHERE user_id = ANY(${userIds})`;
  await sql`DELETE FROM candidate_blocked_companies WHERE candidate_user_id = ANY(${userIds})`;
  await sql`DELETE FROM candidate_blocked_domains WHERE candidate_user_id = ANY(${userIds})`;
  await sql`DELETE FROM candidate_cvs WHERE candidate_user_id = ANY(${userIds})`;
  await sql`DELETE FROM candidate_profiles WHERE user_id = ANY(${userIds})`;
  await sql`DELETE FROM users WHERE id = ANY(${userIds})`;
}

test.describe("VN.ITJobs v2 — Milestone 3 Candidate Vault, Privacy, Talent Pool & Apply E2E", () => {
  test.afterAll(async () => {
    try {
      const storageKeysToDelete = new Set<string>();
      await collectAndDeleteTestUsers(createdUserEmails, storageKeysToDelete);

      if (createdGuestAlertEmails.length > 0) {
        const guestAlerts = await sql<{ id: string }[]>`
          SELECT id FROM job_alerts WHERE email = ANY(${createdGuestAlertEmails})
        `;
        if (guestAlerts.length > 0) {
          const confirmIds = guestAlerts.map((row) => `job_alert_confirm:${row.id}`);
          await sql`DELETE FROM verifications WHERE identifier = ANY(${confirmIds})`;
        }
        await sql`DELETE FROM job_alerts WHERE email = ANY(${createdGuestAlertEmails})`;
      }

      // Remove local CV files created during E2E
      for (const key of storageKeysToDelete) {
        const resolved = path.resolve(LOCAL_STORAGE_ROOT, key);
        if (resolved.startsWith(LOCAL_STORAGE_ROOT)) {
          await fs.rm(resolved, { force: true }).catch(() => undefined);
        }
      }
    } finally {
      await sql.end();
    }
  });

  test("Flow 1: Profile >= 60%, Multi-CV Vault upload, malicious /JavaScript PDF 400, generated PDF & private download IDOR check", async ({
    browser,
  }) => {
    const ownerEmail = uniqueEmail("vault-owner");
    const otherEmail = uniqueEmail("vault-other");
    const password = `VaultPass!${RUN_ID}99`;

    const ownerContext = await browser.newContext();
    const ownerPage = await ownerContext.newPage();

    await signUpCandidate(ownerPage, {
      name: "Nguyễn Minh Khoa",
      email: ownerEmail,
      password,
    });

    // 1a. Complete profile to >= 60% on /candidate/profile
    await ownerPage.goto("/candidate/profile");
    await ownerPage.locator("#profile-headline").fill("Senior Fullstack Engineer (TypeScript / Next.js)");
    await ownerPage.locator("#profile-level").selectOption("senior");
    await ownerPage.locator("#profile-yoe").fill("5");
    await ownerPage.locator("#profile-salary").fill("52000000");
    await ownerPage.locator("#profile-city").selectOption("ho-chi-minh");
    await ownerPage.locator("#profile-working-form").selectOption("hybrid");
    await ownerPage.locator("#profile-phone").fill("0901234567");
    await ownerPage
      .locator("#profile-bio")
      .fill(
        "Kỹ sư phần mềm 5 năm kinh nghiệm phát triển hệ thống web với TypeScript, Next.js, React và PostgreSQL."
      );

    // Add 3 skills
    for (const skillName of ["TypeScript", "Next.js", "PostgreSQL"]) {
      await ownerPage.locator("#skill-search-input").fill(skillName);
      await ownerPage.getByRole("button", { name: "Thêm kỹ năng" }).click();
    }

    // Verify live completeness >= 60% and high-tier badge visible
    const scoreText = (await ownerPage.getByTestId("profile-completeness-score").textContent()) ?? "0%";
    const numericScore = Number.parseInt(scoreText.replace(/[^0-9]/g, ""), 10);
    expect(numericScore).toBeGreaterThanOrEqual(60);
    await expect(ownerPage.getByTestId("high-tier-badge")).toBeVisible();

    // Save profile
    await ownerPage.getByRole("button", { name: "Lưu thay đổi", exact: true }).click();
    await expect(ownerPage.getByRole("status").filter({ hasText: /Đã lưu hồ sơ IT/ })).toBeVisible();

    // Generate Vietnamese CV PDF from profile (generated_profile)
    await ownerPage.getByRole("button", { name: "Tạo CV PDF từ hồ sơ" }).click();
    await expect(
      ownerPage.getByRole("status").filter({ hasText: /Đã tạo CV PDF chuẩn tiếng Việt/ })
    ).toBeVisible();

    // 1b. Navigate to /candidate/cvs and verify generated CV + upload valid PDF + reject malicious PDF
    await ownerPage.goto("/candidate/cvs");
    await expect(ownerPage.getByTestId("cv-quota-counter")).toHaveText("1/5");
    await expect(ownerPage.getByText("Tạo từ hồ sơ")).toBeVisible();

    // Upload valid PDF via UI
    const validPdf = await generateCandidateProfilePdf({
      fullName: "Nguyễn Minh Khoa",
      email: ownerEmail,
      phone: "0901234567",
      headline: "Senior Fullstack Engineer",
      summary: "Kinh nghiệm 5 năm TypeScript, Next.js, React, PostgreSQL, Redis.",
      skills: ["TypeScript", "Next.js", "PostgreSQL"],
    });

    const validUploadResponsePromise = ownerPage.waitForResponse(
      (resp) => resp.url().includes("/api/candidate/cvs") && resp.request().method() === "POST"
    );
    await ownerPage.locator("#cv-pdf-file-input").setInputFiles({
      name: "khoa-fullstack-2026.pdf",
      mimeType: "application/pdf",
      buffer: validPdf,
    });
    await ownerPage.locator("#cv-label-input").fill("CV Fullstack TypeScript");
    await ownerPage.getByRole("button", { name: "Tải CV lên" }).click();

    const validUploadRes = await validUploadResponsePromise;
    expect(validUploadRes.status()).toBe(201);
    await expect(ownerPage.getByTestId("cv-quota-counter")).toHaveText("2/5");
    await expect(ownerPage.getByRole("heading", { name: "CV Fullstack TypeScript" })).toBeVisible();

    // Attempt malicious /JavaScript PDF -> 400 rejected cleanly
    const maliciousUploadResponsePromise = ownerPage.waitForResponse(
      (resp) => resp.url().includes("/api/candidate/cvs") && resp.request().method() === "POST"
    );
    await ownerPage.locator("#cv-pdf-file-input").setInputFiles({
      name: "malicious-js.pdf",
      mimeType: "application/pdf",
      buffer: buildMaliciousJsPdfBuffer(),
    });
    await ownerPage.getByRole("button", { name: "Tải CV lên" }).click();

    const maliciousRes = await maliciousUploadResponsePromise;
    expect(maliciousRes.status()).toBe(400);
    await expect(
      ownerPage.getByRole("alert").filter({ hasText: /PDF|mã thực thi|không hợp lệ/i })
    ).toBeVisible();
    await expect(ownerPage.getByTestId("cv-quota-counter")).toHaveText("2/5");

    // 1c. Verify private CV file endpoint: 200 + Cache-Control: private, no-store for owner
    const previewLink = ownerPage.getByRole("link", { name: "Xem / Tải PDF" }).first();
    const cvFileUrl = await previewLink.getAttribute("href");
    expect(cvFileUrl).toMatch(/^\/api\/candidate\/cvs\/.+\/file$/);

    const ownerFileRes = await ownerPage.request.get(cvFileUrl!);
    expect(ownerFileRes.status()).toBe(200);
    const cacheControl = (ownerFileRes.headers()["cache-control"] ?? "").toLowerCase();
    expect(cacheControl).toContain("private");
    expect(cacheControl).toContain("no-store");
    expect(ownerFileRes.headers()["content-type"]).toContain("application/pdf");

    await ownerContext.close();

    // 1d. IDOR check: different authenticated user gets 403 or 404
    const otherContext = await browser.newContext();
    const otherPage = await otherContext.newPage();
    await signUpCandidate(otherPage, {
      name: "Trần Người Lạ",
      email: otherEmail,
      password,
    });

    const otherFileRes = await otherPage.request.get(cvFileUrl!);
    expect([403, 404]).toContain(otherFileRes.status());

    await otherContext.close();
  });

  test("Flow 2: Pre-Apply JD-CV Fit, 1-Click Apply + Screening + PDPL, Timeline, In-Place CV Swap v1->v2, Soft Withdraw & 30d Cooldown", async ({
    page,
  }) => {
    const email = uniqueEmail("apply-flow");
    const password = `ApplyPass!${RUN_ID}99`;

    await signUpCandidate(page, {
      name: "Phạm Quốc Bảo",
      email,
      password,
    });

    // Upload 2 valid CVs via authenticated API so we can test JD-CV Fit + In-Place CV Swap (v1 -> v2)
    const cv1Pdf = await generateCandidateProfilePdf({
      fullName: "Phạm Quốc Bảo",
      email,
      headline: "Senior Fullstack TypeScript Next.js",
      summary: "5 năm phát triển ứng dụng web với TypeScript, Next.js, React, PostgreSQL và Redis.",
      skills: ["TypeScript", "Next.js", "React", "PostgreSQL"],
    });
    const cv2Pdf = await generateCandidateProfilePdf({
      fullName: "Phạm Quốc Bảo",
      email,
      headline: "Principal Fullstack Engineer (Updated v2)",
      summary: "Cập nhật CV bản v2 với kiến trúc Next.js 16, React 19, PostgreSQL, Redis và Docker.",
      skills: ["TypeScript", "Next.js", "React", "PostgreSQL", "Redis"],
    });

    await uploadCvViaApi(page, {
      filename: "bao-cv-v1.pdf",
      label: "CV Fullstack v1",
      buffer: cv1Pdf,
      setAsDefault: true,
    });
    await uploadCvViaApi(page, {
      filename: "bao-cv-v2.pdf",
      label: "CV Fullstack v2",
      buffer: cv2Pdf,
      setAsDefault: false,
    });

    // 2a. Visit seeded job with screening questions
    await page.goto("/jobs/techviet-senior-fullstack-nextjs-typescript");
    await expect(
      page.getByRole("heading", { name: "Senior Fullstack Engineer (Next.js / TypeScript)" })
    ).toBeVisible();

    // 2b. Pre-Apply JD-CV Fit opt-in & verify score + 3 actionable fixes
    await page.getByLabel(/Tôi đồng ý phân tích nội dung CV/).check();
    await page.getByRole("button", { name: "Phân tích mức độ phù hợp" }).click();

    await expect(page.getByTestId("jd-cv-fit-score")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("jd-cv-fit-score")).toHaveText(/\d+%/);
    await expect(page.getByText("3 gợi ý cải thiện CV trước khi nộp")).toBeVisible();
    const fixesList = page.locator("aside ol li");
    await expect(fixesList).toHaveCount(3);

    // 2c. Open 1-Click Apply Drawer, fill Screening Questions + PDPL consent, submit
    await page.getByRole("button", { name: "Ứng tuyển ngay" }).click();
    const drawer = page.getByRole("dialog");
    await expect(drawer).toBeVisible();

    // Answer Q1 (yes_no knockout) -> "Có"
    await drawer.getByRole("radiogroup").getByText("Có", { exact: true }).click();
    // Answer Q2 (single_choice) -> "15 ngày"
    await drawer.locator("select").first().selectOption("15 ngày");
    // Cover letter
    await drawer.locator("textarea").fill("Rất mong được đồng hành cùng đội ngũ TechViet Labs.");
    // Mandatory PDPL consent
    await drawer.getByLabel(/Tôi đồng ý cho phép doanh nghiệp xử lý hồ sơ và CV/).check();

    await drawer.getByRole("button", { name: "Xác nhận nộp hồ sơ" }).click();
    await expect(drawer.getByText(/Đã nộp hồ sơ thành công/)).toBeVisible();

    // 2d. Navigate to /candidate/applications/[id] timeline
    await drawer.getByRole("link", { name: "Xem tiến trình hồ sơ" }).click();
    await page.waitForURL(/\/candidate\/applications\/[0-9a-f-]+$/);
    await expect(page.getByText("Đã nộp hồ sơ ứng tuyển")).toBeVisible();
    await expect(page.getByText("v1", { exact: true })).toBeVisible();

    // 2e. In-Place CV Swap (v1 -> v2)
    await page.getByRole("button", { name: "Cập nhật CV mới" }).click();
    const swapDialog = page.getByRole("dialog");
    await expect(swapDialog).toBeVisible();
    await swapDialog.getByText("CV Fullstack v2").click();
    await swapDialog.getByRole("button", { name: "Xác nhận" }).click();

    await expect(
      page.getByRole("status").filter({ hasText: /Đã cập nhật CV sang phiên bản v2/ })
    ).toBeVisible();
    await expect(page.getByText("v2", { exact: true })).toBeVisible();
    await expect(page.getByText("Đã cập nhật phiên bản CV mới", { exact: true })).toBeVisible();

    // 2f. Soft Withdraw
    await page.getByRole("button", { name: "Rút hồ sơ" }).click();
    const withdrawDialog = page.getByRole("dialog");
    await expect(withdrawDialog).toBeVisible();
    await withdrawDialog.locator("#withdraw-reason").fill("Đã nhận offer phù hợp hơn (E2E test).");
    await withdrawDialog.getByRole("button", { name: "Rút hồ sơ" }).click();

    await expect(page.getByText("Đã rút", { exact: true })).toBeVisible();

    // 2g. Return to job detail page -> verify 30-day cooldown blocks immediate re-apply
    await page.goto("/jobs/techviet-senior-fullstack-nextjs-typescript");
    await expect(
      page.getByText(/Bạn đang trong thời gian chờ 30 ngày trước khi có thể ứng tuyển lại/)
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Ứng tuyển ngay" })).toBeDisabled();
  });

  test("Flow 3: HR anonymized Talent Pool search (0 PII leak) -> Opt-In Invite -> Candidate blocks techviet.vn -> Auto-cancel & hidden from search", async ({
    browser,
  }) => {
    const candEmail = uniqueEmail("block-cand");
    const candName = "Vũ Ẩn Danh Block";
    const candPhone = "0909888777";
    const candHeadline = `E2E Blockable Architect ${RUN_ID}`;
    const password = `BlockPass!${RUN_ID}99`;

    // Context A: Fresh candidate signs up & opts into open_to_work
    const candContext = await browser.newContext();
    const candPage = await candContext.newPage();
    await signUpCandidate(candPage, { name: candName, email: candEmail, password });

    // Seed candidate_profiles open_to_work = true with unique headline for deterministic HR search
    const [candUser] = await sql<{ id: string }[]>`
      UPDATE users SET phone = ${candPhone} WHERE email = ${candEmail} RETURNING id
    `;
    expect(candUser?.id).toBeTruthy();

    await sql`
      INSERT INTO candidate_profiles (
        user_id, headline, level, years_of_experience, bio,
        expected_salary_vnd_gross, preferred_city_slug, preferred_working_form,
        open_to_work, profile_completeness_score, skills_json
      )
      VALUES (
        ${candUser!.id}, ${candHeadline}, 'senior', 6,
        'Chuyên gia kiến trúc hệ thống phân tán và PostgreSQL.',
        55000000, 'ho-chi-minh', 'hybrid', true, 80,
        ${sql.json([{ name: "TypeScript", slug: "typescript", years: 5 }])}
      )
      ON CONFLICT (user_id) DO UPDATE SET
        headline = EXCLUDED.headline,
        open_to_work = true,
        profile_completeness_score = 80
    `;

    // Context B: HR (recruiter@techviet.vn) searches Talent Pool
    const hrContext = await browser.newContext();
    const hrPage = await hrContext.newPage();
    await signInWithEmail(hrPage, {
      email: "recruiter@techviet.vn",
      password: SEED_DEFAULT_PASSWORD,
      nextPath: `/workspace/techviet-labs/talent?q=${encodeURIComponent(candHeadline)}`,
    });
    await hrPage.waitForURL(/\/workspace\/techviet-labs\/talent/);

    const candidateCard = hrPage.getByTestId(`anonymized-candidate-card-${candUser!.id}`);
    await expect(candidateCard).toBeVisible();

    // Assert zero PII leaked in anonymized Talent Pool page
    const poolBodyText = (await hrPage.locator("main").textContent()) ?? "";
    expect(poolBodyText).not.toContain(candEmail);
    expect(poolBodyText).not.toContain(candPhone);
    expect(poolBodyText).not.toContain(candName);

    // Send Opt-in Invite
    await candidateCard.getByRole("button", { name: "Gửi lời mời ứng tuyển" }).click();
    const inviteDialog = hrPage.getByRole("dialog");
    await expect(inviteDialog).toBeVisible();
    await inviteDialog
      .locator("#talent-invite-message")
      .fill("TechViet Labs rất ấn tượng với kinh nghiệm kiến trúc hệ thống của bạn.");
    await inviteDialog.getByRole("button", { name: "Gửi lời mời" }).click();

    await expect(candidateCard.getByText("Đang chờ ứng viên phản hồi")).toBeVisible();

    // Candidate blocks domain techviet.vn on /candidate/settings/privacy
    await candPage.goto("/candidate/settings/privacy");
    await candPage.locator("#privacy-domain-input").fill("techviet.vn");
    await candPage.getByRole("button", { name: "Chặn tên miền" }).click();

    await expect(
      candPage.getByRole("status").filter({ hasText: /techviet\.vn/ })
    ).toBeVisible();
    await expect(
      candPage.getByRole("status").filter({ hasText: /tự động hủy 1 lời mời/ })
    ).toBeVisible();

    // Verify invite transitioned to cancelled_by_block in DB & UI
    const [inviteRow] = await sql<{ status: string }[]>`
      SELECT status FROM talent_invites WHERE candidate_user_id = ${candUser!.id}
    `;
    expect(inviteRow?.status).toBe("cancelled_by_block");

    await candPage.goto("/candidate/invites");
    await expect(candPage.getByText("Đã hủy do chặn")).toBeVisible();

    // HR reloads Talent Pool search -> candidate disappeared!
    await hrPage.goto(`/workspace/techviet-labs/talent?q=${encodeURIComponent(candHeadline)}`);
    await expect(hrPage.getByTestId(`anonymized-candidate-card-${candUser!.id}`)).toHaveCount(0);

    await candContext.close();
    await hrContext.close();
  });

  test("Flow 4: Opt-In Talent Invite happy path — contact hidden while pending, revealed ONLY after Candidate accepts with Vault CV", async ({
    browser,
  }) => {
    const candEmail = uniqueEmail("accept-cand");
    const candName = "Lê Đồng Ý OptIn";
    const candPhone = "0912345678";
    const candHeadline = `E2E OptIn Engineer ${RUN_ID}`;
    const password = `AcceptPass!${RUN_ID}99`;

    // Context A: Fresh candidate signs up, uploads CV, and enables open_to_work
    const candContext = await browser.newContext();
    const candPage = await candContext.newPage();
    await signUpCandidate(candPage, { name: candName, email: candEmail, password });

    const cvPdf = await generateCandidateProfilePdf({
      fullName: candName,
      email: candEmail,
      phone: candPhone,
      headline: candHeadline,
      summary: "Kỹ sư Go & PostgreSQL sẵn sàng nhận lời mời Opt-In.",
      skills: ["Go", "PostgreSQL"],
    });
    await uploadCvViaApi(candPage, {
      filename: "le-optin-cv.pdf",
      label: "CV Go Backend Opt-In",
      buffer: cvPdf,
      setAsDefault: true,
    });

    const [candUser] = await sql<{ id: string }[]>`
      UPDATE users SET phone = ${candPhone} WHERE email = ${candEmail} RETURNING id
    `;
    expect(candUser?.id).toBeTruthy();

    await sql`
      INSERT INTO candidate_profiles (
        user_id, headline, level, years_of_experience, bio,
        expected_salary_vnd_gross, preferred_city_slug, preferred_working_form,
        open_to_work, profile_completeness_score, skills_json
      )
      VALUES (
        ${candUser!.id}, ${candHeadline}, 'middle', 4,
        'Kỹ sư Backend Go & PostgreSQL.',
        42000000, 'ho-chi-minh', 'remote', true, 85,
        ${sql.json([{ name: "Go", slug: "go", years: 4 }])}
      )
      ON CONFLICT (user_id) DO UPDATE SET
        headline = EXCLUDED.headline,
        open_to_work = true,
        profile_completeness_score = 85
    `;

    // Context B: HR signs in & sends invite
    const hrContext = await browser.newContext();
    const hrPage = await hrContext.newPage();
    await signInWithEmail(hrPage, {
      email: "recruiter@techviet.vn",
      password: SEED_DEFAULT_PASSWORD,
      nextPath: `/workspace/techviet-labs/talent?q=${encodeURIComponent(candHeadline)}`,
    });
    await hrPage.waitForURL(/\/workspace\/techviet-labs\/talent/);

    const candidateCard = hrPage.getByTestId(`anonymized-candidate-card-${candUser!.id}`);
    await expect(candidateCard).toBeVisible();
    await candidateCard.getByRole("button", { name: "Gửi lời mời ứng tuyển" }).click();

    const inviteDialog = hrPage.getByRole("dialog");
    await expect(inviteDialog).toBeVisible();
    await inviteDialog
      .locator("#talent-invite-message")
      .fill("Mời bạn trao đổi cơ hội Backend Engineer tại TechViet Labs.");
    await inviteDialog.getByRole("button", { name: "Gửi lời mời" }).click();
    await expect(candidateCard.getByText("Đang chờ ứng viên phản hồi")).toBeVisible();

    // Verify contact is HIDDEN in Sent Invites tab while pending
    await hrPage.goto("/workspace/techviet-labs/talent?tab=sent");
    const pendingRow = hrPage.locator("tr", { hasText: candHeadline }).first();
    await expect(pendingRow).toBeVisible();
    await expect(pendingRow.getByText("Ẩn cho tới khi ứng viên đồng ý")).toBeVisible();
    const pendingRowText = (await pendingRow.textContent()) ?? "";
    expect(pendingRowText).not.toContain(candEmail);
    expect(pendingRowText).not.toContain(candPhone);
    expect(pendingRowText).not.toContain(candName);

    // Candidate accepts invite with Vault CV + mandatory PDPL consent on /candidate/invites
    await candPage.goto("/candidate/invites");
    await expect(candPage.getByRole("link", { name: "TechViet Labs" }).first()).toBeVisible();
    await candPage.getByRole("button", { name: "Đồng ý & Chọn CV" }).first().click();

    const acceptDialog = candPage.getByRole("dialog");
    await expect(acceptDialog).toBeVisible();
    await acceptDialog.getByLabel(/Tôi đồng ý chia sẻ họ tên, email, số điện thoại/).check();
    await acceptDialog.getByRole("button", { name: "Xác nhận đồng ý & Nộp CV" }).click();

    await expect(
      candPage.getByRole("status").filter({ hasText: /Đã chấp nhận lời mời từ TechViet Labs/ })
    ).toBeVisible();

    // Verify application created with source = 'talent_invite' on /candidate/applications & DB
    const [appRow] = await sql<{ id: string; source: string }[]>`
      SELECT id, source FROM applications WHERE candidate_user_id = ${candUser!.id}
    `;
    expect(appRow?.source).toBe("talent_invite");

    await candPage.goto("/candidate/applications");
    await expect(candPage.getByText("1 đơn ứng tuyển")).toBeVisible();
    await expect(candPage.getByText("TechViet Labs")).toBeVisible();
    await candPage.getByRole("link", { name: "Xem tiến trình" }).first().click();
    await candPage.waitForURL(new RegExp(`/candidate/applications/${appRow!.id}$`));
    await expect(candPage.getByText("Từ lời mời Talent Pool")).toBeVisible();

    // HR reloads Sent Invites tab -> contact (name/email/phone) is NOW revealed!
    await hrPage.goto("/workspace/techviet-labs/talent?tab=sent");
    const acceptedRow = hrPage.locator("tr", { hasText: candHeadline }).first();
    await expect(acceptedRow).toBeVisible();
    await expect(acceptedRow.getByText("Đã đồng ý")).toBeVisible();
    await expect(acceptedRow.getByText(candName)).toBeVisible();
    await expect(acceptedRow.getByText(candEmail)).toBeVisible();
    await expect(acceptedRow.getByText(candPhone)).toBeVisible();

    await candContext.close();
    await hrContext.close();
  });

  test("Flow 5: Saved Jobs, Company Follow, Guest Job Alert, Daily Cron & Unsubscribe redirect", async ({
    browser,
  }) => {
    const candEmail = uniqueEmail("engage");
    const guestAlertEmail = `guest-alert-${RUN_ID}@example.com`;
    createdGuestAlertEmails.push(guestAlertEmail);
    const password = `EngagePass!${RUN_ID}99`;

    // 5a. Authenticated candidate saves job & follows company
    const candContext = await browser.newContext();
    const candPage = await candContext.newPage();
    await signUpCandidate(candPage, {
      name: "Đặng Minh Thư",
      email: candEmail,
      password,
    });

    await candPage.goto("/jobs/techviet-senior-fullstack-nextjs-typescript");
    const sidebar = candPage.getByRole("complementary");
    await sidebar.getByRole("button", { name: "Lưu tin" }).click();
    await expect(sidebar.getByRole("button", { name: "Đã lưu" })).toBeVisible();

    await candPage.goto("/candidate/saved");
    await expect(
      candPage.getByText("Senior Fullstack Engineer (Next.js / TypeScript)")
    ).toBeVisible();

    await candPage.goto("/companies/techviet-labs");
    await candPage.getByRole("button", { name: "Theo dõi công ty" }).click();
    await expect(candPage.getByRole("button", { name: "Đang theo dõi" })).toBeVisible();

    await candPage.goto("/candidate/following");
    await expect(candPage.getByText("TechViet Labs")).toBeVisible();

    await candContext.close();

    // 5b. Unauthenticated Guest submits Job Alert on /search -> double opt-in required
    const guestContext = await browser.newContext();
    const guestPage = await guestContext.newPage();

    await guestPage.goto("/search?q=TypeScript");
    await guestPage.getByLabel(/Email nhận thông báo/).fill(guestAlertEmail);
    await guestPage.getByRole("button", { name: "Đăng ký nhận tin" }).click();
    await expect(
      guestPage
        .getByRole("status")
        .filter({ hasText: /Đã gửi email xác nhận/ })
    ).toBeVisible();

    // Verify guest alert row starts inactive (pending double opt-in), set known confirm & unsub tokens
    const rawConfirmToken = `e2e-m3-confirm-token-${RUN_ID}`;
    const confirmTokenHash = crypto.createHash("sha256").update(rawConfirmToken).digest("hex");
    const rawUnsubToken = `e2e-m3-unsub-token-${RUN_ID}`;
    const tokenHash = crypto.createHash("sha256").update(rawUnsubToken).digest("hex");

    const [alertRow] = await sql<{ id: string; is_active: boolean }[]>`
      UPDATE job_alerts
      SET unsubscribe_token_hash = ${tokenHash}
      WHERE email = ${guestAlertEmail}
      RETURNING id, is_active
    `;
    expect(alertRow?.id).toBeTruthy();
    expect(alertRow?.is_active).toBe(false);

    const confirmIdentifier = `job_alert_confirm:${alertRow!.id}`;
    const [verificationRow] = await sql<{ id: string }[]>`
      UPDATE verifications
      SET value = ${confirmTokenHash}
      WHERE identifier = ${confirmIdentifier}
      RETURNING id
    `;
    expect(verificationRow?.id).toBeTruthy();

    // Confirm double opt-in via GET /api/job-alerts/confirm?token=...
    await guestPage.goto(`/api/job-alerts/confirm?token=${encodeURIComponent(rawConfirmToken)}`);
    await expect(guestPage.getByText("Đã kích hoạt")).toBeVisible();

    const [confirmedRow] = await sql<{ is_active: boolean }[]>`
      SELECT is_active FROM job_alerts WHERE id = ${alertRow!.id}
    `;
    expect(confirmedRow?.is_active).toBe(true);

    // 5c. Invoke /api/cron/daily if CRON_SECRET is configured in the environment
    if (process.env.CRON_SECRET) {
      const cronRes = await guestPage.request.get("/api/cron/daily", {
        headers: {
          Authorization: `Bearer ${process.env.CRON_SECRET}`,
        },
      });
      expect(cronRes.status()).toBe(200);
      const cronJson = (await cronRes.json()) as { ok: boolean; jobAlerts?: { checkedCount: number } };
      expect(cronJson.ok).toBe(true);
      expect(cronJson.jobAlerts?.checkedCount).toBeGreaterThanOrEqual(1);
    }

    // 5d. Visit /api/alerts/unsubscribe?token=... -> redirects to /alerts/unsubscribed?status=ok
    await guestPage.goto(`/api/alerts/unsubscribe?token=${encodeURIComponent(rawUnsubToken)}`);
    await guestPage.waitForURL(/\/alerts\/unsubscribed\?status=ok/);
    await expect(
      guestPage.getByRole("heading", { name: "Đã hủy đăng ký Job Alert" })
    ).toBeVisible();

    const [deactivated] = await sql<{ is_active: boolean }[]>`
      SELECT is_active FROM job_alerts WHERE id = ${alertRow!.id}
    `;
    expect(deactivated?.is_active).toBe(false);

    await guestContext.close();
  });
});
