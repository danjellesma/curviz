/**
 * React Query access for the Discounts tab (plan chunk 6.2).
 *
 * The waterfall is always on net amortized cost, so the measure is left out of the spec: it
 * would only make a measure switch refetch an answer that cannot change. Everything else of
 * the global view (range, filters, toggles) applies, and the key follows §4.5's pattern.
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { UseQueryResult } from "@tanstack/react-query";

import { useDataSource } from "../data/context";
import type { DiscountsResult, Meta, QuerySpec } from "../data/source";
import { buildSpec } from "../state/spec";
import { useViewState } from "../state/context";
import type { ViewState } from "../state/url";

/** The spec behind the tab: the global view without its measure. */
export function buildDiscountsSpec(state: ViewState, meta: Meta): QuerySpec {
  return { ...buildSpec(state, meta), measure: undefined };
}

export function useDiscountsQuery(spec: QuerySpec | null): UseQueryResult<DiscountsResult> {
  const source = useDataSource();
  const { ready } = useViewState();

  return useQuery({
    queryKey: ["discounts", spec],
    queryFn: () => {
      if (!spec) throw new Error("the query spec is not ready");
      return source.discounts(spec);
    },
    enabled: spec !== null && ready,
    placeholderData: keepPreviousData,
  });
}
