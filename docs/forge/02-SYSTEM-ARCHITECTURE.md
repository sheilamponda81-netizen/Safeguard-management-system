# 02 — System Architecture

**Document purpose:** a technical map of Safeguard sufficient for an experienced engineer unfamiliar with the project to maintain it. Written from direct inspection of the repository at `/home/user/Safeguard-management-system`, branch `claude/perf-batch-a-employees`, with full git history available back to 2026-06-16. Every claim below is either **VERIFIED** (I read the file/ran the command cited) or **INFERRED** (my reasoning from what I verified, explicitly flagged). No secret values are reproduced — only environment variable *names*.

---

## 1. Technology stack (VERIFIED — `package.json`)

| Layer | Technology |
|---|---|
| Language | TypeScript 5.2, React 18.2 |
| Build tool | Vite 5 (`vite.config.ts`) |
| Styling | Tailwind CSS 3.4 + `class-variance-authority`/`clsx`/`tailwind-merge` |
| UI primitives | Radix UI (`@radix-ui/react-dialog`, `-dropdown-menu`, `-slot`, `-tabs`, `-toast`) wrapped by a small hand-rolled component library |
| Icons | `lucide-react` |
| Charts | `recharts` |
| PDF generation | `jspdf` + `jspdf-autotable`, `@react-pdf/renderer`, `html2canvas` |
| Notifications | `sonner` (toast) |
| Backend-as-a-service | `@supabase/supabase-js` 2.107 — Postgres + Auth + Storage + Edge Functions |
| Testing | Vitest 4 (unit/integration), Playwright 1.62 (e2e) |
| Lint | ESLint 8 + `@typescript-eslint`, `eslint-plugin-react-hooks` |
| Deployment | Vercel (confirmed via this engagement's direct Vercel MCP tool use this session — project `safeguard-management-system`, team `sheil`) |

No server framework (Express/Next/etc.) exists in this repo — **the entire client is a Vite-built static SPA**; all server-side logic lives in Supabase (Postgres functions/RLS) or in four Supabase Edge Functions (§6).

---

## 2. Repository organization (VERIFIED)

```
src/
  App.tsx              -- the whole app's shell: auth/session bootstrap, role→page-list resolution, lazy page loader
  main.tsx             -- Vite/React entry point
  data.ts               -- shared constants/formatters (e.g. formatKwacha)
  lib/supabase.ts       -- the one Supabase client instance, env-var validated at import time
  components/           -- shared/cross-page components (see §5)
    ui.tsx              -- the entire shared component library in one file (Card, Button, Badge, Input, Select,
                            PageHeader, Table/THead/TBody/TR/TH/TD, Modal, Tabs, EmptyState, StatCard)
  pages/                -- 54 files; one React component per sidebar nav item, plus co-located *.test.ts files
                            that pin page-level behavior by reading the page's own source as text (no React
                            component-rendering test infra is installed — see §8)
  hooks/                -- small reusable hooks (e.g. useDebouncedValue)
  utils/                -- the bulk of business logic (see §4) — over 150 files, each independently unit-testable
supabase/
  migrations/            -- 103 timestamped SQL files, the authoritative schema history (see §3)
  functions/             -- 5 Edge Functions: backup, create-user, disable-user, rollback, update-user (see §6)
  ci/                    -- apply_ci_schema.sh + bootstrap_stub.sql: rebuilds the schema from scratch against a
                            disposable Postgres for CI and local integration testing
  release/               -- hand-written runbooks from the most recent production release (migration execution
                            plan, deployment checklist, backup procedure) — process documentation, not code
e2e/
  static/                -- Playwright specs that need no backend (login page, app shell) — run in CI today
  authenticated/         -- Playwright specs that need a real staging Supabase project + 4 seeded role accounts
                            (gated behind env vars; report SKIPPED, never silently green, when absent)
.github/workflows/ci.yml -- the only CI pipeline: type-check → lint → test → build, against a disposable Postgres
AUDIT_REPORT.md, DATA_INTEGRITY_REVIEW.md, OCTOBER_PAYROLL_HOTFIX_REPORT.md, PERFORMANCE_REPORT.md,
SECURITY_REVIEW.md, STAGING_VALIDATION_PLAN.md, TEST_PLAN.md
                         -- pre-existing root-level engineering reports from earlier development phases;
                            see 03-DEVELOPMENT-HISTORY.md for what each documents
```

There is **no `src/api` or `src/server` directory** — pages call `supabase` (the PostgREST/Supabase JS client) directly, with business logic pushed down into either (a) a `src/utils/*.ts` helper the page imports, or (b) a Postgres function/RPC, or (c) an RLS policy. This "thin client, thick database" shape is consistent across the whole codebase (INFERRED from reading ~15 representative pages/utils; not exhaustively verified for all 54 pages).

---

## 3. Database architecture (VERIFIED — `supabase/migrations/`, 103 files)

### 3.1 History and a documented gap

The earliest three migrations (`20240618000000_create_indexes.sql`, `20240619000000_tenant_isolation.sql`, `20240619000001_create_tenants.sql`) only `ALTER` tables that are **assumed to already exist** — they were never the source of the base schema. `20260727000000_reconstructed_base_schema.sql`'s own header (read in full) explains why: the original tables (`employees`, `profiles`, `payroll`, `attendance`, `applicants`, `payment_status`, `positions`, `employee_deductions`, `user_roles`, `system_settings`, `audit_logs`, `terminal_dues`, `regions`, `companies`) were created directly against a live Supabase project (the file says "via Lovable and/or the Supabase dashboard"), **outside version control**, before this repository's migration history began. That file is an explicit, labeled *reconstruction* (derived by reading how `src/**/*.ts(x)` calls `.from('table').select/insert/update`), **not a production dump**, and its own header warns it may not match the real production schema column-for-column, and must never be run against the existing production project. This is a real, acknowledged gap in schema provenance for the system's first ~6 weeks (pre–2026-07-27) — see `10-EVIDENCE-AND-LIMITATIONS.md`.

### 3.2 Multi-tenancy (VERIFIED)

Every tenant-scoped table carries a `tenant_id` column; `20240619000000_tenant_isolation.sql` and `20240619000001_create_tenants.sql` establish `tenants` as the top-level isolation boundary, enforced via Row Level Security (RLS), not application-layer filtering. Later hardening passes (`20260727000001_security_hardening.sql`, `20260803000000_role_level_rls_hardening.sql`, `20260817000009_runtime_privilege_hardening.sql`, `20260908000000_employees_attendance_payroll_legacy_role_hardening.sql`, `20261013000000_attendance_resolve_tenant_scope_and_coverage_window_fix.sql`) progressively tightened this model — the number and recency of these migrations (spanning July through December 2026) indicates tenant isolation was treated as an evolving, actively-audited concern, not a one-time setup (INFERRED from the pattern of filenames + the fact several are titled "hardening").

### 3.3 Major table groups (VERIFIED by migration filenames; not all table DDL individually re-read)

- **Identity/org**: `tenants`, `profiles`, `regions`, `companies`, `user_roles`, `role_permissions` (functional-role permission grants, see §4.2)
- **Workforce**: `employees` (+ an `employees_general` *view* — confirmed in this session's own direct work on `src/pages/Employees.tsx` and `Payments.tsx` — used as the non-sensitive read surface so pages never need direct `employees` table access for routine listing)
- **Attendance**: `attendance`, `attendance_audit_log`, `attendance_reconciliation_flags`, `hikcentral_person_mappings`, `hikcentral_raw_events`, `hikcentral_import_batches`, `fingerprint_coverage_confirmations` — this is the largest, most-migrated subsystem (see `05-HARDWARE-INTEGRATIONS.md` for the full attendance-engine architecture)
- **Payroll/finance**: `payroll`, `payment_status`, `employee_deductions`, `salary_advances`, `payroll_refund_adjustments`, `payroll_deduction_snapshots` (per earlier migration names referenced in this session's own PR #82 work)
- **Terminal Dues**: a separately-modernized subsystem (`terminal_dues/phase1..phase3` branches, `terminal-dues/legacy-payment-allocation-guard` — see `03-DEVELOPMENT-HISTORY.md`) with its own batch/calculator/exit-record tables
- **Recruitment**: `applicants` and related
- **System**: `system_settings` (drives `current_payroll_month` and company branding — the source of a recurring historical bug class, see `07-ENGINEERING-LESSONS.md`), `audit_logs`

### 3.4 Business logic lives in Postgres functions (VERIFIED, multiple direct reads this session and in-repo)

Rather than compute attendance/payroll outcomes in the client, the authoritative logic is implemented as `SECURITY DEFINER` Postgres functions, e.g. `attendance_resolve_and_calculate`, `attendance_engine_calculate`, `attendance_coverage_explain`, `roster_resolve_schedule`, `roster_assign_recurring_pattern`, `attendance_apply_automatic`, `attendance_month_end_summary`. Every such function this session directly read:
- Sets `SET search_path = public, pg_temp` (defends against search-path hijacking in `SECURITY DEFINER` functions).
- Explicitly `REVOKE`s from `PUBLIC, anon` and `GRANT EXECUTE` only `TO authenticated`.
- Re-derives authorization from the caller's own `profiles` row inside the function body (never trusts a client-supplied role flag).

This is a deliberate, consistently-applied pattern across the attendance/payroll engine (VERIFIED by direct reading of `20261206010000_attendance_method_gate_hardcoded_pending.sql`, `20261207010000_reapply_attendance_method_gate.sql`, `20261207020000_attendance_premature_absence_function_hardening_only.sql` in this and prior sessions).

### 3.5 CI's disposable-Postgres testing model (VERIFIED — `.github/workflows/ci.yml`, `supabase/ci/apply_ci_schema.sh`)

CI runs a `postgres:16` service container, applies every migration from scratch via `supabase/ci/apply_ci_schema.sh` (a documented `SKIP_MIGRATIONS` list excludes 2–3 files whose preconditions only hold against a pre-populated database — see that script's own header), then runs `npm test` with `ATTENDANCE_PARITY_REQUIRE_DB=1`, which turns "no reachable Postgres" in the attendance/payroll integration suites into a hard failure instead of a silent skip. This is the **same mechanism** used locally in this session to verify the perf-batch-a branch (confirmed working end-to-end this session: schema rebuild, 2390 tests passing).

---

## 4. Backend/business-logic architecture (VERIFIED)

### 4.1 No custom backend server

All "backend" is one of:
1. **Supabase Postgres** — tables, RLS policies, and `SECURITY DEFINER` functions (§3.4).
2. **Supabase Edge Functions** (Deno, `supabase/functions/*`) — exactly 5: `backup`, `create-user`, `disable-user`, `rollback`, `update-user`. Each uses the Supabase **service-role key** (never exposed client-side) to perform an operation the anon/authenticated roles must never be able to do directly. `create-user/index.ts`'s own header (read in full) documents *why* it exists: the prior client-side flow called `supabase.auth.signUp()` — which authenticates as the **new** user, not the calling admin — followed by a direct client `profiles` INSERT the caller could forge arbitrary `role_level`/`is_super_admin`/`tenant_id` values into. The Edge Function re-derives the caller's own authorization server-side from their verified JWT, reproducing (deliberately, and by comment, kept in sync with) the same `is_business_admin()`/`is_super_admin()` logic the SQL layer uses, because a service-role Postgres connection has no `auth.uid()` session context to call those SQL helpers against directly.
3. **PostgREST**, via `@supabase/supabase-js`, for everything else — pages call `.from('table').select/insert/update/.rpc(...)` directly; RLS is the only access-control layer for this path.

### 4.2 Authorization model (VERIFIED — `src/utils/permissions.ts`, `src/utils/currentProfile.ts`, `src/App.tsx`)

Two coexisting authorization schemes, by design (not drift — the newer scheme was added deliberately alongside the old one):

- **Legacy**: `profiles.role_level` (1 = Business Admin/full access, 2 = mid-tier, 3 = limited, 4 = "Legacy Staff" — see `App.tsx`'s `rolePages` map). A non-null `role_level` on a profile marks it legacy.
- **Functional roles** (added `20260817000000_functional_role_permissions_foundation.sql`): `role_level IS NULL` + a named role (`admin`, `hr_manager`, `accountant`, `operations_manager`) whose capabilities come from a `role_permissions` grant table, checked against a fixed `PERMISSIONS` constant map in TypeScript (`src/utils/permissions.ts`) that is **manually kept in sync** with the SQL-seeded permission keys — the file's own comment states there is deliberately no single shared source between SQL and TypeScript for this "small, fixed" permission set.
- `is_super_admin` is a separate boolean, independent of `role_level`, checked in both the SQL helper functions and in page-level gates (`canChooseAnyRegion`, `canActOnRegion` in `src/utils/permissions.ts`, reused across Employees/Attendance/other pages — a pattern this session's own work on `Employees.tsx` directly confirmed).

Session bootstrap (`App.tsx`, read in full): on load, checks a `sessionStorage` cache (`sb-session-cache`) for a fast path when the cached profile has a real (legacy) `role_level` number — because `rolePages[role_level]` is a pure function of that number and needs no network round-trip. A functional-role account (`role_level` null) always falls through to a full `getCurrentProfile()` + `getMyPermissions()` fetch, because its allowed pages depend on a permission *set*, not a cacheable number. A hard 15-second fallback timeout force-completes loading if the session check hangs.

### 4.3 Audit logging (VERIFIED — `src/utils/auditLogger.ts`)

A single `logAudit({ action, entity_type, entity_id?, old_data?, new_data?, region_id? })` helper, called from most mutation paths across the app (Employees, Payments, Payroll, Attendance, etc. — confirmed directly in this session's own reading of `Employees.tsx` and `Payments.tsx`). It fails soft: errors writing an audit row are caught and logged to console, never thrown back to block the mutation that triggered them.

### 4.4 Error handling (VERIFIED — `src/utils/errorHandler.ts`)

A small typed error hierarchy (`AppError` base, `NetworkError` subclass seen) carrying a `userMessage` distinct from the internal `message`, plus a `code`/`statusCode`. Not exhaustively verified how consistently every page actually uses this hierarchy vs. ad hoc `catch (err) { console.error(...); showNotification(...) }` (the latter pattern was directly observed as dominant in `Employees.tsx`/`Payments.tsx` this session — INFERRED that `errorHandler.ts`'s typed hierarchy is used more selectively, not universally).

### 4.5 Input sanitization (VERIFIED — `src/utils/securityHeaders.ts`)

A client-side `sanitizeInput()` HTML-escapes and strips a fixed list of SQL keywords from free-text fields before sending them to Supabase. This is **defense in depth only** — the real SQL-injection protection is PostgREST's parameterized queries; this function cannot be the only safeguard and should not be read as one (INFERRED risk framing; the function's existence and use at mutation call sites is VERIFIED).

---

## 5. Frontend architecture (VERIFIED — `src/App.tsx`, `src/components/Sidebar.tsx`, `src/components/ui.tsx`)

### 5.1 No router — a state machine instead

There is **no `react-router` or any URL-based routing**. `App.tsx` holds a single `nav: NavKey` state; the sidebar/bottom-nav call `onNavigate(key)` to change it; `renderPage()` looks up `pageComponents[nav]` and renders it inside a `<Suspense>` boundary. Every page is **code-split via `React.lazy`**, wrapped in a `safeLazy()` helper that catches a failed dynamic import and renders an inline "Failed to load component / Refresh Page" fallback instead of crashing the whole app. There is no URL deep-linking: reloading the page always returns to `nav`'s default (`"dashboard"`), and no page can be bookmarked or shared by link (INFERRED consequence of the state-only nav; not separately tested here, but follows directly from the code read).

### 5.2 Role-gated navigation

`Sidebar.tsx` maintains its own `roleMenuItems: Record<number, NavKey[]>`, structurally parallel to (but a **separately maintained duplicate of**) `App.tsx`'s `rolePages` map and `resolveAllowedPages()`'s functional-role resolution. Both must agree for a role's nav items and reachable pages to match; `App.tsx` also force-redirects to `dashboard` if the current `nav` ever falls outside `allowedPages` (e.g. after a permission change). (INFERRED risk: two independently-maintained page-list-by-role maps is a drift hazard — flagged for `07-ENGINEERING-LESSONS.md` / `06-CURRENT-STATE.md`, not confirmed to have actually drifted at the time of this inspection.)

### 5.3 Shared component library (VERIFIED — `src/components/ui.tsx`)

One file exports the entire design-system primitive set: `Card`, `StatCard`, `Button`, `Badge`, `Input`, `Select`, `PageHeader`, `Table`/`THead`/`TBody`/`TR`/`TH`/`TD`, `Modal`, `Tabs`, `EmptyState`. Every page composes pages from these rather than raw HTML (confirmed directly across Employees.tsx/Payments.tsx this session). Supplementary shared components live as separate files in `src/components/`: `Pagination.tsx`, `MonthSelector.tsx`, `MonthSettings.tsx`, `ErrorBoundary.tsx`, `EmptyState.tsx`, `PageLoader.tsx`, `FeatureGate.tsx`, `CopyFromPreviousModal.tsx`, `UserManagement.tsx`, `AuditLogs.tsx`, `AttendanceReasonModal.tsx` (the last has a co-located `.test.ts`, one of the few component-adjacent tests in the repo).

### 5.4 Bundling/code-splitting strategy (VERIFIED — `vite.config.ts`)

Hand-tuned `manualChunks`: React core, Supabase split into 4 sub-packages (`supabase-js`/`auth-js`/`storage-js`/`functions-js`), charts (recharts) and PDF (jspdf + jspdf-autotable/html2canvas) each split into their own chunks, icons (`lucide-react`) isolated, plus `vendor-ui`/`vendor-utils` buckets. Brotli and gzip pre-compression at build time (`vite-plugin-compression`, 10KB threshold). `console`/`debugger` statements are stripped in production builds (`esbuild.drop`). This chunking strategy was inspected and **deliberately left unchanged** during this session's own Batch A performance work, per that work's own "inspect before changing" instruction — confirmed still in effect as of this read.

### 5.5 Data-fetching pattern: no shared cache/query library

There is **no React Query / SWR / RTK Query** anywhere in `package.json`. Every page manages its own `useState`/`useEffect`/`useCallback` fetch lifecycle directly against the Supabase client — each page independently owns loading/error state, debouncing, and (as of this branch) stale-request handling. Three small reusable utilities were added in **this branch** (`claude/perf-batch-a-employees`, not yet merged to `main` as of this document) to formalize a recurring pattern across pages without introducing a full query library:
- `src/utils/latestRequestGuard.ts` — `createRequestGuard()`: a monotonic token/sequence guard so a slower, superseded async fetch can be detected and its result safely dropped instead of overwriting a newer one's.
- `src/utils/pageLoadingDisplay.ts` — `shouldShowBlockingLoader(isLoading, hasLoadedOnce)`: decides whether a page should show a full blocking spinner (only true before the very first successful load) vs. stay mounted with a background-refresh indicator.
- `src/utils/paymentsQueryValidation.ts` — `paymentsResultsMatchQuery()`: compares the query parameters the currently-displayed data was validated against to the live-selected parameters, specifically to gate financial mutations (Mark Paid, bulk status changes) against being performed on stale/mismatched results.

`Employees.tsx` and `Payments.tsx` are the first two pages wired to this pattern (VERIFIED, this session's own work). Most other pages still use a plain `loading` boolean that blocks the whole page on every refetch — this is a real, current architectural inconsistency, tracked as the next prioritized work (see `06-CURRENT-STATE.md`).

### 5.6 Caching beyond the query layer

`sessionStorage` caches the session/role fast-path (§4.2). `src/utils/currentProfile.ts` module-level-caches the fetched profile per user id (in-memory, not persisted) so multiple pages mounting in the same session don't each independently re-fetch it.

---

## 6. External services and infrastructure (VERIFIED where cited, else INFERRED from this session's own direct tool use — not re-verified by this fork)

- **Supabase** — two projects exist: a production project (`safeguard-final`) and a separate staging project (`Safeguard Management STAGING`). Their literal project refs are deliberately **not reproduced in this document**, since this repository is public — see `10-EVIDENCE-AND-LIMITATIONS.md` for the same redaction rationale applied elsewhere in this document set. This fork did not independently re-verify project identity beyond the two human-readable names; carried over as established fact from this session's own prior direct Supabase MCP tool use (not re-confirmed here).
- **Vercel** — hosts the built SPA (project `safeguard-management-system`, team `sheil`), auto-deploying from GitHub pushes. Production: `https://safeguard-management-system.vercel.app`. Preview deployments exist per-PR/branch but are gated behind **Vercel Authentication (SSO)** — confirmed directly this session (an unauthenticated `curl`/Playwright request to a PR's preview URL returns Vercel's own auth-gate page, not the app), which materially affects how this app can be tested against a live preview without a Vercel-account session.
- **GitHub Actions** (`.github/workflows/ci.yml`) is the only CI; no separate CD pipeline file was found in `.github/workflows/` beyond this one (not exhaustively confirmed — only `ci.yml` was directly read this fork).
- No other third-party SaaS integration (payment gateway, SMS/email provider, etc.) was found in `package.json` or `src/utils/`. HikCentral (biometric terminals) is a **device/LAN integration**, not a cloud SaaS dependency — see `05-HARDWARE-INTEGRATIONS.md`.

---

## 7. Background jobs / automation (PARTIALLY VERIFIED)

No scheduled-job infrastructure (no `pg_cron`, no Vercel Cron config file, no GitHub Actions `schedule:` trigger) was found in this fork's pass. Attendance's "automatic" engine (`attendance_apply_automatic`) and HikCentral import processing are **triggered from the UI** (an admin runs an import/apply action), not on a fixed schedule — this is an INFERENCE from the absence of scheduling config and from this session's own direct familiarity with the attendance-engine call sites (not exhaustively re-verified by re-reading every migration/edge function for a cron trigger this fork may have missed).

---

## 8. Testing architecture (VERIFIED)

- **Vitest** (`vitest.config.ts`, read in full): unit tests throughout `src/utils/*.test.ts`, plus several files that drive **real SQL functions against a disposable Postgres** (same database CI builds — `monthEndAttendanceProtection.test.ts`, `attendanceEngineSqlParity.test.ts`, others), gated by a `databaseReachable()` check + `ATTENDANCE_PARITY_REQUIRE_DB` env var so these report `SKIPPED` (not silently passing) when no Postgres is reachable. `vitest.config.ts`'s own header documents a **known hazard**: multiple such files share one physical disposable Postgres and a single-row `set_caller()` stub table (not per-connection) — concurrent test-file execution can interleave `set_caller()` calls across files and silently run a statement as the wrong caller; this is called out directly in the config's comments as something to keep in mind, not something already fully solved.
- **No `@testing-library/react`** dependency exists anywhere in `package.json`. The established convention (confirmed by multiple `*.test.ts` files' own header comments this session, e.g. `payrollDeductionSnapshotUIWiring.test.ts`, `nonBlockingRefetchLoading.test.ts` from this branch's own Batch A/financial-safety work) is **source-level pinning**: a test reads a page's `.tsx` file as a raw string and asserts a required pattern is present (or a superseded one is absent), rather than rendering the component. This is a deliberate, repo-wide substitute for component testing, not an oversight.
- **Playwright** (`playwright.config.ts`): `e2e/static/*` needs no credentials and runs against a production build (`vite build && vite preview`); `e2e/authenticated/*` needs a real staging Supabase project + 4 seeded role accounts via `E2E_*` env vars, and every describe block calls `requireStagingEnv()`/`test.skip()` so an un-credentialed run reports these as SKIPPED, never a false pass.

---

## 9. UI/UX (VERIFIED where cited; gap assessment partly INFERRED)

### 9.1 Design language
Dark-navy (`#081C3A`) and gold (`#D4A017`) brand palette (seen consistently in `Login.tsx`, `Payments.tsx`, `App.tsx`'s loading screen), Tailwind utility classes throughout, no CSS-in-JS. `lucide-react` is the sole icon set. Card-based layout (`Card` from `ui.tsx`) is the dominant content container across every page sampled this session.

### 9.2 Navigation and layout
Persistent left `Sidebar` (desktop) + `BottomNav` (confirmed imported in `App.tsx`, implying a mobile bottom-tab pattern) + a `TopBar` showing the current page's title/breadcrumb. `mobileOpen` state toggles a mobile sidebar drawer.

### 9.3 Loading/empty/error states
- **Page-level loading**: historically a full-page blocking spinner/"Loading..." text on every data fetch, including background refetches triggered by a filter change — this was directly identified as a user-facing defect in this session's own Batch A work (see `03-DEVELOPMENT-HISTORY.md`) and fixed for Employees/Payments only; most of the other 52 pages still have this pattern (NOT yet verified page-by-page in this fork's pass — flagged as a to-confirm item for `04-FUNCTIONAL-INVENTORY.md`).
- **Component-level loading**: `PageLoader.tsx` is the `<Suspense>` fallback shown while a lazy page chunk itself downloads (distinct from that page's own data-loading state).
- **Empty states**: a shared `EmptyState` component exists in `ui.tsx` and takes an icon/title/description/action — used at least where this session directly observed it; not exhaustively audited for coverage across all list views in this fork's pass.
- **Error states**: a top-level `ErrorBoundary` wraps the authenticated app shell (catches render-time crashes); individual pages additionally catch fetch errors and call `showNotification(message, 'error')` (a toast, via `sonner`) rather than rendering an inline error state in most cases observed this session.

### 9.4 Accessibility
Not assessed in depth by this fork — no explicit accessibility testing tooling (no `axe-core`, no `eslint-plugin-jsx-a11y`) was found in `package.json`. Radix UI's primitives (used for Dialog/Dropdown/Tabs/Toast) provide a baseline of keyboard/ARIA behavior for free where they're actually used, but this fork did not verify how much of the custom `ui.tsx` library (which does NOT appear to wrap Radix — it looks like plain hand-rolled markup, e.g. `Modal`) replicates that baseline. **This is a real gap meriting a dedicated accessibility pass**, not something this inspection can certify either way.

### 9.5 Known visual/UX deficiencies (VERIFIED instances only)
- The blocking-loading-screen-on-every-refetch pattern (§9.3) — confirmed, and the specific user complaint that motivated Batch A ("Salary Advances loaded, while several other pages appeared stuck loading").
- Two duplicated role→page-list maps (`App.tsx` vs `Sidebar.tsx`, §5.2) are a correctness/consistency risk, not yet confirmed to have actually caused a visible bug.
- This fork found a **separate, real, unbatched-query bug** in `Payments.tsx` (discovered via a live browser test against staging this session, not by code reading alone): its attendance query issues one `.in('employee_id', [...])` call with every employee ID in the tenant at once (828 in the staging tenant tested), which returns HTTP 400 for a large tenant and is not error-checked, so the page silently continues with empty attendance data rather than failing closed. This is **in scope for a future performance/correctness batch**, not fixed as of this document (see `06-CURRENT-STATE.md`).

---

## 10. High-level architecture diagram

```mermaid
flowchart TB
    subgraph Client["Browser — Vite-built React SPA (no server framework)"]
        App["App.tsx\n(session bootstrap, role→page resolution)"]
        Sidebar["Sidebar / BottomNav\n(role-gated nav)"]
        Pages["54 lazy-loaded pages\n(src/pages/*.tsx)"]
        Utils["src/utils/*.ts\n(business logic, ~150+ files)"]
        UI["ui.tsx\n(shared component library)"]
    end

    subgraph Supabase["Supabase Project (per environment: production / staging)"]
        Auth["Supabase Auth\n(JWT, GoTrue)"]
        PostgREST["PostgREST\n(.from().select/insert/update/.rpc())"]
        RLS["Row Level Security\n(tenant_id + role_level + is_super_admin)"]
        Functions["SECURITY DEFINER SQL functions\n(attendance engine, roster, payroll RPCs)"]
        DB[("Postgres\n103 migrations")]
    end

    subgraph EdgeFns["Supabase Edge Functions (Deno, service-role key)"]
        CreateUser["create-user"]
        DisableUser["disable-user"]
        UpdateUser["update-user"]
        Backup["backup"]
        Rollback["rollback"]
    end

    subgraph HW["LAN / on-prem hardware"]
        HikCentral["HikCentral biometric terminals\n(see 05-HARDWARE-INTEGRATIONS.md)"]
    end

    App --> Sidebar
    App --> Pages
    Pages --> Utils
    Pages --> UI
    Utils --> Auth
    Utils --> PostgREST
    PostgREST --> RLS --> DB
    PostgREST --> Functions --> DB
    Pages -. "admin actions needing\nservice-role authority" .-> EdgeFns
    EdgeFns --> DB
    HikCentral -. "exported attendance files\nimported via HikCentral Import page" .-> Pages

    Vercel["Vercel (static hosting + build)"]
    GitHub["GitHub Actions CI\n(disposable Postgres, type-check/lint/test/build)"]
    GitHub -. "on push/PR" .-> Vercel
    Vercel --> Client
```

## 11. Authentication / request flow

```mermaid
sequenceDiagram
    participant U as User (browser)
    participant App as App.tsx
    participant SS as sessionStorage cache
    participant SB as Supabase Auth
    participant PG as Postgres (profiles, RLS)

    U->>App: Load app
    App->>SS: Check sb-session-cache
    alt Cached legacy role_level present
        App->>App: setAllowedPages(rolePages[cached_role_level]) -- instant, no network call
    else No usable cache
        App->>SB: auth.getSession()
        SB-->>App: session or null
        alt session exists
            App->>PG: getCurrentProfile() (profiles + regions join)
            PG-->>App: profile row (role_level, is_super_admin, tenant_id, region_id)
            alt role_level is NULL (functional-role account)
                App->>PG: getMyPermissions() (role_permissions lookup)
                PG-->>App: permission set
            end
            App->>App: resolveAllowedPages(profile, permissions, rolePages)
            App->>SS: cache session (+ role_level if legacy)
        else no session
            App->>U: render LoginPage
        end
    end
    Note over App: 15s fallback timeout force-completes loading if this hangs
```

## 12. Example data flow: Employees search → results (current, non-blocking architecture)

```mermaid
sequenceDiagram
    participant U as User
    participant Emp as Employees.tsx
    participant Guard as latestRequestGuard
    participant SB as Supabase (employees_general + RLS)

    U->>Emp: Types in Company filter
    Emp->>Emp: useDebouncedValue (300ms)
    Note over Emp: currentPage resets to 1 immediately on any filter change
    Emp->>Guard: start() -- new request token
    Emp->>SB: fetchAllPages() (paginated .range() query, tenant/region-scoped by RLS)
    Note over Emp,U: Page stays mounted & interactive;\nsmall "Updating results..." indicator shown\n(hasLoadedOnce=true, so no blocking spinner)
    SB-->>Emp: rows
    Emp->>Guard: isLatest(token)?
    alt still latest
        Emp->>Emp: setEmployees(rows) -- applied
    else superseded by a newer request
        Emp->>Emp: result dropped silently
    end
```

---

## Cross-references
- Hardware/device integration detail (HikCentral terminals, protocols, event processing): `05-HARDWARE-INTEGRATIONS.md`.
- Per-feature implementation status: `04-FUNCTIONAL-INVENTORY.md`.
- How this architecture got here (phases, major rewrites, the Batch A/B performance initiative): `03-DEVELOPMENT-HISTORY.md`.
- Current branch/commit state, open PRs, known bugs: `06-CURRENT-STATE.md`.
- Security/reliability risk assessment: folded into `06-CURRENT-STATE.md` §"Production-readiness risks" per this document set's index (`00-INDEX.md`).

---
*Written by a Claude Code fork, PROJECT FORGE engineering-intelligence recovery, 2026-12-04. Scope: system architecture + UI/UX only. No source files were modified.*
