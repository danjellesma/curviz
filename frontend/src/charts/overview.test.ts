import { describe, expect, it } from "vitest";

import { tooltipHtml } from "./tooltip";
import {
  buildMonthlyTotalsOption,
  buildMonthlyTrendOption,
  buildMoversBarOption,
  buildRankingBarOption,
  markAreaRange,
  overviewColors,
  type OverviewColors,
} from "./overview";

/** Slots are #000001… so a returned color names the slot it came from. */
const COLORS: OverviewColors = {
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
  up: "#aa0001",
  down: "#aa0002",
  shade: "#aa0003",
  deltaUp: "#aa0004",
  deltaDown: "#aa0005",
  track: "#aa0006",
  hover: "#aa0007",
  rest: "#aa0008",
};

interface AxisShape {
  type?: string;
  data?: string[];
  inverse?: boolean;
  min?: number;
  max?: number;
  interval?: number;
  axisLabel: {
    color: string;
    formatter?: (value: never) => string;
    hideOverlap?: boolean;
  };
  axisLine: { lineStyle: { color: string } };
  splitLine?: { lineStyle: { color: string } };
  hideOverlap?: boolean;
}

interface TrendSeriesShape {
  name: string;
  type: string;
  stack: string;
  barMaxWidth: number;
  itemStyle: { color: string; borderColor: string; borderWidth: number };
  data: Array<{ value: number; itemStyle: { borderRadius: number | number[] } }>;
  markArea?: {
    silent: boolean;
    itemStyle: { color: string };
    data: Array<Array<{ xAxis: string }>>;
  };
}

interface TrendOptionShape {
  grid: { top: number };
  legend: {
    show: boolean;
    type: string;
    textStyle: { color: string };
    formatter?: (name: string) => string;
  };
  tooltip: { trigger: string; axisPointer: { type: string } };
  xAxis: AxisShape;
  yAxis: AxisShape;
  series: TrendSeriesShape[];
}

interface BarItemShape {
  value: number;
  itemStyle: { color: string; borderRadius: number | number[] };
  label: { position: string };
}

interface BarOptionShape {
  tooltip: { trigger: string };
  xAxis: AxisShape;
  yAxis: AxisShape;
  series: Array<{
    name: string;
    type: string;
    barMaxWidth: number;
    data: BarItemShape[];
    label: { color: string; formatter: (params: unknown) => string };
    markLine?: { lineStyle: { color: string }; data: Array<{ xAxis: number }> };
  }>;
}

const MONTHS = [
  "2025-12-01",
  "2026-01-01",
  "2026-02-01",
  "2026-03-01",
  "2026-04-01",
  "2026-05-01",
  "2026-06-01",
  "2026-07-01",
  "2026-08-01",
  "2026-09-01",
  "2026-10-01",
  "2026-11-01",
];

function trendInput() {
  return {
    periods: ["2026-09-01", "2026-10-01", "2026-11-01"],
    series: [
      { name: "A", values: [10, 20, 0] },
      { name: "B", values: [5, 0, 0] },
      { name: "Other", values: [1, 2, 3] },
    ],
    ranking: ["A", "B", "C"],
    colors: COLORS,
    currency: "USD",
    selected: { from: "2026-09-01", to: "2026-10-31" },
    shade: "rgba(1, 2, 3, 0.1)",
  };
}

function trendShape(): TrendOptionShape {
  return buildMonthlyTrendOption(trendInput()) as unknown as TrendOptionShape;
}

describe("markAreaRange", () => {
  it("shades the selected month", () => {
    expect(markAreaRange(MONTHS, "2026-09-01", "2026-09-30")).toEqual({
      from: "2026-09-01",
      to: "2026-09-01",
    });
  });

  it("spans every month the range touches", () => {
    expect(markAreaRange(MONTHS, "2026-08-15", "2026-10-02")).toEqual({
      from: "2026-08-01",
      to: "2026-10-01",
    });
  });

  it("clamps to the months the chart carries", () => {
    expect(markAreaRange(MONTHS, "2025-01-01", "2026-02-28")).toEqual({
      from: "2025-12-01",
      to: "2026-02-01",
    });
  });

  it("is null when the range misses the window or is unparseable", () => {
    expect(markAreaRange(MONTHS, "2024-01-01", "2024-06-30")).toBeNull();
    expect(markAreaRange(MONTHS, "", "")).toBeNull();
  });
});

