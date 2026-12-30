import { describe, expect, it } from "vitest";

import type { QueryResult } from "../data/source";
import type { FilterClause } from "../state/url";
import {
  ALL_PURCHASE_OPTIONS,
  PICKER_ROWS,
  PURCHASE_OPTIONS,
  activePurchaseOptions,
  buildMatrix,
  buildPurchaseKpi,
  instanceTypeChoices,
  selectedInstanceTypes,
  togglePurchaseOption,
} from "./model";

function clause(key: string, op: FilterClause["op"], values: string[]): FilterClause {
  return { key, op, values };
}

function result(overrides: Partial<QueryResult> = {}): QueryResult {
  return {
    measure: "net_amortized",
    currency: "USD",
    start: "2026-01-01",
    end: "2026-03-31",
    granularity: "none",
    columns: ["instance_type", "purchase_option", "cost", "usage_amount", "line_items"],
    rows: [],
    ranking: [],
    total: { cost: 0, line_items: 0 },
    folded: 0,
    ...overrides,
  };
}

describe("purchase option toggles", () => {
  it("treats no clause as all four options active", () => {
    expect(activePurchaseOptions([])).toEqual([...PURCHASE_OPTIONS]);
  });

  it("derives the active options from not_in and in clauses", () => {
    expect(activePurchaseOptions([clause("purchase_option", "not_in", ["Spot"])])).toEqual([
      "On-Demand",
      "Reserved",
      "Savings Plan",
    ]);
    expect(activePurchaseOptions([clause("purchase_option", "in", ["On-Demand", "Other"])])).toEqual([
      "On-Demand",
    ]);
    expect(
      activePurchaseOptions([
        clause("purchase_option", "in", ["On-Demand", "Reserved"]),
        clause("purchase_option", "not_in", ["Reserved"]),
      ]),
    ).toEqual(["On-Demand"]);
  });

  it("toggles off into a not_in clause that leaves Other alone", () => {
    expect(togglePurchaseOption([], "On-Demand")).toEqual([
      clause("purchase_option", "not_in", ["On-Demand"]),
    ]);
    expect(togglePurchaseOption([clause("purchase_option", "not_in", ["Spot"])], "Reserved")).toEqual([
      clause("purchase_option", "not_in", ["Reserved", "Spot"]),
    ]);
  });

  it("removes the clause once all four are active again", () => {
    expect(
      togglePurchaseOption([clause("purchase_option", "not_in", ["On-Demand"])], "On-Demand"),
    ).toEqual([]);
  });

  it("keeps every option off as a not_in of all four, and preserves other clauses", () => {
    const filters = [
      clause("region", "in", ["eu-west-1"]),
      clause("purchase_option", "in", ["On-Demand"]),
    ];
    const next = togglePurchaseOption(filters, "On-Demand");

    expect(next).toEqual([
      clause("region", "in", ["eu-west-1"]),
      clause("purchase_option", "not_in", ["On-Demand", "Reserved", "Savings Plan", "Spot"]),
    ]);
    expect(filters).toEqual([
      clause("region", "in", ["eu-west-1"]),
      clause("purchase_option", "in", ["On-Demand"]),
    ]);
  });

  it("toggling an option onto an in clause writes the excluded remainder", () => {
    expect(
      togglePurchaseOption([clause("purchase_option", "in", ["On-Demand"])], "Reserved"),
    ).toEqual([clause("purchase_option", "not_in", ["Savings Plan", "Spot"])]);
  });
});

describe("selectedInstanceTypes", () => {
  it("reads in values and drops the scope's (none) placeholder", () => {
    expect(
      selectedInstanceTypes([
        clause("instance_type", "in", ["t3.micro", "(none)", "m5.large"]),
        clause("instance_type", "not_in", ["c5.large"]),
      ]),
    ).toEqual(["m5.large", "t3.micro"]);
    expect(selectedInstanceTypes([clause("instance_type", "not_in", ["t3.micro"])])).toEqual([]);
  });
});

