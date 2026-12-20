import { describe, expect, it } from "vitest";

import type { WaterfallStep } from "../data/source";
import { drawnRows, savedShare, stepsAddUp, waterfallRows } from "./waterfall";

const step = (id: string, value: number, kind: "total" | "delta" = "delta"): WaterfallStep => ({
  id,
  label: id,
  kind,
  value,
});

// 230 on demand, -20 savings, +20 unused, -20 discounts, -10 credits, +7 tax = 207.
const STEPS = [
  step("on_demand", 230, "total"),
  step("commitment_savings", -20),
  step("unused_commitment", 20),
  step("discounts", -20),
  step("credits", -10),
  step("refunds", 0),
  step("tax", 7),
  step("net_amortized", 207, "total"),
];

describe("waterfallRows", () => {
  it("walks the running total, totals starting at zero", () => {
    expect(waterfallRows(STEPS).map((row) => [row.id, row.from, row.to])).toEqual([
      ["on_demand", 0, 230],
      ["commitment_savings", 230, 210],
      ["unused_commitment", 210, 230],
      ["discounts", 230, 210],
      ["credits", 210, 200],
      ["refunds", 200, 200],
      ["tax", 200, 207],
      ["net_amortized", 0, 207],
    ]);
  });

  it("ends the last delta at the final total", () => {
    const rows = waterfallRows(STEPS);
    expect(rows[rows.length - 2].to).toBe(rows[rows.length - 1].to);
  });

  it("gives each step its share of on-demand cost, or null without one", () => {
    expect(waterfallRows(STEPS)[1].share).toBeCloseTo(-20 / 230);
    expect(waterfallRows([step("on_demand", 0, "total"), step("net_amortized", 0, "total")])[0].share)
      .toBeNull();
  });
});

describe("drawnRows", () => {
  it("drops zero deltas but keeps both totals", () => {
    expect(drawnRows(waterfallRows(STEPS)).map((row) => row.id)).toEqual([
      "on_demand", "commitment_savings", "unused_commitment", "discounts", "credits", "tax",
      "net_amortized",
    ]);
  });
});

describe("stepsAddUp", () => {
  it("accepts steps that reach the total and rejects ones that do not", () => {
    expect(stepsAddUp(STEPS)).toBe(true);
    expect(stepsAddUp([...STEPS.slice(0, -1), step("net_amortized", 208, "total")])).toBe(false);
    expect(stepsAddUp([])).toBe(false);
  });
});

describe("savedShare", () => {
  it("is the part of on-demand cost the steps took off", () => {
    expect(savedShare(STEPS)).toBeCloseTo(23 / 230);
    expect(savedShare([step("on_demand", 0, "total")])).toBeNull();
  });
});
