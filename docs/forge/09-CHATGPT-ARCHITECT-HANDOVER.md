# 09 — Technical Handover for ChatGPT Plus (Principal Systems Architect)

**Purpose:** give the dedicated Safeguard ChatGPT conversation enough grounded technical context to resume architectural and specification work on this system without re-deriving it from scratch. This document is self-contained for orientation; it points into the other nine `docs/forge/` documents for depth on any specific claim, and every factual claim in those documents is tagged CONFIRMED (cites a file/command) or INFERRED.

**What this recovery effort could NOT give you:** anything you and the founder discussed in this ChatGPT conversation's own prior history that was never written into a commit, code comment, or repo file. If you recall a decision from an earlier session that isn't reflected in what follows, that decision needs to be re-stated here (or committed to the repo as a comment/doc) so it survives the next context reset — this gap is structural, not a failure of this pass. See `10-EVIDENCE-AND-LIMITATIONS.md`.

---

## 1. System in one paragraph, technically

A Vite-built React 18/TypeScript SPA with **no server framework and no router** — a single `nav` state variable in `App.tsx` selects which of 54 lazy-loaded page components renders, and every page talks directly to Supabase (Postgres + Auth + 5 Edge Functions) via `@supabase/supabase-js`. There is no API layer of your own to design around: the architecture *is* "thin React client, thick Postgres" — RLS policies and `SECURITY DEFINER` SQL functions carry almost all authorization and business-rule enforcement. Deployed to Vercel, CI via GitHub Actions against a disposable Postgres container. Full detail, with Mermaid diagrams: `02-SYSTEM-ARCHITECTURE.md`.

## 2. Architectural decisions already made and currently in force (treat these as the baseline, not up for silent re-litigation)

