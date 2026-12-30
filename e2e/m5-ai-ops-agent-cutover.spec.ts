import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import * as OTPAuth from "otpauth";
import postgres from "postgres";
import {
  SEED_DEFAULT_PASSWORD,
  SEED_ORG_IDS,
  SEED_USER_IDS,
} from "../src/db/seed/users-orgs.seed";
import { generateCandidateProfilePdf } from "../src/lib/pdf-generator";

const RUN_ID = crypto.randomBytes(4).toString("hex");
const DATABASE_URL =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5432/vn_itjobs_v2";
const LOCAL_STORAGE_ROOT = path.resolve(
  process.env.LOCAL_CV_STORAGE_DIR ?? path.join(process.cwd(), "storage", "private", "cv")
);

const sql = postgres(DATABASE_URL, { prepare: false, max: 2 });

const createdJobIds: string[] = [];
const createdApplicationIds: string[] = [];
const createdStorageKeys: string[] = [];
const createdUserIds: string[] = [];
const createdUserEmails: string[] = [];
const createdOrgIds: string[] = [];
const createdSkillIds: string[] = [];
const createdReportIds: string[] = [];
const createdConsentLogIds: string[] = [];

type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;
const cachedStorageStates = new Map<string, StorageState>();

interface SeededTestJob {
  id: string;
  title: string;
  slug: string;
  appliedStageId: string;
  rejectedStageId: string;
}

let aiTestJob!: SeededTestJob;
let aiAppMinhId = "";
let targetMergeSkillId = "";
let targetMergeSkillName = "";
let quotaTestOrgId = "";
let quotaTestOrgName = "";

interface TrustMetricsSnapshot {
  organization_id: string;
  total_apps_90d: number;
  responded_apps_14d_90d: number;
  response_rate_90d: string | null;
  median_response_hours_90d: string | null;
  sample_qualified: boolean;
  computed_at: Date;
}
let savedSeedTrustMetrics: TrustMetricsSnapshot[] = [];

const DEFAULT_STAGES = [
  { name: "Ứng tuyển", stageType: "applied", sortOrder: 0, isSystemLocked: true },
  { name: "Sàng lọc CV", stageType: "screening", sortOrder: 1, isSystemLocked: false },
  { name: "Phỏng vấn kỹ thuật", stageType: "interview", sortOrder: 2, isSystemLocked: false },
  { name: "Đề nghị (Offer)", stageType: "offer", sortOrder: 3, isSystemLocked: false },
  { name: "Đã tuyển", stageType: "hired", sortOrder: 4, isSystemLocked: true },
  { name: "Từ chối", stageType: "rejected", sortOrder: 5, isSystemLocked: true },
  { name: "Ứng viên rút đơn", stageType: "withdrawn", sortOrder: 6, isSystemLocked: true },
] as const;

async function resolveCronSecret(): Promise<string> {
  if (process.env.CRON_SECRET && process.env.CRON_SECRET.trim().length > 0) {
    return process.env.CRON_SECRET.trim();
  }
  for (const envFile of [".env.local", ".env"]) {
    try {
      const content = await fs.readFile(path.join(process.cwd(), envFile), "utf8");
      const match = content.match(/^CRON_SECRET=(.*)$/m);
      if (match?.[1]) {
        const cleaned = match[1].trim().replace(/^["']|["']$/g, "");
        if (cleaned.length > 0) {
          return cleaned;
        }
      }
    } catch {
      // ignore missing file
    }
  }
  throw new Error("CRON_SECRET is not configured in process.env or .env.local");
}

function uniqueEmail(prefix: string): string {
  const email = `e2e-m5-${prefix}-${RUN_ID}@example.com`;
  createdUserEmails.push(email);
  return email;
}

async function createJobWithStagesAndSkills(params: {
  title: string;
  slug: string;
  assignTechLead: boolean;
}): Promise<SeededTestJob> {
  const jobId = crypto.randomUUID();
  const now = new Date();
  const deadlineAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);

  await sql`
    INSERT INTO jobs (
      id, organization_id, created_by_user_id, title, slug, level, working_form,
      city_slug, address, salary_currency, salary_type, salary_min, salary_max,
      salary_min_vnd_gross_equiv, salary_max_vnd_gross_equiv, benefits,
      description_html, headcount, hired_count, status, published_at,
      first_published_at, deadline_at
    )
    VALUES (
      ${jobId}, ${SEED_ORG_IDS.techvietLabs}, ${SEED_USER_IDS.hrLead},
      ${params.title}, ${params.slug}, 'senior', 'hybrid',
      'ho-chi-minh', 'Quận 1, TP. Hồ Chí Minh', 'VND', 'gross',
      45000000, 65000000, 45000000, 65000000,
      ARRAY['Lương tháng 13', 'MacBook Pro'],
      '<p>Thiết kế và tối ưu hệ thống web quy mô lớn bằng TypeScript, Next.js và PostgreSQL.</p>',
      2, 0, 'published', ${now}, ${now}, ${deadlineAt}
    )
  `;
  createdJobIds.push(jobId);

  let appliedStageId = "";
  let rejectedStageId = "";
  for (const stage of DEFAULT_STAGES) {
    const stageId = crypto.randomUUID();
    await sql`
      INSERT INTO job_pipeline_stages (id, job_id, name, stage_type, sort_order, is_system_locked)
      VALUES (${stageId}, ${jobId}, ${stage.name}, ${stage.stageType}, ${stage.sortOrder}, ${stage.isSystemLocked})
    `;
    if (stage.stageType === "applied") appliedStageId = stageId;
    if (stage.stageType === "rejected") rejectedStageId = stageId;
  }

  // Attach canonical seeded skills (TypeScript, PostgreSQL as must_have; Next.js as nice_to_have)
  const seededSkills = await sql<{ id: string; canonical_slug: string }[]>`
    SELECT id, canonical_slug
    FROM skills
    WHERE canonical_slug IN ('typescript', 'postgresql', 'nextjs')
  `;
  for (const skill of seededSkills) {
    const reqType = skill.canonical_slug === "nextjs" ? "nice_to_have" : "must_have";
    await sql`
      INSERT INTO job_skills (job_id, skill_id, requirement_type)
      VALUES (${jobId}, ${skill.id}, ${reqType})
      ON CONFLICT DO NOTHING
    `;
  }

  await sql`
    INSERT INTO job_collaborators (job_id, user_id, role)
    VALUES (${jobId}, ${SEED_USER_IDS.recruiter}, 'lead_recruiter')
    ON CONFLICT DO NOTHING
  `;

  if (params.assignTechLead) {
    await sql`
      INSERT INTO job_collaborators (job_id, user_id, role)
      VALUES (${jobId}, ${SEED_USER_IDS.techLead}, 'hiring_manager')
      ON CONFLICT DO NOTHING
    `;
  }

  return {
    id: jobId,
    title: params.title,
    slug: params.slug,
    appliedStageId,
    rejectedStageId,
  };
}

async function createRealCvSnapshotFile(params: {
  filename: string;
  fullName: string;
  email: string;
  headline: string;
}): Promise<{ storageKey: string; sha256: string; filename: string; fullPath: string }> {
  const pdfBuffer = await generateCandidateProfilePdf({
    fullName: params.fullName,
    email: params.email,
    headline: params.headline,
    summary: "5 năm kinh nghiệm TypeScript, Next.js, PostgreSQL, Redis tối ưu hệ thống thanh toán.",
    skills: ["TypeScript", "Next.js", "PostgreSQL", "Redis"],
  });

  const storageKey = `e2e-m5/${RUN_ID}/${crypto.randomUUID()}-${params.filename}`;
  const fullPath = path.resolve(LOCAL_STORAGE_ROOT, storageKey);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, pdfBuffer);
  createdStorageKeys.push(storageKey);

  const sha256 = crypto.createHash("sha256").update(pdfBuffer).digest("hex");
  return { storageKey, sha256, filename: params.filename, fullPath };
}

