import { describe, expect, it } from "vitest";

import {
  availableComparisons,
  comparisonCovered,
  comparisonOptions,
  comparisonRange,
  effectiveComparison,
  statusLabel,
  trendMovers,
} from "./movers";

const costs = (...pairs: Array<[string, number]>) => pairs.map(([name, cost]) => ({ name, cost }));

describe("comparisonRange", () => {
  it("is the equal-length period before the range", () => {
    expect(comparisonRange("previous", { from: "2026-09-01", to: "2026-09-30" })).toEqual({
      from: "2026-08-02",
      to: "2026-08-31",
    });
  });

  it("is the same dates a year earlier, 29 February landing on the 28th", () => {
    expect(comparisonRange("year", { from: "2026-03-01", to: "2026-03-31" })).toEqual({
      from: "2025-03-01",
      to: "2025-03-31",
    });
    expect(comparisonRange("year", { from: "2024-02-29", to: "2024-03-10" })).toEqual({
      from: "2023-02-28",
      to: "2023-03-10",
    });
  });

  it("is null for a span that is not a real range", () => {
    expect(comparisonRange("year", { from: "", to: "" })).toBeNull();
    expect(comparisonRange("previous", { from: "2026-02-01", to: "2026-01-01" })).toBeNull();
  });
});

describe("comparison coverage", () => {
  const range = { from: "2026-06-01", to: "2026-06-30" };

  it("covers a span that starts on or after the first day of the export", () => {
    expect(comparisonCovered({ from: "2025-06-01", to: "2025-06-30" }, "2025-06-01")).toBe(true);
    expect(comparisonCovered({ from: "2025-05-31", to: "2025-06-29" }, "2025-06-01")).toBe(false);
    expect(comparisonCovered(null, "2025-06-01")).toBe(false);
    expect(comparisonCovered({ from: "2025-06-01", to: "2025-06-30" }, null)).toBe(false);
  });

  it("offers last year only when the data goes back that far", () => {
    expect(availableComparisons(range, "2025-01-01")).toEqual(["previous", "year"]);
    expect(availableComparisons(range, "2025-12-01")).toEqual(["previous"]);
    expect(availableComparisons(range, "2026-06-01")).toEqual([]);
  });

  it("disables a choice the data does not cover, but never the default", () => {
    const disabled = (dateMin: string) =>
      comparisonOptions(range, dateMin).map((option) => [option.key, option.disabled]);
    expect(disabled("2025-01-01")).toEqual([["previous", false], ["year", false]]);
    expect(disabled("2026-06-01")).toEqual([["previous", false], ["year", true]]);
  });

  it("falls back to the previous period when last year is not covered", () => {
    expect(effectiveComparison("year", range, "2025-01-01")).toBe("year");
    expect(effectiveComparison("year", range, "2025-12-01")).toBe("previous");
    expect(effectiveComparison("previous", range, "2026-06-01")).toBe("previous");
  });
});

describe("trendMovers", () => {
  it("orders by absolute change and flags new and gone names", () => {
    const rows = trendMovers(
      costs(["EC2", 150], ["S3", 40], ["New", 30], ["Flat", 10]),
      costs(["EC2", 100], ["S3", 100], ["Old", 70], ["Flat", 10]),
    );
    expect(rows.map((row) => row.name)).toEqual(["Old", "S3", "EC2", "New"]);
    expect(rows.map((row) => row.status)).toEqual(["gone", null, null, "new"]);
    const byName = Object.fromEntries(rows.map((row) => [row.name, row]));
    expect(byName.EC2.changePct).toBeCloseTo(0.5);
    expect(byName.S3.changePct).toBeCloseTo(-0.6);
    expect(byName.Old.changePct).toBe(-1);
    expect(byName.New.changePct).toBeNull();
  });

  it("breaks equal changes by name and is empty when nothing changed", () => {
    expect(
      trendMovers(costs(["B", 10], ["A", 10]), costs(["A", 0], ["B", 0])).map((row) => row.name),
    ).toEqual(["A", "B"]);
    expect(trendMovers(costs(["A", 5]), costs(["A", 5]))).toEqual([]);
  });

  it("labels statuses", () => {
    expect(statusLabel("new")).toBe("New");
    expect(statusLabel("gone")).toBe("Gone");
    expect(statusLabel(null)).toBe("");
  });
});
