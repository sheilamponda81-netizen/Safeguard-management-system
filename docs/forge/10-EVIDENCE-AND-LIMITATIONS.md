# 10 — Evidence and Limitations

This document records exactly what was inspected to produce `06-CURRENT-STATE.md` and `10-EVIDENCE-AND-LIMITATIONS.md` (this file), and is honest about what could not be accessed or verified for the PROJECT FORGE documentation recovery effort as a whole. It does not independently re-verify the other documents in this directory (`01` through `05`, `07`) — those were produced by sibling agents working in parallel from the same shared task; their accuracy is their own authors' responsibility, reconciled (if at all) in the coordinating session's final `08`/`09`/index pass.

## Evidence used for `06-CURRENT-STATE.md`

All of the following were executed directly against the live checkout at `/home/user/Safeguard-management-system`, branch `claude/perf-batch-a-employees`, during this task — nothing in that document is recalled from earlier conversation turns without being re-checked here:

- `git branch --show-current`, `git log -1 --format="%H %ci %s"`, `git status --short`, `git log --oneline -15`
- `gh api repos/sheilamponda81-netizen/Safeguard-management-system/pulls/88`
- `gh api repos/sheilamponda81-netizen/Safeguard-management-system/pulls/87`
- `gh api repos/sheilamponda81-netizen/Safeguard-management-system/commits/4ba68204c3c21621bc65767c094b7fe163343fbc/check-runs`
- `npx tsc --noEmit -p tsconfig.json` (full run, read-only)
- `npm run lint` (full run, read-only)
- `npx vitest run` (full run, read-only, no disposable Postgres started for this task — skips reported honestly)
- `ls docs/forge/` (to see sibling-agent output; only `01-PROJECT-DOSSIER.md` existed at the time this check ran — the other sibling agents were still in flight)
- `grep -c 'ENABLE ROW LEVEL SECURITY\|CREATE POLICY' supabase/migrations/*.sql`
- `cat src/utils/securityHeaders.ts`, `grep -rl "sanitizeInput(" src/pages`
- `ls -la .env*`, `cat .env.example` (contents confirmed placeholder-only; not reproduced verbatim here beyond that confirmation)
- `npm outdated` (partial output, time-bounded)
- `head` of `SECURITY_REVIEW.md` and `AUDIT_REPORT.md` (repository root) — read for their own dated, cited findings; not re-derived from scratch

## Hard limitations on the whole recovery effort (not just this document)

