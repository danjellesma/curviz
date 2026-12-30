/**
 * Option builders for the Overview tab's charts (plan chunk 3.2, §4.3).
 *
 * Pure: every color, label and number comes in through the input, so the Vitest suite
 * (node, no DOM) can assert the shape without ECharts. The rules they encode:
 *
 * - stacked time series: bars up to 32 px (wider for few months), a 1 px surface border on each segment (the 2 px gap),
 *   a 4 px radius on the top segment only, legend `scroll` from ≥ 2 series, one axis unit;
 * - monthly totals (the Overview header): one bar per month, the selected months in the accent
 *   color, with the services behind each total in the tooltip;
 * - ranked lists: a thin bar on a track per row, the value (and change) in a column on the
 *   right, colors from `colorFor` so they match the entity's slot everywhere else;
 * - diverging bars for movers: `--div-up` for a cost increase, `--div-down` for a decrease.
 *
 * Heights are not set here: the card passes a `height` class to `Chart` (§4.3).
 */
import {
  formatChangePercent,
  formatMoneyCompact,
  formatMoneyCompactSigned,
  formatPeriod,
  makeAxisMoneyFormatter,
} from "../lib/format";
import { isoMonth, type DateRange } from "../lib/dates";
import {
  categoryAxis,
  divergingAxis,
  maxAbsolute,
  moneyScale,
  seriesBarMaxWidth,
  topLegend,
  topSegment,
  valueAxis,
} from "./options";
import { colorFor, themeReader, type ChartColors, type Palette } from "./palette";
import { paramNumber } from "./tooltip";

/** What the monthly totals chart is drawn with, on the navy header or on a plain surface. */
export interface TotalsColors {
  text: string;
  muted: string;
  line: string;
  /** Months of the selected range, and the other ones. */
  selected: string;
  rest: string;
  /** The band behind the hovered month. */
  hover: string;
}

/** The colors of the navy header (`--nav-*`), which are the same family in both themes. */
export function navTotalsColors(): TotalsColors {
  const read = themeReader();
  return {
    text: read("--nav-text"),
    muted: read("--nav-muted"),
    line: read("--nav-line"),
    selected: read("--nav-accent"),
    rest: read("--nav-bar"),
    hover: read("--nav-control"),
  };
}

/** The same chart on the card surface: images and paper, where there is no navy behind it. */
export function surfaceTotalsColors(colors: ChartColors): TotalsColors {
  return {
    text: colors.text,
    muted: colors.muted,
    line: colors.line,
    selected: colors.series[0],
    rest: colors.rest,
    hover: colors.hover,
  };
}

export interface TrendSeries {
  name: string;
  values: number[];
}

export interface MonthlyTrendInput {
  /** ISO first-of-month dates, in axis order. */
  periods: string[];
  /** Stack order: ranked series, "Other" last. */
  series: TrendSeries[];
  /** Dataset-wide service ranking, for stable colors (§4.2). */
  ranking: string[];
  colors: Palette;
  currency?: string;
  /** The selected range; its months are shaded. */
  selected?: DateRange | null;
  /** `markArea` fill. */
  shade?: string;
  /** Optional display-name mapper for the legend; series names and colors stay raw. */
  labelFor?: (name: string) => string;
}

/**
 * The months of `periods` that fall inside `from`..`to`, as the `markArea` pair, or
 * `null` when the range misses the chart's window entirely.
 */
export function markAreaRange(
  periods: readonly string[],
  from: string,
  to: string,
): DateRange | null {
  const low = isoMonth(from);
  const high = isoMonth(to);
  if (!low || !high) return null;

  const inside = periods.filter((period) => {
    const month = period.slice(0, 7);
    return month >= low && month <= high;
  });
  if (inside.length === 0) return null;
  return { from: inside[0], to: inside[inside.length - 1] };
}

