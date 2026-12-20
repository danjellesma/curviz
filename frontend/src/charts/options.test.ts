import { describe, expect, it } from "vitest";

// The size classes live in the stylesheet, so the test reads it from disk (this suite is
// node-only; Vitest blanks `.css?raw` imports unless `test.css` is enabled).
// @ts-expect-error -- `node:fs` is a Node builtin and @types/node is not installed.
import { readFileSync } from "node:fs";

import {
  axisInterval,
  axisMax,
  decorateBars,
  estimatedBarWidth,
} from "./options";

const themeCss = readFileSync(new URL("../theme.css", import.meta.url), "utf8");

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

describe("estimatedBarWidth / decorateBars", () => {
  it("estimates the demo's 395 daily bars as under 2 px, so they go undecorated", () => {
    expect(estimatedBarWidth(395)).toBeCloseTo(1.46, 2);
    expect(decorateBars(395)).toBe(false);
  });

  it("decorates a two-day chart, whose bars hit the 32 px cap", () => {
    expect(estimatedBarWidth(2)).toBe(32);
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
    expect(themeCss).toContain(".chart-h-series {");
    expect(themeCss).toContain(".chart-h-tree {");
    expect(themeCss).toContain(".chart-h-heatmap {\n  height: 190px;");
    expect(themeCss).toContain(".chart-dimmed {");
  });

  it("defines a row class for each of the twelve possible row counts", () => {
    for (let rows = 1; rows <= 12; rows += 1) {
      expect(themeCss, `chart-rows-${rows}`).toContain(`.chart-rows-${rows} {`);
    }
  });

  it("sizes a row at 28 px plus 48 px of padding", () => {
    expect(themeCss).toContain(".chart-rows-1 {\n  height: 76px;");
    expect(themeCss).toContain(".chart-rows-12 {\n  height: 384px;");
  });
});
