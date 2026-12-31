/**
 * Which research views may buy data. A search the user submits runs at once. A view reached any other
 * way (a link, a reload, another country or device) first shows what is already bought, and asks
 * before it buys more than AUTO_LIMIT_USD worth. Kept in memory: a reload asks again, and what was
 * bought by then comes from the cache.
 */
export const AUTO_LIMIT_USD = 0.1;
/** Ceiling sent with a lookup that has no approval: only cached or free answers fit under it. */
export const CACHED_ONLY_USD = 0.001;

const approvedViews = new Set<string>();
const approvedLookups = new Set<string>();
const autoSpent = new Map<string, number>();
const listeners = new Set<() => void>();
let version = 0;

const changed = () => {
  version++;
  for (const listener of listeners) listener();
};

/** A view is its address, less the tab: switching tabs shows the same search. */
export function viewKey(pathname: string, params: URLSearchParams): string {
  const entries = [...params.entries()].filter(([key]) => key !== "tab").sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `${pathname}?${new URLSearchParams(entries)}`;
}

export const spendApprovals = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  version: () => version,
  isApproved: (view: string, lookup?: string) => approvedViews.has(view) || (lookup !== undefined && approvedLookups.has(`${view}\n${lookup}`)),
  approve(view: string) {
    if (approvedViews.has(view)) return;
    approvedViews.add(view);
    changed();
  },
  /** Approves lookups that are cheap enough to just run. False when the view has used up what may go unasked. */
  approveCheap(view: string, lookups: { key: string; usd: number }[]): boolean {
    const total = (autoSpent.get(view) ?? 0) + lookups.reduce((sum, lookup) => sum + lookup.usd, 0);
    if (total > AUTO_LIMIT_USD + 1e-9) return false;
    autoSpent.set(view, total);
    for (const { key } of lookups) approvedLookups.add(`${view}\n${key}`);
    changed();
    return true;
  },
};
