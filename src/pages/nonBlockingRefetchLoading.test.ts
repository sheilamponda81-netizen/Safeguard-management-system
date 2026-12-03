import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// SAFEGUARD PERFORMANCE & RESPONSIVENESS, Batch A (Employees + Payments
// non-blocking search/filter loading) -- this repo has no React
// component-rendering test infrastructure (no @testing-library/react
// dependency -- see absentDeductionDisplay.test.ts's own header for the
// established precedent), so this file pins the loading-architecture fix
// at the source level, the same way: a required string/pattern must be
// present, and the superseded blocking pattern must not reappear.
//
// The underlying guard/decision logic itself (stale-response ordering,
// blocking-vs-background decision) is proven with real inputs/outputs,
// not regex, by latestRequestGuard.test.ts and pageLoadingDisplay.test.ts.
// This file only proves Employees.tsx and Payments.tsx actually wire that
// logic in, in place of the old architecture the user's own code review
// confirmed: a page-level `loading` boolean alone gating the entire
// return, unmounting the search/filter UI on every refetch (not just the
// first).
const employeesSource = fs.readFileSync(path.resolve(__dirname, './Employees.tsx'), 'utf-8');
const paymentsSource = fs.readFileSync(path.resolve(__dirname, './Payments.tsx'), 'utf-8');

