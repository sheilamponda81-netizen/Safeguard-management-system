// ===== PERFORMANCE: non-blocking refetch loading decision =====
// Whether a page's own content should be replaced by a full blocking
// loading screen, or stay mounted (with a lightweight background-refresh
// indicator instead) while a fetch is in flight.
//
// Blocking is only correct the very first time a page has no data to show
// yet -- every subsequent fetch (a filter changed, a search settled, a
// mutation triggered a revalidation) has previous data already on screen,
// and unmounting the page's inputs/table to show "Loading..." is what
// makes a search box lose focus and go uneditable mid-type. Once
// `hasLoadedOnce` is true, a fetch in progress is a background refresh,
// never a reason to blank the page.
export function shouldShowBlockingLoader(isLoading: boolean, hasLoadedOnce: boolean): boolean {
  return isLoading && !hasLoadedOnce;
}
