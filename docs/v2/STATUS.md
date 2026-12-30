# VN.ITJobs v2 — Trạng Thái Hiện Tại (`STATUS.md`)

- **Nhánh đang phát triển:** `v2` (**v2.17 Anti-Scrape, BotID Basic & Public Cache — VERIFIED ON `v2`**) · **Production Live:** `main` (`a99ec84`, **v2.16.2 LIVE**, backup tag v1: `v1-final` @ `f546511`) tại **`https://vnitjobs.me`**
- **Trạng thái hiện tại:** **Production LIVE v2.16.2 trên `https://vnitjobs.me` (`main @ a99ec84`) · Nhánh `v2 @ 6257f2b` đã hoàn tất & nghiệm thu v2.17 Anti-Scrape, BotID Basic (`botid@^1.5.17`), Trusted Client IP SSOT, Token Verify Rate-Limit (`20/60s`), Public Short-TTL Cache (`60s`/`120s`) & Pagination Clamping (`0` DB migrations · `pnpm lint:ci` `0`w · `pnpm typecheck` exit `0` · `pnpm vitest run tests/unit` `59/59` files / `493/493` tests PASS · `pnpm build` PASS `13/13` static · DB integration & Playwright E2E bỏ qua cục bộ do Docker Postgres `:5432` đang dừng)**
- **Môi trường DB đã kiểm chứng:** Local Docker PostgreSQL 16 (`vn_itjobs_v2`, migration `0006`, **46/46 RLS**) + **Supabase Cloud PostgreSQL 17 (`ap-southeast-1`, Supavisor `:6543` qua `pg` + Direct `:5432`, migration `0006`, `46/46 RLS`, `7/7` Drizzle ledger)**

## Tiến Độ Milestone 1

| Giai đoạn | Task | Trạng thái | Ghi chú |
|---|---|---|---|
| Pre-Wave | Task 1 — Branch `v2`, `docs/v2/*` & Next.js 16 Scaffold | `done` | Git SSOT, Next.js 16.5.2, TypeScript strict, Tailwind v4, core lib & constants |
| Wave 1 · Track A | Task 2 — 39-Table Drizzle Schema, SQL Migrations & RLS | `done` | 39 bảng PostgreSQL 16, `f_unaccent_vn`, `btree_gist`, verified-domain trigger & RLS bật 39/39 bảng |
| Wave 1 · Track B | Task 3 — Upstash Redis, Resend Mail, Healthchecks, Docker & CI | `done` | `/api/healthz`, `/api/health`, multi-stage `Dockerfile`, graceful `SIGTERM` (`src/instrumentation.ts`), GitHub Actions CI |
| Wave 1 · Track C | Task 4 — `DESIGN.md` Tokens, Fonts, shadcn/ui & App Shells | `done` | Warm canvas `#FAFAF8`, Cobalt `#1D4ED8`, Emerald `#059669`, `Be Vietnam Pro` + `JetBrains Mono`, Copilot drawer `Ctrl+K` |
| Wave 2 · Track D | Task 5 — Better Auth (`uuid`, 2FA, Org 3-Role, `ES256` JWKS), `proxy.ts` & RBAC Guards | `done` | URL-scoped `requireOrgMember`, `requirePlatformAdmin` (2FA enforced), private `X-Robots-Tag: noindex, nofollow` |
| Wave 2 · Track E | Task 6 — Idempotent Vietnamese IT Seed Data | `done` | 44 skills, 6 users, 6 accounts, 1 2FA admin, 3 orgs, 4 members, 10 jobs, 70 pipeline stages, 5 collaborators |
| Wave 3 | Task 7 — Auth UI, 2FA Setup, Workspace Switcher & Team Invite UI | `done` | `/auth/sign-in`, `/auth/sign-up`, `/auth/2fa`, `/candidate/settings/security`, `/workspace/[orgSlug]/team` & invite accept |
| Wave 3 Final Gate | Task 8 — Playwright E2E, Full Verification & M1 Acceptance | `done` | Tất cả gate M1 & Docker smoke test đạt exit `0` |

## Bằng Chứng Nghiệm Thu Milestone 1 (Verified Gate)

- `pnpm lint:ci` (`eslint . --max-warnings=0`): **PASS** (exit `0`, 0 errors, 0 warnings)
- `pnpm typecheck` (`tsc --noEmit`): **PASS** (exit `0`)
- `pnpm db:migrate` (`drizzle-kit migrate`): **PASS** (exit `0`)
- `pnpm db:seed` (chạy 2 lần liên tiếp): **PASS** (exit `0`, idempotent tuyệt đối: `skills: 44, users: 6, accounts: 6, twoFactors: 1, organizations: 3, members: 4, companyTrustMetrics: 2, candidateProfiles: 2, jobs: 10, jobSkills: 41, jobScreeningQuestions: 5, jobPipelineStages: 70, jobCollaborators: 5`)
- `pnpm test:ci` (`vitest run`): **PASS** (exit `0`, **7/7 test files**, **33/33 tests** unit + PostgreSQL 16 integration)
- `pnpm build` (`next build`): **PASS** (exit `0`, 13/13 static pages, standalone output, 0 warnings)
- `pnpm test:e2e` (`playwright test`): **PASS** (exit `0`, **5/5 flows**: Landing/SEO/Copilot/Redirects, Auth Sign-Up/Reload/Sign-Out/Sign-In, 2FA TOTP Setup & Challenge, Admin 2FA Guard & `noindex`, Employer Team Invite & Multi-Tenant URL Isolation)
- Docker Production Smoke (`docker build -t vn-itjobs-v2:m1 .` on network `tuyen-dung-it_default`, port `3001:3000`):
  - `GET /api/healthz`: `200` `{"status":"ok","version":"2.0.0-m1"}`
  - `GET /api/health`: `200` `{"status":"ok","database":"connected","redis":"memory-fallback"}`
  - `docker stop -t 10`: graceful `SIGTERM` exit code **`0`**

## Tiến Độ Milestone 2

| Giai đoạn | Task | Trạng thái | Ghi chú |
|---|---|---|---|
| Pre-Wave | Task 1 — Deps, Locations, HTML Sanitizer & 2026 VN Salary Engine | `done` | `sanitize-html`, `@google/genai`, Luật Thuế TNCN 2026 (ranh giới `2026-06-30` vs `2026-07-01`), `grossToNet2026`/`netToGross2026` |
| Wave 1 · Track A | Task 2 — Vietnamese FTS/Trigram Search, Companies, Trust Metrics & Daily Cron | `done` | `f_unaccent_vn` + `pg_trgm`, skill aliases, Gross/Net salary filter, 90d SLA `PERCENTILE_CONT`, `/api/cron/daily` |
| Wave 1 · Track B | Task 3 — AI/Deterministic Scam Moderation, Job Posting/Quota & Verified Domain OTP | `done` | `organizations FOR UPDATE` (`5 active / 10 publish/30d`), 48h/applicant role lock, zero-width deterministic scam override, domain anti-squatting (`23505`) |
| Wave 1 · Track C | Task 4 — Admin 2FA Moderation, Reactivation Safety, JSON-LD & Sitemaps | `done` | `requirePlatformAdmin()`, Employer Reactivation Safety (`paused_by_employer`/`headcount`/`deadline`), `JobPosting` JSON-LD (`\u003c` escape), dynamic `/sitemap.xml` + `/sitemaps/[file]` + `/robots.txt` (`Content-Signal`) |
| Wave 2 · Track D | Task 5 — Public Discovery UI, Search FilterBar, Companies & Programmatic SEO | `done` | `JobCard`, `FilterBar` + Active Filter Tokens `×`, `/search`, `/jobs/[slug]`, `/companies/*`, `/viec-lam-it/*` (`>= 3` index threshold), `/blog` |
| Wave 2 · Track E | Task 6 — Workspace Jobs UI, Screening Builder & Verified Domain Settings UI | `done` | `JobForm` (live 2026 salary preview + Knockout builder + 48h lock), `WorkspaceJobsTable` (quota progress), `VerifiedDomainCard`, `hiring_manager` 403 guard |
| Wave 2 · Track F | Task 7 — Admin Console Navigation, Organization & Job Moderation Queues UI | `done` | `/admin` (real `audit_logs`), `/admin/organizations`, `/admin/jobs` (scam badges + reactivation safety notices) |
| Wave 3 Final Gate | Task 8 — M2 Playwright E2E, Fix-the-Class Sweep, Full Gate & Docker Smoke | `done` | 10/10 Playwright flows (M1 + M2), Fix-the-Class sweep 0 issues, Docker `vn-itjobs-v2:m2` smoke PASS |

## Bằng Chứng Nghiệm Thu Milestone 2 (Verified Gate)

- `pnpm lint:ci` (`eslint . --max-warnings=0`): **PASS** (exit `0`, 0 errors, 0 warnings)
- `pnpm typecheck` (`tsc --noEmit`): **PASS** (exit `0`)
- `pnpm test:ci` (`vitest run`): **PASS** (exit `0`, **14/14 test files**, **88/88 tests** unit + PostgreSQL 16 integration)
- `pnpm build` (`next build`): **PASS** (exit `0`, 11/11 static pages, standalone output, 0 warnings)
- `pnpm test:e2e` (`playwright test`): **PASS** (exit `0`, **10/10 flows** — M1 5/5 + M2 5/5: Vietnamese FTS/Typo/Alias/Salary Filter/JSON-LD/90d SLA, Programmatic SEO/Sitemaps/`robots.txt`/`/blog`, Employer Draft/Knockout/5-of-5 Free Quota/Pause-Swap/Hiring Manager 403, Verified Domain Anti-Squatting + Scam Queue, Admin 2FA Moderation + `audit_logs`)
- Fix-the-Class Sweep (`git grep` trên toàn bộ `src/`):
  - `activeOrganizationId`: **0** sử dụng trong guards/actions (chỉ có khai báo cột schema + comments)
  - `vn-itjobs.com`: **0** kết quả
  - `dangerouslySetInnerHTML`: **3/3** vị trí chỉ nhận `sanitizeRichHtml(...)` hoặc `serializeJsonLdSafe(...)`
  - `activeJobWhere`: **100%** truy vấn liệt kê/đếm/sitemap/SEO tin công khai sử dụng helper dùng chung
- Docker Production Smoke (`docker build -t vn-itjobs-v2:m2 .` không DB lúc build, chạy trên network `tuyen-dung-it_default`, port `3002:3000`):
  - `GET /api/health`: `200` `{"status":"ok","database":"connected","redis":"memory-fallback"}`
  - `GET /sitemap.xml`: `200` (chứa `https://vnitjobs.me/sitemaps/jobs-1.xml` & `seo-landings.xml`, 0 `vn-itjobs.com`)
  - `GET /robots.txt`: `200` (chứa `Content-Signal: ai-train=no, search=yes, ai-input=yes`, `Disallow: /admin`, `Disallow: /workspace`)
  - `GET /search`: `200`
  - `docker stop -t 10`: graceful `SIGTERM` exit code **`0`**

## Tiến Độ Milestone 3

| Giai đoạn | Task | Trạng thái | Ghi chú |
|---|---|---|---|
| Pre-Wave | Task 1 — PDF Pipeline, PII Redactor, Private Storage & M3 Core | `done` | `unpdf@^3.1.0`, `pdfkit@^0.21.0` + Roboto VN fonts, O(N) `pdf-scanner.ts` (`/JavaScript`, `/ObjStm` zip-bomb, `/EmbeddedFile`), `redactCvPii()`, dual-mode Private CV Storage (Supabase REST + local HMAC signed URLs), `privacy/matcher.ts`, `vi.json` & shells |
| Wave 1 · Track A | Task 2 — Smart Profile, Multi-CV Vault (≤ 5) & Privacy Block Auto-Cancel | `done` | `computeProfileCompleteness` (`>= 60%` high tier), storage-before-lock `FOR UPDATE` 5-CV race guard, private download ownership/IDOR route (`Cache-Control: private, no-store`), atomic `cancelled_by_block` |
| Wave 1 · Track B | Task 3 — Opt-In Talent Pool Search, Daily Cap (10/ngày) & Accept ACID TX | `done` | URL-scoped `requireOrgMember` (`hiring_manager` 403), zero-PII anonymized cards, `NOT EXISTS` privacy exclusion + Anti-Oracle 404, `Asia/Ho_Chi_Minh` daily quota lock, post-accept contact reveal gate |
| Wave 1 · Track C | Task 4 — Pre-Apply JD–CV Fit AI, 1-Click Apply, Timeline, Swap/Withdraw & Engagement | `done` | `gemini-3.5-flash-lite` + `redactCvPii()` + deterministic hybrid score ceiling + 3 fixes, anti-spam sliding window (`3/24h` vs `10/24h`), `candidate_visible` timeline guard, in-place CV swap (`applied` only + AI cache invalidation), soft withdraw + 30d cooldown, Saved/Follow/Alerts + Daily Cron |
| Wave 2 · Track D | Task 5 — Candidate Dashboard, Profile Editor, Multi-CV Vault & Privacy UI | `done` | `/candidate`, `/candidate/profile`, `/candidate/cvs`, `/candidate/settings/privacy` |
| Wave 2 · Track E | Task 6 — Apply Drawer, JD–CV Fit UI, Application Timeline & Engagement UI | `done` | `JdCvFitPanel`, `ApplyJobDrawer`, `ApplicationTimelineView`, `/candidate/applications/*`, `/candidate/saved`, `/candidate/alerts`, `/candidate/following`, `/alerts/unsubscribed` |
| Wave 2 · Track F | Task 7 — Workspace Opt-In Talent Pool & Candidate Invites UI | `done` | `/workspace/[orgSlug]/talent` (anonymized browse + Sent Invites table + quota meter), `/candidate/invites` (Accept/Decline dialogs + PDPL consent) |
| Wave 3 Final Gate | Task 8 — M3 Playwright E2E, Fix-the-Class Sweep, Full Gate & Docker Smoke | `done` | 15/15 Playwright flows (M1 + M2 + M3, 0 flaky), Fix-the-Class sweep 0 issues, Docker `vn-itjobs-v2:m3` smoke PASS |

## Bằng Chứng Nghiệm Thu Milestone 3 (Verified Gate)

- `pnpm lint:ci` (`eslint . --max-warnings=0`): **PASS** (exit `0`, 0 errors, 0 warnings)
- `pnpm typecheck` (`tsc --noEmit`): **PASS** (exit `0`)
- `pnpm test:ci` (`vitest run`): **PASS** (exit `0`, **21/21 test files**, **135/135 tests** unit + PostgreSQL 16 integration)
- `pnpm build` (`next build`): **PASS** (exit `0`, **53 App Router routes**, 10/10 static pages, standalone output, 0 warnings)
- `pnpm test:e2e` (`playwright test`): **PASS** (exit `0`, **15/15 flows, 0 flaky** — M1 5/5 + M2 5/5 + M3 5/5: Profile ≥60%/Multi-CV Vault/Malicious PDF 400/Generated PDF/Private Download IDOR, Pre-Apply JD–CV Fit/1-Click Apply/Timeline/In-Place CV Swap `v1→v2`/Soft Withdraw/30d Cooldown, HR Anonymized Talent Pool/Opt-In Invite/Domain Block `techviet.vn` Auto-Cancel, Opt-In Invite Post-Accept Contact Reveal, Saved Jobs/Company Follow/Guest Job Alert/Unsubscribe)
- Fix-the-Class Sweep (`git grep` trên toàn bộ `src/`):
  - `activeOrganizationId`: **0** sử dụng trong guards/actions (chỉ có khai báo cột schema + comments)
  - `vn-itjobs.com`: **0** kết quả
  - `dangerouslySetInnerHTML`: **3/3** vị trí chỉ nhận `sanitizeRichHtml(...)` hoặc `serializeJsonLdSafe(...)`
  - `activeJobWhere`: **100%** truy vấn public/apply/alert/invite-job/JD–CV fit sử dụng helper dùng chung
  - `internal_only` leakage trong truy vấn timeline ứng viên: **0** (mọi query ứng viên lọc cứng `visibility = 'candidate_visible'`)
  - `redactCvPii`: **100%** áp dụng trước khi gọi Gemini AI & trong Talent Pool card sanitization
  - Unawaited `sendEmail(...)`: **0** (mọi lời gọi đều `await` trực tiếp hoặc qua `await Promise.allSettled(...)`)
- Docker Production Smoke (`docker build -t vn-itjobs-v2:m3 .` không DB lúc build, chạy trên network `tuyen-dung-it_default`, port `3003:3000`):
  - `GET /api/health`: `200` `{"status":"ok","database":"connected","redis":"memory-fallback"}`
  - `GET /search`: `200`
  - `GET /robots.txt`: `200` (`Content-Signal: ai-train=no, search=yes, ai-input=yes`, `Disallow: /admin`, `/workspace`, `/candidate`)
  - `docker stop -t 10`: exit code **`0`** (clean SIGTERM shutdown)

## Tiến Độ Milestone 4

| Giai đoạn | Task | Trạng thái | Ghi chú |
|---|---|---|---|
| Pre-Wave | Task 1 (`m4-core`) — ICS, OWASP CSV, Realtime Dual-Mode, Mail Attachments & M4 Core | `done` | `@supabase/supabase-js`, `src/lib/ics.ts` (RFC 5545), `src/lib/csv.ts` (UTF-8 BOM + OWASP Formula Injection guard), `realtime.ts`/`realtime-client.ts`/`use-realtime-channel.ts`, `docs/v2/supabase-realtime-rls.sql`, 8 email templates M4, `vi.json` & `WorkspaceShell` |
| Wave 1 · Track A | Task 2 (`ats-pipeline-core`) — Custom Pipeline, Collaborators, 3-Tier RBAC, Applicants & CSV Export | `done` | `job_pipeline_stages` (`isSystemLocked` guard, `STAGE_IN_USE`), `job_collaborators` same-org guard, URL-scoped `requireJobAccess`, private CV snapshot route (`Cache-Control: private, no-store`), formula-safe CSV export (`owner`/`company_admin` only + `audit_logs`) |
| Wave 1 · Track B | Task 3 (`ats-scheduling-cron`) — Panel Self-Scheduling, GiST Slots, `.ics` & 30m Reminders Cron | `done` | `interviewer_availability_slots` (`23P01` overlap), Panel `ORDER BY id ASC FOR UPDATE` zero-deadlock booking (`taken_by_other`/`superseded`), committed lazy expiry, `/api/interviews/[roundId]/ics`, PM-004 atomic-claim `/api/cron/interview-reminders` + `.github/workflows/interview-reminders.yml` |
| Wave 1 · Track C | Task 4 (`ats-scorecard-chat-offer`) — Anti-Anchoring Blind Scorecard, Realtime 1-1 Chat & Timed Offers | `done` | Immutable submit-once Blind Scorecard (`EXISTS` lock guard + `internal_only` event), 1-1 Realtime Chat (`hiring_manager` read-only + `closed_at + 14d` archive lock), Timed Offers (`jobs → applications → offers FOR UPDATE`, `offer_declined` vs `rejected`, auto-close `closed_filled` on headcount) |
| Wave 2 · Track D | Task 5 (`ats-3pane-workspace-ui`) — Employer 3-Pane Mini-ATS UI | `done` | `/workspace/[orgSlug]/applicants`, `/workspace/[orgSlug]/jobs/[jobId]/ats`, 3-Pane desktop `100dvh` + Tablet `Sheet` + Mobile Master-Detail, `AtsApplicantList`, `AtsCvPane`, `AtsRightRail` (5 tabs), `PipelineCollaboratorsDialog` |
| Wave 2 · Track E | Task 6 (`ats-availability-ui`) — Interviewer Availability Manager UI | `done` | `/workspace/[orgSlug]/availability`, single & batch slot creation (`Asia/Ho_Chi_Minh`), overlap `409` feedback, open/booked/cancelled filters, `.ics` download for booked rounds |
| Wave 2 · Track F | Task 7 (`candidate-ats-portal-ui`) — Candidate ATS Portal Upgrade | `done` | `/candidate/applications/[applicationId]` upgraded with `CandidateInterviewPicker` (self-scheduling + `taken_by_other` + `.ics` + reschedule), `CandidateOfferCard` (countdown + accept/decline), `CandidateChatPanel` (1-1 Realtime + 14d read-only lock) |
| Wave 3 Final Gate | Task 8 (`qa-m4-gate`) — M4 Playwright E2E, Fix-the-Class Sweep, Full Gate & Docker Smoke | `done` | 20/20 Playwright flows (M1–M4, 0 flaky), Fix-the-Class sweep 0 issues, fixed ATS realtime event/timeline labels/revalidation & `NEXT_MANUAL_SIG_HANDLE`, Docker `vn-itjobs-v2:m4` smoke PASS |

