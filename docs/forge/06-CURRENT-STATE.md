# 06 — Current Engineering State

**Snapshot taken:** 2026-12-04, by direct inspection of the live repository and GitHub API (not from memory or prior reports). See `10-EVIDENCE-AND-LIMITATIONS.md` for full methodology.

## 1. Repository / branch / commit

```
Branch:        claude/perf-batch-a-employees
HEAD commit:   4ba68204c3c21621bc65767c094b7fe163343fbc
HEAD message:  fix(payments): block financial mutations against stale or mismatched results
HEAD date:     2026-12-03 20:31:05 +0000
Working tree:  clean except for this documentation task itself
               (`git status --short` shows only `?? docs/` — the
               docs/forge/ directory this task and its sibling agents
               are writing into; nothing else uncommitted)
```

Full git history is available on this checkout as of this task (359 commits back to the `2026-06-16` initial commit — the repo was shallow at the start of this documentation effort and was deliberately unshallowed mid-session; see `10-EVIDENCE-AND-LIMITATIONS.md`).

Recent commit sequence (`git log --oneline -15`), oldest of this slice first:
```
f77b917 Merge PR #84 (HikCentral timeout chunked auto-apply)
30e4124 fix(attendance): gate absences on post-checkout evidence confirmation, reverse premature Nov27 rows
e2425fd test(attendance): verify shift completion and post-checkout coverage requirement
7fe0a3f test(attendance): use a true on-time 06:10 Blantyre check-in
6c6db25 fix(attendance): close incident-linked site alerts when affected absences are invalidated
769b9df fix(migration): terminate function definitions with semicolons
ce35362 test(attendance): drop unused fixture identifier caught by strict TypeScript
6241337 test(attendance): supply required assigned_by for fingerprint terminal fixture
46a0673 Merge PR #85 (attendance evidence date finalization)
348fd1a fix(attendance): audit corrected auto-absence as Pending, satisfying required new_status
0641c75 Merge PR #86 (fix/nov27-absence-audit-null-status)
3b2e9d3 Salary Advances + Payroll/Payslip financial transparency audit and fixes (#82)
dbbf66b perf(batch-a): stop unmounting Employees/Payments on every filter refetch
6cd2054 fix(ci): stop monthEndAttendanceProtection's overnight-shift test drifting out of its 35-day window
4ba6820 fix(payments): block financial mutations against stale or mismatched results  (HEAD)
```

## 2. Open pull requests (live GitHub state, checked directly)

| PR | Title | Branch | Draft | State | Mergeable |
|---|---|---|---|---|---|
| **#88** | `perf(batch-a): non-blocking Employees/Payments search & filters` | `claude/perf-batch-a-employees` | **yes** | open | `mergeable: true`, `mergeable_state: clean` |
| **#87** | `Fix PR #85 remediation audit required actor` | `fix/nov27-audit-actor-20261128` | no | open | GitHub has not computed a merge-ability verdict yet (`mergeable: null`, `mergeable_state: unknown`) — needs a fresh check before acting on it |

PR #88 is this session's own work (the current Safeguard Performance & Responsiveness initiative, "Batch A"). Its CI on HEAD (`4ba6820`) is green:

```
Vercel Preview Comments            completed  success
Type-check, lint, test, build      completed  success
```

PR #87 is **not this session's work** and was not otherwise investigated as part of this documentation task — it is simply confirmed open and unmerged, and is a real outstanding item for the team.

## 3. Verification actually run for this snapshot

| Check | Command | Result |
|---|---|---|
| Type-check | `npx tsc --noEmit -p tsconfig.json` | **Clean** — exit 0, no output |
| Lint | `npm run lint` | **0 errors**, 233 pre-existing warnings (all `@typescript-eslint/no-explicit-any`, scattered across `src/utils/*` and `supabase/functions/*`) |
| Unit/regression tests | `npx vitest run` (no local Postgres running) | **2064 passed, 326 skipped, 0 failed** (131 test files: 112 passed, 19 skipped). The 326 skips are the DB-dependent integration suites (disposable-Postgres-backed) that correctly self-skip when no Postgres is reachable, per their own `databaseReachable()` guards — this is expected, honest behavior, not a hidden failure. A full, zero-skip run (2390/2390 passing) was obtained earlier in this same session by standing up a disposable Postgres via `supabase/ci/apply_ci_schema.sh`, matching exactly how CI runs it. |

