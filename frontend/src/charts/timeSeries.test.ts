import { describe, expect, it } from "vitest";

import { seriesBarMaxWidth } from "./options";
import type { Palette } from "./palette";
import {
  buildTimeSeriesOption,
  MAX_LABELLED_BARS,
  maxSeriesValue,
  maxStackedTotal,
  orderSeries,
  stackedTotals,
  symbolVisible,
  tooltipContextFor,
  type TimeSeriesInput,
} from "./timeSeries";

/** Slots are #000001… so a returned color names the slot it came from. */
const COLORS: Palette = {
  series: [
    "#000001",
    "#000002",
    "#000003",
    "#000004",
    "#000005",
    "#000006",
    "#000007",
    "#000008",
  ],
  other: "#999999",
  text: "#eeeeee",
  muted: "#cccccc",
  line: "#dddddd",
  surface: "#ffffff",
};

interface BarSeriesShape {
  name: string;
  type: string;
  stack?: string;
  barMaxWidth: number;
  itemStyle: { color: string; borderColor: string; borderWidth: number };
  data: Array<{
    value: number;
    itemStyle: { borderColor: string; borderWidth: number; borderRadius: number | number[] };
    label?: { show: boolean; position: string; formatter: () => string };
  }>;
}

interface LineSeriesShape {
  name: string;
  type: string;
  stack?: string;
  lineStyle: { width: number; color: string };
  itemStyle: { color: string };
  symbol: string;
  symbolSize: number;
  showSymbol: boolean;
  /** No emphasis block: an axis-triggered chart must not blur the other series. */
  emphasis?: unknown;
  areaStyle?: object;
  data: number[];
}

interface OptionShape {
  animation: boolean;
  grid: { top: number };
  legend: {
    show: boolean;
    type: string;
    textStyle: { color: string };
    formatter?: (name: string) => string;
    selected?: Record<string, boolean>;
  };
  tooltip: { trigger: string; axisPointer: { type: string } };
  xAxis: {
    type: string;
    data: string[];
    boundaryGap: boolean;
    axisLabel: {
      hideOverlap: boolean;
      rotate: number;
      color: string;
      formatter: (value: string) => string;
    };
  };
  yAxis: {
    type: string;
    scale: boolean;
    interval?: number;
    max?: number;
    axisLabel: { formatter: (value: number) => string };
  };
  series: BarSeriesShape[];
  dataZoom?: Array<{ type: string }>;
}

function input(overrides: Partial<TimeSeriesInput> = {}): TimeSeriesInput {
  return {
    periods: ["2025-12-01", "2026-01-01", "2026-02-01"],
    series: [
      { name: "A", values: [10, 20, 0] },
      { name: "B", values: [5, 0, 0] },
      { name: "Other", values: [1, 2, 3] },
    ],
    ranking: ["A", "B", "C"],
    colors: COLORS,
    currency: "USD",
    granularity: "month",
    kind: "bar",
    ...overrides,
  };
}

function shape(overrides: Partial<TimeSeriesInput> = {}): OptionShape {
  return buildTimeSeriesOption(input(overrides)) as unknown as OptionShape;
}

describe("orderSeries", () => {
  it("moves Other last and keeps the input order otherwise", () => {
    const ordered = orderSeries([
      { name: "Other", values: [1] },
      { name: "B", values: [2] },
      { name: "A", values: [3] },
    ]);

    expect(ordered.map((entry) => entry.name)).toEqual(["B", "A", "Other"]);
  });

  it("copies the input so a caller's arrays are never mutated", () => {
    const series = [{ name: "A", values: [1, 2] }];
    const ordered = orderSeries(series);

    ordered[0].values[0] = 99;
    expect(series[0].values[0]).toBe(1);
  });
});

describe("totals", () => {
  it("sums each period across every series", () => {
    const series = [
      { name: "A", values: [10, 20, 0] },
      { name: "B", values: [5, 0, 0] },
      { name: "Other", values: [1, 2, 3] },
    ];

    expect(stackedTotals(series)).toEqual([16, 22, 3]);
    expect(maxStackedTotal(series)).toBe(22);
    expect(maxSeriesValue(series)).toBe(20);
  });

  it("is 0 without series", () => {
    expect(stackedTotals([])).toEqual([]);
    expect(maxStackedTotal([])).toBe(0);
    expect(maxSeriesValue([])).toBe(0);
  });
});