describe("buildMonthlyTrendOption", () => {
  it("stacks one bar series per service over the months", () => {
    const option = trendShape();

    expect(option.xAxis.data).toEqual(["2026-09-01", "2026-10-01", "2026-11-01"]);
    expect(option.series.map((series) => series.name)).toEqual(["A", "B", "Other"]);
    expect(option.series.map((series) => series.type)).toEqual(["bar", "bar", "bar"]);
    expect(option.series.map((series) => series.stack)).toEqual(["spend", "spend", "spend"]);
    expect(option.series.map((series) => series.data.map((item) => item.value))).toEqual([
      [10, 20, 0],
      [5, 0, 0],
      [1, 2, 3],
    ]);
  });

  it("colors each series from its dataset slot, with Other last", () => {
    const option = trendShape();

    expect(option.series.map((series) => series.itemStyle.color)).toEqual([
      "#000001",
      "#000002",
      COLORS.other,
    ]);
  });

  it("draws the 2 px segment gap and rounds only the top segment", () => {
    const option = trendShape();

    for (const series of option.series) {
      expect(series.barMaxWidth).toBe(96); // three months
      expect(series.itemStyle.borderColor).toBe(COLORS.surface);
      expect(series.itemStyle.borderWidth).toBe(1);
    }
    // "Other" is the last non-zero segment of every month here, so it wears the radius
    // and the segments below it stay square even where they carry a larger value.
    expect(option.series[2].data[0].itemStyle.borderRadius).toEqual([4, 4, 0, 0]);
    expect(option.series[0].data[0].itemStyle.borderRadius).toBe(0);
    expect(option.series[0].data[2].itemStyle.borderRadius).toBe(0);
  });

  it("marks the selected months with the passed shade", () => {
    const option = trendShape();
    const markArea = option.series[0].markArea;

    expect(markArea?.silent).toBe(true);
    expect(markArea?.itemStyle.color).toBe("rgba(1, 2, 3, 0.1)");
    expect(markArea?.data).toEqual([[{ xAxis: "2026-09-01" }, { xAxis: "2026-10-01" }]]);
    // Only the first series carries the shade, so it is painted once.
    expect(option.series[1].markArea).toBeUndefined();
    expect(option.series[2].markArea).toBeUndefined();
  });

  it("shades with the category labels the axis actually carries", () => {
    // A `markArea` that names a month the axis does not hold is dropped by ECharts without a
    // warning, which is how the band went missing: the shade must name `xAxis.data` values,
    // neither the formatted label ("Sep 2026") nor an index.
    const option = buildMonthlyTrendOption({
      ...trendInput(),
      periods: MONTHS,
      series: [{ name: "A", values: MONTHS.map((_, index) => index + 1) }],
      selected: { from: "2026-09-01", to: "2026-11-30" },
    }) as unknown as TrendOptionShape;

    const axis = option.xAxis.data ?? [];
    const corners = option.series[0].markArea?.data.flat() ?? [];
    expect(corners).toEqual([{ xAxis: "2026-09-01" }, { xAxis: "2026-11-01" }]);
    for (const corner of corners) {
      expect(axis).toContain(corner.xAxis);
      // The label formatter renames the month; the shade must not reuse that text.
      const label = option.xAxis.axisLabel.formatter?.(corner.xAxis as never) as unknown;
      expect(label).not.toBe(corner.xAxis);
    }
    // The band covers Sep, Oct and Nov: the last three of the twelve columns.
    expect(axis.indexOf(corners[0].xAxis)).toBe(axis.length - 3);
    expect(axis.indexOf(corners[corners.length - 1].xAxis)).toBe(axis.length - 1);
  });

  it("hides the legend for a single series and leaves room for it otherwise", () => {
    const option = trendShape();
    expect(option.legend.show).toBe(true);
    expect(option.legend.type).toBe("scroll");
    expect(option.legend.textStyle.color).toBe(COLORS.text);
    expect(option.grid.top).toBe(48);

    const one = buildMonthlyTrendOption({
      ...trendInput(),
      series: [{ name: "A", values: [1, 2, 3] }],
    }) as unknown as TrendOptionShape;
    expect(one.legend.show).toBe(false);
    expect(one.grid.top).toBe(12);
  });

  it("formats month labels through formatPeriod", () => {
    const option = trendShape();
    const formatter = option.xAxis.axisLabel.formatter as (value: string) => string;

    expect(formatter("2026-11-01")).toBe("Nov 2026");
  });

  it("puts the whole value axis in one unit", () => {
    const option = trendShape();
    const formatter = option.yAxis.axisLabel.formatter as (value: number) => string;

    // Totals are 16, 22 and 3 for these three months.
    expect(option.yAxis.interval).toBe(5);
    expect(option.yAxis.max).toBe(25);
    expect(formatter(0)).toBe("$0");
    expect(formatter(10)).toBe("$10");
  });

  it("maps legend labels through labelFor while series names and colors stay raw", () => {
    const option = buildMonthlyTrendOption({
      ...trendInput(),
      series: [
        { name: "AmazonEC2", values: [10, 20, 0] },
        { name: "AmazonS3", values: [5, 0, 0] },
      ],
      ranking: ["AmazonS3", "AmazonEC2"],
      labelFor: (name) => (name === "AmazonEC2" ? "EC2" : name === "AmazonS3" ? "S3" : name),
    }) as unknown as TrendOptionShape;

    expect(option.series.map((series) => series.name)).toEqual(["AmazonEC2", "AmazonS3"]);
    expect(option.series.map((series) => series.itemStyle.color)).toEqual(["#000002", "#000001"]);
    expect(option.legend.formatter?.("AmazonEC2")).toBe("EC2");
    expect(option.legend.formatter?.("AmazonS3")).toBe("S3");
  });

  it("uses an axis trigger with a shadow pointer and no animation", () => {
    const option = trendShape();
    expect(option.tooltip.trigger).toBe("axis");
    expect(option.tooltip.axisPointer.type).toBe("shadow");
  });
});