/** The stacked monthly bar chart, with the selected range shaded. */
export function buildMonthlyTrendOption(input: MonthlyTrendInput): object {
  const names = input.series.map((entry) => entry.name);
  const totals = input.periods.map((_, index) =>
    input.series.reduce((sum, entry) => sum + (entry.values[index] ?? 0), 0),
  );
  const scale = moneyScale(maxAbsolute(totals), input.currency);
  const shaded =
    input.selected && input.shade
      ? markAreaRange(input.periods, input.selected.from, input.selected.to)
      : null;

  const series = input.series.map((entry, slot) => ({
    name: entry.name,
    type: "bar",
    stack: "spend",
    barMaxWidth: seriesBarMaxWidth(input.periods.length),
    itemStyle: {
      color: colorFor(entry.name, input.ranking, input.colors),
      borderColor: input.colors.surface,
      borderWidth: 1,
    },
    data: input.periods.map((_, index) => ({
      value: entry.values[index] ?? 0,
      itemStyle: {
        borderColor: input.colors.surface,
        borderWidth: 1,
        borderRadius: topSegment(input.series, index) === slot ? [4, 4, 0, 0] : 0,
      },
    })),
    ...(slot === 0 && shaded
      ? {
          // The band is a `markArea` on the first series: ECharts paints the marker group at
          // z 0, under the bar series (z 2) and over the grid's split lines, so the bars and
          // their palette colors are untouched while the lines inside the band only pick up
          // its tint. It carries no hover state (`silent`), and the fill is the dedicated
          // `--shade` tint, not `--hover`, so it cannot be confused with the axis-pointer
          // shadow that follows the pointer across the plot.
          markArea: {
            silent: true,
            itemStyle: { color: input.shade },
            data: [[{ xAxis: shaded.from }, { xAxis: shaded.to }]],
          },
        }
      : {}),
  }));

  return {
    animation: false,
    grid: { left: 8, right: 16, top: names.length >= 2 ? 48 : 12, bottom: 8, containLabel: true },
    legend: {
      ...topLegend(input.colors, names.length >= 2),
      ...(input.labelFor ? { formatter: (name: string) => input.labelFor!(name) } : {}),
    },
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    xAxis: categoryAxis(input.colors, input.periods, {
      formatter: (value: string) => formatPeriod(value, "month"),
    }),
    yAxis: valueAxis(input.colors, scale.format, scale),
    series,
  };
}

/** Bars of the totals chart are wider than a stacked one: there is one per month and no split. */
const TOTALS_BAR_MAX_WIDTH = 56;

export interface MonthlyTotalsInput
  extends Pick<MonthlyTrendInput, "periods" | "series" | "currency" | "selected"> {
  colors: TotalsColors;
}

/** One bar per month, selected months highlighted; each bar carries its services as `parts`. */
export function buildMonthlyTotalsOption(input: MonthlyTotalsInput): object {
  const { periods, colors } = input;
  const totals = periods.map((_, index) =>
    input.series.reduce((sum, entry) => sum + (entry.values[index] ?? 0), 0),
  );
  const scale = moneyScale(maxAbsolute(totals), input.currency);

  const span = input.selected
    ? markAreaRange(periods, input.selected.from, input.selected.to)
    : null;
  const isSelected = (period: string): boolean =>
    span !== null && period >= span.from && period <= span.to;

  return {
    animation: false,
    // The top inset leaves room for a label over a bar that reaches the axis max.
    grid: { left: 0, right: 0, top: 26, bottom: 4, containLabel: true },
    legend: { show: false },
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow", shadowStyle: { color: colors.hover } },
    },
    xAxis: [
      categoryAxis(colors, periods, {
        // ECharts picks its own interval from the raw text, markup included, and would skip
        // months that fit. Labels that do collide are still hidden.
        interval: 0,
        margin: 12,
        formatter: (value: string) => {
          const label = formatPeriod(value, "month");
          return isSelected(value) ? `{on|${label}}` : label;
        },
        rich: { on: { color: colors.text, fontWeight: 600 } },
      }),
      // For the click targets, which would otherwise share the band with the bars.
      { type: "category", data: [...periods], show: false },
    ],
    yAxis: valueAxis(colors, scale.format, scale),
    series: [
      {
        name: "Total",
        type: "bar",
        barMaxWidth: Math.max(TOTALS_BAR_MAX_WIDTH, seriesBarMaxWidth(periods.length)),
        emphasis: { disabled: true },
        // Every month has its total; where the chart is too narrow, ECharts drops the colliding ones.
        labelLayout: { hideOverlap: true },
        label: {
          show: true,
          position: "top",
          color: colors.muted,
          fontSize: 12,
          formatter: (params: unknown) =>
            formatMoneyCompact(paramNumber((params as { value?: unknown })?.value), input.currency),
        },
        data: periods.map((period, index) => ({
          value: totals[index],
          parts: input.series.map((entry) => ({
            name: entry.name,
            value: entry.values[index] ?? 0,
          })),
          itemStyle: {
            color: isSelected(period) ? colors.selected : colors.rest,
            borderRadius: totals[index] < 0 ? [0, 0, 6, 6] : [6, 6, 0, 0],
          },
          ...(isSelected(period)
            ? { label: { color: colors.text, fontSize: 13, fontWeight: 600 } }
            : {}),
        })),
      },
      {
        // The hover band covers the whole month, so all of it takes the click. No parts: the
        // tooltip has nothing to say about it.
        name: "Month",
        type: "bar",
        xAxisIndex: 1,
        barWidth: "100%",
        z: 3,
        itemStyle: { color: "transparent" },
        emphasis: { disabled: true },
        data: periods.map(() => ({ value: scale.max ?? 1, parts: [] })),
      },
    ],
  };
}

