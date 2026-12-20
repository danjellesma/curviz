import { describe, expect, it } from "vitest";

import type { Meta } from "../data/source";
import { normalizeSpec } from "../data/pivot";
import { buildSpec } from "./spec";
import { defaultState } from "./url";
import type { FilterClause, ViewState } from "./url";

function meta(overrides: Partial<Meta> = {}): Meta {
  return {
    currency: "USD",
    files: 3,
    warnings: [],
    tag_keys: ["team", "env"],
    measures: ["unblended", "net", "amortized", "net_amortized"],
    date_min: "2026-01-01",
    date_max: "2026-12-31",
    ...overrides,
  };
}

/** A default view for `meta()`, with individual fields replaced. */
function view(overrides: Partial<ViewState> = {}): ViewState {
  return { ...defaultState(meta()), ...overrides };
}

function clause(key: string, op: FilterClause["op"], values: string[]): FilterClause {
  return { key, op, values };
}

describe("buildSpec", () => {
  it("resolves a preset range against date_max", () => {
    const spec = buildSpec(view({ range: { preset: "last_3m" } }), meta());

    expect(spec.start).toBe("2026-10-01");
    expect(spec.end).toBe("2026-12-31");
  });

  it("resolves every preset against the export, not today", () => {
    const data = meta({ date_min: "2025-02-01", date_max: "2026-01-15" });

    expect(buildSpec(view({ range: { preset: "mtd" } }), data)).toMatchObject({
      start: "2026-01-01",
      end: "2026-01-15",
    });
    expect(buildSpec(view({ range: { preset: "all" } }), data)).toMatchObject({
      start: "2025-02-01",
      end: "2026-01-15",
    });
  });

  it("passes a custom range through", () => {
    const spec = buildSpec(view({ range: { from: "2026-07-01", to: "2026-09-30" } }), meta());

    expect(spec.start).toBe("2026-07-01");
    expect(spec.end).toBe("2026-09-30");
  });

  it("leaves start and end out for an export with no dates", () => {
    const spec = buildSpec(view(), meta({ date_min: null, date_max: null }));

    expect("start" in spec).toBe(false);
    expect("end" in spec).toBe(false);
  });

  it("keeps both toggles on by default, omitting them from the key", () => {
    const spec = buildSpec(view(), meta());

    expect("include_credits" in spec).toBe(false);
    expect("include_marketplace" in spec).toBe(false);
  });

  it("writes a toggle only when it is off", () => {
    const both = buildSpec(view({ includeCredits: false, includeMarketplace: false }), meta());
    const one = buildSpec(view({ includeCredits: false }), meta());

    expect(both.include_credits).toBe(false);
    expect(both.include_marketplace).toBe(false);
    expect(one.include_credits).toBe(false);
    expect("include_marketplace" in one).toBe(false);
  });

  it("lets the global measure, range and filters beat the partial spec", () => {
    const state = view({
      measure: "unblended",
      range: { preset: "ytd" },
      filters: [clause("service", "in", ["AmazonEC2"])],
    });

    const spec = buildSpec(state, meta(), {
      measure: "net",
      start: "2020-01-01",
      end: "2020-01-02",
      filters: [clause("region", "in", ["eu-west-1"])],
    });

    expect(spec.measure).toBe("unblended");
    expect(spec.start).toBe("2026-01-01");
    expect(spec.end).toBe("2026-12-31");
    expect(spec.filters).toEqual([clause("service", "in", ["AmazonEC2"])]);
  });

  it("leaves the per-tab fields to the partial spec", () => {
    const spec = buildSpec(view(), meta(), {
      group_by: ["service", "region"],
      granularity: "day",
      top_n: 5,
      rank_over: "selection",
      source: "resources",
    });

    expect(spec.group_by).toEqual(["service", "region"]);
    expect(spec.granularity).toBe("day");
    expect(spec.top_n).toBe(5);
    expect(spec.rank_over).toBe("selection");
    expect(spec.source).toBe("resources");
  });

  it("omits the partial defaults", () => {
    const spec = buildSpec(view(), meta(), {
      granularity: "none",
      rank_over: "dataset",
      source: "daily",
      top_n: null,
    });

    expect("granularity" in spec).toBe(false);
    expect("rank_over" in spec).toBe(false);
    expect("source" in spec).toBe(false);
    expect("top_n" in spec).toBe(false);
    expect("group_by" in spec).toBe(false);
  });

  it("omits an empty filter list and canonicalises the rest", () => {
    expect("filters" in buildSpec(view(), meta())).toBe(false);

    const spec = buildSpec(
      view({ filters: [clause("service", "in", ["b", "a", "b"])] }),
      meta(),
    );
    expect(spec.filters).toEqual([clause("service", "in", ["a", "b"])]);
  });

  it("is normalised, so it is a stable cache key", () => {
    const spec = buildSpec(
      view({ filters: [clause("service", "in", ["b", "a"])] }),
      meta(),
      { group_by: ["service"], granularity: "week", top_n: 3 },
    );

    expect(normalizeSpec(spec)).toEqual(spec);
  });

  it("does not mutate the state it reads", () => {
    const state = view({
      filters: [clause("service", "in", ["b", "a"])],
      explorer: { groupBy: ["service"], granularity: "day", chart: "line" },
    });
    const snapshot = structuredClone(state);

    buildSpec(state, meta(), { group_by: ["service"], granularity: "day" });

    expect(state).toEqual(snapshot);
  });
});
