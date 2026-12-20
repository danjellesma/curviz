import { describe, expect, it } from "vitest";

import type { QueryResult } from "../data/source";
import {
  PIVOT_PERIODS_MAX,
  buildPivotTable,
  capPeriods,
  comparePivotRows,
  pivotRowName,
  pivotTableToCsv,
  type PivotTableRow,
} from "./pivotTable";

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

function days(count: number, start = "2026-01-01"): string[] {
  const first = Date.parse(`${start}T00:00:00Z`);
  return Array.from({ length: count }, (_, index) =>
    new Date(first + index * 86_400_000).toISOString().slice(0, 10),
  );
}

describe("capPeriods", () => {
  it("keeps every period when there are no more than the limit", () => {
    const periods = days(3);

    expect(capPeriods(periods)).toEqual({ periods, hidden: 0 });
    expect(capPeriods(days(PIVOT_PERIODS_MAX)).hidden).toBe(0);
  });

  it("keeps the latest periods and counts the earlier ones", () => {
    const periods = days(30);

    const capped = capPeriods(periods);

    expect(capped.periods).toHaveLength(PIVOT_PERIODS_MAX);
    expect(capped.periods[0]).toBe(periods[30 - PIVOT_PERIODS_MAX]);
    expect(capped.periods.at(-1)).toBe(periods.at(-1));
    expect(capped.hidden).toBe(30 - PIVOT_PERIODS_MAX);
  });

  it("takes an explicit limit, including zero", () => {
    expect(capPeriods(days(4), 2)).toEqual({ periods: days(4).slice(2), hidden: 2 });
    expect(capPeriods(days(4), 0)).toEqual({ periods: [], hidden: 4 });
  });

  it("does not mutate its input", () => {
    const periods = days(30);
    const copy = [...periods];

    capPeriods(periods);

    expect(periods).toEqual(copy);
  });
});

describe("pivotRowName", () => {
  it("reads Total for an ungrouped row", () => {
    expect(pivotRowName([], null)).toBe("Total");
  });

  it("uses the short service name and leaves other non-account dimensions raw", () => {
    expect(pivotRowName(["AmazonEC2"], "service")).toBe("EC2");
    expect(pivotRowName(["(untagged)"], "tag:team")).toBe("(untagged)");
    expect(pivotRowName(["us-east-1"], "region")).toBe("us-east-1");
  });

  it("labels an account as name (id) and falls back to the id", () => {
    const names = { "111122223333": "Platform" };

    expect(pivotRowName(["111122223333"], "account", names)).toBe("Platform (111122223333)");
    expect(pivotRowName(["444455556666"], "account", names)).toBe("444455556666");
    expect(pivotRowName(["111122223333"], "account")).toBe("111122223333");
  });
});

describe("comparePivotRows", () => {
  const row = (name: string, total: number): PivotTableRow => ({
    id: name,
    name,
    key: [name],
    values: {},
    total,
    share: 0,
  });

  it("sorts by total descending, then name", () => {
    expect([row("B", 10), row("A", 10), row("C", 3)].sort(comparePivotRows)).toEqual([
      row("A", 10),
      row("B", 10),
      row("C", 3),
    ]);
  });

  it("keeps placeholders last however large they are", () => {
    const rows = [row("(untagged)", 100), row("EC2", 1), row("(none)", 50), row("Other", 2)];

    expect(rows.sort(comparePivotRows).map((entry) => entry.name)).toEqual([
      "EC2",
      "(none)",
      "(untagged)",
      "Other",
    ]);
  });

  it("breaks total ties by the raw value when present", () => {
    const a: PivotTableRow = { ...row("Acme (111)", 10), raw: "111" };
    const b: PivotTableRow = { ...row("Beta (222)", 10), raw: "222" };

    expect([b, a].sort(comparePivotRows).map((entry) => entry.name)).toEqual([
      "Acme (111)",
      "Beta (222)",
    ]);
  });
});

