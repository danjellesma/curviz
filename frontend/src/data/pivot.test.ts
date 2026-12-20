import { describe, expect, it } from "vitest";

import { normalizeSpec, toBreakdown, toPivotRows, toSeries } from "./pivot";
import type { QueryResult } from "./source";

const MONTHLY_COLUMNS = ["period", "service", "cost", "usage_amount", "line_items"];

function result(overrides: Partial<QueryResult> = {}): QueryResult {
  return {
    measure: "net_amortized",
    currency: "USD",
    start: "2026-07-01",
    end: "2026-09-30",
    granularity: "month",
    columns: MONTHLY_COLUMNS,
    rows: [],
    ranking: [],
    total: { cost: 0, line_items: 0 },
    folded: 0,
    ...overrides,
  };
}

/** July/August/September by service; AmazonS3 has no row in September (zero-filled). */
function monthly(overrides: Partial<QueryResult> = {}): QueryResult {
  return result({
    rows: [
      ["2026-07-01", "AmazonS3", 10, 1, 2],
      ["2026-07-01", "AmazonEC2", 30, 3, 4],
      ["2026-08-01", "AmazonS3", 20, 1, 2],
      ["2026-08-01", "AmazonEC2", 40, 3, 4],
      ["2026-09-01", "AmazonEC2", 5, 1, 1],
    ],
    ranking: ["AmazonEC2", "AmazonS3"],
    total: { cost: 105, line_items: 13 },
    ...overrides,
  });
}

describe("normalizeSpec", () => {
  it("returns an empty spec when every field is at its default", () => {
    expect(
      normalizeSpec({
        measure: null,
        start: null,
        end: null,
        filters: [],
        include_credits: true,
        include_marketplace: true,
        group_by: [],
        granularity: "none",
        top_n: null,
        rank_over: "dataset",
        source: "daily",
      }),
    ).toEqual({});

    expect(normalizeSpec({})).toEqual({});
  });

  it("keeps the fields that change the view", () => {
    const filters = [{ key: "service", op: "in" as const, values: ["AmazonEC2"] }];

    expect(
      normalizeSpec({
        measure: "unblended",
        start: "2026-07-01",
        end: "2026-07-31",
        filters,
        include_credits: false,
        include_marketplace: false,
        group_by: ["region", "service"],
        granularity: "month",
        top_n: 8,
        rank_over: "selection",
        source: "resources",
      }),
    ).toEqual({
      measure: "unblended",
      start: "2026-07-01",
      end: "2026-07-31",
      filters,
      include_credits: false,
      include_marketplace: false,
      group_by: ["region", "service"],
      granularity: "month",
      top_n: 8,
      rank_over: "selection",
      source: "resources",
    });
  });

  it("sorts filter values and filters, so equal specs serialize equally", () => {
    const first = normalizeSpec({
      filters: [
        { key: "region", op: "in", values: ["us-west-1", "eu-west-1"] },
        { key: "service", op: "in", values: ["AmazonS3", "AmazonEC2"] },
      ],
      group_by: ["service"],
    });
    const second = normalizeSpec({
      group_by: ["service"],
      filters: [
        { key: "service", op: "in", values: ["AmazonEC2", "AmazonS3", "AmazonEC2"] },
        { key: "region", op: "in", values: ["eu-west-1", "us-west-1"] },
      ],
    });

    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(first.filters).toEqual([
      { key: "region", op: "in", values: ["eu-west-1", "us-west-1"] },
      { key: "service", op: "in", values: ["AmazonEC2", "AmazonS3"] },
    ]);
  });

  it("serializes fields in a fixed order whatever order the input used", () => {
    const first = normalizeSpec({
      group_by: ["service"],
      granularity: "day",
      measure: "unblended",
      start: "2026-07-01",
    });
    const second = normalizeSpec({
      start: "2026-07-01",
      measure: "unblended",
      granularity: "day",
      group_by: ["service"],
    });

    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(Object.keys(first)).toEqual(["measure", "start", "group_by", "granularity"]);
  });

  it("merges filters on the same key and op and keeps the two ops apart", () => {
    const spec = normalizeSpec({
      filters: [
        { key: "service", op: "in", values: ["B"] },
        { key: "service", op: "not_in", values: ["C"] },
        { key: "service", op: "in", values: ["A", "B"] },
      ],
    });

    expect(spec.filters).toEqual([
      { key: "service", op: "in", values: ["A", "B"] },
      { key: "service", op: "not_in", values: ["C"] },
    ]);
  });

  it("drops empty filters and empty group keys", () => {
    expect(
      normalizeSpec({
        filters: [
          { key: "service", op: "in", values: [] },
          { key: "", op: "in", values: ["x"] },
        ],
        group_by: ["", ""],
      }),
    ).toEqual({});
  });

  it("keeps group_by order, which decides what top_n folds", () => {
    expect(normalizeSpec({ group_by: ["region", "service"] }).group_by).toEqual([
      "region",
      "service",
    ]);
  });

  it("does not mutate its input", () => {
    const input = {
      filters: [{ key: "service", op: "in" as const, values: ["B", "A"] }],
      group_by: ["service"],
    };
    const copy = structuredClone(input);

    normalizeSpec(input);

    expect(input).toEqual(copy);
  });
});