1. **No access to prior ChatGPT Plus or Grok/FORGE conversation history.** The mission brief states this system has been developed with a multi-AI team (ChatGPT Plus as architect, Grok/FORGE as CTO) since approximately June 2026, with engineering intelligence "distributed across our development history" including those other platforms' conversations. This documentation effort had **no access whatsoever** to those conversation logs, exports, or any artifact from them beyond what is physically present in this Git repository. Any architectural decision, requirement, or rationale that lives only in a ChatGPT or Grok conversation — and not in a commit message, code comment, or a file in this repo — is **not recoverable by this task** and must be exported/supplied by the user directly. This is the single largest gap in the recovery.
2. **No access to Hikvision/HikCentral vendor documentation or SDK specifics beyond what this codebase's own comments and parsers reveal.** `05-HARDWARE-INTEGRATIONS.md` (sibling document) characterizes the integration strictly from what the repository's own file-parsing code and migrations show; it cannot confirm anything about the actual HikCentral product, its true export formats beyond what's parsed, firmware/API versions, or device-side configuration, since no vendor documentation was available to this task.
3. **No production Supabase data was queried for this task.** Earlier in this same session (prior to this documentation assignment), read-only production diagnostics were run as part of a separate, explicitly-authorized release engagement (PR #82) — those findings may be referenced by sibling documents as established fact from that earlier, distinct authorization, but this documentation task itself did not query production and was not asked to.
4. **Git history was shallow at the start of this whole documentation effort.** The checkout initially only had history back to commit `e549660` (2026-07-31, "Fix Workstation column vanishing..."). It was deliberately widened via `git fetch --unshallow origin` earlier in this same session, specifically to make a genuine from-the-beginning history reconstruction possible for `03-DEVELOPMENT-HISTORY.md`. This recovered the true initial commit (`2026-06-16`, "Initial commit: Safeguard HR & Payroll System") and 359 total commits. This is a **now-resolved** limitation, recorded here only as a methodological note — anyone re-running this kind of analysis on a fresh shallow clone should do the same `git fetch --unshallow` first.
5. **No independent re-verification of sibling documents.** This document did not re-check every claim in `01`–`05` or `07`; it only confirms they exist (`ls docs/forge/`) and were produced under the same task umbrella. If the coordinating session's final synthesis (`08`/`09`) finds internal contradictions between sibling documents, those should be resolved there, not assumed-correct here.
6. **Security/reliability assessment in `06-CURRENT-STATE.md` is a snapshot of existing, dated review documents plus a few spot-checks — not a fresh audit.** `AUDIT_REPORT.md` and `SECURITY_REVIEW.md` themselves state they are static-reading reviews with no live per-role credentials, no Supabase dashboard/service-role access, and (at the time they were written) no staging database. Several of their findings (e.g. the `attendance` table RLS gap) were **not re-verified** in this task and should be treated as "last confirmed 2026-08-04" rather than "confirmed today."

## Contradictions or discrepancies noticed (flagged, not silently resolved)

- **TypeScript error count.** `AUDIT_REPORT.md` (2026-08-04) records a verified baseline of 211–218 `tsc --noEmit` errors on the `audit/full-system-hardening` branch. This task's own `npx tsc --noEmit` on the current `claude/perf-batch-a-employees` branch, today, is clean. These are different branches roughly four months apart, so this is **not** evidence of either document being wrong — but it is also not reconciled here (no bisection was done to find which PR(s) fixed those errors). Recorded in `06-CURRENT-STATE.md` section 5 as well, for visibility.
- No other factual contradictions between the repository's own existing documentation (`AUDIT_REPORT.md`, `SECURITY_REVIEW.md`, `DATA_INTEGRITY_REVIEW.md`, `PERFORMANCE_REPORT.md`, `TEST_PLAN.md`, `STAGING_VALIDATION_PLAN.md`, `OCTOBER_PAYROLL_HOTFIX_REPORT.md`) and what this task directly observed were found during the (necessarily partial, time-boxed) checks this task performed. This is not a claim that none exist — only that none surfaced in the specific checks run here.

## Redactions applied before this document set was committed to the public repository

A documentation-validation pass (2026-12-04, after this document's original authoring) confirmed this repository is **public** on GitHub, and made two narrow redactions to the committed copy accordingly — both are content-preserving (the underlying fact stays documented; only a literal infrastructure identifier was removed):

- `02-SYSTEM-ARCHITECTURE.md` no longer states the literal Supabase project refs for the production and staging projects (the two projects' existence and human-readable names are still documented).
- A separate, more detailed security write-up on the historical credential-exposure finding (see `SECURITY_REVIEW.md` finding A1 for the existing, already-public summary) was prepared during that same validation pass and delivered directly to the founder, but **deliberately not committed to this public repository**, since it characterizes the credential's type and exploitability in more actionable detail than the existing one-line disclosure already public in `SECURITY_REVIEW.md`. Available on request from the founder.

## What must be recovered from outside this repository (summary, for the final handover)

- Any product requirement, architectural decision, or design rationale discussed with ChatGPT Plus or Grok/FORGE that was never captured in a commit message, code comment, or a repository markdown file.
- Any Hikvision/HikCentral vendor-side configuration, licensing, firmware, or API-version detail not implied by this codebase's own parsing/ingestion code.
- Any business-level decision referenced in existing docs as "requires business confirmation" (see `AUDIT_REPORT.md`'s own section of that name) that has not since been resolved in a later commit.