## Bằng Chứng Nghiệm Thu Milestone 4 (Verified Gate)

- `pnpm lint:ci` (`eslint . --max-warnings=0`): **PASS** (exit `0`, 0 errors, 0 warnings)
- `pnpm typecheck` (`tsc --noEmit`): **PASS** (exit `0`)
- `pnpm test:ci` (`vitest run`): **PASS** (exit `0`, **28/28 test files**, **179/179 tests** unit + PostgreSQL 16 integration + true `Promise.all` Panel scheduling & Offer headcount concurrency tests)
- `pnpm build` (`next build`): **PASS** (exit `0`, **61 App Router routes**, 10/10 static pages, standalone output, 0 warnings)
- `pnpm test:e2e` (`playwright test`): **PASS** (exit `0`, **20/20 flows, 0 flaky** — M1 5/5 + M2 5/5 + M3 5/5 + M4 5/5: 3-Pane Mini-ATS/Custom Pipeline/Collaborators/Tech Lead Job-Scoped Isolation/Formula-Safe CSV Export, Panel Self-Scheduling & Anti-Double-Booking `.ics` `200 text/calendar` + `taken_by_other`, Anti-Anchoring Blind Scorecard zero peer DOM leakage + instant unlock, Realtime 1-1 Chat & Reject with Reason, Timed Offer `offer_declined` vs `rejected` & Auto-Close Headcount `headcount = 1`)
- Fix-the-Class Sweep (`git grep` trên toàn bộ `src/`):
  - `activeOrganizationId`: **0** sử dụng trong guards/actions (chỉ có khai báo cột schema + comments)
  - `vn-itjobs.com`: **0** kết quả
  - `dangerouslySetInnerHTML`: **3/3** vị trí chỉ nhận `sanitizeRichHtml(...)` hoặc `serializeJsonLdSafe(...)`
  - `activeJobWhere`: **100%** truy vấn public/apply/alert/invite-job/JD–CV fit sử dụng helper dùng chung
  - `internal_only` leakage trong truy vấn timeline ứng viên: **0** (mọi query ứng viên lọc cứng `visibility = 'candidate_visible'`; `scorecard_submitted` & `internal_note` đều `internal_only`)
  - Unawaited `sendEmail(...)` / `broadcastRealtimeEvent(...)`: **0** (100% `await` trực tiếp hoặc qua `await Promise.allSettled(...)`)
  - Zero-Deadlock Lock Ordering: `interviewer_availability_slots` sử dụng `orderBy(asc(interviewerAvailabilitySlots.id)).for("update")`; mọi Offer mutation khóa cứng đúng thứ tự `jobs` → `applications` → `offers` (`FOR UPDATE`)
- Docker Production Smoke (`docker build -t vn-itjobs-v2:m4 .` không DB lúc build, có `ENV NEXT_MANUAL_SIG_HANDLE=true`, chạy trên network `tuyen-dung-it_default`, port `3004:3000`):
  - `GET /api/health`: `200` `{"status":"ok","database":"connected","redis":"memory-fallback"}`
  - `POST /api/cron/interview-reminders` (không secret): `503` (guard hoạt động đúng)
  - `GET /search`: `200`
  - `docker stop -t 10`: exit code **`0`** (`State.ExitCode = 0`, clean `SIGTERM` Postgres drain)

## Tiến Độ Milestone 5

| Giai đoạn | Task | Trạng thái | Ghi chú |
|---|---|---|---|
| Pre-Wave | Task 1 (`m5-core`) — AI Security, M5 Constants, Rate Limits, CSP/Link Headers & i18n | `done` | `src/lib/ai-security.ts` (Layer-1 Pre-Router, `detectPiiHarvestAttempt`, `scrubAiOutput`), 5 rate-limit buckets, `vi.json`, `renderAccountDeletedEmail`, `vercel.json` (`X-Frame-Options: SAMEORIGIN` + CSP), `proxy.ts` RFC 8288 `Link` header, `301 /feedback -> /contact`, version `2.0.0` |
| Wave 1 · Track A | Task 2 (`ai-screening-jd-copilot`) — Full Gemini AI Suite | `done` | AI Screening Summary (`gemini-3.5-flash-lite`, `low`) + exact 5Q Interview Kit (`gemini-3.8-flash`, `medium`, `ai_analysis_cache` + `requireJobAccess`), AI JD Assistant + deterministic Quality Linter (`hiring_manager` 403), 3-Layer Domain-Locked Career Copilot (`POST /api/ai/copilot`, `steps` tool loop capped at 3 turns, `activeJobWhere`) |
| Wave 1 · Track B | Task 3 (`admin-ops-pdpl-purge`) — Admin Ops, PDPL 30d Purge & Candidate Data Rights | `done` | Atomic Skill Merge (`ORDER BY id ASC FOR UPDATE`, `must_have` upgrade, aliases merge, `audit_logs`), Org Quota Override (`0..500`), Searchable Audit Logs, Reports Triage + Contact Feedback, PM-004 PDPL 30-day CV Auto-Purge wired into `/api/cron/daily`, `GET /api/candidate/export-data` (`private, no-store`), `deleteCandidateAccount` (`"XOA TAI KHOAN"`, `409 SOLE_ORG_OWNER`) |
| Wave 1 · Track C | Task 4 (`agent-readiness-v2`) — Agent Discovery v2, MCP, OpenAPI 3.1 & PWA Icons | `done` | RFC 9727 `/.well-known/api-catalog`, ARD `/.well-known/ai-catalog.json` + `ard.json`, Agent Skills v0.2.0 (`sha256:` digests), `/.well-known/search` Markdown/JSON, SEP-1649 `/.well-known/mcp/server-card.json`, `/mcp` JSON-RPC 2.0 (6 read-only tools), `/api/v1/{jobs/search,salary/gross-net}`, rewritten `llms.txt`/`openapi.json`/`manifest.webmanifest` + 4 PNG icons |
| Wave 2 · Track D | Task 5 (`ui-ai-copilot-ats-jd`) — Copilot Drawer, ATS Screening/5Q Card & JD Panel UI | `done` | Live `CopilotDrawer` (`⌘K` Sheet, off-topic 2 quick actions, inline job/salary/trust cards), footer `/about`/`/contact`/`/docs`/`/privacy`, `AtsAiScreeningCard` (HR + `hiring_manager`), `AiJdAssistantPanel` inside `JobForm` |
| Wave 2 · Track E | Task 6 (`ui-salary-static-pages`) — Interactive `/salary` 2026 & Editorial Pages | `done` | Interactive `/salary` (Gross↔Net, VND/USD, NĐ 161/2026 `46.8M → 50.6M` cap toggle, Regions I–IV, 5-bracket PIT, Employer Total Cost), `/about`, `/contact` (`ContactFeedbackForm`), `/privacy` (Luật 91/2025/QH15), `/docs` (all with explicit canonicals per PM-001) |
| Wave 2 · Track F | Task 7 (`ui-admin-ops-pdpl`) — Admin Ops UI & Candidate PDPL Controls UI | `done` | Admin nav + Org Quota Override UI, `/admin/skills` (`SkillsManager` + Merge dialog), `/admin/reports` (`ReportsTriageList`), `/admin/audit-logs` (`AuditLogsTable`), `PdplAccountControls` on `/candidate/settings/privacy` |
| Wave 3 Final Gate | Task 8 (`qa-m5-gate`) — M5 E2E (25/25), Fix-the-Class Sweep, Bounded Gemini Timeout & Docker Smoke | `done` | Fixed class-wide Gemini 10s bounded timeout + fail-fast retry across all 6 callers (`afc2b1a`), 25/25 Playwright E2E (0 flaky), Fix-the-Class sweep 0 issues, Docker `vn-itjobs-v2:m5` smoke PASS |

## Bằng Chứng Nghiệm Thu Milestone 5 (Verified Gate)

- `pnpm lint:ci` (`eslint . --max-warnings=0`): **PASS** (exit `0`, 0 errors, 0 warnings)
- `pnpm typecheck` (`tsc --noEmit`): **PASS** (exit `0`)
- `pnpm test:ci` (`vitest run`): **PASS** (exit `0`, **35/35 test files**, **237/237 tests** unit + PostgreSQL 16 integration + concurrency)
- `pnpm build` (`next build`): **PASS** (exit `0`, **82 App Router routes**, standalone output, 0 warnings)
- `pnpm test:e2e` (`playwright test`): **PASS** (exit `0`, **25/25 flows, 0 retries, 0 flaky** — M1–M4 20/20 + M5 5/5: Domain-Locked Copilot & `/salary` 2026 Decree 161 cap shift, ATS AI Screening 30s + exact 5Q Kit & JD Assistant/Linter, Admin Skill Merge/Org Quota/Reports/Audit Logs, PDPL 30d Daily Purge Cron + Export JSON + Delete Account session revoke, Agent Readiness v2 / MCP / Static Pages / RFC 8288 `Link` header / PM-001 canonicals)
- Fix-the-Class Sweep (`git grep` trên toàn bộ `src/` & `public/`):
  - `activeOrganizationId` trong guards/actions: **0**
  - `vn-itjobs.com` trong `src/` & `public/`: **0**
  - `thinking_level: "minimal"` trên `gemini-3.8-flash`: **0** (`low` cho Copilot, `medium` cho Interview Kit)
  - `dangerouslySetInnerHTML`: **4/4** vị trí chỉ nhận `sanitizeRichHtml(...)` hoặc `serializeJsonLdSafe(...)`
  - `activeJobWhere`: **100%** truy vấn công khai (Search, SEO, Sitemaps, Alerts, Copilot, MCP, `/.well-known/search`, `/api/v1/jobs/search`)
  - `redactCvPii`: **100%** áp dụng trước mọi lời gọi Gemini xử lý CV & Copilot prompt
  - `vercel.json`: `X-Frame-Options: SAMEORIGIN` + CSP `frame-ancestors 'self'`; `src/app/layout.tsx`: **0** `alternates.canonical` (canonical khai báo riêng trên từng public route theo PM-001)
  - Unawaited `sendEmail` / `broadcastRealtimeEvent` / `deletePrivateObject`: **0**
  - Bounded Gemini timeout (`10_000ms`, `attempts: 1`) áp dụng đồng bộ trên toàn bộ 6 caller Gemini (`afc2b1a`)
- Docker Production Smoke (`docker build -t vn-itjobs-v2:m5 .` chạy trên network `tuyen-dung-it_default`, port `3005:3000`):
  - `GET /api/healthz`: `200` `{"status":"ok","version":"2.0.0"}`
  - `GET /api/health`: `200` `{"status":"ok","database":"connected","redis":"memory-fallback"}`
  - `GET /salary`, `GET /.well-known/api-catalog`, `GET /manifest.webmanifest`, `GET /icons/icon-192.png`: `200`
  - `POST /mcp` (`tools/list`): `200` (đủ 6 read-only tools)
  - `docker stop -t 10`: exit code **`0`** (`State.ExitCode = 0`, smoke container đã dọn sạch)

---

## Pre-Cutover Red Team Remediation (Option A — 21/21 Hạng Mục)

Sau phiên Thanh tra Độc lập Red Team trên `v2 @ 0e65f64`, toàn bộ **7 P0 Blocker + 10 P1 Pre-Cutover + 4 P2 Quick-Win (`P2-01`, `P2-02`, `P2-05`, `P2-08`)** đã được vá dứt điểm qua 9 atomic commits (`2c4a616` → `908f898`) trên nhánh `v2`:

| Nhóm | Commit | Phạm vi đã vá & kiểm chứng |
|---|---|---|
| Wave 0 Foundation | `2c4a616` | Thêm hằng số bảo mật (`DEV_DEFAULT_BETTER_AUTH_SECRET`, `MAX_DAILY_JOB_ALERT_EMAILS`, `PUBLIC_AGENT_MAX_BODY_BYTES`, `DOMAIN_OTP_MAX_FAILED_ATTEMPTS`, `PDF_INLINE_CSP_HEADER`) và chuỗi `vi.json` |
| Track 1 · DB / Realtime / Pool | `a6a7f96`, `653049b` | `P0-07` (`0000` & `0002` tự dò schema `extensions`/`public` cho `unaccent` & `pg_trgm`), `P0-01` (`/.well-known/openid-configuration` + `private.can_subscribe_realtime_topic` `SECURITY DEFINER` chặn cựu nhân viên), `P1-06` (`env.ts` prod fail-fast loại trừ `phase-production-build`), `P1-07` (`/api/health` singleton + cache 5s), `P1-10` (`DATABASE_POOL_MAX`, prod mặc định `5`) |
| Track 2 · Auth / Invite / XSS | `4b99ff2` | `P0-01` (JWT `iss`/`aud`), `P0-04` (`disableOrganizationDeletion` + `404` toàn bộ `/api/auth/organization/*`), `P0-06` (ẩn `pendingInvitations` khỏi `hiring_manager`/`recruiter`, xóa fallback `invitations.id`, ẩn email đích), `P1-02` (`toSafeHttpUrl` + chặn `javascript:` `websiteUrl`), `P1-06` (`revokeUserSecondarySessions` trên Redis + chặn `/api/auth/token` & `/get-session` cho user đã xóa/ban), `P2-08` (rate-limit `data_export` + hủy Domain OTP sau 5 lần sai) |
| Track 3 · Server Actions RPC | `b13f3da` | `P1-01` (gỡ tham số `options` trên 9 module `"use server"`, dùng `next/headers` thật), `P1-06` (`auth.api.signOut` khi xóa tài khoản) |
| Track 4 · PDF / AI / ATS | `8e8d636` | `P0-02` (tắt auto Vision OCR khi chưa có consent `ai_cv_processing` + ATS Screening/5Q Kit fallback deterministic cục bộ), `P0-03` (vá 3 bypass `pdf-scanner.ts`), `P1-01` (4 module AI/Scorecard `"use server"`), `P1-03` (`evaluateJobForScam` khi edit/resume + `contentHash` + `headcount >= hiredCount`), `P1-05` (khóa Blind Scorecard trên Timeline + kiểm tra trạng thái vòng & panelist), `P1-08` (CSP PDF `<iframe>` + `?download=1` Supabase), `P2-01` (lock order `applications → interview_rounds`), `P2-02` (looped `stripUntrustedTag`, che handle `github`/`gitlab`/`t.me`/tên đảo, Copilot `store: false`), `P2-08` (`Origin` guard `POST /api/candidate/cvs`) |
| Track 5 · Cron / PWA / Edge | `47f92ae` | `P0-05` (`public/sw.js` v4 + `offline.html` v2 + `manifest` trong `layout.tsx`), `P1-01` (guest Job Alert double opt-in qua `verifications` + `/api/job-alerts/confirm`), `P1-04` (`offer_declined` PDPL purge + `maxDuration = 60` + lọc `publishedAt > lastSentAt` & trần `40` email/ngày Resend), `P1-09` (`private, no-store` trên `429`/`400`/`POST`), `P2-05` (`ai-train=no`, `openapi.json` fix, `16 KB` body cap) |
| Wave 2 · QA Gate | `35e3b78`, `908f898` | Đồng bộ legacy tests & E2E M3/M5 theo double opt-in & PDPL AI consent; chạy trọn bộ 7/7 cổng kiểm chứng |

### Bằng Chứng Nghiệm Thu Red Team Remediation (Verified Gate)
- `pnpm lint:ci`: **PASS** (exit `0`, 0 errors, 0 warnings)
- `pnpm typecheck`: **PASS** (exit `0`)
- `pnpm test:ci`: **PASS** (exit `0`, **40/40 test files, 267/267 tests** — bao gồm 5 bộ test Red Team mới & test `private.can_subscribe_realtime_topic` dưới role `NOBYPASSRLS`)
- **Supabase `extensions` Schema Simulation:** **PASS** (`0000` + `0001` + `0002` chạy xanh trên DB giả lập `unaccent`/`pg_trgm`/`btree_gist` trong schema `extensions`, 39/39 bảng RLS, `f_unaccent_vn` chuẩn, DB tạm đã xóa)
- **Fix-the-Class Sweep:** **0 vi phạm** (`use server` sensitive options = 0, `eq(invitations.id` lookup = 0, `default-src 'none'; sandbox` = 0, `/assets/images/` trong `public/` = 0, `ai-train=yes` = 0, root `layout.tsx` canonical = 0)
- `pnpm build`: **PASS** (exit `0`, không cần prod secrets ở `phase-production-build`)
- `pnpm test:e2e`: **PASS** (exit `0`, **25/25 flows M1–M5**, 0 failures)
- **Docker Production Smoke (`vn-itjobs-v2:rt-fix`):** **PASS** (fail-fast chặn default `BETTER_AUTH_SECRET`, 7/7 GET `200`, `POST /api/auth/organization/delete|update` `404`, `POST /.well-known/search` & `/api/v1/salary/gross-net` trả `Cache-Control: private, no-store`, `docker stop -t 10` exit `0`, container tạm đã dọn sạch)

---

## Pre-Cutover Gate 3 — Cloud Staging & `web-production-audit` (`GO`)

Triển khai Staging độc lập trên **Vercel (`sin1`) + Supabase Cloud (`ap-southeast-1`) + Upstash Redis + Resend** (giữ nguyên 100% v1 trên nhánh `main` và domain production `https://vnitjobs.me`). Quá trình kiểm chứng thực tế trên cloud đã phát hiện & đóng dứt điểm toàn bộ lỗi tương thích cloud qua 6 atomic commits (`aec1292` → `3176768`):

