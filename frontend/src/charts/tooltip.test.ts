import { describe, expect, it } from "vitest";

import {
  MAX_ROWS,
  NAME_LIMIT,
  POINTER_GAP,
  tooltipHtml,
  tooltipPosition,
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
});
