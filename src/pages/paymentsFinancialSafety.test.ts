import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// FINANCIAL SAFETY CORRECTION reviewed on PR #88: the Batch A background-
// refresh fix kept previous payment rows visible and interactive while a
// newer fetch (triggered by a month/filter/search change) was in flight.
// But `canEdit` only checked isCurrentMonth and !financialDataUnavailable
// -- neither says whether the rows ON SCREEN right now were actually
// fetched for the parameters currently SELECTED. A user could change
// month/region/company/etc while the old (still-editable, per canEdit)
// rows remained visible, and fire Mark Paid / a bulk update / an edit
// against data that no longer matches their own selection.
//
// This repo has no React component-rendering test infrastructure (see
// absentDeductionDisplay.test.ts's own header for the established
// precedent), so this file pins the fix at the source level the same way
// nonBlockingRefetchLoading.test.ts does. The actual comparison logic
// (paymentsResultsMatchQuery) is proven with real inputs/outputs, not
// regex, by paymentsQueryValidation.test.ts.
const paymentsSource = fs.readFileSync(path.resolve(__dirname, './Payments.tsx'), 'utf-8');

describe('Payments.tsx: financial mutations are blocked against stale/mismatched results', () => {
  it('imports the results-match-current-query guard', () => {
    expect(paymentsSource).toMatch(/import\s*\{\s*paymentsResultsMatchQuery,\s*PaymentsQueryParams\s*\}\s*from\s*'\.\.\/utils\/paymentsQueryValidation'/);
  });

  it('tracks which query the currently-displayed results were validated for, committed only together with setPayments under the staleness guard', () => {
    expect(paymentsSource).toMatch(/const \[validatedForQuery, setValidatedForQuery\] = useState<PaymentsQueryParams \| null>\(null\)/);
    expect(paymentsSource).toMatch(/setPayments\(filtered\);\s*\n\s*\/\/[\s\S]{0,400}?\n\s*setValidatedForQuery\(requestParams\);/);
  });

  it('canEdit requires resultsMatchCurrentQuery in addition to isCurrentMonth and !financialDataUnavailable -- not just the two pre-existing checks', () => {
    expect(paymentsSource).toMatch(
      /const canEdit = useMemo\(\s*\n\s*\(\) => isCurrentMonth && !financialDataUnavailable && resultsMatchCurrentQuery,/
    );
    expect(paymentsSource).toMatch(/const resultsMatchCurrentQuery = useMemo\(\s*\n\s*\(\) => paymentsResultsMatchQuery\(validatedForQuery, currentQueryParams\),/);
  });

  it('the current query snapshot covers month, every filter, AND search -- not a partial subset', () => {
    expect(paymentsSource).toMatch(
      /const currentQueryParams: PaymentsQueryParams = useMemo\(\(\) => \(\{\s*\n\s*month: selectedMonth,\s*\n\s*filterStatus,\s*\n\s*filterRegion,\s*\n\s*filterCompany: debouncedFilterCompany,\s*\n\s*filterWorkstation: debouncedFilterWorkstation,\s*\n\s*filterPayPoint,\s*\n\s*search: debouncedSearch,\s*\n\s*\}\),/
    );
  });

  it('all three mutation handlers (status update, details update, bulk update) gate on canEdit and report the SAME prioritized reason, not three independently-maintained copies', () => {
    const guardOccurrences = (paymentsSource.match(/if \(!canEdit\) \{\s*\n\s*\/\/ FINANCIAL SAFETY CORRECTION:[\s\S]{0,400}?\n\s*showNotification\(editBlockedReason \|\| 'Payments cannot be edited right now\.', 'error'\);\s*\n\s*return;\s*\n\s*\}/g) || []).length;
    expect(guardOccurrences).toBe(3);
    // The old two-way ternary (financialDataUnavailable ? ... : 'Payments
    // can only be edited for the current month.') must not reappear --
    // it had no branch at all for the mismatched-results case.
    expect(paymentsSource).not.toMatch(/financialDataUnavailable\s*\n\s*\?\s*'Payroll rate settings/);
  });

  it('editBlockedReason checks the same three conditions canEdit does, in the same priority order', () => {
    expect(paymentsSource).toMatch(
      /const editBlockedReason = useMemo\(\(\) => \{\s*\n\s*if \(!isCurrentMonth\) return '[^']+';\s*\n\s*if \(financialDataUnavailable\) return '[^']+';\s*\n\s*if \(!resultsMatchCurrentQuery\) return '[^']+';\s*\n\s*return '';\s*\n\s*\}, \[isCurrentMonth, financialDataUnavailable, resultsMatchCurrentQuery\]\);/
    );
  });

  it('the View Only banner distinguishes "wrong month" from "current month, but results not yet validated for this selection"', () => {
    expect(paymentsSource).toMatch(/\{!canEdit && !financialDataUnavailable && payments\.length > 0 && \(/);
    expect(paymentsSource).toMatch(/Results not yet confirmed for this selection:/);
    expect(paymentsSource).toMatch(/View Only Mode:/);
  });

  it('a superseded request can no longer overwrite financialDataUnavailableReason ahead of the staleness check', () => {
    expect(paymentsSource).toMatch(
      /if \(payrollRatesResult\.status === 'unavailable'\) \{\s*\n\s*\/\/[\s\S]{0,400}?\n\s*if \(requestGuardRef\.current\.isLatest\(requestToken\)\) \{\s*\n\s*setFinancialDataUnavailableReason\(payrollRatesResult\.reason\);\s*\n\s*\}\s*\n\s*throw new Error\(payrollRatesResult\.reason\);\s*\n\s*\}/
    );
  });

  it('a superseded request can no longer overwrite the company/workstation filter dropdown options', () => {
    expect(paymentsSource).toMatch(
      /if \(requestGuardRef\.current\.isLatest\(requestToken\)\) \{\s*\n\s*setCompanies\(uniqueCompanies\);\s*\n\s*setWorkstations\(uniqueWorkstations\);\s*\n\s*\}/
    );
  });
});
