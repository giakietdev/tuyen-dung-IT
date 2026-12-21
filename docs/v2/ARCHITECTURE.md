# VN.ITJobs v2 — Kiến Trúc Hệ Thống (`ARCHITECTURE.md`)

Tài liệu mô tả kiến trúc kỹ thuật của **VN.ITJobs v2** (Modular Monolith trên Next.js 16 App Router + PostgreSQL 16/Drizzle + Better Auth + Supabase Realtime/Storage + Upstash Redis + Resend).

---

## 1. Sơ Đồ Hệ Thống (System Topology)

```mermaid
flowchart TD
  Browser["Trình duyệt (Guest / Candidate / HR / Hiring Manager / Admin)"]
  Proxy["src/proxy.ts (Next.js 16 Auth Gate + Private X-Robots-Tag)"]
  App["Next.js 16 App Router (RSC, Server Actions, Route Handlers)"]
  Auth["Better Auth (UUID, Email/OTP, Google, 2FA TOTP, Org 3-Role, ES256 JWKS)"]
  DB[("PostgreSQL 16+ / Drizzle ORM<br/>Runtime: Supavisor Pooler 6543 (pg.Pool)<br/>Migrations: Direct 5432")]
  Redis[("Upstash Redis (Secondary Storage, Rate Limit, Cache)<br/>Fallback: In-Memory TTL cho Local/CI")]
  Mail["Resend (OTP, Org Invites, .ics, Alerts)<br/>Fallback: Dev Console Logger"]
  Storage["Supabase Storage (Private CV Bucket + Signed URLs)"]
  Realtime["Supabase Realtime (Private Broadcast, Custom OIDC JWKS, SELECT-only)"]
  Cron["Vercel Daily Cron (02:00 UTC) + GitHub Actions Cron (*/30m)"]

  Browser --> Proxy --> App
  Browser -. "15m ES256 JWT (/api/realtime/token)" .-> Realtime
  App --> Auth --> DB
  App --> DB
  App --> Redis
  App --> Mail
  App --> Storage
  App -- "Service Role Broadcast" --> Realtime
  Cron -- "Bearer CRON_SECRET" --> App
```

---

## 2. Cấu Trúc Thư Mục (`v2`)

```text
.
├── docs/v2/                    # Git Single Source of Truth (SPEC, ARCHITECTURE, DESIGN, ROADMAP, STATUS)
├── drizzle/                    # Versioned SQL Migrations (tracked in Git; 0000..0004 extensions, init, RLS, AI cache, reviews)
├── e2e/                        # Playwright E2E specs (Chromium)
├── src/
│   ├── app/                    # Next.js 16 App Router pages, layouts & API Route Handlers
│   │   ├── api/                # /api/auth/[...all], /api/healthz, /api/health, /api/realtime/token, /api/cron/*
│   │   ├── .well-known/        # /.well-known/jwks.json (ES256 OIDC), Agent Discovery endpoints
│   │   ├── auth/               # /auth/sign-in, /auth/sign-up, /auth/verify-email, /auth/2fa
│   │   ├── candidate/          # /candidate/* (Profile, Multi-CV Vault, Applications, Security 2FA)
│   │   ├── workspace/          # /workspace & /workspace/[orgSlug]/* (URL-scoped Multi-Tenant ATS)
│   │   └── admin/              # /admin/* (Platform Admin Console — bắt buộc 2FA)
│   ├── components/
│   │   ├── ui/                 # shadcn/ui Tailwind v4 primitives
│   │   └── layouts/            # PublicShell, CandidateShell, WorkspaceShell
│   ├── db/
│   │   ├── index.ts            # Drizzle client (pg node-postgres Pool, bounded timeouts)
│   │   ├── schema/             # 42 bảng chia theo domain (auth, workspace, jobs, candidate, ats, reviews, ops, relations)
│   │   ├── queries/            # Shared query helpers (active-job-where.ts)
│   │   └── seed/               # Idempotent Vietnamese IT Seed Data (better-auth/crypto scrypt)
│   ├── features/               # Domain modules (auth, workspace, jobs, candidate, ats, ai, admin)
│   ├── lib/                    # Core utilities (env, logger, constants, utils, i18n, safe-redirect, auth, redis, rate-limit, mail)
│   ├── messages/               # vi.json (i18n-ready message catalog)
│   └── proxy.ts                # Next.js 16 request proxy (sync cookie gate + private noindex)
├── tests/
│   ├── unit/                   # Vitest unit & component tests
│   └── integration/            # Vitest Postgres 16 integration tests
├── docker-compose.yml          # Local Postgres 16 (5432); Redis dùng Upstash REST + in-memory fallback
├── next.config.ts              # standalone output + v1->v2 301/302 Redirect Map
└── vercel.json                 # Region sin1, Security Headers (no global noindex), 1 Daily Cron
```

---

## 3. Topology DB, Auth, Realtime & Cron

