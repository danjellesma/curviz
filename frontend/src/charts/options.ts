/** Bar and value-axis rules every chart shares (§4.3). */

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
