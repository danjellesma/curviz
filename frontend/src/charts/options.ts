/** Bar, axis and legend rules every chart shares (§4.3). */
import { makeAxisMoneyFormatter } from "../lib/format";
import type { Palette } from "./palette";

/** Narrowest bar that can carry the §4.3 1 px border without the border eating the fill. */
export const MIN_DECORATED_BAR_PX = 8;

/** A conservative full-width plot estimate in the demo layout, for callers that pass no width. */
export const DEFAULT_PLOT_WIDTH = 960;

/** The time-series bar cap for a long axis, and for three periods or fewer (§4.3). */
const BAR_MAX_WIDTH = 32;
const FEW_PERIODS_BAR_MAX_WIDTH = 96;

/**
 * `barMaxWidth` of a time series: 32 px from 12 periods up, growing evenly to 96 px at three or
 * fewer, so a short range does not draw thin bars in very wide gaps.
 */
export function seriesBarMaxWidth(periodCount: number): number {
  const share = Math.min(1, Math.max(0, (12 - periodCount) / 9));
  return Math.round(BAR_MAX_WIDTH + share * (FEW_PERIODS_BAR_MAX_WIDTH - BAR_MAX_WIDTH));
}

/**
 * Approximate ECharts bar width for `categoryCount` categories across `plotWidth` px.
 *
 * 0.6 is ECharts' default category gap (the bar takes 60 % of its slot) and the cap is
 * `seriesBarMaxWidth`. A non-positive count leaves no bar, so the answer is 0.
 */
export function estimatedBarWidth(categoryCount: number, plotWidth = DEFAULT_PLOT_WIDTH): number {
  if (categoryCount <= 0) return 0;
  return Math.min(seriesBarMaxWidth(categoryCount), (plotWidth / categoryCount) * 0.6);
}

/** True when bars are wide enough for the §4.3 border and top radius without hiding the fill. */
export function decorateBars(categoryCount: number, plotWidth = DEFAULT_PLOT_WIDTH): boolean {
  return estimatedBarWidth(categoryCount, plotWidth) >= MIN_DECORATED_BAR_PX;
}

/**
 * The value-axis maximum, rounded up onto the `interval` grid so ECharts does not add an extra,
 * colliding top label at the data max. `undefined` for an empty axis or no interval.
 */
export function axisMax(maxAbs: number, interval: number): number | undefined {
  if (!Number.isFinite(maxAbs) || !Number.isFinite(interval) || maxAbs <= 0 || interval <= 0) {
    return undefined;
  }
  // The epsilon keeps an exact multiple of the interval from gaining a whole extra tick.
  return Math.ceil(maxAbs / interval - 1e-9) * interval;
}

/** A 1-2-2.5-5 x 10^n step that lands about `ticks` ticks on the axis; 0 for an empty chart. */
export function axisInterval(maxAbs: number, ticks = 5): number {
  if (!Number.isFinite(maxAbs) || maxAbs <= 0) return 0;
  const rough = maxAbs / Math.max(1, ticks);
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = rough / magnitude;
  const nice = step <= 1 ? 1 : step <= 2 ? 2 : step <= 2.5 ? 2.5 : step <= 5 ? 5 : 10;
  return nice * magnitude;
}

export interface DivergingAxis {
  min: number;
  max: number;
  interval: number;
}

/**
 * A value axis for signed bars: zero is always on it and each side reaches only as far as its own
 * data, so an all-increase chart has no empty negative half. The step is the finest 1-2-5 x 10^n
 * (never below a cent) that needs at most `maxIntervals` intervals; 2.5 is left out because
 * "$2.5K" ticks would print rounded. `undefined` when every value is zero.
 */
