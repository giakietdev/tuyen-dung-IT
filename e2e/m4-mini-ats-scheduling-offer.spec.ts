import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import postgres from "postgres";
import { SEED_JOB_IDS } from "../src/db/seed/jobs.seed";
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
const createdSlotIds: string[] = [];
const createdStorageKeys: string[] = [];

type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;
const cachedStorageStates = new Map<string, StorageState>();

interface SeededTestJob {
  id: string;
  title: string;
  slug: string;
  appliedStageId: string;
  screeningStageId: string;
}

let assignedJob!: SeededTestJob;
let headcountOneJob!: SeededTestJob;
let appMinhId = "";
let appLinhId = "";
let hcAppMinhId = "";
let hcAppLinhId = "";

const DEFAULT_STAGES = [
  { name: "Ứng tuyển", stageType: "applied", sortOrder: 0, isSystemLocked: true },
  { name: "Sàng lọc CV", stageType: "screening", sortOrder: 1, isSystemLocked: false },
  { name: "Phỏng vấn kỹ thuật", stageType: "interview", sortOrder: 2, isSystemLocked: false },
  { name: "Đề nghị (Offer)", stageType: "offer", sortOrder: 3, isSystemLocked: false },
  { name: "Đã tuyển", stageType: "hired", sortOrder: 4, isSystemLocked: true },
  { name: "Từ chối", stageType: "rejected", sortOrder: 5, isSystemLocked: true },
  { name: "Ứng viên rút đơn", stageType: "withdrawn", sortOrder: 6, isSystemLocked: true },
] as const;

function getFutureVietnamDateParts(daysAhead: number): {
  dateStr: string;
  datePattern: RegExp;
} {
  const target = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(target);
  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return {
    dateStr: `${year}-${month}-${day}`,
    datePattern: new RegExp(`${day}[-/]${month}`),
  };
}

