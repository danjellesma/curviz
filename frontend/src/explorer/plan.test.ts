import { describe, expect, it } from "vitest";

import type { Meta } from "../data/source";
import { inclusiveDays } from "../lib/dates";
import { defaultState } from "../state/url";
import type { ViewState } from "../state/url";
import { EXPLORER_SERIES, buildExplorerPlan } from "./plan";

function meta(overrides: Partial<Meta> = {}): Meta {
  return {
    currency: "USD",
    files: 1,
    warnings: [],
    tag_keys: [],
    measures: ["net_amortized"],
    date_min: "2026-01-01",
    date_max: "2026-12-31",
    ...overrides,
  };
}

function view(overrides: Partial<ViewState> = {}): ViewState {
  return { ...defaultState(meta()), ...overrides };
}

const THIRTY_DAYS = { from: "2026-01-01", to: "2026-01-30" };
const NINETY_DAYS = { from: "2026-01-01", to: "2026-03-31" };
const LONG_DAY_RANGE = { from: "2026-01-01", to: "2026-05-01" };

describe("buildExplorerPlan", () => {
  it("groups by the first key with top 8 and the dataset ranking", () => {
    const plan = buildExplorerPlan(
      view({
        range: THIRTY_DAYS,
        explorer: { groupBy: ["service"], granularity: "auto", chart: "bar" },
      }),
      meta(),
    );

    expect(plan.groupKey).toBe("service");
    expect(plan.partial).toEqual({
      granularity: "day",
      group_by: ["service"],
      top_n: EXPLORER_SERIES,
      rank_over: "dataset",
    });
  });

  it("omits top_n, rank_over and group_by when nothing is grouped", () => {
    const plan = buildExplorerPlan(
      view({
        range: THIRTY_DAYS,
        explorer: { groupBy: [], granularity: "auto", chart: "bar" },
      }),
      meta(),
    );

    expect(plan.groupKey).toBeNull();
    expect(plan.partial).toEqual({ granularity: "day" });
    expect("group_by" in plan.partial).toBe(false);
    expect("top_n" in plan.partial).toBe(false);
    expect("rank_over" in plan.partial).toBe(false);
  });

  it("computes auto to day on a 30-day range and month on a 90-day range", () => {
    const auto = (range: { from: string; to: string }) =>
      buildExplorerPlan(
        view({ range, explorer: { groupBy: [], granularity: "auto", chart: "bar" } }),
        meta(),
      );

    expect(auto(THIRTY_DAYS).partial.granularity).toBe("day");
    expect(auto(NINETY_DAYS).partial.granularity).toBe("month");
  });

  it("keeps an explicit week over a range auto would bucket by month", () => {
    const plan = buildExplorerPlan(
      view({
        range: NINETY_DAYS,
        explorer: { groupBy: [], granularity: "week", chart: "line" },
      }),
      meta(),
    );

    expect(plan.granularity).toBe("week");
    expect(plan.partial.granularity).toBe("week");
  });

  it("resolves the range from the preset against the export's dates", () => {
    const plan = buildExplorerPlan(
      view({ range: { preset: "last_3m" } }),
      meta({ date_min: "2025-06-01", date_max: "2026-01-15" }),
    );

    expect(plan.range).toEqual({ from: "2025-11-01", to: "2026-01-31" });
    expect(plan.granularity).toBe("month");
  });

  it("offers dataZoom only past 120 days of daily buckets", () => {
    const at = (range: { from: string; to: string }, granularity: "auto" | "day" | "month") =>
      buildExplorerPlan(
        view({ range, explorer: { groupBy: [], granularity, chart: "bar" } }),
        meta(),
      );

    // 120 days is still too short; 121 turns zoom on for explicit daily buckets.
    expect(inclusiveDays("2026-01-01", "2026-04-30")).toBe(120);
    expect(at({ from: "2026-01-01", to: "2026-04-30" }, "day").dataZoom).toBe(false);
    expect(at(LONG_DAY_RANGE, "day").dataZoom).toBe(true);
    // Auto on a range that long computes month, so there is nothing to zoom.
    expect(at(LONG_DAY_RANGE, "auto").granularity).toBe("month");
    expect(at(LONG_DAY_RANGE, "auto").dataZoom).toBe(false);
    // Monthly buckets never zoom, however long the range is.
    expect(at(LONG_DAY_RANGE, "month").dataZoom).toBe(false);
  });

  it("reads the group key from the state", () => {
    const plan = buildExplorerPlan(
      view({
        range: THIRTY_DAYS,
        explorer: { groupBy: ["tag:team"], granularity: "auto", chart: "bar" },
      }),
      meta(),
    );

    expect(plan.groupKey).toBe("tag:team");
    expect(plan.partial.group_by).toEqual(["tag:team"]);
  });

  it("asks the pivot table for every group value, without top_n or a ranking", () => {
    const plan = buildExplorerPlan(
      view({
        range: NINETY_DAYS,
        explorer: { groupBy: ["service"], granularity: "auto", chart: "bar" },
      }),
      meta(),
    );

    expect(plan.pivot).toEqual({ granularity: "month", group_by: ["service"] });
    expect("top_n" in plan.pivot).toBe(false);
    expect("rank_over" in plan.pivot).toBe(false);
  });

  it("reuses the chart's spec for the pivot when nothing is grouped", () => {
    const plan = buildExplorerPlan(
      view({
        range: THIRTY_DAYS,
        explorer: { groupBy: [], granularity: "auto", chart: "bar" },
      }),
      meta(),
    );

    expect(plan.pivot).toEqual(plan.partial);
  });
});
