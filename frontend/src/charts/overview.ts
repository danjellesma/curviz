/**
 * Option builders for the Overview tab's charts (plan chunk 3.2, §4.3).
 *
 * Pure: every color, label and number comes in through the input, so the Vitest suite
 * (node, no DOM) can assert the shape without ECharts. The rules they encode:
 *
 * - stacked time series: 32 px bars, a 1 px surface border on each segment (the 2 px gap),
 *   a 4 px radius on the top segment only, legend `scroll` from ≥ 2 series, one axis unit;
 * - ranked horizontal bars: one compact value label at the end of each bar, item tooltip,
 *   colors from `colorFor` so they match the entity's slot in the trend chart;
 * - diverging bars for movers: `--div-up` for a cost increase, `--div-down` for a decrease.
 *
 * Heights are not set here: the card passes a `height` class to `Chart` (§4.3).
 */
import { formatMoneyCompact, formatPeriod, makeAxisMoneyFormatter } from "../lib/format";
import { axisInterval, axisMax } from "./options";
import { colorFor, seriesColors, type Palette } from "./palette";

/** The series palette plus the diverging colors and the shade behind a selected range. */
export interface OverviewColors extends Palette {
  up: string;
  down: string;
  shade: string;
}

const FALLBACK_UP = "#f18a59";
const FALLBACK_DOWN = "#257de0";
const FALLBACK_SHADE = "rgba(37, 125, 224, 0.10)";

/**
 * The page palette for the Overview charts. Series colors come from `palette.ts`; the
 * diverging and shade colors are CSS variables too (§4.2), read here because `palette.ts`
 * predates them and the two must stay in one place for a theme switch to repaint.
 */
export function overviewColors(): OverviewColors {
  const colors = seriesColors();
  if (typeof document === "undefined") {
    return { ...colors, up: FALLBACK_UP, down: FALLBACK_DOWN, shade: FALLBACK_SHADE };
  }
  const style = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string): string =>
    style.getPropertyValue(name).trim() || fallback;
  return {
    ...colors,
    up: read("--div-up", FALLBACK_UP),
    down: read("--div-down", FALLBACK_DOWN),
    shade: read("--shade", FALLBACK_SHADE),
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
  selected?: { from: string; to: string } | null;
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
): { from: string; to: string } | null {
  const low = from.slice(0, 7);
  const high = to.slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(low) || !/^\d{4}-\d{2}$/.test(high)) return null;

  const inside = periods.filter((period) => {
    const month = period.slice(0, 7);
    return month >= low && month <= high;
  });
  if (inside.length === 0) return null;
  return { from: inside[0], to: inside[inside.length - 1] };
}

/** Index of the top non-zero segment of one period: the one that wears the radius. */
function topSegment(names: string[], series: TrendSeries[], index: number): number {
  for (let slot = names.length - 1; slot >= 0; slot -= 1) {
    if ((series[slot]?.values[index] ?? 0) !== 0) return slot;
  }
  return -1;
}

