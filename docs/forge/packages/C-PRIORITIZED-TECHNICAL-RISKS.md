# Prioritized Technical Risks — FORGE CTO Technical Review

Synthesized from `06-CURRENT-STATE.md` §4–6, `07-ENGINEERING-LESSONS.md`, and `SECURITY-DECISION-BRIEF-CREDENTIAL-EXPOSURE.md` (the last of which is excluded from this package by design — its existence and top-line conclusion are summarized here; request it separately if full detail is needed). No secret values, personal records, or credentials are reproduced below.

## Tier 1 — needs a decision now, not more analysis

1. **Historical credential exposure (2026-06-19).** A privileged Supabase Auth credential was committed, later removed from the tree, never confirmed rotated, still present in unrewritten git history. See the standalone security decision brief for full detail (credential type, exact commits, containment options). This is the single highest-urgency item in this entire review.

## Tier 2 — real, reproducible engineering defects, unfixed

2. **`Payments.tsx` unbatched attendance query.** Sends one oversized `.in('employee_id', ...)` database call per page load instead of using the batching helper already adopted elsewhere in this codebase; fails outright (HTTP 400) above roughly 800 employees in a single query scope; the failure is **silent** — the page continues with empty attendance data and computes a live-estimate net-pay figure with zero attendance deductions, with no error surfaced. **Confirmed independent of the authoritative payroll-processing path** (which uses a different, fail-closed RPC mechanism) — see the security brief's addendum for the full comparison. Fix is well-understood and low-risk (apply the existing batching helper); not yet scheduled.
3. **`system_settings` table returns HTTP 401 for at least one non-super-admin role**, observed directly against a non-production environment. Likely a narrow RLS policy gap. Cosmetic in current effect (blocks only company-branding display) but is a genuine authorization-surface finding.

## Tier 3 — flagged in existing review documents, never re-verified against current/live state

4. **`attendance` table: no role check at the database level on INSERT/UPDATE/DELETE**, per the project's own prior security review (last confirmed ~4 months before this pass). If still true, an account that cannot even see the relevant UI page could write attendance records directly via the API. Re-verification requires live, role-specific test credentials not available to this review.
5. **An unresolved critical dependency vulnerability** in the PDF-generation library chain, blocked on a breaking major-version upgrade whose output was never visually re-verified.

## Tier 4 — architectural, not urgent, but compounding if deferred further

6. **Two independently-maintained, structurally parallel role→page-access maps** in the frontend (one per major navigation component) — a drift risk, not yet confirmed to have caused a visible defect, but with no single source of truth.
7. **No shared data-fetching/caching layer**; each page hand-rolls its own fetch lifecycle. A reusable pattern for safe background-refresh and stale-response handling was introduced on two pages this cycle; the other ~50 pages still use an older, simpler (and more defect-prone, per Tier 2 history) pattern. A deliberate decision on whether/when to generalize this — or adopt a standard query-cache library instead — is overdue, not urgent.
8. **Base database schema has an undocumented-in-version-control origin** for the system's first several weeks; the earliest schema was reconstructed after the fact from application code, explicitly labeled as not a verified dump. A verified, current production schema snapshot does not appear to exist in version control today.
9. **Dependency currency**: several core tooling dependencies (linter, type-checker plugins, build-tool React plugin, React type definitions) are one to two major versions behind latest as of this review. Not a security finding on its own; relevant to planning any future framework-version migration.

## Scope-limitation note on this ranking

Tiers reflect urgency of *decision*, not necessarily business severity — Tier 1 is ranked first because it requires an immediate yes/no from a human with the right access, not because it is estimated to be the costliest risk if left unresolved. The founder and FORGE should feel free to re-rank based on business context this technical review does not have visibility into.
