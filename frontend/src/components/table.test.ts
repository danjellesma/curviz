import { describe, expect, it } from "vitest";

import { PLACEHOLDER_NAMES } from "../lib/sort";
import {
  compareCellValues,
  computeTotals,
  formatCell,
  limitRows,
  nextSort,
  rankingNameValue,
  sortRows,
  toCsvTable,
  type DataTableColumn,
} from "./table";

interface Row {
  name: string;
  cost: number | null;
  share: number;
  items: number;
}

const COLUMNS: DataTableColumn<Row>[] = [
  { id: "name", header: "Name", kind: "text", value: (row) => row.name, descFirst: false },
  { id: "cost", header: "Cost", kind: "money", value: (row) => row.cost },
  { id: "share", header: "Share", kind: "percent", value: (row) => row.share },
  { id: "items", header: "Items", kind: "count", value: (row) => row.items },
];

const [NAME, COST, SHARE, ITEMS] = COLUMNS;

function row(name: string, cost: number | null, share = 0, items = 0): Row {
  return { name, cost, share, items };
}

function names(rows: readonly Row[]): string[] {
  return rows.map((entry) => entry.name);
}

const UNSORTED: Row[] = [
  row("Other", 999),
  row("cc-2", 4),
  row("(none)", 0),
  row("AmazonEC2", 10),
  row("(untagged)", 50),
  row("cc-10", 2),
];

const ASCENDING: { id: string; desc: boolean } = { id: "cost", desc: false };
const DESCENDING: { id: string; desc: boolean } = { id: "cost", desc: true };

describe("formatCell", () => {
  it("renders money with the exact two-decimal table format", () => {
    expect(formatCell(COST, 1234567.891)).toBe("$1,234,567.89");
    expect(formatCell(COST, 0.42)).toBe("$0.42");
    expect(formatCell(COST, 0)).toBe("$0.00");
    expect(formatCell(COST, null)).toBe("—");
    expect(formatCell(COST, Number.NaN)).toBe("—");
    expect(formatCell(COST, Number.POSITIVE_INFINITY)).toBe("—");
  });

  it("renders percent from a fraction", () => {
    expect(formatCell(SHARE, 0.042)).toBe("4.2%");
    expect(formatCell(SHARE, 0.37)).toBe("37%");
    expect(formatCell(SHARE, 0)).toBe("0.0%");
    expect(formatCell(SHARE, Number.NaN)).toBe("—");
  });

  it("renders count as a grouped integer, compact from a million up", () => {
    expect(formatCell(ITEMS, 34650)).toBe("34,650");
    expect(formatCell(ITEMS, 12_400_000)).toBe("12.4M");
    expect(formatCell(ITEMS, undefined)).toBe("—");
  });

  it("passes text through and renders missing text as an em dash", () => {
    expect(formatCell(NAME, "AmazonEC2")).toBe("AmazonEC2");
    expect(formatCell(NAME, "(untagged)")).toBe("(untagged)");
    expect(formatCell(NAME, "")).toBe("");
    expect(formatCell(NAME, null)).toBe("—");
    expect(formatCell(NAME, undefined)).toBe("—");
  });

  it("honours the currency and locale arguments", () => {
    expect(formatCell(COST, 1234.5, "EUR", "de-DE")).toContain("1.234,50");
    expect(formatCell(COST, 1234.5, "USD", "en-US")).toBe("$1,234.50");
  });
});

describe("change columns", () => {
  const CHANGE: DataTableColumn<Row> = { ...COST, id: "change", header: "Change", kind: "change" };

  it("shows a signed exact amount and leaves zero unsigned", () => {
    expect(formatCell(CHANGE, 1598.82)).toBe("+$1,598.82");
    expect(formatCell(CHANGE, -12)).toBe("-$12.00");
    expect(formatCell(CHANGE, 0)).toBe("$0.00");
    expect(formatCell(CHANGE, null)).toBe("—");
  });

  it("sorts, totals and exports like money", () => {
    const rows = [row("a", -5), row("b", null), row("c", 2.505)];
    expect(names(sortRows([NAME, CHANGE], rows, { id: "change", desc: true }))).toEqual([
      "c",
      "a",
      "b",
    ]);
    expect(computeTotals([NAME, CHANGE], rows)).toEqual({ change: -2.495 });
    expect(toCsvTable([NAME, CHANGE], rows)).toEqual({
      header: ["name", "change_usd"],
      rows: [["a", -5], ["b", null], ["c", 2.505]],
    });
  });
});