export function divergingAxis(
  values: readonly number[],
  maxIntervals = 6,
): DivergingAxis | undefined {
  const finite = values.filter((value) => Number.isFinite(value));
  const up = finite.reduce((max, value) => Math.max(max, value), 0);
  const down = finite.reduce((max, value) => Math.max(max, -value), 0);
  if (up === 0 && down === 0) return undefined;

  const steps = (value: number, interval: number) =>
    value === 0 ? 0 : Math.ceil(value / interval - 1e-9);
  // Two sides need at least one interval each.
  const limit = Math.max(2, maxIntervals);
  const start = Math.max(-2, Math.floor(Math.log10((up + down) / limit)));
  for (let power = start; ; power += 1) {
    for (const multiple of [1, 2, 5]) {
      const interval = power < 0 ? multiple / 10 ** -power : multiple * 10 ** power;
      const above = steps(up, interval);
      const below = steps(down, interval);
      if (above + below <= limit) {
        return { min: below === 0 ? 0 : -below * interval, max: above * interval, interval };
      }
    }
  }
}

/** The largest absolute value, 0 for none. */
export function maxAbsolute(values: readonly number[]): number {
  return values.reduce(
    (max, value) => (Number.isFinite(value) ? Math.max(max, Math.abs(value)) : max),
    0,
  );
}

/** The tick interval, the top and the one-unit label formatter of a money axis up to `maxAbs`. */
export function moneyScale(
  maxAbs: number,
  currency?: string,
): { interval: number; max: number | undefined; format: (value: number) => string } {
  const interval = axisInterval(maxAbs);
  return {
    interval,
    max: axisMax(maxAbs, interval),
    format: makeAxisMoneyFormatter(maxAbs, { interval, currency }),
  };
}

type AxisColors = Pick<Palette, "muted" | "line">;

export interface ValueAxisRange {
  min?: number;
  max?: number;
  /** Left to ECharts when it is 0, as for an empty chart. */
  interval?: number;
}

/** A value axis: zero always on it, hairline gridlines, muted labels. */
export function valueAxis(
  colors: AxisColors,
  format: (value: number) => string,
  { min, max, interval }: ValueAxisRange,
) {
  const line = { lineStyle: { color: colors.line } };
  return {
    type: "value",
    scale: false,
    ...(interval ? { interval } : {}),
    ...(min !== undefined ? { min } : {}),
    ...(max !== undefined ? { max } : {}),
    axisLine: line,
    axisLabel: { formatter: format, color: colors.muted },
    splitLine: line,
  };
}

/** A category axis: no ticks, muted labels that are skipped, never rotated, when they collide. */
export function categoryAxis(colors: AxisColors, data: readonly string[], label: object = {}) {
  return {
    type: "category",
    data: [...data],
    axisTick: { show: false },
    axisLine: { lineStyle: { color: colors.line } },
    axisLabel: { hideOverlap: true, rotate: 0, color: colors.muted, ...label },
  };
}

/** The scrolling legend above a plot. */
export function topLegend(colors: Pick<Palette, "text">, show: boolean) {
  return { show, top: 0, type: "scroll", textStyle: { color: colors.text } };
}

/** Index of a period's top non-zero segment in a stack: the one with the radius, or -1. */
export function topSegment(
  series: readonly { values: readonly number[] }[],
  index: number,
): number {
  for (let slot = series.length - 1; slot >= 0; slot -= 1) {
    if ((series[slot]?.values[index] ?? 0) !== 0) return slot;
  }
  return -1;
}

/** Room an image needs around a chart whose card, on screen, already provides it. */
const EXPORT_INSET = { left: 24, right: 24, top: 12, bottom: 12 };

/** `option` with its grid moved in from the edges, for charts drawn flush with their card. */
export function insetForExport<T extends object>(option: T): T {
  const grid = (option as { grid?: Record<string, unknown> }).grid ?? {};
  const inset = Object.fromEntries(
    Object.entries(EXPORT_INSET).map(([side, px]) => [
      side,
      (typeof grid[side] === "number" ? grid[side] : 0) + px,
    ]),
  );
  return { ...option, grid: { ...grid, ...inset } };
}
