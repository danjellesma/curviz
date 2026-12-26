/**
 * The Explorer's chart card (plan chunk 3.3, §4.3, §4.4): one time series of the current
 * selection, with the same numbers behind the Card's "Table" toggle.
 *
 * The card is thin: `data/pivot.ts` reshapes the result, `charts/timeSeries.ts` builds the
 * option and the tooltip context, and this file wires them to `<Chart>` and `DataTable`.
 * Two details are worth stating:
 *
 * - Colors need a ranking. A grouped query carries the server's dataset ranking; an
 *   ungrouped one has no ranking at all and `toSeries` names its single series `Total`,
 *   so the fallback ranking is the series' own names — the total wears slot 1 instead of
 *   falling through to gray.
 * - A click is a filter only where it means something: a bar or line of a grouped chart
 *   filters by its group value, while an ungrouped chart and the folded "Other" series
 *   are ignored.
 */
import { useCallback, useMemo, useState, type ReactElement } from "react";

import type { ChartTooltipContext, EChartsOption } from "../charts/Chart";
import { seriesColors } from "../charts/palette";
import {
  buildTimeSeriesOption,
  tooltipContextFor,
  type TimeSeriesInput,
} from "../charts/timeSeries";
import { ChartCard, type CardStateProps } from "../components/ChartCard";
import type { DataTableColumn } from "../components/table";
import { OTHER, pivotToCsvTable, toPivotRows, toSeries, type PivotRow } from "../data/pivot";
import type { QueryResult } from "../data/source";
import { formatPeriod } from "../lib/format";
import { dimensionValueLabel, dimensionValueTitle } from "../overview/labels";
import type { ChartKind } from "../state/url";
import { useResolvedTheme } from "../theme";
import { groupColumnLabel } from "./controls";
import { capPeriods } from "./pivotTable";

const TITLE = "Cost over time";

export interface TimeSeriesCardProps extends CardStateProps {
  data: QueryResult | undefined;
  /** The first group key, or `null` for the ungrouped total. */
  groupKey: string | null;
  chartKind: ChartKind;
  /** The effective bucket, never `auto`. */
  granularity: "day" | "week" | "month";
  /** True when inside zoom is on (long daily ranges). */
  dataZoom: boolean;
  currency: string;
  /** Measure label, for the chart's accessible name. */
  measure: string;
  subtitle: string;
  /** Card heading; defaults to "Cost over time". */
  title?: string;
  /** Receives the raw group value behind the clicked series or row; without it nothing is clickable. */
  onSelect?: (value: string) => void;
}

export function TimeSeriesCard({
  data,
  groupKey,
  chartKind,
  granularity,
  dataZoom,
  currency,
  measure,
  subtitle,
  title = TITLE,
  error,
  dimmed,
  onSelect,
}: TimeSeriesCardProps): ReactElement {
  // An ungrouped chart has no value to filter by.
  const clickable = onSelect !== undefined && groupKey !== null;
  const theme = useResolvedTheme();
  const { periods, series } = useMemo(
    () => (data ? toSeries(data) : { periods: [], series: [] }),
    [data],
  );

  // An ungrouped result has no ranking; its one series must still wear slot 1.
  const ranking = useMemo(
    () => (data && data.ranking.length > 0 ? [...data.ranking] : series.map((entry) => entry.name)),
    [data, series],
  );

  const labelFor = useMemo(
    () => (value: string) => dimensionValueLabel(groupKey, value),
    [groupKey],
  );
  const titleFor = useMemo(
    () => (value: string) => dimensionValueTitle(groupKey, value),
    [groupKey],
  );

  // What the legend switched off, for the totals above the bars. New data starts with all on.
  const [legend, setLegend] = useState<{ data: QueryResult | undefined; hidden: string[] }>();
  const hidden = legend && legend.data === data ? legend.hidden : undefined;
  const changeLegend = useCallback((names: string[]) => setLegend({ data, hidden: names }), [data]);

  const input = useMemo<TimeSeriesInput>(
    () => ({
      periods,
      series,
      ranking,
      colors: seriesColors(),
      currency,
      granularity,
      kind: chartKind,
      dataZoom,
      labelFor,
      hidden,
    }),
    // `theme` is a dependency so a light/dark switch repaints with the new palette.
    [periods, series, ranking, currency, granularity, chartKind, dataZoom, labelFor, hidden, theme],
  );

  const option = useMemo<EChartsOption | null>(
    () =>
      periods.length === 0 ? null : (buildTimeSeriesOption(input) as EChartsOption),
    [periods.length, input],
  );
  const tooltip = useMemo<ChartTooltipContext>(() => tooltipContextFor(input), [input]);

  // The card's CSV is the chart's own data: periods as rows, series as columns (§4.6).
  const exportTable = useMemo(
    () => pivotToCsvTable({ periods, series }, { currency }),
    [periods, series, currency],
  );

  const pivot = useMemo(
    () => (data ? toPivotRows(data) : { rows: [], periods: [] }),
    [data],
  );
  // The toggle shows the chart's own numbers, so it caps the same 24 period columns the
  // pivot table below does; row totals and the Total column still cover the full range.
  const capped = useMemo(() => capPeriods(pivot.periods), [pivot.periods]);

  const columns = useMemo<DataTableColumn<PivotRow>[]>(() => {
    const byPeriod: DataTableColumn<PivotRow>[] = capped.periods.map((period) => ({
      id: `period:${period}`,
      header: formatPeriod(period, granularity, {
        spansMultipleYears: tooltip.spansMultipleYears,
      }),
      kind: "money",
      value: (row) => row.values[period] ?? 0,
    }));

    return [
      {
        id: "name",
        header: groupColumnLabel(groupKey),
        kind: "text",
        value: (row) => row.key[0] ?? "Total",
        descFirst: false,
        cell: (row) => {
          const raw = row.key[0] ?? "Total";
          return <span title={titleFor(raw)}>{labelFor(raw)}</span>;
        },
      },
      ...byPeriod,
      { id: "total", header: "Total", kind: "money", value: (row) => row.total },
    ];
  }, [capped.periods, granularity, tooltip.spansMultipleYears, groupKey, labelFor, titleFor]);

  const select = (name: string | undefined): void => {
    if (name && name !== OTHER) onSelect?.(name);
  };

  return (
    <ChartCard
      title={title}
      subtitle={subtitle}
      error={error}
      dimmed={dimmed}
      currency={currency}
      option={option}
      emptyText="No spend to chart for this selection."
      height="series"
      tooltip={tooltip}
      aria={{
        kind: chartKind === "bar" ? "stacked bar" : chartKind,
        subject: `${measure} over time${groupKey ? ` by ${groupKey}` : ""}, ${granularity} buckets`,
      }}
      onLegendChange={changeLegend}
      onItemClick={clickable ? ({ seriesName }) => select(seriesName) : undefined}
      table={{
        columns,
        rows: pivot.rows,
        rowId: (row) => JSON.stringify(row.key),
        initialSort: { id: "total", desc: true },
        onRowClick: clickable ? (row) => select(row.key[0]) : undefined,
        rowTitle: clickable ? () => "Click to filter by this value" : undefined,
        placeholderNames: [OTHER],
        ariaLabel: `${title} table`,
      }}
      tableNote={
        capped.hidden > 0 ? (
          <p className="hint">
            Showing the latest {capped.periods.length} of {pivot.periods.length} periods. Total
            covers the full range.
          </p>
        ) : null
      }
      exportTable={exportTable}
    >
      {dataZoom ? (
        <p className="hint">Scroll or drag in the chart to zoom the time axis.</p>
      ) : null}
    </ChartCard>
  );
}
