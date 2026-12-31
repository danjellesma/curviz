/**
 * React Query hooks over the data source (plan chunk 2.2, §4.5).
 *
 * The cache is the app's only store of server data; components read it through these
 * hooks and never call `fetch` themselves. Two rules shape the keys:
 *
 * - **Keys are normalised, structural values.** §4.5 fixes `["query", spec]`, and
 *   `buildSpec` hands back `normalizeSpec`'s output, so two views that mean the same
 *   thing (defaults left out, filter values sorted) hash to the same key and share one
 *   cache entry. The other hooks follow the same rule: only the fields the request
 *   actually depends on go into a key.
 * - **The data never changes while a run lasts.** The server reads one export from
 *   disk, so `main.tsx` sets `staleTime: Infinity` and `retry: false`; a refetch is
 *   always a deliberate new query, and an error is local and deterministic.
 *
 * `placeholderData: keepPreviousData` keeps the previous result visible while the next
 * key loads. That is what the header's "Updating…" state and §3.2's "cards keep their
 * previous render at 50% opacity" need: a new filter paints the old cards, not a
 * skeleton. It is set per query here as well as in the client defaults so the behaviour
 * does not depend on the client being configured.
 *
 * No JSX in this module: it is imported by `ViewStateProvider` (which needs `useMeta`
 * before any of the page renders) and by Node tests.
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { UseQueryResult } from "@tanstack/react-query";

import { useViewState } from "../state/context";
import { buildSpec } from "../state/spec";
import { resolveRange } from "../state/url";
import type { ViewState } from "../state/url";
import { useDataSource } from "./context";
import type {
  GroupKey,
  Meta,
  QueryResult,
  QuerySpec,
  ValuesResult,
} from "./source";

/** The export's metadata: files, currency, measures, tag keys, date bounds. */
export function useMeta(): UseQueryResult<Meta> {
  const source = useDataSource();
  return useQuery({
    queryKey: ["meta"],
    queryFn: () => source.meta(),
    placeholderData: keepPreviousData,
  });
}

/**
 * The global view state merged with `partial`, as one `/api/query` result.
 *
 * Disabled until `Meta` has loaded and the provider has decoded the URL against it,
 * because only then are the measure and the range the export's real defaults. The spec
 * is rebuilt every render (it is cheap and pure); React Query's structural key hashing
 * makes an unchanged view reuse the cache entry.
 */
export function useCostQuery(
  partial?: Partial<QuerySpec>,
  stateOverride?: ViewState,
): UseQueryResult<QueryResult> {
  const { state } = useViewState();
  const meta = useMeta().data;
  return useSpecQuery(meta ? buildSpec(stateOverride ?? state, meta, partial) : null);
}

/**
 * A complete, normalised spec as one `/api/query` result, for a card whose dates are not the
 * selected range (previous period, last 12 months). `null` issues nothing. It shares
 * `useCostQuery`'s key, so the same numbers are asked for once however many cards show them.
 */
export function useSpecQuery(spec: QuerySpec | null): UseQueryResult<QueryResult> {
  const source = useDataSource();
  const { ready } = useViewState();

  return useQuery({
    queryKey: ["query", spec],
    queryFn: () => {
      if (!spec) throw new Error("the query spec is not ready");
      return source.query(spec);
    },
    enabled: spec !== null && ready,
    placeholderData: keepPreviousData,
  });
}

/** The message a failed query shows in its card, or `null` while it is fine. */
export function queryError(query: Pick<UseQueryResult<unknown>, "isError" | "error">): string | null {
  if (!query.isError) return null;
  const cause = query.error;
  if (cause instanceof Error && cause.message) return cause.message;
  return String(cause);
}

/**
 * The `error` and `dimmed` props of a card fed by `queries`: the first failure, and whether
 * any of them is loading while its previous answer is still on screen.
 */
export function cardState(
  ...queries: readonly Pick<UseQueryResult<unknown>, "isError" | "error" | "isFetching" | "data">[]
): { error: string | null; dimmed: boolean } {
  return {
    error: queries.map(queryError).find((message) => message !== null) ?? null,
    dimmed: queries.some((query) => query.isFetching && query.data !== undefined),
  };
}

/**
 * Distinct values of one dimension or tag key for a picker, ranked by their cost in the
 * selected date range. Filters and the credit and marketplace toggles do not apply: the
 * picker is where the filters are chosen.
 */
export function useValues(
  key: GroupKey,
  q?: string,
  limit?: number,
): UseQueryResult<ValuesResult> {
  const source = useDataSource();
  const { state } = useViewState();
  const meta = useMeta().data;
  const { from, to } = resolveRange(state.range, meta?.date_max, meta?.date_min);

  return useQuery({
    queryKey: ["values", key, q, limit, state.measure, from, to],
    queryFn: () => source.values(key, q || undefined, limit, state.measure, undefined, { from, to }),
    enabled: key !== "",
    placeholderData: keepPreviousData,
  });
}
