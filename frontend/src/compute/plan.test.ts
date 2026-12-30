import { describe, expect, it } from "vitest";

import type { Meta } from "../data/source";
import { buildSpec } from "../state/spec";
import { defaultState } from "../state/url";
import type { FilterClause, ViewState } from "../state/url";
import {
  COMPUTE_SERIES,
  EC2_SERVICE,
  NO_INSTANCE_TYPE,
  NO_MATCH_VALUE,
  buildComputePlan,
  scopeFilters,
} from "./plan";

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

function clause(key: string, op: FilterClause["op"], values: string[]): FilterClause {
  return { key, op, values };
}

/** Whether a row passes `filters`, by the server's rule: AND, with one key's `in` values added up. */
function keeps(filters: FilterClause[], row: Record<string, string>): boolean {
  return [...new Set(filters.map((entry) => entry.key))].every((key) => {
    const own = filters.filter((entry) => entry.key === key);
    const has = (op: FilterClause["op"]) =>
      own.some((entry) => entry.op === op && entry.values.includes(row[key]));
    return !has("not_in") && (own.every((entry) => entry.op === "not_in") || has("in"));
  });
}

describe("scopeFilters", () => {
  const SERVICES = [EC2_SERVICE, "AmazonS3", "AmazonRDS"];
  const TYPES = ["m5.large", "t3.micro", NO_INSTANCE_TYPE];
  const ROWS = SERVICES.flatMap((service) =>
    TYPES.map((instance_type) => ({ service, instance_type, region: "eu-west-1" })),
  );
  const EC2 = clause("service", "in", [EC2_SERVICE]);
  const HAS_TYPE = clause("instance_type", "not_in", [NO_INSTANCE_TYPE]);

  it("adds service in AmazonEC2 and instance_type not_in (none)", () => {
    expect(scopeFilters([])).toEqual([HAS_TYPE, EC2]);
  });

  it("keeps other global filters and does not mutate its input", () => {
    const filters = [clause("region", "in", ["eu-west-1"]), clause("tag:team", "in", ["web"])];
    const snapshot = structuredClone(filters);

    expect(scopeFilters(filters)).toEqual([HAS_TYPE, snapshot[0], EC2, snapshot[1]]);
    expect(filters).toEqual(snapshot);
  });

  it("replaces a service filter: EC2 when it was among the picks, else a value no row has", () => {
    expect(scopeFilters([clause("service", "in", ["AmazonEC2", "AmazonS3"])])).toEqual([
      HAS_TYPE,
      EC2,
    ]);
    expect(scopeFilters([clause("service", "in", ["AmazonS3"])])).toEqual([
      HAS_TYPE,
      clause("service", "in", [NO_MATCH_VALUE]),
    ]);
  });

  it.each<[string, FilterClause[]]>([
    ["no filter", []],
    ["EC2 and another service", [clause("service", "in", [EC2_SERVICE, "AmazonS3"])]],
    ["another service only", [clause("service", "in", ["AmazonS3"])]],
    ["EC2 excluded", [clause("service", "not_in", [EC2_SERVICE])]],
    ["another service excluded", [clause("service", "not_in", ["AmazonS3"])]],
    [
      "EC2 included and excluded",
      [clause("service", "in", [EC2_SERVICE]), clause("service", "not_in", [EC2_SERVICE])],
    ],
    ["a type", [clause("instance_type", "in", ["m5.large", NO_INSTANCE_TYPE])]],
    ["only the placeholder type", [clause("instance_type", "in", [NO_INSTANCE_TYPE])]],
    ["a type excluded", [clause("instance_type", "not_in", ["t3.micro"])]],
    [
      "types included and excluded",
      [
        clause("instance_type", "in", ["m5.large", "t3.micro"]),
        clause("instance_type", "not_in", ["t3.micro"]),
      ],
    ],
  ])("keeps exactly the rows in both the user's filters and the scope: %s", (_name, filters) => {
    const inBoth = ROWS.filter(
      (row) => keeps(filters, row) && keeps([EC2], row) && keeps([HAS_TYPE], row),
    );
    expect(ROWS.filter((row) => keeps(scopeFilters(filters), row))).toEqual(inBoth);
  });
});

