<div align="center">

<img src="./public/icon.svg" width="68" alt="VN.ITJobs Logo" />

# VN.ITJobs

**Next.js 16 App Router · PostgreSQL 16 + Drizzle (42 RLS tables) · Better Auth 2FA · Gemini AI · `$0/mo` Production.**

[![Live](https://img.shields.io/badge/Live-vnitjobs.me-059669?style=for-the-badge&logo=vercel&logoColor=white)](https://vnitjobs.me)
[![CI](https://img.shields.io/github/actions/workflow/status/giakietdev/tuyen-dung-IT/ci.yml?branch=main&style=for-the-badge&logo=githubactions&logoColor=white&label=CI)](https://github.com/giakietdev/tuyen-dung-IT/actions/workflows/ci.yml)
[![Tests](https://img.shields.io/badge/Tests-526%2B_Vitest_%2B_25_Playwright_E2E-0284c7?style=for-the-badge&logo=vitest&logoColor=white)](./docs/v2/STATUS.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-ea580c?style=for-the-badge)](./LICENSE)

</div>

---

## Showcase

<table>
  <tr>
    <td width="50%"><img src="./docs/screenshots/01-home-v2.png" alt="Daylight Discovery and Job Deck" /></td>
    <td width="50%"><img src="./docs/screenshots/02-ats-3pane-v2.png" alt="3-Pane Mini-ATS and Blind Scorecard" /></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Daylight Discovery &amp; Job Deck</b></sub></td>
    <td align="center"><sub><b>3-Pane Mini-ATS &amp; Blind Scorecard</b></sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="./docs/screenshots/03-company-reviews-map-v2.png" alt="Verified Anonymous Reviews and Office Map" /></td>
    <td width="50%"><img src="./docs/screenshots/04-admin-console-v2.png" alt="Admin 2FA Console and AI Moderation" /></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Verified Anonymous Reviews &amp; Office Map</b></sub></td>
    <td align="center"><sub><b>Admin 2FA Console &amp; AI Moderation</b></sub></td>
  </tr>
</table>

## Engineering Highlights

- **Blind Vault Reviews (7-Layer Anonymity + HKDF-SHA256):** Zero author FK, UTC-day coarsening, distinct `REVIEW_PEPPER_SECRET` nullifiers, Burn Receipt, and 4-threat anti-astroturfing defense.
- **Zero-Deadlock Concurrency:** Deterministic `ORDER BY id ASC FOR UPDATE` + `btree_gist` exclusion constraints for Panel Self-Scheduling and strict `jobs → applications → offers` lock ordering for Offer Headcount.
- **URL-Scoped Multi-Tenant RBAC + 42/42 RLS + Zero-Polling Bell:** Every `/workspace/[orgSlug]` route verifies `(userId, orgSlug)` directly against `members`/`job_collaborators`, backed by default-deny PostgreSQL RLS and visibility-throttled notifications.
- **3-Layer AI Safety & PDPL (Law 91/2025/QH15):** Domain-locked Pre-Router, PII redaction (`redactCvPii`/`redactAdminAiText`), `<untrusted_data>` prompt isolation, explicit consent logs, 30-day CV auto-purge, JSON export, and instant session revocation.
- **`$0/mo` Production + Agent Readiness:** Runs on Vercel Hobby (`sin1`), Supabase Free (`pg.Pool` `:6543`), Upstash Redis REST, Resend, and GitHub Actions Cron, exposing JSON-RPC `/mcp` (6 read-only tools), `/openapi.json`, and `/llms.txt`.

## Architecture

```mermaid
flowchart LR
    Client["Browser / PWA / AI Agent"] --> Proxy["src/proxy.ts (Auth Gate + Private noindex)"]
    Proxy --> App["Next.js 16 App Router (RSC, Actions, API)"]
    App --> Auth["Better Auth (UUID, TOTP 2FA, ES256 JWKS)"]
    App --> DB[("PostgreSQL 16 + Drizzle (42 RLS Tables)")]
    App --> Redis[("Upstash Redis REST (Fail-Open Memory Fallback)")]
    App --> Storage["Supabase Storage (4 MB Private CV PDF)"]
    App --> Realtime["Supabase Realtime (Custom OIDC Broadcast)"]
    App --> AI["Gemini AI (3-Layer Safety + 10s Bounded Timeout)"]
    App --> Mail["Resend Mail (OTP, .ics, Alerts)"]
```

## Quick Start

```bash
git clone https://github.com/giakietdev/tuyen-dung-IT.git && cd tuyen-dung-IT
cp .env.example .env.local
docker compose up -d
pnpm install && pnpm db:migrate && pnpm db:seed && pnpm dev
```

Open `http://localhost:3000`. Upstash Redis, Resend, Supabase Storage, and Gemini AI degrade gracefully to local fallbacks when unset.

<details>
<summary><b>Demo Accounts &amp; 4-Portal Walkthrough</b></summary>

| Portal | Route | Seeded Account | Password / 2FA |
| :--- | :--- | :--- | :--- |
| **Platform Admin** | `/admin` | `admin@vnitjobs.me` (`superadmin`) | `VnItJobs@2026!` · Backup code `VNIT-1001` |
| **Employer Owner** | `/workspace/techviet-labs/applicants` | `hr-lead@techviet.vn` | `VnItJobs@2026!` |
| **Hiring Manager** | `/workspace/techviet-labs/applicants` | `techlead@techviet.vn` | `VnItJobs@2026!` |
| **Candidate** | `/candidate` | `dev.minh@example.com` | `VnItJobs@2026!` |

</details>

<details>
<summary><b>Engineering Guardrails &amp; Architecture Trade-Offs</b></summary>

- **Static Architecture Guardrails (`tests/unit/architecture.guard.test.ts`):** Enforces zero root `layout.tsx` canonical/OG URL overrides, public docs hygiene, bounded Gemini timeouts + `attempts: 1`, dynamic extension schema resolution (`unaccent`/`pg_trgm`), and `sb_secret_` Bearer protection.
- **Supavisor `:6543` Stability:** Uses `pg.Pool` (`drizzle-orm/node-postgres`) with `<= 4` concurrent queries per request batch and sequential queries inside transactions.
- **Documented Trade-Offs:** Next.js App Router CSP uses `'unsafe-inline'` (no per-request nonce); Supavisor `:6543` TLS defaults to `rejectUnauthorized: false` without a custom CA bundle (documented in [`SECURITY.md`](./SECURITY.md)).

</details>

<details>
<summary><b>Documentation Index</b></summary>

| Document | Scope |
| :--- | :--- |
| [`docs/v2/SPEC.md`](./docs/v2/SPEC.md) | Product & functional specification across all 4 portals |
| [`docs/v2/ARCHITECTURE.md`](./docs/v2/ARCHITECTURE.md) | System topology, 42 PostgreSQL tables, auth, Realtime, and cron design |
| [`docs/v2/DESIGN.md`](./docs/v2/DESIGN.md) | Playful Startup Craft Daylight design system & WCAG AA tokens |
| [`docs/v2/ROADMAP.md`](./docs/v2/ROADMAP.md) · [`docs/v2/STATUS.md`](./docs/v2/STATUS.md) | Release milestones, audit remediation ledger, and CI verification evidence |
| [`SECURITY.md`](./SECURITY.md) | Defense-in-depth controls, documented trade-offs, and disclosure policy |
| [`public/openapi.json`](./public/openapi.json) · [`public/llms.txt`](./public/llms.txt) | OpenAPI 3.1 REST v1 spec, MCP `/mcp`, and AI agent discovery guide |

</details>

---

<div align="center">
Built by <strong>Gia Kiet</strong> (<a href="https://github.com/giakietdev">@giakietdev</a>) · <a href="./LICENSE">MIT License</a>
</div>
