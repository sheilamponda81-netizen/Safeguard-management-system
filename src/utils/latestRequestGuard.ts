// ===== PERFORMANCE: stale-response guard for debounced/re-triggered fetches =====
// A page that refetches on every filter/search change (e.g. Employees,
// Payments) can have two requests in flight at once whenever a slower
// earlier request is still pending when a newer one starts. Network timing
// is not guaranteed to match start order, so the earlier request can
// resolve AFTER the newer one and silently overwrite its results with
// stale data. This tracks which request is the most recently started one
// so a caller can tell, once its own request resolves, whether it is still
// the latest -- and if not, skip applying its result (and skip clearing a
// shared loading flag, so a superseded request can't flip it off while the
// real latest request is still in flight).
export interface RequestGuard {
  start(): number;
  isLatest(token: number): boolean;
}

export function createRequestGuard(): RequestGuard {
  let latest = 0;
  return {
    start() {
      latest += 1;
      return latest;
    },
    isLatest(token: number) {
      return token === latest;
    },
  };
}