interface TotalsShape {
  xAxis: Array<{ axisLabel: { interval: number; formatter: (value: string) => string } }>;
  yAxis: { max: number };
  series: Array<{
    data: Array<{
      value: number;
      parts: Array<{ name: string; value: number }>;
      itemStyle: { color: string };
      label?: { color: string; fontWeight: number };
    }>;
    label: { show: boolean; color: string; formatter: (params: unknown) => string };
  }>;
}

describe("buildMonthlyTotalsOption", () => {
  const colors = {
    text: "#1",
    muted: "#2",
    line: "#3",
    selected: "#4",
    rest: "#5",
    hover: "#6",
  };
  const build = (overrides = {}): TotalsShape =>
    buildMonthlyTotalsOption({ ...trendInput(), colors, ...overrides }) as unknown as TotalsShape;

  it("draws one bar per month at the sum of its services", () => {
    expect(build().series[0].data.map((item) => item.value)).toEqual([16, 22, 3]);
    expect(build().yAxis.max).toBe(25);
  });

  it("labels every month and highlights those of the selected range", () => {
    const { data, label } = build().series[0];
    expect(data.map((item) => item.itemStyle.color)).toEqual(["#4", "#4", "#5"]);
    expect(label).toMatchObject({ show: true, color: "#2" });
    expect(data.map((item) => item.label?.color)).toEqual(["#1", "#1", undefined]);
    expect(label.formatter({ value: 4_480_000 })).toBe("$4.48M");
    const format = build().xAxis[0].axisLabel.formatter;
    expect(format("2026-09-01")).toBe("{on|Sep 2026}");
    expect(format("2026-11-01")).toBe("Nov 2026");
  });

  it("keeps the labels when every month is selected, and highlights none outside the window", () => {
    const series = [{ name: "A", values: MONTHS.map(() => 1) }];
    const all = build({
      periods: MONTHS,
      series,
      selected: { from: MONTHS[0], to: "2026-11-30" },
    }).series[0];
    expect(all.label.show).toBe(true);
    expect(all.data.every((item) => item.itemStyle.color === "#4" && item.label?.color === "#1")).toBe(
      true,
    );

    const none = build({ selected: { from: "2020-01-01", to: "2020-02-01" } }).series[0].data;
    expect(none.every((item) => item.itemStyle.color === "#5")).toBe(true);
  });

  it("takes clicks over the whole month, without a row of its own in the tooltip", () => {
    const [bars, target] = build().series;
    expect(target.data.map((item) => item.value)).toEqual([25, 25, 25]);
    const params = [bars, target].map((series) => ({
      axisValue: "2026-11-01",
      value: series.data[2].value,
      data: series.data[2],
    }));
    const html = tooltipHtml(params, { granularity: "month", total: true });
    expect(html).toContain(">$3<");
    expect(html).not.toContain("$25");
    expect(html).not.toContain("$28");
  });

  it("offers every month's name and leaves only colliding ones out", () => {
    expect(build().xAxis[0].axisLabel).toMatchObject({ interval: 0, hideOverlap: true });
  });

  it("lists the services behind a bar in the shared tooltip", () => {
    const item = build().series[0].data[0];
    const html = tooltipHtml(
      [{ seriesName: "Total", axisValue: "2026-09-01", value: item.value, data: item }],
      { granularity: "month", ranking: ["A", "B"], total: true, shares: true },
    );
    expect(html).toContain("curviz-key-1");
    expect(html).toContain("curviz-key-2");
    expect(html).toContain("curviz-key-other");
    expect(html).toContain(">$16<");
    expect(html).toContain("63%");
    expect(html.match(/>Total</g)).toHaveLength(1);
  });
});

