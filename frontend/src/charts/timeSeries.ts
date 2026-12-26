/**
 * The Explorer's time-series option builder (plan chunk 3.3, §4.3, §4.4).
 *
 * Pure, mirrors `charts/overview.ts`: every color, label and number comes in through the
 * input, so the node Vitest suite can assert the shape without ECharts. One builder covers
 * the chunk's three forms, and it encodes the same rules as the Overview trend plus the
 * Explorer's own:
 *
 * - stacked bar (default), line and stacked area; "Other" is always the last series;
 * - bars up to 32 px (wider for few periods, `seriesBarMaxWidth`), a 1 px surface border per segment (the 2 px gap) and a 4 px radius on the
 *   top non-zero segment of each period — decorations that switch off when the bars get
 *   too narrow to survive them (`decorateBars`, §4.3);
 * - each stacked bar has its total above it while there are at most `MAX_LABELLED_BARS`;
 * - lines are 2 px with symbols only where a series has fewer than three non-zero points,
 *   so a sparse series stays visible while a dense one does not turn into a bead string;
 * - one unit for the value axis, fitted to the **stacked total** for the stacked forms and
 *   to the largest single line for a line chart, because a line is not stacked (§4.3);
 * - the tooltip sums stacked charts and shows shares only there (§4.4), and inside
 *   `dataZoom` is added only when the caller asks for it (long daily ranges).
 *
 * Heights are not set here: the card passes a `height` class to `Chart` (§4.3).
 */
import { spansYears } from "../lib/dates";
import { OTHER } from "../data/pivot";
import { formatMoneyCompact, formatPeriod, makeAxisMoneyFormatter } from "../lib/format";
import { axisInterval, axisMax, decorateBars, seriesBarMaxWidth } from "./options";
import { colorFor, type Palette } from "./palette";

export type TimeSeriesKind = "bar" | "line" | "area";

export interface TimeSeriesSeries {
  name: string;
  /** One value per period, in `periods` order; zero where the group had no rows. */
  values: number[];
}

export interface TimeSeriesInput {
  /** ISO dates, axis order. */
  periods: string[];
  series: TimeSeriesSeries[];
  /** Dataset ranking; colors follow the entity, never its rank here (§4.2). */
  ranking: string[];
  colors: Palette;
  currency?: string;
  granularity: "day" | "week" | "month";
  kind: TimeSeriesKind;
  /** Plot width in px, for the bar-decoration rule. */
  width?: number;
  dataZoom?: boolean;
  /** Optional display-name mapper for the legend; series names and colors stay raw. */
  labelFor?: (name: string) => string;
  /** Series switched off in the legend; the totals above the bars leave them out. */
  hidden?: readonly string[];
}

/** Up to this many bars get their total: 13 months, or the weeks of a quarter. */
export const MAX_LABELLED_BARS = 14;

/** The tooltip settings `tooltipContextFor` hands to `<Chart>`. */
export interface TimeSeriesTooltip {
  granularity: "day" | "week" | "month";
  ranking: string[];
  spansMultipleYears: boolean;
  total: boolean;
  shares: boolean;
  labelFor?: (name: string) => string;
}

/** A stable copy of `series` with "Other" moved last and nothing else reordered. */
export function orderSeries(series: readonly TimeSeriesSeries[]): TimeSeriesSeries[] {
  const copies = series.map((entry) => ({ name: entry.name, values: [...entry.values] }));
  return [
    ...copies.filter((entry) => entry.name !== OTHER),
    ...copies.filter((entry) => entry.name === OTHER),
  ];
}

/** One summed total per period across every series; stacked charts fit their axis to these. */
export function stackedTotals(series: readonly TimeSeriesSeries[]): number[] {
  const length = series.reduce((max, entry) => Math.max(max, entry.values.length), 0);
  const totals = Array.from({ length }, () => 0);
  for (const entry of series) {
    entry.values.forEach((value, index) => {
      if (index < length) totals[index] += Number.isFinite(value) ? value : 0;
    });
  }
  return totals;
}

/** The largest absolute stacked total, 0 for an empty chart. */
export function maxStackedTotal(series: readonly TimeSeriesSeries[]): number {
  return stackedTotals(series).reduce((max, total) => Math.max(max, Math.abs(total)), 0);
}

/** The largest absolute single value across every series, 0 for an empty chart. */
export function maxSeriesValue(series: readonly TimeSeriesSeries[]): number {
  let max = 0;
  for (const entry of series) {
    for (const value of entry.values) {
      if (Number.isFinite(value)) max = Math.max(max, Math.abs(value));
    }
  }
  return max;
}

/**
 * True when a series has fewer than three non-zero points (§4.3): a zero-filled pivot cell
 * is a gap, not a point, so a monthly series with one month of spend still gets symbols.
 */
export function symbolVisible(values: readonly number[]): boolean {
  let points = 0;
  for (const value of values) {
    if (value !== 0) points += 1;
  }
  return points < 3;
}

function isStacked(kind: TimeSeriesKind): boolean {
  return kind === "bar" || kind === "area";
}

/** Index of a period's top non-zero segment: the one that wears the radius, or -1. */
function topSegment(series: readonly TimeSeriesSeries[], index: number): number {
  for (let slot = series.length - 1; slot >= 0; slot -= 1) {
    if ((series[slot]?.values[index] ?? 0) !== 0) return slot;
  }
  return -1;
}

