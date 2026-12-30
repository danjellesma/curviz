import { describe, expect, it } from "vitest";

import * as echarts from "echarts";

import { buildMoversBarOption } from "./overview";
import { buildTimeSeriesOption } from "./timeSeries";
import {
  hoveredMark,
  MARK_GAP,
  MAX_ROWS,
  NAME_LIMIT,
  POINTER_GAP,
  tooltipHtml,
  tooltipPosition,
  tooltipRow,
  tooltipTitle,
  truncateName,
} from "./tooltip";

interface Param {
  seriesName?: string;
  name?: string;
  value?: unknown;
  axisValue?: unknown;
}

/** The params ECharts passes for an axis trigger: one object per series. */
function axisParams(values: Record<string, number>, axisValue = "2026-10-03"): Param[] {
  return Object.entries(values).map(([seriesName, value]) => ({
    seriesName,
    name: axisValue,
    axisValue,
    value,
  }));
}

function rowCount(html: string): number {
  return (html.match(/class="curviz-tooltip-row"/g) ?? []).length;
}

describe("truncateName", () => {
  it("leaves names up to the limit alone", () => {
    const name = "a".repeat(NAME_LIMIT);
    expect(truncateName(name)).toBe(name);
  });

  it("cuts longer names to the limit with an ellipsis", () => {
    const name = "b".repeat(NAME_LIMIT + 5);
    const cut = truncateName(name);

    expect(cut).toHaveLength(NAME_LIMIT);
    expect(cut.endsWith("…")).toBe(true);
    expect(name.startsWith(cut.slice(0, -1))).toBe(true);
  });

  it("counts code points, so it never splits a surrogate pair", () => {
    const name = "😀".repeat(NAME_LIMIT + 1);
    expect([...truncateName(name)]).toHaveLength(NAME_LIMIT);
  });
});

describe("tooltipRow and tooltipTitle", () => {
  it("escape every text and cut the name", () => {
    expect(tooltipTitle("<b>")).toBe('<div class="curviz-tooltip-title">&lt;b&gt;</div>');
    const row = tooltipRow({ value: "<1>", name: `<${"n".repeat(60)}`, slot: '"x', share: "<2>" });
    expect(row).not.toMatch(/<[b12n]/);
    expect(row).toContain('curviz-key-&quot;x"');
    expect(row).toContain("n…</span>");
  });

  it("leave out the color key and the share when there is none", () => {
    const row = tooltipRow({ value: "$1", name: "A" });
    expect(row).not.toContain("curviz-key");
    expect(row).not.toContain("curviz-tooltip-share");
  });
});