/** The stacked monthly bar chart, with the selected range shaded. */
export function buildMonthlyTrendOption(input: MonthlyTrendInput): object {
  const names = input.series.map((entry) => entry.name);
  const totals = input.periods.map((_, index) =>
    input.series.reduce((sum, entry) => sum + (entry.values[index] ?? 0), 0),
  );
  const maxAbs = totals.reduce((max, total) => Math.max(max, Math.abs(total)), 0);
  const interval = axisInterval(maxAbs);
  const max = axisMax(maxAbs, interval);
  const axisMoney = makeAxisMoneyFormatter(maxAbs, { interval, currency: input.currency });
  const shaded =
    input.selected && input.shade
      ? markAreaRange(input.periods, input.selected.from, input.selected.to)
      : null;

  const series = input.series.map((entry, slot) => ({
    name: entry.name,
    type: "bar",
    stack: "spend",
    barMaxWidth: 32,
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
        borderRadius: topSegment(names, input.series, index) === slot ? [4, 4, 0, 0] : 0,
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
      show: names.length >= 2,
      top: 0,
      type: "scroll",
      textStyle: { color: input.colors.text },
      ...(input.labelFor ? { formatter: (name: string) => input.labelFor!(name) } : {}),
    },
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    xAxis: {
      type: "category",
      data: [...input.periods],
      axisTick: { show: false },
      axisLine: { lineStyle: { color: input.colors.line } },
      axisLabel: {
        hideOverlap: true,
        rotate: 0,
        color: input.colors.muted,
        formatter: (value: string) => formatPeriod(value, "month"),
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
  };
}

export interface RankingBarEntry {
  /** The label the axis and the tooltip show. */
  name: string;
  value: number;
  /** The entity the color follows when the label is not the group value (accounts). */
  colorKey?: string;
}

export interface RankingBarInput {
  /** Already in display order, largest first. */
  entries: RankingBarEntry[];
  /** Dataset-wide ranking, so a bar keeps the entity's color. */
  ranking: string[];
  colors: Palette;
  currency?: string;
  /** The series name shown as the tooltip's row label, e.g. "Net amortized cost". */
  seriesName: string;
}

/** A numeric value from an ECharts label param (plain number or data item). */
function numericValue(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (Array.isArray(value)) return numericValue(value[value.length - 1]);
  if (value && typeof value === "object" && "value" in value) {
    return numericValue((value as { value: unknown }).value);
  }
  return 0;
}

/** "+$1.2K" for an increase, "−$340" for a decrease, "$0" for no change (§4.1). */
export function signedCompactMoney(value: number, currency?: string): string {
  const text = formatMoneyCompact(Math.abs(value), currency);
  if (value > 0) return `+${text}`;
  if (value < 0) return `\u2212${text}`;
  return text;
}

/** The horizontal ranking bar: one compact value label at the end of each bar. */
export function buildRankingBarOption(input: RankingBarInput): object {
  const maxAbs = input.entries.reduce((max, entry) => Math.max(max, Math.abs(entry.value)), 0);
  const interval = axisInterval(maxAbs);
  const max = axisMax(maxAbs, interval);
  const axisMoney = makeAxisMoneyFormatter(maxAbs, { interval, currency: input.currency });

  return {
    animation: false,
    // The right inset leaves room for the value label, which is drawn outside the bar and
    // would otherwise run past the card on a bar that reaches the axis max (§4.3).
    grid: { left: 8, right: 56, top: 8, bottom: 8, containLabel: true },
    tooltip: { trigger: "item" },
    xAxis: {
      type: "value",
      scale: false,
      ...(interval > 0 ? { interval } : {}),
      ...(max !== undefined ? { max } : {}),
      axisLine: { lineStyle: { color: input.colors.line } },
      axisLabel: { formatter: axisMoney, color: input.colors.muted },
      splitLine: { lineStyle: { color: input.colors.line } },
    },
    yAxis: {
      type: "category",
      inverse: true,
      data: input.entries.map((entry) => entry.name),
      axisTick: { show: false },
      axisLine: { lineStyle: { color: input.colors.line } },
      axisLabel: { hideOverlap: true, color: input.colors.muted },
    },
    series: [
      {
        name: input.seriesName,
        type: "bar",
        barMaxWidth: 32,
        data: input.entries.map((entry) => ({
          value: entry.value,
          itemStyle: {
            color: colorFor(entry.colorKey ?? entry.name, input.ranking, input.colors),
            borderRadius: entry.value < 0 ? [4, 0, 0, 4] : [0, 4, 4, 0],
          },
          label: { position: entry.value < 0 ? "left" : "right" },
        })),
        label: {
          show: true,
          color: input.colors.text,
          fontSize: 11,
          formatter: (params: unknown) =>
            formatMoneyCompact(numericValue((params as { value?: unknown })?.value), input.currency),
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
  const maxAbs = input.moves.reduce((max, move) => Math.max(max, Math.abs(move.change)), 0);
  // A symmetric axis prints both halves of every interval, so it gets fewer ticks than a
  // one-sided axis or the labels would touch (§4.3: no overlapping labels).
  const interval = axisInterval(maxAbs, 3);
  const max = axisMax(maxAbs, interval);
  const axisMoney = makeAxisMoneyFormatter(maxAbs, { interval, currency: input.currency });

  return {
    animation: false,
    grid: { left: 8, right: 56, top: 8, bottom: 8, containLabel: true },
    tooltip: { trigger: "item" },
    xAxis: {
      type: "value",
      // A diverging axis always shows the zero line in the middle.
      scale: false,
      ...(interval > 0 ? { interval } : {}),
      ...(max !== undefined ? { min: -max, max } : {}),
      axisLine: { lineStyle: { color: input.colors.line } },
      axisLabel: { formatter: axisMoney, color: input.colors.muted },
      splitLine: { lineStyle: { color: input.colors.line } },
    },
    yAxis: {
      type: "category",
      inverse: true,
      data: input.moves.map((move) => move.name),
      axisTick: { show: false },
      axisLine: { lineStyle: { color: input.colors.line } },
      axisLabel: { hideOverlap: true, color: input.colors.muted },
    },
    series: [
      {
        name: "Change",
        type: "bar",
        barMaxWidth: 32,
        data: input.moves.map((move) => ({
          value: move.change,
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
            signedCompactMoney(numericValue((params as { value?: unknown })?.value), input.currency),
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
