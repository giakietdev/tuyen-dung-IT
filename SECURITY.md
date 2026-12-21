# Security Policy

## Supported Versions

Active security fixes are applied to `v2` (release hardening branch) and deployed to `main` (`https://vnitjobs.me`).

| Branch / Deployment | Supported |
| :--- | :---: |
| `main` (production live at `https://vnitjobs.me`) | :white_check_mark: |
| `v2` (active development & hardening) | :white_check_mark: |
| Legacy `v1-final` tag & older snapshots | :x: |

## Defense-in-Depth Controls (VN.ITJobs v2.10)

VN.ITJobs enforces layered security controls across authentication, multi-tenant authorization, database isolation, AI safety, and file handling:

- **Authentication, `ES256` JWKS & Instant Session Revocation:** Powered by Better Auth (`uuid` IDs, `scrypt` password hashing, Google OAuth, and `ES256` asymmetric JWKS at `/.well-known/jwks.json`). Platform administration (`/admin/*`) strictly requires `platformRole IN ('admin', 'superadmin')` **and** `twoFactorEnabled === true` (TOTP 2FA via `requirePlatformAdmin()` / `requireSuperAdmin()`). Account bans, deletions, and role demotions purge `secondaryStorage`, invalidate `cookieCache` across 4 layers (including `/api/auth/*` mutation endpoints and `async jwt.definePayload` DB checks), and protect the last active `superadmin` with `ORDER BY id ASC FOR UPDATE`.
- **URL-Scoped Multi-Tenant RBAC:** Every `/workspace/[orgSlug]/*` page, Server Action, and Route Handler verifies `(userId, orgSlug)` directly against `organizations JOIN members` via `requireOrgMember(orgSlug, allowedRoles)` (plus `job_collaborators` via `requireJobAccess` for `hiring_manager`). Authorization never trusts `session.activeOrganizationId`.
- **42/42 PostgreSQL Row-Level Security (RLS) & Realtime Isolation:** All 42 tables in `public` enforce `ENABLE ROW LEVEL SECURITY` with default-deny for PostgREST `anon` and `authenticated` roles. Supabase Realtime private broadcasts authenticate via Better Auth Custom OIDC (`ES256`) and a `SECURITY DEFINER` `SELECT`-only policy (`private.can_subscribe_realtime_topic`) with zero client `INSERT` permissions.
- **Request Hardening (SSOT CSRF, Body Caps & Rate Limiting):** State-changing API routes share a single `isOriginAllowed()` CSRF helper (`Origin` + `Sec-Fetch-Site` validation), public AI/MCP/Agent endpoints enforce `readBodyWithByteLimit()` (`16 KB` cap, returning `413`), and Upstash Redis sliding-window rate limits fail open to bounded (`10,000`-entry) in-memory windows with a `2.5s` timeout.
- **Blind Vault Reviews (7-Layer Anonymity):** Company reviews carry zero foreign keys to `users`, `jobs`, or `applications`; deduplication uses HKDF-SHA256 nullifiers keyed by a dedicated `REVIEW_PEPPER_SECRET` (enforced distinct from `BETTER_AUTH_SECRET` in production), timestamps are coarsened to UTC day, and authors can permanently sever ownership via Burn Receipt.
- **Private CV Upload & Streaming (`4 MB` Limit):** Uploaded PDFs undergo O(N) binary magic-bytes and structural scanning (`src/lib/pdf-scanner.ts` blocking `%PDF-` spoofing, `/JavaScript`, `/ObjStm` zip bombs, and `/EmbeddedFile`), store in private storage, and stream with `Cache-Control: private, no-store`, `X-Frame-Options: SAMEORIGIN`, and `Content-Security-Policy: frame-ancestors 'self'`.
- **3-Layer AI Safety & PDPL Compliance (Vietnam Law 91/2025/QH15):** Career Copilot and Admin AI use a deterministic Pre-Router, PII redaction (`redactCvPii` / `redactAdminAiText`), `<untrusted_data>` prompt delimiters, output URL scrubbing, and bounded `10s–12s` timeouts (`attempts: 1`). Candidate AI processing logs explicit consent (`data_consent_logs`), auto-purges rejected CVs after 30 days, and supports full JSON export and account deletion.
- **Fail-Fast Production Configuration:** `getServerEnv()` (Zod) strips UTF-8 BOM/whitespace and aborts production startup if default dev secrets, duplicate `REVIEW_PEPPER_SECRET`, or `localhost` URLs are detected. Pino structured logs redact sensitive headers and tokens.

## Documented Architectural Trade-Offs

- **Next.js App Router CSP `'unsafe-inline'`:** `vercel.json` sets strict `object-src 'none'`, `frame-ancestors 'self'`, and an allowlisted `frame-src` (4 Google Maps hosts), while retaining `'unsafe-inline'` for Next.js App Router hydration scripts without per-request nonces. Rich user HTML (`description_html`) is sanitized server-side via `sanitize-html` and plain-text fields are escaped once at render time.
- **Supavisor `:6543` TLS Verification:** Runtime `pg.Pool` strips `sslmode`/`uselibpqcompat` and uses `ssl: { rejectUnauthorized: false }` by default on Vercel serverless when no custom Supabase root CA bundle is mounted, balancing `$0/mo` serverless compatibility against strict CA pinning.

## Reporting a Vulnerability

If you discover a security vulnerability in **VN.ITJobs**, please **do not** open a public GitHub issue.

1. Report privately via **GitHub Private Vulnerability Reporting** (*Security* tab → *Report a vulnerability*) or contact [@giakietdev](https://github.com/giakietdev).
2. Include reproduction steps, affected endpoint or file path, and potential impact.
3. You will receive an initial acknowledgement within **48 hours** along with a remediation timeline once reproduced.