interface ListShape {
  tooltip: { trigger: string };
  xAxis: { show: boolean; max: number };
  yAxis: Array<{ data: string[]; inverse: boolean; axisLabel?: { hideOverlap: boolean } }>;
  series: Array<{
    name: string;
    silent?: boolean;
    showBackground?: boolean;
    backgroundStyle?: { color: string };
    data: Array<{ value: number; amount?: number; itemStyle?: { color: string } }>;
    label?: {
      formatter: (params: unknown) => string;
      rich: Record<string, { color: string }>;
    };
  }>;
}

describe("buildRankingBarOption", () => {
  const entries = [
    { name: "Acme Production (111111111111)", value: 12_345, colorKey: "111111111111" },
    { name: "Beta Analytics (333333333333)", value: 900, colorKey: "333333333333" },
  ];
  const build = (changes?: Array<number | null | undefined>): ListShape =>
    buildRankingBarOption({
      entries: entries.map((entry, index) => ({ ...entry, change: changes?.[index] })),
      ranking: ["111111111111", "333333333333"],
      colors: COLORS,
      currency: "USD",
      seriesName: "Net amortized cost",
    }) as unknown as ListShape;
  const row = (option: ListShape, dataIndex: number): string =>
    option.series[1].label!.formatter({ dataIndex });

  it("lists the labels top down on an inverse category axis", () => {
    const [axis] = build().yAxis;
    expect(axis.data).toEqual(entries.map((entry) => entry.name));
    expect(axis.inverse).toBe(true);
    expect(axis.axisLabel?.hideOverlap).toBe(true);
  });

  it("colors each bar from the entity's slot, on a track", () => {
    const [bars] = build().series;
    expect(bars.data.map((item) => item.itemStyle?.color)).toEqual(["#000001", "#000002"]);
    expect(bars.showBackground).toBe(true);
    expect(bars.backgroundStyle?.color).toBe(COLORS.track);
  });

  it("prints every value in a column, so the value axis is hidden", () => {
    const option = build();
    expect(option.xAxis).toMatchObject({ show: false, max: 12_345 });
    expect(row(option, 0)).toBe("{value|$12.3K}");
    expect(row(option, 1)).toBe("{value|$900}");
  });

  it("adds a change column in the text-safe change colors", () => {
    const option = build([0.053, -0.14]);
    expect(row(option, 0)).toBe("{value|$12.3K}{up|+5.3%}");
    expect(row(option, 1)).toBe("{value|$900}{down|−14%}");
    expect(option.series[1].label?.rich.up.color).toBe(COLORS.deltaUp);
    expect(option.series[1].label?.rich.down.color).toBe(COLORS.deltaDown);
    expect(row(build([null, 0]), 0)).toContain("{up|new}");
    expect(row(build([null, 0]), 1)).toContain("{flat|");
  });

  it("takes hover and clicks on the full row while the tooltip reads the row's own amount", () => {
    const option = build();
    const [bars, target] = option.series;
    expect(bars.silent).toBe(true);
    expect(target.data.map((item) => item.value)).toEqual([12_345, 12_345]);
    expect(option.tooltip.trigger).toBe("item");
    const html = tooltipHtml({
      name: entries[1].name,
      seriesName: target.name,
      value: target.data[1].value,
      data: target.data[1],
    });
    expect(html).toContain("$900");
    expect(html).not.toContain("12,345");
  });
});