describe("instanceTypeChoices", () => {
  const types = (...pairs: Array<[string, number]>) =>
    result({
      columns: ["instance_type", "cost"],
      rows: pairs,
      ranking: pairs.map(([name]) => name).sort(),
    });

  it("lists the types by their own cost, whatever the dataset ranking says", () => {
    expect(instanceTypeChoices(types(["c5.large", 5], ["m5.large", 9]), "", [])).toEqual({
      rows: [{ value: "m5.large", cost: 9 }, { value: "c5.large", cost: 5 }],
      more: false,
    });
  });

  it("searches without regard to case, and keeps ticked types the search or scope leaves out", () => {
    const { rows } = instanceTypeChoices(types(["c5.large", 5], ["m5.large", 9]), "M5", [
      "db.r5.large",
      "m5.large",
    ]);
    expect(rows).toEqual([{ value: "db.r5.large", cost: 0 }, { value: "m5.large", cost: 9 }]);
  });

  it("says when more types match than it lists", () => {
    const many = types(
      ...Array.from({ length: PICKER_ROWS + 1 }, (_, i): [string, number] => [`t${i}`, i]),
    );
    const { rows, more } = instanceTypeChoices(many, "", []);
    expect(rows).toHaveLength(PICKER_ROWS);
    expect(more).toBe(true);
    expect(instanceTypeChoices(many, "t100", []).more).toBe(false);
  });

  it("is empty before the answer arrives", () => {
    expect(instanceTypeChoices(undefined, "", [])).toEqual({ rows: [], more: false });
  });
});

describe("buildPurchaseKpi", () => {
  const kpiResult = result({
    columns: ["purchase_option", "cost", "usage_amount", "line_items"],
    rows: [
      ["On-Demand", 60, 1, 1],
      ["Savings Plan", 30, 1, 1],
      ["Spot", 10, 1, 1],
      ["Other", 0, 1, 1],
    ],
    total: { cost: 100, line_items: 4 },
  });

  it("totals spend and gives each present option its amount and share in canonical order", () => {
    const kpi = buildPurchaseKpi(kpiResult);

    expect(kpi.total).toBe(100);
    expect(kpi.options).toEqual([
      { name: "On-Demand", cost: 60, share: 0.6 },
      { name: "Savings Plan", cost: 30, share: 0.3 },
      { name: "Spot", cost: 10, share: 0.1 },
      { name: "Other", cost: 0, share: 0 },
    ]);
  });

  it("keeps unknown option values after the canonical ones", () => {
    const kpi = buildPurchaseKpi(
      result({
        columns: ["purchase_option", "cost", "usage_amount", "line_items"],
        rows: [
          ["Future Option", 5, 1, 1],
          ["On-Demand", 15, 1, 1],
        ],
        total: { cost: 20, line_items: 2 },
      }),
    );

    expect(kpi.options.map((option) => option.name)).toEqual(["On-Demand", "Future Option"]);
  });

  it("uses zero shares and a summed total when the total is missing", () => {
    const kpi = buildPurchaseKpi(
      result({
        columns: ["purchase_option", "cost", "usage_amount", "line_items"],
        rows: [["On-Demand", 0, 1, 1]],
        total: { cost: 0, line_items: 1 },
      }),
    );

    expect(kpi.options).toEqual([{ name: "On-Demand", cost: 0, share: 0 }]);
  });

  it("returns no option rows when the query has no purchase_option column", () => {
    expect(buildPurchaseKpi(result({ rows: [] }))).toEqual({ total: 0, options: [] });
    expect(ALL_PURCHASE_OPTIONS).toHaveLength(5);
  });
});

describe("buildMatrix", () => {
  const matrixResult = result({
    rows: [
      ["m5.large", "On-Demand", 40, 1, 2],
      ["m5.large", "Reserved", 20, 1, 1],
      ["m5.large", "On-Demand", 10, 1, 1],
      ["t3.micro", "Spot", 100, 1, 1],
      ["(none)", "On-Demand", 500, 1, 1],
    ],
    total: { cost: 670, line_items: 6 },
  });

  it("pivots pairs into instance-type rows and canonical option columns", () => {
    const matrix = buildMatrix(matrixResult);

    expect(matrix.options).toEqual(["On-Demand", "Reserved", "Spot"]);
    expect(matrix.rows).toEqual([
      {
        instance_type: "t3.micro",
        values: { "On-Demand": 0, Reserved: 0, Spot: 100 },
        total: 100,
      },
      {
        instance_type: "m5.large",
        values: { "On-Demand": 50, Reserved: 20, Spot: 0 },
        total: 70,
      },
      {
        instance_type: "(none)",
        values: { "On-Demand": 500, Reserved: 0, Spot: 0 },
        total: 500,
      },
    ]);
    expect(matrix.total).toBe(670);
  });

  it("returns an empty matrix for an empty result", () => {
    expect(buildMatrix(result({ rows: [], total: { cost: 0, line_items: 0 } }))).toEqual({
      options: [],
      rows: [],
      total: 0,
    });
  });
});
