# 08 — Executive Handover: Safeguard Engineering Intelligence Recovery

**For:** the founder, and FORGE (Grok, CTO/engineering governance).
**Date:** 2026-12-04. **Status:** documentation-only task, complete. No source code changed, nothing committed or pushed.

This is the concise version. Full technical depth is in the other nine documents in `docs/forge/` (see `00-INDEX.md`).

---

## What Safeguard is, in one paragraph

Safeguard is a multi-tenant web platform (React/TypeScript SPA + Supabase Postgres, deployed on Vercel) built for **security-guarding companies** — specifically, today, "Safeguard Security Services Ltd." in Malawi. It has grown well past its original "HR & Payroll" branding into a full operations platform: workforce records, biometric (Hikvision HikCentral) attendance automation, roster scheduling, payroll with guard-industry-specific deductions, a distinct "Terminal Dues" financial-reconciliation subsystem, recruitment, reporting, and compliance/audit tooling — 54 page modules in total. Its core value driver is **trust in attendance evidence**: more development effort has gone into proving attendance data is correct (not merely declared) than into any other subsystem. Full detail: `01-PROJECT-DOSSIER.md`.

## Current state, in one paragraph

Branch `claude/perf-batch-a-employees`, commit `4ba6820`. Working tree clean. **Two pull requests are open and awaiting action**: **PR #88** (this session's own "Performance & Responsiveness, Batch A" work — fixes a real UI defect plus a financial-mutation-safety gap the founder's own review caught, both now verified by unit tests and a real browser run against staging; CI green; simply awaiting the founder's sign-off to merge) and **PR #87** (an unrelated, still-unresolved correction to the November 27 attendance-incident audit trail, not touched by this task). Full detail: `06-CURRENT-STATE.md`.

## The most important engineering risks

Ranked by what needs a human decision soonest, not by document order:

1. **An unresolved security item from June 2026.** `SECURITY_REVIEW.md` (already in this repo) documents a hardcoded admin credential committed on 2026-06-19 (commit `58c4a9a`). It has since been removed from the working tree — **but git history was never rewritten, and password rotation was never confirmed.** "Removed from the tree" is not "resolved." **This needs a decision now**: confirm the credential was rotated, or treat it as still live and rotate it. (`03-DEVELOPMENT-HISTORY.md` Phase 1, `07-ENGINEERING-LESSONS.md` §10.)
2. **A flagged RLS gap, never re-verified.** `SECURITY_REVIEW.md` (2026-08-04) states the `attendance` table has no role check on INSERT/UPDATE/DELETE at the database level — meaning a Staff-level account that can't even see the Attendance page in the UI could potentially write attendance rows directly via the API. This was not re-tested in this documentation pass (would need live per-role credentials) and should not be assumed fixed just because time has passed. (`06-CURRENT-STATE.md` §5.)
3. **An unresolved critical dependency vulnerability.** `AUDIT_REPORT.md` documents a critical `jspdf`/`dompurify` vulnerability (payslip PDF generation), blocked on a breaking major-version upgrade whose visual output was never verified. Still open as of this pass.
4. **A real, currently-open data-correctness bug.** `Payments.tsx` sends one oversized, unbatched database query for attendance data that fails outright on tenants above ~800 employees — and the failure is silent: the page keeps running with **zero attendance deductions** for every affected employee's estimated pay, with no error shown. Found and documented this session, not yet fixed. (`04-FUNCTIONAL-INVENTORY.md` §7, `06-CURRENT-STATE.md` §4.1.)
5. **A deliberately-deferred financial correction.** A 26-employee, ~MK 135,200 November payroll overcharge was identified during PR #82 and intentionally **not** auto-corrected — it was left as a separate task awaiting explicit authorization. It remains unexecuted. (`03-DEVELOPMENT-HISTORY.md` Phase 7.)

None of these are new problems created by this documentation task — all five are pre-existing, and all five are now clearly written down in one place for the first time.

## Recommended immediate priorities

1. Decide on PR #88 (merge or request changes) — it is ready and waiting.
2. Make a decision on the June 2026 credential (risk #1 above) — this is the single highest-urgency item in this whole recovery, because it is a live security exposure, not a process gap.
3. Resolve or close out PR #87.
4. Authorize a fix for the `Payments.tsx` batching bug (risk #4) — small, well-understood, same pattern already solved elsewhere in the codebase.
5. Decide whether/when to execute the deferred payroll-overcharge correction (risk #5).
6. Greenlight "Batch B" of the performance initiative (Dashboard, Attendance, Roster, Payroll, Salary Advances, Reports) — Batch A (Employees, Payments) is the only part done so far.

## What must be recovered from outside this repository

This task had **zero access** to any prior ChatGPT Plus or Grok/FORGE conversation. Any requirement, architectural decision, or business rationale that was only ever discussed on those platforms — and never written into a commit message, code comment, or a file in this repo — is **permanently invisible to this recovery** unless the founder exports and supplies it directly. This is the single largest gap in the whole exercise; see `10-EVIDENCE-AND-LIMITATIONS.md` for the full list of what else couldn't be verified (Hikvision vendor-side specifics, live production data, independent re-verification of every sibling document's claims).

## What was delivered

Ten markdown documents in `docs/forge/` (index: `00-INDEX.md`), totaling roughly 150KB of evidence-cited technical documentation, covering project identity, architecture, 359-commit/88-PR development history, a feature-by-feature status inventory, the hardware integration, current state, lessons learned, and this handover plus a dedicated technical handover for ChatGPT Plus (`09-CHATGPT-ARCHITECT-HANDOVER.md`). Every factual claim across all ten documents is tagged as either directly confirmed (cites a specific file, command, or commit) or explicitly inferred — nothing is presented as fact without saying which it is.

**Nothing has been committed or pushed.** `docs/forge/` exists only in this session's working tree. Tell me when you want it committed (and whether to a new branch or onto `claude/perf-batch-a-employees`), and I will do exactly that — no more, no less.