describe('Employees.tsx no longer unmounts the page (filters included) on every refetch', () => {
  it('imports the shared stale-request guard and blocking-loader decision helpers', () => {
    expect(employeesSource).toMatch(/import\s*\{\s*createRequestGuard\s*\}\s*from\s*'\.\.\/utils\/latestRequestGuard'/);
    expect(employeesSource).toMatch(/import\s*\{\s*shouldShowBlockingLoader\s*\}\s*from\s*'\.\.\/utils\/pageLoadingDisplay'/);
  });

  it('tracks whether the page has ever finished loading once, separately from the in-flight `loading` flag', () => {
    expect(employeesSource).toMatch(/const \[hasLoadedOnce, setHasLoadedOnce\] = useState\(false\)/);
    expect(employeesSource).toMatch(/setHasLoadedOnce\(true\)/);
  });

  it('the render gate uses shouldShowBlockingLoader, not a bare `loading` check, for userLoading || <gate>', () => {
    expect(employeesSource).toMatch(/if \(userLoading \|\| shouldShowBlockingLoader\(loading, hasLoadedOnce\)\) \{/);
    // The old pattern blocked on EVERY refetch, not just the first --
    // must not reappear.
    expect(employeesSource).not.toMatch(/if \(userLoading \|\| loading\) return/);
  });

  it('fetchEmployees starts a request token and only applies/clears state for the latest one', () => {
    expect(employeesSource).toMatch(/const requestToken = requestGuardRef\.current\.start\(\)/);
    expect(employeesSource).toMatch(/if \(!requestGuardRef\.current\.isLatest\(requestToken\)\) return;/);
    expect(employeesSource).toMatch(/if \(requestGuardRef\.current\.isLatest\(requestToken\)\) \{\s*\n\s*setLoading\(false\);/);
  });

  it('the search box is rendered unconditionally (not inside the blocking-loader return) alongside a background-refresh indicator', () => {
    const searchInputIndex = employeesSource.indexOf("placeholder=\"Search by name, ID or position...\"");
    const blockingReturnIndex = employeesSource.indexOf('return <div className="text-center py-8">Loading...</div>;');
    expect(searchInputIndex).toBeGreaterThan(-1);
    expect(blockingReturnIndex).toBeGreaterThan(-1);
    // The search input must be defined AFTER the blocking-loader early
    // return statement in source order -- i.e. outside/below the
    // conditional that can bail out of rendering it, proving it is not
    // nested inside that gate.
    expect(searchInputIndex).toBeGreaterThan(blockingReturnIndex);
    expect(employeesSource).toMatch(/\{loading && hasLoadedOnce && \(/);
    expect(employeesSource).toMatch(/Updating results\.\.\./);
  });

  it('resets to page 1 whenever a criterion that changes the matching set changes', () => {
    expect(employeesSource).toMatch(
      /useEffect\(\(\) => \{\s*\n\s*setCurrentPage\(1\);\s*\n\s*\}, \[search, statusFilter, filterRegionId, debouncedFilterCompany, debouncedFilterWorkstation, filterPayPoint\]\);/
    );
  });
});

describe('Payments.tsx no longer unmounts the page on every refetch', () => {
  it('imports the same shared helpers Employees.tsx uses', () => {
    expect(paymentsSource).toMatch(/import\s*\{\s*createRequestGuard\s*\}\s*from\s*'\.\.\/utils\/latestRequestGuard'/);
    expect(paymentsSource).toMatch(/import\s*\{\s*shouldShowBlockingLoader\s*\}\s*from\s*'\.\.\/utils\/pageLoadingDisplay'/);
  });

  it('tracks hasLoadedOnce and the render gate uses shouldShowBlockingLoader, not a bare `loading` check', () => {
    expect(paymentsSource).toMatch(/const \[hasLoadedOnce, setHasLoadedOnce\] = useState\(false\)/);
    expect(paymentsSource).toMatch(/if \(shouldShowBlockingLoader\(loading, hasLoadedOnce\)\) \{/);
    expect(paymentsSource).not.toMatch(/\n {2}if \(loading\) \{/);
  });

  it('fetchPaymentData starts a request token and only applies/clears state for the latest one', () => {
    expect(paymentsSource).toMatch(/const requestToken = requestGuardRef\.current\.start\(\)/);
    expect(paymentsSource).toMatch(/if \(!requestGuardRef\.current\.isLatest\(requestToken\)\) return;/);
    expect(paymentsSource).toMatch(/if \(requestGuardRef\.current\.isLatest\(requestToken\)\) \{\s*\n\s*setLoading\(false\);/);
  });

  it('the search box is rendered unconditionally, alongside a background-refresh indicator', () => {
    const searchInputIndex = paymentsSource.indexOf('placeholder="Search by name, employee #..."');
    const blockingReturnIndex = paymentsSource.indexOf(
      '<div className="flex justify-center py-12"><div className="w-8 h-8 border-4 border-[#D4A017] border-t-transparent rounded-full animate-spin"></div></div>'
    );
    expect(searchInputIndex).toBeGreaterThan(-1);
    expect(blockingReturnIndex).toBeGreaterThan(-1);
    expect(searchInputIndex).toBeGreaterThan(blockingReturnIndex);
    expect(paymentsSource).toMatch(/\{loading && hasLoadedOnce && \(/);
  });

  it('Employees: pagination and results stay consistent during overlapping searches -- totalPages and currentItems are derived from the SAME `filtered` memo as `employees`, with no separate/duplicate derivation path that could disagree', () => {
    // `filtered` is computed once, from `employees` (only ever updated by
    // the guarded setEmployees above -- i.e. only ever the latest
    // resolved fetch's rows) plus `search`/`statusFilter`. totalPages and
    // currentItems both read `filtered`, never `employees` directly --
    // so there is no way for one to reflect an overlapping search's
    // results while the other still reflects an older one.
    const filteredMemoMatch = employeesSource.match(/const filtered = useMemo\(\(\) => \{[\s\S]*?\n {2}\}, \[([^\]]+)\]\);/);
    expect(filteredMemoMatch).not.toBeNull();
    const totalPagesMatch = employeesSource.match(/const totalPages = useMemo\(\(\) => Math\.ceil\(filtered\.length \/ itemsPerPage\), \[filtered, itemsPerPage\]\);/);
    expect(totalPagesMatch).not.toBeNull();
    expect(employeesSource).toMatch(/const currentItems = useMemo\(\(\) => \{\s*\n\s*const startIndex = \(currentPage - 1\) \* itemsPerPage;\s*\n\s*const endIndex = Math\.min\(startIndex \+ itemsPerPage, filtered\.length\);\s*\n\s*return filtered\.slice\(startIndex, endIndex\);\s*\n\s*\}, \[filtered, currentPage, itemsPerPage\]\);/);
  });

  it('still resets to page 1 on every search/filter criterion (pre-existing, unchanged) and revalidates fully after a mark-as-paid mutation', () => {
    expect(paymentsSource).toMatch(
      /useEffect\(\(\) => \{\s*\n\s*setPaymentsPage\(1\);\s*\n\s*\}, \[search, filterStatus, filterRegion, filterCompany, filterWorkstation, filterPayPoint\]\);/
    );
    // Every mutation handler still calls fetchPaymentData() to get fresh,
    // authoritative data -- the fix makes that revalidation non-blocking,
    // it never skips or caches around it.
    const fetchCallCount = (paymentsSource.match(/fetchPaymentData\(\);/g) || []).length;
    expect(fetchCallCount).toBeGreaterThanOrEqual(4);
  });
});
