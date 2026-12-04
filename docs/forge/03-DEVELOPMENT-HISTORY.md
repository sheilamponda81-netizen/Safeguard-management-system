# 03 — Development History

**Evidence basis:** full unshallowed git history (359 commits, 2026-06-16 → 2026-12-03), the complete GitHub pull-request list (88 PRs via `gh api .../pulls?state=all`), migration file timestamps (103 files in `supabase/migrations/`), the existing top-level audit documents (`AUDIT_REPORT.md`, `DATA_INTEGRITY_REVIEW.md`, `OCTOBER_PAYROLL_HOTFIX_REPORT.md`, `PERFORMANCE_REPORT.md`, `SECURITY_REVIEW.md`, `STAGING_VALIDATION_PLAN.md`, `TEST_PLAN.md`), the `supabase/release/` production-release runbooks, and this Claude Code session's own firsthand participation in the two most recent engagements (PR #82 and the in-progress PR #88). Every date/SHA/PR number below was read from one of these sources; nothing is fabricated. Where a conclusion is my own reading of a pattern rather than a directly-quotable fact, it is marked **(inferred)**.

---

## Phase 0 — Pre-history: origin outside version control **(documented, from a migration file's own header)**

The repository's first committed migrations (`20240618000000_create_indexes.sql`, `20240619000000_tenant_isolation.sql`, `20240619000001_create_tenants.sql`) only ever `ALTER TABLE`/add indexes — they assume base tables already exist. They do. The base schema was never captured in version control at all; per `supabase/migrations/20260727000000_reconstructed_base_schema.sql`'s own header:

> "Those original CREATE TABLE statements were never committed to version control — the tables were created directly against a live Supabase project (via Lovable and/or the Supabase dashboard), outside of migrations."

This is a directly-quoted, documented fact, not an inference: **the application was originally scaffolded using Lovable** (an AI app-builder product) and/or manual Supabase-dashboard work, with the database managed out-of-band for some initial period before migration-based schema management was adopted. The 2026-07-27 file is an engineer's best-effort *reconstruction* of that missing base schema (derived by reading the TypeScript call sites), explicitly **not** a database dump, and explicitly not safe to run against the real production project.

## Phase 1 — Initial build and early stabilization (2026-06-16 → 2026-07-30)

