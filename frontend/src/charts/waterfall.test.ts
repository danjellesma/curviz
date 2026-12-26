import { describe, expect, it } from "vitest";

import type { WaterfallStep } from "../data/source";
import { waterfallRows } from "../discounts/waterfall";
import { overviewColors } from "./overview";
import {
  buildWaterfallOption,
  waterfallBar,
  waterfallColor,
  waterfallLabel,
  waterfallTooltipHtml,
} from "./waterfall";

const step = (id: string, value: number, kind: "total" | "delta" = "delta"): WaterfallStep => ({
  id,
  label: id === "tax" ? "Tax <b>" : id,
  kind,
  value,
});
const rows = waterfallRows([
  step("on_demand", 1000, "total"),
  step("commitment_savings", -200),
  step("tax", 50),
  step("net_amortized", 850, "total"),
]);
const colors = overviewColors();

type Series = {
  name: string;
  stack: string;
  data: { value: number; itemStyle: { color: string }; label: { show: boolean; formatter: string } }[];
};
const build = (input = rows) =>
  buildWaterfallOption({ rows: input, colors, currency: "USD" }) as {
    series: Series[];
    yAxis: { data: string[]; inverse: boolean };
    xAxis: { min?: number; max?: number };
    tooltip: { formatter: (params: unknown) => string };
  };

describe("waterfallBar", () => {
  it("floats a bar above zero on its lower end", () => {
    expect(waterfallBar(800, 1000)).toEqual({ base: 800, above: 200, below: 0 });
    expect(waterfallBar(1000, 800)).toEqual({ base: 800, above: 200, below: 0 });
    expect(waterfallBar(0, 850)).toEqual({ base: 0, above: 850, below: 0 });
  });

  it("hangs a bar below zero from its upper end", () => {
    expect(waterfallBar(-100, -300)).toEqual({ base: -100, above: 0, below: -200 });
  });

  it("splits a bar that crosses zero", () => {
    expect(waterfallBar(100, -50)).toEqual({ base: 0, above: 100, below: -50 });
  });
});

describe("waterfallColor and waterfallLabel", () => {
  it("colors levels gray, increases up and decreases down", () => {
    expect(waterfallColor(rows[0], colors)).toBe(colors.other);
    expect(waterfallColor(rows[1], colors)).toBe(colors.down);
    expect(waterfallColor(rows[2], colors)).toBe(colors.up);
  });

  it("signs changes and leaves levels plain", () => {
    expect(waterfallLabel(rows[0], "USD")).toBe("$1.00K");
    expect(waterfallLabel(rows[1], "USD")).toBe("-$200");
    expect(waterfallLabel(rows[2], "USD")).toBe("+$50");
  });
});

describe("buildWaterfallOption", () => {
  it("stacks a transparent base under one bar per step, top to bottom", () => {
    const option = build();
    expect(option.yAxis.inverse).toBe(true);
    expect(option.yAxis.data).toEqual(["on_demand", "commitment_savings", "Tax <b>", "net_amortized"]);
    expect(option.series.map((s) => s.stack)).toEqual(["waterfall", "waterfall", "waterfall"]);
    expect(option.series[0].data).toEqual([0, 800, 800, 0]);
    expect(option.series[1].data.map((item) => item.value)).toEqual([1000, 200, 50, 850]);
  });

  it("puts each label on the bar part that exists", () => {
    const [, above, below] = build().series;
    expect(above.data.map((item) => item.label.show)).toEqual([true, true, true, true]);
    expect(below.data.map((item) => item.label.show)).toEqual([false, false, false, false]);
  });

  it("starts the axis below zero only when a level goes negative", () => {
    expect(build().xAxis.min).toBeUndefined();
    const negative = waterfallRows([
      step("on_demand", 100, "total"),
      step("credits", -300),
      step("net_amortized", -200, "total"),
    ]);
    expect(build(negative).xAxis.min).toBeLessThan(0);
  });

  it("draws without rows", () => {
    expect(() => build([])).not.toThrow();
  });
});

describe("waterfallTooltipHtml", () => {
  it("shows the change, its share and the running total for a step, escaped", () => {
    const html = waterfallTooltipHtml(rows[2], "USD");
    expect(html).toContain("Tax &lt;b&gt;");
    expect(html).not.toContain("<b>");
    expect(html).toContain("+$50");
    expect(html).toContain("5.0%");
    expect(html).toContain("$850");
    expect(html).toContain("Running total");
  });

  it("shows the amount of a level, and its share for the final one", () => {
    expect(waterfallTooltipHtml(rows[0], "USD")).toContain("$1,000");
    expect(waterfallTooltipHtml(rows[0], "USD")).not.toContain("of public on-demand");
    expect(waterfallTooltipHtml(rows[3], "USD")).toContain("85%");
  });

  it("is what the option's tooltip formatter returns for an axis hit", () => {
    expect(build().tooltip.formatter([{ dataIndex: 1 }])).toContain("commitment_savings");
    expect(build().tooltip.formatter([])).toBe("");
  });
});
