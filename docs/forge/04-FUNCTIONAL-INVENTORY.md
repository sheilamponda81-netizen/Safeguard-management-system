# 04 — Functional Inventory

Part of the PROJECT FORGE engineering-intelligence recovery for the Safeguard Management System. See `docs/forge/` index for how this document relates to the others.

**Evidence basis**: direct inspection of `src/pages/` (54 files), `src/utils/` (206 files, 106 of them `*.test.ts`), `supabase/migrations/` (103 files), and the repo's existing `AUDIT_REPORT.md`, `TEST_PLAN.md`, `STAGING_VALIDATION_PLAN.md`. Status tags follow the discipline the task requires: **a file or page existing is never by itself evidence of "VERIFIED COMPLETE."** That tag is only used where a named test file, a specific commit, or a repo report actually confirms the behavior. Everything else defaults to **IMPLEMENTED BUT NOT INDEPENDENTLY VERIFIED**.

Status legend: `VERIFIED COMPLETE` · `IMPLEMENTED (NOT INDEPENDENTLY VERIFIED)` · `PARTIALLY IMPLEMENTED` · `IN PROGRESS` · `PLANNED` · `BLOCKED` · `DEPRECATED` · `UNKNOWN`

---

## 1. Dashboard

- **Purpose**: at-a-glance operational summary (headcount, attendance rate, payroll totals) for admins/managers.
- **Files**: `src/pages/Dashboard.tsx`, `src/utils/dashboardMetrics.test.ts`, `src/utils/dashboardPermissions.test.ts`.
- **DB dependencies**: `employees`, `attendance`, `payroll` aggregates.
- **Status**: IMPLEMENTED (NOT INDEPENDENTLY VERIFIED) for the page itself. The underlying metrics/permissions *logic* is VERIFIED via `dashboardMetrics.test.ts` / `dashboardPermissions.test.ts` (unit-level, real inputs/outputs — this repo has no React component-rendering test infra, see §Testing note below).
- **Known problems**: PR #50 title ("Fix Dashboard/Payroll/Reports silently truncating at Supabase's 1000-row cap") documents a real, previously-shipped truncation bug in this exact page, since fixed — a recurring pattern across the app (see `07-ENGINEERING-LESSONS.md`).

## 2. Employees