describe("symbolVisible", () => {
  it("is true below three non-zero points and false from three", () => {
    expect(symbolVisible([1, 2])).toBe(true);
    expect(symbolVisible([0, 1, 0])).toBe(true);
    expect(symbolVisible([1, 2, 3])).toBe(false);
    expect(symbolVisible([0, 0, 0, 0])).toBe(true);
  });
});

describe("buildTimeSeriesOption: bar", () => {
  it("stacks one bar series per name with Other last", () => {
    const option = shape();

    expect(option.series.map((series) => series.name)).toEqual(["A", "B", "Other"]);
    expect(option.series.map((series) => series.type)).toEqual(["bar", "bar", "bar"]);
    expect(option.series.map((series) => series.stack)).toEqual(["spend", "spend", "spend"]);
    expect(option.series.map((series) => series.data.map((item) => item.value))).toEqual([
      [10, 20, 0],
      [5, 0, 0],
      [1, 2, 3],
    ]);
  });

  it("colors each series from its dataset slot, with Other gray", () => {
    const option = shape();

    expect(option.series.map((series) => series.itemStyle.color)).toEqual([
      "#000001",
      "#000002",
      COLORS.other,
    ]);
  });

  it("widens the bar cap for few periods and draws the 2 px segment gap when they are wide enough", () => {
    const option = shape();

    for (const series of option.series) {
      expect(series.barMaxWidth).toBe(seriesBarMaxWidth(option.xAxis.data.length));
      expect(series.itemStyle.borderColor).toBe(COLORS.surface);
      expect(series.itemStyle.borderWidth).toBe(1);
      for (const item of series.data) {
        expect(item.itemStyle.borderColor).toBe(COLORS.surface);
        expect(item.itemStyle.borderWidth).toBe(1);
      }
    }
  });

  it("drops the border and radius when the bars are too narrow", () => {
    const periods = Array.from({ length: 10 }, (_, index) => `2026-01-${String(index + 1).padStart(2, "0")}`);
    const option = shape({
      width: 20,
      periods,
      series: [
        { name: "A", values: Array.from({ length: 10 }, () => 1) },
        { name: "B", values: Array.from({ length: 10 }, () => 1) },
      ],
    });

    for (const series of option.series) {
      expect(series.itemStyle.borderWidth).toBe(0);
      for (const item of series.data) {
        expect(item.itemStyle.borderWidth).toBe(0);
        expect(item.itemStyle.borderRadius).toBe(0);
      }
    }
  });

  it("rounds the top non-zero segment of each period only", () => {
    const option = shape();

    // Other is the last series and is non-zero in every period here, so it wears the
    // radius and nothing below it does.
    expect(option.series[2].data[0].itemStyle.borderRadius).toEqual([4, 4, 0, 0]);
    expect(option.series[0].data[0].itemStyle.borderRadius).toBe(0);
    expect(option.series[1].data[0].itemStyle.borderRadius).toBe(0);
    expect(option.series[2].data[1].itemStyle.borderRadius).toEqual([4, 4, 0, 0]);
    expect(option.series[0].data[1].itemStyle.borderRadius).toBe(0);
    expect(option.series[2].data[2].itemStyle.borderRadius).toEqual([4, 4, 0, 0]);

    // With Other empty in the middle period, the last non-zero segment there is A.
    const varied = shape({
      series: [
        { name: "A", values: [10, 20, 0] },
        { name: "B", values: [5, 0, 0] },
        { name: "Other", values: [1, 0, 3] },
      ],
    });
    expect(varied.series[0].data[1].itemStyle.borderRadius).toEqual([4, 4, 0, 0]);
    expect(varied.series[2].data[1].itemStyle.borderRadius).toBe(0);
  });
});

