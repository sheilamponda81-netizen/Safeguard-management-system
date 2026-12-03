// ===== FINANCIAL SAFETY: results-match-current-query guard =====
// Whether the data currently on screen was actually fetched for the query
// parameters the user has selected RIGHT NOW -- not merely "no error
// happened" or "this is the editable month." A background refetch (Batch
// A, see latestRequestGuard.ts) deliberately keeps previous results
// visible and interactive while new ones load, which is correct for
// browsing but not for a financial mutation: Mark Paid, a bulk status
// change, or an edit must never be allowed against rows that belong to a
// month/filter/search combination the user has since navigated away from,
// even though those rows are still what's rendered on screen while the
// new request is in flight (or if it failed and nothing has re-fetched
// since).
export interface PaymentsQueryParams {
  month: string;
  filterStatus: string;
  filterRegion: string;
  filterCompany: string;
  filterWorkstation: string;
  filterPayPoint: string;
  search: string;
}

// `validatedFor` is the snapshot of params the currently-displayed
// `payments` array was last SUCCESSFULLY fetched for (null before the
// first successful fetch ever completes). `current` is what's selected
// right now. Only an exact match means the on-screen rows are trustworthy
// to mutate against.
export function paymentsResultsMatchQuery(
  validatedFor: PaymentsQueryParams | null,
  current: PaymentsQueryParams
): boolean {
  if (!validatedFor) return false;
  return (
    validatedFor.month === current.month &&
    validatedFor.filterStatus === current.filterStatus &&
    validatedFor.filterRegion === current.filterRegion &&
    validatedFor.filterCompany === current.filterCompany &&
    validatedFor.filterWorkstation === current.filterWorkstation &&
    validatedFor.filterPayPoint === current.filterPayPoint &&
    validatedFor.search === current.search
  );
}
