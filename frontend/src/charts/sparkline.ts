import type { EChartsOption } from "./Chart";

/**
 * A tiny line for StatTile (docs/CONVENTIONS.md §4.3): no axes, no gridlines, no
 * labels, no tooltip, no animation. Colour comes from the Chart wrapper's palette (slot 1).
 *
 * An empty or one-point series is valid: it renders as a blank/single line, and the tile is
 * responsible for only mounting the sparkline with at least two points.
 */
export function sparklineOption(values: readonly number[]): EChartsOption {
  return {
    animation: false,
    grid: { left: 0, right: 0, top: 2, bottom: 2, containLabel: false },
    tooltip: { show: false },
    xAxis: {
      type: "category",
      show: false,
      boundaryGap: false,
      data: values.map((_, index) => String(index)),
    },
    yAxis: { type: "value", show: false, scale: true },
    series: [
      {
        type: "line",
        data: [...values],
        showSymbol: false,
        silent: true,
        lineStyle: { width: 2 },
        emphasis: { disabled: true },
      },
    ],
  };
}