describe("compareCellValues", () => {
  it("orders text naturally and case-insensitively", () => {
    expect(compareCellValues("AmazonEC2", "AWSELB", "text", false)).toBeLessThan(0);
    expect(compareCellValues("cc-2", "cc-10", "text", false)).toBeLessThan(0);
    expect(compareCellValues("amazon ec2", "Amazon EC2", "text", false)).toBe(0);
  });

  it("flips text order with desc", () => {
    expect(compareCellValues("a", "b", "text", true)).toBeGreaterThan(0);
  });

  it("compares numbers by value and flips with desc", () => {
    expect(compareCellValues(2, 10, "money", false)).toBeLessThan(0);
    expect(compareCellValues(2, 10, "money", true)).toBeGreaterThan(0);
    expect(compareCellValues(5, 5, "count", true)).toBe(0);
  });

  it("sorts missing values last in both directions", () => {
    for (const desc of [false, true]) {
      expect(compareCellValues(null, 1, "money", desc)).toBeGreaterThan(0);
      expect(compareCellValues(1, null, "money", desc)).toBeLessThan(0);
      expect(compareCellValues(undefined, Number.NaN, "count", desc)).toBe(0);
      expect(compareCellValues(null, "b", "text", desc)).toBeGreaterThan(0);
    }
  });
});

describe("sortRows", () => {
  it("returns a copy in input order when the sort is null", () => {
    const result = sortRows(COLUMNS, UNSORTED, null);
    expect(result).not.toBe(UNSORTED);
    expect(names(result)).toEqual(names(UNSORTED));
  });

  it("does not mutate the input rows", () => {
    const snapshot = UNSORTED.map((entry) => ({ ...entry }));
    const result = sortRows(COLUMNS, UNSORTED, DESCENDING, {
      placeholderNames: PLACEHOLDER_NAMES,
    });
    expect(UNSORTED).toEqual(snapshot);
    expect(result).not.toBe(UNSORTED);
  });

  it("sorts money descending and ascending", () => {
    expect(names(sortRows(COLUMNS, UNSORTED, DESCENDING))).toEqual([
      "Other",
      "(untagged)",
      "AmazonEC2",
      "cc-2",
      "cc-10",
      "(none)",
    ]);
    expect(names(sortRows(COLUMNS, UNSORTED, ASCENDING))).toEqual([
      "(none)",
      "cc-10",
      "cc-2",
      "AmazonEC2",
      "(untagged)",
      "Other",
    ]);
  });

  it("keeps placeholders last in both directions, ordered by name ascending", () => {
    for (const sort of [
      { id: "cost", desc: false },
      { id: "cost", desc: true },
      { id: "name", desc: false },
      { id: "name", desc: true },
    ]) {
      const sorted = sortRows(COLUMNS, UNSORTED, sort, { placeholderNames: PLACEHOLDER_NAMES });
      expect(names(sorted).slice(-3)).toEqual(["(none)", "(untagged)", "Other"]);
    }
  });

  it("orders placeholders by name ascending even when the rest is descending", () => {
    const sorted = sortRows(COLUMNS, UNSORTED, { id: "name", desc: true }, {
      placeholderNames: PLACEHOLDER_NAMES,
    });
    expect(names(sorted)).toEqual([
      "cc-10",
      "cc-2",
      "AmazonEC2",
      "(none)",
      "(untagged)",
      "Other",
    ]);
  });

  it("puts rows whose text value is missing last in both directions", () => {
    const columns: DataTableColumn<Row>[] = [
      {
        id: "label",
        header: "Label",
        kind: "text",
        value: (entry) => (entry.name === "" ? null : entry.name),
      },
      COST,
    ];
    const rows = [row("", 1), row("b", 2), row("", 3)];
    for (const desc of [false, true]) {
      const sorted = sortRows(columns, rows, { id: "label", desc });
      expect(sorted.map((entry) => entry.cost)).toEqual([2, 1, 3]);
    }
  });

  it("sorts normally when there is no text column", () => {
    const columns: DataTableColumn<Row>[] = [COST];
    const rows = [row("a", 1), row("b", 5), row("c", 3)];
    expect(sortRows(columns, rows, DESCENDING, { placeholderNames: PLACEHOLDER_NAMES })).toEqual([
      rows[1],
      rows[2],
      rows[0],
    ]);
  });

  it("keeps input order for equal numeric values", () => {
    const first = row("first", 5);
    const second = row("second", 5);
    const result = sortRows(COLUMNS, [first, second], DESCENDING);
    expect(result).toEqual([first, second]);
  });

  it("returns a copy when the sort id is unknown", () => {
    const result = sortRows(COLUMNS, UNSORTED, { id: "nope", desc: true });
    expect(result).not.toBe(UNSORTED);
    expect(names(result)).toEqual(names(UNSORTED));
  });
});