No build was run for this snapshot (not requested; CI's own build step already reports success above).

## 4. Known, currently-open issues (discovered this session, not yet fixed)

1. **Payments.tsx unbatched attendance query (correctness + reliability bug).**
   `src/pages/Payments.tsx`, inside `fetchPaymentData`'s attendance fetch:
   ```ts
   const { data: attendanceData } = await supabase
     .from('attendance')
     .select('employee_id, status')
     .gte('date', monthStart).lte('date', monthEnd)
     .in('employee_id', employeeIds);
   ```
   This sends **one** `.in('employee_id', ...)` call with *every* employee ID in the tenant, instead of using the batching helper (`fetchInEmployeeIdBatches`, `src/utils/employeeBatchFetch.ts`) already used elsewhere in this codebase for exactly this problem. Confirmed this session via a real Playwright run against the staging Supabase project with an ~828-employee tenant: the request returns **HTTP 400** (request URL too long). The query's `error` is never destructured or checked, so the page does not fail — it silently continues with `attendanceData = []`, meaning every employee's live-estimated net pay is computed with **zero attendance deductions** for any tenant large enough to hit this. Not fixed (explicitly out of scope for PR #88, flagged on the PR instead as a Batch B/C candidate).

2. **`system_settings` returns 401 for at least one real role.**
   Confirmed this session via the same staging browser run: a `GET .../system_settings?select=key,value&key=in.(company_name,...)` call (used for the company-branding header/logo) returned HTTP 401 for a `role_level: 1` (Business Admin-equivalent) staging account. Likely an RLS policy gap for non-super-admin roles on this table. Cosmetic in effect (branding only) but is a genuine authorization-surface finding, not investigated further.

3. **SAFEGUARD PERFORMANCE & RESPONSIVENESS initiative is only through "Batch A."**
   The user's own multi-phase plan (Batch A = Employees + Payments, done, PR #88) explicitly still has Batch B (Dashboard, Attendance, Roster Management, Payroll Manager, Salary Advances, Reports — "slow initial loading" per the user's own words) and Batch C/D (DB/query-layer and bundle/startup work) **not started**. This is intentional, incremental scope — not a regression — but is the single largest piece of outstanding, explicitly-requested work.

4. **PR #87 unresolved.** Open, not this session's branch, mergeability unknown as of this snapshot. Needs attention from whoever owns that branch.

## 5. Security / reliability / engineering-maturity snapshot

This section is a **pointer to existing evidence**, not a new audit — see `AUDIT_REPORT.md` and `SECURITY_REVIEW.md` (repository root) for the full, dated findings. Spot-checked for currency during this task:

- **RLS coverage:** `grep -c 'ENABLE ROW LEVEL SECURITY\|CREATE POLICY' supabase/migrations/*.sql` totals **317** matching statements across the migration set (RLS is defined inline in many migrations, not only in filenames containing "rls"). `SECURITY_REVIEW.md`'s authorization matrix (last updated 2026-08-04) documents specific, still-relevant gaps verbatim, most importantly: **`attendance` has no role check on INSERT/UPDATE/DELETE at the RLS level** — a Staff-level account that cannot even see the Attendance page in the UI could still write attendance rows via a direct API call, per that review. This was **not re-verified** in this task (would require live per-role credentials) — treat as still-open unless a later pass confirms otherwise.
- **Known unresolved critical dependency vulnerability:** `AUDIT_REPORT.md` documents (via `npm audit --json`, re-verified there after an earlier pass's grep-based count was found to be wrong) a critical `jspdf`/`dompurify` vulnerability, unresolved because the available fix is a breaking major-version upgrade that could not be visually verified for payslip PDF output in that environment. Not re-checked in this task.
- **Input handling:** `src/utils/securityHeaders.ts` exports a single `sanitizeInput()` — an HTML-entity-escaping + SQL-keyword-stripping regex utility — used in only **4** files under `src/pages` (`grep -rl "sanitizeInput(" src/pages | wc -l`). The Supabase client's parameterized queries are the real injection defense; `sanitizeInput` is a shallow, additional layer applied inconsistently. Not a new finding — consistent with `SECURITY_REVIEW.md`'s own framing that this is a static-reading review, not a penetration test.
- **Secrets hygiene:** `.env.example` and `.env.test.example` contain only placeholder values (`your-project-ref.supabase.co`, `your-anon-public-key`, `test-placeholder-anon-key`); `.env.local` exists locally (gitignored) with a real **anon** (publishable) key for the staging project only — never a service-role key. No literal secret is reproduced in this document per task restrictions.
- **Dependency currency:** `npm outdated` (spot run this session) shows numerous packages 1–2 major versions behind — e.g. `eslint` 8.57 vs. latest 10.16, `@typescript-eslint/*` 6.21 vs. 8.74, `@vitejs/plugin-react` 4.7 vs. 6.3, `@types/react` 18.3 vs. 19.3 (React itself appears pinned to the 18.x line). Not a security finding on its own, but relevant to long-term maintainability and to any future React 19 migration.
- **TypeScript error-count discrepancy worth flagging, not silently reconciling:** `AUDIT_REPORT.md` (2026-08-04 pass) recorded a verified baseline of **211–218 `tsc` errors** on the `audit/full-system-hardening` branch at that time. `npx tsc --noEmit` on **this** branch, today, is **clean (0 errors)**. These are different branches at different times four months apart, so this is not a contradiction — most plausibly the underlying errors were fixed in the many PRs merged since (see `03-DEVELOPMENT-HISTORY.md`) — but no commit-by-commit reconciliation was done here. Flagged as a fact pattern worth being aware of, not resolved.

## 6. Recommended immediate priorities (ranked)

1. **Get PR #88 reviewed and, once approved, merged/deployed.** CI is green, the financial-safety correction the user requested is verified (unit tests + real staging browser run); it is simply waiting on the user's own sign-off, per explicit instruction not to merge/deploy without approval.
2. **Resolve PR #87** (`fix/nov27-audit-actor-20261128`) — determine its current mergeability and whether it is still needed, abandoned, or blocked.
3. **Fix the Payments.tsx unbatched-attendance-query bug** (item 4.1 above) — real, reproducible, affects net-pay accuracy for any large tenant, not just a performance nuisance.
4. **Begin Batch B of the performance initiative** (Dashboard/Attendance/Roster/Payroll/Salary Advances/Reports) — the next explicitly-requested piece of work.
5. **Investigate the `system_settings` 401** (item 4.2 above) — likely a small, well-scoped RLS fix.
6. **Re-verify the `attendance` RLS gap** `SECURITY_REVIEW.md` flagged, with real per-role credentials if/when available, since it was never executed against a live database.

## 7. Related documents

- `10-EVIDENCE-AND-LIMITATIONS.md` — exactly what was inspected to produce this document and what could not be.
- `03-DEVELOPMENT-HISTORY.md` / `07-ENGINEERING-LESSONS.md` — how the system arrived at this state.
- `04-FUNCTIONAL-INVENTORY.md` — per-feature implementation status (this document only covers cross-cutting/current-state items, not a feature-by-feature breakdown).
- Repository root: `AUDIT_REPORT.md`, `SECURITY_REVIEW.md`, `DATA_INTEGRITY_REVIEW.md`, `PERFORMANCE_REPORT.md`, `TEST_PLAN.md`, `STAGING_VALIDATION_PLAN.md` — the pre-existing, dated reports this document points to rather than duplicates.