describe("toSeries", () => {
  it("returns one value per period, zero-filling the gaps", () => {
    const { periods, series } = toSeries(monthly());

    expect(periods).toEqual(["2026-07-01", "2026-08-01", "2026-09-01"]);
    expect(series).toEqual([
      { name: "AmazonEC2", values: [30, 40, 5] },
      { name: "AmazonS3", values: [10, 20, 0] },
    ]);
  });

  it("orders series by the dataset ranking, not by the rows", () => {
    const { series } = toSeries(monthly({ ranking: ["AmazonS3", "AmazonEC2"] }));

    expect(series.map((item) => item.name)).toEqual(["AmazonS3", "AmazonEC2"]);
  });

  it("leaves ranking entries that the query did not return out of the chart", () => {
    const { series } = toSeries(monthly({ ranking: ["AmazonEC2", "AmazonS3", "AmazonRDS"] }));

    expect(series.map((item) => item.name)).toEqual(["AmazonEC2", "AmazonS3"]);
  });

  it("puts Other last, after the ranking order", () => {
    const { series } = toSeries(
      result({
        rows: [
          ["2026-07-01", "Other", 5, 1, 1],
          ["2026-07-01", "Zeta", 7, 1, 1],
          ["2026-07-01", "Alpha", 3, 1, 1],
          ["2026-08-01", "Other", 6, 1, 1],
        ],
        ranking: ["Zeta", "Alpha"],
        folded: 4,
      }),
    );

    expect(series.map((item) => item.name)).toEqual(["Zeta", "Alpha", "Other"]);
    expect(series[2]?.values).toEqual([5, 6]);
  });

  it("appends names the ranking does not know, in row order, before Other", () => {
    const { series } = toSeries(
      result({
        rows: [
          ["2026-07-01", "Other", 1, 1, 1],
          ["2026-07-01", "Alpha", 2, 1, 1],
          ["2026-07-01", "Zeta", 3, 1, 1],
        ],
        ranking: [],
      }),
    );

    expect(series.map((item) => item.name)).toEqual(["Alpha", "Zeta", "Other"]);
  });

  it("names the single series of an ungrouped query Total", () => {
    const { periods, series } = toSeries(
      result({
        columns: ["period", "cost", "usage_amount", "line_items"],
        rows: [
          ["2026-07-01", 30, 1, 1],
          ["2026-08-01", 40, 1, 1],
        ],
      }),
    );

    expect(periods).toEqual(["2026-07-01", "2026-08-01"]);
    expect(series).toEqual([{ name: "Total", values: [30, 40] }]);
  });

  it("returns nothing when the result has no period column", () => {
    expect(
      toSeries(
        result({
          granularity: "none",
          columns: ["service", "cost", "usage_amount", "line_items"],
          rows: [["AmazonEC2", 30, 1, 1]],
          ranking: ["AmazonEC2"],
        }),
      ),
    ).toEqual({ periods: [], series: [] });

    expect(toSeries(result())).toEqual({ periods: [], series: [] });
  });
});

