import { describe, expect, it } from "vitest";

// The size classes live in the stylesheet, so the test reads it from disk (this suite is
// node-only; Vitest blanks `.css?raw` imports unless `test.css` is enabled).
// @ts-expect-error -- `node:fs` is a Node builtin and @types/node is not installed.
import { readFileSync } from "node:fs";

import {
  insetForExport,
  axisInterval,
  axisMax,
  categoryAxis,
  decorateBars,
  divergingAxis,
  estimatedBarWidth,
  maxAbsolute,
  moneyScale,
  seriesBarMaxWidth,
  topSegment,
  valueAxis,
} from "./options";
import { makeAxisMoneyFormatter } from "../lib/format";

const chartsCss = readFileSync(new URL("../styles/charts.css", import.meta.url), "utf8");

describe("axisInterval", () => {
  it("picks a 1-2-2.5-5 step close to five ticks", () => {
    expect(axisInterval(457)).toBe(100);
    expect(axisInterval(1_500)).toBe(500);
    expect(axisInterval(5)).toBe(1);
    expect(axisInterval(2.3e9)).toBe(500_000_000);
  });

  it("returns 0 for an empty or non-finite axis", () => {
    expect(axisInterval(0)).toBe(0);
    expect(axisInterval(Number.NaN)).toBe(0);
    expect(axisInterval(-10)).toBe(0);
  });
});

describe("seriesBarMaxWidth", () => {
  it("runs from 96 px at three periods to 32 px at twelve", () => {
    expect([1, 3, 12, 395].map(seriesBarMaxWidth)).toEqual([96, 96, 32, 32]);
  });

  it("never grows with more periods", () => {
    for (let count = 1; count < 20; count += 1) {
      expect(seriesBarMaxWidth(count + 1)).toBeLessThanOrEqual(seriesBarMaxWidth(count));
    }
  });
});

describe("divergingAxis", () => {
  it("leaves out the side without data", () => {
    expect(divergingAxis([38_551, 120])).toEqual({ min: 0, max: 40_000, interval: 10_000 });
    expect(divergingAxis([-1_200])).toEqual({ min: -1_200, max: 0, interval: 200 });
  });

  it("fits each side of a mixed axis on one tick grid", () => {
    expect(divergingAxis([1_200, -340])).toEqual({ min: -500, max: 1_500, interval: 500 });
    expect(divergingAxis([100_000, -50])).toEqual({ min: -20_000, max: 100_000, interval: 20_000 });
  });

  it("is undefined without a change", () => {
    expect(divergingAxis([])).toBeUndefined();
    expect(divergingAxis([0, Number.NaN])).toBeUndefined();
  });

  it("always covers the data with at most six intervals and distinct labels", () => {
    for (const up of [0, 0.004, 0.7, 9, 11, 640, 999, 1_050, 24_800, 3.1e6, 2.2e9]) {
      for (const share of [0, 0.001, 0.3, 1, 4]) {
        const down = up === 0 ? share * 50 : up * share;
        if (up === 0 && down === 0) continue;
        const axis = divergingAxis([up, -down])!;
        expect(axis.max).toBeGreaterThanOrEqual(up * (1 - 1e-9));
        expect(-axis.min).toBeGreaterThanOrEqual(down * (1 - 1e-9));
        const count = Math.round((axis.max - axis.min) / axis.interval);
        expect(count).toBeLessThanOrEqual(6);
        const format = makeAxisMoneyFormatter(Math.max(up, down), { interval: axis.interval });
        const labels = Array.from({ length: count + 1 }, (_, tick) =>
          format(Math.round((axis.min + tick * axis.interval) * 100) / 100),
        );
        expect(new Set(labels).size, labels.join(" ")).toBe(labels.length);
      }
    }
  });
});