- **Purpose**: the master HR record — add/edit/soft-delete personnel, region/company/workstation assignment, bank/payment details, next-of-kin, export.
- **Files**: `src/pages/Employees.tsx` (~3,270 lines), `src/utils/employeeBatchFetch.ts` (+`.test.ts`), `src/utils/employeeFormValidation.ts` (+`.test.ts`), `src/utils/employeeNumberGeneration.ts` (+`.test.ts`), `src/utils/employeeConflicts.ts` (+`.test.ts`), `src/utils/employeeExits.ts` (+`.test.ts`), `src/pages/employeePaginationHotfix.test.ts`.
- **DB dependencies**: `employees` (base table, sensitive columns), `employees_general` (a view exposing only non-sensitive columns — the page reads/writes through this split deliberately), `regions`.
- **Status — core CRUD**: IMPLEMENTED (NOT INDEPENDENTLY VERIFIED).
- **Status — pagination/full-population fetch (`fetchAllPages`)**: VERIFIED COMPLETE. This was a real, shipped bug (PR #49 "Fix Employees page silently truncating at Supabase's 1000-row cap") with a regression test (`employeePaginationHotfix.test.ts`) and the anti-truncation core in `employeeBatchFetch.ts` is independently unit-tested.
- **Status — non-blocking search/filter UI + stale-request guarding**: VERIFIED COMPLETE as of this session (PR #88, commit `dbbf66b`/`4ba6820` on `claude/perf-batch-a-employees`, not yet merged to `main`). Evidence: `src/utils/latestRequestGuard.ts` + `src/utils/pageLoadingDisplay.ts` with real unit tests, plus `src/pages/nonBlockingRefetchLoading.test.ts` pinning the wiring in `Employees.tsx`. Full `vitest` suite (2390 tests) passes against a disposable Postgres built the same way CI builds it.
- **Known problems**: none currently open against this page beyond what's noted above as fixed.
- **Outstanding**: PR #88 (this session's branch) is **still an open draft**, not merged — the fixes above are not yet on `main`/production.

## 3. Attendance (manual + automatic)

This is the single most complex, most iterated-on subsystem in the codebase — dozens of PRs touch it (see `03-DEVELOPMENT-HISTORY.md`).

- **Purpose**: daily attendance resolution per employee/shift — manual entry for `MANUAL`-method employees, automatic resolution from HikCentral fingerprint evidence for `FINGERPRINT`-method employees — feeding payroll deductions.
- **Files**: `src/pages/Attendance.tsx`, `AttendanceEvidenceCentre.tsx` (+`.wiring.test.ts`), `AttendanceCalculationPreview.tsx` (+`.wiring.test.ts`), `AttendanceServerCalculationPreview.tsx` (+`.rosterFix.test.ts`, `.wiring.test.ts`), `AttendanceWhatIfSimulation.tsx` (+`.test.ts`). Supporting logic in ~25 `src/utils/attendance*.ts` modules (engine calculation, evidence, coverage-explain, deductions, permissions, site alerts, premature-absence guard, month-end protection — each with its own `.test.ts`).
- **DB dependencies**: `attendance`, `attendance_audit_log`, `attendance_reconciliation_flags`, `roster_*` (recurring shift patterns), SQL functions `attendance_resolve_and_calculate`, `attendance_engine_calculate`, `attendance_coverage_explain`, `attendance_apply_automatic`, `attendance_month_end_summary` (all `SECURITY DEFINER`, defined across many migrations — see `02-SYSTEM-ARCHITECTURE.md`).
- **Status — core calculation engine**: IMPLEMENTED (NOT INDEPENDENTLY VERIFIED as a whole), but specific, high-risk sub-behaviors are VERIFIED via dedicated SQL-parity and disposable-Postgres integration tests: `attendanceEngineSqlParity.test.ts`, `attendancePipelineIntegration.test.ts`, `attendanceMethodAndCoverageTrust.test.ts`, `attendancePrematureAbsenceGuard.test.ts`, `monthEndAttendanceProtection.test.ts` (4 tests, all passing — this session fixed a date-drift flake in this file without touching its actual assertions, see `03-DEVELOPMENT-HISTORY.md`).
- **Status — MANUAL-employee gate** (an employee marked `MANUAL` must NEVER be auto-processed): VERIFIED COMPLETE. This went through three same-day migrations in PR #82 after a CI-only failure revealed a conflict with an independently-merged hotfix (`20261206000000`, `20261206010000`, `20261207000000`, `20261207010000`, `20261207020000` — see `03-DEVELOPMENT-HISTORY.md` for the full incident).
- **Status — coverage-confirmed-complete / premature-absence guard** (an automatic Absent must never be written before the shift's evidence window has genuinely closed): VERIFIED COMPLETE, following a real production incident (the "November 27 premature-absence incident," referenced across PRs #78, #82, #85, #86, #87).
- **Known problems / outstanding**: PR #87 ("Fix PR #85 remediation audit required actor") is **currently OPEN, unmerged** — an in-progress correction to the November 27 remediation's audit trail. A 26-employee / MK 135,200 November payroll overcharge correction tied to this same incident was deliberately left as a **separate, not-yet-authorized task** (per this session's own direct record) — it is PLANNED, not done.
- **Status — site-level terminal eligibility fallback**: VERIFIED COMPLETE and merged to `main` — **correction applied during documentation validation**. This entry originally read PLANNED, following a stale item in this engineering effort's own task list. `05-HARDWARE-INTEGRATIONS.md` §4, written in parallel by a sibling agent, found direct evidence this was actually implemented and merged (migration `20261202000000_automatic_fingerprint_terminal_resolution.sql`, PRs #80/#81, a 988-line real-RPC integration test `attendanceAutomaticTerminalResolution.test.ts`) weeks before this documentation task began. The task list has been corrected accordingly. Residual outstanding piece, evidenced and real: 5 specific multi-terminal sites (Blantyre, Chichiri, Head Office, Mandala) that migration's own header names as still needing one human action each (`set_site_hikcentral_terminals`) — see `05-HARDWARE-INTEGRATIONS.md` §4/§7 for detail.

## 4. Roster / Shift Scheduling

- **Files**: `src/pages/Roster.tsx` (+`.calendarNavigation.test.ts`, `.employeeSearch.test.ts`, `.recurringSchedule.test.ts`, `.rescheduleOffDay.test.ts`, `.simplifiedScheduling.test.ts`), `src/utils/rosterService.ts`, `rosterSchedule.ts`, `rosterCalendarNav.ts`, `rosterMigrationSecurity.test.ts`, `rosterRescheduleOffDayOptionA.test.ts` (each with tests).
- **Status**: IMPLEMENTED, with the recurring-pattern and off-day-display logic VERIFIED via the 5 dedicated Roster test files plus PR #66 ("Pass recurring shift patterns through to Stage C's JS comparison") and PR #70 ("Disambiguate Off/Pending/Unassigned in Monthly Register display").
- **Known constraint**: `roster_assign_recurring_pattern`'s `effective_from` is refused if backdated more than 35 days before `CURRENT_DATE` (`roster_assert_pattern_backdate_allowed`) — this is an intentional guard, not a bug, but it is date-relative and has already caused one CI test to bit-rot (fixed this session, see `03-DEVELOPMENT-HISTORY.md`).

## 5. Payroll

- **Purpose**: monthly payroll processing, approval workflow, deduction calculation (attendance-based + uniform + lecture/appearance), approval-state machine.
- **Files**: `src/pages/Payroll.tsx`, `src/utils/payrollProcessing.ts`, `payrollApproval.ts`, `payrollApprovalWorkflow.ts`, `payrollCalculations.ts`, `payrollDeductionBreakdown.ts`, `payrollDeductionSnapshotResolution.ts`, `payrollReconciliation.ts`, `payrollRefundDrafts.ts`, `payrollSettings.ts`, `payrollAttendanceCounts.ts`, `payrollRequestSnapshotDeductions.ts`, `payrollExport.ts`, `livePayrollEstimate.ts` — essentially all with matching `.test.ts` files (18 payroll-prefixed test files found).
- **DB dependencies**: `payroll`, `payroll_deduction_snapshots`, `payroll_refund_adjustments`, `employee_deductions`, `system_settings` (payroll rates — PAYE/pension), RPC `approve_payroll_run`.
- **Status**: IMPLEMENTED, with deep, specific VERIFIED COMPLETE coverage on named high-risk behaviors: deduction-snapshot resolution and its UI wiring (`payrollDeductionSnapshotUIWiring.test.ts`, confirms both `Payroll.tsx` and `Payslips.tsx` wire the shared resolver in correctly — PR #82), fail-closed payroll-rate handling (`payrollSettings.test.ts`, "NEVER DEFAULT_RATES" on error), atomic-RPC payroll approval replacing an oversized `IN`-list (PR #40, `hotfix/payroll-approval-400`), and a `search_path` production hotfix (PR #41, `relation "profiles" does not exist`).
- **Known problems**: `OCTOBER_PAYROLL_HOTFIX_REPORT.md` documents a prior October payroll consistency incident (refund persistence, financial reconciliation, approval state) — read that report directly for details rather than duplicating it here.

## 6. Payslips

- **Files**: `src/pages/Payslips.tsx` (+`payslipsNavigation.test.ts`), `src/utils/payslipBreakdown.ts` (+`.test.ts`), `pdfGeneration.ts` (+`.test.ts`, via `jspdf`/`jspdf-autotable`).
- **Status**: IMPLEMENTED, with deduction-snapshot wiring VERIFIED COMPLETE (shared evidence with Payroll above, PR #82).

## 7. Payments

- **Purpose**: tracks the actual bank/mobile-money payment status (pending → processing → paid → confirmed/failed) per employee per month, separate from payroll approval itself.
- **Files**: `src/pages/Payments.tsx` (~1,350 lines after this session's changes), `src/utils/paymentNetPay.ts`, `src/utils/paymentsQueryValidation.ts` (new, this session).
- **DB dependencies**: `payment_status`, `payroll` (approved net pay), `employees_general`, `attendance` (for live-estimate net pay when no approved payroll exists yet), `employee_deductions`, `positions`.
- **Status — non-blocking background refresh**: VERIFIED COMPLETE (this session, PR #88, commit `dbbf66b`).
- **Status — financial-mutation safety** (Mark Paid / bulk update / edit must never fire against rows that don't match the currently-selected month/filters/search): VERIFIED COMPLETE (this session, PR #88, commit `4ba6820`). Evidence: `paymentsResultsMatchQuery()` in `src/utils/paymentsQueryValidation.ts` with 9 real unit tests (`paymentsQueryValidation.test.ts`), a source-level regression pin (`src/pages/paymentsFinancialSafety.test.ts`, 7 tests), the full 2390-test suite passing, **and a real Playwright browser run against the staging Supabase project** (828 real employees) confirming financial-action buttons disable the instant a new query is in flight and re-enable once validated.
- **KNOWN PROBLEM (discovered this session, NOT fixed — out of scope for PR #88)**: `fetchPaymentData()`'s attendance query (`supabase.from('attendance').select(...).in('employee_id', employeeIds)`) sends a single request with **every** employee ID in the tenant, unbatched — unlike the batching helper (`fetchInEmployeeIdBatches` in `employeeBatchFetch.ts`) already used elsewhere in this codebase for exactly this reason. Reproduces as an HTTP 400 at ~828 employees (confirmed live against staging this session). The query's `error` is also never checked — on failure it silently continues with an **empty** attendance dataset, so live-estimate net pay for every employee without approved payroll that month is computed with zero attendance deductions, with no indication anything went wrong. This is a real correctness bug at scale, flagged as a Batch B/C candidate in the performance-and-reliability workstream, status: **BLOCKED on a dedicated fix**, not merely planned.
- **Outstanding**: PR #88 is still an open draft, not merged to `main`.

## 8. Salary Advances

- **Files**: `src/pages/SalaryAdvances.tsx`, `src/utils/salaryAdvanceCalculations.ts` (+`.test.ts`), `salaryAdvanceGrouping.ts` (+`.test.ts`).
- **DB/feature cross-reference**: PR #82's title names "Salary Advances + Payroll/Payslip financial transparency audit and fixes" as one combined audit — read that PR / this session's own record for the specifics.
- **Status**: IMPLEMENTED (NOT INDEPENDENTLY VERIFIED beyond the two named unit-test files above, which do cover real calculation/grouping logic).

## 9. Terminal Dues

**Naming note**: "Terminal" here means a **financial/toll due** a guard owes (unrelated to HikCentral access-point "terminals" — see `05-HARDWARE-INTEGRATIONS.md` for the explicit disambiguation).

- **Purpose**: tracks and reconciles a recurring guard-specific financial due (toll/terminal fee), across employee exits, batch processing, payroll integration, and uniform-refund adjustments.
- **Files**: `src/pages/TerminalDues.tsx`, `TerminalDuesAllocations.tsx`, `TerminalDuesBatches.tsx`, `TerminalDuesCalculator.tsx` (+`.test.ts`), `TerminalDuesExits.tsx`, `TerminalDuesPaymentHistory.tsx`, `TerminalDuesRevision.tsx`, and ~12 `src/utils/terminalDues*.ts` modules, each with a matching test.
- **Status**: delivered across 5 explicit, sequential PRs (73–77: Phase 1 employee exits, legacy payment-allocation guard, Phase 2 batch management, Phase 3 batch-calculator integration, variable uniform refund) — each PR title states a specific, scoped deliverable, and each has a matching `.test.ts`. VERIFIED COMPLETE for the specific behaviors each PR's own test file names (e.g. `terminalDuesLegacyPaymentAllocationGuard.test.ts` for the double-payment gap closed in PR #74). The feature as a *whole, integrated system* is IMPLEMENTED (NOT INDEPENDENTLY VERIFIED) beyond those specific, named guarantees.

## 10. HikCentral Import / Person Mapping

Covered in full in `05-HARDWARE-INTEGRATIONS.md`. Status summary: file-based (Excel export) ingestion pipeline is IMPLEMENTED with substantial test coverage (`HikCentralImport.autoApply.test.ts`, `HikCentralPersonMapping.search.test.ts`, plus ~20 `hikcentral*.test.ts` util tests) — see that document for the detailed mechanism and status per sub-component.

## 11. Regions Management, Recruitment, Reports, Audit Logs, Security, Settings, User Manual, Data Cleanup

- **Regions Management** (`Misc.tsx` group per `App.tsx`'s lazy-import map, PR #27 "Add Regions Management screen"): IMPLEMENTED (NOT INDEPENDENTLY VERIFIED).
- **Recruitment** (`src/pages/Recruitment.tsx`): has its own dedicated branch history (`claude/recruitment-cleanup`, `recruitment-hooks-regression.spec.ts` in the Playwright e2e suite). IMPLEMENTED, with the e2e spec as partial evidence (gated behind staging credentials not available in this environment — see `10-EVIDENCE-AND-LIMITATIONS.md`).
- **Reports** (`src/pages/Reports.tsx` + `Reports.classification.test.ts`): IMPLEMENTED, classification logic VERIFIED via its named test.
- **Audit Logs** (`src/pages/AuditLogs.tsx`, `src/utils/auditLogger.ts` + `.test.ts`): the audit-logging *mechanism itself* is VERIFIED COMPLETE — `auditLogger.test.ts` specifically proves `logAudit()` **never throws**, even when the underlying insert fails (fail-safe, not fail-closed, by design — audit logging must never block the business operation it's recording).
- **Security page** (`src/pages/Security.tsx`): IMPLEMENTED (NOT INDEPENDENTLY VERIFIED); cross-reference `SECURITY_REVIEW.md` in the repo root for a dedicated prior security assessment — read that document directly rather than duplicating it here.
- **Settings / Company Settings** (`src/utils/companySettings.ts`, logo storage migration): IMPLEMENTED (NOT INDEPENDENTLY VERIFIED).
- **User Manual** (`src/pages/UserManual.tsx`, PR #35 "Replace dark gradient backgrounds with light theme"): IMPLEMENTED, cosmetic/content page.
- **Data Cleanup** (PR #29 "Add Data Cleanup tab: find and merge near-duplicate company/workstation names"): IMPLEMENTED (NOT INDEPENDENTLY VERIFIED).

## 12. Authentication & User Management

- **Files**: `src/pages/Login.tsx`, `ResetPassword.tsx`, `src/utils/createUserValidation.ts`, `updateUserValidation.ts`, `disableUserValidation.ts` (all with `.test.ts`), `src/components/UserManagement.tsx`, Supabase Edge Functions `create-user`, `disable-user`, `rollback` (`supabase/functions/`).
- **Status**: validation logic VERIFIED via the three named test files. The Edge Functions themselves are IMPLEMENTED (NOT INDEPENDENTLY VERIFIED in this session — not executed).

---

## A note on "verification" in this repo

This codebase has **no React component-rendering test infrastructure** — no `@testing-library/react`, confirmed by direct inspection of `package.json` and the explicit statement in `src/pages/absentDeductionDisplay.test.ts`'s own header comment, which every later page-level test file (including this session's own `nonBlockingRefetchLoading.test.ts` and `paymentsFinancialSafety.test.ts`) cites as precedent. The established pattern instead is: (1) extract business/decision logic into plain, pure `src/utils/*.ts` functions and unit-test those with real inputs/outputs, and (2) for a page's *wiring* of that logic, read the page's own source as text and assert required patterns are present / superseded patterns are absent. Treat a `*.wiring.test.ts` or a page-adjacent `*.test.ts` as **"this specific wiring is pinned,"** not as end-to-end UI proof — there is no browser-rendered proof of any page's behavior in this repo's own CI, only this session's one-off manual Playwright runs against staging (see `10-EVIDENCE-AND-LIMITATIONS.md`).