- `aec1292`: Guard `DO $$ IF NOT EXISTS (... relrowsecurity = true)` cho `realtime.messages` trên Supabase Cloud (`supabase_realtime_admin` ownership) & khóa `SET search_path = ''` cho các hàm DB (0 Security Advisor warnings).
- `0281282`: Helper `buildSupabaseServerHeaders()` (`src/lib/supabase-headers.ts`) áp dụng đồng bộ cho toàn bộ 5 thao tác `storage.ts` & `realtime.ts` — hỗ trợ chuẩn cả key `sb_secret_...` (chỉ gửi `apikey`, không gắn `Authorization: Bearer`) lẫn legacy 3-segment JWT (`apikey` + `Bearer`), kèm thông báo lỗi gọn ≤ 200 ký tự không lộ secret.
- `0187271`: Nâng `--text-muted` từ `#64748b` → `#526074` đồng bộ `globals.css` & `docs/v2/DESIGN.md` (tương phản ~5.76:1 trên `#f3f2ee`, đạt chuẩn WCAG AA).
- `800cf5d`: Bổ sung `src/app/opengraph-image.tsx` (`1200×630` PNG, font `Roboto` bundled nội bộ hiển thị dấu tiếng Việt sắc nét) + đầy đủ `openGraph` & `twitter` metadata + `resolveMetadataBase()`.
- `5f99ef0`: Bổ sung `ServiceWorkerRegistrar` (`src/components/pwa/sw-registrar.tsx`) đăng ký `/sw.js` với `updateViaCache: "none"` để nâng cấp an toàn user v1 → `vnitjobs-shell-v4`.
- `3176768`: Đồng bộ regex split marker trong `tests/integration/rt-db-realtime-infra.test.ts`.

### Bằng Chứng Nghiệm Thu Gate 3 (Cloud Live Verification)
- **Local CI Gates (`3176768`):** `pnpm lint:ci` (0w), `pnpm typecheck`, `pnpm test:ci` (**42/42 test files, 276/276 tests PASS**), `pnpm build` (**83 routes**, `/opengraph-image` prerendered `60.5 KB` PNG) — exit `0`.
- **Supabase Cloud (`ap-southeast-1`, PostgreSQL 17):** `39/39` bảng bật RLS (default-deny), `f_unaccent_vn` chuẩn tiếng Việt, private bucket `private-cvs` (`4 MB`, `application/pdf`), Custom OIDC Provider hoạt động với `/.well-known/openid-configuration` & `/.well-known/jwks.json` (`ES256`), 0 Security Advisor function warnings.
- **HTTP & Security Headers Smoke (`17/17 PASS`):** `/api/health` `200` (`database: connected`, `redis: upstash`), `POST /api/auth/organization/{delete,update}` `404`, `POST /.well-known/search` & `/api/v1/salary/gross-net` & `/mcp` trả `Cache-Control: private, no-store` & `Content-Signal: ai-train=no, search=yes, ai-input=yes`, đủ 19 thẻ OG/Twitter, `/opengraph-image` `200 image/png`, `/sw.js` `200` (`vnitjobs-shell-v4`).
- **4-Pillar `web-production-audit`:**
  - **PageSpeed Insights Mobile:** **100 / 100 / 100 / 100** *(FCP `0.9s`, LCP `0.9s`, TBT `0ms`, CLS `0`, SI `1.0s`)*
  - **PageSpeed Insights Desktop:** **100 / 100 / 100 / 100** *(FCP `0.3s`, LCP `0.3s`, TBT `20ms`, CLS `0`, SI `0.9s`)*
  - **WAVE Accessibility:** **0 Errors · 0 Contrast Errors · AIM Score `10 / 10`**
  - **OpenGraph.xyz:** **0 Errors · 12 Good** *(OG + Twitter card `summary_large_image` render sạch)*
  - **MDN HTTP Observatory:** **Grade `B+` (`80 / 100`, 11/12 passed)**
- **End-to-End Cloud ATS & Realtime Smoke (Verified on Live Browser + Supabase/Vercel Server Logs):**
  - **CV Vault (`private-cvs`):** Tạo CV PDF từ hồ sơ thành công (`200`), nộp đơn tạo snapshot bất biến (`GET 200` trên Supabase `storage_logs`), **0 lỗi** trên Vercel Runtime Logs.
  - **3-Pane ATS CV PDF `<iframe>` (`P1-08`):** Route `/api/workspace/[orgSlug]/applications/[id]/cv` trả `200 application/pdf`, `Content-Security-Policy: frame-ancestors 'self'`, `X-Frame-Options: SAMEORIGIN`, **0 lỗi CSP/console**.
  - **Realtime 1-1 Chat qua Custom OIDC (`P0-01`):** `/api/realtime/token` cấp `ES256` JWT (`200`), Supabase Edge Logs xác nhận WebSocket **`GET 101 Switching Protocols`**, trạng thái UI **"Trực tuyến"** (0 lỗi 401/403/RLS), gửi tin nhắn kích hoạt Supabase Realtime **`POST /api/broadcast 202` (`17ms`)** và hiển thị tức thì.

---

## Production Cutover (`v2` → `main` · `https://vnitjobs.me`) — `DONE (LIVE)`

Chính thức chuyển đổi Production **`https://vnitjobs.me`** từ Express v1 sang **VN.ITJobs v2** trên Vercel (`tuyen-dung-it`, `sin1`) + Supabase Cloud (`ap-southeast-1`) + Upstash Redis + Resend (`no-reply@vnitjobs.me`) + GitHub Actions Cron, vẫn giữ sẵn tag **`v1-final`** (`f546511`) và các biến env v1 legacy cho Instant Rollback.

### Các Hạng Mục Đã Hoàn Tất & Kiểm Chứng Live
- **Dọn DB & Storage Production:** Xóa sạch dữ liệu demo trên 38 bảng (`RESTART IDENTITY CASCADE`, bao gồm `jwks` để Production sinh cặp khóa `ES256` mới với `BETTER_AUTH_SECRET` production) & làm trống bucket `private-cvs` (`0` objects), giữ nguyên **44 IT `skills`**, 39 bảng schema và 39/39 RLS.
- **Email & Auth Production:**
  - Domain `vnitjobs.me` trên Resend (`ap-northeast-1`): **Verified** (`4/4` bản ghi DKIM/SPF/DMARC trên Vercel DNS, gửi từ `VN.ITJobs <no-reply@vnitjobs.me>`).
  - Google Cloud OAuth: đã thêm & xác nhận callback `https://vnitjobs.me/api/auth/callback/google` (giữ nguyên callbacks cũ).
  - Supabase Third-Party Custom OIDC: đã kích hoạt `https://vnitjobs.me` (`Enabled`), đọc trực tiếp `/.well-known/openid-configuration` & `/api/auth/jwks` (`ES256`).
  - Superadmin 2FA thật: kích hoạt TOTP 2FA (`two_factor_enabled = true`) + cấp quyền `platform_role = 'superadmin'`.
- **CI/CD, Cron & Runtime Env:** Đủ `22/22` Production env vars (`sensitive` cho toàn bộ secret), `framework = nextjs`, `nodeVersion = 24.x`, `sin1`; GitHub Actions `CRON_SECRET` đã đồng bộ và chạy thử trực tiếp `interview-reminders.yml` (run `#50075628999`, `success`, `{"ok":true,...}`).
- **Hotfix `P0-PROD-01` (Supavisor Transaction Pooler `:6543` Stability — `04a45d7`, `c2f5f72`, `eb9f5be` → merged to `main @ 3e8a0bc`):**
  - Chuyển runtime Drizzle pool từ `postgres@3.4.5` (mặc định `max_pipeline: 100` gây desync protocol & treo `ClientRead` trên Supavisor `:6543` khi vượt `max: 5`) sang **`pg@8.23.1` (`drizzle-orm/node-postgres`)** kèm strip `sslmode`/`uselibpqcompat`, `statement_timeout = 15s`, `query_timeout = 15s`, `pgPool.on("error")`, `0` import `postgres-js` còn sót trong `src/`.
  - Fix-the-Class: tuần tự hóa 11 khối `Promise.all([tx...])` trên cùng 1 `pg.Client` trong 6 service (bảo toàn 100% zero-deadlock lock ordering).
  - Tối ưu `getAdminModerationSummary()` từ `10 → 4` query bằng `COUNT(*) FILTER (WHERE ...)::int` (giữ nguyên SSOT `activeJobWhere(now)`).
  - **Local CI Gates (`eb9f5be`):** `pnpm lint:ci` (0w), `pnpm typecheck`, `pnpm test:ci` (**43/43 test files · 280/280 tests PASS**), `pnpm build` (**82 routes**) — exit `0`.
- **Bằng Chứng Live Production (`dpl_HEkChjFJnXMErz3ajzNL5cijmHAr`, `main @ 3e8a0bc`):**
  - **Live 2-Wave Concurrent Stress Probe (`https://vnitjobs.me`):** Wave 1 cold start **12/12 `HTTP 200`** (`946ms–2321ms`), Wave 2 warm pool **8/8 `HTTP 200`** (`124ms–349ms`: `/` `269ms`, `/api/health` `124ms` trả `{"status":"ok","database":"connected","redis":"upstash"}`), **0 timeout, 0 `503`**.
  - **Live `/admin` Superadmin 2FA:** Trả `HTTP 200`, hiển thị sắc nét `2FA Verified` + `superadmin` + 4 thẻ số liệu kiểm duyệt + Audit Logs, **0 console errors / 0 failed requests**.
  - **Database & Runtime Logs:** Supabase `pg_stat_activity` (`state <> 'idle'`) = **`0` query treo**; Vercel Runtime Logs (`dpl_HEkChjFJnXMErz3ajzNL5cijmHAr`, `error/warning/fatal`) = **`0` bản ghi lỗi**.

---

## v2.1 UI Redesign — Kinetic Tri-Tone (`Wave 1A` + `Wave 1B` + `Wave 2`) — `DONE (RELEASE GATE PASS)`

Nâng cấp toàn diện trải nghiệm thị giác theo chuẩn **`docs/v2/DESIGN.md` v2.1 (Kinetic Tri-Tone Dev-Native)**: Deep Carbon-Slate Hero (`#0B101B`) chuyển sang Architectural Zinc Light (`#FAFAFA` / `#FFFFFF` / `#E4E4E7`) với 3 trụ màu ngữ nghĩa **Signal Emerald (`#059669`/`#10B981`, CTA & Lương) · Electric Sky (`#0284C7`/`#38BDF8`, AI & Verified Domain) · Warm Coral (`#EA580C`/`#FB923C`, Cloud/Hot/Energy)**, cặp font `Bricolage Grotesque` + `Be Vietnam Pro` + `JetBrains Mono` (`tabular-nums`), `<BrandMark />` SVG, 5 trụ chuyển động GPU-only kèm nút Tạm dừng WCAG 2.2.2 & `@media (prefers-reduced-motion: no-preference)`.

| Sóng (Wave) | Phạm vi hoàn tất | Ghi chú nghiệm thu |
|---|---|---|
| **Wave 1A** — Design System, Kinetic Hero & Auth | Tokens CSS v2.1, `Bricolage Grotesque`, `<BrandMark />`, 5 Kinetic Motion Pillars (Interactive 3-tab Hero Stage, Dual Marquee + Pause, `motion-safe`, Auth Split-Screen & Brand Intro), `SiteHeader`/`SiteFooter` | 9 atomic commits (`bd30d60..b97bf85`), 4/4 CI PASS + Playwright Visual Audit 18/18 (`1440`/`1280`/`390`) |
| **Wave 1B + Option A Tri-Tone** — Public Discovery, Jobs, Companies, Salary & Copilot | Nâng cấp bảng màu Tri-Tone, `src/lib/brand-color.ts` monogram công ty, `/` Landing, `/search` FilterBar, `JobCard`, `/jobs/[slug]`, `/companies/*`, `/salary` thanh tỷ trọng Gross/Net 2026, `CopilotDrawer` Sky, `/opengraph-image` Tri-Tone | 6 atomic commits (`61ab520..05f438c`), 4/4 CI PASS + Playwright Visual Audit 15/15 & soi 16 ảnh Desktop/Mobile |
| **Wave 2** — App Shells, 3-Pane Mini-ATS, Admin Polish, 2FA QR & PWA Sync | Đồng bộ `CandidateShell`/`WorkspaceShell`/`AdminLayout` + `SignOutButton`, tối ưu 3-Pane ATS responsive `1024/1280/1440` (`0` overlap/clipping, khung CV giấy sáng), Admin Việt hóa sạch dev jargon, **Zero-Network 2FA QR SVG (`uqr@0.1.3`)**, `DropdownMenuItem asChild` (0 nested `<button><a>`), `manifest.webmanifest` & `offline.html`, diệt flake HMAC | 8 atomic commits (`5adc049..d753b14`) + E2E sync fix, Playwright Visual Audit 100% PASS |

### Bằng Chứng Nghiệm Thu Full Release Gate v2.1 (`v2`)
- `pnpm lint:ci` (`eslint . --max-warnings=0`): **PASS** (exit `0`, 0 errors, 0 warnings)
- `pnpm typecheck` (`tsc --noEmit`): **PASS** (exit `0`)
- `pnpm test:ci` (`vitest run`): **PASS** (exit `0`, **44/44 test files · 287/287 tests** — bao gồm unit test `two-factor-qr-ui.test.tsx` & deterministic HMAC tamper assertion)
- `pnpm build` (`next build`): **PASS** (exit `0`, `1361ms`, **82 App Router routes**, `11/11` static pages gồm `/opengraph-image`, 0 warnings)
- `pnpm test:e2e` (`playwright test`): **PASS** (exit `0`, **25/25 flows M1–M5, 0 retries, 2.8m**)

---

## v2.2–v2.3 Playful Startup Craft, Bespoke Duotone/Tech Icons & Unified Typography (`v2`) — `DONE (RELEASE GATE PASS)`

- **v2.2 Bright Kinetic Daylight + D1 Beta Showcase (`main @ f68c44f`):** Nâng Display sang `Plus Jakarta Sans`, chuyển Hero/Auth/CTA sang `.vn-daylight-hero` + `.vn-daylight-mesh`, bỏ nút `Tạm dừng` lộ thiên trên băng chuyền (giữ hover/focus-pause + `prefers-reduced-motion`), nạp dữ liệu mẫu hư cấu Beta Showcase minh bạch (`3` công ty, `9` tin IT, `0` mật khẩu mặc định, huy hiệu `Dữ liệu mẫu Beta`).
- **v2.3 Playful Startup Craft (`54f043b`..`7ad9c9a`):**
  - **Bố cục vui tươi kiểu Figma / Notion / Cal.com:** Split 2-column Asymmetric Hero (`PlayfulHeroHeadline` xoay cụm từ + nét gạch highlight vẽ tay, `PlayfulHeroStage` thẻ nổi + nút `Lưu thử` + 3 sticker nghiêng rAF mouse parallax), **4-Tile Interactive Pastel Bento Grid** (slider Gross→Net 2026 thật, chọn lịch PV `.ics ready`, mở AI Copilot `⌘K`, Blind Scorecard 1–5), lưới Job 2 cột (`layout="grid"`), chuyển `/companies` & `/salary` sang Bright Daylight header, gỡ bỏ `hero-product-stage.tsx` dư thừa.
  - **Option A Bespoke Duotone Ink-Sticker & Tech Brand Logos:** Tạo `src/components/icons/craft-icons.tsx` (4 sticker Bento 2 lớp, SLA Stopwatch, Fit Gauge Dial, La bàn lăng kính AI Copilot, Verified Seal dấu sáp răng cưa, 3 micro-SVG Remote / Bitexco TP.HCM / Tháp Rùa Hà Nội, logo Google 4 màu chuẩn) và `src/components/icons/tech-logos.tsx` (~20 logo tech thật cho Marquee, Hero, Skills & JobCard); dẹp sạch 100% `<Sparkles />` lặp lại & bỏ icon thừa trên Top Nav.
  - **Typography tiếng Việt tròn trịa & dễ thở:** Đồng bộ 100% `Plus Jakarta Sans` (`400–800`, `tabular-nums`, `letter-spacing: 0.008em`, `leading-[1.22–1.28]` cho tiêu đề tiếng Việt có dấu chồng), thêm weight `700` thật cho `JetBrains Mono` (chỉ giữ ở `⌘K`/`.ics`/slug), nâng sàn chữ nhỏ `11px → 12px`, thêm khoảng thở tiêu đề–phụ đề trên toàn bộ Card/Bento/Auth.

---

## v2.8 Company Map & Verified Anonymous Company Reviews (`v2`) — `DONE (RELEASE GATE PASS)`

Triển khai toàn diện tính năng **Bản đồ công ty zero-billing** và **Đánh giá công ty ẩn danh xác thực** với kiến trúc phòng thủ 4 mối đe dọa đối kháng (HR đối thủ & tự buff, thuê người giả làm ứng viên, ứng viên rớt/bị đuổi nói xấu cảm tính, và chống công ty lần dấu vết ghi thù) qua 4 Wave `/swarm` (**7 atomic commits** `be439bd..2a40c35`):

- **Database & Blind Vault (`39 → 42` bảng · 100% RLS):** Migration `0004_company_reviews_and_rls.sql` (dynamic `v_trgm_schema` GIN index chuẩn PM-008, zero-downtime `NOT VALID` → `VALIDATE` mở rộng `chk_reports_feedbacks_type` & `chk_ai_analysis_cache_type`), 3 bảng mới (`company_reviews`, `company_review_helpful_votes`, `reviewer_moderation_tokens`) không có FK tác giả tới `users`/`jobs`/`applications`, khóa cứng DB `CHECK` (cô lập track 3/5 tiêu chí, `abuse_escrow_token_hash IS NULL` khi `published`, `created_at` làm thô `00:00:00 UTC`), 3 Partial Unique HKDF-SHA256 Nullifiers (`REVIEW_PEPPER_SECRET` fail-fast ở Production), SSOT `publicVisibleReviewWhere(now)`.
- **Company Map Zero-Billing & Branch Override Fix:** `src/lib/google-maps.ts` (hỗ trợ URL & `<iframe src>` giải mã `&amp;`, khóa 4 host Google Maps, 0 `fetch()` SSRF, sửa bug ghim nhầm trụ sở trên job chi nhánh/Remote/`toan-quoc`), `<CompanyMapCard />` Click-to-Load Facade (`0 KB` 3P JS khi tải trang, nút Sao chép, Chỉ đường, Báo vị trí sai `wrong_company_location`), mở `frame-src` 4 host Google Maps trên `vercel.json` (giữ nguyên 4 rule PDF CSP), live preview trong `CompanySettingsForm`.
- **4-Threat Defense Engine, 7-Layer Anonymity & PDPL:** Conflict-of-Interest Guard (self + 90d removed HR + competitor HR 30d + Redis HR office `ipHash` overlap), 72h cooling-off toàn cục, 3 bậc chứng thực (gồm ATS `rejectApplication` recovery + 5 cổng `community_declared` với CV SHA-256 độc nhất), bộ lọc tên tiếng Việt có ngữ cảnh (`"Văn Hòa"` vs `"văn hóa"`), `pg_trgm >= 0.55` + burst fuse + Gemini `gemini-3.5-flash-lite` bounded (`attempts: 1`, fallback deterministic), điểm Bayesian nén logarit ($\kappa = 2.5$), 24h grace hold + lô xuất bản `02:00 UTC (+2..5d)`, Burn Receipt (`author_vault_hash = NULL`) + dọn PDPL `deleteCandidateAccount`, Q4 khóa 6 Portfolio Demo orgs & tắt JSON-LD `AggregateRating` trên toàn bộ showcase orgs, Server Actions hardening (`actions.ts` 1-arg → `service.ts`).
- **UI Công khai, `/candidate/reviews`, Admin 2FA `/admin/reviews`, Copilot & MCP:** Tích hợp `<CompanyReviewsSection />`, `<CompanyMapCard />`, Organization JSON-LD trên `/companies/[slug]`, badge điểm trên `/companies`, trang quản lý `/candidate/reviews`, hàng đợi kiểm duyệt 2FA `/admin/reviews` (kèm strike & `audit_logs`), đồng bộ `reviewSummary` trên Copilot & MCP.