describe("buildComputePlan", () => {
  it("builds the three scoped queries for the default instance_type grouping", () => {
    const state = view({ range: { from: "2026-01-01", to: "2026-03-31" } });
    const plan = buildComputePlan(state, meta());

    expect(plan.groupBy).toBe("instance_type");
    expect(plan.granularity).toBe("month");
    expect(plan.kpi).toEqual({ group_by: ["purchase_option"] });
    expect(plan.series).toEqual({
      group_by: ["instance_type"],
      granularity: "month",
      top_n: COMPUTE_SERIES,
      rank_over: "dataset",
      rank_filters: scopeFilters([]),
    });
    expect(plan.matrix).toEqual({ group_by: ["instance_type", "purchase_option"] });
  });

  it("ranks inside the tab's scope, whatever the user filters by", () => {
    const plan = buildComputePlan(
      view({ filters: [clause("instance_type", "in", ["m5.large"])] }),
      meta(),
    );
    expect(plan.series.rank_filters).toEqual([
      clause("instance_type", "not_in", ["(none)"]),
      clause("service", "in", [EC2_SERVICE]),
    ]);
  });

  it("asks for the picker's types under the tab's scope, without the picker's own filter", () => {
    const { instanceTypes } = buildComputePlan(
      view({
        measure: "unblended",
        range: { from: "2026-01-01", to: "2026-03-31" },
        filters: [
          clause("instance_type", "in", ["m5.large"]),
          clause("instance_type", "not_in", ["t3.micro"]),
          clause("region", "in", ["eu-west-1"]),
        ],
      }),
      meta(),
    );
    expect(instanceTypes).toEqual({
      group_by: ["instance_type"],
      measure: "unblended",
      start: "2026-01-01",
      end: "2026-03-31",
      filters: [
        clause("instance_type", "not_in", [NO_INSTANCE_TYPE]),
        clause("region", "in", ["eu-west-1"]),
        clause("service", "in", [EC2_SERVICE]),
      ],
    });
  });

  it("uses the compute group-by key from the view state", () => {
    const plan = buildComputePlan(
      view({
        range: { from: "2026-01-01", to: "2026-01-30" },
        compute: { groupBy: "purchase_option" },
      }),
      meta(),
    );

    expect(plan.groupBy).toBe("purchase_option");
    expect(plan.granularity).toBe("day");
    expect(plan.series.group_by).toEqual(["purchase_option"]);
  });

  it("merges the scope into the global range, measure and filters via buildSpec", () => {
    const state = view({
      measure: "unblended",
      filters: [
        clause("region", "in", ["eu-west-1"]),
        clause("purchase_option", "not_in", ["Spot"]),
      ],
      includeCredits: false,
    });
    const plan = buildComputePlan(state, meta());
    const spec = buildSpec(plan.scopedState, meta(), plan.kpi);

    expect(spec.measure).toBe("unblended");
    expect(spec.start).toBe("2026-10-01");
    expect(spec.end).toBe("2026-12-31");
    expect(spec.include_credits).toBe(false);
    expect(spec.filters).toEqual([
      clause("instance_type", "not_in", [NO_INSTANCE_TYPE]),
      clause("purchase_option", "not_in", ["Spot"]),
      clause("region", "in", ["eu-west-1"]),
      clause("service", "in", [EC2_SERVICE]),
    ]);
  });

  it("narrows a picked instance type by the scope's exclusion", () => {
    const plan = buildComputePlan(
      view({
        filters: [clause("instance_type", "in", ["m5.large", "(none)"])],
        range: { from: "2026-01-01", to: "2026-01-30" },
      }),
      meta(),
    );
    const spec = buildSpec(plan.scopedState, meta(), plan.series);

    expect(spec.filters?.filter((entry) => entry.key === "instance_type")).toEqual([
      clause("instance_type", "in", ["(none)", "m5.large"]),
      clause("instance_type", "not_in", ["(none)"]),
    ]);
    expect(spec.filters?.filter((entry) => entry.key === "service")).toEqual([
      clause("service", "in", [EC2_SERVICE]),
    ]);
  });
});