async function signUpCandidate(
  page: Page,
  params: { name: string; email: string; password: string }
): Promise<void> {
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
): Promise<void> {
  const targetUrl = params.nextPath
    ? `/auth/sign-in?next=${encodeURIComponent(params.nextPath)}`
    : "/auth/sign-in";
  await page.goto(targetUrl);
  await expect(page.getByRole("heading", { name: "Đăng nhập VN.ITJobs" })).toBeVisible();

  await page.getByLabel("Email", { exact: true }).fill(params.email);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(params.password);
  await page.getByRole("button", { name: "Đăng nhập" }).click();

  const rateLimitAlert = page
    .getByRole("alert")
    .filter({ hasText: /Too many requests|thao tác quá nhanh|quá nhiều yêu cầu/i });
  if (await rateLimitAlert.isVisible({ timeout: 1_500 }).catch(() => false)) {
    await page.waitForTimeout(10_500);
    await page.getByRole("button", { name: "Đăng nhập" }).click();
  }
}

async function signInAndCacheState(browser: Browser, email: string): Promise<StorageState> {
  const existing = cachedStorageStates.get(email);
  if (existing) {
    return existing;
  }

  const context = await browser.newContext();
  const page = await context.newPage();

  await signInWithEmail(page, { email, password: SEED_DEFAULT_PASSWORD });
  await page.waitForURL((url) => !url.pathname.startsWith("/auth/sign-in"), { timeout: 15_000 });

  const state = await context.storageState();
  cachedStorageStates.set(email, state);
  await context.close();
  return state;
}

async function newAuthenticatedContext(
  browser: Browser,
  email: string
): Promise<{ context: BrowserContext; page: Page }> {
  const storageState = await signInAndCacheState(browser, email);
  const context = await browser.newContext({ storageState });
  const page = await context.newPage();
  return { context, page };
}