### Đợt Vá Thanh Tra Độc Lập Red-Team v2.8 (Option A — 16/16 Hạng Mục · `5309925..f94ffed`)
- **`2 P0`:** (`P0-01`) Thêm `mode: "passive_ui"` trên `evaluateReviewEligibility` che banner `ALREADY_REVIEWED` khi đã Burn Receipt trên `/companies/[slug]` (giữ chặn cứng `409` lúc submit); (`P0-02`) Gỡ truy vấn bảng `invitations` khỏi `checkSelfOrgConflict` (chặn HR bịt miệng ứng viên qua lời mời `pending` và khôi phục 100% luồng Q2 cựu `hiring_manager`).
- **`5 P1`:** (`P1-01`) Khóa hạ quyền tạm `workspace.member_role_updated` (30d đối thủ / 90d nội bộ), yêu cầu thâm niên `>= 14` ngày cho cựu `hiring_manager` (`memberCreatedAt`), và cầu chì burst toàn cục `>= 3` bài/ngày UTC cho mọi `proofTier`; (`P1-02`) Làm thô UTC day cho `ai_analysis_cache` và xóa trắng `editableUntil` khi Burn/Withdraw/Retract/Moderate/Delete + cron hàng ngày; (`P1-03`) Làm thô mốc `cutoff24h`/`72h`/`30d` và khóa tuần tự `organizations FOR UPDATE` + chạy lại burst/trigram bên trong transaction chống TOCTOU race; (`P1-04`) Thêm bucket `review_edit` (`6/24h`) và đổi lỗi Gemini đã cấu hình sang fail-closed `pending_moderation` (`ai_unavailable_quarantine`); (`P1-05`) Bổ sung kiểm tra Org active, Conflict-of-Interest và Strike cooldown 30d cho `updateMyReviewAction`.
- **`8 P2` & `1 P3`:** (`P2-01`) PDPL `deleteCandidateAccount` xóa trắng `abuseEscrowTokenHash`; (`P2-02`) Ưu tiên `x-vercel-forwarded-for` và chuyển Redis IP văn phòng sang Sorted Set TTL từng org; (`P2-03`) Thêm cờ mềm `self_hr_ip_overlap` và gỡ `riskFlags` khỏi phản hồi client `actions.ts`; (`P2-04`) Đổi `moderateReviewAction` sang allowlist trường tường minh (chống bơm `now`), mở rộng Anti-Doxxing 2 chiều và khóa `FOR UPDATE` trần `5` report/30d DN; (`P2-05`) Sửa `branch_override` khi `org.citySlug` là `null`/`toan-quoc` + strip `(Remote toàn quốc)` khỏi query Maps; (`P2-06`) Gỡ GIN index `idx_company_reviews_norm_body_trgm` dư thừa khỏi `0004_company_reviews_and_rls.sql`; (`P2-07`) Bọc `React.cache` cho `getPublicCompanyBySlug` và đẩy phân trang `getCompanyReviewsPageData` xuống SQL; (`P2-08`) Việt hóa sạch raw `snake_case` trên `/admin/reviews` & `/admin/reports` + đếm đủ `"in_review"`; (`P3-01`) Hiển thị `reviewSummary` trên Copilot Card, nối key `map.*` + `<NavReviewsCraftIcon />` Admin và dọn `font-mono`/`uppercase` tiếng Việt.

### Bằng Chứng Nghiệm Thu Full Release Gate v2.8 (`v2 @ f94ffed`)
- `pnpm db:migrate` (chạy lặp idempotent trên local Postgres): **PASS** (`42/42` bảng RLS, `idx_company_reviews_norm_body_trgm` không còn tồn tại)
- `pnpm lint:ci` (`eslint . --max-warnings=0`): **PASS** (exit `0`, 0 errors, 0 warnings)
- `pnpm typecheck` (`tsc --noEmit`): **PASS** (exit `0`)
- `pnpm test:ci` (`vitest run`): **PASS** (exit `0`, **61/61 test files · 464/464 tests** — gồm `17` test Google Maps, `16` unit test Crypto/Scoring/Content Guard, và `24` Red-Team PostgreSQL integration tests trong `v28-reviews-defense.test.ts`)
- `pnpm build` (`next build`): **PASS** (exit `0`, **90 App Router routes**, 0 errors)
- **Production Cutover LIVE (`main @ 1aa2009`, `dpl_9AyoacMN9b87NoH7yUhRfHzcgmes`, `READY` trong `91s`, `sin1`, aliased `vnitjobs.me` / `www.vnitjobs.me`):**
  - Vercel Env: đã nạp `REVIEW_PEPPER_SECRET` (`sensitive`, `production`).
  - Supabase Cloud (`hfgtywnktevcdicyhosr`): đã chạy `0004_company_reviews_and_rls` + đồng bộ `drizzle.__drizzle_migrations` (`5/5`), kiểm chứng **`42/42` RLS**, `gin_remaining: 0`, `2/2` CHECK `VALID`.
  - Live Smoke `https://vnitjobs.me`: `/api/health` `200` (`database: connected, redis: upstash`), `/companies` `200` (4 Google Maps hosts trong CSP `frame-src`, `robots: null`), `/companies/vng-corporation` & `/companies/momo` `200` (Map Facade 0 eager `<iframe>`, Q4 Demo Lock hiện, `AggregateRating` ẩn), `/candidate/reviews` & `/admin/reviews` `307` → `/auth/sign-in` + `X-Robots-Tag: noindex, nofollow`, `/search` & `/jobs/viettel-middle-ai-llm-python` `200`, `POST /api/ai/copilot` `200` (`ok: true`).
  - Vercel Runtime Logs (`error`/`fatal`): **`0` lỗi**.

---

## v2.8.2 Admin Full Audit Remediation (`v2` → `main` LIVE, Option `A · A · A` — `0` DB Migration) — `DONE (LIVE)`

Xử lý dứt điểm toàn bộ **`2 P0 · 6 P1 · 5 P2 · 1 P3`** từ phiên Audit Toàn diện Luồng Quản trị (`/admin/*`, 3 phân luồng + Ma trận Tác động Chéo 15 hành động) qua `/swarm` 3 giai đoạn + polish trạng thái `moderation_frozen` cho cả 2 khung chat read-only (`16` atomic commits `4d849eb..8e8f5ee` trên `v2`, `0` xung đột merge):

- **`2 P0`:**
  - `P0-01`: `getPublicJobBySlug` loại trừ tin bị Admin tạm ẩn (`status = 'paused' AND paused_by_employer = false`), đóng đồng loạt `/jobs/[slug]` (`404`), AI Copilot `get_job_details`, và MCP `get_job_details`.
  - `P0-02`: `unbanOrganization` chỉ gọi `reactivateEligibleOrgJobs` khi `restoredStatus === "verified"`, giới hạn số tin mở lại theo `GREATEST(0, free_active_job_limit - active_count)`.
- **`6 P1`:**
  - `P1-01` & `P2-02b`: Khóa chặt state-machine và thứ tự khóa toàn cục `organizations FOR UPDATE` → `jobs FOR UPDATE` (`ORDER BY id ASC`, tuần tự PM-011) trên cả 8 hàm `moderation.ts`; xóa `moderationReason` khi duyệt tin (`note` nội bộ chỉ lưu `audit_logs.metadataJson`); tự pause tin `published` khi hạ `verified` → `rejected`.
  - `P1-02` & `P2-06d`: Khóa cứng `submitContactFeedbackSchema` đúng 5 loại góp ý `/contact` (bỏ `targetType`/`targetId`), tách `insertReportFeedbackRecord` nội bộ cho `reportWrongCompanyLocationAction` kèm `requireSession` chặn `users.bannedAt`, chuẩn hóa `extractTrustedClientIp`.
  - `P1-03` (Soft Freeze): Đóng băng 8 luồng In-Flight (`respondToOffer("accept")`, `selectInterviewSlotOption`, `requestRescheduleInterviewRound`, cron `claimAndSendReminderWindow` có rollback PM-004, `GET /api/interviews/[roundId]/ics`, `sendCandidateApplicationMessage` trước DB & Realtime broadcast, `swapApplicationCv` trước `copyPrivateObject`, `generateCandidateInterviewPrep`) trong khi vẫn giữ mở `withdraw` & `decline`; thêm banner Soft Freeze cho Ứng viên và hiển thị `banReason` cho HR trên `/workspace` + màn `403`.
  - `P1-04` (Transactional Email): Gửi email tiếng Việt qua Resend (`await Promise.allSettled` hậu commit) cho cả 8 quyết định kiểm duyệt org/job; mở rộng thông báo `suspendOrganization` tới cả `recruiter`/`hiring_manager` với `actionUrl: "/workspace"`.
  - `P1-05` (Alias-Aware Skills): Mở rộng `buildSearchWhereConditions` (`/search`, `/api/v1/jobs/search`, `job_alerts`), `getSkillBySlug`, và `searchAnonymizedTalentPool` khớp `aliases`; trả `308 permanentRedirect` trên `/viec-lam-it/[slug]` & `/viec-lam-it/[slug]/[city]`; `updateSkill` tự đẩy slug/tên cũ vào `aliases`.
  - `P1-06` & `P2-06a`: Chặn `updateWorkspaceJob` trên tin `closed_*`; cho HR sửa và bấm `"Gửi kiểm duyệt lại"` (`pending_moderation`) đối với tin bị Admin ẩn; `adminRestoreJob` & `reactivateEligibleOrgJobs` quét lại scam khi `contentHash` thay đổi; ẩn nút `"Mở lại tin"` trên tin bị Admin ẩn.
- **`5 P2` & `1 P3`:** `React.cache` cho `getAdminModerationSummary`, bắt PG `23505` trong skill ops, phân trang & tìm kiếm server-side cho `/admin/organizations`, `/admin/jobs` (`DISTINCT ON (job_id)`), `/admin/skills`, hiển thị `ipHash`/`userAgent` forensics + 4 action tiếng Việt (`job.publish`...) + lọc tiếng Việt + `+07:00` trên `/admin/audit-logs`, đồng bộ `skills.jobs_count_cached` & `revalidatePath`, tự đóng report `review_violation` khi `reject`/`hide` review + không lộ `moderationNotePlain` khi `approve`/`restore`, sửa quota bar `limit = 0`, chuẩn hóa `base32:` cho `SEED_ADMIN_TOTP_SECRET`, và dọn sạch 5 điểm UI/copy `P3-01`.

### Bằng Chứng Nghiệm Thu Full Release Gate & Production LIVE v2.8.2 (`v2 @ 8e8f5ee` → `main @ 8fed6e2`)
- `pnpm lint:ci`: **PASS** (`0` errors, `0` warnings)
- `pnpm typecheck`: **PASS** (`0` errors)
- `pnpm db:seed`: **PASS** (idempotent với `base32:` TOTP secret)
- `pnpm test:ci`: **PASS** (**63/63 test files · 485/485 tests**, `0` failed, `0` flakes — gồm `12` unit + `9` PostgreSQL integration tests mới cho `v2.8.2`, gồm test `readOnlyReason: "moderation_frozen"`)
- `pnpm build`: **PASS** (`2.3s` compile, `12/12` static pages, `0` errors)
- Live Playwright Local (`http://localhost:3000`): Đăng nhập Admin 2FA thật bằng RFC 6238 `OTPAuth.Secret.fromBase32(SEED_ADMIN_TOTP_SECRET)` PASS; `7/7` trang Admin × `3` viewport (`1440×900`, `1280×720`, `390×844`) đạt `0` console/page/network errors & `0` overflow; xác minh sống `P0-01` (`404`), `P1-03` (Soft Freeze banner + HR `banReason`), `P1-05` (`308` `/viec-lam-it/golang` → `/viec-lam-it/go`), `P1-06` (`Gửi kiểm duyệt lại`), `P2-04` (`0` badge `job publish` + forensics `IP Hash`/`User-Agent`).
- **Production Cutover LIVE (`main @ 8fed6e2`, `dpl_CKhCQNPK5zWXuMT38xKmgSAHCQ6g`, `READY`, `sin1`, `0` DB migrations, aliased `vnitjobs.me` / `www.vnitjobs.me`):**
  - Live Smoke `https://vnitjobs.me` (**9/9 PASS**): `/api/health` `200` (`database: connected, redis: upstash`), `/` `200`, `/search?skill=golang` `200`, `/viec-lam-it/golang` **`308`** → `/viec-lam-it/go`, `/companies` `200`, `/companies/vng-corporation` `200`, `/contact` `200`, `/admin` `307` → `/auth/sign-in?next=%2Fadmin` + `X-Robots-Tag: noindex, nofollow`, `POST /api/ai/copilot` (`"Tìm việc Golang ở TP.HCM"`) `200` (`ok: true`, trả đúng job Go của MoMo qua alias search).
  - Vercel Runtime Logs (`error`/`fatal` trên `dpl_CKhCQNPK5zWXuMT38xKmgSAHCQ6g`): **`0` lỗi**.

---

## v2.9-A Admin AI Suite & Security Hardening (`v2` · Option `A · A · A` — `0` DB Migration) — `DONE (LIVE)`

Triển khai qua `/swarm` 3 giai đoạn không xung đột (`9` atomic commits `0d01a5b..33b2958` trên nhánh `v2`, `0` DB migrations, giữ nguyên `42/42` RLS):

- **Nền tảng Bảo mật AI Admin & 4 Bản vá Hardening:**
  - `pii-redactor.ts` & `ai-security.ts`: bổ sung `extractPreRedactionSignals`, `detectAdminPromptInjection` (có dấu, không dấu, zero-width & JSON-quoted keys `e5c09e6`), `redactAdminAiText` (MST-safe `[TAX_CODE_REDACTED]`, STK `[BANK_ACCOUNT_REDACTED]`, SĐT VN chuẩn không băm nhầm MST `010xxxxxxx`, tách `[TELEGRAM_LINK_REDACTED]`/`[ZALO_LINK_REDACTED]`/`[DEV_PROFILE_LINK]`), `scrubAdminAiOutput({ stripExternalUrls: true })` chống tiêm link phishing vào email Resend.
  - `rate-limit.ts` & `ai-cache.ts`: thêm bucket `ai_admin_assist` (`40/1h`) & `job_report` (`5/1h`); cache Upstash Redis 24h fail-open xử lý an toàn auto-`JSON.parse` + bounded memory fallback, không poison-cache fallback.
  - **4 Hardening:** (1) Chặn `DISPOSABLE_EMAIL_DOMAINS` trong Verified Domain OTP (`isFreeWebmailDomain` + `matcher.ts`); (2) Nâng `scam-moderation.ts` dùng `stripUntrustedTag` fixed-point + `redactAdminAiText` + `detectAdminPromptInjection` sàn `>= medium` + cờ `forceRefresh` ghi DB khớp `contentHash`; (3) Khóa `JOB_REPORT_TYPES` (4 loại) + bucket `job_report` + dedup report mở trong `reportJobAction`; (4) Chuyển `/admin/reviews?id=` sang SQL `WHERE id = $1` và gắn `&type=review_violation&targetId=` trên link `"X báo cáo mở"`.
- **Top 3 Tính năng AI Admin (On-Demand Gemini Lite `12s`, `store: false`, Human-in-the-Loop) & Q2 Auto/Bulk Close:**
  - **#1 `/admin/reports`:** Tầng 0 SQL gom cụm cùng mục tiêu, xem trước nội dung đích tại chỗ, badge `"Người báo cáo là HR/cựu HR"`, tín hiệu tiền đỏ + AI đối chiếu 2 chế độ (`targeted` & `untargeted_contact`) + chèn ghi chú 1-click + **Q2:** tự động đóng report `scam_job`/`spam_company` khi reject/hide job hoặc suspend org + nút **Đóng hàng loạt báo cáo cùng mục tiêu** (`bulkUpdateReportsByTarget`, ACID `ORDER BY id ASC FOR UPDATE` + `audit_logs`).
  - **#2 `/admin/organizations`:** Tầng 0 batch SQL phát hiện **Multi-Org Shell Farm** (`idx_members_user_id`), trùng MST, domain rác/webmail, đối chiếu apex domain `.com.vn` mức `warning` + On-Demand KYB AI Brief (zero-PII, zero-SSRF, `pg_trgm >= 0.55` mạo danh thương hiệu, kẹp `maxAdminRiskLevel`).
  - **#3 `/admin/organizations`, `/admin/jobs`, `/admin/reviews`:** `<AdminReasonAssistBar />` (Preset Chips `0` token + AI soạn lý do trung lập chặn URL ngoài, chỉ chèn `<Input>`), nhãn **"Chất lượng JD (tham khảo)"** (`lintJdQuality`) tách biệt với Rủi ro lừa đảo + nút **Quét lại AI an toàn** (`rescanJobScamAction` & `rescanReviewAiAction` Blind Vault monotonic merge giữ nguyên cờ IP/burst/trigram, `status`, `floorToUtcDay`, `issueStrike` mặc định `false`).

### Bằng Chứng Nghiệm Thu Full Release Gate & Production LIVE v2.9-A (`v2 @ a404fea` → `main @ 5959843`)
- `pnpm lint:ci`: **PASS** (`0` errors, `0` warnings)
- `pnpm typecheck`: **PASS** (`0` errors)
- `pnpm test:ci`: **PASS** (**66/66 test files · 506/506 tests**, `0` failed, `0` flakes — thêm `11` unit security tests, `6` unit UI + zero-`<Sparkles`/zero-emoji checks, và `4` real-PostgreSQL integration suites trong `v29a-admin-ai-and-hardening.test.ts`)
- `pnpm build`: **PASS** (`4.9s` compile, `12/12` static pages, `0` errors)
- Kiểm tra bất biến `0` DB migration: `git diff 1c6db17..HEAD -- drizzle src/db/schema AGENTS.md` = **`0` dòng**.
- Local Browser Preview (`http://localhost:3000`, Admin 2FA + Gemini AI thật trên Desktop `1440×900` & Mobile `390×844`): **PASS 4/4 trang** (`/admin/organizations` KYB AI `1.66s` + Preset/Reason Drafter `1.83s`; `/admin/jobs` tách JD Quality + Quét lại AI `1.07s` + Reason Drafter `1.58s`; `/admin/reports` cụm 2 báo cáo + `<details>` + 2 chế độ AI đối chiếu `3.76s`/`4.19s` + Chèn ghi chú + Bulk Close UI; `/admin/reviews` Quét lại AI văn bản `1.23s` + `issueStrike` mặc định `false` + Preset/Reason Drafter `3.21s` + deep-link filter), `0` console/hydration/HTTP 5xx errors, `0` overflow.
- **Production Cutover LIVE (`main @ 5959843`, `dpl_HayUY9FSergmSgub1rYGmzPcZEAu`, `READY`, `sin1`, `0` DB migrations, aliased `vnitjobs.me` / `www.vnitjobs.me`):**
  - Live Smoke `https://vnitjobs.me` (**11/11 PASS**): `/api/health` `200` (`database: connected, redis: upstash`), `/`, `/search`, `/companies`, `/contact` `200`, 5 route `/admin{,/reports,/organizations,/jobs,/reviews}` `307` → `/auth/sign-in` + `X-Robots-Tag: noindex, nofollow`, `POST /api/ai/copilot` `200` (`ok: true`, `in_domain`).
  - Vercel Runtime Logs (`error`/`fatal` trên `dpl_HayUY9FSergmSgub1rYGmzPcZEAu`): **`0` lỗi**.

