/**
 * The top movers card (plan chunk 3.2, §4.3, §4.2): the five biggest increases and the
 * five biggest decreases by service against the previous equal-length period, as one
 * diverging horizontal bar — increases in `--div-up`, decreases in `--div-down`.
 *
 * Which services move, and in what order, is `selectMovers`'s pure decision; the table
 * behind the toggle carries the previous and current values so no number depends on hover.
 */
import { useCallback, useMemo, type ReactElement } from "react";

import type { EChartsOption } from "../charts/Chart";
import { buildMoversBarOption } from "../charts/overview";
import { chartColors } from "../charts/palette";
import { ChartCard } from "../components/ChartCard";
import type { DataTableColumn } from "../components/table";
import { cardState, useSpecQuery } from "../data/hooks";
import { toBreakdown } from "../data/pivot";
import type { Meta } from "../data/source";
import { measureLabel } from "../lib/measure";
import { useViewState } from "../state/context";
import { setDimensionFilter } from "../state/filters";
import { useResolvedTheme } from "../theme";
import { serviceLabel, serviceTitle } from "./labels";
import type { Mover } from "./rankings";
import { clickedValue, isFilterableValue, orderedMovers, selectMovers } from "./rankings";
import { buildOverviewQueries } from "./specs";

/** Increases and decreases shown, each (§3.2: five of each). */
const MOVERS_EACH = 5;

export interface MoversCardProps {
  meta: Meta;
  /** Clicks change the page's view. Off by default, as in the other report-ready cards. */
  interactive?: boolean;
}

export function MoversCard({ meta, interactive = false }: MoversCardProps): ReactElement {
  const { state, dispatch } = useViewState();
  const queries = useMemo(() => buildOverviewQueries(state, meta), [state, meta]);
  const current = useSpecQuery(queries.services);
  const previous = useSpecQuery(queries.previousServices);
  const { currency } = meta;
  const measure = measureLabel(state.measure);
  const moves = useMemo(
    () =>
      current.data && previous.data
        ? orderedMovers(
            selectMovers(toBreakdown(current.data), toBreakdown(previous.data), MOVERS_EACH),
          )
        : [],
    [current.data, previous.data],
  );
  const theme = useResolvedTheme();

  const option = useMemo<EChartsOption | null>(() => {
    if (moves.length === 0) return null;
    const colors = chartColors();
    return buildMoversBarOption({
      moves: moves.map((move) => ({
        name: serviceLabel(move.name),
        change: move.change,
      })),
      colors,
      upColor: colors.up,
      downColor: colors.down,
      currency,
    }) as EChartsOption;
    // `theme` repaints the chart when the palette changes.
  }, [moves, currency, theme]);

  // The card is one grid column wide, so the table carries exactly what the chart shows:
  // the change per service. The Trends tab (chunk 5.2) has the previous/current table.
  const columns = useMemo<DataTableColumn<Mover>[]>(
    () => [
      {
        id: "name",
        header: "Service",
        kind: "text",
        value: (row) => row.name,
        descFirst: false,
        cell: (row) => (
          <span title={serviceTitle(row.name)}>{serviceLabel(row.name)}</span>
        ),
      },
      { id: "change", header: "Change", kind: "change", value: (row) => row.change },
    ],
    [],
  );

  const select = useCallback(
    (value: string | null) => {
      if (value === null || !isFilterableValue(value)) return;
      dispatch({
        type: "replaceFilters",
        filters: setDimensionFilter(state.filters, "service", value),
      });
    },
    [dispatch, state.filters],
  );

  return (
    <ChartCard
      title="Top movers"
      subtitle="Against the previous equal-length period"
      {...cardState(current, previous)}
      currency={currency}
      option={option}
      emptyText={
        current.isPending || previous.isPending
          ? "Loading…"
          : "No cost changes against the previous period."
      }
      height={moves.length}
      aria={{
        kind: "diverging bar",
        subject: `change in ${measure.toLowerCase()} by service against the previous equal-length period`,
      }}
      onItemClick={
        interactive ? ({ dataIndex }) => select(clickedValue(moves, dataIndex)) : undefined
      }
      table={{
        columns,
        rows: moves,
        rowId: (row) => row.name,
        initialSort: { id: "change", desc: true },
        ariaLabel: "Biggest cost changes by service",
        onRowClick: interactive ? (row) => select(row.name) : undefined,
        rowTitle: interactive
          ? (row) =>
              isFilterableValue(row.name)
                ? `${serviceLabel(row.name)}: click to filter`
                : serviceLabel(row.name)
          : undefined,
      }}
    >
      {interactive ? <p className="hint">Click a bar to filter by that value.</p> : null}
    </ChartCard>
  );
}