- **2026-06-16 12:34** — `3bdbf6e`, "Initial commit: Safeguard HR & Payroll System". The repository begins already containing a substantially complete application (consistent with a Lovable-generated starting point per Phase 0).
- **2026-06-19** — "security updates" (`58c4a9a`). **Note for 07-ENGINEERING-LESSONS.md / SECURITY_REVIEW.md:** this is the commit `SECURITY_REVIEW.md` cites as introducing a hardcoded admin credential into `src/tests/auth.test.ts` — removed from the current tree but **not purged from git history**, and per that document still outstanding: *"Still needs password rotation."*
- **2026-06-22** — Two same-day fixes: "Resolve infinite recursion in logging and alerts" (`04aec9f`) and "Mobile sidebar responsiveness and navigation" (committed twice, `4f8cf8b` then `b52e923` — a same-day re-fix of the same area, an early instance of the "fix, then immediately re-fix the same thing" pattern that recurs throughout this project's history; see 07-ENGINEERING-LESSONS.md).
- This phase has no PR-numbered history (direct commits to the then-only branch) — the PR-and-review workflow visible in GitHub (`PR #1` onward) starts later, once the project moved to feature branches.
- **PR #1**, "Prep for Supabase env config + Vercel deploy" — establishes the Vercel deployment pipeline this project still uses today.
- **PRs #2–#28** (no precise merge dates recoverable from merge-commit messages — most of this range squash-merged without a literal "Merge pull request" commit — titles are the primary evidence): a long sequence of correctness/UX fixes across nearly every page in the product — privilege escalation and silent payment failures (#2), fabricated dashboard chart data replaced with real data (#8), real attendance/payroll/payment correctness bugs across Payroll/Payments/Payslips/Reports/Security/Recruitment (#6, #7, #9, #12, #13, #16, #17, #18, #19), a dead legacy "guard-management" panel removed from `Misc.tsx` (#10), and repeated UI-correctness fixes to the Employees Add/Edit forms (#19, #21, #23, #25, #28). **(inferred)** Titles like "replace fabricated chart data with real system data" (#8) and "replace fabricated attendance numbers and naive payroll fallback" (#16) suggest the Lovable-originated starting point shipped with placeholder/mocked data in several places that had to be found and replaced with real queries one page at a time — a recurring theme, not a one-off.
- **PR #30** (merged 2026-07-31 09:21): "Fix Workstation column vanishing on the Employees table below 1280px" — the earliest commit visible in this session's own *previously shallow* clone; everything before this line was only recovered by running `git fetch --unshallow` during this documentation task.

## Phase 2 — Crash fixes and the first production-readiness audit (2026-07-31 → 2026-09-12)

- **PR #31–#34** (2026-07-31): a cluster of same-week Attendance-page crash fixes — "Fix Attendance crash (React error #310) and Payroll infinite loading loop" (#31), "Fix recurring 406 on system_settings" (#32), **PR #33 "Fix Modal Rules-of-Hooks violation causing React error #310 on Attendance" — closed WITHOUT merging**, superseded same-day by **PR #34 "Fix Attendance page crashing immediately with React error #310"**, which *was* merged. This is a directly-observable **abandoned/failed approach**: two different fixes were attempted for the same React error #310 crash within the same day, and only the second one shipped.
- **PR #36** (branch `audit/full-system-hardening`, merged 2026-09-12 — note the branch's own reports are dated "last updated 2026-08-04", i.e. the audit's documentation was finished roughly **five weeks before the PR actually merged**): "Full-system production-readiness audit: 3 live crash fixes, RLS hardening, dependency/perf cleanup." This produced the six top-level audit documents still in the repo root (`AUDIT_REPORT.md`, `DATA_INTEGRITY_REVIEW.md`, `OCTOBER_PAYROLL_HOTFIX_REPORT.md` — added later, `PERFORMANCE_REPORT.md`, `SECURITY_REVIEW.md`, `STAGING_VALIDATION_PLAN.md`, `TEST_PLAN.md`). Its own text documents a notably disciplined practice: a "Corrections from the first pass" section publicly retracting two of its own earlier wrong claims (a TypeScript error count, a vulnerability-severity attribution) after re-verification — see 07-ENGINEERING-LESSONS.md.
- This audit also added the project's **first real test suites** (Vitest + Playwright) — `TEST_PLAN.md`: "The first pass of this audit added no test suite at all and said so honestly. The second pass added two: Vitest (unit) and Playwright (E2E)."

## Phase 3 — Production hotfix wave and payroll/HikCentral foundations (2026-09-12 → 2026-10-28)

- **PR #37–#42** (Sept–Oct): a dense run of production hotfixes — restoring crashed Recruitment/Attendance/Payroll pages (#37), batched-query performance (#38), an atomic payroll-approval RPC replacing an oversized `employee_id IN (...)` list that was causing 400s (#40), a `profiles` relation-does-not-exist 42P01 fix in `approve_payroll_run` (#41), and a broader "Super Administrator model, Terminal Dues separation of duties, Payslips 400/404 fix" hotfix (#42).
- **PR #43** (merged 2026-09-28): first PR from the `claude/safeguard-app-completion-wuggrc` branch — this branch name recurs across **13 separate PRs** through 2026-12-03 (#43, #49, #51, #56–59, #63, #65, #78–82), indicating it was reused as a long-lived working branch across many distinct engagements rather than one branch per feature **(inferred from the repeated branch name in the PR list)**.
- **PR #44** (merged 2026-10-18): "HikCentral Fingerprint Attendance Automation + Recurring Roster Scheduling (20 migrations)" — the foundational integration of Hikvision/HikCentral biometric terminals into the attendance pipeline. See `05-HARDWARE-INTEGRATIONS.md` for the technical detail; this is the single largest schema-impact PR by migration count in the visible history.
- **PR #45** (merged 2026-10-01): payroll/payment reconciliation — excluding on-leave employees correctly, fixing stale `payment_status` precedence over approved payroll.
- **PR #46** (merged 2026-10-27): "Terminal Dues Modernization Phases 1–4B" — migration ordering, payroll approval integrity, accounts reconciliation, itemised payslips/terminal-dues statements.
- **PR #47–#48** (merged 2026-10-21, 2026-10-28): an employee-number generation truncation hotfix (LPAD bug causing 409s), and `OCTOBER_PAYROLL_HOTFIX_REPORT.md`'s "October payroll hotfix" — refund persistence, financial reconciliation, approval safeguards.

## Phase 4 — The 1000-row truncation saga (2026-11-11 → 2026-11-16)

A single root cause — **PostgREST's default server-side row cap silently truncating any unpaginated `.select()`** — was discovered and fixed **page by page, not systemically, across at least four separate PRs over five days**:
- PR #49 (2026-11-11): Employees page.
- PR #50 (2026-11-11, same day): Dashboard/Payroll/Reports.
- PR #55 (2026-11-16): "6 remaining PostgREST 1000-row truncation sites."
- Plus two bracketing PRs for a specific incident this caused (#51/#52, #53/#54: one-time Super-Admin correction panels added, then *removed again* once the underlying data was fixed — a documented **add-a-temporary-panel-then-remove-it** pattern used twice for one-off data corrections, see 07-ENGINEERING-LESSONS.md).

This is the clearest **recurring/systemic bug** in the visible history: the same class of defect (missing `.range()` pagination against a server-enforced cap) was rediscovered and patched independently at least 4 separate times rather than being fixed once at the data-access-layer level. The `fetchAllPages`/`fetchInEmployeeIdBatches` helpers in `src/utils/employeeBatchFetch.ts` (referenced directly by this session while building PR #88) are the eventual systemic fix pattern — but `Payments.tsx`'s own attendance query (discovered by this session during PR #88, see below) shows at least one call site *still* doesn't use it as of 2026-12-03.

## Phase 5 — The attendance-engine intensive sprint (2026-11-16 → 2026-11-25)

Roughly **29 PRs (#56–#81) landed in under two weeks** (2026-11-16 → 2026-11-25) — the single densest period of development visible in this history. Themes: an Attendance Evidence Centre for disputed-attendance drill-down (#57), fingerprint coverage evidence validation made fail-closed (#58), an overnight-batch reconciliation release (#59), a HikCentral Import UI redesign (#60), the attendance-engine's SQL/TypeScript parity tests finally activated in real CI (#61), month-end attendance protection (#62), a full Attendance Review usability redesign (#65), a run of coverage-trust/evidence-backed-Absent correctness fixes (#67, #68), restoring fast manual attendance entry (#69), disambiguating Off/Pending/Unassigned states (#70), gating early-export credit on wall-clock staleness (#71), dropping an obsolete 5-argument engine overload (#72), and the first four phases of Terminal Dues modernization (#73–#77) including closing a legacy double-payment gap (#74).

**(inferred)** The sheer density and the repeated theme of "coverage must be evidence-backed, not merely declared" across #58/#67/#68/#71 suggests this was a deliberate, sustained hardening push specifically on the fail-closed correctness of automatic attendance/payroll decisions — not scattered unrelated work.

## Phase 6 — The November 27 incident and its five-PR correction chain (2026-11-27 → ongoing)

This is the most concrete, fully-documented example of a single incident requiring multiple correction cycles:

1. **PR #83** (merged 2026-11-27 09:59): "Hotfix: unblock HikCentral attendance processing for legacy absence alerts."
2. **PR #84** (merged 2026-11-27 10:23, same morning): "Hotfix: prevent timeout on multi-week HikCentral attendance imports."
3. **PR #85** (merged 2026-11-28 08:36): "Hotfix: prevent early-export false absences and audit November 27 reversals" — this is the PR that actually addresses the originating incident: automatic processing had marked some employees falsely Absent on November 27 from an early/incomplete data export, and this PR both prevents recurrence and adds an audit trail of the reversals.
4. **PR #86** (merged 2026-11-28 08:42, six minutes later): "Hotfix PR #85 migration: satisfy non-null attendance audit status" — a **same-day correction to a migration PR #85 itself had just introduced** (a NOT NULL constraint violation in the audit table).
5. **PR #87** (opened, **still OPEN/unmerged as of 2026-12-03**): "Fix PR #85 remediation audit required actor" — a further, still-pending gap in #85's own audit trail (the "actor" responsible for a remediation action was not being recorded correctly).

**Documented fact:** one real-world incident (false Absent markings on 2026-11-27) took five numbered PRs across two days to fully remediate, with the remediation itself needing two of its own follow-up corrections (#86 same-day, #87 still pending). See 07-ENGINEERING-LESSONS.md for the generalized lesson.

## Phase 7 — PR #82: Salary Advances + Payroll/Payslip financial transparency audit and fixes (2026-11-?? → 2026-12-03, merged as commit `3b2e9d3`)

**This session directly executed this engagement from the inside** (primary-source, not reconstructed from commit messages alone). Summarized chronologically:

1. A staging rehearsal and a read-only production preflight were run first.
2. A **release-unblocking plan** was produced covering: backup verification, migration-history reconciliation, keeping the original November 27 attendance/payroll correction as a *separate* audited task (deliberately not auto-executed), production cohort verification, and the smallest viable release.
3. **Migration-ledger repair**: 18 rows inserted into `supabase_migrations.schema_migrations` via `ON CONFLICT DO NOTHING`, reconciling 21 already-applied migrations against the 5 new ones this PR needed to add, after proving (by hashing and diffing all 40 affected functions and all 7 affected tables) that the repair mapping was exact — not sampled.
4. **A same-day, three-migration CI collision**, discovered only because GitHub Actions tests a PR's merge *into* `main`, not the branch in isolation:
   - `20261206000000_attendance_method_authoritative_engine_gate.sql` and `20261206010000_attendance_method_gate_hardcoded_pending.sql` (this PR's own work) hardened `attendance_resolve_and_calculate()` so a `MANUAL`-attendance-method employee is *never* auto-processed.
   - `20261207000000_attendance_premature_absence_evidence_guard.sql` — a **separate, already-merged production hotfix for the same November 27 incident described in Phase 6** — redefined the *same function* from an earlier base version (it had branched before `attendance_method` existed at all), silently dropping the MANUAL short-circuit when CI tested the full merge.
   - Fixed by `20261207010000_reapply_attendance_method_gate.sql` (re-applies the MANUAL gate on top of 20261207000000's own fix, preserving both) and `20261207020000_attendance_premature_absence_function_hardening_only.sql` (carries forward only 20261207000000's safe, non-DML portions).
   - **This is the clearest evidence in the entire history of the "two branches silently redefine the same SQL function" risk** — see 07-ENGINEERING-LESSONS.md.
5. A user-supplied external `pg_dump` backup (`safeguard-production-2026-12-03-111322.dump`, 7,884,514 bytes) was independently restore-tested into an isolated Postgres 17 instance, confirming 1,756 employees and 1,388 November 2026 payroll records restored correctly, before any production change was authorized.
6. **Full controlled production release**: ledger repair → 5 migrations applied in the exact reviewed order → final safety-gate verification (attendance-method gating, coverage-timing safeguards, employee classification, payroll integrity) → merge → Vercel deploy → post-deployment smoke tests.
7. A known, real issue was **deliberately left unresolved** as a separate future task per explicit instruction: a 26-employee, 135,200 Kwacha November payroll overcharge (5,200/employee), to be corrected later via the existing `upsert_payroll_refund_draft`/`payroll_refund_adjustments` workflow — never auto-executed.

Supporting artifacts, all still in the repo: `supabase/release/EXACT_MIGRATION_EXECUTION_PLAN.md`, `DEPLOYMENT_CHECKLIST.md`, `PRODUCTION_BACKUP_PROCEDURE.md`, `BACKUP_VERIFICATION_CHECKLIST.md`, `ledger_repair_plan.sql`.

## Phase 8 — PR #88: SAFEGUARD PERFORMANCE & RESPONSIVENESS, Batch A (2026-12-03, **open, not yet merged** — this is the system's current state)

Also directly executed by this session. The user's own code review identified that `Employees.tsx` and `Payments.tsx` each gated their *entire* render behind one page-level `loading` boolean that flipped `true` on every refetch — not just the first — so a debounced Company/Workstation filter keystroke unmounted the whole page (search box included) to a blank "Loading..." screen.

- **Root cause proven, not assumed**: a read-only `EXPLAIN (ANALYZE, BUFFERS)` run directly against the production database showed the actual filtered query executing in **2.35–16.18ms** at current scale (1,761 employees) — ruling out Postgres as the bottleneck before writing any fix.
- **Fix**: a `hasLoadedOnce` flag (blocks only the true first load) plus `shouldShowBlockingLoader()` (`src/utils/pageLoadingDisplay.ts`) and a `latestRequestGuard` stale-response guard (`src/utils/latestRequestGuard.ts`) so a slower, superseded fetch can never overwrite a newer one's results.
- **CI then failed on a pre-existing, unrelated issue**: `src/utils/monthEndAttendanceProtection.test.ts` hardcoded `2026-10-28` as a roster `effective_from`, inside a function that refuses any date more than 35 days before `CURRENT_DATE` — a window that had since expired as real wall-clock time (this environment's "today") advanced. Fixed forward by computing the test's date relative to the actual run time instead of a literal, verified against the same disposable-Postgres CI harness (`supabase/ci/apply_ci_schema.sh`) used by GitHub Actions itself.
- **A second, sharper financial-safety gap, found by the user's own independent review of the PR**: `Payments.tsx`'s `canEdit` checked `isCurrentMonth` and `!financialDataUnavailable`, but never whether the on-screen rows were actually fetched for the *currently selected* month/filters/search — so Mark Paid, bulk status updates, and edits stayed enabled against stale rows throughout a background refetch. Fixed with a `validatedForQuery` snapshot and `paymentsResultsMatchQuery()` (`src/utils/paymentsQueryValidation.ts`), verified with 31 new tests **and** a real-browser Playwright run against the staging Supabase project (a disposable, pre-existing staging test account; 828 real staging employees) proving financial-action buttons disable the instant a new query is in flight and re-enable once validated.
- **A real, pre-existing bug found but deliberately left unfixed (out of scope for this PR)**: `Payments.tsx`'s attendance query sends one unbatched `.in('employee_id', ...)` call listing every employee in the tenant (reproduces a 400 on the 828-employee staging tenant) instead of using the batching helper (`fetchInEmployeeIdBatches`, `src/utils/employeeBatchFetch.ts`) already used elsewhere in the codebase for exactly this reason (see Phase 4) — and the query's error isn't checked at all, so it silently continues with empty attendance data. Flagged as a Batch B/C candidate in the PR itself.
- As of this documentation pass, PR #88 is **open, in draft, CI green, not merged, not deployed** — awaiting the founder's review.

---

## Outstanding work visible as of 2026-12-03

- **PR #87** — still open; the Nov 27 remediation-audit "required actor" gap.
- **PR #88** — still open/draft; Batch A of the performance initiative. Batches B (Dashboard/Attendance/Roster/Payroll slow initial loads), C (DB/query bottlenecks), and D (bundle/startup) are planned but not started.
- The 26-employee / 135,200 Kwacha November payroll overcharge correction, deliberately deferred during PR #82, has not been executed as of this pass.
- `Payments.tsx`'s unbatched attendance query (found during PR #88) is unfixed.
- The hardcoded test credential from `58c4a9a` (2026-06-19) is removed from the working tree but still present in git history; per `SECURITY_REVIEW.md`, password rotation was never confirmed done.
- Dozens of now-merged feature/hotfix branches remain on the remote (`origin/claude/*`, `origin/fix/*`, `origin/hotfix/*`, `origin/terminal-dues/*`) without having been deleted post-merge — a housekeeping item, not a functional risk **(inferred)**.

See `06-CURRENT-STATE.md` for the precise current snapshot and `10-EVIDENCE-AND-LIMITATIONS.md` for what this reconstruction could and could not verify.
