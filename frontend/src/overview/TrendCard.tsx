/**
 * The monthly trend card (plan chunk 3.2, §4.3): stacked bars by service over the last 12
 * months of the export, with the months of the selected range shaded.
 *
 * The range picker never changes this chart's window; it only moves the shade. Stack order
 * and colors come from the server's dataset ranking (`toSeries` → `colorFor`), so adding a
 * filter does not repaint the remaining series.
 */
import { useCallback, useMemo, type ReactElement } from "react";

import type { ChartClick, ChartTooltipContext, EChartsOption } from "../charts/Chart";
import { buildMonthlyTrendOption, overviewColors } from "../charts/overview";
import { ChartCard } from "../components/ChartCard";
import type { DataTableColumn } from "../components/table";
import { cardState, useSpecQuery } from "../data/hooks";
import { toSeries, pivotToCsvTable } from "../data/pivot";
import type { Meta } from "../data/source";
import { clickedRange, formatRangeLabel } from "../filters/dateRange";
import { monthSpan, monthsOverlap } from "../lib/dates";
import { formatPeriod } from "../lib/format";
import { measureLabel } from "../lib/measure";
import { useViewState } from "../state/context";
import { useResolvedTheme } from "../theme";
import { serviceLabel, serviceTitle } from "./labels";
import { buildOverviewQueries, TREND_SERIES } from "./specs";

/**
 * One table row per series, one column per month: the same pivot the Explorer's table
 * (chunk 3.4) uses. Months as numeric columns keep sorting honest, where a formatted
 * "Sep 2026" label sorts alphabetically.
 */
interface TrendRow {
  name: string;
  /** Cost per period (ISO month start) for this series. */
  values: Record<string, number>;
  total: number;
}

export interface TrendCardProps {
  meta: Meta;
  title?: string;
  /** Clicks change the page's view. Off by default: report blocks render this card too. */
  interactive?: boolean;
}

export function TrendCard({
  meta,
  title = "Monthly trend",
  interactive = false,
}: TrendCardProps): ReactElement {
  const { state, dispatch } = useViewState();
  const queries = useMemo(() => buildOverviewQueries(state, meta), [state, meta]);
  const query = useSpecQuery(queries.trend);
  const { data } = query;
  const { currency } = meta;
  const selected = queries.range;
  const measure = measureLabel(state.measure);
  const shadeNote = monthsOverlap(selected, queries.trendRange)
    ? ` · shaded: ${formatRangeLabel(selected.from, selected.to)}`
    : "";

  const theme = useResolvedTheme();
  const { periods, series } = useMemo(
    () => (data ? toSeries(data) : { periods: [], series: [] }),
    [data],
  );
  const ranking = data?.ranking ?? [];

  // The card's CSV is the pivot behind the chart: periods as rows, series as columns
  // (§4.6), which is not the orientation of the table behind the toggle.
  const exportTable = useMemo(
    () => pivotToCsvTable({ periods, series }, { currency }),
    [periods, series, currency],
  );

  const option = useMemo<EChartsOption | null>(() => {
    if (periods.length === 0) return null;
    const colors = overviewColors();
    return buildMonthlyTrendOption({
      periods,
      series,
      ranking,
      colors,
      currency,
      selected,
      shade: colors.shade,
      labelFor: serviceLabel,
    }) as EChartsOption;
    // `theme` repaints the chart when the palette changes.
  }, [periods, series, ranking, currency, selected, theme]);

  const tooltip = useMemo<ChartTooltipContext>(
    () => ({
      granularity: "month",
      ranking,
      total: true,
      shares: true,
      spansMultipleYears: false,
      labelFor: serviceLabel,
    }),
    [ranking],
  );

  const columns = useMemo<DataTableColumn<TrendRow>[]>(() => {
    const byMonth: DataTableColumn<TrendRow>[] = periods.map((period) => ({
      id: `period:${period}`,
      header: formatPeriod(period, "month"),
      kind: "money",
      value: (row) => row.values[period] ?? 0,
    }));
    return [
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
      ...byMonth,
      { id: "total", header: "Total", kind: "money", value: (row) => row.total },
    ];
  }, [periods]);

  const rows = useMemo<TrendRow[]>(
    () =>
      series.map((entry) => {
        const values: Record<string, number> = {};
        let total = 0;
        periods.forEach((period, index) => {
          const value = entry.values[index] ?? 0;
          values[period] = value;
          total += value;
        });
        return { name: entry.name, values, total };
      }),
    [periods, series],
  );

  const selectMonth = useCallback(
    ({ dataIndex }: ChartClick) => {
      const period = dataIndex === undefined ? undefined : periods[dataIndex];
      if (period === undefined) return;
      const range = clickedRange(monthSpan(period), selected, meta.date_min, meta.date_max);
      if (range) dispatch({ type: "setRange", range });
    },
    [periods, selected, meta, dispatch],
  );

  return (
    <ChartCard
      title={title}
      subtitle={`${measure} · last 12 months of data · top ${TREND_SERIES} services + Other${shadeNote}`}
      {...cardState(query)}
      currency={currency}
      option={option}
      emptyText="No monthly spend to chart for this selection."
      height="series"
      tooltip={tooltip}
      onItemClick={interactive ? selectMonth : undefined}
      aria={{
        kind: "stacked bar",
        subject: `${measure.toLowerCase()} by service, stacked, last 12 months`,
        range:
          periods.length > 0
            ? `${formatPeriod(periods[0], "month")} – ${formatPeriod(periods[periods.length - 1], "month")}`
            : null,
      }}
      table={{
        columns,
        rows,
        rowId: (row) => row.name,
        initialSort: { id: "total", desc: true },
        ariaLabel: `${title} by service`,
      }}
      exportTable={exportTable}
    >
      {interactive ? <p className="hint">Click a month to show only that month.</p> : null}
    </ChartCard>
  );
}