test.describe.serial(
  "VN.ITJobs v2 — Milestone 5 AI Suite, /salary 2026, Admin Ops, PDPL Purge & Agent Readiness v2 E2E",
  () => {
    test.beforeAll(async () => {
      // Snapshot seeded trust metrics so POST /api/cron/daily in Flow 4 never mutates seeded state
      savedSeedTrustMetrics = await sql<TrustMetricsSnapshot[]>`
        SELECT
          organization_id,
          total_apps_90d,
          responded_apps_14d_90d,
          response_rate_90d,
          median_response_hours_90d,
          sample_qualified,
          computed_at
        FROM company_trust_metrics
        WHERE organization_id = ANY(${[SEED_ORG_IDS.techvietLabs, SEED_ORG_IDS.saigonCloud]})
      `;

      // Seed isolated job + application with extracted CV text for Flow 2 AI Screening & 5Q Kit
      aiTestJob = await createJobWithStagesAndSkills({
        title: `E2E M5 AI Screening Platform (${RUN_ID})`,
        slug: `e2e-m5-ai-screening-${RUN_ID}`,
        assignTechLead: true,
      });

      const cvSnapshot = await createRealCvSnapshotFile({
        filename: `minh-m5-${RUN_ID}.pdf`,
        fullName: "Nguyễn Đức Minh",
        email: "dev.minh@example.com",
        headline: "Senior Fullstack Engineer",
      });

      aiAppMinhId = crypto.randomUUID();
      const extractedCvText = [
        "Nguyễn Đức Minh — Senior Fullstack Engineer (5 năm kinh nghiệm).",
        "Email: dev.minh@example.com | SĐT: 0901000005 | CCCD: 079095001234",
        "Kỹ năng chính: TypeScript, Next.js, PostgreSQL, Redis, Docker, AWS.",
        "Dự án VietPay Tech (2023-2026): Tối ưu truy vấn PostgreSQL giảm 65% p95 latency cho cổng thanh toán chịu tải 3.000 RPS.",
        "Dự án VN Tax 2026 Calculator: Thư viện mã nguồn mở tính lương Gross-Net theo Luật Thuế TNCN 2026.",
      ].join("\n");

      await sql`
        INSERT INTO applications (
          id, job_id, organization_id, candidate_user_id, source, lifecycle_state,
          current_stage_id, cv_snapshot_storage_key, cv_snapshot_filename,
          cv_snapshot_sha256, cv_extracted_text_snapshot, cv_version_no,
          cover_letter, knockout_failed, cv_retention_consent
        )
        VALUES (
          ${aiAppMinhId}, ${aiTestJob.id}, ${SEED_ORG_IDS.techvietLabs}, ${SEED_USER_IDS.devMinh},
          'direct_apply', 'active', ${aiTestJob.appliedStageId},
          ${cvSnapshot.storageKey}, ${cvSnapshot.filename}, ${cvSnapshot.sha256},
          ${extractedCvText}, 1,
          ${`Mong muốn trao đổi sâu về kiến trúc TypeScript/PostgreSQL (${RUN_ID}).`},
          false, true
        )
      `;
      createdApplicationIds.push(aiAppMinhId);

      // Grant PDPL ai_cv_processing consent for dev.minh so ATS AI screening & cache are permitted
      const aiConsentId = crypto.randomUUID();
      await sql`
        INSERT INTO data_consent_logs (
          id, user_id, consent_type, target_entity_id, policy_version, granted
        )
        VALUES (
          ${aiConsentId}, ${SEED_USER_IDS.devMinh}, 'ai_cv_processing', ${aiAppMinhId}, '2026.1', true
        )
      `;
      createdConsentLogIds.push(aiConsentId);

      // Seed isolated target skill & isolated verified org for Flow 3 Admin Ops
      targetMergeSkillId = crypto.randomUUID();
      targetMergeSkillName = `E2E TargetSkill ${RUN_ID}`;
      await sql`
        INSERT INTO skills (id, name, canonical_slug, category, aliases, is_featured_seo, jobs_count_cached)
        VALUES (
          ${targetMergeSkillId}, ${targetMergeSkillName}, ${`e2e-target-skill-${RUN_ID}`},
          'framework', ARRAY['e2e-initial-alias'], false, 0
        )
      `;
      createdSkillIds.push(targetMergeSkillId);

      quotaTestOrgId = crypto.randomUUID();
      quotaTestOrgName = `E2E M5 Quota Corp ${RUN_ID}`;
      await sql`
        INSERT INTO organizations (
          id, name, slug, city_slug, verification_status,
          free_active_job_limit, free_monthly_publish_cap, daily_talent_invite_cap
        )
        VALUES (
          ${quotaTestOrgId}, ${quotaTestOrgName}, ${`e2e-m5-quota-corp-${RUN_ID}`},
          'ho-chi-minh', 'verified', 5, 10, 10
        )
      `;
      createdOrgIds.push(quotaTestOrgId);
    });

    test.afterAll(async () => {
      try {
        if (createdConsentLogIds.length > 0) {
          await sql`
            DELETE FROM data_consent_logs
            WHERE id = ANY(${createdConsentLogIds})
          `;
        }

        if (createdApplicationIds.length > 0) {
          await sql`
            DELETE FROM ai_analysis_cache
            WHERE application_id = ANY(${createdApplicationIds})
          `;
          await sql`
            DELETE FROM application_events
            WHERE application_id = ANY(${createdApplicationIds})
          `;
          await sql`
            DELETE FROM applications
            WHERE id = ANY(${createdApplicationIds})
          `;
        }

        if (createdJobIds.length > 0) {
          await sql`
            DELETE FROM audit_logs
            WHERE target_id = ANY(${createdJobIds})
          `;
          await sql`
            DELETE FROM job_skills
            WHERE job_id = ANY(${createdJobIds})
          `;
          await sql`
            DELETE FROM job_collaborators
            WHERE job_id = ANY(${createdJobIds})
          `;
          await sql`
            DELETE FROM job_pipeline_stages
            WHERE job_id = ANY(${createdJobIds})
          `;
          await sql`
            DELETE FROM jobs
            WHERE id = ANY(${createdJobIds})
          `;
        }

        if (createdReportIds.length > 0) {
          await sql`
            DELETE FROM audit_logs
            WHERE target_id = ANY(${createdReportIds})
          `;
          await sql`
            DELETE FROM reports_feedbacks
            WHERE id = ANY(${createdReportIds})
          `;
        }

        if (createdSkillIds.length > 0) {
          await sql`
            DELETE FROM audit_logs
            WHERE target_id = ANY(${createdSkillIds})
          `;
          await sql`
            DELETE FROM skills
            WHERE id = ANY(${createdSkillIds})
          `;
        }
        // Clean any leftover duplicate skills created via UI if test aborted mid-flow
        const dupSlugPattern = `e2e-dupskill-${RUN_ID}%`;
        await sql`DELETE FROM skills WHERE canonical_slug LIKE ${dupSlugPattern}`;

        if (createdOrgIds.length > 0) {
          await sql`
            DELETE FROM company_trust_metrics
            WHERE organization_id = ANY(${createdOrgIds})
          `;
          await sql`
            DELETE FROM audit_logs
            WHERE organization_id = ANY(${createdOrgIds})
               OR target_id = ANY(${createdOrgIds})
          `;
          await sql`
            DELETE FROM organizations
            WHERE id = ANY(${createdOrgIds})
          `;
        }

        // Restore seeded company_trust_metrics mutated by POST /api/cron/daily
        for (const snap of savedSeedTrustMetrics) {
          await sql`
            INSERT INTO company_trust_metrics (
              organization_id, total_apps_90d, responded_apps_14d_90d,
              response_rate_90d, median_response_hours_90d, sample_qualified, computed_at
            )
            VALUES (
              ${snap.organization_id}, ${snap.total_apps_90d}, ${snap.responded_apps_14d_90d},
              ${snap.response_rate_90d}, ${snap.median_response_hours_90d},
              ${snap.sample_qualified}, ${snap.computed_at}
            )
            ON CONFLICT (organization_id) DO UPDATE SET
              total_apps_90d = EXCLUDED.total_apps_90d,
              responded_apps_14d_90d = EXCLUDED.responded_apps_14d_90d,
              response_rate_90d = EXCLUDED.response_rate_90d,
              median_response_hours_90d = EXCLUDED.median_response_hours_90d,
              sample_qualified = EXCLUDED.sample_qualified,
              computed_at = EXCLUDED.computed_at
          `;
        }

        if (createdUserEmails.length > 0) {
          const emailUsers = await sql<{ id: string }[]>`
            SELECT id FROM users WHERE email = ANY(${createdUserEmails})
          `;
          for (const row of emailUsers) {
            if (!createdUserIds.includes(row.id)) {
              createdUserIds.push(row.id);
            }
          }
        }

        if (createdUserIds.length > 0) {
          await sql`
            DELETE FROM audit_logs
            WHERE actor_user_id = ANY(${createdUserIds})
               OR target_id = ANY(${createdUserIds})
          `;
          await sql`
            DELETE FROM data_consent_logs
            WHERE user_id = ANY(${createdUserIds})
          `;
          await sql`
            DELETE FROM users
            WHERE id = ANY(${createdUserIds})
          `;
        }

        for (const key of createdStorageKeys) {
          const resolved = path.resolve(LOCAL_STORAGE_ROOT, key);
          if (resolved.startsWith(LOCAL_STORAGE_ROOT)) {
            await fs.rm(resolved, { force: true }).catch(() => undefined);
          }
        }
        const runDir = path.resolve(LOCAL_STORAGE_ROOT, "e2e-m5", RUN_ID);
        if (runDir.startsWith(LOCAL_STORAGE_ROOT)) {
          await fs.rm(runDir, { recursive: true, force: true }).catch(() => undefined);
        }
      } finally {
        await sql.end();
      }
    });

    test("Flow 1: Domain-Locked Copilot Drawer & Interactive /salary 2026 (Decree 161/2026 + 5-Bracket PIT + Gross<->Net)", async ({
      page,
    }) => {
      // 1a. Open Copilot Drawer via Ctrl+K on public landing page
      await page.goto("/", { waitUntil: "networkidle" });
      await expect(page.locator("header").getByRole("button", { name: /Trợ lý AI/i })).toBeVisible();
      await page.keyboard.press("Control+k");

      const drawerTitle = page.getByRole("heading", { name: "Trợ lý nghề nghiệp AI" });
      await expect(drawerTitle).toBeVisible();

      const copilotInput = page.locator("#copilot-drawer-input");
      const sendButton = page.getByRole("button", { name: "Gửi câu hỏi" });

      // 1b. Off-topic query ("chỉ cách nấu phở bò") -> immediate Layer 1 refusal + 2 quick-action links
      await copilotInput.fill("chỉ cách nấu phở bò");
      await sendButton.click();

      const refusalBox = page.getByTestId("copilot-domain-refusal");
      await expect(refusalBox).toBeVisible();
      await expect(refusalBox.getByText("Câu hỏi nằm ngoài phạm vi hỗ trợ")).toBeVisible();
      await expect(refusalBox.locator('a[href="/search"]')).toBeVisible();
      await expect(refusalBox.locator('a[href="/salary"]')).toBeVisible();

      // 1c. IT job query -> returns live active job card from Postgres via activeJobWhere
      await copilotInput.fill("Tìm việc làm TypeScript hoặc Next.js tại TP.HCM");
      await sendButton.click();

      const jobCardLink = page.locator('[role="dialog"] a[href^="/jobs/"]').first();
      await expect(jobCardLink).toBeVisible({ timeout: 25_000 });

      await page.keyboard.press("Escape");
      await expect(drawerTitle).toBeHidden();

      // 1d. Visit /salary -> verify Gross <-> Net toggle, Decree 161/2026 switch (46.8M vs 50.6M cap) & 5-bracket PIT table
      const salaryRes = await page.goto("/salary");
      expect(salaryRes?.status()).toBe(200);
      await expect(
        page.getByRole("heading", { name: "Tính lương Gross ↔ Net IT 2026" })
      ).toBeVisible();

      // Select 70tr preset (> both 46.8M and 50.6M caps) so Decree 161/2026 difference is crystal clear
      await page.getByRole("button", { name: "70tr", exact: true }).click();
      await expect(page.locator("#salary-amount-input")).toHaveValue("70.000.000");

      // Default H2 (Từ 01/07/2026 — Decree 161/2026): 50.6M cap
      const siHiCapEl = page.getByTestId("active-sihi-cap");
      await expect(siHiCapEl).toContainText("50.600.000");
      const h2InsuranceText = (await page.getByTestId("total-insurance-output").textContent()) ?? "";
      const h2NetText = (await page.getByTestId("primary-salary-output").textContent()) ?? "";

      // Switch to H1 (01/01 – 30/06/2026): 46.8M cap
      await page.getByRole("button", { name: /01\/01 – 30\/06\/2026/ }).click();
      await expect(siHiCapEl).toContainText("46.800.000");
      const h1InsuranceText = (await page.getByTestId("total-insurance-output").textContent()) ?? "";
      const h1NetText = (await page.getByTestId("primary-salary-output").textContent()) ?? "";

      expect(h1InsuranceText).not.toBe(h2InsuranceText);
      expect(h1NetText).not.toBe(h2NetText);

      // Switch back to Từ 01/07/2026 (Decree 161/2026)
      await page.getByRole("button", { name: /Từ 01\/07\/2026/ }).click();
      await expect(siHiCapEl).toContainText("50.600.000");

      // Verify 5-bracket progressive PIT table (Law 109/2025/QH15: 5%, 10%, 20%, 30%, 35%)
      await expect(
        page.getByText("Chi tiết biểu thuế lũy tiến 5 bậc (2026)")
      ).toBeVisible();
      for (const bracketLabel of ["Bậc 1:", "Bậc 2:", "Bậc 3:", "Bậc 4:", "Bậc 5:"]) {
        await expect(page.getByText(bracketLabel, { exact: true })).toBeVisible();
      }
      for (const rateLabel of ["5%", "10%", "20%", "30%", "35%"]) {
        await expect(page.getByRole("cell", { name: rateLabel, exact: true }).first()).toBeVisible();
      }

      // Toggle Net -> Gross mode and confirm Gross > Net (input 70tr Net -> Gross > 70tr)
      const netToGrossBtn = page.getByRole("button", { name: "Net → Gross" });
      await netToGrossBtn.click();
      await expect(netToGrossBtn).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByTestId("breakdown-net")).toContainText("70.000.000");

      const grossDigits = ((await page.getByTestId("breakdown-gross").textContent()) ?? "").replace(
        /[^\d]/g,
        ""
      );
      expect(Number.parseInt(grossDigits, 10)).toBeGreaterThan(70_000_000);
    });

    test("Flow 2: AI JD Assistant + Quality Linter & 3-Pane ATS AI Screening Summary + 5Q Interview Kit (HR + Assigned HM)", async ({
      browser,
    }) => {
      // 2a. HR Lead opens /workspace/techviet-labs/jobs/new -> runs Linter & AI JD Assistant
      const { context: hrContext, page: hrPage } = await newAuthenticatedContext(
        browser,
        "hr-lead@techviet.vn"
      );

      await hrPage.goto("/workspace/techviet-labs/jobs/new");
      const jdPanel = hrPage.getByTestId("ai-jd-assistant-panel");
      await expect(jdPanel).toBeVisible();

      // Trigger deterministic Quality Linter warnings (Intern + negotiable salary + short description demanding 4 years)
      await hrPage.locator("#job-title").fill("Intern Backend Developer");
      await hrPage.locator("#job-level").selectOption("intern");
      await hrPage.getByLabel(/Thỏa thuận/).check();
      await hrPage
        .locator("#job-description")
        .fill("<p>Yêu cầu tối thiểu 4 năm kinh nghiệm, lương thỏa thuận.</p>");

      await jdPanel.getByRole("button", { name: "Kiểm tra chất lượng JD (Linter)" }).click();

      const lintResult = jdPanel.getByTestId("ai-jd-lint-result");
      await expect(lintResult).toBeVisible({ timeout: 20_000 });
      await expect(lintResult.getByTestId("jd-lint-score")).toBeVisible();
      await expect(lintResult.getByTestId("jd-lint-grade")).toBeVisible();
      await expect(lintResult.getByText(/Cảnh báo cải thiện JD/)).toBeVisible();

      // Run AI JD Assistant from 3-5 bullets -> verify skill suggestions & Apply to Form
      await hrPage.locator("#job-title").fill("Senior Backend Engineer (Go / PostgreSQL)");
      await hrPage.locator("#job-level").selectOption("senior");
      await hrPage.locator("#ai-jd-bullets").fill(
        [
          "- Thiết kế microservices chịu tải cao bằng Go và PostgreSQL",
          "- Tối ưu hiệu năng truy vấn, caching Redis và vận hành trên Kubernetes",
          "- Review code, mentoring thành viên junior và phối hợp chặt chẽ cùng Product",
          "- Làm việc Hybrid tại TP.HCM, lương 45-65 triệu Gross, thưởng tháng 13",
        ].join("\n")
      );

      await jdPanel.getByRole("button", { name: "Sinh JD từ gạch đầu dòng" }).click();

      const generatedPreview = jdPanel.getByTestId("ai-jd-generated-preview");
      await expect(generatedPreview).toBeVisible({ timeout: 25_000 });
      await expect(generatedPreview.getByText("Kỹ năng bắt buộc gợi ý")).toBeVisible();

      await generatedPreview.getByRole("button", { name: "Áp dụng vào biểu mẫu tin" }).click();
      await expect(
        jdPanel
          .getByRole("status")
          .filter({ hasText: "Đã áp dụng nội dung JD và kỹ năng gợi ý vào biểu mẫu." })
      ).toBeVisible();

      // 2b. HR Lead opens 3-Pane ATS -> generates 30s Screening Summary & exact 5Q Interview Kit
      await hrPage.goto(
        `/workspace/techviet-labs/applicants?jobId=${aiTestJob.id}&appId=${aiAppMinhId}`
      );
      const screeningCard = hrPage.getByTestId("ats-ai-screening-card");
      await expect(screeningCard).toBeVisible();
      await expect(screeningCard.getByText("Đã che PII")).toBeVisible();

      await screeningCard.getByRole("button", { name: "Tạo tóm tắt 30 giây" }).click();
      const summaryResult = screeningCard.getByTestId("ai-screening-summary-result");
      await expect(summaryResult).toBeVisible({ timeout: 25_000 });
      await expect(summaryResult.getByText("Tóm tắt sàng lọc 30 giây")).toBeVisible();

      // Confirm zero raw PII leaked into rendered AI summary
      const summaryText = (await summaryResult.textContent()) ?? "";
      expect(summaryText).not.toContain("dev.minh@example.com");
      expect(summaryText).not.toContain("0901000005");
      expect(summaryText).not.toContain("079095001234");

      await screeningCard
        .getByRole("button", { name: "Tạo 5 câu hỏi phỏng vấn kỹ thuật" })
        .click();
      const kitResult = screeningCard.getByTestId("ai-interview-kit-result");
      await expect(kitResult).toBeVisible({ timeout: 25_000 });
      for (let i = 1; i <= 5; i += 1) {
        await expect(kitResult.getByTestId(`interview-kit-question-${i}`)).toBeVisible();
      }
      await expect(kitResult.getByTestId("interview-kit-question-6")).toHaveCount(0);

      await hrContext.close();

      // 2c. Assigned Hiring Manager (techlead@techviet.vn) views cached Screening Summary + 5Q Kit
      // (or generates on-demand in CI deterministic-fallback mode, where anti-poison-cache skips DB caching)
      const cachedAiRows = await sql<{ analysis_type: string }[]>`
        SELECT analysis_type
        FROM ai_analysis_cache
        WHERE application_id = ${aiAppMinhId}
      `;
      const hasCachedScreeningAndKit =
        cachedAiRows.some((row) => row.analysis_type === "screening_summary") &&
        cachedAiRows.some((row) => row.analysis_type === "interview_kit");

      const { context: tlContext, page: tlPage } = await newAuthenticatedContext(
        browser,
        "techlead@techviet.vn"
      );

      await tlPage.goto(
        `/workspace/techviet-labs/applicants?jobId=${aiTestJob.id}&appId=${aiAppMinhId}`
      );
      const tlScreeningCard = tlPage.getByTestId("ats-ai-screening-card");
      await expect(tlScreeningCard).toBeVisible();

      if (hasCachedScreeningAndKit) {
        await expect(tlScreeningCard.getByTestId("ai-screening-summary-result")).toBeVisible({
          timeout: 15_000,
        });
        await expect(tlScreeningCard.getByTestId("ai-interview-kit-result")).toBeVisible({
          timeout: 15_000,
        });
        await expect(tlScreeningCard.getByText("Đã lưu cache")).toBeVisible();
      } else {
        await tlScreeningCard.getByRole("button", { name: "Tạo tóm tắt 30 giây" }).click();
        await expect(tlScreeningCard.getByTestId("ai-screening-summary-result")).toBeVisible({
          timeout: 25_000,
        });
        await tlScreeningCard
          .getByRole("button", { name: "Tạo 5 câu hỏi phỏng vấn kỹ thuật" })
          .click();
        await expect(tlScreeningCard.getByTestId("ai-interview-kit-result")).toBeVisible({
          timeout: 25_000,
        });
      }

      for (let i = 1; i <= 5; i += 1) {
        await expect(
          tlScreeningCard.getByTestId(`interview-kit-question-${i}`)
        ).toBeVisible();
      }

      await tlContext.close();
    });

    test("Flow 3: Admin Ops — Atomic Skill Merge, Org Quota Override, Public /contact -> /admin/reports & /admin/audit-logs", async ({
      browser,
    }) => {
      const adminEmail = uniqueEmail("admin");
      const adminPassword = `AdminM5!${RUN_ID}99`;
      const adminName = "Lê Quản Trị M5";
      const dupSkillName = `E2E DupSkill ${RUN_ID}`;
      const dupSkillAlias = `e2e-dup-alias-${RUN_ID}`;
      const quotaReason = `Nới quota đối tác kiểm thử M5 (${RUN_ID})`;
      const feedbackTitle = `Góp ý E2E M5 (${RUN_ID})`;
      const feedbackBody = `Nội dung phản hồi kiểm thử tự động Milestone 5 (${RUN_ID}) gửi tới hàng đợi Admin.`;
      const resolutionNote = `Đã xác minh và ghi nhận xử lý E2E M5 (${RUN_ID}).`;

      // 3a. Guest submits public /contact feedback form
      const guestContext = await browser.newContext();
      const guestPage = await guestContext.newPage();
      await guestPage.goto("/contact");
      await expect(guestPage.getByRole("heading", { name: "Liên hệ & Góp ý" })).toBeVisible();

      await guestPage.locator("#contact-type").selectOption("feature_feedback");
      await guestPage.locator("#contact-title").fill(feedbackTitle);
      await guestPage.locator("#contact-description").fill(feedbackBody);
      await guestPage.locator("#contact-email").fill(`guest-m5-${RUN_ID}@example.com`);
      await guestPage.getByRole("button", { name: "Gửi phản hồi" }).click();

      const contactSuccess = guestPage.getByRole("status").filter({ hasText: /Mã tiếp nhận:/ });
      await expect(contactSuccess).toBeVisible();
      const receiptCodeEl = contactSuccess.getByTestId("contact-receipt-code");
      await expect(receiptCodeEl).toBeVisible();
      const submittedReportId = (await receiptCodeEl.getAttribute("title"))?.trim() ?? "";
      expect(submittedReportId).toMatch(/^[0-9a-f-]{36}$/i);
      createdReportIds.push(submittedReportId);
      await guestContext.close();

      // 3b. Provision isolated 2FA Admin user & sign in via /auth/2fa
      const adminContext = await browser.newContext();
      const adminPage = await adminContext.newPage();
      await signUpCandidate(adminPage, {
        name: adminName,
        email: adminEmail,
        password: adminPassword,
      });

      await adminPage.goto("/candidate/settings/security");
      await adminPage.getByLabel("Xác nhận mật khẩu hiện tại").fill(adminPassword);
      await adminPage.getByRole("button", { name: "Bắt đầu thiết lập 2FA" }).click();

      await adminPage.locator("details:has([data-testid='totp-uri']) > summary").click();
      const totpUriEl = adminPage.getByTestId("totp-uri");
      await expect(totpUriEl).toBeVisible();
      const parsedTotp = OTPAuth.URI.parse(((await totpUriEl.textContent()) ?? "").trim());

      await adminPage
        .getByLabel("Bước 2: Nhập mã 6 chữ số từ ứng dụng")
        .fill(parsedTotp.generate());
      await adminPage.getByRole("button", { name: "Xác nhận và kích hoạt 2FA" }).click();
      await expect(adminPage.getByText("Đang bật 2FA")).toBeVisible();

      // Destructive skill merge requires platform_role = 'superadmin' (v2.14-B RBAC hardening)
      const [promoted] = await sql<{ id: string }[]>`
        UPDATE users
        SET platform_role = 'superadmin'
        WHERE email = ${adminEmail}
        RETURNING id
      `;
      expect(promoted?.id).toBeTruthy();
      createdUserIds.push(promoted!.id);

      await adminPage.goto("/candidate");
      await adminPage.getByRole("button", { name: "Đăng xuất" }).click();
      await adminPage.waitForURL(/\/auth\/sign-in/);

      await signInWithEmail(adminPage, {
        email: adminEmail,
        password: adminPassword,
        nextPath: "/admin/skills",
      });
      await adminPage.waitForURL(/\/auth\/2fa/);
      await adminPage.getByLabel("Mã xác thực 6 chữ số (TOTP)").fill(parsedTotp.generate());
      await adminPage.getByRole("button", { name: "Xác nhận mã 2FA" }).click();
      await adminPage.waitForURL(/\/admin\/skills/);

      // Dismiss LoginWelcomeSplash if shown after 2FA sign-in (waitFor actually honors timeout, unlike isVisible)
      const welcomeSplash = adminPage.getByTestId("login-welcome-splash");
      if (
        await welcomeSplash
          .waitFor({ state: "visible", timeout: 4_000 })
          .then(() => true)
          .catch(() => false)
      ) {
        await adminPage.keyboard.press("Escape");
        await expect(welcomeSplash).toBeHidden();
      }

      // 3c. Create temporary duplicate skill on /admin/skills & atomically merge into targetMergeSkill
      await adminPage.getByRole("button", { name: "Thêm kỹ năng mới" }).click();
      const createDialog = adminPage.getByRole("dialog");
      await expect(createDialog).toBeVisible();
      await createDialog.locator("#skill-name-input").fill(dupSkillName);
      await createDialog.locator("#skill-aliases-input").fill(dupSkillAlias);
      await createDialog.getByRole("button", { name: "Thêm kỹ năng mới" }).click();

      await expect(
        adminPage.getByRole("status").filter({ hasText: `Đã thêm kỹ năng "${dupSkillName}"` }).first()
      ).toBeVisible();

      const [dupSkillRow] = await sql<{ id: string }[]>`
        SELECT id FROM skills WHERE name = ${dupSkillName}
      `;
      expect(dupSkillRow?.id).toBeTruthy();

      // Reload to ensure freshly created skill appears in the Merge dialog select options
      await adminPage.reload();
      await adminPage.getByRole("button", { name: "Gộp kỹ năng" }).click();
      const mergeDialog = adminPage.getByRole("dialog");
      await expect(mergeDialog).toBeVisible();

      await mergeDialog.locator("#merge-source-select").selectOption(dupSkillRow!.id);
      await mergeDialog.locator("#merge-target-select").selectOption(targetMergeSkillId);
      await mergeDialog.getByRole("button", { name: "Xác nhận gộp kỹ năng" }).click();

      await expect(
        adminPage
          .getByRole("status")
          .filter({ hasText: `Đã gộp thành công vào "${targetMergeSkillName}"` })
          .first()
      ).toBeVisible();

      // Verify DB state after atomic merge: source deleted, aliases absorbed into target
      const remainingSource = await sql<{ id: string }[]>`
        SELECT id FROM skills WHERE id = ${dupSkillRow!.id}
      `;
      expect(remainingSource).toHaveLength(0);

      const [mergedTarget] = await sql<{ aliases: string[] }[]>`
        SELECT aliases FROM skills WHERE id = ${targetMergeSkillId}
      `;
      expect(mergedTarget?.aliases).toEqual(
        expect.arrayContaining([dupSkillName, dupSkillAlias])
      );

      // 3d. Update org quota in /admin/organizations?status=verified via Side Drawer
      await adminPage.goto("/admin/organizations?status=verified");
      const orgRow = adminPage.locator("[data-queue-row]", { hasText: quotaTestOrgName }).first();
      await expect(orgRow).toBeVisible();

      await orgRow.getByRole("button", { name: /Chi tiết|Xem & xử lý/ }).click();
      const orgDrawer = adminPage.getByRole("dialog");
      await expect(orgDrawer).toBeVisible();

      await orgDrawer.getByRole("button", { name: "Điều chỉnh hạn mức" }).click();
      await orgDrawer.locator(`#quota-active-${quotaTestOrgId}`).fill("12");
      await orgDrawer.locator(`#quota-monthly-${quotaTestOrgId}`).fill("25");
      await orgDrawer.locator(`#quota-invites-${quotaTestOrgId}`).fill("30");
      await orgDrawer.locator(`#quota-reason-${quotaTestOrgId}`).fill(quotaReason);
      await orgDrawer.getByRole("button", { name: "Lưu hạn mức" }).click();

      await expect(
        orgDrawer
          .getByRole("status")
          .filter({ hasText: "Đã cập nhật hạn mức doanh nghiệp và ghi nhật ký kiểm toán." })
      ).toBeVisible();
      await expect(orgDrawer.getByText("Tin đang mở: 12")).toBeVisible();
      await expect(orgDrawer.getByText("Đăng trong 30 ngày: 25")).toBeVisible();
      await expect(orgDrawer.getByText("Lời mời ứng viên/ngày: 30")).toBeVisible();

      // 3e. Resolve submitted public feedback in /admin/reports?status=open via Side Drawer
      await adminPage.goto("/admin/reports?status=open");
      const reportRow = adminPage.locator("[data-queue-row]", { hasText: feedbackBody }).first();
      await expect(reportRow).toBeVisible();

      await reportRow.getByRole("button", { name: "Xử lý" }).click();
      const reportDrawer = adminPage.getByRole("dialog");
      await expect(reportDrawer).toBeVisible();

      await reportDrawer.locator(`#report-status-${submittedReportId}`).selectOption("resolved");
      await reportDrawer.locator(`#report-note-${submittedReportId}`).fill(resolutionNote);
      await reportDrawer.getByRole("button", { name: "Cập nhật trạng thái" }).click();

      await expect(
        reportDrawer
          .getByRole("status")
          .filter({ hasText: 'Đã cập nhật trạng thái thành "Đã xử lý".' })
      ).toBeVisible();

      // 3f. Verify all 3 admin actions appear in /admin/audit-logs
      await adminPage.goto("/admin/audit-logs");
      await expect(
        adminPage.getByRole("heading", { name: "Tra cứu Nhật ký kiểm toán" })
      ).toBeVisible();

      for (const expected of [
        { action: "skill.merged", label: "Gộp kỹ năng" },
        { action: "organization.quota_updated", label: "Điều chỉnh hạn mức doanh nghiệp" },
        { action: "report.status_updated", label: "Cập nhật trạng thái báo cáo" },
      ]) {
        await adminPage.locator("#audit-filter-action").fill(expected.action);
        await adminPage.getByRole("button", { name: "Lọc nhật ký" }).click();
        await adminPage.waitForURL(new RegExp(`action=${encodeURIComponent(expected.action)}`));
        await expect(adminPage.locator("table")).toContainText(expected.label);
        await expect(adminPage.locator("table")).toContainText(adminEmail);
      }

      await adminContext.close();
    });

    test("Flow 4: PDPL 30-Day Purge Cron, Candidate Export Data & Delete Account (Session Revoked)", async ({
      browser,
      request,
    }) => {
      const disposableEmail = uniqueEmail("pdpl-cand");
      const disposablePassword = `PdplUser!${RUN_ID}99`;
      const disposableName = "Phạm Quyền Dữ Liệu";

      const candContext = await browser.newContext();
      const candPage = await candContext.newPage();

      await signUpCandidate(candPage, {
        name: disposableName,
        email: disposableEmail,
        password: disposablePassword,
      });

      const [candUser] = await sql<{ id: string }[]>`
        SELECT id FROM users WHERE email = ${disposableEmail}
      `;
      expect(candUser?.id).toBeTruthy();
      createdUserIds.push(candUser!.id);

      // 4a. Download /api/candidate/export-data (200 JSON, Cache-Control: private, no-store, zero secrets)
      const exportRes = await candPage.request.get("/api/candidate/export-data");
      expect(exportRes.status()).toBe(200);
      expect(exportRes.headers()["content-type"]).toContain("application/json");
      const exportCache = (exportRes.headers()["cache-control"] ?? "").toLowerCase();
      expect(exportCache).toContain("private");
      expect(exportCache).toContain("no-store");
      expect(exportRes.headers()["content-disposition"]).toContain("attachment");

      const exportRaw = await exportRes.text();
      expect(exportRaw).toContain(disposableEmail);
      expect(exportRaw).toContain(disposableName);
      // Zero secrets or internal-only leaks
      expect(exportRaw).not.toContain('"password"');
      expect(exportRaw).not.toContain('"passwordHash"');
      expect(exportRaw).not.toContain('"twoFactorSecret"');
      expect(exportRaw).not.toContain('"unsubscribeTokenHash"');
      expect(exportRaw).not.toContain('"internal_only"');

      // 4b. Verify POST /api/cron/daily purges aged (>30d) rejected non-consent CV while preserving consented CV
      const agedPurgeFile = await createRealCvSnapshotFile({
        filename: `aged-purge-${RUN_ID}.pdf`,
        fullName: disposableName,
        email: disposableEmail,
        headline: "Aged Rejected No-Consent",
      });
      const agedConsentFile = await createRealCvSnapshotFile({
        filename: `aged-consent-${RUN_ID}.pdf`,
        fullName: "Vũ Thị Thùy Linh",
        email: "dev.linh@example.com",
        headline: "Aged Rejected With-Consent",
      });

      const agedClosedAt = new Date(Date.now() - 35 * 24 * 60 * 60 * 1000);
      const agedPurgeAppId = crypto.randomUUID();
      const agedConsentAppId = crypto.randomUUID();

      await sql`
        INSERT INTO applications (
          id, job_id, organization_id, candidate_user_id, source, lifecycle_state,
          current_stage_id, cv_snapshot_storage_key, cv_snapshot_filename,
          cv_snapshot_sha256, cv_extracted_text_snapshot, cv_version_no,
          knockout_failed, cv_retention_consent, closed_at
        )
        VALUES
          (
            ${agedPurgeAppId}, ${aiTestJob.id}, ${SEED_ORG_IDS.techvietLabs}, ${candUser!.id},
            'direct_apply', 'rejected', ${aiTestJob.rejectedStageId},
            ${agedPurgeFile.storageKey}, ${agedPurgeFile.filename}, ${agedPurgeFile.sha256},
            'CV text to be purged under PDPL Art 25', 1,
            false, false, ${agedClosedAt}
          ),
          (
            ${agedConsentAppId}, ${aiTestJob.id}, ${SEED_ORG_IDS.techvietLabs}, ${SEED_USER_IDS.devLinh},
            'direct_apply', 'rejected', ${aiTestJob.rejectedStageId},
            ${agedConsentFile.storageKey}, ${agedConsentFile.filename}, ${agedConsentFile.sha256},
            'CV text preserved due to explicit retention consent', 1,
            false, true, ${agedClosedAt}
          )
      `;
      createdApplicationIds.push(agedPurgeAppId, agedConsentAppId);

      // Unauthorized cron call must return 401
      const unauthCronRes = await request.post("/api/cron/daily");
      expect(unauthCronRes.status()).toBe(401);

      const cronSecret = await resolveCronSecret();
      const cronRes = await request.post("/api/cron/daily", {
        headers: {
          Authorization: `Bearer ${cronSecret}`,
        },
      });
      expect(cronRes.status()).toBe(200);
      const cronBody = (await cronRes.json()) as {
        ok: boolean;
        pdplPurge: {
          purgedApplicationIds: string[];
          storageDeletedCount: number;
        };
      };
      expect(cronBody.ok).toBe(true);
      expect(cronBody.pdplPurge.purgedApplicationIds).toContain(agedPurgeAppId);
      expect(cronBody.pdplPurge.purgedApplicationIds).not.toContain(agedConsentAppId);

      // Verify Postgres & physical disk state
      const [purgedRow] = await sql<{
        cv_purged_at: Date | null;
        cv_snapshot_storage_key: string | null;
        cv_extracted_text_snapshot: string | null;
        closed_at: Date | null;
      }[]>`
        SELECT cv_purged_at, cv_snapshot_storage_key, cv_extracted_text_snapshot, closed_at
        FROM applications
        WHERE id = ${agedPurgeAppId}
      `;
      expect(purgedRow?.cv_purged_at).not.toBeNull();
      expect(purgedRow?.cv_snapshot_storage_key).toBeNull();
      expect(purgedRow?.cv_extracted_text_snapshot).toBeNull();
      expect(purgedRow?.closed_at).not.toBeNull();

      await expect(fs.access(agedPurgeFile.fullPath)).rejects.toThrow();

      const [preservedRow] = await sql<{
        cv_purged_at: Date | null;
        cv_snapshot_storage_key: string | null;
      }[]>`
        SELECT cv_purged_at, cv_snapshot_storage_key
        FROM applications
        WHERE id = ${agedConsentAppId}
      `;
      expect(preservedRow?.cv_purged_at).toBeNull();
      expect(preservedRow?.cv_snapshot_storage_key).toBe(agedConsentFile.storageKey);
      await expect(fs.access(agedConsentFile.fullPath)).resolves.toBeUndefined();

      // 4c. Delete Account ("XOA TAI KHOAN") via UI on /candidate/settings/privacy -> session revoked
      await candPage.goto("/candidate/settings/privacy");
      await expect(
        candPage.getByRole("heading", { name: "Quyền dữ liệu cá nhân (Luật 91/2025/QH15)" })
      ).toBeVisible();

      await candPage.getByRole("button", { name: "Yêu cầu xóa tài khoản" }).click();
      const deleteDialog = candPage.getByRole("dialog");
      await expect(deleteDialog).toBeVisible();

      const confirmDeleteBtn = deleteDialog.getByRole("button", { name: "Xóa tài khoản vĩnh viễn" });
      await expect(confirmDeleteBtn).toBeDisabled();

      await deleteDialog.locator("#pdpl-delete-confirm-input").fill("XOA TAI KHOAN");
      await expect(confirmDeleteBtn).toBeEnabled();
      await confirmDeleteBtn.click();

      await candPage.waitForURL((url) => url.pathname === "/", { timeout: 15_000 });

      // Session must be immediately revoked -> /candidate redirects to /auth/sign-in
      await candPage.goto("/candidate");
      await candPage.waitForURL(/\/auth\/sign-in/, { timeout: 15_000 });

      const [deletedUserRow] = await sql<{ deleted_at: Date | null; email: string }[]>`
        SELECT deleted_at, email FROM users WHERE id = ${candUser!.id}
      `;
      expect(deletedUserRow?.deleted_at).not.toBeNull();
      expect(deletedUserRow?.email).toBe(`deleted-${candUser!.id}@deleted.vnitjobs.me`);

      const remainingSessions = await sql<{ id: string }[]>`
        SELECT id FROM sessions WHERE user_id = ${candUser!.id}
      `;
      expect(remainingSessions).toHaveLength(0);

      await candContext.close();
    });

    test("Flow 5: Agent Readiness v2, Static Pages, Explicit Canonicals (PM-001), RFC 8288 Link, MCP & PWA Assets", async ({
      page,
      request,
    }) => {
      // 5a. Static public pages + explicit route-level canonicals (PM-001) + RFC 8288 Link header + zero vn-itjobs.com
      const publicPages: ReadonlyArray<{ path: string; expectedCanonical: string }> = [
        { path: "/about", expectedCanonical: "https://vnitjobs.me/about" },
        { path: "/contact", expectedCanonical: "https://vnitjobs.me/contact" },
        { path: "/privacy", expectedCanonical: "https://vnitjobs.me/privacy" },
        { path: "/docs", expectedCanonical: "https://vnitjobs.me/docs" },
        { path: "/salary", expectedCanonical: "https://vnitjobs.me/salary" },
      ];

      for (const target of publicPages) {
        const res = await page.goto(target.path);
        expect(res?.status()).toBe(200);

        const linkHeader = res?.headers()["link"] ?? "";
        expect(linkHeader).toContain("</.well-known/api-catalog>");
        expect(linkHeader).toContain('rel="api-catalog"');
        expect(linkHeader).toContain("</openapi.json>");
        expect(linkHeader).toContain("</.well-known/mcp/server-card.json>");
        expect(linkHeader).toContain("</.well-known/agent-skills/index.json>");

        const canonicalHref = await page.locator('link[rel="canonical"]').getAttribute("href");
        expect(canonicalHref).toBe(target.expectedCanonical);

        const htmlContent = await page.content();
        expect(htmlContent).not.toContain("vn-itjobs.com");
      }

      // 5b. Permanent redirect /feedback -> /contact (Next.js permanent: true -> 301/308)
      const feedbackRedirect = await request.get("/feedback", { maxRedirects: 0 });
      expect([301, 308]).toContain(feedbackRedirect.status());
      expect(feedbackRedirect.headers()["location"]).toMatch(/\/contact$/);

      // 5c. /llms.txt & /openapi.json (200 + zero vn-itjobs.com)
      const llmsRes = await request.get("/llms.txt");
      expect(llmsRes.status()).toBe(200);
      const llmsBody = await llmsRes.text();
      expect(llmsBody).toContain("vnitjobs.me");
      expect(llmsBody).not.toContain("vn-itjobs.com");

      const openApiRes = await request.get("/openapi.json");
      expect(openApiRes.status()).toBe(200);
      const openApiText = await openApiRes.text();
      expect(openApiText).not.toContain("vn-itjobs.com");
      const openApiJson = JSON.parse(openApiText) as { openapi: string; info: { version: string } };
      expect(openApiJson.openapi).toBe("3.1.0");
      expect(openApiJson.info.version).toBe("2.0.0");

      // 5d. /.well-known/api-catalog & /.well-known/ai-catalog.json
      const apiCatalogRes = await request.get("/.well-known/api-catalog");
      expect(apiCatalogRes.status()).toBe(200);
      expect(apiCatalogRes.headers()["content-type"]).toContain("application/linkset+json");
      const apiCatalogJson = (await apiCatalogRes.json()) as { linkset: unknown[] };
      expect(Array.isArray(apiCatalogJson.linkset)).toBe(true);
      expect(apiCatalogJson.linkset.length).toBeGreaterThanOrEqual(3);

      const aiCatalogRes = await request.get("/.well-known/ai-catalog.json");
      expect(aiCatalogRes.status()).toBe(200);
      const aiCatalogText = await aiCatalogRes.text();
      expect(aiCatalogText).not.toContain("vn-itjobs.com");
      const aiCatalogJson = JSON.parse(aiCatalogText) as { domain: string; version: string };
      expect(aiCatalogJson.domain).toBe("vnitjobs.me");
      expect(aiCatalogJson.version).toBe("2.0.0");

      // 5e. /.well-known/agent-skills/index.json + exact SHA-256 verification of each SKILL.md
      const skillsIndexRes = await request.get("/.well-known/agent-skills/index.json");
      expect(skillsIndexRes.status()).toBe(200);
      const skillsIndex = (await skillsIndexRes.json()) as {
        skills: Array<{ name: string; digest: string; url: string }>;
      };
      expect(skillsIndex.skills.length).toBeGreaterThanOrEqual(2);

      for (const skill of skillsIndex.skills) {
        const skillRes = await request.get(`/.well-known/agent-skills/${skill.name}/SKILL.md`);
        expect(skillRes.status()).toBe(200);
        const skillBytes = await skillRes.body();
        const computedDigest = `sha256:${crypto.createHash("sha256").update(skillBytes).digest("hex")}`;
        expect(computedDigest).toBe(skill.digest);
        expect(skillBytes.toString("utf8")).not.toContain("vn-itjobs.com");
      }

      // 5f. /.well-known/search (Markdown default + JSON content negotiation)
      const searchMdRes = await request.get("/.well-known/search?q=TypeScript");
      expect(searchMdRes.status()).toBe(200);
      expect(searchMdRes.headers()["content-type"]).toContain("text/markdown");

      const searchJsonRes = await request.get("/.well-known/search?q=TypeScript", {
        headers: { Accept: "application/json" },
      });
      expect(searchJsonRes.status()).toBe(200);
      expect(searchJsonRes.headers()["content-type"]).toContain("application/json");
      const searchPayload = (await searchJsonRes.json()) as { total: number; items: unknown[] };
      expect(Array.isArray(searchPayload.items)).toBe(true);
      expect(searchPayload.total).toBeGreaterThanOrEqual(1);

      // 5g. /.well-known/mcp/server-card.json & POST /mcp (initialize + tools/list + tools/call)
      const serverCardRes = await request.get("/.well-known/mcp/server-card.json");
      expect(serverCardRes.status()).toBe(200);
      const serverCardJson = (await serverCardRes.json()) as {
        serverInfo: { name: string; version: string };
        tools: unknown[];
      };
      expect(serverCardJson.serverInfo.name).toBe("vn-itjobs-mcp");
      expect(serverCardJson.serverInfo.version).toBe("2.0.0");
      expect(serverCardJson.tools.length).toBe(6);

      const mcpInitRes = await request.post("/mcp", {
        data: {
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-03-26",
            clientInfo: { name: "playwright-e2e", version: "1.0.0" },
          },
        },
      });
      expect(mcpInitRes.status()).toBe(200);
      const mcpInitJson = (await mcpInitRes.json()) as {
        result: { protocolVersion: string; serverInfo: { name: string } };
      };
      expect(mcpInitJson.result.protocolVersion).toBe("2025-03-26");
      expect(mcpInitJson.result.serverInfo.name).toBe("vn-itjobs-mcp");

      const mcpListRes = await request.post("/mcp", {
        data: { jsonrpc: "2.0", id: 2, method: "tools/list" },
      });
      expect(mcpListRes.status()).toBe(200);
      const mcpListJson = (await mcpListRes.json()) as {
        result: { tools: Array<{ name: string }> };
      };
      const toolNames = mcpListJson.result.tools.map((tool) => tool.name);
      expect(toolNames).toEqual(
        expect.arrayContaining([
          "search_jobs",
          "get_job_details",
          "list_companies",
          "get_company_details",
          "calculate_salary_2026",
          "get_platform_info",
        ])
      );

      const mcpCallRes = await request.post("/mcp", {
        data: {
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: {
            name: "calculate_salary_2026",
            arguments: {
              amount: 50_000_000,
              direction: "gross_to_net",
              dependents: 0,
              region: 1,
              effectiveDate: "2026-07-01",
            },
          },
        },
      });
      expect(mcpCallRes.status()).toBe(200);
      const mcpCallJson = (await mcpCallRes.json()) as {
        result: { isError?: boolean; content: Array<{ text: string }> };
      };
      expect(mcpCallJson.result.isError).not.toBe(true);
      expect(mcpCallJson.result.content[0]?.text).toContain("50600000");

      // 5h. /manifest.webmanifest & /icons/icon-192.png (200 image/png)
      const manifestRes = await request.get("/manifest.webmanifest");
      expect(manifestRes.status()).toBe(200);
      const manifestText = await manifestRes.text();
      expect(manifestText).not.toContain("vn-itjobs.com");
      const manifestJson = JSON.parse(manifestText) as {
        icons: Array<{ src: string }>;
      };
      expect(manifestJson.icons.some((icon) => icon.src === "/icons/icon-192.png")).toBe(true);

      const iconRes = await request.get("/icons/icon-192.png");
      expect(iconRes.status()).toBe(200);
      expect(iconRes.headers()["content-type"]).toContain("image/png");
    });
  }
);
