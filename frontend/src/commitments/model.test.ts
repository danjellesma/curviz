import { describe, expect, it } from "vitest";

import type { CommitmentsResult, Meta } from "../data/source";
import { defaultState } from "../state/url";
import {
  buildCommitmentsSpec,
  commitmentGranularity,
  coverageBars,
  coverageRows,
  ignoredFiltersNote,
  utilizationLines,
} from "./model";

const FIG = {
  covered_on_demand_cost: 0,
  effective_cost: 0,
  net_effective_cost: 0,
  unused_cost: 0,
  commitment: 0,
  savings: 0,
  net_savings: 0,
};

function result(overrides: Partial<CommitmentsResult>): CommitmentsResult {
  return {
    currency: "USD",
    start: null,
    end: null,
    granularity: "day",
    kinds: ["savings_plan", "reservation"],
    filters_ignored: [],
    coverage_available: true,
    savings_available: true,
    total: { kind: "all", ...FIG, utilization: null, eligible_on_demand_cost: null, coverage: null },
    by_kind: [],
    series: [],
    coverage_by_service: [],
    commitments: [],
    commitments_more: false,
    ...overrides,
  };
}

describe("commitmentGranularity", () => {
  it("picks day, week or month by the span", () => {
    expect(commitmentGranularity("2026-01-01", "2026-02-15")).toBe("day");
    expect(commitmentGranularity("2026-01-01", "2026-06-30")).toBe("week");
    expect(commitmentGranularity("2025-07-01", "2026-06-30")).toBe("month");
  });
});

describe("buildCommitmentsSpec", () => {
  const meta: Meta = {
    currency: "USD",
    files: 1,
    warnings: [],
    tag_keys: [],
    measures: ["net_amortized"],
    date_min: "2026-01-01",
    date_max: "2026-03-31",
  };
  const state = {
    ...defaultState(meta),
    range: { from: "2026-01-01", to: "2026-03-31" },
    filters: [{ key: "service", op: "in" as const, values: ["AmazonEC2"] }],
    includeCredits: false,
  };

  it("keeps the range, filters and granularity, and drops the measure and toggles", () => {
    const spec = buildCommitmentsSpec(state, meta);
    expect(spec.start).toBe("2026-01-01");
    expect(spec.end).toBe("2026-03-31");
    expect(spec.filters).toEqual([{ key: "service", op: "in", values: ["AmazonEC2"] }]);
    expect(spec.granularity).toBe("week");
    expect(spec.measure).toBeUndefined();
    expect(spec.include_credits).toBeUndefined();
  });
});

describe("ignoredFiltersNote", () => {
  it("is null when nothing was ignored", () => {
    expect(ignoredFiltersNote([])).toBeNull();
  });

  it("names the ignored keys readably", () => {
    const note = ignoredFiltersNote(["usage_type", "tag:team"]);
    expect(note).toContain("usage type, tag team");
    expect(note).toContain("Service, account and region");
  });
});

describe("utilizationLines", () => {
  it("aligns every kind to the union of periods, with null for a missing one", () => {
    const row = (period: string, kind: "savings_plan" | "reservation", utilization: number | null) => ({
      period,
      kind,
      ...FIG,
      utilization,
    });
    const { periods, lines } = utilizationLines(
      result({
        series: [
          row("2026-02-01", "savings_plan", 0.9),
          row("2026-01-01", "savings_plan", 0.8),
          row("2026-02-01", "reservation", 1),
        ],
      }),
    );
    expect(periods).toEqual(["2026-01-01", "2026-02-01"]);
    expect(lines).toEqual([
      { kind: "savings_plan", values: [0.8, 0.9] },
      { kind: "reservation", values: [null, 1] },
    ]);
  });

  it("is empty without series", () => {
    expect(utilizationLines(result({})).periods).toEqual([]);
  });
});

describe("coverage", () => {
  const rows = result({
    coverage_by_service: [
      { service: "A", covered_on_demand_cost: 10, eligible_on_demand_cost: 90, coverage: 0.1 },
      { service: "B", covered_on_demand_cost: 80, eligible_on_demand_cost: 20, coverage: 0.8 },
      { service: "C", covered_on_demand_cost: 0, eligible_on_demand_cost: 0, coverage: null },
      { service: "D", covered_on_demand_cost: 1, eligible_on_demand_cost: 0, coverage: 1 },
    ],
  });

  it("maps the endpoint rows", () => {
    expect(coverageRows(rows)[0]).toEqual({ service: "A", covered: 10, eligible: 90, coverage: 0.1 });
  });

  it("drops services with no ratio, keeps the biggest, orders by coverage", () => {
    expect(coverageBars(coverageRows(rows)).map((r) => r.service)).toEqual(["D", "B", "A"]);
    expect(coverageBars(coverageRows(rows), 2).map((r) => r.service)).toEqual(["B", "A"]);
  });
});