---

## v2.9-UI Admin Compact Queue Tables & Side Drawers (`v2` → `main` LIVE · Option A — `0` DB Migration) — `DONE (LIVE)`

Thiết kế lại 4 màn hình kiểm duyệt Admin (`/admin/organizations`, `/admin/jobs`, `/admin/reviews`, `/admin/reports`) từ danh sách thẻ dài nhiều chữ sang **Compact Queue Table (5 cột trên Desktop, thẻ gọn 2–3 dòng trên Mobile) + Side Drawer** chuẩn Modern Web Guidance & `docs/v2/DESIGN.md`, giữ nguyên 100% logic nghiệp vụ, RBAC, 2FA, Blind Vault và tính năng AI `v2.9-A` (`6` atomic commits `06441c3..6ce08ec` qua `/swarm` 3 Wave, `0` DB migrations):

- **Shared Primitives & Fixed-Chrome Sheet (`06441c3`):**
  - `src/components/ui/sheet.tsx`: bổ sung prop tùy chọn `layout?: "scroll" | "fixed-chrome"` (mặc định `"scroll"` giữ tương thích ngược; `"fixed-chrome"` ghim cố định `SheetHeader`/`SheetFooter` và cuộn mượt thân Drawer).
  - `src/features/admin/components/admin-queue-primitives.tsx`: bộ nguyên thủy dùng chung (`AdminInfoToggletip` thay các banner xanh dài thường trực, `AdminQueueFilterBar`, `AdminQueueTargetBanner`, `AdminQueueTableRegion`, `AdminCompactRiskPills`, `AdminDrawerNavControls` kèm phím tắt `Alt+ArrowUp`/`Alt+ArrowDown`, `AdminQueuePagination`, `AdminFeedbackBanner`).
- **4 Hàng đợi Kiểm duyệt Gọn & Option A Risk-Gated Quick Approve (`24d6ad2`, `e1a5f01`, `78ec285`, `03e60ea`):**
  - `/admin/organizations`: thu gọn bảng 5 cột, ẩn banner mở khóa vào Toggletip `(?)`, ẩn các pill hạn mức mặc định `5/10/10` (chỉ hiện badge `Quota tùy chỉnh` khi khác chuẩn), mở **Option A** duyệt nhanh 1 chạm cho hồ sơ sạch (`0` rủi ro high/critical + URL an toàn), khóa sang `Xem & xử lý` → `OrgDetailDrawer` (KYB AI, hạn mức, Preset/Reason Drafter, từ chối/khóa) cho hồ sơ có rủi ro.
  - `/admin/jobs`: thu gọn bảng 5 cột, tách rõ nhóm `Đánh giá rủi ro lừa đảo` và `Chất lượng JD (tham khảo)` trong `JobDetailDrawer`, mở **Option A** duyệt nhanh 1 chạm cho tin `pending_moderation` rủi ro thấp không bị override, buộc mở Drawer với tin rủi ro cao hoặc đã bị chặn tự động.
  - `/admin/reviews`: thay banner Blind Vault 4 dòng bằng Toggletip `(?)` và gom 9 chip lọc cờ rủi ro ngang thành 1 `<select>` gọn; mở **Option A** duyệt nhanh 1 chạm cho bài sạch (`0` cờ rủi ro & `0` báo cáo mở), giữ `issueStrike` mặc định `false` và bảo vệ Blind Vault tuyệt đối trong `ReviewDetailDrawer`.
  - `/admin/reports`: thu gọn bảng 5 cột theo mục tiêu + nhóm gom cụm báo cáo + badge `"Người báo cáo là HR/cựu HR"`, đưa toàn bộ AI đối chiếu, xem trước đích, cập nhật từng báo cáo và đóng hàng loạt vào `ReportDetailDrawer` (không tự mở Drawer khi vào `?targetId=` để Admin nhìn trọn cụm báo cáo trước).
- **Cập nhật 5 bộ Unit Test & 2 E2E Specs (`6ce08ec`):** bổ sung assertion kiểm chứng Option A risk-gating (Shell Farm org, High-risk/`deterministicOverride` job, flagged/reported review không lộ nút Quick Approve ngoài hàng) và mở rộng kiểm tra tĩnh zero-`<Sparkles />`/zero-emoji cho toàn bộ 5 file UI mới.

### Bằng Chứng Nghiệm Thu Full Release Gate & Production LIVE v2.9-UI (`v2 @ 424cfca` → `main @ 36be5b0`)
- `pnpm lint:ci` (`eslint . --max-warnings=0`): **PASS** (`0` errors, `0` warnings)
- `pnpm typecheck` (`tsc --noEmit`): **PASS** (`0` errors)
- `pnpm test:ci` (`vitest run`): **PASS** (**66/66 test files · 509/509 tests**, `0` failed)
- `pnpm build` (`next build`): **PASS** (`4.4s` compile, `12/12` static pages, `0` errors)
- Bất biến schema: `git diff 2a6a8c7..HEAD -- drizzle src/db/schema AGENTS.md` = **`0` dòng**.
- **Production Cutover LIVE (`main @ 36be5b0`, `dpl_FbeDzefXQpoYe12Q3huZzH5VforY`, `READY` trong `86s`, `sin1`, `0` DB migrations, aliased `vnitjobs.me` / `www.vnitjobs.me`):**
  - Live Smoke `https://vnitjobs.me` (**11/11 PASS**): `/api/health` `200` (`database: connected, redis: upstash`), `/`, `/search`, `/companies`, `/contact` `200`, 5 route `/admin{,/organizations,/jobs,/reviews,/reports}` `307` → `/auth/sign-in` + `X-Robots-Tag: noindex, nofollow`, `POST /api/ai/copilot` `200` (`4.45s`, `ok: true`, `in_domain`, trả việc làm React thật).
  - Vercel Runtime Logs (`error`/`fatal` trên `dpl_FbeDzefXQpoYe12Q3huZzH5VforY`): **`0` lỗi**.

---

## v2.9-B Admin Users Management, `superadmin` RBAC & Zero-Polling Notification Bell (`v2` → `main` LIVE · Option `A · A` — `0` DB Migration) — `DONE (LIVE)`

Triển khai qua `/swarm` 3 Wave không xung đột + bản vá CSS `<select>` bắt qua Local Preview (`5` atomic commits `c5720b6..efd7785` trên nhánh `v2`, `0` DB migrations, giữ nguyên `42/42` RLS & ngân sách `<= 4` truy vấn song song PM-011):

- **Nền tảng Bảo mật Phiên & Phân quyền `superadmin` (`c5720b6`, `302f70c`):**
  - `src/features/auth/guards.ts`: thêm `requireSuperAdmin()` (bắt buộc `platformRole === "superadmin"` + `twoFactorEnabled === true`).
  - `src/lib/auth.ts`: thêm `clearUserSessionRevocationStamp()` và `databaseHooks.session.create.before` chặn đăng nhập mới trên cả Email/Password, OTP, 2FA và Google OAuth với tài khoản `bannedAt !== null || deletedAt !== null` (`403 ACCOUNT_SUSPENDED` / `ACCOUNT_INACTIVE`) trước khi tạo phiên Redis.
  - `/admin/users`: bảng quản lý người dùng gọn 5 cột (Desktop) / thẻ (Mobile) + `UserDetailDrawer` (`layout="fixed-chrome"`), khóa chống tự thao tác (`400`), khóa `admin` không được khóa/đổi quyền `admin`/`superadmin` (`403`), bảo vệ **Last Active Superadmin** (`409`) bằng khóa đơn `ORDER BY id ASC FOR UPDATE` (tuần tự PM-011), thu hồi phiên tức thì (`await revokeUserSecondarySessions`), gửi email thông báo & ghi `audit_logs`.
  - `/admin/skills`: khóa 2 thao tác SEO phá hủy (`deleteSkillAction`, `mergeSkillsAction`) chỉ dành cho `superadmin`, vẫn mở tạo/sửa kỹ năng cho `admin` thường.
- **Zero-Polling Notification Bell (`971c8c4` — Option `Q1 = A`):**
  - API `GET /api/notifications`, `PATCH /api/notifications/[id]/read`, `POST /api/notifications/read-all`: `requireSession()`, rate-limit `notifications_api`, khóa IDOR `WHERE id = $1 AND user_id = $2`, CSRF `isOriginAllowed` cho mutation, `Cache-Control: private, no-store`, keyset pagination & `sanitizeNotificationActionUrl` chống open-redirect/XSS.
  - `<NotificationBell />` gắn đồng bộ vào 3 shell (`CandidateShell`, `WorkspaceShell`, `AdminLayout` tuần tự sau `getAdminModerationSummary()`): SSR `unreadCount`, lazy fetch khi mở popover, `visibilitychange` throttle `60_000ms`, **0 `setInterval`**, đóng `Escape` & trả focus về nút chuông, responsive Mobile `390px` không tràn ngang.
- **Fix-the-Class Native `<select>` (`efd7785`):** đổi `block` → `flex items-center` trên 3 hằng số `ADMIN_FILTER_SELECT_CLASS` / `SELECT_CLASS` (`admin-queue-primitives.tsx`, `job-form.tsx`, `company-settings-form.tsx`) sửa triệt để lỗi rớt mũi tên `▼` xuống mép dưới trên Chromium.

### Bằng Chứng Nghiệm Thu Full Release Gate & Production LIVE v2.9-B (`v2 @ f8dd88e` → `main @ 50651e8`)
- `pnpm lint:ci` (`eslint . --max-warnings=0`): **PASS** (`0` errors, `0` warnings)
- `pnpm typecheck` (`tsc --noEmit`): **PASS** (`0` errors)
- `pnpm test:ci` (`vitest run`): **PASS** (**69/69 test files · 521/521 tests**, `0` failed, `0` flakes — gồm 3 suite mới `v29b-admin-users-rbac.test.ts` test race `Promise.all` last-superadmin & thu hồi Redis + chặn re-login `403`, `v29b-notifications-api.test.ts` test IDOR/CSRF/XSS, `v29b-admin-users-and-notifications-ui.test.tsx`)
- `pnpm build` (`next build`): **PASS** (`3.0s` compile, `12/12` static pages, `0` errors)
- Bất biến schema: `0` DB migrations (`drizzle/`, `src/db/schema/` không đổi).
- Local Browser Preview (`http://localhost:3000`, Superadmin 2FA trên Desktop `1440×900` & Mobile `390×844`): **PASS** `/admin`, `/admin/users` (bảng, Drawer chi tiết, nút `<select>` thẳng hàng sau `efd7785`), `/admin/skills`, `/candidate/applications`, `<NotificationBell />` (`0` polling trước khi click, lazy `GET /api/notifications?filter=all` `200`, `Escape` trả focus, Mobile popover `12px..363.2px <= 390px`), `0` console/hydration/HTTP 5xx errors, `0` horizontal overflow.
- **Production Cutover LIVE (`main @ 50651e8`, `dpl_Aaf3gN9L4er2LNDsvpDCesjUvSy5`, `READY` trong `82s`, `sin1`, `0` DB migrations, aliased `vnitjobs.me` / `www.vnitjobs.me`):**
  - Live Smoke `https://vnitjobs.me` (**13/13 PASS**): `/api/health` `200` (`database: connected, redis: upstash`), `/`, `/search`, `/companies`, `/contact` `200`, `/admin`, `/admin/users`, `/admin/skills`, `/candidate` `307` + `X-Robots-Tag: noindex, nofollow`, `GET /api/notifications` `401` + `Cache-Control: private, no-store`, `POST /api/notifications/read-all` (`evil.example` → `403` CSRF, same-origin unauth → `401`, đều `private, no-store`), `POST /api/ai/copilot` `200` (`ok: true`).
  - Vercel Runtime Logs (`error`/`fatal` trên `dpl_Aaf3gN9L4er2LNDsvpDCesjUvSy5`): **`0` lỗi**.

---

## v2.10 Hardening, Concurrency Resilience & HR Portfolio Release (`v2` → `main` LIVE — `0` DB Migrations) — `DONE (LIVE)`

Triển khai toàn bộ **4/4 `P1` · 16/16 `P2` · 7/9 `P3`** từ phiên Thanh tra Độc lập 360° qua `/swarm` 4 track song song không trùng file (`v210-security-ai`, `v210-concurrency-cron`, `v210-ui-a11y`, `v210-portfolio-docs` + `v210-verifier`, `0` DB migrations):

- **Track 1 — Security, Auth Revocation & AI Safety (`4b5d3bf`, `b6c51d3`, `688107c`, `ad243e0`, `2d471a6`):**
  - **4-Layer Zero-Migration `cookieCache` & JWT Revocation (`P1-02`):** `disableSettingJwtHeader: true` + `async jwt.definePayload` đọc `platformRole`/`bannedAt`/`deletedAt` trực tiếp từ Postgres; Public Allowlist trên `/api/auth/[...all]` chặn `POST /api/auth/update-user` & mọi route có phiên kèm `Set-Cookie` hết hạn 4 cookie; `requireSession()` ép kiểm tra authoritative `disableCookieCache: true` khi `updatedAt`/role/Redis stamp lệch; gỡ `clearUserSessionRevocationStamp` khỏi `unbanUser` (cookie trước khi ban chết ngay, đăng nhập mới sau unban chạy tức thì).
  - **AI Safety & SSOT HTTP (`P1-03`, `P2-04/05/08/13`, `P3-01/04/08`):** Khóa strict slug regex + DB-verified `<page_context>` bên trong `<untrusted_data>` cho Career Copilot, chặn bypass `previousInteractionId` khi `store=false`; gom `src/lib/csrf.ts` (sửa `403` CV upload trên Preview) & `src/lib/http-body.ts` (`16 KB` `413 PAYLOAD_TOO_LARGE` cho `/api/ai/copilot`); thêm `isNull(users.bannedAt)` + strip tag trên `hr-message-drafter.ts` & `interview-prep.ts`; `stripExternalUrls: true` + cache-hit re-scrub ở `ai-org-kyb.ts`; `Cache-Control: private, no-store` cho `/api/alerts/unsubscribe`.
  - **Upstash Redis Resilience (`P2-06`):** Timeout `2500ms` + `try/catch` fail-open sang in-memory có trần `10_000` entries cho `redis.ts`, `rate-limit.ts`, và `auth.ts`.
- **Track 2 — Concurrency, Locking & Cron Reliability (`93b0766..9b89bab`):**
  - **Last Superadmin Self-Delete Guard (`P1-01`, `P3-09`):** Khóa `ORDER BY id ASC FOR UPDATE` bảo vệ `409 LAST_SUPERADMIN_PROTECTED` & xóa bảng `notifications` trong `deleteCandidateAccount`.
  - **Zero-Deadlock Slot Release (`P2-02`):** Gom SSOT `releaseBookedSlotsOrdered(tx, roundIds)` (`ORDER BY id ASC FOR UPDATE`) cho cả 4 luồng nhả slot + sắp xếp khóa `activeApps`.
  - **PM-011 Pool Budget `<= 4` (`P2-01`), PM-004 Cron (`P2-03`) & Reports Count (`P2-12`):** Tách batch `<= 4` ở 7 điểm nóng (`account-ops`, `companies/[slug]`, `eligibility`, `load-ats-workspace-data`, `candidate/applications/[id]`, `applications/{queries,service}`, `candidate`); atomic claim + rollback cho `dispatchDueJobAlerts`; keyset cursor chống starvation & `404` idempotent cho `purgeExpiredRejectedCvs`; `openReportsCount` đếm cả `"open"` & `"in_review"`.
- **Track 3 — UI Craft, A11y & Dead Code (`7519621..8489f58`, `41cdea7`):**
  - Gỡ `openGraph.url: "/"` khỏi root `src/app/layout.tsx` (`PM-001`) + `sanitizeEnvString`; sửa dứt điểm double-chevron `<select>` Hero & ATS (`P2-16`); thêm semantic `<h1>` cho 5/5 `/auth/*` & `/applicants`, sửa lặp `<title>` Auth và mất `| VN.ITJobs` trên `/admin/*`, sửa cắt badge `"Hồ sơ ứng viên"` mobile `390px` (`P2-10`); bỏ `"(0 token)"` & `"Aliases:"` (`P2-14`), `whitespace-nowrap` pill `"Đang hiển thị"` (`P3-06`), fail-closed `canManageDestructiveSkills = false` (`P3-07`); xóa 4 dead files (`P2-08`).
- **Track 4 — Portfolio Facade, Docs & Guardrails (`9f0e7d7..289a5cf` + fresh v2 screenshots):**
  - Viết lại `README.md` (112 dòng, 100% Engineering English, `./public/icon.svg`, 4 ảnh v2 chụp mới) & `SECURITY.md`, xóa 4 docs v1 & 5 ảnh v1 (`P1-04`); đồng bộ `AGENTS.md` (`42` bảng), `docs/v2/*`, bỏ Redis TCP thừa ở `docker-compose.yml` & bổ sung `.env.example` (`P2-09/15`); xóa rò rỉ đường dẫn local khỏi `architecture.guard.test.ts` & siết đủ 5 rule (`P2-07/11`).

### Bằng Chứng Nghiệm Thu Full Local Gate & Production LIVE v2.10 (`v2 @ 22c8925` → `main @ 57a47df`)
- `pnpm lint:ci`: **PASS** (`0` errors, `0` warnings)
- `pnpm typecheck`: **PASS** (`0` errors)
- `pnpm test:ci` (PostgreSQL 16 thật): **PASS** (**73/73 test files · 552/552 tests**, `0` failed, `0` flakes — gồm `v210-security-ai-hardening.test.ts` `8/8`, `v210-concurrency-cron-hardening.test.ts` `4/4`, `rate-limit-redis-resilience.test.ts` `7/7`, `architecture.guard.test.ts` `10/10`, `v29b-admin-users-rbac.test.ts` `5/5` với live `cookieCache`)
- `pnpm build`: **PASS** (`1.8s` compile, `94` routes, `12/12` static pages)
- `pnpm audit --prod`: **PASS** (`0` vulnerabilities)
- Playwright Live QA (`http://localhost:3000`, Desktop `1440×900` & Mobile `390×844`): **15/15 PASS** (`0` console/page/HTTP `>= 400` errors) + chụp mới & nghiệm thu trực tiếp 4 ảnh `docs/screenshots/01..04-v2.png`.
- **Production Cutover LIVE (`main @ 57a47df`, `dpl_5HefunVyzvBprFymH1M1ZhniQpGU`, `READY` trong `100s`, `sin1`, `0` DB migrations, aliased `vnitjobs.me` / `www.vnitjobs.me`):**
  - Live Smoke `https://vnitjobs.me` (**14/14 PASS** + subpage `og:url` clean): `/api/health` `200` (`database: connected, redis: upstash`), `/` `200`, `/search` & `/companies` `200` (`og:url=none` — PM-001 sạch), `/auth/sign-in` & `/auth/sign-up` `200` (`title="Đăng nhập | VN.ITJobs"` / `"Tạo tài khoản | VN.ITJobs"`, `h1=true`), `/admin` & `/admin/users` `307` → `/auth/sign-in`, `GET /api/notifications` `401`, `POST /api/notifications/read-all` cross-origin `403`, `POST /api/ai/copilot` `> 16 KB` → `413 PAYLOAD_TOO_LARGE` & forged `previousInteractionId` + off-topic → `200 pre_router_blocked` (`interactionId: null`), `GET /api/alerts/unsubscribe` `private, no-store`, `POST /api/auth/update-user` unauth `401`.
  - Vercel Runtime Logs (`error`/`fatal` trên `dpl_5HefunVyzvBprFymH1M1ZhniQpGU`): **`0` lỗi**.