describe("estimatedBarWidth / decorateBars", () => {
  it("estimates the demo's 395 daily bars as under 2 px, so they go undecorated", () => {
    expect(estimatedBarWidth(395)).toBeCloseTo(1.46, 2);
    expect(decorateBars(395)).toBe(false);
  });

  it("decorates a two-day chart, whose bars hit the cap", () => {
    expect(estimatedBarWidth(2)).toBe(96);
    expect(decorateBars(2)).toBe(true);
  });

  it("follows an explicit plot width", () => {
    expect(decorateBars(3, 300)).toBe(true);
    expect(decorateBars(3, 30)).toBe(false);
  });

  it("returns 0 for a non-positive category count", () => {
    expect(estimatedBarWidth(0)).toBe(0);
    expect(estimatedBarWidth(-4)).toBe(0);
  });
});

describe("axisMax", () => {
  it("rounds up onto the tick grid", () => {
    expect(axisMax(210_000, 50_000)).toBe(250_000);
    expect(axisMax(1_500_000, 500_000)).toBe(1_500_000);
  });

  it("does not add a tick to an exact multiple of the interval", () => {
    expect(axisMax(200_000, 50_000)).toBe(200_000);
  });

  it("is undefined for an empty axis or no interval", () => {
    expect(axisMax(0, 50_000)).toBeUndefined();
    expect(axisMax(Number.NaN, 50_000)).toBeUndefined();
    expect(axisMax(210_000, 0)).toBeUndefined();
  });
});

describe("chart height classes (§4.3)", () => {
  it("defines the time-series, treemap and dimmed classes", () => {
    expect(chartsCss).toContain(".chart-h-series {");
    expect(chartsCss).toContain(".chart-h-tree {");
    expect(chartsCss).toContain(".chart-h-heatmap {\n  height: 190px;");
    expect(chartsCss).toContain(".chart-dimmed {");
  });

  it("defines a row class for each of the twelve possible row counts", () => {
    for (let rows = 1; rows <= 12; rows += 1) {
      expect(chartsCss, `chart-rows-${rows}`).toContain(`.chart-rows-${rows} {`);
    }
  });

  it("sizes a row at 28 px plus 48 px of padding", () => {
    expect(chartsCss).toContain(".chart-rows-1 {\n  height: 76px;");
    expect(chartsCss).toContain(".chart-rows-12 {\n  height: 384px;");
  });
});

describe("shared axes", () => {
  const colors = { muted: "#1", line: "#2" };

  it("fits a money scale to the largest value, whatever its sign", () => {
    expect(maxAbsolute([3, -7, Number.NaN])).toBe(7);
    expect(maxAbsolute([])).toBe(0);
    const scale = moneyScale(1_500, "USD");
    expect(scale).toMatchObject({ interval: 500, max: 1_500 });
    expect(scale.format(1_500)).toBe("$1.5K");
  });

  it("leaves an empty chart's range to ECharts", () => {
    const axis = valueAxis(colors, String, moneyScale(0));
    expect(axis).toMatchObject({ type: "value", scale: false });
    for (const key of ["min", "max", "interval"]) expect(axis).not.toHaveProperty(key);
    // A minimum of 0 is a real bound, not a missing one.
    expect(valueAxis(colors, String, { min: 0, max: 1 })).toMatchObject({ min: 0, max: 1 });
  });

  it("mutes category labels, and lets a chart override them", () => {
    expect(categoryAxis(colors, ["a"]).axisLabel).toEqual({
      hideOverlap: true,
      rotate: 0,
      color: "#1",
    });
    expect(categoryAxis(colors, ["a"], { color: "#3" }).axisLabel.color).toBe("#3");
  });
});

describe("topSegment", () => {
  it("is the last series with a value in the period, or -1", () => {
    const series = [{ values: [1, 0, 0] }, { values: [2, -3, 0] }, { values: [0] }];
    expect([0, 1, 2].map((index) => topSegment(series, index))).toEqual([1, 1, -1]);
  });
});

describe("insetForExport", () => {
  it("moves the grid in from every edge and leaves the input alone", () => {
    const option = { grid: { left: 0, right: 130, containLabel: true }, series: [] };
    expect(insetForExport(option).grid).toEqual({
      left: 24,
      right: 154,
      top: 12,
      bottom: 12,
      containLabel: true,
    });
    expect(option.grid.left).toBe(0);
  });
});
