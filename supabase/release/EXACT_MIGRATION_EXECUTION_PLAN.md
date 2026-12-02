# Exact Production Migration Execution Plan — PR #82

Reviewed plan only. Nothing in this document has been executed against production. This supersedes informal descriptions in earlier conversation turns with one authoritative sequence.

## Step 0 — Precondition (re-verify immediately before Step 1)

Confirm the production backup taken by the user is recent (after this plan's authorization date) and covers at minimum: `public` schema DDL (all tables/functions/constraints), `employees`, `payroll`, `attendance`, `attendance_audit_log`, `hikcentral_person_mappings`, `tenants`, `profiles`. See `PRODUCTION_BACKUP_PROCEDURE.md` §5 for the restore-into-throwaway-database check.

## Step 1 — Ledger repair (marks 21 migrations applied; executes none of their SQL)

Run `supabase/release/ledger_repair_plan.sql` against production. This file only inserts rows into `supabase_migrations.schema_migrations`; it contains no DDL/DML against any application table. Verified this pass, exhaustively (not by sample):

- **All 7 new tables** these 21 migrations create (`payroll_refund_drafts`, `employee_exits`, `terminal_due_batches`, `terminal_due_batch_members`, `site_hikcentral_terminals`, `hikcentral_site_network_membership`, `hikcentral_terminal_network_members`) — column-for-column identical between production and a from-scratch rebuild of the repo's migrations.
- **All 40 named functions** these 21 migrations touch — every one of the 10 that initially hashed differently from a full rebuild was individually, fully diffed line-by-line:
  - 5 differ only because they're touched *again* by the 6 migrations in Step 2 below (expected — production hasn't run those yet).
  - 2 were pure CRLF-vs-LF line-ending artifacts (byte-different, logically identical).
  - 3 (`approve_payroll_run`, `compute_payroll_request_snapshot`, `upsert_payroll_refund_draft`) plus one already covered above (`attendance_site_alerts_bulk_acknowledge`) differ **only** in that production's copies have every explanatory comment stripped and SQL clauses collapsed onto fewer lines — every `WHERE`/`SET`/`CASE`/guard condition is token-for-token identical. No logic drift found anywhere in this set.
- The one constraint (`attendance_site_absence_alerts_absent_count_at_creation_check`) — identical `CHECK` clause text.

**Conclusion: safe to mark these 21 as applied without rerunning any of them.**

## Step 2 — The six real migrations, in this exact order

Apply as separate statements/transactions, verifying after each (see checklist below):

1. `20261205000000_attendance_method_and_coverage_trust.sql`
2. `20261206000000_attendance_method_authoritative_engine_gate.sql`
3. `20261206000000_legacy_five_absence_alert_constraint_compat.sql` — **skip**, already applied (production version `20261127080033`, covered by Step 1's ledger repair). Do not run this file.
4. `20261206010000_attendance_method_gate_hardcoded_pending.sql`
5. `20261207010000_reapply_attendance_method_gate.sql`
6. `20261207020000_attendance_premature_absence_function_hardening_only.sql`

**Explicitly excluded from this release, permanently (for this release, not a delay):**
- `20261204000000_payroll_deduction_snapshot_capture.sql` — proposal, not re-reviewed, verified safe to omit (§3 of the earlier release-unblocking plan: both call sites already fall back gracefully when the table is absent).
- `20261207000000_attendance_premature_absence_evidence_guard.sql` — its DML will abort on contact with production's approved November payroll; its two safe function definitions are carried forward verbatim by file #6 above. **Never run this file against production.**

### Why the final attendance gate cannot be overwritten by anything incompatible

`attendance_resolve_and_calculate` is redefined by three files in this sequence: #2, #4, and #5, strictly in that order. Each is a complete `CREATE OR REPLACE FUNCTION` (not a partial patch), so only the **last one applied** matters for the function's final behavior — there is no partial-overwrite risk. #5 (`reapply_attendance_method_gate`) is applied last and is self-contained: I read its full body and confirmed it alone contains both the MANUAL/FINGERPRINT gate and the coverage-timing guard. File #6 never touches `attendance_resolve_and_calculate` at all (only `attendance_engine_calculate` and `attendance_coverage_explain`), so it cannot undo #5's gate. I verified this end-to-end by building the exact resulting sequence (Step 1 exclusions + Step 2 inclusions, skipping file #3) from scratch in a disposable local database and confirming the final `attendance_resolve_and_calculate` has both the gate and the guard — see the previous release-unblocking report, item 4.

## Step 3 — Verification (read-only, run after Step 2 completes)

```sql
-- MANUAL gate present and final
select pg_get_functiondef('attendance_resolve_and_calculate(uuid,date)'::regprocedure)
  ~ 'attendance_method = ''MANUAL''';
-- expect: t

-- coverage-timing guard present
select pg_get_functiondef('attendance_resolve_and_calculate(uuid,date)'::regprocedure)
  ~ 'c.confirmed_at >= v_checkout_window_end';
-- expect: t

-- payroll_deduction_snapshots correctly absent
select exists(select 1 from information_schema.tables where table_name='payroll_deduction_snapshots');
-- expect: f

-- the 26 Nov 27 attendance rows are untouched (separate audited task, not this release)
select count(*) from attendance where tenant_id='deaeb8c9-20d1-47e3-8631-513108f6bb17'::uuid
  and date='2026-11-27' and source='automatic' and status='A';
-- expect: 26 (unchanged by this deploy)
```

## What this plan never does

- Never re-runs any of the 21 already-applied migrations.
- Never runs `20261207000000_attendance_premature_absence_evidence_guard.sql` (the file whose DML would abort on approved payroll and must never execute against production).
- Never touches `attendance`, `payroll`, or `employees` row data in any way — every statement in Steps 1–2 is schema/function DDL only.
- Never creates the 26 payroll refund-adjustment rows (separate, explicitly authorized task).