export interface RankingBarEntry {
  /** The label the axis and the tooltip show. */
  name: string;
  value: number;
  /** Relative change to print beside the value; `null` reads "new", absent prints nothing. */
  change?: number | null;
  /** The entity the color follows when the label is not the group value (accounts). */
  colorKey?: string;
}

export interface RankingBarInput {
  /** Already in display order, largest first. */
  entries: RankingBarEntry[];
  /** Dataset-wide ranking, so a bar keeps the entity's color. */
  ranking: string[];
  colors: ChartColors;
  currency?: string;
  /** The series name shown as the tooltip's row label, e.g. "Net amortized cost". */
  seriesName: string;
}

/** Room, in px, for the widest of `labels` drawn at 11 px past the end of a bar. */
function endLabelRoom(labels: readonly string[]): number {
  const longest = labels.reduce((max, label) => Math.max(max, label.length), 0);
  return longest === 0 ? 0 : Math.ceil(longest * 6.5) + 8;
}

/** A narrow card's plot width: what the gap between a bar and its axis end is worth at least. */
const NARROW_PLOT_PX = 120;

/** Thickness of a list bar, and the widths of the value and change columns right of it. */
const LIST_BAR_PX = 10;
const VALUE_COLUMN_PX = 70;
const CHANGE_COLUMN_PX = 58;

/** Names are cut (the table has them in full) before they squeeze the bars out of the chart. */
const NAME_MAX_PX = { narrowChart: 440, narrow: 120, wide: 260 };

/** The ranked list: name, thin bar on a track, then the value and optional change columns. */
export function buildRankingBarOption(input: RankingBarInput): object {
  const { entries, colors } = input;
  const maxAbs = maxAbsolute(entries.map((entry) => entry.value));
  const hasChange = entries.some((entry) => entry.change !== undefined);
  const names = entries.map((entry) => entry.name);
  const end = maxAbs > 0 ? maxAbs : 1;

  const rowLabel = (index: number): string => {
    const entry = entries[index];
    if (!entry) return "";
    const value = `{value|${formatMoneyCompact(entry.value, input.currency)}}`;
    if (!hasChange) return value;
    if (entry.change === undefined) return `${value}{flat|}`;
    const tone = entry.change === null || entry.change > 0 ? "up" : entry.change < 0 ? "down" : "flat";
    return `${value}{${tone}|${formatChangePercent(entry.change)}}`;
  };
  const nameWidth = (width: number): object => ({
    yAxis: [{ axisLabel: { width, overflow: "truncate" } }],
  });
  const changeText = { width: CHANGE_COLUMN_PX, align: "right", fontSize: 12, fontWeight: 500 };

  return {
    animation: false,
    grid: {
      left: 0,
      right: VALUE_COLUMN_PX + (hasChange ? CHANGE_COLUMN_PX : 0) + 2,
      top: 0,
      bottom: 0,
      containLabel: true,
    },
    tooltip: { trigger: "item" },
    media: [
      { query: { maxWidth: NAME_MAX_PX.narrowChart }, option: nameWidth(NAME_MAX_PX.narrow) },
      { option: nameWidth(NAME_MAX_PX.wide) },
    ],
    // Every row prints its value, so the value axis has nothing left to say.
    xAxis: {
      type: "value",
      show: false,
      scale: false,
      max: end,
    },
    yAxis: [
      {
        type: "category",
        inverse: true,
        data: names,
        axisTick: { show: false },
        axisLine: { show: false },
        axisLabel: { hideOverlap: true, margin: 14, fontSize: 13, color: colors.text },
      },
      // The row targets have their own axis: on a shared one ECharts lines bars of different
      // widths up at an edge instead of centering both.
      { type: "category", inverse: true, data: names, show: false },
    ],
    series: [
      {
        name: input.seriesName,
        type: "bar",
        silent: true,
        barWidth: LIST_BAR_PX,
        barMinHeight: 3,
        showBackground: true,
        backgroundStyle: { color: colors.track, borderRadius: LIST_BAR_PX / 2 },
        data: entries.map((entry) => ({
          value: entry.value,
          itemStyle: {
            color: colorFor(entry.colorKey ?? entry.name, input.ranking, colors),
            borderRadius: LIST_BAR_PX / 2,
          },
        })),
      },
      {
        // The whole row is the hover and click target: a 10 px bar is too thin to aim at, and
        // the smallest ones are only dots. It also carries the columns, so they line up.
        name: input.seriesName,
        type: "bar",
        yAxisIndex: 1,
        barWidth: "86%",
        z: 3,
        itemStyle: { color: "transparent", borderRadius: 6 },
        emphasis: { itemStyle: { color: colors.hover } },
        data: entries.map((entry) => ({ value: end, amount: entry.value })),
        label: {
          show: true,
          position: "right",
          distance: 0,
          color: colors.text,
          formatter: (params: unknown) => rowLabel((params as { dataIndex: number }).dataIndex),
          rich: {
            value: { width: VALUE_COLUMN_PX, align: "right", fontSize: 13, color: colors.text },
            up: { ...changeText, color: colors.deltaUp },
            down: { ...changeText, color: colors.deltaDown },
            flat: { ...changeText, color: colors.muted },
          },
        },
      },
    ],
  };
}