describe("buildPivotTable", () => {
  it("transposes every group value, sorted by total descending, with shares", () => {
    const table = buildPivotTable(monthly(), { groupKey: "service" });

    expect(table.periods).toEqual(["2026-07-01", "2026-08-01", "2026-09-01"]);
    expect(table.rows.map((row) => row.name)).toEqual(["EC2", "S3"]);
    expect(table.rows.map((row) => row.raw)).toEqual(["AmazonEC2", "AmazonS3"]);
    expect(table.rows[0]).toMatchObject({
      name: "EC2",
      raw: "AmazonEC2",
      values: { "2026-07-01": 30, "2026-08-01": 40, "2026-09-01": 5 },
      total: 75,
      share: 75 / 105,
    });
    expect(table.grandTotal).toBe(105);
    expect(table.grandShare).toBe(1);
    expect(table.rowCount).toBe(2);
    expect(table.matchCount).toBe(2);
    expect(table.hiddenPeriods).toBe(0);
  });

  it("sums each shown period over every row, matching the result's total", () => {
    const data = monthly();

    const table = buildPivotTable(data, { groupKey: "service" });

    expect(table.periodTotals).toEqual({ "2026-07-01": 40, "2026-08-01": 60, "2026-09-01": 5 });
    expect(Object.values(table.periodTotals).reduce((sum, value) => sum + value, 0)).toBe(
      data.total.cost,
    );
    expect(table.grandTotal).toBe(data.total.cost);
  });

  it("keeps placeholder values last even above a real service", () => {
    const table = buildPivotTable(
      result({
        rows: [
          ["2026-07-01", "(untagged)", 500, 1, 1],
          ["2026-07-01", "AmazonEC2", 10, 1, 1],
        ],
        ranking: ["(untagged)", "AmazonEC2"],
      }),
      { groupKey: "tag:team" },
    );

    expect(table.rows.map((row) => row.name)).toEqual(["AmazonEC2", "(untagged)"]);
    expect(table.grandTotal).toBe(510);
  });

  it("shows only the latest periods' columns but keeps the full totals", () => {
    const rows = days(30).map((period) => [period, "AmazonEC2", 2, 1, 1]);
    const table = buildPivotTable(
      result({
        granularity: "day",
        rows,
        ranking: ["AmazonEC2"],
        total: { cost: 60, line_items: 30 },
      }),
      { groupKey: "service" },
    );

    expect(table.periods).toHaveLength(PIVOT_PERIODS_MAX);
    expect(table.hiddenPeriods).toBe(6);
    expect(table.rows[0]?.total).toBe(60);
    expect(Object.values(table.periodTotals).reduce((sum, value) => sum + value, 0)).toBe(48);
    expect(table.spansMultipleYears).toBe(false);
  });

  it("filters rows case-insensitively without touching the totals", () => {
    const data = monthly();

    const table = buildPivotTable(data, { groupKey: "service", search: "  ec2 " });

    expect(table.rows.map((row) => row.name)).toEqual(["EC2"]);
    expect(table.matchCount).toBe(1);
    expect(table.rowCount).toBe(2);
    expect(table.grandTotal).toBe(105);
    expect(table.periodTotals).toEqual({ "2026-07-01": 40, "2026-08-01": 60, "2026-09-01": 5 });

    const byRaw = buildPivotTable(data, { groupKey: "service", search: "AmazonEC2" });
    expect(byRaw.rows.map((row) => row.name)).toEqual(["EC2"]);
  });

  it("matches an account's display name and its id", () => {
    const names = { "111122223333": "Platform" };
    const data = result({
      columns: ["period", "account", "cost", "usage_amount", "line_items"],
      rows: [
        ["2026-07-01", "111122223333", 10, 1, 1],
        ["2026-07-01", "444455556666", 20, 1, 1],
      ],
      ranking: ["444455556666", "111122223333"],
      total: { cost: 30, line_items: 2 },
    });

    const byName = buildPivotTable(data, { groupKey: "account", accountNames: names, search: "plat" });
    expect(byName.rows.map((row) => row.name)).toEqual(["Platform (111122223333)"]);

    const byId = buildPivotTable(data, { groupKey: "account", accountNames: names, search: "1111" });
    expect(byId.rows.map((row) => row.name)).toEqual(["Platform (111122223333)"]);
  });

  it("yields no matches for a search nothing contains", () => {
    const table = buildPivotTable(monthly(), { groupKey: "service", search: "zzz" });

    expect(table.rows).toEqual([]);
    expect(table.matchCount).toBe(0);
    expect(table.grandTotal).toBe(105);
  });

  it("shows a single Total row for an ungrouped query", () => {
    const table = buildPivotTable(
      result({
        columns: ["period", "cost", "usage_amount", "line_items"],
        rows: [
          ["2026-07-01", 30, 1, 1],
          ["2026-08-01", 40, 1, 1],
        ],
        total: { cost: 70, line_items: 2 },
      }),
      { groupKey: null },
    );

    expect(table.rows).toHaveLength(1);
    expect(table.rows[0]).toMatchObject({ name: "Total", total: 70, share: 1 });
    expect(table.rows[0]?.raw).toBeUndefined();
    expect(table.periodTotals).toEqual({ "2026-07-01": 30, "2026-08-01": 40 });
  });

  it("reports a zero share when the selection totals zero", () => {
    const table = buildPivotTable(
      result({
        rows: [["2026-07-01", "AmazonEC2", 0, 0, 0]],
        ranking: ["AmazonEC2"],
      }),
      { groupKey: "service" },
    );

    expect(table.rows[0]).toMatchObject({ total: 0, share: 0 });
    expect(table.grandShare).toBe(0);
  });

  it("returns an empty table for a result with no rows", () => {
    const table = buildPivotTable(result(), { groupKey: "service" });

    expect(table).toMatchObject({
      periods: [],
      rows: [],
      periodTotals: {},
      grandTotal: 0,
      rowCount: 0,
      matchCount: 0,
      hiddenPeriods: 0,
    });
  });
});