- **No URL routing.** Deliberate or inherited — not documented either way (flag: INFERRED, not confirmed as intentional). Consequence: no deep-linking, no bookmarkable pages, reload always returns to Dashboard. If you're asked to scope routing work, this is a real, structural change (introducing `react-router` or similar), not a small patch.
- **No shared data-fetching/query-cache library** (no React Query/SWR/RTK Query). Every page hand-rolls its own fetch lifecycle. This session (PR #88) introduced three small, composable, non-library utilities to formalize a recurring pattern instead of adopting a library: `src/utils/latestRequestGuard.ts` (stale-response guarding), `src/utils/pageLoadingDisplay.ts` (first-load-vs-background-refresh loading state), `src/utils/paymentsQueryValidation.ts` (financial-mutation gating against stale query params). Only `Employees.tsx` and `Payments.tsx` use this pattern so far; the other 52 pages still use a single blocking `loading` boolean. **Open architectural question for you:** at what point does per-page hand-rolling of this pattern (now spreading page by page) cross the threshold where a real query-cache library would be cheaper to adopt than continuing to replicate three small utilities 50+ more times? Not yet decided either way.
- **Dual, coexisting RBAC model, by design.** A legacy numeric `role_level` (1–4) and a newer functional-role + permission-table model both work today, deliberately (not drift). But `App.tsx`'s `rolePages` map and `Sidebar.tsx`'s `roleMenuItems` map are **two independently-maintained, structurally parallel lists** of which pages a role can see — a real consistency risk if one is edited without the other. **Open question for you:** is it time to specify a single source of truth for role→page resolution, or is the current duplication an accepted cost?
- **HikCentral integration is file-based (Excel export upload), not live.** Confirmed by direct source inspection (`05-HARDWARE-INTEGRATIONS.md` §2) — there is no SDK/API/webhook connection to HikCentral devices anywhere in this codebase. If a live integration has ever been discussed with you as a future direction, **that decision is not recorded anywhere in this repository** and needs to be re-specified here if it's still intended.
- **Base schema has a provenance gap.** The app was originally scaffolded via Lovable and/or direct Supabase-dashboard work; the first ~6 weeks of schema (through 2026-07-27) was never captured as real migrations. A later migration (`20260727000000_reconstructed_base_schema.sql`) is an engineer's *reconstruction* from reading TypeScript call sites, explicitly not a dump, explicitly not safe to run against production. **Recommendation for your consideration:** if this hasn't already been done, capture a real, verified schema dump of production now, while it's possible, and retire the "reconstruction" framing — every month that passes makes this gap harder to close precisely.
- **"Terminal" means two unrelated things in this codebase** — a HikCentral fingerprint access-control device, and a "Terminal Dues" financial/toll due owed by a guard. This is a genuine, confirmed naming collision (`05-HARDWARE-INTEGRATIONS.md` §1) that will confuse anyone new to the project, AI or human. Worth a deliberate renaming decision if either subsystem sees major future work.

## 3. Current functional surface (summary — full status-by-feature table in `04-FUNCTIONAL-INVENTORY.md`)

Dashboard, Employees, Attendance (manual + HikCentral-automatic, Evidence Centre, month-end protection), Roster/Shift Scheduling, Payroll, Payslips, Payments, Salary Advances, Terminal Dues (5-phase subsystem), Recruitment, Reports, Audit Logs, Security, Regions Management, Settings, User Manual, Data Cleanup, Auth/User Management. The single most-iterated, highest-risk subsystem by a wide margin is **Attendance** — specifically, the correctness of automatically-derived attendance status, which has driven the largest and most recent wave of PRs (see §4 below). Treat any future attendance-engine spec work as touching the system's most load-bearing, most-reviewed code.

**No React component-rendering test infrastructure exists** (no `@testing-library/react`). The established, deliberate convention is: extract decision logic into plain `src/utils/*.ts` functions, unit-test those with real inputs/outputs, and for page-level wiring, pin required source patterns by reading the `.tsx` file as text. If you spec new UI work, design it so the decision logic is extractable this way — it's what the whole codebase already expects.

## 4. Recent history you should know before specifying anything attendance- or payroll-adjacent

Two things happened in just the last ~10 days of development (full account: `03-DEVELOPMENT-HISTORY.md` Phases 6–8):

1. **A real production incident (Nov 27, 2026):** automatic processing marked some guards falsely Absent from an early/incomplete data export. Took five PRs across two days to remediate (#83–#87), and PR #87 — a further gap in the remediation's own audit trail — is **still open, unresolved**.
2. **A same-day migration collision:** two independent branches (this project's own PR #82, and an already-merged hotfix) each redefined the same core attendance SQL function from different starting points, and CI only caught it because GitHub Actions tests the *merge into main*, not either branch alone. Reconciled with two further migrations. **If you spec any change to `attendance_resolve_and_calculate` or the other core engine functions, assume there may be another in-flight branch touching the same function, and ask the implementing session to check `main`'s current definition immediately before merging — this has bitten the project at least once already.**

The performance work this session just completed (PR #88, open, CI green, awaiting founder approval) fixed a UI defect (search inputs unmounting on every refetch) and — found by the founder's own review, not the implementing session — a financial-mutation-safety gap (Mark Paid could fire against stale data during a background refresh). Both are documented in detail in `03-DEVELOPMENT-HISTORY.md` Phase 8 and `07-ENGINEERING-LESSONS.md` §4–5. **If you spec similar non-blocking-UI work for any other page, bake in "does canEdit/mutation-gating account for stale-query data" as a required design question from the start**, not a follow-up review finding — it will be asked of you anyway.

## 5. Outstanding technical debt you may be asked to help prioritize

From `06-CURRENT-STATE.md` and `07-ENGINEERING-LESSONS.md`, ranked by concreteness (most to least):

1. `Payments.tsx`'s attendance query is unbatched and fails silently at scale (~800+ employees) — small, well-scoped, same fix pattern already exists elsewhere (`fetchInEmployeeIdBatches` in `employeeBatchFetch.ts`). Not yet fixed.
2. "Batch B" of the performance initiative (Dashboard/Attendance/Roster/Payroll/Salary Advances/Reports — the same blocking-`loading`-on-every-refetch pattern Batch A fixed for two pages) is explicitly planned, not started.
3. The duplicated role→page-list maps (§2 above).
4. The reconstructed-base-schema provenance gap (§2 above).
5. Dependency currency: `eslint` 8.57→10.x, `@typescript-eslint` 6.21→8.x, `@vitejs/plugin-react` 4.7→6.x, `@types/react` 18.3→19.x all sitting 1–2 major versions behind as of this pass (`06-CURRENT-STATE.md` §5) — not urgent individually, but worth a deliberate upgrade plan rather than drifting further.
6. A critical `jspdf`/`dompurify` vulnerability blocked on an unverified breaking upgrade (`AUDIT_REPORT.md`, re-confirmed open in `06-CURRENT-STATE.md`).

## 6. Security items that need a decision, not more analysis

These are not architecture questions — they need a yes/no from the founder, flagged here because FORGE/you may be asked to weigh in:

- A hardcoded credential committed 2026-06-19 (`58c4a9a`), removed from the tree, **rotation never confirmed**. Git history was never rewritten.
- `attendance` table RLS: no role check on INSERT/UPDATE/DELETE per `SECURITY_REVIEW.md` (2026-08-04), never re-verified since.

Full detail: `08-EXECUTIVE-HANDOVER.md` and `06-CURRENT-STATE.md` §5.

## 7. Recommended next steps specifically for you (ChatGPT Plus)

1. Read `02-SYSTEM-ARCHITECTURE.md` in full — it's the most load-bearing document for any spec work you do next.
2. Weigh in on the two open architectural questions in §2 (query-cache library adoption threshold; single-source-of-truth for role→page resolution) — these are genuinely undecided, not oversights.
3. If you were the one who originally specified the HikCentral integration, confirm whether file-based import was always the intended end-state or an interim step — this repository alone cannot tell us which.
4. If you have your own record of the original product requirements/roadmap (referenced as missing evidence in `01-PROJECT-DOSSIER.md`), that would close the single biggest gap in `01-PROJECT-DOSSIER.md`'s "Intended Final Product" section, which is currently entirely inferred.

---
*Companion to `08-EXECUTIVE-HANDOVER.md`. See `00-INDEX.md` for the full ten-document set.*
