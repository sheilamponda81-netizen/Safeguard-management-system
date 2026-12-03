# PR #82 Production Deployment Checklist

Short, explicit, stop-and-ask on any red item.

## Before starting
- [ ] User's production backup confirmed recent and restore-tested (see `PRODUCTION_BACKUP_PROCEDURE.md` §5). **Stop if not confirmed.**
- [ ] CI green on PR #82's current head commit.
- [ ] PR #82 marked ready for review (currently draft) — confirm with user before un-drafting.
- [ ] Maintenance window: outside 04:00–08:00 and 16:00–20:00 Blantyre time.
- [ ] Payroll approvals and HikCentral imports paused for the window.

## Migration execution (`EXACT_MIGRATION_EXECUTION_PLAN.md`)
- [ ] Step 1: ledger repair applied. Verify: the 18 specific versions in `ledger_repair_plan.sql`'s footer query are all present. **Stop if any are missing — do not proceed to Step 2 until the ledger is repaired.**
- [ ] Step 2, files 1–2 applied (`attendance_method_and_coverage_trust`, `attendance_method_authoritative_engine_gate`). Verify: `employees.attendance_method` column exists, default `'MANUAL'`.
- [ ] Step 2, file 3 **skipped** (already applied) — confirm it was not run.
- [ ] Step 2, files 4–6 applied in order. Verify after each: no error, migration completes.
- [ ] Final verification queries from the execution plan's Step 3 all return the expected value. **Stop and do not deploy code if any check fails.**
- [ ] Confirm the 26 Nov 27 attendance rows are unchanged (count = 26, still `status='A'`) — this release must not touch them.

## Code deployment
- [ ] PR #82 merged to `main`.
- [ ] Production frontend/backend deployed from `main`.
- [ ] Payroll approvals and HikCentral imports resumed.

## Post-deployment smoke tests
- [ ] Log in as an Admin; Dashboard loads without error.
- [ ] Person Mapping page loads; Mapped/Needs Review/Exact Match/Conflicts tabs render.
- [ ] A MANUAL employee's attendance for today shows `pending`/blank, never auto-calculated — spot check one real employee.
- [ ] Process a payroll batch for a non-live test scenario (or the next real cycle when it comes due) completes without error.
- [ ] Payroll Manager's Deductions Breakdown still renders (should show the legacy `employee_deductions`-based itemization, since `payroll_deduction_snapshots` is intentionally absent — confirm no error, just the expected fallback).
- [ ] No new errors in Supabase logs in the 15 minutes after deployment.

## Stopping conditions (abort and roll back if any occur)
- Any migration in Step 2 errors out.
- Any Step 3 verification query returns the wrong value.
- The 26 Nov 27 attendance rows' count or status changes unexpectedly.
- Any smoke test fails and the cause isn't immediately obvious and trivially fixable.
- → Restore from the pre-deployment backup; do not attempt to hand-patch forward under time pressure.

## Explicitly out of scope for this deployment
- Creating the 26 payroll refund-adjustment rows (separate, audited task — needs its own authorization).
- `payroll_deduction_snapshot_capture` (excluded from this release).
- `attendance_premature_absence_evidence_guard`'s DML (never run against production).