describe("tooltipHtml", () => {
  it("sorts rows by value, largest first", () => {
    const html = tooltipHtml(axisParams({ Alpha: 10, Beta: 30, Gamma: 20 }));

    expect(html.indexOf("$30")).toBeLessThan(html.indexOf("$20"));
    expect(html.indexOf("$20")).toBeLessThan(html.indexOf("$10"));
    expect(rowCount(html)).toBe(3);
  });

  it("omits rows with a value of zero", () => {
    const html = tooltipHtml(axisParams({ Alpha: 0, Beta: 5, Gamma: 0 }));

    expect(html).not.toContain("Alpha");
    expect(html).not.toContain("Gamma");
    expect(rowCount(html)).toBe(1);
    expect(html).toContain("Beta");
  });

  it("keeps ten lines for many series: the top nine and one +N more line", () => {
    const values: Record<string, number> = {};
    for (let index = 1; index <= 12; index += 1) values[`S${index}`] = 13 - index;

    const html = tooltipHtml(axisParams(values));

    expect(MAX_ROWS).toBe(10);
    expect(rowCount(html)).toBe(9);
    expect(html).toContain("+3 more");
    // The folded rows are 3 + 2 + 1.
    expect(html).toContain("+3 more · $6");
    expect(html).not.toContain("S10");
  });

  it("shows exactly ten rows when there is no overflow", () => {
    const values: Record<string, number> = {};
    for (let index = 1; index <= 10; index += 1) values[`S${index}`] = 100 - index;

    const html = tooltipHtml(axisParams(values));

    expect(rowCount(html)).toBe(10);
    expect(html).not.toContain("more");
  });

  it("truncates long names but keeps the full name out of the markup", () => {
    const long = "Amazon ".repeat(10);
    const html = tooltipHtml(axisParams({ [long]: 1 }));

    expect(html).not.toContain(long);
    expect(html).toContain("…");
  });

  it("escapes names and the title", () => {
    const html = tooltipHtml(
      axisParams({ '<b class="x">&amp;</b>': 4 }, '<script>alert("x")</script>'),
    );

    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&lt;b class=&quot;x&quot;&gt;&amp;amp;&lt;/b&gt;");
  });

  it("adds a total row with a hairline class when asked", () => {
    const html = tooltipHtml(axisParams({ Alpha: 25, Beta: 75 }), { total: true });

    expect(html).toContain('class="curviz-tooltip-total"');
    expect(html).toContain("Total");
    expect(html).toContain("$100");
  });

  it("leaves the total row out unless asked", () => {
    const html = tooltipHtml(axisParams({ Alpha: 25, Beta: 75 }));

    expect(html).not.toContain("curviz-tooltip-total");
  });

  it("shows each row's share of the total when asked", () => {
    const html = tooltipHtml(axisParams({ Alpha: 25, Beta: 75 }), { shares: true });

    expect(html).toContain("25%");
    expect(html).toContain("75%");
    expect(html).not.toContain("100%");
  });

  it("omits shares when the total is zero", () => {
    // A row that is not zero but cancels out: the sum is zero, so a share means nothing.
    const html = tooltipHtml(axisParams({ Alpha: 10, Beta: -10 }), { shares: true });

    expect(html).not.toContain("curviz-tooltip-share");
  });

  it("titles an axis-triggered tooltip with formatPeriod", () => {
    expect(tooltipHtml(axisParams({ A: 1 }), { granularity: "day" })).toContain("Oct 3");
    expect(tooltipHtml(axisParams({ A: 1 }, "2026-09-28"), { granularity: "week" })).toContain(
      "Wk of Sep 28",
    );
    expect(tooltipHtml(axisParams({ A: 1 }, "2026-10-01"), { granularity: "month" })).toContain(
      "Oct 2026",
    );
  });

  it("adds the year to day titles for a multi-year chart", () => {
    const html = tooltipHtml(axisParams({ A: 1 }), {
      granularity: "day",
      spansMultipleYears: true,
    });

    expect(html).toContain("Oct 3, 2026");
  });

  it("passes a non-date title through unchanged", () => {
    const html = tooltipHtml(axisParams({ A: 1 }, "AmazonEC2"), { granularity: "day" });
    expect(html).toContain("AmazonEC2");
  });

  it("uses the series' palette slot for its key, and other past the eighth", () => {
    const ranking = ["A", "B", "C", "D", "E", "F", "G", "H", "I"];
    const html = tooltipHtml(axisParams({ A: 1, B: 2, I: 3, Other: 4 }), { ranking });

    expect(html).toContain("curviz-key curviz-key-1");
    expect(html).toContain("curviz-key curviz-key-2");
    expect(html).toContain("curviz-key curviz-key-other");
    expect(html).not.toContain("curviz-key-9");
  });

  it("maps row names through labelFor while keeping key slots on the raw ranking", () => {
    const ranking = ["AmazonS3", "AmazonEC2"];
    const labelFor = (name: string) => (name === "AmazonEC2" ? "EC2" : name);
    const html = tooltipHtml(axisParams({ AmazonEC2: 10, AmazonS3: 20 }), {
      ranking,
      labelFor,
    });

    expect(html).toContain(">EC2<");
    expect(html).not.toContain(">AmazonEC2<");
    expect(html).toContain("curviz-key curviz-key-1");
    expect(html).toContain("curviz-key curviz-key-2");
  });

  it("titles an item-triggered tooltip with the category", () => {
    const html = tooltipHtml({ name: "AmazonEC2", seriesName: "Cost", value: 1234.5 });

    expect(html).toContain("AmazonEC2");
    expect(html).toContain("$1,235");
    expect(rowCount(html)).toBe(1);
  });

  it("reads values out of [x, y] pairs and data-item objects", () => {
    expect(tooltipHtml({ seriesName: "A", name: "B", value: [0, 42] })).toContain("$42");
    expect(tooltipHtml({ seriesName: "A", name: "B", value: { value: 42 } })).toContain("$42");
  });

  it("returns an empty string for no params", () => {
    expect(tooltipHtml(null)).toBe("");
    expect(tooltipHtml([])).toBe("");
  });
});

