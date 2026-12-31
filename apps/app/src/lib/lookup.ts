"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ApiError, api } from "./api";
import { lookupTarget } from "./scope";
import { CACHED_ONLY_USD, spendApprovals, viewKey } from "./spend-approval";

export type Estimate = { min: number; max: number | null; formula?: string };
export type LookupResult<T> = { name: string; estimate: Estimate; data: T; costUsd: number; cached: boolean; fetchedAt: string };

/**
 * Runs a paid lookup on demand: POST /projects/:id/lookups/:name in a project, or
 * POST /lookups/:name with the market in the query for the standalone tools (see scope.ts).
 * Nothing is fetched until `run` is called: lookups spend the user's HybridAPI credits, so they
 * must follow an explicit action. A repeat of the same input is served from the server cache
 * for free; pass { refresh: true } to pay for fresh data.
 */
export function useLookup<T, I extends object = Record<string, unknown>>(projectId: string, name: string) {
  const mutation = useMutation({
    mutationFn: ({ input, refresh }: { input: I; refresh?: boolean }) => {
      const { path, query } = lookupTarget(projectId, name);
      return api<LookupResult<T>>(path, { method: "POST", body: input, query: { ...query, refresh: refresh ? 1 : undefined } });
    },
  });
  return {
    run: (input: I, options?: { refresh?: boolean }) => mutation.mutate({ input, refresh: options?.refresh }),
    runAsync: (input: I, options?: { refresh?: boolean }) => mutation.mutateAsync({ input, refresh: options?.refresh }),
    result: mutation.data,
    data: mutation.data?.data,
    input: mutation.variables?.input,
    isPending: mutation.isPending,
    error: mutation.error,
    reset: mutation.reset,
  };
}

/**
 * A lookup driven by what is on screen: it runs whenever `input` is set and changes, and not while
 * it is null. The research tools derive every input from their URL, so a link, a reload or the
 * back button shows the same view; the server serves a repeat from its cache for free, and this
 * browser keeps results it has already seen. `refresh` pays for fresh data.
 *
 * It buys only in a view the user approved, by submitting a search or when asked. Until then it
 * brings what is already bought, and `ask` says what the rest is (see ViewErrors, spend-approval.ts).
 */
export function useLookupQuery<T, I extends object = Record<string, unknown>>(scopeId: string, name: string, input: I | null) {
  const queryClient = useQueryClient();
  const key = ["lookup", scopeId, name, input ? JSON.stringify(input) : null];
  const lookupKey = key.join("|");
  const view = viewKey(usePathname(), useSearchParams());
  useSyncExternalStore(spendApprovals.subscribe, spendApprovals.version, spendApprovals.version);
  const approved = spendApprovals.isApproved(view, lookupKey);
  const call = (body: I, refresh?: boolean) => {
    const { path, query } = lookupTarget(scopeId, name);
    const maxCostUsd = refresh || spendApprovals.isApproved(view, lookupKey) ? undefined : CACHED_ONLY_USD;
    return api<LookupResult<T>>(path, { method: "POST", body, query: { ...query, refresh: refresh ? 1 : undefined, maxCostUsd } });
  };
  const query = useQuery({
    queryKey: key,
    queryFn: () => call(input as I),
    enabled: input !== null,
    staleTime: Infinity,
    gcTime: 60 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const refresh = useMutation({
    mutationFn: () => call(input as I, true),
    onSuccess: (result) => queryClient.setQueryData(key, result),
  });
  const held = query.error instanceof ApiError && query.error.code === "cost_ceiling_exceeded" ? query.error : null;
  const { refetch } = query;
  // Approved after it was held back: run it now.
  useEffect(() => {
    if (held && approved) void refetch();
  }, [held, approved, refetch]);
  const estimate = (held?.details as { estimate?: Estimate } | undefined)?.estimate;
  return {
    result: query.data,
    data: query.data?.data,
    /** Running for an input with nothing to show yet. */
    loading: input !== null && (query.isPending || (held !== null && approved)),
    error: held ? refresh.error : (query.error ?? refresh.error),
    /** Not bought yet: waiting for the user to approve this view. A lookup without an upper price is never cheap. */
    ask: held && !approved ? { view, key: lookupKey, usd: estimate?.max ?? Number.POSITIVE_INFINITY } : null,
    refresh: () => (input ? refresh.mutateAsync().catch(() => undefined) : Promise.resolve(undefined)),
    refreshing: refresh.isPending,
  };
}

export type LookupQuery<T> = ReturnType<typeof useLookupQuery<T>>;

/**
 * Price of a lookup for the given input, without running it. Free; debounced while the user types.
 * `stale` is true while the price on screen belongs to an earlier input (debounce pending or the
 * new price still loading): show "Checking price…" and keep the Run button disabled until it clears.
 */
export function useEstimate<I extends object>(projectId: string, name: string, input: I | null) {
  const serialised = input ? JSON.stringify(input) : null;
  const [settled, setSettled] = useState(serialised);
  useEffect(() => {
    const id = setTimeout(() => setSettled(serialised), 300);
    return () => clearTimeout(id);
  }, [serialised]);
  const query = useQuery({
    queryKey: ["estimate", projectId, name, settled],
    queryFn: () => {
      const { path, query } = lookupTarget(projectId, name);
      return api<{ estimate: Estimate }>(path, { method: "POST", body: JSON.parse(settled as string), query: { ...query, dryRun: 1 } }).then((r) => r.estimate);
    },
    enabled: settled !== null,
    staleTime: Infinity,
    placeholderData: keepPreviousData,
    retry: false,
  });
  const stale = serialised !== null && (settled !== serialised || query.isPlaceholderData || query.isFetching);
  return { ...query, stale };
}

export function downloadCsv(filename: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const columns = Object.keys(rows[0] as object);
  const cell = (value: unknown) => {
    const text = value == null ? "" : Array.isArray(value) ? value.join("; ") : String(value);
    // Neutralise spreadsheet formulas and quote the field.
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  const csv = [columns.map(cell).join(","), ...rows.map((row) => columns.map((c) => cell(row[c])).join(","))].join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