export interface MoverBar {
  name: string;
  change: number;
}

export interface MoversBarInput {
  /** Increases first, then decreases: the top-to-bottom chart order. */
  moves: MoverBar[];
  colors: Palette;
  upColor: string;
  downColor: string;
  currency?: string;
}

/** The diverging movers bar: red-orange for an increase, blue for a decrease. */
export function buildMoversBarOption(input: MoversBarInput): object {
  const changes = input.moves.map((move) => move.change);
  const axis = divergingAxis(changes);
  const axisMoney = makeAxisMoneyFormatter(maxAbsolute(changes), {
    interval: axis?.interval,
    currency: input.currency,
  });
  const xAxis = valueAxis(input.colors, axisMoney, axis ?? {});

  // Labels sit past the end of a bar. What the axis end does not already leave free is added
  // outside the plot: right of it for increases, between it and the names for decreases.
  const span = axis ? axis.max - axis.min : 1;
  const room = (side: number[], free: number): number =>
    endLabelRoom(side.map((change) => formatMoneyCompactSigned(change, input.currency))) -
    Math.floor((free / span) * NARROW_PLOT_PX);
  const rises = changes.filter((change) => change > 0);
  const falls = changes.filter((change) => change < 0);
  const right = Math.max(24, room(rises, (axis?.max ?? 0) - Math.max(0, ...rises)));
  const nameGap = Math.max(8, room(falls, Math.min(0, ...falls) - (axis?.min ?? 0)));

  return {
    animation: false,
    grid: { left: 8, right, top: 8, bottom: 8, containLabel: true },
    tooltip: { trigger: "item" },
    xAxis: { ...xAxis, axisLabel: { ...xAxis.axisLabel, hideOverlap: true } },
    yAxis: {
      ...categoryAxis(
        input.colors,
        input.moves.map((move) => move.name),
        { margin: nameGap },
      ),
      inverse: true,
    },
    series: [
      {
        name: "Change",
        type: "bar",
        barMaxWidth: 32,
        data: input.moves.map((move) => ({
          value: move.change,
          // Read by the shared tooltip: a signed value and the diverging key color.
          delta: true,
          itemStyle: {
            color: move.change < 0 ? input.downColor : input.upColor,
            borderRadius: move.change < 0 ? [4, 0, 0, 4] : [0, 4, 4, 0],
          },
          label: { position: move.change < 0 ? "left" : "right" },
        })),
        label: {
          show: true,
          color: input.colors.text,
          fontSize: 11,
          formatter: (params: unknown) =>
            formatMoneyCompactSigned(paramNumber((params as { value?: unknown })?.value), input.currency),
        },
        markLine: {
          silent: true,
          symbol: "none",
          lineStyle: { color: input.colors.line, width: 1, type: "solid" },
          label: { show: false },
          data: [{ xAxis: 0 }],
        },
      },
    ],
  };
}