describe("tooltipPosition", () => {
  const size = { viewSize: [800, 600], contentSize: [200, 120] };

  it("sits 16 px right of and 16 px above the pointer", () => {
    expect(tooltipPosition([100, 300], [], null, null, size)).toEqual([
      100 + POINTER_GAP,
      300 - POINTER_GAP - 120,
    ]);
  });

  it("flips to the left when it would cross the right edge", () => {
    const [x, y] = tooltipPosition([700, 300], [], null, null, size);

    expect(x).toBe(700 - POINTER_GAP - 200);
    expect(x + 200).toBeLessThanOrEqual(800);
    expect(y).toBe(300 - POINTER_GAP - 120);
  });

  it("flips below the pointer when it would cross the top", () => {
    const [, y] = tooltipPosition([100, 20], [], null, null, size);

    expect(y).toBe(20 + POINTER_GAP);
  });

  it("confines a box that is taller than the view", () => {
    const [x, y] = tooltipPosition([50, 100], [], null, null, {
      viewSize: [200, 120],
      contentSize: [180, 200],
    });

    expect(y).toBe(0);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x + 180).toBeLessThanOrEqual(200);
  });

  it("keeps the hovered column clear when neither side has room", () => {
    // Too wide for either side of the pointer, so it is pushed to the far edge.
    const [x] = tooltipPosition([200, 100], [], null, null, {
      viewSize: [400, 300],
      contentSize: [190, 80],
    });

    expect(x).toBe(210);
    expect(x).toBeGreaterThan(200);
  });

  it("falls back to the far edge when the box is wider than the view", () => {
    const [x, y] = tooltipPosition([250, 200], [], null, null, {
      viewSize: [400, 300],
      contentSize: [300, 150],
    });

    expect(x).toBe(0);
    expect(y).toBe(200 - POINTER_GAP - 150);
  });

  it("never leaves the view for any pointer position", () => {
    const view = { width: 640, height: 480 };
    const box = { width: 220, height: 140 };

    for (let px = 0; px <= view.width; px += 40) {
      for (let py = 0; py <= view.height; py += 40) {
        const [x, y] = tooltipPosition([px, py], [], null, null, {
          viewSize: [view.width, view.height],
          contentSize: [box.width, box.height],
        });

        expect(x).toBeGreaterThanOrEqual(0);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(x + box.width).toBeLessThanOrEqual(view.width);
        expect(y + box.height).toBeLessThanOrEqual(view.height);
      }
    }
  });

  it("places the box without a view size when ECharts gives none", () => {
    expect(tooltipPosition([10, 20], [], null, null, undefined)).toEqual([
      10 + POINTER_GAP,
      20 - POINTER_GAP,
    ]);
  });

  it("clears a hovered column wider than the pointer gap on either side", () => {
    const mark = { axis: "x" as const, from: 60, to: 156 };

    // The pointer is on the bar's left part: 16 px would still be over the bar.
    expect(tooltipPosition([70, 300], [], null, null, size, mark)[0]).toBe(156 + MARK_GAP);
    const right = { axis: "x" as const, from: 640, to: 736 };
    expect(tooltipPosition([730, 300], [], null, null, size, right)[0]).toBe(640 - MARK_GAP - 200);
  });

  it("stays by the pointer in a band much wider than its bar", () => {
    const mark = { axis: "x" as const, from: 60, to: 156 };
    expect(tooltipPosition([250, 300], [], null, null, size, mark)[0]).toBe(250 + POINTER_GAP);
  });

  it("goes to the roomier side when a column leaves no room on either", () => {
    const narrow = { viewSize: [340, 300], contentSize: [200, 80] };
    const at = (from: number, to: number, px: number) =>
      tooltipPosition([px, 200], [], null, null, narrow, { axis: "x", from, to })[0];
    expect(at(110, 170, 140)).toBe(140);
    expect(at(170, 230, 200)).toBe(0);
  });

  it("clears a hovered row above, or below near the top", () => {
    const low = { axis: "y" as const, from: 280, to: 312 };
    expect(tooltipPosition([100, 310], [], null, null, size, low)).toEqual([
      100 + POINTER_GAP,
      280 - MARK_GAP - 120,
    ]);
    const high = { axis: "y" as const, from: 10, to: 42 };
    expect(tooltipPosition([100, 12], [], null, null, size, high)[1]).toBe(42 + MARK_GAP);
  });
});

