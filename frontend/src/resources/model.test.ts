import { describe, expect, it } from "vitest";

import type { Meta, QueryResult } from "../data/source";
import { defaultState } from "../state/url";
import {
  buildCurrentSpec,
  buildResourceRows,
  changeText,
  costBars,
  detailSpecs,
  matchedResources,
  monthCount,
  monthlyCosts,
  previousMonths,
  resourceFilters,
  resourceIds,
  snapToMonths,
  sparkWindow,
  sparklinePoints,
} from "./model";

const meta: Meta = {
  currency: "USD",
  files: 1,
  warnings: [],
  tag_keys: [],
  measures: ["unblended"],
  date_min: "2026-01-01",
  date_max: "2026-11-20",
  has: ["resources", "usage_type"],
};

function result(columns: string[], rows: (string | number)[][], extra: Partial<QueryResult> = {}): QueryResult {
  return {
    measure: "unblended",
    currency: "USD",
    start: null,
    end: null,
    granularity: "none",
    columns,
    rows,
    ranking: [],
    total: { cost: 0, line_items: 0 },
    folded: 0,
    ...extra,
  };
}

describe("month snapping", () => {
  it("widens a range to whole months", () => {
    expect(snapToMonths({ from: "2026-02-10", to: "2026-04-03" })).toEqual({
      from: "2026-02-01",
      to: "2026-04-30",
    });
    expect(snapToMonths({ from: "2024-02-29", to: "2024-02-29" })).toEqual({
      from: "2024-02-01",
      to: "2024-02-29",
    });
    expect(snapToMonths({ from: "", to: "" })).toBeNull();
  });

  it("counts months and shifts back by that many", () => {
    const range = { from: "2026-02-01", to: "2026-04-30" };
    expect(monthCount(range)).toBe(3);
    expect(previousMonths(range)).toEqual({ from: "2025-11-01", to: "2026-01-31" });
    expect(previousMonths({ from: "2026-01-01", to: "2026-01-31" })).toEqual({
      from: "2025-12-01",
      to: "2025-12-31",
    });
  });

  it("gives a sparkline window of 12 months ending with the range", () => {
    expect(sparkWindow({ from: "2026-11-01", to: "2026-11-30" })).toEqual({
      from: "2025-12-01",
      to: "2026-11-30",
    });
  });
});

describe("resourceFilters", () => {
  it("keeps the dimensions resources have and lists the rest once", () => {
    const filters = [
      { key: "service", op: "in" as const, values: ["AmazonS3"] },
      { key: "charge_type", op: "in" as const, values: ["Usage"] },
      { key: "tag:team", op: "in" as const, values: ["a"] },
      { key: "tag:team", op: "not_in" as const, values: ["b"] },
      { key: "usage_type", op: "in" as const, values: ["x"] },
    ];
    const { kept, dropped } = resourceFilters(filters, meta);
    expect(kept.map((f) => f.key)).toEqual(["service", "usage_type"]);
    expect(dropped).toEqual(["charge_type", "tag:team"]);
    expect(resourceFilters(filters, { ...meta, has: ["resources"] }).kept.map((f) => f.key)).toEqual([
      "service",
    ]);
  });
});

describe("specs", () => {
  const state = { ...defaultState(meta), range: { from: "2026-09-10", to: "2026-10-05" } };

  it("builds the current request on snapped dates, ranked over the selection", () => {
    const { current, range, dropped } = buildCurrentSpec(state, meta, null);
    expect(range).toEqual({ from: "2026-09-01", to: "2026-10-31" });
    expect(dropped).toEqual([]);
    expect(current).toMatchObject({
      start: "2026-09-01",
      end: "2026-10-31",
      group_by: ["resource_id"],
      top_n: 50,
      rank_over: "selection",
      source: "resources",
    });
  });

  it("narrows to the ids a search found", () => {
    const { current } = buildCurrentSpec(state, meta, ["i-1", "i-2"]);
    expect(current.filters).toEqual([{ key: "resource_id", op: "in", values: ["i-1", "i-2"] }]);
  });

  it("carries the global filters into every follow-up request", () => {
    const kept = [{ key: "usage_type" as const, op: "in" as const, values: ["BoxUsage"] }];
    const range = { from: "2026-09-01", to: "2026-10-31" };
    const specs = detailSpecs("unblended", range, ["a"], kept);
    for (const spec of Object.values(specs)) {
      expect(spec?.filters).toContainEqual(kept[0]);
      expect(spec?.filters).toContainEqual({ key: "resource_id", op: "in", values: ["a"] });
    }
  });

  it("builds the detail requests for the returned ids only", () => {
    const specs = detailSpecs("unblended", { from: "2026-09-01", to: "2026-10-31" }, ["a", "b"]);
    expect(specs.previous).toMatchObject({ start: "2026-07-01", end: "2026-08-31" });
    expect(specs.spark).toMatchObject({ start: "2025-11-01", end: "2026-10-31", granularity: "month" });
    expect(specs.account?.group_by).toEqual(["resource_id", "account"]);
    for (const spec of [specs.previous, specs.spark, specs.service, specs.account, specs.region]) {
      expect(spec?.filters).toEqual([{ key: "resource_id", op: "in", values: ["a", "b"] }]);
      expect(spec?.source).toBe("resources");
    }
  });
});