---

## v2.11 Smart Discovery, ATS Power-User & GitHub OAuth Sync (`v2` → `main` — Wave 1 Nhóm A, Option A · `0` DB Migrations · `0` LLM Tokens) — `DONE (LIVE)`

Triển khai qua `/swarm` 3 track song song hoàn toàn tách biệt + 1 commit polish responsive ATS sau kiểm thử đăng nhập trực tiếp (`8fdb620..e9ede89`, **7 atomic commits** trên nhánh `v2`, `0` xung đột merge, `0` DB migrations, `0` token Gemini LLM):

- **Stage 0 Foundation (`8fdb620`):** Hằng số SSOT (`MAX_COMPARE_JOBS = 3`, `MAX_BULK_ATS_APPLICATIONS = 20`, `SALARY_BENCHMARK_MIN_SAMPLE = 3`, `GITHUB_SYNC_TIMEOUT_MS = 8_000`), rate-limit bucket `"github_sync"` (`10/h`), SVG `<GitHubLogoIcon />` và trọn bộ `121` key `src/messages/vi.json`.
- **Track 1 — Smart Discovery, Job Compare Drawer & IT Salary Benchmark (`321e6d9`, `ef5acb2`):**
  - **Personalized Job Feed (Option A):** Hàm thuần 0-token `scoreJobForCandidateProfile` (`60%` kỹ năng / `15%` cấp bậc / `15%` địa điểm & Remote / `10%` lương) + `getPersonalizedJobsForCandidate` (`activeJobWhere(now)`, loại bỏ công ty/domain trong danh sách chặn PDPL & tin đang nộp, pool `<= 60`, tuân thủ PM-011 `<= 4` query/batch); hiển thị trên `/candidate` Dashboard (top 4) và dải tùy chọn trên `/` Trang chủ chỉ khi đã đăng nhập & có tín hiệu kỹ năng (`0` query thừa cho khách).
  - **Job Compare Drawer (`<= 3` việc):** `GET /api/v1/jobs/compare` (Zod 1–3 UUID, rate-limit `api`, `activeJobWhere(now)`, batch `job_skills` + `company_trust_metrics` + `getCompanyReviewsSummaryMap`, ước tính Net 2026 & độ khớp hồ sơ), `<JobCompareProvider>` (`useSyncExternalStore` + no-op mặc định ngoài Provider, giữ nguyên `metadata` PM-001), `<JobCompareTray>` (tự ẩn trên `/workspace/*`, `/admin/*`, `/auth/*`), `<JobCompareDrawer>` đối chiếu 2–3 cột ngang có highlight Signal Emerald.
  - **IT Salary Benchmark (`P25 / Median / P75`):** `getSalaryBenchmark` + `GET /api/v1/salary/benchmark` (`activeJobWhere(now)` + `isNegotiable = false`, nội suy tuyến tính P25/P50/P75 Gross + Net 2026, low-sample fallback `< 3`, bảng theo cấp bậc & top kỹ năng), SSR-wired trên `/salary` kèm nút *"Đưa mức Trung vị lên máy tính"* và `<SalaryBenchmarkHint>` (debounce `300ms` + `AbortController`) trong `JobForm`.
- **Track 2 — 3-Pane ATS Power-User, CV Read-Receipt & Google Calendar 1-Click (`6b0e5b7`):**
  - **Keyboard Shortcuts (`J`/`K`/`S`/`R`/`?`):** Hàm thuần `resolveAtsShortcutAction` + `useAtsKeyboardShortcuts` tự bỏ qua khi focus trong `INPUT`/`TEXTAREA`/`SELECT`/`contenteditable`, giữ `Ctrl`/`Meta`/`Alt`, hoặc đang mở Dialog/Sheet; khóa `S`/`R` với `hiring_manager`.
  - **Bulk Actions (`<= 20` HS):** `bulk-service.ts` (không `"use server"` — PM-013) + thin 2-param `bulkMoveApplicationStageAction` & `bulkRejectApplicationsAction`, kiểm tra cứng HR RBAC (`403` cho `hiring_manager`), chống IDOR chéo org/job, deduplicate & sort `applicationIds ASC`, chạy tuần tự bảo toàn hủy PV/nhả slot/rút Offer/in-app notification/awaited email/Realtime.
  - **Mini Hiring Funnel (`0` query DB mới):** `computeJobHiringFunnel` + thanh `<AtsHiringFunnel>` (ẩn/hiện gọn, bấm chặng lọc nhanh ứng viên, hiển thị tỷ lệ Đã xem CV & Đã phản hồi).
  - **CV Read-Receipt & 1-Click Google Calendar:** `markApplicationViewed` `await broadcastRealtimeEvent` sau commit; hiển thị pill `NTD đã xem CV · DD/MM HH:mm` / `Chờ NTD xem CV` trên `/candidate/applications` & thẻ trạng thái trên `ApplicationTimelineView`; hàm thuần `buildGoogleCalendarUrl()` cạnh nút `.ics` ở cả HR `AtsRightRail` & `CandidateInterviewPicker`.
- **Track 3 — GitHub OAuth (`PM-003`) & Public Repos/Languages Sync (`730b293`):**
  - **GitHub OAuth + PM-003 Guard:** Optional `GITHUB_CLIENT_ID`/`GITHUB_CLIENT_SECRET` qua `sanitizeEnvString()` (PM-012), nút GitHub tự ẩn sạch khi chưa cấu hình; `src/lib/auth.ts` khóa tường minh `accountLinking: { enabled: true, trustedProviders: [], requireLocalEmailVerified: true, allowDifferentEmails: false }`; Việt hóa lỗi OAuth linking.
  - **GitHub Public Repos Skill Sync:** `github-sync.ts` (không `"use server"` — PM-013) chặn SSRF bằng regex username GitHub, timeout `8_000ms` (PM-007), rate-limit `"github_sync"` (`10/h`), cache 15 phút, không bao giờ trả `accessToken` về client, ánh xạ deterministic ngôn ngữ/topic sang catalog `skills` + top 6 repos (bỏ fork/archived); tách `/candidate/profile/page.tsx` thành batch `3 + 2` (PM-011); `<GithubSyncDialog>` cho phép tick chọn và gộp không phá dữ liệu cũ.

### Bằng Chứng Nghiệm Thu Full Gate & Production LIVE v2.11 (`v2 @ e9ede89` → `main @ 8d72147`)
- `pnpm lint:ci` (`eslint . --max-warnings=0`): **PASS** (`0` errors, `0` warnings)
- `pnpm typecheck` (`tsc --noEmit`): **PASS** (`0` errors)
- `pnpm test:ci` (PostgreSQL 16 thật): **PASS** (**78/78 test files · 599/599 tests**, `0` failed, `0` skipped — gồm **15/15** `architecture.guard.test.ts` + 5 suite mới `v211-discovery-compare-salary` `10/10`, `v211-recommendations-benchmark` `1/1`, `v211-ats-power-user` `13/13`, `v211-ats-bulk-read-receipt` `3/3`, `v211-github-oauth-sync` `13/13`)
- `pnpm build` (`next build`): **PASS** (`2.9s` compile, `0` errors, `12/12` static pages, gồm `/api/v1/jobs/compare` & `/api/v1/salary/benchmark`)
- Bất biến schema & i18n: `0` DB migrations (`drizzle/**`, `src/db/schema/**` không đổi), `121/121` key `t(...)` mới khớp `vi.json` (`MISSING_KEYS=[]`).
- Local Browser Visual QA (`http://localhost:3000`):
  - **Public & Mobile (`1440×900` & `390×844`):** **4/4 PASS** (`/search` Compare Tray + Drawer 3 cột, `/auth/sign-in`, `/salary` Benchmark P25/P50/P75 + áp dụng lên máy tính, `/` Homepage), `0` console error, `0` HTTP 5xx, `0` overflow.
  - **Authenticated Candidate & HR (`dev.minh@example.com` + `hr-lead@techviet.vn`):** **9/9 PASS** (`/` & `/candidate` Personalized Feed, `/candidate/profile` GitHub Sync live scan `vercel` `82` repos/`17` skills, `/candidate/applications`, `/workspace/techviet-labs/jobs/new` Salary Benchmark live hint, `/workspace/techviet-labs/applicants` Mini Funnel + phím `?` modal) + bắt & vá ngay lỗi co `<select>` trên thanh ATS ở độ rộng trung bình (`e9ede89`, `21.6px` → `481.25px`, `0` overflow).
- **Production Cutover LIVE (`main @ 8d72147`, `dpl_5moBF5wCWDvWpb3FfSBcmntuNDSr`, `READY` trong `86.7s`, `sin1`, `0` DB migrations, aliased `vnitjobs.me` / `www.vnitjobs.me`):**
  - Live Smoke `https://vnitjobs.me` (**12/12 PASS**): `/api/health` `200` (`database: connected, redis: upstash`), `/`, `/search`, `/salary` `200`, `GET /api/v1/salary/benchmark` `200` (`sampleCount: 9, p25GrossVnd: 23000000`), `GET /api/v1/salary/benchmark?level=senior&city=ho-chi-minh` `200` (`isLowSample: true`), `GET /api/v1/jobs/compare?ids=invalid-uuid` & empty `400` (`private, no-store`), `/auth/sign-in` `200` + `noindex, nofollow`, `/candidate` & `/admin` `307` + `noindex, nofollow`, `POST /api/ai/copilot` greeting `200` (`blocked: false`).
  - Vercel Runtime Logs (`error`/`fatal`/`warning` trên `dpl_5moBF5wCWDvWpb3FfSBcmntuNDSr`): **`0` bản ghi lỗi**.

---

## v2.12 IT CV Builder Studio, Live A4 Preview & Per-JD Tailor (`v2` → `main` — Wave 2 Nhóm A, Option `A · A` · `0` DB Migrations · `0` LLM Tokens) — `DONE (LIVE)`

Triển khai qua `/swarm` 3 giai đoạn không xung đột + 2 vòng polish hậu verifier & Browser QA (`c0635c6..6479503`, **7 atomic commits** trên nhánh `v2`, `0` DB migrations, `0` thư viện npm mới, `0` Gemini LLM tokens):

- **Stage 0 Foundation (`c0635c6`):** Hằng số SSOT (`CV_TEMPLATE_IDS`, `DEFAULT_CV_TEMPLATE_ID = "modern_tech"`, `MAX_CV_BUILDER_BODY_BYTES = 64 KB`), `builder-types.ts` (Zod caps `skills <= 40`, `workExperience <= 20`, `projects <= 20`, strict `http:`/`https:` qua `toSafeHttpUrl`), `builder-model.ts` (pure-TS `buildCvDocumentModel`, `evaluateAtsReadability`, `reorderSkillsForJobMatch`, `suggestTailoredCvLabel`, `buildSafeExportFilename`), và `143` key `cvBuilder.*` trong `src/messages/vi.json`.
- **Stage 1A PDF Engine (`17ec681`):** Nâng cấp `src/lib/pdf-generator.ts` hỗ trợ 3 mẫu ATS 100% vector text đơn cột bằng font bundled `Roboto-Regular.ttf`/`Roboto-Bold.ttf` (`classic_jake`, `modern_tech`, `compact_senior`), bảo toàn 100% tương thích ngược 1 tham số `generateCandidateProfilePdf(input)` + `tests/unit/v212-pdf-templates.test.ts` (`6/6` PASS).
- **Stage 1B Backend Service, Action & Export API (`0b1de23`, `8fca550`):** `builder-service.ts` (không `"use server"` — PM-013, `activeJobWhere(now)` cho cả `?jobSlug=` lẫn picker tin đã lưu/gợi ý, 1 `inArray` batch `jobSkills + aliases`), thin 1-param `saveBuiltCvToVaultAction(input)` ủy quyền `uploadCandidateCv` (`FOR UPDATE` trần 5 CV + `scanPdfBuffer` + `extractPdfText`, không ghi đè `candidate_profiles`), `POST /api/candidate/cvs/export-pdf` (`isOriginAllowed` 403, `requireSession` 401, `cv_upload` 429, `readBodyWithByteLimit(64KB)` 413, fail-closed `scanPdfBuffer`, `Cache-Control: private, no-store`, `PDF_INLINE_CSP_HEADER`, `X-Content-Type-Options: nosniff`, `Content-Disposition: attachment`), SSR `/candidate/cvs/builder` (`robots: noindex, nofollow`) + `tests/integration/v212-cv-builder-vault.test.ts` (`5/5` real-Postgres PASS).
- **Stage 1C Studio UI & Entry-Point Wiring (`722a520`):** `<CvTemplatePicker>`, `<CvTailorPanel>` (live `computeDeterministicSkillMatch` + 1-click reorder + thêm kỹ năng thiếu), `<CvLivePreview>` (khổ A4 1-1 + thanh đo ATS 5 tiêu chí & độ dài trang), `<CvBuilderStudio>` (Desktop split-pane + Mobile 2-tab, Option A đầy `5/5` vẫn tải PDF trực tiếp), gắn lối vào trên `/candidate/cvs`, `CvVaultManager`, `CandidateProfileForm`, `JobDetailSidebar`, và `ApplyJobDrawer` + `tests/unit/v212-cv-builder-ui.test.tsx`.
- **Post-Verifier & QA Polish (`6985044`, `6479503`):** Bỏ 1 query `listCandidateCvs` thừa trên SSR (tái sử dụng `profileView.cvCount`), làm rõ nhãn nút `"Đặt lại bản gốc"`, và deduplicate dòng `highlights` trùng `summary` (fix-the-class ở cả `builder-model.ts` lẫn `profile/service.ts`).

### Bằng Chứng Nghiệm Thu Full Gate & Production LIVE v2.12 (`v2 @ c218c28` → `main @ 8c984be`)
- `pnpm lint:ci` (`eslint . --max-warnings=0`): **PASS** (`0` errors, `0` warnings)
- `pnpm typecheck` (`tsc --noEmit`): **PASS** (`0` errors)
- `pnpm test:ci` (PostgreSQL 16 thật): **PASS** (**81/81 test files · 622/622 tests**, `0` failed, `0` skipped — gồm **15/15** `architecture.guard.test.ts`, `v212-pdf-templates.test.ts` `6/6`, `v212-cv-builder-vault.test.ts` `5/5`, `v212-cv-builder-ui.test.tsx` `12/12`)
- `pnpm build` (`next build`): **PASS** (`0` errors, xây dựng sạch `ƒ /candidate/cvs/builder` và `ƒ /api/candidate/cvs/export-pdf`)
- Local Browser QA hậu vá `6479503` (`http://localhost:3000`, `dev.minh@example.com`, Desktop `1440×900` & Mobile `390×844`): **8/8 PASS** (xác nhận hết trùng bullet kinh nghiệm làm việc, đổi đủ 3 mẫu `Classic Tech`/`Modern Emerald`/`Compact Senior`, Tailor JD động `100%` ↔ `47%` + reorder kỹ năng, `POST /api/candidate/cvs/export-pdf` `HTTP 200 application/pdf` `private, no-store`, Lưu vào Kho CV `0/5 → 1/5` `24 KB` & Xóa sạch về `0/5`, Mobile 2-tab `0` horizontal overflow, `0` console error, `0` HTTP 5xx).
- **Production Cutover LIVE (`main @ 8c984be`, `dpl_2mwbAiiDyDJFtvZygEHPKHskwYeK`, `READY` trong ~`75s`, `sin1`, `0` DB migrations, `aliasError: null`, aliased `vnitjobs.me` / `www.vnitjobs.me`):**
  - Live Smoke `https://vnitjobs.me` (**8/8 PASS**): `/api/health` `200` (`database: connected, redis: upstash`), `/`, `/search`, `/salary` `200`, `/candidate/cvs/builder` `307` → `/auth/sign-in?next=%2Fcandidate%2Fcvs%2Fbuilder` + `X-Robots-Tag: noindex, nofollow`, `POST /api/candidate/cvs/export-pdf` unauth `401` (`private, no-store`) & cross-origin `403` (`INVALID_ORIGIN`), `POST /api/ai/copilot` greeting `200` (`blocked: false`).
  - Vercel Runtime Logs (`error`/`fatal`/`warning` trên `dpl_2mwbAiiDyDJFtvZygEHPKHskwYeK`): **`0` bản ghi lỗi**.

---

## v2.13 Full Bilingual EN/VI (`v2` → `main` — Wave 3 & Chốt 100% Nhóm A, Option `A · A` · `0` DB Migrations · `0` npm Deps) — `DONE (LIVE)`

Triển khai qua `/swarm` 3 giai đoạn không xung đột + verifier độc lập + polish hậu Local Browser QA (`ac6e2c4..73ce206`, **8 atomic commits** trên nhánh `v2`, `0` DB migrations, `0` thư viện npm mới, không nhân bản route `/en/*`):

- **Wave 1 Core Infrastructure (`ac6e2c4`, `943fc72`):** `src/lib/i18n.ts` (`Locale = "vi" | "en"`, `DEFAULT_LOCALE = "vi"`, `LOCALE_COOKIE_NAME = "vnitjobs_locale"`, kiểm tra parity 2 chiều lúc compile TypeScript), `src/lib/i18n-server.ts` (`React.cache` bọc `cookies()` chống race RSC), thin 1-param `setLocaleAction(input)` (`PM-013`, `HttpOnly`, `SameSite=Lax`, `Max-Age=31536000`, `Secure` prod, `safeParse` fallback `"vi"`), `<LocaleProvider>`/`useI18n()`/`useLocale()`/`useT()`, `<LanguageSwitcher />` (`VI | EN`, `data-testid="language-switcher"`), nâng cấp `RootLayout` & `generateMetadata()` (chỉ giữ `metadataBase` theo `PM-001`), locale-aware `locations.ts`/`calculator-2026.ts`/`demo-showcase.ts`, và bản khởi tạo `src/messages/en.json`.
- **Wave 2 Disjoint Rollout 3 Track (`bb6ba60`, `7392d82`, `aa39eca`, `2c37de9`, `73ce206`):**
  - **Public, Discovery & Bilingual Copilot (Option A):** Gắn `<LanguageSwitcher />` trên `PublicShell` (Desktop + Mobile Sheet), song ngữ hóa toàn bộ Trang chủ, `/search`, `/jobs/[slug]`, `/companies`, `/salary`, trang tĩnh/lỗi, và `POST /api/ai/copilot` + `copilot.ts` (nhận `locale` tùy chọn, trả lời tiếng Anh chuẩn & giữ nguyên `PM-007` + tương thích ngược `"vi"`).
  - **Auth, Candidate & IT CV Builder Studio:** Gắn `<LanguageSwitcher />` trên `AuthLayout` & `CandidateShell`, chuyển đổi 100% Auth, Portal Ứng viên, Hồ sơ, GitHub Sync, Multi-CV Vault, IT CV Builder Studio, Đơn ứng tuyển, Talent Pool, Welcome Splash & NotificationBell sang `useI18n()`/`getServerI18n()`.
  - **Workspace ATS & Admin Console:** Gắn `<LanguageSwitcher />` trên `WorkspaceShell` & `AdminLayout`, chuyển đổi toàn bộ 3-Pane ATS, Availability, Talent, Settings, 7 trang Admin, khử sạch hằng số `t()` ở module-scope và hoàn thiện fallback label `workspace/[orgSlug]/layout.tsx` (`2c37de9`).