async function createJobWithPipelineStages(params: {
  title: string;
  slug: string;
  headcount: number;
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
      '<p>Vị trí kiểm thử E2E Milestone 4 Mini-ATS.</p>',
      ${params.headcount}, 0, 'published', ${now}, ${now}, ${deadlineAt}
    )
  `;
  createdJobIds.push(jobId);

  let appliedStageId = "";
  let screeningStageId = "";
  for (const stage of DEFAULT_STAGES) {
    const stageId = crypto.randomUUID();
    await sql`
      INSERT INTO job_pipeline_stages (id, job_id, name, stage_type, sort_order, is_system_locked)
      VALUES (${stageId}, ${jobId}, ${stage.name}, ${stage.stageType}, ${stage.sortOrder}, ${stage.isSystemLocked})
    `;
    if (stage.stageType === "applied") appliedStageId = stageId;
    if (stage.stageType === "screening") screeningStageId = stageId;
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
    screeningStageId,
  };
}

async function createRealCvSnapshotFile(params: {
  filename: string;
  fullName: string;
  email: string;
  headline: string;
}): Promise<{ storageKey: string; sha256: string; filename: string }> {
  const pdfBuffer = await generateCandidateProfilePdf({
    fullName: params.fullName,
    email: params.email,
    headline: params.headline,
    summary: "Kinh nghiệm phát triển hệ thống web TypeScript, Next.js, Go và PostgreSQL.",
    skills: ["TypeScript", "Next.js", "PostgreSQL", "Go"],
  });

  const storageKey = `e2e-m4/${RUN_ID}/${crypto.randomUUID()}-${params.filename}`;
  const fullPath = path.resolve(LOCAL_STORAGE_ROOT, storageKey);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, pdfBuffer);
  createdStorageKeys.push(storageKey);

  const sha256 = crypto.createHash("sha256").update(pdfBuffer).digest("hex");
  return { storageKey, sha256, filename: params.filename };
}

async function createTestApplication(params: {
  job: SeededTestJob;
  candidateUserId: string;
  candidateName: string;
  candidateEmail: string;
  headline: string;
  coverLetter: string;
  filename: string;
}): Promise<string> {
  const appId = crypto.randomUUID();
  const snapshot = await createRealCvSnapshotFile({
    filename: params.filename,
    fullName: params.candidateName,
    email: params.candidateEmail,
    headline: params.headline,
  });

  await sql`
    INSERT INTO applications (
      id, job_id, organization_id, candidate_user_id, source, lifecycle_state,
      current_stage_id, cv_snapshot_storage_key, cv_snapshot_filename,
      cv_snapshot_sha256, cv_version_no, cover_letter, knockout_failed,
      cv_retention_consent
    )
    VALUES (
      ${appId}, ${params.job.id}, ${SEED_ORG_IDS.techvietLabs}, ${params.candidateUserId},
      'direct_apply', 'active', ${params.job.appliedStageId},
      ${snapshot.storageKey}, ${snapshot.filename}, ${snapshot.sha256},
      1, ${params.coverLetter}, false, true
    )
  `;
  createdApplicationIds.push(appId);

  await sql`
    INSERT INTO application_events (
      application_id, event_type, visibility, actor_user_id, payload_json
    )
    VALUES (
      ${appId}, 'application_submitted', 'candidate_visible', ${params.candidateUserId},
      ${sql.json({ cvLabel: params.filename })}
    )
  `;

  return appId;
}

async function signInAndCacheState(browser: Browser, email: string): Promise<StorageState> {
  const existing = cachedStorageStates.get(email);
  if (existing) {
    return existing;
  }

  const context = await browser.newContext();
  const page = await context.newPage();

  await page.goto("/auth/sign-in");
  await expect(page.getByRole("heading", { name: "Đăng nhập VN.ITJobs" })).toBeVisible();

  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(SEED_DEFAULT_PASSWORD);
  await page.getByRole("button", { name: "Đăng nhập" }).click();

  // Better Auth rate-limits /sign-in/email to 3 req/10s per IP; race navigation against the 429 alert.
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

test.describe.serial("VN.ITJobs v2 — Milestone 4 Mini-ATS, Panel Scheduling, Blind Scorecard, Chat & Timed Offer E2E", () => {
  test.beforeAll(async () => {
    assignedJob = await createJobWithPipelineStages({
      title: `E2E M4 ATS Platform (${RUN_ID})`,
      slug: `e2e-m4-ats-platform-${RUN_ID}`,
      headcount: 2,
      assignTechLead: true,
    });

    headcountOneJob = await createJobWithPipelineStages({
      title: `E2E HeadcountOne Rust ${RUN_ID}`,
      slug: `e2e-m4-hc1-rust-${RUN_ID}`,
      headcount: 1,
      assignTechLead: false,
    });

    appMinhId = await createTestApplication({
      job: assignedJob,
      candidateUserId: SEED_USER_IDS.devMinh,
      candidateName: "Nguyễn Đức Minh",
      candidateEmail: "dev.minh@example.com",
      headline: "Senior Fullstack Engineer",
      // Leading '=' tests OWASP Excel Formula Injection escaping on CSV export
      coverLetter: `=CMD|'/C calc'!A0 E2E Formula ${RUN_ID}`,
      filename: `minh-ats-${RUN_ID}.pdf`,
    });

    appLinhId = await createTestApplication({
      job: assignedJob,
      candidateUserId: SEED_USER_IDS.devLinh,
      candidateName: "Vũ Thị Thùy Linh",
      candidateEmail: "dev.linh@example.com",
      headline: "Middle Backend Engineer (Go)",
      coverLetter: `Rất mong được đồng hành cùng TechViet Labs (${RUN_ID}).`,
      filename: `linh-ats-${RUN_ID}.pdf`,
    });

    hcAppMinhId = await createTestApplication({
      job: headcountOneJob,
      candidateUserId: SEED_USER_IDS.devMinh,
      candidateName: "Nguyễn Đức Minh",
      candidateEmail: "dev.minh@example.com",
      headline: "Senior Fullstack Engineer",
      coverLetter: `Ứng tuyển vị trí headcount=1 (${RUN_ID}).`,
      filename: `minh-hc1-${RUN_ID}.pdf`,
    });

    hcAppLinhId = await createTestApplication({
      job: headcountOneJob,
      candidateUserId: SEED_USER_IDS.devLinh,
      candidateName: "Vũ Thị Thùy Linh",
      candidateEmail: "dev.linh@example.com",
      headline: "Middle Backend Engineer (Go)",
      coverLetter: `Ứng tuyển vị trí headcount=1 (${RUN_ID}).`,
      filename: `linh-hc1-${RUN_ID}.pdf`,
    });
  });

  test.afterAll(async () => {
    try {
      if (createdApplicationIds.length > 0) {
        await sql`
          DELETE FROM interview_scorecards
          WHERE application_id = ANY(${createdApplicationIds})
        `;
        await sql`
          DELETE FROM interview_slot_option_locks
          WHERE slot_option_id IN (
            SELECT id FROM interview_slot_options
            WHERE interview_round_id IN (
              SELECT id FROM interview_rounds
              WHERE application_id = ANY(${createdApplicationIds})
            )
          )
        `;
        await sql`
          DELETE FROM interview_slot_options
          WHERE interview_round_id IN (
            SELECT id FROM interview_rounds
            WHERE application_id = ANY(${createdApplicationIds})
          )
        `;
        await sql`
          DELETE FROM interview_round_interviewers
          WHERE interview_round_id IN (
            SELECT id FROM interview_rounds
            WHERE application_id = ANY(${createdApplicationIds})
          )
        `;
        await sql`
          UPDATE interviewer_availability_slots
          SET status = 'open', booked_by_round_id = NULL
          WHERE booked_by_round_id IN (
            SELECT id FROM interview_rounds
            WHERE application_id = ANY(${createdApplicationIds})
          )
        `;
        await sql`
          DELETE FROM interview_rounds
          WHERE application_id = ANY(${createdApplicationIds})
        `;
        await sql`
          DELETE FROM application_messages
          WHERE application_id = ANY(${createdApplicationIds})
        `;
        await sql`
          DELETE FROM offers
          WHERE application_id = ANY(${createdApplicationIds})
        `;
        await sql`
          DELETE FROM application_events
          WHERE application_id = ANY(${createdApplicationIds})
        `;
        await sql`
          DELETE FROM ai_analysis_cache
          WHERE application_id = ANY(${createdApplicationIds})
        `;
        await sql`
          DELETE FROM notifications
          WHERE payload_json->>'applicationId' = ANY(${createdApplicationIds})
        `;
        await sql`
          DELETE FROM applications
          WHERE id = ANY(${createdApplicationIds})
        `;
      }

      if (createdSlotIds.length > 0) {
        await sql`
          DELETE FROM interviewer_availability_slots
          WHERE id = ANY(${createdSlotIds})
        `;
      }

      if (createdJobIds.length > 0) {
        await sql`
          DELETE FROM audit_logs
          WHERE target_id = ANY(${createdJobIds})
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

      for (const key of createdStorageKeys) {
        const resolved = path.resolve(LOCAL_STORAGE_ROOT, key);
        if (resolved.startsWith(LOCAL_STORAGE_ROOT)) {
          await fs.rm(resolved, { force: true }).catch(() => undefined);
        }
      }
      const runDir = path.resolve(LOCAL_STORAGE_ROOT, "e2e-m4", RUN_ID);
      if (runDir.startsWith(LOCAL_STORAGE_ROOT)) {
        await fs.rm(runDir, { recursive: true, force: true }).catch(() => undefined);
      }
    } finally {
      await sql.end();
    }
  });

  test("Flow 1: 3-Pane Mini-ATS, Custom Pipeline, Collaborators, Tech Lead Job-Scoped Isolation & Formula-Safe CSV Export", async ({
    browser,
  }) => {
    // 1a. HR Lead (company_admin) opens 3-Pane Mini-ATS for assignedJob & appMinh
    const { context: hrContext, page: hrPage } = await newAuthenticatedContext(
      browser,
      "hr-lead@techviet.vn"
    );

    await hrPage.goto(
      `/workspace/techviet-labs/applicants?jobId=${assignedJob.id}&appId=${appMinhId}`
    );
    await expect(hrPage.getByRole("heading", { name: "Nguyễn Đức Minh" })).toBeVisible();
    await expect(hrPage.locator('iframe[title="CV PDF - Nguyễn Đức Minh"]')).toBeVisible();

    // Verify private CV endpoint streams valid PDF with private, no-store headers
    const cvRes = await hrPage.request.get(
      `/api/workspace/techviet-labs/applications/${appMinhId}/cv`
    );
    expect(cvRes.status()).toBe(200);
    expect(cvRes.headers()["content-type"]).toContain("application/pdf");
    const cvCacheControl = (cvRes.headers()["cache-control"] ?? "").toLowerCase();
    expect(cvCacheControl).toContain("private");
    expect(cvCacheControl).toContain("no-store");

    // Verify firstViewedAt & candidate-visible application_viewed timeline event recorded
    await expect
      .poll(async () => {
        const [row] = await sql<{ first_viewed_at: Date | null }[]>`
          SELECT first_viewed_at FROM applications WHERE id = ${appMinhId}
        `;
        return Boolean(row?.first_viewed_at);
      })
      .toBe(true);

    await hrPage.reload();
    await expect(hrPage.getByText("Nhà tuyển dụng đã xem hồ sơ")).toBeVisible();

    // 1b. Open Pipeline & Collaborators dialog -> add custom stage & verify collaborator list
    await hrPage.getByRole("button", { name: "Pipeline & Cộng tác viên" }).click();
    const pipelineDialog = hrPage.getByRole("dialog");
    await expect(pipelineDialog).toBeVisible();

    const customStageName = `System Design ${RUN_ID}`;
    await pipelineDialog.locator("#new-stage-name").fill(customStageName);
    await pipelineDialog.getByRole("button", { name: "Thêm vòng" }).click();
    await expect(
      pipelineDialog.getByRole("status").filter({ hasText: customStageName })
    ).toBeVisible();

    // Check Collaborators tab shows Tech Lead assigned
    await pipelineDialog.getByRole("tab", { name: /Cộng tác viên/ }).click();
    await expect(pipelineDialog.getByText("Phạm Quốc Bảo", { exact: true })).toBeVisible();
    await hrPage.keyboard.press("Escape");
    await expect(pipelineDialog).toBeHidden();

    // 1c. Move appMinh stage to Sàng lọc CV
    await hrPage.locator("#ats-stage-select").selectOption(assignedJob.screeningStageId);
    await expect(
      hrPage.getByRole("status").filter({ hasText: /Đã chuyển ứng viên sang vòng "Sàng lọc CV"/ })
    ).toBeVisible();

    // 1d. Download formula-safe CSV (200 text/csv, UTF-8 BOM, escaped leading '=')
    const csvLink = hrPage.getByRole("link", { name: "Xuất CSV" });
    await expect(csvLink).toBeVisible();
    const csvHref = await csvLink.getAttribute("href");
    expect(csvHref).toBe(`/api/workspace/techviet-labs/jobs/${assignedJob.id}/export-csv`);

    const csvRes = await hrPage.request.get(csvHref!);
    expect(csvRes.status()).toBe(200);
    expect(csvRes.headers()["content-type"]).toContain("text/csv");
    const csvText = await csvRes.text();
    expect(csvText.startsWith("\uFEFF")).toBe(true);
    expect(csvText).toContain("Nguyễn Đức Minh");
    // OWASP Excel Formula Injection guard prefixes leading '=' with "'"
    expect(csvText).toContain(`,'=CMD|'/C calc'!A0 E2E Formula ${RUN_ID},`);
    expect(csvText).not.toContain(`,=CMD|`);

    await hrContext.close();

    // 1e. Tech Lead (hiring_manager) logs in -> strictly job-scoped isolation & read-only controls
    const { context: tlContext, page: tlPage } = await newAuthenticatedContext(
      browser,
      "techlead@techviet.vn"
    );

    await tlPage.goto(
      `/workspace/techviet-labs/applicants?jobId=${assignedJob.id}&appId=${appMinhId}`
    );
    await expect(tlPage.getByRole("heading", { name: "Nguyễn Đức Minh" })).toBeVisible();

    // Job switcher MUST show assigned job and MUST NOT show unassigned seeded job (tvLeadPlatform)
    const jobOptionsText = await tlPage.locator("#ats-job-switcher option").allTextContents();
    expect(jobOptionsText.some((text) => text.includes(assignedJob.title))).toBe(true);
    expect(
      jobOptionsText.some((text) => text.includes("Tech Lead Platform (Microservices / Kubernetes)"))
    ).toBe(false);

    // Restricted write controls for hiring_manager
    await expect(tlPage.getByTestId("hm-readonly-notice")).toBeVisible();
    await expect(tlPage.locator("#ats-stage-select")).toHaveCount(0);
    await expect(tlPage.getByRole("button", { name: "Từ chối hồ sơ" })).toHaveCount(0);
    await expect(tlPage.getByRole("link", { name: "Xuất CSV" })).toHaveCount(0);
    await expect(tlPage.getByRole("button", { name: "Pipeline & Cộng tác viên" })).toHaveCount(0);

    // 403 on CSV export API
    const tlCsvRes = await tlPage.request.get(
      `/api/workspace/techviet-labs/jobs/${assignedJob.id}/export-csv`
    );
    expect(tlCsvRes.status()).toBe(403);

    // 403 on unassigned job ATS route
    await tlPage.goto(`/workspace/techviet-labs/jobs/${SEED_JOB_IDS.tvLeadPlatform}/ats`);
    await expect(
      tlPage.getByRole("heading", { name: /403 — Không có quyền truy cập ATS của tin này/ })
    ).toBeVisible();

    await tlContext.close();
  });

  test("Flow 2: Panel Self-Scheduling & Anti-Double-Booking (.ics 200 + taken_by_other)", async ({
    browser,
  }) => {
    // Pick a deterministic future Vietnam date & clear any stale test slots at that exact hour
    const dayOffset = 21 + (Number.parseInt(RUN_ID.slice(0, 2), 16) % 25);
    const { dateStr, datePattern } = getFutureVietnamDateParts(dayOffset);
    const slotStartUtc = new Date(`${dateStr}T10:00:00+07:00`);
    const slotEndUtc = new Date(`${dateStr}T11:00:00+07:00`);

    await sql`
      DELETE FROM interviewer_availability_slots
      WHERE organization_id = ${SEED_ORG_IDS.techvietLabs}
        AND status = 'open'
        AND interviewer_user_id = ANY(${[SEED_USER_IDS.techLead, SEED_USER_IDS.recruiter]})
        AND start_at < ${slotEndUtc}
        AND end_at > ${slotStartUtc}
    `;

    const openAvailabilitySlotViaUi = async (page: Page) => {
      await page.goto("/workspace/techviet-labs/availability", { waitUntil: "networkidle" });
      const dateInput = page.locator("#availability-date");
      const startInput = page.locator("#availability-start-time");
      const endInput = page.locator("#availability-end-time");

      await dateInput.fill(dateStr);
      await startInput.fill("10:00");
      await endInput.fill("11:00");
      await expect(dateInput).toHaveValue(dateStr);
      await expect(startInput).toHaveValue("10:00");
      await expect(endInput).toHaveValue("11:00");

      await page.getByRole("button", { name: "Mở khung giờ" }).click();
      await expect(
        page.getByRole("status").filter({ hasText: /Đã mở khung giờ 10:00 – 11:00/ })
      ).toBeVisible();
    };

    // 2a. Tech Lead opens 10:00-11:00 slot on /workspace/techviet-labs/availability
    const { context: tlContext, page: tlPage } = await newAuthenticatedContext(
      browser,
      "techlead@techviet.vn"
    );
    await openAvailabilitySlotViaUi(tlPage);
    await tlContext.close();

    // 2b. Recruiter opens matching 10:00-11:00 slot on /workspace/techviet-labs/availability
    const { context: recContext, page: recPage } = await newAuthenticatedContext(
      browser,
      "recruiter@techviet.vn"
    );
    await openAvailabilitySlotViaUi(recPage);
    await recContext.close();

    // Capture created slot IDs for deterministic cleanup
    const slotRows = await sql<{ id: string }[]>`
      SELECT id FROM interviewer_availability_slots
      WHERE organization_id = ${SEED_ORG_IDS.techvietLabs}
        AND start_at = ${slotStartUtc}
        AND interviewer_user_id = ANY(${[SEED_USER_IDS.techLead, SEED_USER_IDS.recruiter]})
    `;
    expect(slotRows).toHaveLength(2);
    for (const row of slotRows) {
      createdSlotIds.push(row.id);
    }

    // 2c. HR invites BOTH dev.minh & dev.linh to Panel Interview rounds sharing the exact same 2 slots
    const { context: hrContext, page: hrPage } = await newAuthenticatedContext(
      browser,
      "hr-lead@techviet.vn"
    );

    const inviteCandidateToSharedPanel = async (appId: string, roundTitle: string) => {
      await hrPage.goto(
        `/workspace/techviet-labs/applicants?jobId=${assignedJob.id}&appId=${appId}`
      );
      await hrPage.getByRole("tab", { name: "Lịch PV" }).click();
      await hrPage
        .getByRole("button", { name: "Tạo vòng phỏng vấn & gửi lời mời chọn lịch" })
        .click();

      await hrPage.locator("#round-title").fill(roundTitle);
      await hrPage.locator("#round-meeting-link").fill(`https://meet.google.com/e2e-${RUN_ID}`);

      // Select both Panel Interviewers: Phạm Quốc Bảo (Tech Lead) & Lê Hoàng Anh (Recruiter)
      const form = hrPage.locator("form").filter({ has: hrPage.locator("#round-title") });
      await form.locator("label", { hasText: "Phạm Quốc Bảo" }).first().locator("input").check();
      await form.locator("label", { hasText: "Lê Hoàng Anh" }).first().locator("input").check();

      // Check both open availability slots matching our future Vietnam date & 10:00–11:00
      const matchingSlotCheckboxes = form
        .locator("label")
        .filter({ hasText: datePattern })
        .filter({ hasText: "10:00" })
        .locator('input[type="checkbox"]');
      await expect(matchingSlotCheckboxes).toHaveCount(2);
      await matchingSlotCheckboxes.nth(0).check();
      await matchingSlotCheckboxes.nth(1).check();

      await form.getByRole("button", { name: "Thêm lựa chọn khung giờ" }).click();
      await form.getByRole("button", { name: "Gửi lời mời chọn lịch" }).click();
      await expect(
        hrPage.getByRole("status").filter({ hasText: /Đã tạo vòng phỏng vấn và gửi lời mời chọn lịch/ })
      ).toBeVisible();
    };

    await inviteCandidateToSharedPanel(appMinhId, `Panel Kỹ Thuật Minh (${RUN_ID})`);
    await inviteCandidateToSharedPanel(appLinhId, `Panel Kỹ Thuật Linh (${RUN_ID})`);
    await hrContext.close();

    // 2d. Candidate A (dev.minh) books the shared Panel slot -> downloads valid RFC 5545 .ics (200 text/calendar)
    const { context: minhContext, page: minhPage } = await newAuthenticatedContext(
      browser,
      "dev.minh@example.com"
    );
    await minhPage.goto(`/candidate/applications/${appMinhId}`);
    await expect(
      minhPage.getByRole("heading", { name: `Panel Kỹ Thuật Minh (${RUN_ID})` })
    ).toBeVisible();
    await minhPage.getByRole("button", { name: "Xác nhận khung giờ" }).click();
    await expect(
      minhPage.getByRole("status").filter({ hasText: /Đã chốt lịch phỏng vấn thành công/ })
    ).toBeVisible();

    const icsLink = minhPage.getByRole("link", { name: "Tải lịch .ics" });
    await expect(icsLink).toBeVisible();
    const icsHref = await icsLink.getAttribute("href");
    expect(icsHref).toMatch(/^\/api\/interviews\/[0-9a-f-]+\/ics$/);

    const icsRes = await minhPage.request.get(icsHref!);
    expect(icsRes.status()).toBe(200);
    expect(icsRes.headers()["content-type"]).toContain("text/calendar");
    const icsBody = await icsRes.text();
    expect(icsBody).toContain("BEGIN:VCALENDAR");
    expect(icsBody).toContain("METHOD:REQUEST");
    expect(icsBody).toContain("BEGIN:VEVENT");
    await minhContext.close();

    // 2e. Candidate B (dev.linh) opens their application -> sees shared option marked taken_by_other
    const { context: linhContext, page: linhPage } = await newAuthenticatedContext(
      browser,
      "dev.linh@example.com"
    );
    await linhPage.goto(`/candidate/applications/${appLinhId}`);
    await expect(
      linhPage.getByRole("heading", { name: `Panel Kỹ Thuật Linh (${RUN_ID})` })
    ).toBeVisible();
    const takenOption = linhPage.locator('[data-slot-status="taken_by_other"]');
    await expect(takenOption).toBeVisible();
    await expect(takenOption.getByText("Đã có ứng viên khác chọn")).toBeVisible();
    await expect(linhPage.getByRole("button", { name: "Xác nhận khung giờ" })).toHaveCount(0);
    await linhContext.close();
  });

  test("Flow 3: Anti-Anchoring Blind Scorecard (Zero Peer DOM Leakage Before Submit -> Instant Unlock After Submit)", async ({
    browser,
  }) => {
    const recruiterSecretStrength = `RecruiterBlindSecret-${RUN_ID}`;
    const techLeadStrength = `TechLeadArchitecture-${RUN_ID}`;

    // 3a. Recruiter (panel interviewer on appMinh's scheduled round) submits their scorecard
    const { context: recContext, page: recPage } = await newAuthenticatedContext(
      browser,
      "recruiter@techviet.vn"
    );
    await recPage.goto(
      `/workspace/techviet-labs/applicants?jobId=${assignedJob.id}&appId=${appMinhId}`
    );
    await recPage.getByRole("tab", { name: "Scorecard" }).click();
    await expect(recPage.getByTestId("blind-scorecard-lock-banner")).toBeVisible();

    await recPage.getByRole("button", { name: "Chuyên môn kỹ thuật (Technical) 5 điểm" }).click();
    await recPage.getByRole("button", { name: "Giải quyết vấn đề (Problem Solving) 4 điểm" }).click();
    await recPage.getByRole("button", { name: "Giao tiếp & Trình bày (Communication) 5 điểm" }).click();
    await recPage.getByRole("button", { name: "Phù hợp văn hóa (Culture Fit) 4 điểm" }).click();
    await recPage.locator("#scorecard-recommendation").selectOption("strong_hire");
    await recPage.locator("#scorecard-strengths").fill(recruiterSecretStrength);
    await recPage.getByRole("button", { name: "Nộp Scorecard" }).click();

    await expect(recPage.getByTestId("scorecard-unlocked-averages")).toBeVisible();
    await expect(recPage.getByText("Đã nộp 1/2 đánh giá")).toBeVisible();
    await recContext.close();

    // 3b. Tech Lead opens Scorecard tab -> MUST see Blind Lock banner with ZERO peer scores in DOM
    const { context: tlContext, page: tlPage } = await newAuthenticatedContext(
      browser,
      "techlead@techviet.vn"
    );
    await tlPage.goto(
      `/workspace/techviet-labs/applicants?jobId=${assignedJob.id}&appId=${appMinhId}`
    );
    await tlPage.getByRole("tab", { name: "Scorecard" }).click();

    await expect(tlPage.getByTestId("blind-scorecard-lock-banner")).toBeVisible();
    await expect(tlPage.getByTestId("scorecard-unlocked-averages")).toHaveCount(0);
    await expect(tlPage.getByTestId("scorecard-entries-list")).toHaveCount(0);

    // Assert zero peer scorecard text leaked anywhere in the DOM before self-submission
    const lockedDomText =
      (await tlPage
        .getByRole("complementary", { name: "Thanh thao tác và tương tác ứng viên" })
        .textContent()) ?? "";
    expect(lockedDomText).not.toContain(recruiterSecretStrength);

    // 3c. Tech Lead submits their own 4-axis rubric -> peer scores & average summary immediately unlock!
    await tlPage.getByRole("button", { name: "Chuyên môn kỹ thuật (Technical) 5 điểm" }).click();
    await tlPage.getByRole("button", { name: "Giải quyết vấn đề (Problem Solving) 5 điểm" }).click();
    await tlPage.getByRole("button", { name: "Giao tiếp & Trình bày (Communication) 4 điểm" }).click();
    await tlPage.getByRole("button", { name: "Phù hợp văn hóa (Culture Fit) 5 điểm" }).click();
    await tlPage.locator("#scorecard-recommendation").selectOption("hire");
    await tlPage.locator("#scorecard-strengths").fill(techLeadStrength);
    await tlPage.getByRole("button", { name: "Nộp Scorecard" }).click();

    await expect(tlPage.getByTestId("blind-scorecard-lock-banner")).toHaveCount(0);
    await expect(tlPage.getByTestId("scorecard-unlocked-averages")).toBeVisible();
    await expect(tlPage.getByTestId("scorecard-unlocked-averages")).toContainText("4.63/5");
    await expect(tlPage.getByTestId("scorecard-entries-list")).toContainText("Lê Hoàng Anh");
    await expect(tlPage.getByTestId("scorecard-entries-list")).toContainText(recruiterSecretStrength);
    await expect(tlPage.getByTestId("scorecard-entries-list")).toContainText("Phạm Quốc Bảo");
    await expect(tlPage.getByTestId("scorecard-entries-list")).toContainText(techLeadStrength);

    await tlContext.close();
  });

  test("Flow 4: Realtime 1-1 Chat (HR <-> Candidate, Tech Lead Read-Only) & Reject with Reason", async ({
    browser,
  }) => {
    const hrMessage = `Chào Linh, chị Hà từ TechViet muốn trao đổi thêm (${RUN_ID})`;
    const candReply = `Em cảm ơn chị Hà, em sẵn sàng trao đổi (${RUN_ID})`;
    const rejectFeedback = `Cảm ơn Linh đã tham gia, team hiện ưu tiên kinh nghiệm distributed systems sâu hơn (${RUN_ID}).`;

    // 4a. HR sends a 1-1 message on appLinh
    const { context: hrContext, page: hrPage } = await newAuthenticatedContext(
      browser,
      "hr-lead@techviet.vn"
    );
    await hrPage.goto(
      `/workspace/techviet-labs/applicants?jobId=${assignedJob.id}&appId=${appLinhId}`
    );
    await hrPage.getByRole("tab", { name: "Chat 1-1" }).click();
    await hrPage
      .getByLabel("Nhập tin nhắn cho đối phương (tối đa 2.000 ký tự)...")
      .fill(hrMessage);
    await hrPage.getByRole("button", { name: "Gửi tin nhắn" }).click();
    await expect(hrPage.getByText(hrMessage)).toBeVisible();

    // 4b. Candidate (dev.linh) reads HR message & replies on /candidate/applications/[id]
    const { context: linhContext, page: linhPage } = await newAuthenticatedContext(
      browser,
      "dev.linh@example.com"
    );
    await linhPage.goto(`/candidate/applications/${appLinhId}`);
    await expect(linhPage.getByText(hrMessage)).toBeVisible();

    await linhPage.locator(`#chat-input-${appLinhId}`).fill(candReply);
    await linhPage.getByRole("button", { name: "Gửi tin nhắn" }).click();
    await expect(linhPage.getByText(candReply)).toBeVisible();

    // 4c. HR sees candidate's reply via live polling / refresh
    await expect(hrPage.getByText(candReply)).toBeVisible({ timeout: 15_000 });

    // 4d. Tech Lead sees chat history in strict read-only mode (no send button)
    const { context: tlContext, page: tlPage } = await newAuthenticatedContext(
      browser,
      "techlead@techviet.vn"
    );
    await tlPage.goto(
      `/workspace/techviet-labs/applicants?jobId=${assignedJob.id}&appId=${appLinhId}`
    );
    await tlPage.getByRole("tab", { name: "Chat 1-1" }).click();
    await expect(tlPage.getByText(hrMessage)).toBeVisible();
    await expect(tlPage.getByText(candReply)).toBeVisible();
    await expect(tlPage.getByTestId("chat-readonly-banner")).toContainText(
      /Hiring Manager chỉ được xem lịch sử trao đổi/
    );
    await expect(tlPage.getByRole("button", { name: "Gửi tin nhắn" })).toHaveCount(0);
    await tlContext.close();

    // 4e. HR rejects appLinh with a reason code + plain feedback note
    await hrPage.getByRole("button", { name: "Từ chối hồ sơ" }).click();
    const rejectDialog = hrPage.getByRole("dialog");
    await expect(rejectDialog).toBeVisible();
    await rejectDialog.locator("#reject-reason-select").selectOption("experience_gap");
    await rejectDialog.locator("#reject-note-textarea").fill(rejectFeedback);
    await rejectDialog.getByRole("button", { name: "Từ chối hồ sơ" }).click();

    await expect(
      hrPage.getByRole("status").filter({ hasText: /Đã từ chối hồ sơ ứng viên/ })
    ).toBeVisible();
    await hrContext.close();

    // 4f. Candidate reloads /candidate/applications/[id] -> sees rejected state & feedback note
    await linhPage.reload();
    await expect(linhPage.getByText("Chưa phù hợp", { exact: true }).first()).toBeVisible();
    await expect(linhPage.getByText("Phản hồi từ nhà tuyển dụng")).toBeVisible();
    await expect(linhPage.getByText(rejectFeedback)).toBeVisible();

    const [rejectedRow] = await sql<{ lifecycle_state: string }[]>`
      SELECT lifecycle_state FROM applications WHERE id = ${appLinhId}
    `;
    expect(rejectedRow?.lifecycle_state).toBe("rejected");

    await linhContext.close();
  });

  test("Flow 5: Timed Offer, offer_declined vs rejected, & Auto-Close Headcount (headcount = 1)", async ({
    browser,
  }) => {
    // 5a. Verify headcount=1 job is currently visible in public /search before hire
    const guestContext = await browser.newContext();
    const guestPage = await guestContext.newPage();
    await guestPage.goto(`/search?q=${encodeURIComponent(headcountOneJob.title)}`);
    await expect(guestPage.getByRole("link", { name: headcountOneJob.title })).toBeVisible();

    // 5b. HR sends Timed Offers to both Candidate B (dev.linh) and Candidate A (dev.minh)
    const { context: hrContext, page: hrPage } = await newAuthenticatedContext(
      browser,
      "hr-lead@techviet.vn"
    );

    const sendTimedOffer = async (appId: string, salary: string, note: string) => {
      await hrPage.goto(
        `/workspace/techviet-labs/applicants?jobId=${headcountOneJob.id}&appId=${appId}`
      );
      await hrPage.getByRole("tab", { name: "Offer", exact: true }).click();
      await hrPage.locator("#offer-salary-amount").fill(salary);
      await hrPage.locator("#offer-benefits").fill("Lương tháng 13, bảo hiểm PVI, MacBook Pro M4");
      await hrPage.locator("#offer-notes").fill(note);
      await hrPage.getByRole("button", { name: "Gửi Offer" }).click();
      await expect(
        hrPage.getByRole("status").filter({ hasText: /Đã gửi Offer có thời hạn tới ứng viên/ })
      ).toBeVisible();
    };

    await sendTimedOffer(hcAppLinhId, "48000000", `Mời Linh gia nhập team Rust (${RUN_ID}).`);
    await sendTimedOffer(hcAppMinhId, "58000000", `Mời Minh gia nhập team Rust (${RUN_ID}).`);
    await hrContext.close();

    // 5c. Candidate B (dev.linh) declines Offer -> offer_declined (strictly distinct from rejected)
    const { context: linhContext, page: linhPage } = await newAuthenticatedContext(
      browser,
      "dev.linh@example.com"
    );
    await linhPage.goto(`/candidate/applications/${hcAppLinhId}`);
    await expect(linhPage.getByTestId("offer-countdown")).toBeVisible();
    await linhPage.getByRole("button", { name: "Từ chối Offer" }).click();

    const declineDialog = linhPage.getByRole("dialog");
    await expect(declineDialog).toBeVisible();
    await declineDialog
      .locator("#offer-response-note")
      .fill("Em cảm ơn team nhưng chọn định hướng khác.");
    await declineDialog.getByRole("button", { name: "Từ chối Offer" }).click();

    await expect(
      linhPage.getByRole("status").filter({ hasText: /Đã gửi phản hồi từ chối Offer/ })
    ).toBeVisible();
    await expect(linhPage.getByText("Đã từ chối offer", { exact: true }).first()).toBeVisible();

    const [declinedAppRow] = await sql<{ lifecycle_state: string }[]>`
      SELECT lifecycle_state FROM applications WHERE id = ${hcAppLinhId}
    `;
    expect(declinedAppRow?.lifecycle_state).toBe("offer_declined");
    expect(declinedAppRow?.lifecycle_state).not.toBe("rejected");
    await linhContext.close();

    // 5d. Candidate A (dev.minh) accepts Timed Offer -> hired, hired_count=1, job closed_filled
    const { context: minhContext, page: minhPage } = await newAuthenticatedContext(
      browser,
      "dev.minh@example.com"
    );
    await minhPage.goto(`/candidate/applications/${hcAppMinhId}`);
    await expect(minhPage.getByTestId("offer-countdown")).toBeVisible();
    await minhPage.getByRole("button", { name: "Chấp nhận Offer" }).click();

    const acceptDialog = minhPage.getByRole("dialog");
    await expect(acceptDialog).toBeVisible();
    await acceptDialog
      .locator("#offer-response-note")
      .fill("Em rất vui được gia nhập TechViet Labs!");
    await acceptDialog.getByRole("button", { name: "Chấp nhận Offer" }).click();

    await expect(
      minhPage.getByRole("status").filter({ hasText: /Bạn đã chấp nhận đề nghị tuyển dụng/ })
    ).toBeVisible();
    await expect(minhPage.getByText("Đã nhận việc", { exact: true }).first()).toBeVisible();
    await minhContext.close();

    // Verify DB state: application hired, job hired_count = 1, status = closed_filled
    const [hiredAppRow] = await sql<{ lifecycle_state: string }[]>`
      SELECT lifecycle_state FROM applications WHERE id = ${hcAppMinhId}
    `;
    expect(hiredAppRow?.lifecycle_state).toBe("hired");

    const [closedJobRow] = await sql<{ status: string; hired_count: number; headcount: number }[]>`
      SELECT status, hired_count, headcount FROM jobs WHERE id = ${headcountOneJob.id}
    `;
    expect(closedJobRow?.headcount).toBe(1);
    expect(closedJobRow?.hired_count).toBe(1);
    expect(closedJobRow?.status).toBe("closed_filled");

    // 5e. Public /search no longer lists the auto-closed job
    await guestPage.goto(`/search?q=${encodeURIComponent(headcountOneJob.title)}`);
    await expect(guestPage.getByRole("link", { name: headcountOneJob.title })).toHaveCount(0);
    await guestContext.close();
  });
});
