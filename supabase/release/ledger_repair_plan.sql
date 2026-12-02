-- ============================================================
-- RELEASE LEDGER REPAIR PLAN -- PR #82 production release
-- Authored: 2026-12-02 (release-unblocking engineering pass).
-- ============================================================
--
-- DO NOT RUN THIS FILE AGAINST ANY DATABASE WITHOUT SEPARATE,
-- EXPLICIT AUTHORIZATION. It is a reviewed plan, not an executed
-- action. No statement in this file has been run against production.
--
-- PURPOSE: production's supabase_migrations.schema_migrations table
-- already contains 21 migrations logically identical to 21 of the 27
-- files in supabase/migrations/ dated 2026-11-06 through 2026-12-03,
-- but recorded under different version numbers than those files'
-- own filename timestamps (confirmed by direct content comparison,
-- not name alone -- e.g. production's recorded
-- attendance_site_absence_alerts_absent_count_at_creation_check CHECK
-- clause text matches the repo file's exact CHECK clause). This
-- mismatch means a standard filename-driven migration runner (e.g.
-- `supabase db push`) would NOT recognize these 21 as already applied
-- and would try to re-run all of them. This script closes that gap
-- the standard, supported way: it marks each repo filename's version
-- as applied in the ledger WITHOUT running its SQL, exactly what
-- `supabase migration repair --status applied <version>` does one at
-- a time. Each row below is for ONE migration; nothing here executes
-- migration content.
--
-- PRECONDITION before running (verify again at execution time, since
-- production state can move): every production-recorded version
-- listed in the comment above each INSERT must still exist in
-- supabase_migrations.schema_migrations, and its logical effect must
-- still match the repo file named. Do not run this against a
-- production database that has diverged from the state described
-- here without re-verifying first.
--
-- After this repair, the next migrations to apply for real (in
-- order) are exactly:
--   1. 20261205000000_attendance_method_and_coverage_trust.sql
--   2. 20261206000000_attendance_method_authoritative_engine_gate.sql
--   3. 20261206000000_legacy_five_absence_alert_constraint_compat.sql
--      -- ALREADY APPLIED, see mapping below (production version
--      20261127080033) -- also covered by this repair, not re-run.
--   4. 20261206010000_attendance_method_gate_hardcoded_pending.sql
--   5. 20261207010000_reapply_attendance_method_gate.sql
--   6. 20261207020000_attendance_premature_absence_function_hardening_only.sql
--      (new file, function-only, see its own header)
--
-- EXCLUDED from this release entirely, on purpose, not by omission:
--   - 20261204000000_payroll_deduction_snapshot_capture.sql -- its own
--     header marks it "PROPOSAL -- NOT APPLIED"; verified (this pass)
--     that excluding it breaks nothing: Payroll.tsx and Payslips.tsx
--     both already wrap every payroll_deduction_snapshots query in its
--     own try/catch with an explicit "a missing table must never take
--     down the rest of this page" fallback to the pre-existing
--     employee_deductions-based itemization, and no other migration
--     file references payroll_deduction_snapshots at all.
--   - 20261207000000_attendance_premature_absence_evidence_guard.sql --
--     its DML precondition guard aborts on contact with production
--     (November 2026 payroll already approved); its two safe function
--     redefinitions are carried forward, verbatim, by file #6 above.
--     Kept in the repository as the historical incident record only.
-- ============================================================

-- 1. 20261106000000_payroll_approval_accountant_authorization.sql
--    production version already matches exactly: 20261106000000
--    (no repair row needed -- filename version IS the recorded version)

-- 2. 20261107000000_payroll_batch_rate_and_eligibility_safeguard.sql
--    production version already matches exactly: 20261107000000
--    (no repair row needed)

-- 3. 20261108000000_payroll_refund_adjustments.sql
--    production version already matches exactly: 20261108000000
--    (no repair row needed)

-- 4. 20261117000000_fingerprint_coverage_evidence_validation.sql
--    production recorded this as version 20261117203437
INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
VALUES ('20261117000000', 'fingerprint_coverage_evidence_validation', ARRAY[]::text[])
ON CONFLICT (version) DO NOTHING;

-- 5. 20261118000000_overlapping_import_reconciliation_and_alert_lifecycle.sql
--    production recorded this as version 20261118102250
INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
VALUES ('20261118000000', 'overlapping_import_reconciliation_and_alert_lifecycle', ARRAY[]::text[])
ON CONFLICT (version) DO NOTHING;

-- 6. 20261118010000_import_history_and_bulk_alert_acknowledge.sql
--    production recorded this as version 20261118102657
INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
VALUES ('20261118010000', 'import_history_and_bulk_alert_acknowledge', ARRAY[]::text[])
ON CONFLICT (version) DO NOTHING;

-- 7. 20261119000000_month_end_attendance_protection.sql
--    production recorded this as version 20261119073925
INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
VALUES ('20261119000000', 'month_end_attendance_protection', ARRAY[]::text[])
ON CONFLICT (version) DO NOTHING;

-- 8. 20261120000000_attendance_correct_mandatory_reason.sql
--    production recorded this as version 20261119074306
INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
VALUES ('20261120000000', 'attendance_correct_mandatory_reason', ARRAY[]::text[])
ON CONFLICT (version) DO NOTHING;

-- 9. 20261122000000_attendance_resolve_evidence_backed_coverage.sql
--    production recorded this as version 20261123070249
INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
VALUES ('20261122000000', 'attendance_resolve_evidence_backed_coverage', ARRAY[]::text[])
ON CONFLICT (version) DO NOTHING;

-- 10. 20261120020000_attendance_coverage_explain.sql
--     production recorded this as version 20261123071825
INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
VALUES ('20261120020000', 'attendance_coverage_explain', ARRAY[]::text[])
ON CONFLICT (version) DO NOTHING;

-- 11. 20261124000000_attendance_correct_conditional_reason.sql
--     production recorded this as version 20261123083952
INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
VALUES ('20261124000000', 'attendance_correct_conditional_reason', ARRAY[]::text[])
ON CONFLICT (version) DO NOTHING;

-- 12. 20261125000000_attendance_early_export_staleness_gate.sql
--     production recorded this as version 20261123110559
INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
VALUES ('20261125000000', 'attendance_early_export_staleness_gate', ARRAY[]::text[])
ON CONFLICT (version) DO NOTHING;

-- 13. 20261126000000_drop_obsolete_attendance_engine_calculate_overload.sql
--     production recorded this as version 20261123121705
INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
VALUES ('20261126000000', 'drop_obsolete_attendance_engine_calculate_overload', ARRAY[]::text[])
ON CONFLICT (version) DO NOTHING;

-- 14. 20261128000000_terminal_dues_legacy_payment_allocation_guard.sql
--     production recorded this as version 20261123182933
INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
VALUES ('20261128000000', 'terminal_dues_legacy_payment_allocation_guard', ARRAY[]::text[])
ON CONFLICT (version) DO NOTHING;

-- 15. 20261127000000_terminal_dues_employee_exits.sql
--     production recorded this as version 20261123184450
INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
VALUES ('20261127000000', 'terminal_dues_employee_exits', ARRAY[]::text[])
ON CONFLICT (version) DO NOTHING;

-- 16. 20261129000000_terminal_dues_batch_management.sql
--     production recorded this as version 20261124082013
INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
VALUES ('20261129000000', 'terminal_dues_batch_management', ARRAY[]::text[])
ON CONFLICT (version) DO NOTHING;

-- 17. 20261130000000_terminal_dues_variable_uniform_refund.sql
--     production recorded this as version 20261124133717
INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
VALUES ('20261130000000', 'terminal_dues_variable_uniform_refund', ARRAY[]::text[])
ON CONFLICT (version) DO NOTHING;

-- 18. 20261201000000_attendance_automation_accuracy_accountability.sql
--     production recorded this as version 20261124200751
INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
VALUES ('20261201000000', 'attendance_automation_accuracy_accountability', ARRAY[]::text[])
ON CONFLICT (version) DO NOTHING;

-- 19. 20261202000000_automatic_fingerprint_terminal_resolution.sql
--     production recorded this as version 20261125165344
INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
VALUES ('20261202000000', 'automatic_fingerprint_terminal_resolution', ARRAY[]::text[])
ON CONFLICT (version) DO NOTHING;

-- 20. 20261203000000_lilongwe_shared_terminal_network.sql
--     production recorded this as version 20261125182410
INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
VALUES ('20261203000000', 'lilongwe_shared_terminal_network', ARRAY[]::text[])
ON CONFLICT (version) DO NOTHING;

-- 21. 20261206000000_legacy_five_absence_alert_constraint_compat.sql
--     production recorded this as version 20261127080033 -- content
--     verified identical (CHECK clause text matches exactly)
INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
VALUES ('20261206000000', 'legacy_five_absence_alert_constraint_compat', ARRAY[]::text[])
ON CONFLICT (version) DO NOTHING;

-- ============================================================
-- VERIFICATION QUERY -- run this after the repair (still read-only)
-- to confirm every version above is now present before applying the
-- six real, remaining migrations listed in this file's header.
-- ============================================================
-- SELECT version FROM supabase_migrations.schema_migrations
-- WHERE version IN (
--   '20261117000000','20261118000000','20261118010000','20261119000000',
--   '20261120000000','20261122000000','20261120020000','20261124000000',
--   '20261125000000','20261126000000','20261128000000','20261127000000',
--   '20261129000000','20261130000000','20261201000000','20261202000000',
--   '20261203000000','20261206000000'
-- ) ORDER BY version;
-- Expect 18 rows (the 3 that already matched by filename are not
-- listed here since they needed no repair).