/**
 * The segment that carries a period's total: the top one above zero, or the lowest one when
 * the whole bar is below it. -1 for an empty bar.
 */
function labelSegment(series: readonly TimeSeriesSeries[], index: number): number {
  const signs = series.map((entry) => Math.sign(entry.values[index] ?? 0));
  const top = signs.lastIndexOf(1);
  return top >= 0 ? top : signs.lastIndexOf(-1);
}

/** The ECharts option for one time series; see the module comment for the rules. */
export function buildTimeSeriesOption(input: TimeSeriesInput): object {
  const ordered = orderSeries(input.series);
  const names = ordered.map((entry) => entry.name);
  const multiYear = spansYears(input.periods);
  const stacked = isStacked(input.kind);
  // A line is not stacked, so its axis must fit the largest line, not their sum (§4.3).
  const maxAbs = stacked ? maxStackedTotal(ordered) : maxSeriesValue(ordered);
  const interval = axisInterval(maxAbs);
  const max = axisMax(maxAbs, interval);
  const axisMoney = makeAxisMoneyFormatter(maxAbs, { interval, currency: input.currency });
  const legend = names.length >= 2;
  const decorated = decorateBars(input.periods.length, input.width);
  const hidden = new Set(input.hidden ?? []);
  // A series switched off keeps its slot, but takes no part in what sits on top of a bar.
  const visible = ordered.map((entry) =>
    hidden.has(entry.name) ? { name: entry.name, values: [] } : entry,
  );
  const tops = input.periods.map((_, index) => topSegment(visible, index));
  const labelled = input.kind === "bar" && input.periods.length <= MAX_LABELLED_BARS;
  const totals = stackedTotals(visible);
  const labelSlots = input.periods.map((_, index) => (labelled ? labelSegment(visible, index) : -1));

  const series = ordered.map((entry, slot) => {
    const color = colorFor(entry.name, input.ranking, input.colors);
    if (input.kind === "bar") {
      return {
        name: entry.name,
        type: "bar",
        stack: "spend",
        barMaxWidth: seriesBarMaxWidth(input.periods.length),
        labelLayout: { hideOverlap: true },
        itemStyle: {
          color,
          borderColor: input.colors.surface,
          borderWidth: decorated ? 1 : 0,
        },
        data: entry.values.map((value, index) => ({
          value,
          itemStyle: {
            borderColor: input.colors.surface,
            borderWidth: decorated ? 1 : 0,
            borderRadius: decorated && tops[index] === slot ? [4, 4, 0, 0] : 0,
          },
          ...(labelSlots[index] === slot
            ? {
                label: {
                  show: true,
                  position: value < 0 ? "bottom" : "top",
                  color: input.colors.text,
                  fontSize: 12,
                  fontWeight: 600,
                  formatter: () => formatMoneyCompact(totals[index] ?? 0, input.currency),
                },
              }
            : {}),
        })),
      };
    }

    return {
      name: entry.name,
      type: "line",
      lineStyle: { width: 2, color },
      itemStyle: { color },
      symbol: "circle",
      symbolSize: 6,
      showSymbol: symbolVisible(entry.values),
      ...(input.kind === "area" ? { stack: "spend", areaStyle: {} } : {}),
      data: [...entry.values],
    };
  });

  return {
    animation: false,
    grid: { left: 8, right: 16, top: legend ? 48 : labelled ? 26 : 12, bottom: 8, containLabel: true },
    legend: {
      show: legend,
      top: 0,
      type: "scroll",
      textStyle: { color: input.colors.text },
      ...(hidden.size > 0
        ? { selected: Object.fromEntries([...hidden].map((name) => [name, false])) }
        : {}),
      ...(input.labelFor ? { formatter: (name: string) => input.labelFor!(name) } : {}),
    },
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    xAxis: {
      type: "category",
      data: [...input.periods],
      boundaryGap: input.kind === "bar",
      axisTick: { show: false },
      axisLine: { lineStyle: { color: input.colors.line } },
      axisLabel: {
        hideOverlap: true,
        rotate: 0,
        color: input.colors.muted,
        formatter: (value: string) =>
          formatPeriod(value, input.granularity, { spansMultipleYears: multiYear }),
      },
    },
    yAxis: {
      type: "value",
      // Baseline at 0 always included (§4.3).
      scale: false,
      ...(interval > 0 ? { interval } : {}),
      ...(max !== undefined ? { max } : {}),
      axisLine: { lineStyle: { color: input.colors.line } },
      axisLabel: { formatter: axisMoney, color: input.colors.muted },
      splitLine: { lineStyle: { color: input.colors.line } },
    },
    series,
    ...(input.dataZoom ? { dataZoom: [{ type: "inside" }] } : {}),
  };
}

/**
 * The tooltip settings for `<Chart>` (§4.4): a Total row and shares only where the chart
 * is genuinely stacked with at least two series; a line chart reads each value as it is.
 */
export function tooltipContextFor(input: TimeSeriesInput): TimeSeriesTooltip {
  const stacked = isStacked(input.kind) && input.series.length >= 2;
  return {
    granularity: input.granularity,
    ranking: [...input.ranking],
    spansMultipleYears: spansYears(input.periods),
    total: stacked,
    shares: stacked,
    ...(input.labelFor ? { labelFor: input.labelFor } : {}),
  };
}
