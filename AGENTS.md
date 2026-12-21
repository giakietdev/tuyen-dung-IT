# VN.ITJobs v2 — Workspace Engineering & Anti-Regression Rules

Project-specific guardrails for **VN.ITJobs v2** on branch `v2` (Next.js 16 App Router + React 19 + TypeScript `strict` + Drizzle ORM + PostgreSQL 16 / Supabase + Better Auth + Upstash Redis + Resend + Vercel Hobby + GitHub Actions CI). Apply these on every bugfix, refactor, and new feature in this repo.

> **Branch Protection:** NEVER modify or commit directly to `main` (production live at `https://vnitjobs.me`). All development and verification happen on `v2` first, then merge to `main` only after full Lead Release Gate PASS.

## 1. Single Source of Truth Invariants
- **Git SSOT (`docs/v2/*`):** Keep `SPEC.md`, `ARCHITECTURE.md`, `DESIGN.md`, `ROADMAP.md`, and `STATUS.md` synchronized with code decisions.
- **Active Job Visibility Filter (`activeJobWhere`):** Every public/candidate/SEO/sitemap/alerts/AI/analytics query that displays or counts active jobs MUST use the single shared helper `activeJobWhere(now)` in `src/db/queries/active-job-where.ts` (`jobs.status = 'published'`, `jobs.deleted_at IS NULL`, non-expired `deadline_at`, `hired_count < headcount`, `organizations.verification_status = 'verified'`, `organizations.banned_at IS NULL`, `organizations.deleted_at IS NULL`). Never hand-roll partial filters in individual features or route handlers.
- **Constants & Upload Limits Sync (`src/lib/constants.ts`):** All shared limits (`APP_DOMAIN = "vnitjobs.me"`, `MAX_CV_SIZE_BYTES = 4 * 1024 * 1024`, `FREE_ACTIVE_JOB_LIMIT = 5`, `FREE_MONTHLY_PUBLISH_CAP = 10`, `DAILY_TALENT_INVITE_CAP = 10`, `COOLDOWN_DAYS = 30`, `TALENT_INVITE_EXPIRY_DAYS = 14`, `FREE_WEBMAIL_DOMAINS`) must come from `src/lib/constants.ts`. Never hardcode conflicting limits in UI forms or route handlers, and never hardcode legacy `vn-itjobs.com`.
- **HTML Sanitize vs Escape Contract:** Never double-escape content between services, emails, and UI.
  - Plain-text fields (rejection notes, interview notes, chat messages, email templates): store plain text and run `escapeHtml()` once at render time (`src/lib/email-templates.ts`).
  - Rich HTML fields (`description_html`): sanitize once before render/storage and do NOT pass through `escapeHtml()` again.
- **Employer Reactivation Safety:** Admin actions (`approve`, `unban`, `restore`) must NOT blindly reactivate jobs where `paused_by_employer = true`, `hired_count >= headcount`, or `deadline_at <= now`.

## 2. Security, Multi-Tenant RBAC & Serverless Guardrails
- **URL-Scoped Tenant Isolation (Never Trust `activeOrganizationId`):** Every `/workspace/[orgSlug]/*` page, Server Action, and API handler MUST verify `(userId, orgSlug)` directly against `organizations JOIN members` via `requireOrgMember(orgSlug, allowedRoles)` (and `requireJobAccess` via `job_collaborators` for `hiring_manager`). Never derive authorization from `session.activeOrganizationId`.
- **Platform Admin 2FA Gate:** Every `/admin/*` route and admin Server Action/API MUST call `requirePlatformAdmin()`, enforcing both `platformRole IN ('admin', 'superadmin')` AND `twoFactorEnabled === true`.
- **Safe Redirects & SEO Robots Hygiene:** Always pass `?next=` through `sanitizeNextPath()`. Never attach global `X-Robots-Tag: noindex, nofollow` in `vercel.json`; apply `noindex, nofollow` only to `/admin/*`, `/workspace/*`, `/candidate/*`, `/auth/*` (and filtered/empty search pages).
- **No Unawaited Side Effects on Vercel Serverless:** Never fire-and-forget async I/O (`sendEmail`, Redis writes, Realtime broadcast, audit logs, storage cleanup) in Route Handlers or Server Actions; always `await` (or `Promise.allSettled`) before responding.
- **Database Pooler & RLS Discipline:** Runtime Drizzle queries use `pg.Pool` (`drizzle-orm/node-postgres`) with bounded timeouts and stripped `sslmode`/`uselibpqcompat` for Supavisor Transaction Pooler (`:6543`) — never pipeline extended queries or run `Promise.all` on a single `tx` client; migrations run over Direct Connection (`:5432`). All 42 public tables must keep `ENABLE ROW LEVEL SECURITY` enabled (default-deny for PostgREST).
- **Zero-Deadlock Lock Ordering:**
  - Self-scheduling locks `interviewer_availability_slots` with `ORDER BY id ASC FOR UPDATE`.
  - Offer acceptance locks strictly in order `jobs` → `applications` → `offers`.

## 3. Clean Code, Design System & i18n Guardrails
- **TypeScript & Linter Floor:** `strict: true`, ESLint flat config enforcing `no-empty`, `max-depth: ["error", 4]`, `no-console: ["warn", { allow: ["warn", "error"] }]` (exempt only in `src/db/seed/**`).
- **UI & Anti-Slop Floor (`docs/v2/DESIGN.md`):** Playful Startup Craft Daylight Hero (`#FFFFFF` / `#F8FAFC` + Tri-Tone Soft Mesh `.vn-daylight-mesh`) → Architectural Zinc Light (`#FAFAFA` canvas, `#FFFFFF` surface, `#E4E4E7` hairline border) với 3 trụ màu semantic **Signal Emerald (`#059669`/`#10B981`, CTA & Lương) · Electric Sky (`#0284C7`/`#38BDF8`, AI & Verified Domain) · Warm Coral (`#EA580C`/`#FB923C`, Cloud/Hot/Energy)**, đồng bộ **`Plus Jakarta Sans` (`400–800`, `tabular-nums`, Vietnamese-safe tracking/leading)** + `JetBrains Mono` (`400–700`, chỉ cho ký hiệu kỹ thuật `⌘K`/`.ics`/slug), `<BrandMark />` + bộ custom Duotone Ink-Sticker & Tech Brand SVG Marks (`src/components/icons/{craft-icons,tech-logos}.tsx`) + `lucide-react` tiện ích (no emoji icons, no `<Sparkles />` AI slop, no purple gradients/neon glows, no dark grid hero), GPU-only kinetic motion with hover/focus-pause & opt-in `@media (prefers-reduced-motion: no-preference)`, route UI strings through `src/messages/vi.json` (`t()`).

## 4. Verification & Release Freeze Gate
- **Fix-the-Class Before Committing:** After fixing any defect, grep the entire repo for sibling occurrences of the same pattern (`activeOrganizationId`, `escapeHtml`, `sanitizeNextPath`, `requireOrgMember`, `activeJobWhere`, etc.) and close them in the same PR.
- **Release Gate:** Before declaring a wave/milestone done, run `pnpm lint:ci`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build`, and `pnpm test:e2e` (for milestone acceptance). Once all gates are green with zero P0/P1 defects, update `docs/v2/STATUS.md` and `docs/v2/ROADMAP.md` with evidence.