describe("hoveredMark", () => {
  const colors = {
    series: ["#000001", "#000002"],
    other: "#999999",
    text: "#eeeeee",
    muted: "#cccccc",
    line: "#dddddd",
    surface: "#ffffff",
  };
  const axisHover = (dataIndex: number) => [{ dataIndex, seriesIndex: 0 }];

  /** A real ECharts layout, so the test covers how `convertToPixel` answers. */
  function markIn(option: object, params: unknown, zoom?: { startValue: number; endValue: number }) {
    const chart = echarts.init(null, null, { renderer: "svg", ssr: true, width: 1_000, height: 320 });
    try {
      chart.setOption(option as echarts.EChartsCoreOption);
      if (zoom) chart.dispatchAction({ type: "dataZoom", ...zoom });
      const toPixel = (axis: "x" | "y", index: number) =>
        Number(chart.convertToPixel(axis === "x" ? { xAxisIndex: 0 } : { yAxisIndex: 0 }, index));
      return { mark: hoveredMark(option, params, toPixel), center: toPixel };
    } finally {
      chart.dispose();
    }
  }

  const series = (count: number, kind: "bar" | "line", dataZoom = false) =>
    buildTimeSeriesOption({
      periods: Array.from({ length: count }, (_, i) =>
        new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10),
      ),
      series: [{ name: "A", values: Array.from({ length: count }, () => 10) }],
      ranking: ["A"],
      colors,
      granularity: "day",
      kind,
      dataZoom,
    });

  it("is the bar, not the band, when few periods leave wide bands", () => {
    const { mark } = markIn(series(3, "bar"), axisHover(1));
    expect(mark?.axis).toBe("x");
    expect(mark!.to - mark!.from).toBeCloseTo(96);
  });

  it("is the bar cap for a single period, which has no neighbor", () => {
    const { mark } = markIn(series(1, "bar"), axisHover(0));
    expect(mark!.to - mark!.from).toBeCloseTo(96);
    expect(mark!.from).toBeGreaterThan(400);
  });

  it("is at most the band for dense bars, and follows the inside zoom", () => {
    const option = series(200, "bar", true);
    const dense = markIn(option, axisHover(100)).mark!;
    expect(dense.to - dense.from).toBeLessThan(6);
    const zoomed = markIn(option, axisHover(100), { startValue: 96, endValue: 104 }).mark!;
    expect(zoomed.to - zoomed.from).toBeCloseTo(32);
    // Index 100 is the middle of 96..104.
    expect((zoomed.from + zoomed.to) / 2).toBeGreaterThan(450);
    expect((zoomed.from + zoomed.to) / 2).toBeLessThan(600);
  });

  it("is a thin strip around a line point", () => {
    const { mark } = markIn(series(3, "line"), axisHover(1));
    expect(mark!.to - mark!.from).toBeCloseTo(8);
  });

  it("is a row for horizontal bars, on an axis or an item trigger", () => {
    const option = buildMoversBarOption({
      moves: ["A", "B", "C", "D"].map((name, i) => ({ name, change: 100 - 60 * i })),
      colors,
      upColor: "#up",
      downColor: "#down",
    });
    const { mark } = markIn(option, axisHover(2));
    expect(mark?.axis).toBe("y");
    expect(mark!.to - mark!.from).toBeCloseTo(32);
    expect(markIn(option, { dataIndex: 2, seriesIndex: 0 }).mark).toEqual(mark);
  });

  it("is undefined for charts without a category axis of bars or lines", () => {
    const toPixel = () => 0;
    const item = { dataIndex: 0, seriesIndex: 0 };
    expect(hoveredMark({ series: [{ type: "treemap" }] }, item, toPixel)).toBeUndefined();
    expect(
      hoveredMark(
        { xAxis: { type: "category" }, series: [{ type: "heatmap" }] },
        item,
        toPixel,
      ),
    ).toBeUndefined();
    expect(hoveredMark({ xAxis: { type: "category" } }, undefined, toPixel)).toBeUndefined();
  });
});
