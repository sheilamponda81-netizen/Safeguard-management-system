# 07 — Engineering Lessons Learned

Companion to `03-DEVELOPMENT-HISTORY.md`. Each lesson below cites the specific evidence it's drawn from. Items marked **(inferred)** are this engineer's reading of a repeated pattern, not a directly quotable statement from a commit/PR/report; items without that marker are documented facts (a commit, PR, migration, or existing report says this explicitly).

---

## 1. A systemic bug class gets rediscovered page-by-page instead of fixed once

**Documented.** PostgREST's default server-side row cap (around 1,000 rows) silently truncates any `.select()` that doesn't explicitly page with `.range()`. This was independently found and patched in at least **four separate PRs over five days** (2026-11-11 → 2026-11-16): PR #49 (Employees), PR #50 (Dashboard/Payroll/Reports), PR #55 ("6 remaining PostgREST 1000-row truncation sites"), plus two bracketing PRs (#51–#54) that shipped and then removed a temporary Super-Admin correction panel for data that had already silently gone missing from view. The eventual systemic fix — `fetchAllPages()` / `fetchInEmployeeIdBatches()` in `src/utils/employeeBatchFetch.ts` — exists and is reused in several places, but **this session personally found, on 2026-12-03, that `Payments.tsx`'s own attendance query still doesn't use it** (a single unbatched `.in('employee_id', ...)` call with every employee ID in the tenant, reproducing a 400 on an 828-employee staging tenant, with the query's error not even checked).

**Lesson for future sessions:** when you find an instance of "this query doesn't paginate/batch and will break past N rows," grep the whole codebase for the same anti-pattern (`select('*')` without `.range()`, or `.in(..., allIds)` without batching) rather than fixing only the one call site you were asked about. This codebase has already paid for that mistake at least four times.

## 2. A migration that redefines a shared function must consider every other in-flight branch, because CI tests the merge, not the branch

**Documented**, from this session's own direct experience on PR #82 (see `03-DEVELOPMENT-HISTORY.md` Phase 7). PR #82's own `20261206000000`/`20261206010000` migrations hardened `attendance_resolve_and_calculate()`. Independently, PR #85 (merged the day before, as part of the separate Nov-27-incident correction chain) had *already* redefined the same function from an older base version — because PR #85's branch had forked before `attendance_method` existed at all. GitHub Actions tests a PR's merge *into* `main`, so this collision only surfaced when PR #82's CI ran against the post-#85 `main`, silently dropping a safety gate (the MANUAL-employee short-circuit) that neither author could see missing by reading their own branch in isolation. The fix needed two more migrations (`20261207010000`, `20261207020000`) to reconcile both branches' intent.

