import { describe, expect, it } from "vitest";

import { normalizeSpec } from "../data/pivot";
import type { Meta } from "../data/source";
import { defaultState } from "../state/url";
import type { FilterClause, ViewState } from "../state/url";
import { buildOverviewQueries, RANKING_ROWS, TREND_SERIES, withRange } from "./specs";

function meta(overrides: Partial<Meta> = {}): Meta {
  return {
    currency: "USD",
    files: 3,
    warnings: [],
    tag_keys: ["team", "env"],
    measures: ["unblended", "net", "amortized", "net_amortized"],
    date_min: "2026-01-01",
    date_max: "2026-11-17",
    account_names: { "111111111111": "Acme Production" },
    ...overrides,
  };
}

function view(overrides: Partial<ViewState> = {}): ViewState {
  return { ...defaultState(meta()), ...overrides };
}

function clause(key: string, op: FilterClause["op"], values: string[]): FilterClause {
  return { key, op, values };
}

describe("buildOverviewQueries", () => {
  it("groups the selected range by service and account", () => {
    const queries = buildOverviewQueries(view(), meta());

    expect(queries.range).toEqual({ from: "2026-09-01", to: "2026-11-30" });
    expect(queries.services).toMatchObject({
      measure: "net_amortized",
      start: "2026-09-01",
      end: "2026-11-30",
      group_by: ["service"],
    });
    expect(queries.accounts).toMatchObject({
      start: "2026-09-01",
      end: "2026-11-30",
      group_by: ["account"],
    });
    expect("top_n" in queries.services).toBe(false);
    expect("granularity" in queries.services).toBe(false);
  });

  it("asks for the equal-length previous period", () => {
    const queries = buildOverviewQueries(view(), meta());

    // 2026-09-01..2026-11-30 is 91 days; the previous 91 end the day before it starts.
    expect(queries.previousServices).toMatchObject({
      measure: "net_amortized",
      start: "2026-06-02",
      end: "2026-08-31",
      group_by: ["service"],
    });
  });

  it("draws the trend over the last 12 months of data, whatever the range picker says", () => {
    const lastMonth = buildOverviewQueries(view({ range: { preset: "last_month" } }), meta());
    const ytd = buildOverviewQueries(view({ range: { preset: "ytd" } }), meta());

    expect(lastMonth.trend).toMatchObject({
      start: "2025-12-01",
      end: "2026-11-30",
      group_by: ["service"],
      granularity: "month",
      top_n: TREND_SERIES,
    });
    expect(lastMonth.trendRange).toEqual({ from: "2025-12-01", to: "2026-11-30" });
    expect(ytd.trend).toEqual(lastMonth.trend);
    // Dataset ranking is the server default, so it stays out of the canonical key.
    expect("rank_over" in lastMonth.trend).toBe(false);
  });

  it("asks for month to date only when the last month is incomplete", () => {
    const queries = buildOverviewQueries(view(), meta());

    expect(queries.forecast).toMatchObject({ start: "2026-11-01", end: "2026-11-17" });
    expect("group_by" in (queries.forecast ?? {})).toBe(false);

    const complete = buildOverviewQueries(view(), meta({ date_max: "2026-11-30" }));
    expect(complete.forecast).toBeNull();
  });

  it("does not ask for a forecast when the range ends before the last month", () => {
    const queries = buildOverviewQueries(
      view({ range: { from: "2026-07-01", to: "2026-09-30" } }),
      meta(),
    );

    expect(queries.forecast).toBeNull();
  });

  it("carries the measure, filters and toggles into every request", () => {
    const state = view({
      measure: "unblended",
      includeCredits: false,
      includeMarketplace: false,
      filters: [clause("service", "in", ["AmazonEC2"])],
    });
    const queries = buildOverviewQueries(state, meta());
    const specs = [
      queries.services,
      queries.previousServices,
      queries.trend,
      queries.accounts,
      queries.forecast,
    ];

    for (const spec of specs) {
      expect(spec?.measure).toBe("unblended");
      expect(spec?.include_credits).toBe(false);
      expect(spec?.include_marketplace).toBe(false);
      expect(spec?.filters).toEqual([clause("service", "in", ["AmazonEC2"])]);
    }
  });

  it("is normalised, so each request is a stable cache key", () => {
    const queries = buildOverviewQueries(
      view({ filters: [clause("service", "in", ["b", "a"])] }),
      meta(),
    );

    for (const spec of [
      queries.services,
      queries.previousServices,
      queries.trend,
      queries.accounts,
      queries.forecast,
    ]) {
      expect(spec && normalizeSpec(spec)).toEqual(spec);
    }
  });

  it("leaves the dates out when the export has none", () => {
    const queries = buildOverviewQueries(view(), meta({ date_min: null, date_max: null }));

    expect("start" in queries.services).toBe(false);
    expect("end" in queries.previousServices).toBe(false);
    expect("start" in queries.trend).toBe(false);
    expect(queries.forecast).toBeNull();
  });
});

describe("withRange", () => {
  it("replaces the dates and re-normalises the key", () => {
    const spec = withRange(
      { measure: "net", start: "2026-01-01", end: "2026-01-31", group_by: ["service"] },
      { from: "2026-02-01", to: "2026-02-28" },
    );

    expect(spec).toEqual({
      measure: "net",
      start: "2026-02-01",
      end: "2026-02-28",
      group_by: ["service"],
    });
  });

  it("drops the dates for an empty range", () => {
    const spec = withRange({ start: "2026-01-01", end: "2026-01-31" }, { from: "", to: "" });

    expect("start" in spec).toBe(false);
    expect("end" in spec).toBe(false);
  });
});

describe("row constants", () => {
  it("shows ten ranking rows and folds the ninth trend service into Other", () => {
    expect(RANKING_ROWS).toBe(10);
    expect(TREND_SERIES).toBe(8);
  });
});

describe("previous accounts", () => {
  it("covers the same earlier period as the services", () => {
    const queries = buildOverviewQueries(view(), meta());
    expect(queries.previousAccounts).toMatchObject({
      start: queries.previousServices.start,
      end: queries.previousServices.end,
      group_by: ["account"],
    });
  });
});
