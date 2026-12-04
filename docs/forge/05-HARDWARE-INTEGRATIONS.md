# 05 — Hardware & External Device Integrations

Part of the PROJECT FORGE engineering-intelligence recovery. See `docs/forge/` index.

## Summary

Safeguard has **one actually-implemented hardware integration**: **Hikvision HikCentral** biometric fingerprint access-control terminals, used to automate guard attendance. There is **no live SDK or network API connection** to HikCentral devices or server software from this codebase — integration is **file-based**: an administrator exports an Excel report from HikCentral (or its client, **iVMS-4200**, named explicitly in migration `20261202000000`'s commit message) and uploads it through the Safeguard UI, which parses and ingests it server-side. This is a deliberate, evidenced architectural choice, not an oversight — see §2.

No other hardware integration (card readers, CCTV, GPS, biometric SDKs beyond HikCentral, IoT sensors) was found anywhere in the codebase.

## 1. Naming collision to resolve first: two unrelated "terminal" concepts

A new engineer **will** confuse these. They are completely unrelated:

| | HikCentral "terminal" | "Terminal Dues" |
|---|---|---|
| What it is | A physical fingerprint access-control device (door reader) | A recurring **financial** due/toll a guard owes |
| Where it lives | `hikcentral_*` tables, `*_hikcentral_terminals` tables, `src/utils/hikcentral*.ts`, `attendanceAutomaticTerminalResolution.ts` | `terminal_dues*` tables, `src/pages/TerminalDues*.tsx`, `src/utils/terminalDues*.ts` |
| Purpose | Attendance automation | Payroll-adjacent financial reconciliation |

## 2. Integration mechanism: file-based import, not a live API

**Confirmed by direct source inspection** (not inferred):

- `src/utils/hikcentralExcelParser.ts` (header comment, "HikCentral Attendance MVP — Phase 1: Excel parser") operates purely on an **already-read grid of cell values** — "no Supabase calls, no DOM/File API assumptions beyond what the caller already resolved into a buffer."
- `src/utils/hikcentralFileReader.ts` is explicitly the **browser-only entry point** that reads a `File` (from an `<input type="file">`) — confirming the data source is a user-selected file, not a device/network connection. Its own header notes a real production incident: "A real HikCentral export tested against PR #44's STAGING Preview (2026-09-29) was observed stuck on 'Parsing file...' past 5 minutes with no error" — the original Excel reader library was replaced (`hikcentralOoxmlReader.ts`) and a hard 90-second timeout (`HIKCENTRAL_PARSE_TIMEOUT_MS`) was added as defense-in-depth so the UI can never hang indefinitely on a bad file again.
- `src/utils/hikcentralIngestion.ts` sends the **parsed** rows to a server-authoritative RPC, `import_hikcentral_raw_events` (`supabase/migrations/20260929000000_hikcentral_attendance_ingestion_foundation.sql`). The client never computes the event-dedup fingerprint itself — a prior version did, and the file's own comment records why that was a security gap (a malicious or buggy caller could submit arbitrary fingerprints and defeat dedup); the database now computes it exclusively.
- Required export columns (`REQUIRED_HEADERS` in `hikcentralExcelParser.ts`): `Person No.`, `First Name`, `Last Name`, `Time`, `Access Point`, `Card Reader`, `Authentication Result`, `Event Type` — this is HikCentral's own standard access-event export format.
- **Timezone handling**: HikCentral export timestamps carry no timezone marker and are **always** interpreted as Africa/Blantyre (a fixed UTC+02:00 offset — Malawi observes no DST), computed by explicit arithmetic, never via `new Date(string)` or host-timezone-dependent parsing. Documented as "approved product decision 8" in the ingestion migration's header.

**User-facing pages**: `src/pages/HikCentralImport.tsx` (Import/Coverage/Alerts/History tabs — redesigned in PR #60) and `src/pages/HikCentralPersonMapping.tsx` (maps a HikCentral `Person No.` to a Safeguard employee identity).

## 3. Data model (confirmed via migration `20260929000000` and later)

```mermaid
erDiagram
    hikcentral_import_batches ||--o{ hikcentral_raw_events : "produced"
    hikcentral_person_mappings ||--o{ hikcentral_raw_events : "resolves (JOIN at query time)"
    employees ||--o{ hikcentral_person_mappings : "identity"
    employees ||--o{ employee_hikcentral_terminals : "individual override"
    site_hikcentral_terminals ||--o{ employees : "site-level default (via workstation)"
    hikcentral_raw_events ||--o{ fingerprint_coverage_confirmations : "evidence for"
    fingerprint_coverage_confirmations ||--o{ attendance : "feeds attendance_resolve_and_calculate"
```

- `hikcentral_import_batches`: one row per uploaded file (audit trail: filename, status, imported_by, summary counts).
- `hikcentral_raw_events`: **append-only**, successful fingerprint punches only (an "Authorization" + "Access Granted by Fingerprint" event). Failed-authentication rows are **not** persisted individually — only counted into the batch's summary columns ("approved product decision 6"). A row is never retroactively edited to attach `mapped_employee_id`: resolution to an employee is **always a live JOIN against the current active mapping** at query time, so correcting a mapping retroactively affects reprocessing of every already-stored event with no backfill needed ("approved product decision 4").
- `hikcentral_person_mappings`: `hikcentral_person_no → employee_id`, with full history and a real unique partial index (`uq_hikcentral_person_mappings_active_person`) structurally guaranteeing one Person No. is never actively mapped to two employees at once.
- `employee_hikcentral_terminals` / `site_hikcentral_terminals`: which access point(s) an employee — or an entire site/workstation — is expected to use (see §4).
- `fingerprint_coverage_confirmations`: an administrator's (or process's) confirmation that a terminal's event feed genuinely covers a given time window, with `covers_from`/`covers_through`/`confirmed_at`/`latest_observed_event_at` — this is the evidentiary basis the attendance engine requires before it will ever write an automatic Absent (see §5).

## 4. Terminal assignment: site-level vs. per-employee (VERIFIED COMPLETE, merged to `main`)

Migration `20261018000000_hikcentral_centralized_terminal_model.sql` (Oct 18) first corrected an early design mistake: Safeguard has ~150 employee *workstations* (HR/payroll site labels) but only ~4 centrally-located fingerprint terminals — many workstations' guards travel to one shared terminal. Requiring an admin to pick "which workstation does this file cover" was backwards; the real, known fact at import time is which **terminal(s)** the file came from. `employees.workstation` was left completely untouched (it still drives HR/payroll grouping) and a new, independent `employee_hikcentral_terminals` table was introduced for attendance-eligibility purposes only.

Migration `20261202000000_automatic_fingerprint_terminal_resolution.sql` (Dec 2) then removed the need to do this **per employee** as a routine step, replacing it with a **site-level fallback**:

- **Evidence-driven**: the migration's own header cites a **read-only production discovery** (no row touched by the investigation): of 18 real workstations with any individual terminal assignment, 13 had exactly one distinct access point across every employee there (a clean, already-implicit 1:1 site→terminal mapping — e.g. "LIMBE → AHL - LIMBE_Door_1" for 29 employees); 5 were genuinely ambiguous (2–4 different access points, uneven counts) and were **deliberately left unresolved** for a human to call `set_site_hikcentral_terminals` once per resolved site.
- **Safety-gated**: of 179 actively mapped employees, 64 had no individual terminal assignment — not because that's correct, but because nobody had done the per-employee step. The migration found concrete production counterexamples (two named-in-commit employees, each with 100% manual-source attendance history) who must **never** be silently auto-enrolled. The fix is an explicit, reviewable per-mapping `fingerprint_enabled`-style flag, not an attendance-history heuristic — the migration's own "REVISION (post-review correction, same PR, before merge)" note records that the **first version** of this same migration used a heuristic ("has this employee ever had a manual row?") and a review correctly rejected it as unreliable in both directions (a brand-new hire with zero history would be silently waved through; a FINGERPRINT employee with one historical manual correction would be permanently excluded). This is a good, concrete example of the project's review discipline — see `07-ENGINEERING-LESSONS.md`.
- **Delivered as 3 commits / PRs**: `1f20a46` "Resolve fingerprint terminal eligibility automatically via site-level sharing" (PR #80), `427a731` "Replace attendance-history heuristic with an explicit fingerprint-enabled flag," `a36fd53` "Add audit trail for fingerprint-enable changes; fix helper's security model." Plus PR #81 "Shared fingerprint terminal networks for Lilongwe (KANENGO/MASM/OCEAN)" extending the same mechanism to a multi-site network.
- **Test evidence**: `src/utils/attendanceAutomaticTerminalResolution.test.ts` (988 lines) drives the real, unmodified RPCs (`attendance_resolve_and_calculate`, `attendance_apply_automatic`, `attendance_process_import_batch`, `set_site_hikcentral_terminals`, `set_employee_hikcentral_terminals`, `attendance_coverage_explain`) against a disposable Postgres loaded with the exact migration-defined schema.
- **Status**: **VERIFIED COMPLETE and merged to `origin/main`** (confirmed via `git log origin/main -- <migration file>`).

**Discrepancy to flag explicitly**: this engineering effort's own shared task-tracking still lists an item "Design + implement site-level terminal eligibility fallback" as **pending** as of this document's writing. Based on the evidence above, this appears to be either a stale/leftover task entry from before `20261202000000` was completed, or it refers to some narrower remaining piece not identified in this pass (e.g. a UI surface for the 5 still-ambiguous sites, or ongoing rollout to additional multi-site networks beyond Lilongwe). **Recommend the founder/FORGE reconcile this directly** rather than this document guessing further — flagged in `06-CURRENT-STATE.md` and `10-EVIDENCE-AND-LIMITATIONS.md` too.

## 5. How terminal evidence reaches the attendance engine

`attendance_resolve_and_calculate(employee_id, shift_date)` (defined and redefined across many migrations — see `02-SYSTEM-ARCHITECTURE.md` and `03-DEVELOPMENT-HISTORY.md` for its full, eventful migration history):

1. Checks `employees.attendance_method` first — `MANUAL` employees are **never** auto-processed, full stop, returned directly with no call into the calculation engine (hardened in PR #82 after a CI-revealed conflict with an independently-merged hotfix; see `03-DEVELOPMENT-HISTORY.md`).
2. For `FINGERPRINT` employees: looks up the employee's active HikCentral person mapping, pulls raw events in the shift window, resolves the employee's eligible terminal(s) (site-level or individual override, §4), and requires **every** assigned terminal to show `fingerprint_coverage_confirmations` coverage that is (a) evidence-backed — `latest_observed_event_at IS NOT NULL` or an explicitly, independently verified exceeds-observed-evidence flag — and (b) **not premature**: `confirmed_at >= v_checkout_window_end`, i.e. coverage cannot be declared complete for a shift that had not yet finished when it was confirmed (added in `20261207000000`/reconciled in `20261207010000`, directly fixing the real "November 27 premature-absence incident" this engineering effort investigated and remediated across PRs #78, #82, #85, #86, and the still-open #87).
3. Only once coverage is `confirmed_complete` can the engine resolve a status other than `pending`/`insufficient`.

## 6. What is NOT implemented (no evidence found)

- No live HikCentral/iVMS-4200 API or SDK connection of any kind.
- No video/CCTV integration.
- No GPS or location-based attendance.
- No other biometric modality (face, card-only access is referenced only as an *export column* — "Card Reader" — not a separate integration).
- No real-time push/webhook from HikCentral devices — all ingestion is a human-initiated file upload, batch-processed.

## 7. Outstanding research/implementation items (evidence-based, not speculative)

- The 5 ambiguous multi-terminal sites identified in `20261202000000`'s own header (Blantyre, Chichiri, "Head Office"/"Headoffice", Mandala) still need a human to call `set_site_hikcentral_terminals` once each — the migration explicitly left this as a manual next step.
- The task-tracking discrepancy noted in §4 needs reconciliation.
- Whether the file-based import model will ever be replaced by a live API/webhook integration is **not evidenced anywhere in the repo** — treat any such plan as unconfirmed unless surfaced from a source outside this codebase (e.g. a prior ChatGPT/Grok conversation — see `10-EVIDENCE-AND-LIMITATIONS.md`).