- **Wave 3 Parity Guardrails & Runtime Tests (`a2bf140`):** `tests/unit/v213-i18n-parity.test.ts` (**5/5**: parity 2 chiều **`2,585/2,585`** leaf keys, parity `{placeholder}`, `0` dấu tiếng Việt lọt `en.json`, cấm import tĩnh `t` từ `@/lib/i18n` trong `src/**/*.tsx`, `0` key mồ côi) và `tests/unit/v213-i18n-runtime.test.tsx` (**12/12**).

### Bằng Chứng Nghiệm Thu Full Gate & Production LIVE v2.13 (`v2 @ 73ce206` → `main @ 0a6a7c5`)
- `pnpm lint:ci` (`eslint . --max-warnings=0`): **PASS** (`0` errors, `0` warnings)
- `pnpm typecheck` (`tsc --noEmit`): **PASS** (`0` errors)
- `pnpm test:ci` (PostgreSQL 16 thật): **PASS** (**83/83 test files · 639/639 tests**, `0` failed, `0` skipped — gồm **15/15** `architecture.guard.test.ts`, **5/5** `v213-i18n-parity.test.ts`, **12/12** `v213-i18n-runtime.test.tsx`)
- `pnpm build` (`next build`): **PASS** (`0` errors, `12/12` static pages)
- Local Browser QA (`http://localhost:3000`, `1440×900`, `1024×768`, `390×844`): **5/5 cụm PASS** (mặc định `vi` → bật `en` → F5 bền SSR cookie → `/search`, `/jobs/[slug]`, `/companies`, `/salary`, `/auth/sign-in` 100% EN → AI Copilot EN `200 OK` → Mobile Sheet chuyển lại `vi` + F5 bền, `0` lỗi console/hydration, `0` tràn ngang); bắt & vá ngay lỗi lặp cụm `"real responses."` ở `home.heroTitle` EN (`73ce206`).
- **Production Cutover LIVE (`main @ 0a6a7c5`, `dpl_6Jf1L27rFSi7aKiW77QJgDZntjj1`, `READY`, `sin1`, `0` DB migrations, `aliasError: null`, aliased `vnitjobs.me` / `www.vnitjobs.me`):**
  - Live Smoke `https://vnitjobs.me` (**8/8 PASS**): `/api/health` `200` (`database: connected, redis: upstash`), `/` mặc định `lang="vi"` (`hasSwitcher=true`), `/` với `Cookie: vnitjobs_locale=en` `lang="en"` (`Transparent IT Recruiting in Vietnam`, `hasHeroLead=true`, `noDupPhrase=true`), `/search` & `/salary` & `/companies` EN `200` (`lang="en"`), `POST /api/ai/copilot` (`locale: "en"`) `200` trả lời tiếng Anh chuẩn (`blocked: false`), `/candidate` unauth `307` + `X-Robots-Tag: noindex, nofollow`.
  - Vercel Runtime Logs (`error`/`fatal`/`warning` trên `dpl_6Jf1L27rFSi7aKiW77QJgDZntjj1`): **`0` bản ghi lỗi**.

---

## v2.14-A Account Security Hub, Views Analytics, Retention Cron, HR Job Quality & VietQR MST (`v2` → `main` · Migration `0005` `43/43` RLS · `0` npm Deps) — `DONE (LIVE)`

Triển khai qua `/swarm` 3 giai đoạn không xung đột + Verifier độc lập + Local Playwright Visual QA & P1 Hardening (`befffce..f792d78`, **12 atomic commits** trên nhánh `v2`, `0` npm dependencies mới, `0` biến môi trường mới, ngân sách `\$0/tháng`):

- **Trụ cột 1 — Account Security Hub:** Quản lý phiên đang hoạt động + thu hồi từ xa (không rò raw token, bump `users.updatedAt` diệt trễ `cookieCache` trong `0s`), Đổi mật khẩu (thu hồi phiên khác), hỗ trợ tài khoản OAuth-only thiết lập mật khẩu cục bộ qua server-only `setPassword`, Đổi email 2 bước (`changeEmail` + `verify-email`), tái tạo 2FA Backup Codes, Cảnh báo thiết bị mới Hybrid (In-App + Email, bỏ qua `<2m` đăng ký, dedupe 30d/24h, fail-open), cùng link nhanh từ `WorkspaceShell` & `AdminLayout`.
- **Trụ cột 2 — Job Views Analytics & Retention Cron:** Migration zero-downtime `0005_v214a_views_stats_and_pause_at.sql` (`jobs.paused_at` + bảng `job_daily_stats` bật RLS `43/43`), `POST /api/jobs/[slug]/view` (chặn CSRF cross-origin, lọc bot, Upstash `SETNX` 30p chống F5 + bounded fallback, sequential `tx`), ẩn pill lượt xem công khai khi `< 10` và hiển thị khi `>= 10`; HR luôn xem chính xác + biểu đồ SVG 7/30 ngày (`JobAnalyticsSheet`); thông báo In-App cho người theo dõi công ty khi xuất bản tin lần đầu; 3 nhắc nhở Retention In-App (dedupe 7 ngày, `0` quota Resend) trong `/api/cron/daily`.
- **Trụ cột 3 — 4 Quy tắc Chất lượng Tin tuyển dụng HR:** Hộp thoại Xem trước như ứng viên (`JobCandidatePreviewDialog` hiển thị đúng logo & huy hiệu `Verified Domain`, dùng `DOMParser` allowlist không `dangerouslySetInnerHTML`), cảnh báo trùng tin mềm có nút xác nhận tường minh, khóa cứng `job_screening_questions` (`409`) khi đã có ứng viên, gia hạn `deadline_at` theo thời gian tạm dừng (tối đa 30 ngày), và thông báo In-App cho ứng viên đang ứng tuyển khi sửa lương/địa điểm/hình thức làm việc.
- **Trụ cột 4 — VietQR Free MST Lookup:** Tra cứu mã số thuế miễn phí qua `api.vietqr.io/v2/business/{taxCode}` (`5s` timeout, cache 7d/1h, fail-open) với thẻ gợi ý + nút Áp dụng tường minh trong `CreateOrgForm` & `CompanySettingsForm`.
- **Hardening P1 từ Playwright QA (`f792d78`):** Chuẩn hóa giá trị JSON auto-deserialized từ `@upstash/redis` về `string | null` đúng contract Better Auth `SecondaryStorage` (vá dứt điểm lỗi trống danh sách phiên trên Upstash) và chia sẻ `globalThis` memory fallback giữa Route Handler & RSC ở local dev.

### Bằng Chứng Nghiệm Thu Full Gate & Production LIVE v2.14-A (`v2 @ f792d78` → `main @ 6bb8e5b`)
- `pnpm db:migrate`: **PASS** (`43/43` bảng công khai bật 100% RLS).
- `pnpm lint:ci` (`eslint . --max-warnings=0`): **PASS** (`0` errors, `0` warnings).
- `pnpm typecheck` (`tsc --noEmit`): **PASS** (`0` errors).
- `pnpm test:ci` (PostgreSQL 16 thật): **PASS** (**88/88 test files · 669/669 tests**, `0` failed, `0` skipped — gồm **15/15** `architecture.guard.test.ts`, **5/5** `v213-i18n-parity.test.ts`, **8/8** `db-schema-constraints.test.ts`, **8/8** `rate-limit-redis-resilience.test.ts`, và **28/28** trên 5 bộ test mới `v214a-*`).
- `pnpm build` (`next build`): **PASS** (`0` errors, `12/12` static pages).
- Local Playwright Visual QA (`http://localhost:3000`, Desktop `1440×900` + Mobile `390×844`, VI & EN): **PASS 100%** cả 4 trụ cột (`0` console/page/5xx errors, `0` tràn ngang Mobile, Anti-F5 + bot filter xác minh trên DB thật, VietQR tra live MST `0100109106`).
- **Production Cutover LIVE (`main @ 6bb8e5b`, `dpl_9AmFkfynSpmLjuwZK9uF9cWXpk84`, `READY`, `sin1`, `aliasError: null`, aliased `vnitjobs.me` / `www.vnitjobs.me`):**
  - Supabase Cloud `hfgtywnktevcdicyhosr`: Migration `0005_v214a_views_stats_and_pause_at` applied (`43/43` RLS, `6/6` Drizzle ledger, `has_paused_at=true`, `has_job_daily_stats=true`).
  - Live Smoke `https://vnitjobs.me` (**10/10 PASS**): `/api/health` `200` (`database: connected, redis: upstash`), `/` VI & EN `200`, `/search` & `/companies` `200`, `/candidate/settings/security` & `/workspace` & `/admin` unauth `307` + `X-Robots-Tag: noindex, nofollow`, `POST /api/jobs/.../view` bot-safe `200` (`counted: false`, `private, no-store`) & cross-origin CSRF `403` (`Forbidden origin`).
  - Vercel Runtime Logs (`error`/`fatal`/`warning` trên `dpl_9AmFkfynSpmLjuwZK9uF9cWXpk84`): **`0` bản ghi lỗi**.

---

## v2.14-B Admin Trust, Safety & Platform Ops (`v2` → `main` · Migration `0006` `46/46` RLS · `0` npm Deps · `0` Monetization) — `DONE (LIVE)`

Triển khai qua `/swarm` 3 giai đoạn không xung đột + Verifier độc lập (bắt & vá lỗi P1 `AdminStepUpDialog` `e91aa22`) + Local Playwright Visual QA 9/9 màn hình (`9b66dd9..e91aa22`, **13 atomic commits** trên nhánh `v2`, `0` npm dependencies mới, `0` biến môi trường mới, tuyệt đối `0` monetization, giữ nguyên ngân sách `\$0/tháng`):

- **Schema & Migration `0006` (`46/46` RLS):** Thêm `users.ban_expires_at` + CHECK/partial index và 3 bảng mới (`moderation_filter_rules`, `user_sanctions`, `platform_settings`) đều bật `ENABLE ROW LEVEL SECURITY` (`46/46` bảng công khai), seed `maintenance_mode` (`enabled: false`), `trust_graduation` (`firstNJobsRequireReview: 2`), và 8 luật chống phân biệt đối xử Điều 8 Bộ luật Lao động 2019.
- **Trụ cột 1 — Trust Graduation, Bộ lọc Động, Cảnh báo 3 Báo cáo & VietQR KYB:** Doanh nghiệp mới sau xác thực phải qua duyệt thủ công `N` tin đầu tiên (cấu hình `0..20`, mặc định `2`) trước khi tự xuất bản; bộ lọc từ khóa động (`moderation_filter_rules`) chạy tức thì `0` token AI có bỏ dấu tiếng Việt thông minh + Filter Sandbox kiểm thử mẫu; cảnh báo Admin tự động khi đạt `>= 3` người báo cáo khác nhau (dedupe 24h, tuyệt đối **không tự ẩn tin** chống phá hoại); đối chiếu ĐKKD trực tiếp với VietQR ngay trong `OrgDetailDrawer`.
- **Trụ cột 2 — Khóa Có Thời Hạn, Chế Tài Mềm (Soft Sanctions) & TOTP Step-Up Re-Auth:** Hỗ trợ khóa `24h / 7d / 30d / Vĩnh viễn` với tự động mở khóa lazy + cron hàng ngày; 3 phạm vi chế tài mềm (`apply_block`, `chat_mute`, `job_post_block`) không cần khóa toàn bộ tài khoản; cổng **TOTP Step-Up Re-Auth (fail-closed)** yêu cầu xác thực lại mã 2FA 6 số trong 15 phút gần nhất (kèm rate limit `admin_step_up` 5/15m + khóa chống replay 90s bù lỗ hổng bỏ qua lockout của Better Auth `verifyTOTP` khi đã đăng nhập) cho 4 thao tác rủi ro cao (`banUser`, `updateUserPlatformRole`, `suspendOrganization`, `updateMaintenanceMode`).
- **Trụ cột 3 — Chế độ Bảo trì Fail-Open (`HTTP 503`) & Tab `/admin/settings`:** `src/proxy.ts` đọc trạng thái bảo trì từ Upstash + RAM cache 10s (`<= 800ms`, **100% fail-open** không tự đánh sập site khi Redis lỗi), trả về `HTTP 503` + `Retry-After` song ngữ VI/EN ở `/maintenance`, luôn bypass 6 prefix (`/admin`, `/auth`, `/api/auth`, `/api/health*`, `/api/cron`, `/maintenance`), gắn banner Warm Coral không thể tắt trong `/admin/*`, và gom toàn bộ quản trị vào tab thứ 9 `/admin/settings`.

### Bằng Chứng Nghiệm Thu Full Gate & Production LIVE v2.14-B (`v2 @ e91aa22` → `main @ a779d53`)
- `pnpm drizzle-kit migrate`: **PASS** (`46/46` bảng công khai bật 100% RLS).
- `pnpm lint:ci` (`eslint . --max-warnings=0`): **PASS** (`0` errors, `0` warnings).
- `pnpm typecheck` (`tsc --noEmit`): **PASS** (`0` errors).
- `pnpm test:ci` (PostgreSQL 16 thật): **PASS** (**93/93 test files · 695/695 tests**, `0` failed, `0` skipped — gồm **15/15** `architecture.guard.test.ts`, **5/5** `v213-i18n-parity.test.ts`, **9/9** `db-schema-constraints.test.ts`, và toàn bộ 5 bộ test mới `v214b-*`).
- `pnpm build` (`next build`): **PASS** (`0` errors).
- Local Playwright Visual QA (`http://localhost:3000`, Desktop `1440×900` + Mobile `390×844`, VI & EN): **PASS 9/9 màn hình** (`0` console/page/5xx errors, `0px` tràn ngang Mobile, Filter Sandbox, TOTP Step-Up → HTTP `503` + `Retry-After: 300` + Admin banner → tắt trả `200`, VietQR KYB Drawer, Timed Ban & Soft Sanctions Drawer).
- **Production Cutover LIVE (`main @ a779d53`, `dpl_E6KWTM7a4Xvsaa7rNKQu9GHyTixu`, `READY` `77s`, `sin1`, `aliasError: null`, aliased `vnitjobs.me` / `www.vnitjobs.me`):**
  - Supabase Cloud `hfgtywnktevcdicyhosr`: Migration `0006_v214b_trust_sanctions_and_maintenance` applied (`46/46` RLS, `7/7` Drizzle ledger, `8` luật BLLĐ 2019 active, `maintenance_mode.enabled = false`, `trust_graduation = 2`).
  - Live Smoke `https://vnitjobs.me` (**9/9 PASS**): `/api/health` `200` (`database: connected, redis: upstash`), `/` VI & EN `200`, `/search` & `/companies` `200`, `/maintenance` `200`, `/admin/settings` unauth `307` → `/auth/sign-in?next=%2Fadmin%2Fsettings` + `X-Robots-Tag: noindex, nofollow`, `/robots.txt` & `/sitemap.xml` `200`.
  - Vercel Runtime Logs (`error`/`fatal`/`warning` trên `dpl_E6KWTM7a4Xvsaa7rNKQu9GHyTixu`): **`0` bản ghi lỗi**.

---

## v2.14-C Full EN/VI UI Remediation & TSX Static Guardrail (`v2` → `main` · `0` DB Migration · `0` npm Deps) — `DONE (LIVE)`

Triển khai qua `/swarm` 3 tracks song song (`i18n2-ws`, `i18n2-admin`, `i18n2-misc`) + Verifier độc lập (`i18n2-verifier`) + Local Playwright Visual QA 9/9 màn EN (`a16e03c..5d8670b`, **5 atomic commits** trên nhánh `v2`, `0` DB migrations, `0` npm dependencies mới):

- **Quét sạch 100% chuỗi tiếng Việt hardcoded trên UI `.tsx`:** Bản địa hóa toàn bộ **19 component Workspace/HR/ATS** (`a16e03c`, gồm `create-org-form.tsx`, `job-form.tsx`, `ats-right-rail.tsx`, `workspace-jobs-table.tsx`, `availability-manager.tsx`, `company-settings-form.tsx`), **14 component Admin Ops** (`64a7324`, gồm toàn bộ queue tables & side drawers + `audit-formatters.ts` & `ai-types.ts` nhận `locale`), và **6 component Public/Auth/CV Builder sót lẻ** (`ef221e2`, cùng `auth/error-messages.ts` & `builder-types.ts` nhận `locale`). Bổ sung `+767` leaf keys dưới `wsFull`/`adminFull`/`miscFull` nâng tổng từ điển song ngữ lên **`3,695 / 3,695`** leaf keys parity 100% (`0` dấu tiếng Việt lọt `en.json`).
- **TypeScript AST Static Guardrail chống tái phát (`a1f1373`):** Bổ sung bộ quét AST tách comment trong `tests/unit/v213-i18n-parity.test.ts` quét tự động toàn bộ **`190 / 191` file `src/**/*.tsx`** (allowlist chặt duy nhất `src/app/opengraph-image.tsx` → **`0` violations**), kèm runtime zero-diacritic tests cho các helper EN trong `v213-i18n-runtime.test.tsx`.
- **Fix-the-Class từ Local Playwright Visual QA (`5d8670b`):** Bắt sống và truyền đồng bộ `locale` cho `formatSalaryDisplay` & `formatCityLabel` trên 6 component Workspace/Admin (vá sạch nhãn `"triệu"` ở bảng Job Postings & tên thành phố tiếng Việt ở bảng/drawer Admin) và chống lặp đuôi `", Hanoi"` sau `"Hà Nội"` trong `OrgDetailDrawer`.

### Bằng Chứng Nghiệm Thu Full Gate & Production LIVE v2.14-C (`v2 @ 5d8670b` → `main @ e6aafeb`)
- `pnpm lint:ci` (`eslint . --max-warnings=0`): **PASS** (`0` errors, `0` warnings).
- `pnpm typecheck` (`tsc --noEmit`): **PASS** (`0` errors).
- `pnpm test:ci` (PostgreSQL 16 thật): **PASS** (**93/93 test files · 697/697 tests**, `0` failed, `0` skipped — gồm **15/15** `architecture.guard.test.ts`, **6/6** `v213-i18n-parity.test.ts` + TSX AST Guardrail, **13/13** `v213-i18n-runtime.test.tsx`).
- `pnpm build` (`next build`): **PASS** (`0` errors, `12/12` static pages).
- Local Playwright Visual QA (`http://localhost:3000`, `vnitjobs_locale=en`, Desktop `1440×900` + Mobile `390×844`): **PASS 9/9 màn hình** (`0` console/page/5xx errors, `0px` tràn ngang Mobile, `0` raw i18n keys).
- **Production Cutover LIVE (`main @ e6aafeb`, `dpl_GC3Zdikw5WDP7avj4yhb5SqpyRTk`, `READY` `66s`, `sin1`, `aliasError: null`, aliased `vnitjobs.me` / `www.vnitjobs.me`):**
  - Live Smoke `https://vnitjobs.me` (**11/11 PASS**): `/api/health` `200` (`database: connected, redis: upstash`), `/` VI (`lang="vi"`) & EN (`lang="en"`) `200`, `/search` / `/companies` / `/salary` EN `200`, `/auth/sign-in` EN `200` + `noindex, nofollow`, `/workspace` & `/admin` & `/candidate/cvs/builder` unauth `307` + `X-Robots-Tag: noindex, nofollow`, `POST /api/ai/copilot` EN `200`, `0` raw i18n keys.
  - Vercel Runtime Logs (`error`/`fatal`/`warning` trên `dpl_GC3Zdikw5WDP7avj4yhb5SqpyRTk`): **`0` bản ghi lỗi**.