describe("rows", () => {
  const current = result(
    ["resource_id", "cost", "line_items"],
    [
      ["a", 10, 1],
      ["b", 30, 1],
      ["Other", 5, 1],
    ],
    { folded: 3 },
  );

  it("drops the folded row and orders by cost", () => {
    expect(resourceIds(current)).toEqual(["b", "a"]);
  });

  it("counts the listed and the folded resources", () => {
    expect(matchedResources(current)).toBe(5);
    expect(matchedResources(undefined)).toBe(0);
  });

  it("joins the follow-up answers by id", () => {
    const rows = buildResourceRows({
      current,
      previous: result(["resource_id", "cost", "line_items"], [["a", 5, 1], ["b", 0, 0]]),
      service: result(["resource_id", "service", "cost", "line_items"], [["a", "EC2", 10, 1], ["b", "S3", 30, 1]]),
      spark: result(
        ["period", "resource_id", "cost", "line_items"],
        [["2026-02-01", "a", 3, 1], ["2026-01-01", "a", 2, 1]],
      ),
    });
    expect(rows.map((row) => row.id)).toEqual(["b", "a"]);
    expect(rows[1]).toMatchObject({
      service: "EC2",
      account: "",
      cost: 10,
      previous: 5,
      change: 5,
      changePercent: 1,
      trend: [2, 3],
      trendMonths: ["2026-01-01", "2026-02-01"],
    });
    expect(rows[0]).toMatchObject({ change: 30, changePercent: null, trend: [] });
  });

  it("reads a rise from a negative cost as a rise", () => {
    const [row] = buildResourceRows({
      current: result(["resource_id", "cost", "line_items"], [["a", 50, 1]]),
      previous: result(["resource_id", "cost", "line_items"], [["a", -100, 1]]),
    });
    expect(row).toMatchObject({ change: 150, changePercent: 1.5 });
  });

  it("leaves the change empty until the previous range answers", () => {
    const [row] = buildResourceRows({ current });
    expect(row).toMatchObject({ previous: null, change: null, changePercent: null });
  });
});

describe("resource details", () => {
  it("names the months of the trend and shows a gap as unknown", () => {
    expect(
      monthlyCosts({ trend: [2, 3], trendMonths: ["2025-12-01", "2026-02-01"] }),
    ).toEqual([
      { month: "2025-12-01", cost: 2 },
      { month: "2026-01-01", cost: null },
      { month: "2026-02-01", cost: 3 },
    ]);
    expect(monthlyCosts({ trend: [], trendMonths: [] })).toEqual([]);
  });

  it("scales the bars from zero, with credits to its left", () => {
    expect(costBars([5, 10, null])).toEqual([
      { x: 0, width: 50 },
      { x: 0, width: 100 },
      { x: 0, width: 0 },
    ]);
    expect(costBars([-5, 15])).toEqual([
      { x: 0, width: 25 },
      { x: 25, width: 75 },
    ]);
    expect(costBars([0])).toEqual([{ x: 0, width: 0 }]);
    expect(costBars([])).toEqual([]);
  });

  it("words the change against the previous months", () => {
    expect(changeText({ change: 5, changePercent: 1 }, "USD")).toBe("▲ $5 (+100%)");
    expect(changeText({ change: 30, changePercent: null }, "USD")).toBe("▲ $30 (new)");
    expect(changeText({ change: 0, changePercent: null }, "USD")).toBe("No change");
    expect(changeText({ change: null, changePercent: null }, "USD")).toBe("—");
  });
});

describe("display helpers", () => {
  it("scales a sparkline to its own range", () => {
    expect(sparklinePoints([1], 100, 20)).toBe("");
    expect(sparklinePoints([0, 10], 100, 20)).toBe("2,18 98,2");
    expect(sparklinePoints([5, 5, 5], 100, 20)).toBe("2,10 50,10 98,10");
  });
});
