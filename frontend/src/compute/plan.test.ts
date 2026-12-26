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

describe("scopeFilters", () => {
  it("adds service in AmazonEC2 and instance_type not_in (none)", () => {
    expect(scopeFilters([])).toEqual([
      clause("service", "in", [EC2_SERVICE]),
      clause("instance_type", "not_in", [NO_INSTANCE_TYPE]),
    ]);
  });

  it("keeps other global filters and does not mutate its input", () => {
    const filters = [clause("region", "in", ["eu-west-1"]), clause("tag:team", "in", ["web"])];
    const snapshot = structuredClone(filters);

    const scoped = scopeFilters(filters);

    expect(scoped).toEqual([
      ...snapshot,
      clause("service", "in", [EC2_SERVICE]),
      clause("instance_type", "not_in", [NO_INSTANCE_TYPE]),
    ]);
    expect(filters).toEqual(snapshot);
  });

  it("narrows a global instance_type in clause to the scope and its exclusions", () => {
    expect(
      scopeFilters([
        clause("instance_type", "in", ["t3.micro", "m5.large", "(none)"]),
        clause("instance_type", "not_in", ["t3.micro"]),
      ]),
    ).toEqual([
      clause("instance_type", "in", ["m5.large"]),
      clause("service", "in", [EC2_SERVICE]),
    ]);
  });

  it("unions a global instance_type not_in with (none)", () => {
    expect(scopeFilters([clause("instance_type", "not_in", ["t3.micro"])])).toEqual([
      clause("instance_type", "not_in", ["(none)", "t3.micro"]),
      clause("service", "in", [EC2_SERVICE]),
    ]);
  });

  it("keeps a service filter that still contains EC2, and replaces one that does not", () => {
    expect(scopeFilters([clause("service", "in", ["AmazonEC2", "AmazonS3"])])).toEqual([
      clause("service", "in", [EC2_SERVICE]),
      clause("instance_type", "not_in", [NO_INSTANCE_TYPE]),
    ]);

    // A global filter to S3 cannot match an EC2 scope: the query must return no rows.
    expect(scopeFilters([clause("service", "in", ["AmazonS3"])])).toEqual([
      clause("service", "in", [EC2_SERVICE]),
      clause("instance_type", "in", [NO_MATCH_VALUE]),
    ]);
  });

  it("treats an exclusion of EC2 or an empty instance_type intersection as no match", () => {
    expect(scopeFilters([clause("service", "not_in", ["AmazonEC2"])])).toEqual([
      clause("service", "in", [EC2_SERVICE]),
      clause("instance_type", "in", [NO_MATCH_VALUE]),
    ]);
    expect(scopeFilters([clause("instance_type", "in", ["(none)"])])).toEqual([
      clause("instance_type", "in", [NO_MATCH_VALUE]),
      clause("service", "in", [EC2_SERVICE]),
    ]);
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
      clause("service", "in", [EC2_SERVICE]),
      clause("instance_type", "not_in", ["(none)"]),
    ]);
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

  it("never leaves an instance_type in filter beside the scope not_in (server ORs one key)", () => {
    const plan = buildComputePlan(
      view({
        filters: [clause("instance_type", "in", ["m5.large", "(none)"])],
        range: { from: "2026-01-01", to: "2026-01-30" },
      }),
      meta(),
    );
    const spec = buildSpec(plan.scopedState, meta(), plan.series);

    expect(spec.filters?.filter((entry) => entry.key === "instance_type")).toEqual([
      clause("instance_type", "in", ["m5.large"]),
    ]);
    expect(spec.filters?.filter((entry) => entry.key === "service")).toEqual([
      clause("service", "in", [EC2_SERVICE]),
    ]);
  });
});
