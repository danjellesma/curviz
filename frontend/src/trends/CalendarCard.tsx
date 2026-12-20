/**
 * The calendar heatmap card (plan chunk 5.3): daily cost as week columns by weekday rows.
 *
 * `charts/calendar.ts` lays the days out and builds the option; this file wires it to
 * `<Chart>`. The same days sit behind the Card's "Table" toggle (date, cost), which is also
 * what the CSV exports. A range over a year shows its last 365 days and says so.
 */
import { useMemo, type ReactElement } from "react";

import type { EChartsOption } from "../charts/Chart";
import { buildCalendarModel, buildCalendarOption, type CalendarCell } from "../charts/calendar";
import { seriesColors, sequentialRamp } from "../charts/palette";
import { ChartCard, type CardStateProps } from "../components/ChartCard";
import type { DataTableColumn } from "../components/table";
import { toSeries } from "../data/pivot";
import type { QueryResult } from "../data/source";
import { formatRangeLabel } from "../filters/dateRange";
import { useResolvedTheme } from "../theme";
import type { Span } from "./movers";

const TITLE = "Daily cost calendar";

export interface CalendarCardProps extends CardStateProps {
  data: QueryResult | undefined;
  /** The days to draw: the range, or its last 365 days. */
  span: Span;
  /** The first and last day the export has data for; days outside stay empty. */
  dataMin: string | null | undefined;
  dataMax: string | null | undefined;
  capped: boolean;
  currency: string;
  measure: string;
  subtitle: string;
  emptyText: string;
}

export function CalendarCard({
  data,
  span,
  dataMin,
  dataMax,
  capped,
  currency,
  measure,
  subtitle,
  emptyText,
  error,
  dimmed,
}: CalendarCardProps): ReactElement {
  const theme = useResolvedTheme();

  const model = useMemo(() => {
    if (!data) return null;
    const { periods, series } = toSeries(data);
    const costs = new Map<string, number>();
    periods.forEach((period, index) => {
      costs.set(period, series.reduce((sum, entry) => sum + (entry.values[index] ?? 0), 0));
    });
    // Days outside the export's own dates are not zero-cost days; they are not drawn.
    const from = dataMin && dataMin > span.from ? dataMin : span.from;
    const to = dataMax && dataMax < span.to ? dataMax : span.to;
    return buildCalendarModel({ from, to }, costs);
  }, [data, span, dataMin, dataMax]);

  const option = useMemo<EChartsOption | null>(() => {
    if (!model) return null;
    return buildCalendarOption({
      model,
      colors: seriesColors(),
      ramp: sequentialRamp(),
      currency,
      measure,
    }) as EChartsOption;
    // `theme` repaints the chart when the palette changes.
  }, [model, currency, measure, theme]);

  const columns = useMemo<DataTableColumn<CalendarCell>[]>(
    () => [
      { id: "date", header: "Date", kind: "text", value: (row) => row.date, descFirst: false },
      { id: "cost", header: measure, kind: "money", value: (row) => row.value },
    ],
    [measure],
  );
  const rows = useMemo(() => model?.cells ?? [], [model]);

  return (
    <ChartCard
      title={TITLE}
      subtitle={subtitle}
      exportCard="calendar"
      error={error}
      dimmed={dimmed}
      currency={currency}
      option={option}
      emptyText={data ? emptyText : "Loading…"}
      height="heatmap"
      aria={{
        kind: "heatmap",
        subject: `daily ${measure.toLowerCase()} by week and weekday`,
        range: `${formatRangeLabel(span.from, span.to)}${capped ? " (last 365 days)" : ""}`,
      }}
      table={{
        columns,
        rows,
        rowId: (row) => row.date,
        initialSort: { id: "date", desc: false },
        rowLimit: 31,
      }}
    >
      {capped ? <p className="hint">The range is longer than a year: showing its last 365 days.</p> : null}
    </ChartCard>
  );
}
