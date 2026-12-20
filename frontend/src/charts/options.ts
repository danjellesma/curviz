/** Bar and value-axis rules every chart shares (§4.3). */

/** Narrowest bar that can carry the §4.3 1 px border without the border eating the fill. */
export const MIN_DECORATED_BAR_PX = 8;

/** A conservative full-width plot estimate in the demo layout, for callers that pass no width. */
export const DEFAULT_PLOT_WIDTH = 960;

/**
 * Approximate ECharts bar width for `categoryCount` categories across `plotWidth` px.
 *
 * 0.6 is ECharts' default category gap (the bar takes 60 % of its slot) and 32 is the §4.3
 * `barMaxWidth` cap. A non-positive count leaves no bar, so the answer is 0.
 */
export function estimatedBarWidth(categoryCount: number, plotWidth = DEFAULT_PLOT_WIDTH): number {
  if (categoryCount <= 0) return 0;
  return Math.min(32, (plotWidth / categoryCount) * 0.6);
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
