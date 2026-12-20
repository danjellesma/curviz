/**
 * The Top services and Top accounts cards: the selected range's costliest values of one
 * dimension. Clicking a bar filters the whole page by it, unless the card sits in a report.
 */
import { useCallback, useMemo, type ReactElement } from "react";

import { cardState, useSpecQuery } from "../data/hooks";
import { toBreakdown } from "../data/pivot";
import type { Meta } from "../data/source";
import { formatRangeLabel } from "../filters/dateRange";
import { measureLabel } from "../lib/measure";
import { useViewState } from "../state/context";
import { setDimensionFilter } from "../state/filters";
import { RankingCard } from "./RankingCard";
import { buildOverviewQueries } from "./specs";

const CARDS = {
  service: { query: "services", title: "Top services", nameHeader: "Service" },
  account: { query: "accounts", title: "Top accounts", nameHeader: "Account" },
} as const;

export interface TopSpendCardProps {
  meta: Meta;
  dimension: keyof typeof CARDS;
  title?: string;
  /** False for a printable report block: no click-to-filter. */
  interactive?: boolean;
}

export function TopSpendCard({
  meta,
  dimension,
  title,
  interactive = true,
}: TopSpendCardProps): ReactElement {
  const { state, dispatch } = useViewState();
  const card = CARDS[dimension];
  const queries = useMemo(() => buildOverviewQueries(state, meta), [state, meta]);
  const query = useSpecQuery(queries[card.query]);
  const entries = useMemo(() => toBreakdown(query.data), [query.data]);
  const measure = measureLabel(state.measure);

  const select = useCallback(
    (value: string) =>
      dispatch({
        type: "replaceFilters",
        filters: setDimensionFilter(state.filters, dimension, value),
      }),
    [dispatch, state.filters, dimension],
  );

  return (
    <RankingCard
      title={title ?? card.title}
      subtitle={`${measure} · ${formatRangeLabel(queries.range.from, queries.range.to)}`}
      nameHeader={card.nameHeader}
      entries={entries}
      dimension={dimension}
      accountNames={meta.account_names}
      ranking={query.data?.ranking ?? []}
      currency={meta.currency}
      measure={measure}
      emptyText={`No ${dimension} spend for this selection.`}
      onSelect={interactive ? select : undefined}
      {...cardState(query)}
    />
  );
}