**Lesson:** before merging any migration that does `CREATE OR REPLACE FUNCTION` on a function more than one active branch might also be touching (attendance/payroll engine functions especially — they're hot, frequently-touched code), check `main`'s current definition of that function immediately before merging, not just your own branch's history of it. A green CI run on your own branch does not prove the function will still be correct after merge if another branch landed first.

## 3. One real incident can require a five-PR, two-day correction chain, with corrections needing their own corrections

**Documented** — see `03-DEVELOPMENT-HISTORY.md` Phase 6 in full. The November 27, 2026 false-Absent-marking incident took: PR #83 (unblock processing) → PR #84 (prevent import timeout) → PR #85 (the actual fix + audit trail) → PR #86 (same-day fix to a NOT NULL violation PR #85's own migration introduced) → PR #87 (**still open** as of 2026-12-03, a further gap in #85's audit-trail "actor" field).

**Lesson:** a hotfix that adds a new audit/compliance mechanism (like #85's reversal audit trail) is itself new surface area that needs the same scrutiny as the original bug — don't treat "we added an audit log for this" as the finish line; verify the audit log's own schema constraints and the correctness of what gets recorded into it (who the "actor" is, in #87's case) before considering the incident closed.

## 4. "Fix the loading spinner" is often actually "first-load state and background-refresh state were never distinguished"

**Documented**, from this session's own PR #88 work. `Employees.tsx` and `Payments.tsx` both used a single `loading` boolean to mean two different things: "nothing has loaded yet, block the page" and "a filter changed, refetch in the background" — conflating them meant every debounced keystroke unmounted the whole page. The generalizable fix (a `hasLoadedOnce` flag plus a small `shouldShowBlockingLoader(loading, hasLoadedOnce)` helper, `src/utils/pageLoadingDisplay.ts`) is now a reusable pattern in this codebase.

**Lesson:** whenever a page's `loading` state gates its own render entirely (`if (loading) return <Spinner/>`), check whether that same `loading` flag is also set by a *refetch* (filter/search change, post-mutation revalidation) — if so, it's very likely the same bug class, and the fix is the same shape: separate "ever loaded once" from "currently fetching."

## 5. Non-blocking/background-refresh UI changes on a financial page need an explicit "is this still the right data" review pass

**Documented**, from this session's own PR #88 work, found by the **founder's own independent review**, not by the implementing session itself — worth being honest about. After the loading-architecture fix above shipped, `Payments.tsx`'s `canEdit` still only checked `isCurrentMonth` and `!financialDataUnavailable` — neither of which says whether the rows currently on screen were fetched for the month/filters/search **currently selected**. Switching the month away and back flips `isCurrentMonth` true synchronously, while the displayed `payments` array could still hold the other month's rows until the refetch resolved — a window where Mark Paid/bulk updates/edits were enabled against effectively the wrong month's data. Fixed with a `validatedForQuery` snapshot compared against live params (`paymentsResultsMatchQuery()`, `src/utils/paymentsQueryValidation.ts`).

**Lesson, stated generally:** any time a page gains a "keep showing old data while new data loads in the background" behavior, every mutation gate on that page (`canEdit`, `canSubmit`, "disabled" props) must be re-derived to ask "does the data on screen match what's currently selected," not just the page's pre-existing business-rule checks (date ranges, permission flags, etc.). The pre-existing checks were never wrong on their own terms; they were just never designed to answer this new question, and nobody asked them to until a second review pass did.

## 6. The disposable-Postgres CI-reproduction technique is a pattern worth retaining

**Documented**, used repeatedly by this session and clearly the intended workflow per `.github/workflows/ci.yml` and `supabase/ci/apply_ci_schema.sh`'s own header comments. CI builds a from-scratch schema on a disposable `postgres:16` service container by running `supabase/ci/apply_ci_schema.sh` (which applies `bootstrap_stub.sql` plus every committed migration in order, skipping a short, explicitly-justified list). Any session can reproduce this exact environment locally (`service postgresql start`; set `PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE` and `ATTENDANCE_PARITY_REQUIRE_DB=1`; run the same script) to reproduce and fix a CI failure *before* pushing, rather than push-and-pray. This session used it twice in one engagement (PR #88): once to reproduce and fix the `monthEndAttendanceProtection.test.ts` date-drift failure, and once more to re-verify the full suite (2390 tests) before each push.

**Lesson:** when a test file's own header says "needs a real Postgres" or references `ATTENDANCE_PARITY_REQUIRE_DB`, don't guess at the fix from reading the SQL alone — spin up the disposable database and run it for real. Several of this project's hardest bugs (attendance-engine parity, RLS policy correctness) are only provable this way; this session's own local repro-and-fix cycle on PR #88 is a good template.

## 7. GitHub tooling gotcha: GraphQL is blocked in this environment; use `gh api` REST directly

**Documented**, discovered and solved repeatedly across sessions working this repo (this session hit it again on PR #82 and PR #88). The built-in GitHub MCP tools (`update_pull_request`, `merge_pull_request`) and `gh` porcelain subcommands (`gh pr ready`, etc.) fail with "GitHub GraphQL is not available from Claude Code sessions" or "403 Resource not accessible by integration." The working alternative is `gh api` against plain REST endpoints:
- Un-draft: `gh api repos/{owner}/{repo}/pulls/{n}/ccr/ready_for_review -X POST` (or, per a later MCP-server system instruction seen in this same session, `.../pulls/{n}` may also expose `ready_for_review`/`convert_to_draft` — both are REST, not GraphQL).
- Merge: `gh api repos/{owner}/{repo}/pulls/{n}/merge -X PUT -f commit_title="..." -f merge_method="squash" -f sha="<expected head sha>"`.
- CI status: `gh api repos/{owner}/{repo}/commits/{sha}/check-runs`.

**Lesson:** don't spend cycles debugging *why* a GitHub MCP tool call failed with a GraphQL-shaped error in this environment — it's a known, environment-level restriction, not a bug in that specific call. Go straight to the `gh api` REST equivalent.

## 8. This codebase has a strong, retained habit of publicly correcting its own prior claims — keep it

**Documented** — `AUDIT_REPORT.md`'s "Corrections from the first pass" section explicitly retracts two of its own earlier claims (a TypeScript error count that was actually unchanged, not reduced by that pass's own work; a vulnerability-severity attribution that was wrong because the first pass used an unreliable `grep` over `npm audit`'s text output instead of its JSON summary) after re-verifying them with the real commands. `PERFORMANCE_REPORT.md` and `SECURITY_REVIEW.md` both explicitly reference and defer to that same correction. `TEST_PLAN.md`: *"Every number below comes from actually executing the relevant command in this environment."*

**Lesson (positive pattern to retain):** when asked to report a number, a count, or a status, actually run the command that produces it in this exact environment, and if an earlier report (yours or a prior session's) turns out to have been wrong, say so explicitly and in writing rather than quietly correcting it. This session followed the same discipline independently on PR #88 (the production `EXPLAIN ANALYZE` numbers, the real browser test against staging, the explicit "8/9 checks passed, the one failure is pre-existing and unrelated" framing) without having read these older reports first — this appears to be a durable team norm, not a one-off, and future sessions should keep it.

## 9. Temporary one-off UI panels for data corrections are added and then explicitly removed — don't let them linger

**Documented.** PR #51 added a Super-Admin maintenance panel for a one-time employee-number correction (`SFG-IMP-261110`); PR #52, merged the same day, removed it. The same pattern repeats for a Lilongwe 50-employee correction (PR #53 adds, PR #54 removes) and again as "Remove one-time correction UI" / "Remove Lilongwe 50-employee correction UI" branches still visible on the remote. **(inferred)** This looks like a deliberate convention: ship a narrow, logged, Super-Admin-only UI for a specific one-time data fix, then remove it again once used, rather than leaving one-off maintenance tools permanently in the product surface.

**Lesson:** if asked to build a "just this once" admin correction tool, follow this project's own precedent — scope it tightly, log it (audit trail), and plan its removal PR from the start rather than letting it become permanent dead code.

## 10. A hardcoded credential, once in git history, stays a known, unresolved risk — don't assume "removed from the tree" means "resolved"

**Documented.** `SECURITY_REVIEW.md`, finding A1: a hardcoded admin credential was introduced in commit `58c4a9a` (2026-06-19, "security updates" — an ironic commit message given what it introduced) in `src/tests/auth.test.ts`. It has since been deleted from the current working tree, but git history was never rewritten, and the review explicitly states: *"Still needs password rotation."* This session found no evidence that rotation was ever confirmed done in any later report.

**Lesson:** "the file is gone from `main`" is not the same as "the secret is no longer valid." Track outstanding security remediations like this one by their actual resolution condition (credential rotated / history purged), not by whether the offending file still exists.

## 11. Branch hygiene is loose but low-risk

**(inferred).** `git branch -r` shows dozens of feature/hotfix branches still present on the remote for PRs that are long since merged (`origin/claude/*`, `origin/fix/*`, `origin/hotfix/*`, `origin/terminal-dues/*`, etc.). This is pure housekeeping debt, not a functional risk — but it does make it harder to tell, at a glance, which branches represent live/unmerged work (as of this pass, only `claude/perf-batch-a-employees` — this PR — and whatever branch backs PR #87 are genuinely still open).

**Lesson:** before starting new work, cross-check `gh api .../pulls?state=open` against `git branch -r` rather than assuming a branch's mere existence means it's active.

## 12. Dense, multi-PR-per-day sprints happen and are apparently tolerated — but increase collision risk (see lesson 2)

**(inferred).** Phase 5 in `03-DEVELOPMENT-HISTORY.md` shows 29 PRs landing in under two weeks, several same-day. This pace is clearly achievable and apparently an accepted working style for this team — but lesson 2's CI collision is a direct, documented consequence of exactly this kind of overlapping, fast-moving branch activity on shared hot files (the attendance engine functions). Fast iteration and the "check `main`'s current definition before merging a function redefinition" discipline from lesson 2 need to coexist, not trade off against each other.

---

## Practices future Claude Code sessions should actively avoid, summarized

1. Don't fix a truncation/batching bug for only the one page you were asked about — grep for the same anti-pattern elsewhere (lesson 1).
2. Don't merge a migration that redefines a shared SQL function without checking `main`'s current definition first (lesson 2).
3. Don't consider an audit-trail/compliance fix "done" just because it shipped — verify its own schema and field-population correctness (lesson 3).
4. Don't treat a page's `if (loading) return <Spinner/>` as safe by default — check whether `loading` is shared between first-load and refetch (lesson 4).
5. Don't ship a non-blocking/background-refresh change to any financial-mutation page without re-deriving every `canEdit`-style gate to check data-matches-current-selection, not just pre-existing business rules (lesson 5).
6. Don't debug GitHub MCP GraphQL errors in this environment — switch straight to `gh api` REST (lesson 7).
7. Don't quietly correct a previous report's wrong number — say so explicitly, the way `AUDIT_REPORT.md` does (lesson 8, positive pattern to retain).
8. Don't assume a removed-from-tree secret is resolved — track rotation status separately (lesson 10).