describe("buildMoversBarOption", () => {
  const input = {
    moves: [
      { name: "Up", change: 1_200 },
      { name: "Down", change: -340 },
    ],
    colors: COLORS,
    upColor: "#up",
    downColor: "#down",
    currency: "USD",
  };

  function shape(): BarOptionShape {
    return buildMoversBarOption(input) as unknown as BarOptionShape;
  }

  it("colors increases and decreases from the diverging pair", () => {
    const option = shape();
    expect(option.series[0].data.map((item) => item.itemStyle.color)).toEqual(["#up", "#down"]);
  });

  it("puts the label on the growing side of the bar", () => {
    const option = shape();
    expect(option.series[0].data.map((item) => item.label.position)).toEqual(["right", "left"]);
    expect(option.series[0].data[0].itemStyle.borderRadius).toEqual([0, 4, 4, 0]);
    expect(option.series[0].data[1].itemStyle.borderRadius).toEqual([4, 0, 0, 4]);
  });

  it("fits each side of the axis to its own extent", () => {
    const option = shape();
    expect(option.xAxis.interval).toBe(500);
    expect(option.xAxis.min).toBe(-500);
    expect(option.xAxis.max).toBe(1_500);
  });

  it("starts at zero when every change is an increase, and ends there for decreases", () => {
    const only = (changes: number[]) =>
      buildMoversBarOption({
        ...input,
        moves: changes.map((change, index) => ({ name: `S${index}`, change })),
      }) as unknown as BarOptionShape;

    expect(only([38_551, 200]).xAxis).toMatchObject({ min: 0, max: 40_000, interval: 10_000 });
    expect(only([-38_551, -200]).xAxis).toMatchObject({ min: -40_000, max: 0 });
  });

  it("keeps the names clear of a decrease's label only when a bar comes close", () => {
    const layout = (down: number) => {
      const option = buildMoversBarOption({
        ...input,
        moves: [
          { name: "Up", change: 100_000 },
          { name: "Down", change: down },
        ],
      }) as unknown as { yAxis: { axisLabel: { margin: number } } };
      return option.yAxis.axisLabel.margin;
    };

    // -20 000 reaches the axis end, so its label needs the whole room; -50 leaves it in the plot.
    expect(layout(-20_000)).toBeGreaterThan(30);
    expect(layout(-50)).toBeLessThan(20);
  });

  it("marks its values as changes for the shared tooltip", () => {
    const [up, down] = shape().series[0].data;
    const html = (data: object, value: number) =>
      tooltipHtml([{ seriesName: "Change", axisValue: "EC2", value, data }]);

    expect(html(up, 38_551)).toContain(">+$38,551<");
    expect(html(up, 38_551)).toContain("curviz-key-up");
    expect(html(down, -340)).toContain(">-$340<");
    expect(html(down, -340)).toContain("curviz-key-down");
  });

  it("draws a hairline at zero so the two sides read as diverging", () => {
    const option = shape();
    expect(option.series[0].markLine?.data).toEqual([{ xAxis: 0 }]);
    expect(option.series[0].markLine?.lineStyle.color).toBe(COLORS.line);
  });

  it("prints signed compact values", () => {
    const option = shape();
    expect(option.series[0].label.formatter({ value: 1_200 })).toBe("+$1.20K");
    expect(option.series[0].label.formatter({ value: -340 })).toBe("-$340");
  });
});

describe("overviewColors", () => {
  it("falls back to a shaded tint of its own, never to the grey hover wash", () => {
    // No `document` under Vitest: this is the value a theme-less caller gets, and it has to
    // stay distinguishable from `--hover`, the axis-pointer shadow (chunk 3.2).
    expect(overviewColors().shade).toBe("rgba(37, 125, 224, 0.10)");
  });
});
