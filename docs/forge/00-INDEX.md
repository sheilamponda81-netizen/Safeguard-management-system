# 00 — Index: PROJECT FORGE Engineering-Intelligence Recovery

**Mission:** Safeguard Management System, comprehensive engineering intelligence recovery, requested by the founder/product owner for the multi-AI engineering team (Grok/FORGE as CTO, ChatGPT Plus as principal architect, Claude Code as lead implementation engineer).

**Produced:** 2026-12-04, by Claude Code, from direct inspection of `/home/user/Safeguard-management-system` (branch `claude/perf-batch-a-employees`, full git history unshallowed back to the 2026-06-16 initial commit). Five of the ten content documents were produced by parallel forks of this same session (sharing full conversation context); three (this index, the executive handover, and the ChatGPT architect handover) were written by the coordinating session after reading all seven others in full, to ensure cross-consistency. No source code was modified.

**Important — read this before trusting any commit/branch reference inside these documents:** this documentation set was *written from* an inspection of branch `claude/perf-batch-a-employees` at commit `4ba6820` — a snapshot that includes PR #88's own unmerged work (the Employees/Payments non-blocking-loading and financial-mutation-safety fixes). That snapshot basis is preserved throughout these documents exactly as originally observed, per the instruction not to alter historical evidence. **This documentation itself, however, was subsequently committed to a separate, documentation-only branch (`docs/forge-engineering-intelligence-recovery`) based on `main`** — which does **not** include PR #88's code. Nothing in `main` was changed by committing these docs; PR #88 remains a separate, independent, unmerged pull request. Wherever a document says something is "not yet merged to `main`" or "an open draft" (PR #88, PR #87), that framing describes the application code's state, not this documentation PR's own contents — this documentation PR contains Markdown files only. See `06-CURRENT-STATE.md` for the precise distinction between the two.

A `packages/` subfolder contains five additional synthesis documents (`B-*.md`, `C-*.md`) produced for external knowledge-transfer packaging; see `06-CURRENT-STATE.md`/`10-EVIDENCE-AND-LIMITATIONS.md` for what they are. One further document prepared in the same pass — a detailed security decision brief on a historical credential-exposure finding — was delivered directly to the founder and **deliberately not committed here**, since this repository is public; see `10-EVIDENCE-AND-LIMITATIONS.md`'s "Redactions" section for why.

## How to read this set

**If you have five minutes:** read `08-EXECUTIVE-HANDOVER.md` only.

**If you are ChatGPT Plus picking this project back up:** read `09-CHATGPT-ARCHITECT-HANDOVER.md` first, then drill into the specific numbered document it points you to for depth.

**If you are a new engineer (human or AI) about to make a change:** read `01` → `02` → `04` for orientation, then `06` for exactly what's true today, then the specific `src/` files each document cites — every claim in every document here is tagged CONFIRMED (cites a file/command) or INFERRED (reasoning, labeled as such), so you can verify anything before trusting it.

## Document map

| # | File | Answers | Written by |
|---|---|---|---|
| 01 | `01-PROJECT-DOSSIER.md` | What is Safeguard, who is it for, why does it exist, what's the business value | Parallel fork |
| 02 | `02-SYSTEM-ARCHITECTURE.md` | Full technical architecture: stack, frontend, backend, database, auth, testing, deployment, **and UI/UX** (folded in as §9, since the mission brief's UI/UX section has no dedicated numbered doc) | Parallel fork |
| 03 | `03-DEVELOPMENT-HISTORY.md` | How did we get here — phases, milestones, incidents, the PR #82 and PR #88 engagements in detail | Parallel fork (this session's own firsthand account for the two most recent phases) |
| 04 | `04-FUNCTIONAL-INVENTORY.md` | Per-feature status (VERIFIED COMPLETE / IMPLEMENTED-NOT-VERIFIED / etc.), with evidence | Parallel fork |
| 05 | `05-HARDWARE-INTEGRATIONS.md` | The HikCentral/Hikvision biometric integration in full technical detail | Parallel fork |
| 06 | `06-CURRENT-STATE.md` | Exact current branch/commit/PR/CI/test state, open bugs, **and a security/reliability snapshot** (folded in as §5, since the mission brief's security section has no dedicated numbered doc) | Parallel fork |
| 07 | `07-ENGINEERING-LESSONS.md` | Recurring mistakes, what worked, what future sessions should avoid | Parallel fork |
| 08 | `08-EXECUTIVE-HANDOVER.md` | The concise version, for the founder and FORGE | Coordinating session |
| 09 | `09-CHATGPT-ARCHITECT-HANDOVER.md` | The detailed technical handover, for the dedicated Safeguard ChatGPT conversation | Coordinating session |
| 10 | `10-EVIDENCE-AND-LIMITATIONS.md` | What was inspected, what wasn't, what can't be recovered from this repo alone | Parallel fork |

## Where the mission brief's two extra sections live

The brief's section 8 ("User interface and user experience") and section 9 ("Security, reliability and engineering maturity") don't have their own numbered document in the requested ten-file set. Rather than invent two more files outside that set:
- UI/UX is **§9 of `02-SYSTEM-ARCHITECTURE.md`**.
- Security/reliability/engineering-maturity is **§5 of `06-CURRENT-STATE.md`**, pointing to the repository's own pre-existing `SECURITY_REVIEW.md` and `AUDIT_REPORT.md` rather than duplicating a fresh audit.

## Known discrepancy across these documents, flagged rather than silently resolved

This engineering effort's own running task list carried an item, **"Design + implement site-level terminal eligibility fallback,"** as pending. `05-HARDWARE-INTEGRATIONS.md` §4 found direct evidence (migration `20261202000000`, PRs #80/#81, merged to `main`, with a 988-line real-RPC test) that this was actually completed weeks before this documentation task began. The coordinating session has corrected its own tracked task list accordingly. **This also surfaced as a real, uncorrected contradiction between two sibling documents during the subsequent documentation-validation pass**: `04-FUNCTIONAL-INVENTORY.md` had independently (and incorrectly) carried the same stale PLANNED status forward — it has since been corrected in place to VERIFIED COMPLETE, citing the same evidence. If the founder or FORGE had something narrower in mind by the original task-list entry (e.g. the 5 still-ambiguous multi-terminal sites `05-HARDWARE-INTEGRATIONS.md` §4/§7 names, which genuinely do still need a human action), that narrower scope is the real outstanding item — not the general mechanism, which is done.

## Relationship to the repository's pre-existing documentation

This repo already contained seven dated engineering reports at its root before this task began: `AUDIT_REPORT.md`, `DATA_INTEGRITY_REVIEW.md`, `OCTOBER_PAYROLL_HOTFIX_REPORT.md`, `PERFORMANCE_REPORT.md`, `SECURITY_REVIEW.md`, `STAGING_VALIDATION_PLAN.md`, `TEST_PLAN.md`, plus `supabase/release/*` (the PR #82 production-release runbooks). None of that was duplicated here — every document in `docs/forge/` cites and points to those instead of re-deriving their content. Treat the `docs/forge/` set as the current, dated (2026-12-04) layer on top of that existing documentation, not a replacement for it.

---
*Index for the 10-document PROJECT FORGE set. See `08-EXECUTIVE-HANDOVER.md` for the full final-delivery report (executive summary, risks, next steps, limitations).*
