/**
 * The Trends movers card (plan chunk 5.2): the ten biggest absolute changes in one
 * dimension against the previous period or the same period last year, as a diverging bar
 * (increases `--div-up`, decreases `--div-down`), and every change behind the Card's "Table"
 * toggle with its previous and current cost, change and change %, "New" and "Gone" named in
 * a status column.
 *
 * Which names move and in what order is `trends/movers.ts`; the bars are the Overview's
 * `buildMoversBarOption`. The table is where the previous and current numbers live, so no
 * figure depends on hover.
 */
import { useCallback, useMemo, type ReactElement } from "react";

import type { EChartsOption } from "../charts/Chart";
import { buildMoversBarOption } from "../charts/overview";
import { chartColors } from "../charts/palette";
import { ChartCard } from "../components/ChartCard";
import { rankingNameValue, type DataTableColumn } from "../components/table";
import { cardState, useSpecQuery } from "../data/hooks";
import { toBreakdown } from "../data/pivot";
import type { Meta } from "../data/source";
import { formatRangeLabel } from "../filters/dateRange";
import { formatDeltaSpoken, formatPercent } from "../lib/format";
import { measureLabel } from "../lib/measure";
import { dimensionValueLabel, dimensionValueTitle } from "../overview/labels";
import { clickedValue, isFilterableValue } from "../overview/rankings";
import { useViewState } from "../state/context";
import { setDimensionFilter } from "../state/filters";
import { useResolvedTheme } from "../theme";
import {
  COMPARISON_OPTIONS,
  MOVER_BARS,
  statusLabel,
  trendMovers,
  type ComparisonKind,
  type TrendMover,
} from "./movers";
import { buildTrendsQueries, moversChoice } from "./specs";

export interface TrendMoversCardProps {
  meta: Meta;
  /** The picked dimension and comparison; `moversChoice` replaces what the export lacks. */
  dimension: string;
  comparison: ComparisonKind;
  title?: string;
  /** Clicks change the page's view. Off by default: report blocks render this card too. */
  interactive?: boolean;
}

export function TrendMoversCard({
  meta,
  title = "Biggest movers",
  interactive = false,
  ...picked
}: TrendMoversCardProps): ReactElement {
  const theme = useResolvedTheme();
  const { state, dispatch } = useViewState();
  const { dimension, dimensionLabel, comparison } = moversChoice(
    state,
    meta,
    picked.dimension,
    picked.comparison,
  );
  const queries = useMemo(
    () => buildTrendsQueries(state, meta, dimension, comparison),
    [state, meta, dimension, comparison],
  );
  const current = useSpecQuery(queries.current);
  const previous = useSpecQuery(queries.comparison);
  const { currency, account_names: accountNames } = meta;
  const measure = measureLabel(state.measure);
  // Only the first letter: a tag key keeps its case.
  const dimensionPhrase = dimensionLabel.charAt(0).toLowerCase() + dimensionLabel.slice(1);

  const movers = useMemo(
    () =>
      current.data && previous.data
        ? trendMovers(toBreakdown(current.data), toBreakdown(previous.data))
        : [],
    [current.data, previous.data],
  );
  const labelFor = useCallback(
    (value: string) => dimensionValueLabel(dimension, value, accountNames),
    [dimension, accountNames],
  );

  const comparisonLabel =
    COMPARISON_OPTIONS.find((option) => option.key === comparison)?.label.toLowerCase() ?? "";
  const comparedWith = queries.comparisonSpan
    ? formatRangeLabel(queries.comparisonSpan.from, queries.comparisonSpan.to)
    : "no earlier period";
  const loading = current.isPending || (queries.comparison !== null && previous.isPending);

  const bars = useMemo(() => movers.slice(0, MOVER_BARS), [movers]);

  const option = useMemo<EChartsOption | null>(() => {
    if (bars.length === 0) return null;
    const colors = chartColors();
    const built = buildMoversBarOption({
      moves: bars.map((mover) => ({
        name: mover.status ? `${labelFor(mover.name)} (${statusLabel(mover.status).toLowerCase()})` : labelFor(mover.name),
        change: mover.change,
      })),
      colors,
      upColor: colors.up,
      downColor: colors.down,
      currency,
    });
    // An axis tooltip follows the whole row, not just the bar: with ten rows the pointer
    // is rarely on a bar's few pixels, and the zero line splits every row in two.
    return {
      ...built,
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    } as EChartsOption;
    // `theme` repaints the chart when the palette changes.
  }, [bars, labelFor, currency, theme]);

  const columns = useMemo<DataTableColumn<TrendMover>[]>(
    () => [
      {
        id: "name",
        header: dimensionLabel,
        kind: "text",
        value: (row) => rankingNameValue(row.name, labelFor, dimension === "service"),
        descFirst: false,
        cell: (row) => (
          <span title={dimensionValueTitle(dimension, row.name, accountNames)}>
            {labelFor(row.name)}
          </span>
        ),
      },
      { id: "previous", header: "Previous", kind: "money", value: (row) => row.previous },
      { id: "current", header: "Current", kind: "money", value: (row) => row.current },
      { id: "change", header: "Change", kind: "change", value: (row) => row.change },
      {
        id: "pct",
        header: "Change %",
        kind: "percent",
        value: (row) => row.changePct,
        cell: (row) => (
          <>
            <span aria-hidden="true">
              {row.changePct === null ? "—" : formatPercent(row.changePct)}
            </span>
            <span className="sr-only">{formatDeltaSpoken(row.change, row.changePct)}</span>
          </>
        ),
      },
      {
        id: "status",
        header: "Status",
        kind: "text",
        value: (row) => statusLabel(row.status),
        descFirst: false,
      },
    ],
    [dimension, dimensionLabel, labelFor, accountNames],
  );

  // Right after a dimension switch the bars are still the old dimension's values, which must
  // not become a filter on the new one.
  const stale = current.isPlaceholderData || previous.isPlaceholderData;
  const select = useCallback(
    (value: string | null) => {
      if (stale || value === null || !isFilterableValue(value)) return;
      dispatch({
        type: "replaceFilters",
        filters: setDimensionFilter(state.filters, dimension, value),
      });
    },
    [dispatch, state.filters, dimension, stale],
  );

  return (
    <ChartCard
      title={title}
      subtitle={`${measure} · by ${dimensionPhrase} · ${formatRangeLabel(queries.range.from, queries.range.to)} against ${comparisonLabel} (${comparedWith})`}
      exportCard="movers"
      {...cardState(current, previous)}
      currency={currency}
      option={option}
      emptyText={loading ? "Loading…" : "No cost changes against that period."}
      height={bars.length}
      aria={{
        kind: "diverging bar",
        subject: `changes in ${measure.toLowerCase()} by ${dimensionLabel.toLowerCase()} against the comparison period`,
      }}
      onItemClick={
        interactive ? ({ dataIndex }) => select(clickedValue(bars, dataIndex)) : undefined
      }
      table={{
        columns,
        rows: movers,
        rowId: (row) => row.name,
        rowLimit: 15,
        onRowClick: interactive ? (row) => select(row.name) : undefined,
        rowTitle: interactive
          ? (row) =>
              isFilterableValue(row.name)
                ? `${labelFor(row.name)}: click to filter`
                : labelFor(row.name)
          : undefined,
      }}
    >
      {interactive ? <p className="hint">Click a bar to filter by that value.</p> : null}
    </ChartCard>
  );
}