---

## v2.15 Performance & Instant Interaction (`v2` → `main` · `0` DB Migration · `0` npm Deps) — `DONE (LIVE)`

Triển khai qua `/swarm` 3 tracks tách file 100% (`v215-i18n`, `v215-server`, `v215-inp`) + Verifier độc lập (`v215-verifier`) (`3fc5a78..7fa0762`, **3 atomic commits** trên nhánh `v2`, `0` DB migrations, `0` npm dependencies mới, giữ nguyên `\$0/tháng`):

- **i18n Client Bundle Diet & O(1) Lookup (`3fc5a78`):** Tách `src/lib/i18n-core.ts` (zero JSON imports) & `src/lib/i18n-namespaces.ts`, tiền trải phẳng (pre-flatten) `vi.json`/`en.json` thành bảng tra cứu O(1), chuyển `LocaleProvider` + `LocaleNamespaceProvider` sang Server-Sliced theo 5 layout (`root`, `auth`, `candidate`, mới `workspace/layout.tsx`, `admin`), rút sạch `@/lib/i18n` khỏi toàn bộ 8 client components còn sót + đăng ký fallback translator tại `vitest.setup.ts`, khóa chống tái phát bằng `tests/unit/v215-i18n-bundle-guard.test.ts` (AST 0 client value-import + 100% coverage + trần `<= 95 KB`).
- **Per-Request `React.cache()` Dedup, 8 Instant `loading.tsx` Skeletons & Hero Composite Fix (`d991598`):** Thêm `getOptionalRequestSession()` với fast-path `0ms` cho khách chưa có session cookie (`getSessionCookie`), bọc `React.cache()` cho `requireSession`/`requireOrgMember` (default headers) và `getPublicJobBySlug`/`getPublicCompanyBySlug`/`getSkillBySlug`/`searchPublicJobs` chống gọi đôi DB giữa `generateMetadata` & `Page`, thêm `8` file `loading.tsx` skeleton sạch, nâng `MAINTENANCE_RAM_CACHE_TTL_MS` từ `10s → 30s`, gỡ `backdrop-blur-*` trên Hero `src/app/page.tsx` đè nền `.vn-daylight-mesh`, và thêm `tests/unit/v215-server-cache.test.ts`.
- **INP Reflow Fix, Lazy Drawers/`authClient` & Prefetch Storm Containment (`7fa0762`):** Thay `void bar.offsetWidth` forced reflow trong `RouteProgressBar` bằng tracked `requestAnimationFrame`, tách `LazyCopilotDrawer` (giữ `⌘K`, `vnitjobs:open-copilot` `{ prompt }`, và hover/focus `preloadCopilotDrawer()`), lazy-load `JobCompareDrawer`, `JobCompareTray`, `LoginWelcomeSplash`, và `authClient` (chỉ nạp khi bấm Sign Out), đặt `prefetch={false}` trên `JobCard`, kèm `tests/unit/v215-inp-guards.test.ts`.

### Bằng Chứng Nghiệm Thu Full Gate & Production LIVE v2.15 (`v2 @ 7fa0762` → `main @ 09b6ffa`)
- `pnpm lint:ci` (`eslint . --max-warnings=0`): **PASS** (`0` errors, `0` warnings).
- `pnpm typecheck` (`tsc --noEmit`): **PASS** (`0` errors).
- `pnpm test:ci` (PostgreSQL 16 thật): **PASS** (**96/96 test files · 711/711 tests**, `0` failed, `0` skipped — gồm **15/15** `architecture.guard.test.ts`, **6/6** `v213-i18n-parity.test.ts`, và `+14` test guardrail mới `v215-*`).
- `pnpm build` (`next build`): **PASS** (`0` errors, `4.8s` compile, `12/12` static pages).
- **Production Cutover LIVE (`main @ 09b6ffa`, `dpl_AVQmmeM8xvrEEhD28HZipeJdaifM`, `READY` `102s`, `sin1`, `aliasError: null`, aliased `vnitjobs.me` / `www.vnitjobs.me`):**
  - Live HTTP & API Smoke (**11/11 PASS**): `/api/health` `200` (`database: connected, redis: upstash`), `/`, `/search`, `/companies`, `/salary`, `/auth/sign-in` `200`, `/workspace` & `/admin` & `/candidate/cvs/builder` `307`, `POST /api/ai/copilot` EN `200` (`source: "gemini"`).
  - Live Playwright Before (`v2.14-C`) → After (`v2.15`) trên `https://vnitjobs.me`:
    - `/` JS decoded: `1,257.0 KB` → **`685.1 KB`** (**`-45.5%`**) · transfer: `388.1 KB` → **`213.7 KB`** (**`-44.9%`**) · largest chunk: `430.9 KB` → **`224.5 KB`** (`react-dom`, **`-47.9%`**) · JS files: `21 → 16` · `backdropCount`: `6 → 3`.
    - SPA nav: `/` → `/search` **`94 ms`** (`375–683 ms` trước đó), `/search` → `/jobs/[slug]` **`365 ms`** (`1,378 ms` trước đó — **nhanh gấp 3.8x**), `/search` `/jobs/*` prefetches **`0`**.
    - EN switch & integrity: `lang="en"`, **`0` raw keys**, **`0` console errors**, **`0` page errors**, **`0` HTTP 5xx**.
  - Vercel Runtime Logs (`error`/`fatal`/`warning` trên `dpl_AVQmmeM8xvrEEhD28HZipeJdaifM`): **`0` bản ghi lỗi**.

---

## v2.16 Tactile Neo-Craft Homepage & Dual-Track IA (`v2` → `main` · `0` DB Migration · `0` npm Deps) — `DONE (LIVE)`

Triển khai qua `/swarm` 2 sóng file-disjoint (`v216-foundation` → song song `v216-home` + `v216-dual-track` → `v216-i18n-prune` → `v216-verifier` + `v216-polish` + `v216-fix-final`) (**6 atomic commits** `f6ca90c..c901363` trên nhánh `v2`, `0` DB migrations, `0` npm deps mới, `0` extra DB queries trên `/`):

- **Foundation Tactile Neo-Craft & Isolated `/employers` i18n Slice (`f6ca90c`, `2141f81`):** Bổ sung `.vn-neo-hero` (nền sáng tĩnh zero paint churn), `.vn-neo-dotgrid`, `.vn-tactile-frame`, `.vn-tactile-key` (zero-CLS mechanical keycap press) và `.vn-stamp-swap`; tách namespace `employersPage` vào `EMPLOYERS_CLIENT_NAMESPACES` (`0 bytes` lọt `ROOT_CLIENT_NAMESPACES`), mở rộng AST guard `v215-i18n-bundle-guard.test.ts` cho portal `employers`, và dọn `60` khóa `homeUi` cũ thừa kéo `ROOT_CLIENT_NAMESPACES` VI xuống **`88.96 KB` (`91,092 B <= 95 KB`)**.
- **Tactile Neo-Craft Homepage, Live Stack Pulse & Jobs-First (`ba8b99c`, `0166bc7`, `c901363`):** Gỡ bỏ bộ template cũ (chữ gradient gạch chân SVG, 3 sticker bay nghiêng, 2 hàng Marquee, 4-tile Bento lẫn HR); dựng `NeoHeroHeadline` (solid tactile stamp xoay Emerald/Sky/Coral), `LiveStackPulse` (4 phím cơ `Next.js` · `Go` · `Python AI` · `DevOps` đọc dữ liệu thật tính Gross → Net 2026 & top 2 job lương cao nhất từ 1 `Promise.all` duy nhất), đẩy `HomeJobsShowcase` (3 tab tức thì `Mới nhất · Lương cao · Remote`) lên ngay dưới Hero, tinh gọn `JobCard layout="grid"` (ẩn *"Đang thu thập SLA"* khi trống, icon Verified gọn, tối đa 3 skill pills, giữ nguyên 100% `layout="row"` của `/search`), rút gọn `CandidateToolkitSection` còn đúng 2 thẻ Dev (Slider 2026 + CV Builder & AI `⌘K`) và thêm dải chuyển luồng HR cuối trang.
- **Dual-Track Header, `/employers` Landing Page & `/auth/sign-up` Intent Toggle (`e404834`, `0166bc7`):** Thêm nút tách luồng **`Nhà tuyển dụng` ↔ `Dành cho Ứng viên`** trên Header (`1280px+` `xl:` desktop, Mobile Sheet & Footer), dựng trang `/employers` riêng (metadata `PM-001` canonical `/employers`, sitemap `static.xml`, Hero HR + bảng thông số Free Beta từ SSOT `constants.ts`, di dời cụm tương tác Blind Scorecard & tự chọn lịch `.ics` về đúng chủ), và thêm `role="radiogroup"` chọn vai `Tôi tìm việc IT` / `Tôi tuyển nhân sự IT` ngay đầu `/auth/sign-up` (hỗ trợ `?role=employer` & đồng bộ `callbackURL` cho Email/Google/GitHub, không đổi DB schema).

### Bằng Chứng Nghiệm Thu Full Gate, Visual QA & Production LIVE v2.16 (`v2 @ c901363` → `main @ a4c26ab`)
- `pnpm lint:ci` (`eslint . --max-warnings=0`): **PASS** (`0` errors, `0` warnings).
- `pnpm typecheck` (`tsc --noEmit`): **PASS** (`0` errors).
- `pnpm test:ci` (PostgreSQL 16 thật): **PASS** (**98/98 test files · 719/719 tests**, `0` failed, `0` skipped — gồm **15/15** `architecture.guard.test.ts`, **6/6** `v213-i18n-parity.test.ts`, `v215-i18n-bundle-guard`, `v215-inp-guards`, và `+2` suite mới `v216-home-pulse.test.tsx` + `v216-employers-dual-track.test.tsx`).
- `pnpm build` (`next build`): **PASS** (`0` errors, `3.4s` compile, `13/13` static pages).
- Local Production Playwright Visual & Bundle QA (`http://127.0.0.1:3016`, `VI` & `EN`):
  - Initial `/` JS: `16` files, **`673.0 KB` decoded / `203.3 KB` transfer** (`0` `vi.json`/`en.json`/`CopilotDrawer`/`better-auth`/`employersPage` leaked).
  - Desktop `1440×900` & `1280×800` VI/EN: Header gap **`+105.5px`** (`/`) & **`+88.4px`** (`/employers`), `0` overlap, `4/4` keycaps untruncated.
  - Tablet `1024×768`: Clean hamburger header (`0` overlap).
  - Mobile `390×844`: Hero `h1`/`form`/`LiveStackPulse` `<= 374px`, `0` horizontal overflow, Mobile Sheet dual-track `44px` tap target.
  - Interactive: `4/4` `LiveStackPulse` tabs, `3/3` `HomeJobsShowcase` tabs (`54–89ms`), Header `Nhà tuyển dụng ↔ Dành cho Ứng viên`, `/employers` Blind Scorecard unlock + `.ics` slot toggle, `/auth/sign-up?next=%2Fworkspace` auto-selected employer radio, `VI ↔ EN` `0` raw keys & `0` console/page/5xx errors.
- **Production Cutover LIVE (`main @ a4c26ab`, `dpl_2kwvyu6iqHy23ErNa237ci8E1pV9`, `READY` `84s`, `sin1`, `aliasError: null`, aliased `vnitjobs.me` / `www.vnitjobs.me`):**
  - Live HTTP & API Smoke (**10/10 PASS**): `/api/health` `200` (`database: connected, redis: upstash`), `/` (`0` `employersPage` leak, `hasEmployersNav: true`, `hasStackPulse: true`), `/employers` (`canonical: https://vnitjobs.me/employers`, `hasForCandidates: true`), `/auth/sign-up?next=%2Fworkspace` (`200`, `X-Robots-Tag: noindex, nofollow`, `role="radiogroup"`), `/sitemaps/static.xml` (`200`, chứa `https://vnitjobs.me/employers`), `/search`, `/companies`, `/salary` (`200`), `POST /api/ai/copilot` EN (`200`, `ok: true`, `blockReason: "in_domain"`).
  - Live Playwright Smoke trên `https://vnitjobs.me` (`1440×900` & `390×844`, VI ↔ EN): `/` header clearance **`+114.5px`**, `Python AI` keycap + `Lương cao` tab PASS, `/employers` VI ↔ EN switch PASS (`0` raw keys), `/auth/sign-up?next=%2Fworkspace` pre-selects employer radio (`aria-checked="true"`), Mobile `390px` `h1Right: 374px <= 390px` (`0` horizontal overflow), **`0` console/page/5xx errors**.
  - Vercel Runtime Logs (`error`/`fatal` trên `dpl_2kwvyu6iqHy23ErNa237ci8E1pV9`): **`0` bản ghi lỗi**.

---

## v2.16.1–v2.16.2 Neo-Craft Tech Marquee & Daylight Tri-Tone Revival (`v2` → `main` · `0` DB Migration · `0` npm Deps) — `DONE (LIVE)`

- **v2.16.1 (`a1d2088` → `main @ d4ea7fe`):** Bổ sung băng chuyền phím cơ 1 hàng `<NeoTechMarquee />` chuẩn Tactile Neo-Craft trên trang chủ `/` (`hover`/`focus-pause` + tôn trọng `prefers-reduced-motion`) kèm kiểm thử đơn vị trong `tests/unit/v216-home-pulse.test.tsx`.
- **v2.16.2 (`41886b9` → `main @ a99ec84`):** Khôi phục sắc thái Daylight Tri-Tone rực rỡ trên trang chủ (`globals.css`, `page.tsx`, `live-stack-pulse.tsx`, `neo-hero-headline.tsx`, `neo-tech-marquee.tsx`) giữ nguyên bố cục Jobs-First và ngân sách JS/CSS nhẹ của v2.16.
- **Vệ sinh Git (`1b19db9`):** Siết `.gitignore` bỏ qua mọi biến thể `.env.*` ngoại trừ `.env.example`.

---

## v2.17 Anti-Scrape, Vercel BotID Basic, Trusted IP & Public Short-TTL Cache (`v2` · `0` DB Migration · `1` npm Dep `botid@^1.5.17`) — `VERIFIED ON v2`

Triển khai lớp phòng thủ chống cạo dữ liệu, chống lạm dụng auth/AI và giới hạn tải DB công khai qua 3 giai đoạn không xung đột (`ad756bf..6257f2b`, **8 atomic commits** trên nhánh `v2`, `0` DB migrations):

- **Vercel BotID Basic & Chặn Nguồn Lạ (`ad756bf`, `3a8a48a`, `9a3642a`, `5f56686`, `35e6c82`):**
  - Cài đặt `botid@^1.5.17`, tách module thuần client `src/lib/botid-config.ts` (`BOTID_PROTECTED_ROUTES` + `isBotIdProtectedAuthPath`) và server guard `src/lib/botid.ts` (`verifyBotIdBasic`, tự bypass ngoài Vercel, hỗ trợ `BOTID_MODE=enforce|log|off`, fail-open an toàn xuống rate-limit khi lỗi mạng).
  - Gắn `src/instrumentation-client.ts` (khóa khởi chạy `initBotId` theo `NEXT_PUBLIC_VERCEL_RUNTIME === "1"` từ `next.config.ts` để giữ sạch mọi bản build production ngoài Vercel như CI Playwright / Docker / local `next start`).
  - Bảo vệ 6 tuyến POST `/api/auth/*` nhạy cảm (`sign-up/email`, `sign-in/*`, `email-otp/*`, `forget-password`, `request-password-reset`, `send-verification-email`) giữ mở OAuth callback/API công khai/MCP; bảo vệ `POST /api/ai/copilot` (mở rộng `isOriginAllowed` nhận chuẩn `Request | NextRequest` trả `403 FORBIDDEN_ORIGIN` + BotID `403 BOT_DETECTED`) và 3 Server Action công khai (`createJobAlertAction`, `reportJobAction`, `submitContactFeedbackAction`); bổ sung thông điệp song ngữ VI/EN cho mã `BOT_DETECTED`.
- **Trusted Client IP SSOT & Token Verify Rate-Limit (`9abb990`):**
  - Chuẩn hóa toàn hệ thống qua `extractTrustedClientIp()` (`x-vercel-forwarded-for` → `cf-connecting-ip` → `x-real-ip` → rightmost `x-forwarded-for`), gỡ toàn bộ xử lý `x-forwarded-for` rời rạc khỏi `agent-readiness/catalog.ts` và `candidate/engagement/actions.ts`, đồng thời đưa `x-vercel-forwarded-for` lên ưu tiên số 1 trong `auth.options.advanced.ipAddress.ipAddressHeaders`.
  - Bổ sung bucket `token_verify` (`20 req / 60s` theo Trusted IP) trả `429` + `Retry-After` + `Cache-Control: private, no-store` trên `GET /api/job-alerts/confirm` và `GET /api/alerts/unsubscribe`.
- **Public Short-TTL Data Cache & Pagination Clamping (`4bea956`, `35e6c82`):**
  - Thêm `src/lib/public-cache.ts` (`runWithPublicDataCache`, hoạt động qua Next.js `unstable_cache` trên Vercel với TTL `60s` cho thống kê trang chủ / danh mục kỹ năng và `120s` cho benchmark lương, bypass ngoài Vercel; gắn `safeInvalidatePublicJobsMetaCache()` vào các hành động quản trị kỹ năng).
  - Chặn phân trang sâu bằng hằng số SSOT (`MAX_PUBLIC_SEARCH_PAGE = 100`, `MAX_PUBLIC_COMPANIES_PAGE = 50`, `MAX_PUBLIC_REVIEWS_PAGE = 50`, `MAX_SITEMAP_JOBS_PAGE = 100`, `MAX_COMPANY_SEARCH_QUERY_LENGTH = 120`) đồng bộ trên `/search`, `/viec-lam-it/[slug]`, `/viec-lam-it/[slug]/[city]`, `/viec-lam-it/remote`, `/companies`, `/companies/[slug]` và `/sitemaps/[file]`.

### Bằng Chứng Nghiệm Thu Verification Gate v2.17 (`v2 @ 6257f2b`)
- `pnpm lint:ci` (`eslint . --max-warnings=0`): **PASS** (`0` errors, `0` warnings).
- `pnpm typecheck` (`tsc --noEmit`): **PASS** (`0` errors).
- `pnpm vitest run tests/unit`: **PASS** (**59/59 test files · 493/493 tests**, `0` failed — gồm **15/15** `architecture.guard.test.ts`, **6/6** `v213-i18n-parity.test.ts`, **4/4** `v215-i18n-bundle-guard.test.ts`, và **19/19** suite mới `tests/unit/v217-anti-scrape-security.test.ts`).
- `pnpm build` (`next build`): **PASS** (`6.7s` compile, `13/13` static pages, `src/instrumentation-client.ts` build sạch `0` errors/warnings).
- **Ghi chú môi trường cục bộ:** Local Docker PostgreSQL `127.0.0.1:5432` đang tắt nên các suite DB integration (`tests/integration/*`) và Playwright E2E (`pnpm test:e2e`) được bỏ qua cục bộ ở phiên kiểm chứng này.