describe("buildTimeSeriesOption: bar totals", () => {
  /** The label of each period, with the series that carries it. */
  const labels = (option: OptionShape): string[] =>
    option.xAxis.data.map((_, index) =>
      option.series
        .filter((series) => series.data[index].label?.show)
        .map((series) => {
          const label = series.data[index].label!;
          return `${series.name} ${label.position} ${label.formatter()}`;
        })
        .join(),
    );

  it("prints each bar's total once, on its top segment", () => {
    expect(labels(shape())).toEqual(["Other top $16", "Other top $22", "Other top $3"]);
  });

  it("leaves out the series the legend switched off", () => {
    const option = shape({ hidden: ["Other"] });
    expect(labels(option)).toEqual(["B top $15", "A top $20", ""]);
    expect(option.legend.selected).toEqual({ Other: false });
    expect(option.series[1].data[0].itemStyle.borderRadius).toEqual([4, 4, 0, 0]);
  });

  it("puts the net total above the positive part, and below a bar that is all negative", () => {
    const option = shape({
      periods: ["2026-01-01", "2026-02-01"],
      series: [
        { name: "A", values: [10, -2] },
        { name: "B", values: [-4, -3] },
      ],
    });
    expect(labels(option)).toEqual(["A top $6", "B bottom -$5"]);
  });

  it("has none on a long axis or on lines", () => {
    const count = MAX_LABELLED_BARS + 1;
    const periods = Array.from({ length: count }, (_, i) => `2026-01-${String(i + 1).padStart(2, "0")}`);
    const long = shape({ periods, series: [{ name: "A", values: periods.map(() => 1) }] });
    expect(labels(long).every((label) => label === "")).toBe(true);
    expect(shape({ kind: "line" }).series[0].data[0]).toBe(10);
  });
});

describe("buildTimeSeriesOption: line and area", () => {
  it("draws 2 px lines with no stack", () => {
    const option = shape({ kind: "line" });

    for (const series of option.series as unknown as LineSeriesShape[]) {
      expect(series.type).toBe("line");
      expect(series.stack).toBeUndefined();
      expect(series.areaStyle).toBeUndefined();
      expect(series.lineStyle).toEqual({ width: 2, color: series.itemStyle.color });
      expect(series.symbol).toBe("circle");
      expect(series.symbolSize).toBe(6);
      // §4.4's axis tooltip is the comparison affordance; `focus: "series"` would dim
      // every other line while the pointer is on the chart.
      expect(series.emphasis).toBeUndefined();
    }
  });

  it("stacks and fills an area chart", () => {
    const option = shape({ kind: "area" });

    for (const series of option.series as unknown as LineSeriesShape[]) {
      expect(series.type).toBe("line");
      expect(series.stack).toBe("spend");
      expect(series.areaStyle).toEqual({});
    }
  });

  it("shows symbols only for a sparse series", () => {
    const option = shape({
      kind: "line",
      periods: ["2026-01-01", "2026-02-01", "2026-03-01"],
      series: [
        { name: "Sparse", values: [5, 0, 0] },
        { name: "Dense", values: [1, 2, 3] },
      ],
    });

    const series = option.series as unknown as LineSeriesShape[];
    expect(series[0].showSymbol).toBe(true);
    expect(series[1].showSymbol).toBe(false);
  });
});

