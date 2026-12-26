import * as echarts from "echarts/core";
import { BarChart, HeatmapChart, LineChart, TreemapChart } from "echarts/charts";
import {
  DataZoomInsideComponent,
  GridComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  MarkPointComponent,
  TooltipComponent,
  VisualMapComponent,
} from "echarts/components";
import { LabelLayout } from "echarts/features";
import { CanvasRenderer } from "echarts/renderers";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import type { EChartsCoreOption } from "echarts/core";

import type { PeriodGranularity } from "../lib/format";
import { PRINT_RESIZE_EVENT } from "../lib/print";
import { useResolvedTheme } from "../theme";
import {
  exportColorsFrom,
  readColorSnapshot,
  readColorSnapshotIn,
  recolorChartOption,
  type ExportColors,
} from "./exportImage";
import { seriesColors } from "./palette";
import {
  hoveredMark,
  tooltipHtml,
  tooltipPosition,
  type TooltipBoxSize,
  type TooltipContext,
} from "./tooltip";

// What the explorer draws: stacked and horizontal bars, time-series lines, treemaps and the
// calendar heatmap, plus the markers, visual map and inside-only zoom long daily ranges need.
//
// Exported so a test can assert the list holds the components the option builders use: ECharts
// drops an option whose component was never registered without a word in the console, which is
// how the trend's selected-range shade went missing. The markers are three separate components;
// `MarkLineComponent` does not bring `markArea` along.
export const ECHARTS_INSTALLERS = [
  BarChart,
  LineChart,
  TreemapChart,
  HeatmapChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  MarkPointComponent,
  VisualMapComponent,
  DataZoomInsideComponent,
  LabelLayout,
  CanvasRenderer,
];

echarts.use([...ECHARTS_INSTALLERS]);

export type EChartsOption = EChartsCoreOption;

/**
 * A §4.3 height: a time-series or treemap class, a row count for horizontal bars, or the row
 * count of a ranked list, whose rows are taller.
 */
export type ChartHeight = "series" | "tree" | "heatmap" | number | { list: number };

/** What the tooltip needs beyond the option itself (§4.4). */
export type ChartTooltipContext = Omit<TooltipContext, "currency" | "locale">;

/** The parts of an ECharts click the cards read; `dataIndex` is the category or period position. */
export interface ChartClick {
  seriesName?: string;
  name?: string;
  data?: unknown;
  dataIndex?: number;
}

export interface ChartProps {
  option: EChartsOption;
  /** Drawn for image exports instead of `option`, for a chart whose backdrop is not a surface. */
  exportOption?: EChartsOption;
  ariaLabel?: string;
  currency?: string;
  onItemClick?: (params: ChartClick) => void;
  /** Receives the series that are switched off after a click in the legend. */
  onLegendChange?: (hidden: string[]) => void;
  height?: ChartHeight;
  /** Holds the last render at 50% opacity while the next one loads (§3.2). */
  dimmed?: boolean;
  tooltip?: ChartTooltipContext;
}

/** What `ChartHandle.getCanvas` returns: the plot at `pixelRatio` and the colors to frame it in. */
export interface ChartRender {
  canvas: HTMLCanvasElement;
  colors: ExportColors;
}

/**
 * The handle a card's PNG export uses (§4.6). The caller never sees the ECharts instance.
 * `lightBackground` renders a dark-mode chart in the light palette (ignored in light mode).
 */
export interface ChartHandle {
  getCanvas: (options?: { pixelRatio?: number; lightBackground?: boolean }) => ChartRender | null;
}

/** At most this many rows in a horizontal bar chart; the rest live in the table (§4.3). */
export const MAX_HEIGHT_ROWS = 12;

/** The height class for a chart (§4.3); heights are CSS classes, never inline styles. */
export function heightClass(height?: ChartHeight): string | undefined {
  if (height === "series") return "chart-h-series";
  if (height === "tree") return "chart-h-tree";
  if (height === "heatmap") return "chart-h-heatmap";
  const rows = typeof height === "object" ? height.list : height;
  if (typeof rows === "number" && Number.isFinite(rows)) {
    const count = Math.min(Math.max(Math.round(rows), 1), MAX_HEIGHT_ROWS);
    return `${typeof height === "object" ? "chart-list" : "chart-rows"}-${count}`;
  }
  return undefined;
}

function pageFontFamily(): string {
  if (typeof document === "undefined") return "system-ui, sans-serif";
  return getComputedStyle(document.documentElement).fontFamily || "system-ui, sans-serif";
}