describe("computeTotals", () => {
  it("sums money and count columns and omits text and percent", () => {
    const totals = computeTotals(COLUMNS, [row("a", 1.5, 0.5, 2), row("b", 2.25, 0.25, 3)]);
    expect(totals).toEqual({ cost: 3.75, items: 5 });
    expect(totals).not.toHaveProperty("share");
    expect(totals).not.toHaveProperty("name");
  });

  it("ignores missing and non-finite values", () => {
    const totals = computeTotals(COLUMNS, [
      row("a", 10, 0.5, 1),
      row("b", null, 0.5, 2),
      row("c", Number.NaN, 0.5, 3),
    ]);
    expect(totals).toEqual({ cost: 10, items: 6 });
  });

  it("returns zero totals for no rows", () => {
    expect(computeTotals(COLUMNS, [])).toEqual({ cost: 0, items: 0 });
  });
});

describe("limitRows", () => {
  const rows = [1, 2, 3, 4, 5];

  it("returns every row without a limit or when expanded", () => {
    expect(limitRows(rows, undefined, false)).toEqual(rows);
    expect(limitRows(rows, 2, true)).toEqual(rows);
    expect(limitRows(rows, undefined, false)).not.toBe(rows);
  });

  it("returns the first limit rows, never more than the input", () => {
    expect(limitRows(rows, 2, false)).toEqual([1, 2]);
    expect(limitRows(rows, 99, false)).toEqual(rows);
  });

  it("treats zero and negative limits as no rows", () => {
    expect(limitRows(rows, 0, false)).toEqual([]);
    expect(limitRows(rows, -3, false)).toEqual([]);
  });
});

describe("nextSort", () => {
  it("flips direction when the same column is clicked again", () => {
    expect(nextSort({ id: "cost", desc: true }, "cost")).toEqual({ id: "cost", desc: false });
    expect(nextSort({ id: "cost", desc: false }, "cost")).toEqual({ id: "cost", desc: true });
  });

  it("starts a new column at its descFirst, defaulting to descending", () => {
    expect(nextSort({ id: "cost", desc: true }, "items")).toEqual({ id: "items", desc: true });
    expect(nextSort(null, "cost")).toEqual({ id: "cost", desc: true });
    expect(nextSort({ id: "cost", desc: true }, "name", false)).toEqual({
      id: "name",
      desc: false,
    });
  });
});

describe("rankingNameValue", () => {
  const accounts = { "111111111111": "Acme Production" };
  const accountLabelFor = (id: string) =>
    accounts[id as keyof typeof accounts] ? `${accounts[id as keyof typeof accounts]} (${id})` : id;

  it("keeps the account display label in ranking exports by default", () => {
    const columns: DataTableColumn<{ name: string }>[] = [
      {
        id: "name",
        header: "Account",
        kind: "text",
        value: (row) => rankingNameValue(row.name, accountLabelFor),
      },
    ];
    const csv = toCsvTable(columns, [{ name: "111111111111" }]);
    expect(csv.rows).toEqual([["Acme Production (111111111111)"]]);
  });

  it("exports the raw service code while the cell can show the short label", () => {
    const columns: DataTableColumn<{ name: string }>[] = [
      {
        id: "name",
        header: "Service",
        kind: "text",
        value: (row) => rankingNameValue(row.name, () => "EC2", true),
      },
    ];
    const csv = toCsvTable(columns, [{ name: "AmazonEC2" }]);
    expect(csv.rows).toEqual([["AmazonEC2"]]);
  });
});

describe("toCsvTable", () => {
  it("uses the column kinds for raw cells and currency-suffixed headers", () => {
    const table = toCsvTable(COLUMNS, [row("EC2", 1234.5678, 0.0421, 12)], "EUR");
    expect(table.header).toEqual(["name", "cost_eur", "share", "items"]);
    expect(table.rows).toEqual([["EC2", 1234.5678, 0.0421, 12]]);
  });

  it("leaves out columns marked as not exported", () => {
    const columns: DataTableColumn<Row>[] = [
      ...COLUMNS,
      { id: "trend", header: "Trend", kind: "text", value: () => null, exported: false },
    ];
    const table = toCsvTable(columns, [row("EC2", 1, 0.5, 2)]);
    expect(table.header).toEqual(["name", "cost_usd", "share", "items"]);
    expect(table.rows).toEqual([["EC2", 1, 0.5, 2]]);
  });

  it("keeps percent as a fraction and never rounds money", () => {
    const table = toCsvTable(COLUMNS, [row("S3", 0.004, 0.9999, 1)]);
    expect(table.rows[0]?.[1]).toBe(0.004);
    expect(table.rows[0]?.[2]).toBe(0.9999);
  });

  it("writes a missing numeric value as an empty cell", () => {
    const table = toCsvTable(COLUMNS, [row("Tax", null)]);
    expect(table.rows[0]?.[1]).toBeNull();
  });

  it("exports every row it is given, in order", () => {
    const rows = [row("a", 1), row("b", 2), row("c", 3)];
    expect(toCsvTable(COLUMNS, rows).rows.map((cells) => cells[0])).toEqual(["a", "b", "c"]);
  });
});