describe("buildTimeSeriesOption: axes, legend and zoom", () => {
  it("maps legend labels through labelFor while series names and colors stay raw", () => {
    const option = shape({
      series: [
        { name: "AmazonEC2", values: [10, 20, 0] },
        { name: "AmazonS3", values: [5, 0, 0] },
      ],
      ranking: ["AmazonS3", "AmazonEC2"],
      labelFor: (name) => (name === "AmazonEC2" ? "EC2" : name === "AmazonS3" ? "S3" : name),
    });

    expect(option.series.map((series) => series.name)).toEqual(["AmazonEC2", "AmazonS3"]);
    expect(option.series.map((series) => series.itemStyle.color)).toEqual(["#000002", "#000001"]);
    expect(option.legend.formatter?.("AmazonEC2")).toBe("EC2");
    expect(option.legend.formatter?.("AmazonS3")).toBe("S3");
  });

  it("hides the legend for one series and scrolls it for two", () => {
    const one = shape({ series: [{ name: "A", values: [1, 2, 3] }] });
    expect(one.legend.show).toBe(false);
    expect(one.grid.top).toBe(26); // room for the total above a full-height bar

    const two = shape();
    expect(two.legend.show).toBe(true);
    expect(two.legend.type).toBe("scroll");
    expect(two.legend.textStyle.color).toBe(COLORS.text);
    expect(two.grid.top).toBe(48);
  });

  it("fits the value axis to the stacked total for bars", () => {
    const option = shape();
    const formatter = option.yAxis.axisLabel.formatter;

    // Totals are 16, 22 and 3.
    expect(option.yAxis.interval).toBe(5);
    expect(option.yAxis.max).toBe(25);
    expect(formatter(0)).toBe("$0");
    expect(formatter(25)).toBe("$25");
    expect(option.yAxis.scale).toBe(false);
  });

  it("fits the value axis to the largest single line for a line chart", () => {
    const option = shape({ kind: "line" });

    // The largest single value is 20, not the 22 their sum would give.
    expect(option.yAxis.interval).toBe(5);
    expect(option.yAxis.max).toBe(20);
    expect(option.yAxis.axisLabel.formatter(20)).toBe("$20");
  });

  it("picks one unit from the stacked total for bars and the single max for lines", () => {
    const periods = ["2026-01-01", "2026-02-01"];
    const series = [
      { name: "A", values: [600_000, 0] },
      { name: "B", values: [500_000, 0] },
    ];

    const bar = shape({ periods, series, kind: "bar" });
    // Stacked 1.1M fits an M axis with one decimal.
    expect(bar.yAxis.axisLabel.formatter(1_000_000)).toBe("$1.0M");

    const line = shape({ periods, series, kind: "line" });
    // The largest line, 600K, fits a K axis with no decimals.
    expect(line.yAxis.axisLabel.formatter(600_000)).toBe("$600K");
  });

  it("formats category labels with the granularity and the multi-year flag", () => {
    const monthly = shape();
    expect(monthly.xAxis.axisLabel.formatter("2025-12-01")).toBe("Dec 2025");

    const dailyMultiYear = shape({
      granularity: "day",
      periods: ["2025-12-31", "2026-01-01"],
      series: [{ name: "A", values: [1, 2] }],
    });
    expect(dailyMultiYear.xAxis.axisLabel.formatter("2025-12-31")).toBe("Dec 31, 2025");

    const dailySameYear = shape({
      granularity: "day",
      periods: ["2026-01-02", "2026-01-03"],
      series: [{ name: "A", values: [1, 2] }],
    });
    expect(dailySameYear.xAxis.axisLabel.formatter("2026-01-03")).toBe("Jan 3");

    const weekly = shape({
      granularity: "week",
      periods: ["2026-01-05", "2026-01-12"],
      series: [{ name: "A", values: [1, 2] }],
    });
    expect(weekly.xAxis.axisLabel.formatter("2026-01-05")).toBe("Wk of Jan 5");
  });

  it("sets boundaryGap for bars only", () => {
    expect(shape().xAxis.boundaryGap).toBe(true);
    expect(shape({ kind: "line" }).xAxis.boundaryGap).toBe(false);
    expect(shape({ kind: "area" }).xAxis.boundaryGap).toBe(false);
  });

  it("adds inside zoom only when asked", () => {
    expect(shape().dataZoom).toBeUndefined();
    expect(shape({ dataZoom: true }).dataZoom).toEqual([{ type: "inside" }]);
  });

  it("is an axis-tooltip chart with animation off", () => {
    const option = shape();
    expect(option.animation).toBe(false);
    expect(option.tooltip.trigger).toBe("axis");
    expect(option.tooltip.axisPointer.type).toBe("shadow");
    expect(option.xAxis.axisLabel.hideOverlap).toBe(true);
    expect(option.xAxis.axisLabel.rotate).toBe(0);
    expect(option.xAxis.axisLabel.color).toBe(COLORS.muted);
  });
});

describe("tooltipContextFor", () => {
  it("totals and shares stacked kinds with at least two series", () => {
    expect(tooltipContextFor(input())).toEqual({
      granularity: "month",
      ranking: ["A", "B", "C"],
      spansMultipleYears: true,
      total: true,
      shares: true,
    });
    expect(tooltipContextFor(input({ kind: "area" })).total).toBe(true);
  });

  it("keeps a line chart and a single-series chart un-totalled", () => {
    expect(tooltipContextFor(input({ kind: "line" }))).toMatchObject({
      total: false,
      shares: false,
    });
    expect(
      tooltipContextFor(input({ series: [{ name: "A", values: [1, 2, 3] }] })),
    ).toMatchObject({ total: false, shares: false });
  });

  it("passes labelFor through only when defined", () => {
    const labelFor = (name: string) => name.replace(/^Amazon/, "");
    const withLabel = tooltipContextFor(input({ labelFor }));

    expect(withLabel.labelFor).toBe(labelFor);
    expect("labelFor" in tooltipContextFor(input())).toBe(false);
  });

  it("reports whether the periods cross a year", () => {
    expect(tooltipContextFor(input()).spansMultipleYears).toBe(true);
    expect(
      tooltipContextFor(
        input({ periods: ["2026-01-01", "2026-02-01"], series: [{ name: "A", values: [1, 2] }] }),
      ).spansMultipleYears,
    ).toBe(false);
  });
});