export const Chart = forwardRef<ChartHandle, ChartProps>(function Chart(
  { option, exportOption, ariaLabel, currency = "USD", onItemClick, onLegendChange, height, dimmed = false, tooltip },
  ref,
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.EChartsType | null>(null);
  const theme = useResolvedTheme();

  // The tooltip markup is built at hover time, so the formatter reads the current context
  // through a ref instead of forcing a new option on every render.
  const tooltipRef = useRef<ChartTooltipContext | undefined>(tooltip);
  useEffect(() => {
    tooltipRef.current = tooltip;
  }, [tooltip]);
  const granularity: PeriodGranularity | undefined = tooltip?.granularity;
  const spansMultipleYears = tooltip?.spansMultipleYears ?? false;
  const total = tooltip?.total ?? false;
  const shares = tooltip?.shares ?? false;
  const rankingKey = tooltip?.ranking?.join("\u0000") ?? "";

  const exportRef = useRef<EChartsOption | undefined>(exportOption);
  useEffect(() => {
    exportRef.current = exportOption;
  }, [exportOption]);

  useImperativeHandle(
    ref,
    () => ({
      getCanvas({ pixelRatio = 2, lightBackground = false } = {}) {
        const chart = chartRef.current;
        if (!chart || chart.isDisposed()) return null;
        const current = readColorSnapshot();
        const currentColors = exportColorsFrom(current);
        const toLight = lightBackground && document.documentElement.dataset.theme === "dark";
        if (!toLight && !exportRef.current) {
          const canvas = chart.renderToCanvas({
            pixelRatio,
            backgroundColor: currentColors.surface,
          });
          return { canvas, colors: currentColors };
        }

        // Drawn on a detached instance so the live chart never changes: the export option
        // when there is one, and for a light copy of a dark chart every theme color swapped
        // for its light twin.
        const target = toLight ? readColorSnapshotIn("light") : current;
        const targetColors = exportColorsFrom(target);
        const source: EChartsOption = exportRef.current
          ? {
              animation: false,
              textStyle: { fontFamily: pageFontFamily(), color: current["--text"] },
              ...exportRef.current,
            }
          : (chart.getOption() as EChartsOption);
        const copy = echarts.init(document.createElement("div"), undefined, {
          renderer: "canvas",
          width: chart.getWidth(),
          height: chart.getHeight(),
        });
        try {
          copy.setOption(
            toLight ? recolorChartOption(source, current, target) : source,
            { notMerge: true },
          );
          const canvas = copy.renderToCanvas({
            pixelRatio,
            backgroundColor: targetColors.surface,
          });
          return { canvas, colors: targetColors };
        } finally {
          copy.dispose();
        }
      },
    }),
    [],
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const chart = echarts.init(container, undefined, { renderer: "canvas" });
    chartRef.current = chart;
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(container);

    // A tooltip must not survive a scroll: it would hang over the wrong row (§4.4).
    const hideTip = () => {
      if (!chart.isDisposed()) chart.dispatchAction({ type: "hideTip" });
    };
    window.addEventListener("scroll", hideTip, { passive: true, capture: true });
    // Printing re-lays the page out for paper; measure again now rather than when the
    // observer next gets a turn (§4.6).
    const resize = () => {
      if (!chart.isDisposed()) chart.resize();
    };
    window.addEventListener(PRINT_RESIZE_EVENT, resize);

    return () => {
      window.removeEventListener("scroll", hideTip, { capture: true });
      window.removeEventListener(PRINT_RESIZE_EVENT, resize);
      hideTip();
      observer.disconnect();
      chartRef.current = null;
      chart.dispose();
    };
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || chart.isDisposed()) return;
    // Re-read the palette on every run so a theme switch repaints the chart.
    const colors = seriesColors();
    const toPixel = (axis: "x" | "y", index: number): number =>
      Number(chart.convertToPixel(axis === "x" ? { xAxisIndex: 0 } : { yAxisIndex: 0 }, index));
    const tooltipDefaults = {
      trigger: "axis",
      confine: true,
      transitionDuration: 0,
      enterable: false,
      className: "curviz-tooltip",
      padding: 8,
      backgroundColor: colors.surface,
      borderColor: colors.line,
      borderWidth: 1,
      textStyle: { color: colors.text, fontSize: 12 },
      position: (
        point: [number, number],
        params: unknown,
        el: unknown,
        rect: unknown,
        size: TooltipBoxSize,
      ) =>
        tooltipPosition(point, params, el, rect, size, hoveredMark(option, params, toPixel)),
      formatter: (params: unknown) =>
        tooltipHtml(params, { ...tooltipRef.current, currency }),
    };
    const defaults: EChartsOption = {
      animation: false, // §4.3, whatever `prefers-reduced-motion` says
      color: [...colors.series, colors.other],
      textStyle: { fontFamily: pageFontFamily(), color: colors.text },
      tooltip: tooltipDefaults,
    };
    const merged: EChartsOption = {
      ...defaults,
      ...option,
      tooltip: { ...tooltipDefaults, ...(option.tooltip as object | undefined) },
    };
    // ECharts leaves the header labels of a treemap's old tiles on the canvas when its data
    // changes, so a drill starts from an empty one. `on` handlers survive a clear.
    if (height === "tree") chart.clear();
    chart.setOption(merged, { notMerge: true });
    // Re-run when the tooltip context changes without the option object changing.
  }, [
    option,
    height === "tree",
    currency,
    theme,
    granularity,
    spansMultipleYears,
    total,
    shares,
    rankingKey,
  ]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !onItemClick) return;
    const handler = (params: ChartClick) => {
      onItemClick(params);
    };
    chart.on("click", handler);
    return () => {
      if (!chart.isDisposed()) chart.off("click", handler);
    };
  }, [onItemClick]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !onLegendChange) return;
    const handler = (params: unknown) => {
      const { selected } = params as { selected: Record<string, boolean> };
      onLegendChange(Object.keys(selected).filter((name) => !selected[name]));
    };
    chart.on("legendselectchanged", handler);
    return () => {
      if (!chart.isDisposed()) chart.off("legendselectchanged", handler);
    };
  }, [onLegendChange]);

  const className = ["chart", heightClass(height), dimmed ? "chart-dimmed" : undefined]
    .filter(Boolean)
    .join(" ");

  return <div ref={containerRef} className={className} role="img" aria-label={ariaLabel} />;
});