describe("pivotTableToCsv", () => {
  it("writes raw cells with currency headers for every period", () => {
    const table = {
      periods: ["2026-01-01", "2026-02-01"],
      hiddenPeriods: 0,
      spansMultipleYears: false,
      rows: [
        { id: "a", name: "=EC2", key: ["=EC2"], values: { "2026-01-01": 1.5, "2026-02-01": 2 }, total: 3.5, share: 0.7 },
      ],
      periodTotals: {},
      grandTotal: 5,
      grandShare: 1,
      rowCount: 1,
      matchCount: 1,
    };
    const csv = pivotTableToCsv(table, "Service", "USD");
    expect(csv.header).toEqual(["service", "2026-01-01_usd", "2026-02-01_usd", "total_usd", "share"]);
    expect(csv.rows).toEqual([["=EC2", 1.5, 2, 3.5, 0.7]]);
  });

  it("writes the raw service code even when the display name is friendly", () => {
    const table = buildPivotTable(monthly(), { groupKey: "service" });

    expect(table.rows.map((row) => row.name)).toEqual(["EC2", "S3"]);
    const csv = pivotTableToCsv(table, "Service", "USD");
    expect(csv.rows.map((row) => row[0])).toEqual(["AmazonEC2", "AmazonS3"]);
  });

  it("writes the account label, not the raw account id, for an account pivot table", () => {
    const names = { "111122223333": "Platform" };
    const data = result({
      columns: ["period", "account", "cost", "usage_amount", "line_items"],
      rows: [
        ["2026-07-01", "111122223333", 10, 1, 1],
        ["2026-07-01", "444455556666", 20, 1, 1],
      ],
      ranking: ["444455556666", "111122223333"],
      total: { cost: 30, line_items: 2 },
    });
    const table = buildPivotTable(data, { groupKey: "account", accountNames: names });

    expect(table.rows.map((row) => row.raw)).toEqual([undefined, undefined]);
    expect(table.rows.map((row) => row.name)).toEqual([
      "444455556666",
      "Platform (111122223333)",
    ]);
    const csv = pivotTableToCsv(table, "Account", "USD");
    expect(csv.rows.map((row) => row[0])).toEqual([
      "444455556666",
      "Platform (111122223333)",
    ]);
  });
});
