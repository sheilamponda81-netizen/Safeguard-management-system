# Production Backup Procedure — Safeguard (`safeguard-final`, project ref `mfhmanpdxcloitboylrr`)

For execution on a trusted computer that has real network access to the production database. This document contains no credentials, connection strings, or secrets — fill in the placeholders yourself from the Supabase dashboard or your own password manager. It cannot be run from this session: this sandbox has no route to the production database's Postgres port.

## 1. Where to get the connection string

Supabase dashboard → the `safeguard-final` project → **Project Settings → Database → Connection string**. Use the **Session pooler** or **direct connection** string (for a one-shot `pg_dump`, direct connection on port 5432 is simplest; use the pooler on 6543 if your network blocks 5432). Copy the full `postgresql://...` URI — it already contains the password placeholder/field in the dashboard; never paste the real one into a shared document, ticket, or chat.

## 2. One-time preparation

```bash
# Confirm pg_dump matches the server's major version (17) or is newer.
pg_dump --version

# Store the connection string in a shell variable for this session only —
# do not put it in a script file, do not commit it, do not log it.
read -rs -p "Paste the production connection string: " PROD_DB_URL
echo
```

## 3. Take the backup

```bash
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
mkdir -p ~/safeguard-backups
pg_dump "$PROD_DB_URL" \
  --format=custom \
  --no-owner --no-privileges \
  --file="$HOME/safeguard-backups/safeguard-final_${STAMP}.dump"
```

`--format=custom` gives you a compressed, selectively-restorable dump (you can restore one table at a time with `pg_restore -t`). `--no-owner --no-privileges` avoids role-ownership mismatches if you ever restore into a different environment.

**Verify it's non-empty and readable before trusting it:**

```bash
pg_restore --list "$HOME/safeguard-backups/safeguard-final_${STAMP}.dump" | head -30
ls -lh "$HOME/safeguard-backups/safeguard-final_${STAMP}.dump"
```

You should see a long list of tables/functions/sequences and a file size in the tens of MB at minimum (this project has ~1,700 employees, ~1,400 payroll rows/month, years of attendance history).

## 4. Take a second, named snapshot immediately before the two highest-risk steps

Repeat step 3 (with a fresh `$STAMP`) immediately before:
- Applying the ledger repair (`supabase/release/ledger_repair_plan.sql`), and
- Applying the six real migrations.

Keep all three dumps (initial + the two named ones) until at least one full payroll cycle has been approved and paid on the new code.

## 5. Verify the backup restores into an isolated database — do this every time, not just once

Never assume a dump restores cleanly; prove it, on a throwaway database, before you trust it as your rollback plan:

```bash
# A local or scratch Postgres instance — NEVER point this at production.
createdb safeguard_restore_check

pg_restore --no-owner --no-privileges \
  -d safeguard_restore_check \
  "$HOME/safeguard-backups/safeguard-final_${STAMP}.dump"

# Spot-check: roles, function count, and core table row counts are the
# three I verified in this release-engineering pass (see
# RELEASE_UNBLOCKING_PACKAGE.md) — repeat the same checks here:
psql -d safeguard_restore_check -c "\dg"
psql -d safeguard_restore_check -c "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public';"
psql -d safeguard_restore_check -c "select count(*) from employees;"
psql -d safeguard_restore_check -c "select count(*) from payroll where month='2026-11';"

dropdb safeguard_restore_check
```

If any of these come back empty or wrong, the dump is not trustworthy — stop and re-take it before proceeding with anything else in the release.

## 6. What a restore actually costs, if you ever need one for real

Restoring this dump into the *production* project (not the throwaway check above) replaces the entire database with the state at the moment the dump was taken. Any write that happened after that moment — a new employee added, an attendance correction, a payroll approval, a salary advance — is gone and cannot be recovered from this dump. That is the fundamental trade-off of a point-in-time dump taken this way (as opposed to continuous PITR, which this project's Free tier does not have): the gap between "last dump" and "the incident" is unrecoverable data. This is exactly why step 4 says to take a fresh, named dump immediately before each risky step — it minimizes that gap to the smallest possible window.

## 7. Do not do this from this session

I have no credentials to production and did not request any. This document is the complete, reviewed procedure for a human with real access to execute; I have not run any part of it, and no production restore has been performed or attempted.