### 3.1. Database Topology
- **Local Dev & CI:** PostgreSQL 16 Alpine qua `docker-compose.yml` (`127.0.0.1:5432`, DB `vn_itjobs_v2`), sẵn extensions `unaccent`, `pg_trgm`, `btree_gist`.
- **Production / Staging (Supabase Free):**
  - `DATABASE_URL` → Supavisor Transaction Pooler (`:6543`) qua **`pg` (`drizzle-orm/node-postgres` `pg.Pool`)** với `DATABASE_POOL_MAX` mặc định `5`, strip `sslmode`/`uselibpqcompat`, và ngân sách `<= 4` truy vấn song song/batch (tuần tự bên trong transaction). Trade-off: dùng `ssl: { rejectUnauthorized: false }` mặc định trên serverless khi chưa gắn custom root CA của Supabase (đã ghi nhận minh bạch trong `SECURITY.md`).
  - `DATABASE_DIRECT_URL` → Direct Postgres (`:5432`) dùng riêng cho `drizzle-kit migrate`.
- **Defense-in-Depth RLS:** Toàn bộ 42 bảng trong schema `public` bật `ENABLE ROW LEVEL SECURITY` (default-deny cho PostgREST `anon`/`authenticated`).
- **CSP Trade-Off:** `vercel.json` khóa `object-src 'none'`, `frame-ancestors 'self'`, `frame-src` 4 host Google Maps và giữ `'unsafe-inline'` cho hydration Next.js App Router (không dùng per-request nonce); HTML người dùng được sanitize 1 lần qua `sanitize-html`.

### 3.2. Auth & URL-Scoped Multi-Tenancy
- **Better Auth:** `drizzleAdapter(db, { provider: "pg", usePlural: true, schema })`, `advanced.database.generateId: "uuid"`, `emailAndPassword`, `emailOTP`, `google` (conditional), `twoFactor({ issuer: "VN.ITJobs" })`, `organization({ ac, roles: orgRoles })`, `jwt({ jwks: { keyPairConfig: { alg: "ES256" } } })`, `nextCookies()` đứng cuối.
- **URL-Scoped Tenant Isolation:** Mọi trang & Server Action trong `/workspace/[orgSlug]/*` xác thực `(userId, orgSlug)` trực tiếp với bảng `members` (và `job_collaborators` đối với `hiring_manager`). Tuyệt đối không tin `session.activeOrganizationId`.
- **Platform Admin 2FA Gate:** `requirePlatformAdmin()` yêu cầu `platformRole IN ('admin', 'superadmin')` **VÀ** `twoFactorEnabled === true`.
- **`src/proxy.ts`:** Chỉ kiểm tra cookie phiên đồng bộ (`getSessionCookie(request)`), không truy vấn DB; gắn `X-Robots-Tag: noindex, nofollow` cho `/admin/*`, `/workspace/*`, `/candidate/*`, `/auth/*`.

### 3.3. Realtime & Cron Topology
- **Realtime:** Better Auth phơi `/.well-known/jwks.json` (`ES256`) làm Custom OIDC Provider cho Supabase Realtime; client gọi `GET /api/realtime/token` nhận JWT 15 phút (`sub = user.id`, `role = 'authenticated'`) chỉ được phép `SELECT` kênh private.
- **Cron ($0 Hobby-compliant):**
  - Vercel Daily Cron (`0 2 * * *`): Job Alerts, Auto-Close tin hết hạn, tính Company Trust Metrics 90 ngày, PDPL Auto-Purge CV sau 30 ngày.
  - GitHub Actions Scheduled Workflow (`*/30 * * * *`): Nhắc lịch phỏng vấn cận giờ (24h & 2h trước PV) với `Authorization: Bearer $CRON_SECRET`.

---

## 4. Tổng Quan 42 Bảng Vật Lý PostgreSQL

| Nhóm Domain | Số bảng | Danh sách bảng vật lý |
|---|---:|---|
| **1. Identity (Better Auth)** | 6 | `users`, `sessions`, `accounts`, `verifications`, `jwks`, `two_factors` |
| **2. Workspace & Light Trust** | 4 | `organizations`, `members`, `invitations`, `company_trust_metrics` |
| **3. Skill Taxonomy, Jobs & SEO** | 6 | `skills`, `jobs`, `job_skills`, `job_screening_questions`, `job_pipeline_stages`, `job_collaborators` |
| **4. Candidate Vault, Privacy & PDPL** | 8 | `candidate_profiles`, `candidate_cvs`, `candidate_blocked_companies`, `candidate_blocked_domains`, `saved_jobs`, `company_follows`, `job_alerts`, `data_consent_logs` |
| **5. Talent Pool Opt-In & Mini-ATS** | 11 | `talent_invites`, `applications`, `application_events`, `interviewer_availability_slots`, `interview_rounds`, `interview_round_interviewers`, `interview_slot_options`, `interview_slot_option_locks`, `interview_scorecards`, `application_messages`, `offers` |
| **6. Company Reviews (Blind Vault)** | 3 | `company_reviews`, `company_review_helpful_votes`, `reviewer_moderation_tokens` |
| **7. AI Cache & Platform Ops** | 4 | `ai_analysis_cache`, `notifications`, `audit_logs`, `reports_feedbacks` |
| **Tổng cộng** | **42** | **36 bảng nghiệp vụ + 6 bảng Better Auth (100% UUID PK, 100% RLS enabled)** |