describe("toPivotRows", () => {
  it("transposes to one row per group with a value per period and a total", () => {
    const { rows, periods } = toPivotRows(monthly());

    expect(periods).toEqual(["2026-07-01", "2026-08-01", "2026-09-01"]);
    expect(rows).toEqual([
      {
        key: ["AmazonEC2"],
        values: { "2026-07-01": 30, "2026-08-01": 40, "2026-09-01": 5 },
        total: 75,
      },
      {
        key: ["AmazonS3"],
        values: { "2026-07-01": 10, "2026-08-01": 20, "2026-09-01": 0 },
        total: 30,
      },
    ]);
  });

  it("puts Other last, after the ranking order", () => {
    const { rows } = toPivotRows(
      result({
        rows: [
          ["2026-07-01", "Other", 5, 1, 1],
          ["2026-07-01", "Zeta", 7, 1, 1],
          ["2026-07-01", "Alpha", 3, 1, 1],
        ],
        ranking: ["Zeta", "Alpha"],
        folded: 4,
      }),
    );

    expect(rows.map((row) => row.key[0])).toEqual(["Zeta", "Alpha", "Other"]);
  });

  it("keys a two-key pivot on both group columns, ranked then alphabetical", () => {
    const { rows, periods } = toPivotRows(
      result({
        columns: ["period", "service", "region", "cost", "usage_amount", "line_items"],
        rows: [
          ["2026-07-01", "AmazonS3", "us-west-1", 4, 1, 1],
          ["2026-07-01", "AmazonEC2", "us-west-1", 2, 1, 1],
          ["2026-07-01", "AmazonEC2", "eu-west-1", 1, 1, 1],
        ],
        ranking: ["AmazonEC2", "AmazonS3"],
      }),
    );

    expect(periods).toEqual(["2026-07-01"]);
    expect(rows.map((row) => row.key)).toEqual([
      ["AmazonEC2", "eu-west-1"],
      ["AmazonEC2", "us-west-1"],
      ["AmazonS3", "us-west-1"],
    ]);
    expect(rows.map((row) => row.total)).toEqual([1, 2, 4]);
  });

  it("returns a single keyless row for an ungrouped query", () => {
    const { rows, periods } = toPivotRows(
      result({
        columns: ["period", "cost", "usage_amount", "line_items"],
        rows: [
          ["2026-07-01", 30, 1, 1],
          ["2026-08-01", 40, 1, 1],
        ],
      }),
    );

    expect(periods).toEqual(["2026-07-01", "2026-08-01"]);
    expect(rows).toEqual([
      { key: [], values: { "2026-07-01": 30, "2026-08-01": 40 }, total: 70 },
    ]);
  });

  it("gives a grouped query without a period column its totals only", () => {
    const { rows, periods } = toPivotRows(
      result({
        granularity: "none",
        columns: ["service", "cost", "usage_amount", "line_items"],
        rows: [
          ["AmazonS3", 10, 1, 1],
          ["AmazonEC2", 30, 1, 1],
        ],
        ranking: ["AmazonEC2", "AmazonS3"],
      }),
    );

    expect(periods).toEqual([]);
    expect(rows).toEqual([
      { key: ["AmazonEC2"], values: {}, total: 30 },
      { key: ["AmazonS3"], values: {}, total: 10 },
    ]);
  });
});

describe("toBreakdown", () => {
  it("sums each group over the periods and shares of the total", () => {
    expect(toBreakdown(monthly())).toEqual([
      { name: "AmazonEC2", cost: 75, share: 75 / 105 },
      { name: "AmazonS3", cost: 30, share: 30 / 105 },
    ]);
  });

  it("orders by the dataset ranking and keeps Other last", () => {
    const entries = toBreakdown(
      result({
        rows: [
          ["2026-07-01", "Other", 5, 1, 1],
          ["2026-07-01", "Zeta", 7, 1, 1],
          ["2026-07-01", "Alpha", 3, 1, 1],
        ],
        ranking: ["Alpha", "Zeta"],
        total: { cost: 15, line_items: 3 },
        folded: 4,
      }),
    );

    expect(entries).toEqual([
      { name: "Alpha", cost: 3, share: 3 / 15 },
      { name: "Zeta", cost: 7, share: 7 / 15 },
      { name: "Other", cost: 5, share: 5 / 15 },
    ]);
  });

  it("reports a zero share when the selection totals zero", () => {
    const entries = toBreakdown(
      result({
        rows: [["2026-07-01", "AmazonEC2", 0, 0, 0]],
        ranking: ["AmazonEC2"],
      }),
    );

    expect(entries).toEqual([{ name: "AmazonEC2", cost: 0, share: 0 }]);
  });

  it("returns nothing for an ungrouped query", () => {
    expect(
      toBreakdown(
        result({
          columns: ["period", "cost", "usage_amount", "line_items"],
          rows: [["2026-07-01", 30, 1, 1]],
        }),
      ),
    ).toEqual([]);
  });
});
