# Verifying Your Existing Production Backup

I have no access to this backup — it was taken outside this session, on your own machine or account. I cannot inspect its date, scope, or restorability myself. Here is the exact, minimal set of checks to run yourself (or paste the output to me) to confirm it's usable as this release's rollback point.

## 1. Date — is it recent enough?

Whatever tool took it (Supabase dashboard export, `pg_dump`, a third-party backup service) should show a timestamp. It needs to be **after today** (2026-12-02) and, ideally, taken again immediately before you actually run the migrations in `EXACT_MIGRATION_EXECUTION_PLAN.md` — a backup from before this release-engineering pass won't reflect anything, since nothing has changed production yet, but one from well before the deploy window adds unnecessary risk if normal usage continues between now and then.

## 2. Scope — does it cover what this release touches?

The release only changes schema/functions (no row data), but your backup should still be a **full database backup**, not a partial export, so it can also recover the data this release's checklist cares about if something goes wrong elsewhere. Confirm it includes, at minimum:
- Schema: all tables, functions, and constraints in the `public` schema.
- Data: `employees`, `payroll`, `attendance`, `attendance_audit_log`, `hikcentral_person_mappings`, `tenants`, `profiles`.

If it was taken via `pg_dump --format=custom` (the method in `PRODUCTION_BACKUP_PROCEDURE.md`), running `pg_restore --list your_file.dump | wc -l` should show **well over 100 entries** (this project has roughly 180+ functions, tables, and sequences) — a count in the single or low double digits means it's a partial export, not a full one.

## 3. Restore readiness — does it actually come back?

This is the one check that matters most and the one most people skip. Minimal version:

```bash
createdb backup_check
pg_restore --no-owner --no-privileges -d backup_check your_backup_file.dump
psql -d backup_check -c "select count(*) from employees;"
psql -d backup_check -c "select count(*) from payroll where month='2026-11';"
dropdb backup_check
```

Expect roughly 1,700+ employees and 1,388 November payroll rows (today's live counts). If the restore errors out, or either count is zero or wildly off, **the backup is not trustworthy as a rollback plan** — take a fresh one before proceeding, using `PRODUCTION_BACKUP_PROCEDURE.md`.

## If you'd rather just tell me

The minimum I need from you to treat the backup as verified, without running any of the above myself:
1. The timestamp it was taken.
2. Confirmation it's a full-database backup (not just specific tables).
3. Confirmation you've actually restored it once, successfully, into a throwaway database (not just that the file exists).

Any one of these missing is a reason to re-verify before we proceed to the actual migration step.
