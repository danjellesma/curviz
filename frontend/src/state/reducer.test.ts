import { describe, expect, it } from "vitest";

import type { Meta } from "../data/source";
import { viewStateReducer } from "./reducer";
import type { ViewAction } from "./reducer";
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

/** Freeze everything a state nests, so a mutation would throw in the reducer's tests. */
function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const nested of Object.values(value)) deepFreeze(nested);
    Object.freeze(value);
  }
  return value;
}

describe("hydrate", () => {
  it("adopts the decoded state as given", () => {
    const decoded = view({ tab: "tags", range: { preset: "all" } });

    expect(viewStateReducer(view(), { type: "hydrate", state: decoded })).toBe(decoded);
  });
});

describe("single-field setters", () => {
  it("replaces the tab, the range and the measure", () => {
    const state = view();

    expect(viewStateReducer(state, { type: "setTab", tab: "explorer" }).tab).toBe("explorer");
    expect(
      viewStateReducer(state, { type: "setRange", range: { preset: "ytd" } }).range,
    ).toEqual({ preset: "ytd" });
    expect(
      viewStateReducer(state, { type: "setRange", range: { from: "2026-02-01", to: "2026-02-28" } })
        .range,
    ).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(viewStateReducer(state, { type: "setMeasure", measure: "unblended" }).measure).toBe(
      "unblended",
    );
  });

  it("returns the same state for an equal value", () => {
    const state = view({ tab: "explorer", range: { preset: "ytd" }, measure: "unblended" });

    expect(viewStateReducer(state, { type: "setTab", tab: "explorer" })).toBe(state);
    expect(viewStateReducer(state, { type: "setRange", range: { preset: "ytd" } })).toBe(state);
    expect(viewStateReducer(state, { type: "setMeasure", measure: "unblended" })).toBe(state);
  });

  it("treats an equal custom range as no change, even from a new object", () => {
    const state = view({ range: { from: "2026-07-01", to: "2026-09-30" } });

    expect(
      viewStateReducer(state, {
        type: "setRange",
        range: { from: "2026-07-01", to: "2026-09-30" },
      }),
    ).toBe(state);
  });

  it("replaces a custom range with a preset and back", () => {
    const state = view({ range: { from: "2026-07-01", to: "2026-09-30" } });

    expect(
      viewStateReducer(state, { type: "setRange", range: { preset: "last_3m" } }).range,
    ).toEqual({ preset: "last_3m" });
  });
});

describe("addFilter", () => {
  it("appends a canonical clause: empty values dropped, deduplicated, sorted", () => {
    const next = viewStateReducer(view(), {
      type: "addFilter",
      filter: clause("service", "in", ["b", "a", "b", ""]),
    });

    expect(next.filters).toEqual([clause("service", "in", ["a", "b"])]);
  });

  it("upserts by key and op, in place", () => {
    const state = view({
      filters: [clause("service", "in", ["AmazonS3"]), clause("region", "in", ["us-east-1"])],
    });

    const next = viewStateReducer(state, {
      type: "addFilter",
      filter: clause("service", "in", ["AmazonEC2"]),
    });

    expect(next).not.toBe(state);
    expect(next.filters).toEqual([
      clause("service", "in", ["AmazonEC2"]),
      clause("region", "in", ["us-east-1"]),
    ]);
  });

  it("appends a clause on the same key with the other op", () => {
    const state = view({ filters: [clause("service", "in", ["AmazonEC2"])] });

    const next = viewStateReducer(state, {
      type: "addFilter",
      filter: clause("service", "not_in", ["AmazonS3"]),
    });

    expect(next.filters).toEqual([
      clause("service", "in", ["AmazonEC2"]),
      clause("service", "not_in", ["AmazonS3"]),
    ]);
  });

  it("returns the same state for an equal canonical clause", () => {
    const state = view({ filters: [clause("service", "in", ["a", "b"])] });

    const next = viewStateReducer(state, {
      type: "addFilter",
      filter: clause("service", "in", ["b", "a", "a"]),
    });

    expect(next).toBe(state);
  });

  it("ignores a clause with no non-empty value", () => {
    const state = view();

    expect(
      viewStateReducer(state, { type: "addFilter", filter: clause("service", "in", []) }),
    ).toBe(state);
    expect(
      viewStateReducer(state, { type: "addFilter", filter: clause("service", "in", ["", ""]) }),
    ).toBe(state);
  });
});

describe("removeFilter", () => {
  const state = view({
    filters: [
      clause("service", "in", ["AmazonEC2"]),
      clause("region", "in", ["us-east-1"]),
      clause("service", "not_in", ["AmazonS3"]),
    ],
  });

  it("drops every clause for a key when no op is given", () => {
    expect(viewStateReducer(state, { type: "removeFilter", key: "service" }).filters).toEqual([
      clause("region", "in", ["us-east-1"]),
    ]);
  });

  it("drops only the (key, op) clause when an op is given", () => {
    expect(
      viewStateReducer(state, { type: "removeFilter", key: "service", op: "in" }).filters,
    ).toEqual([
      clause("region", "in", ["us-east-1"]),
      clause("service", "not_in", ["AmazonS3"]),
    ]);
  });

  it("returns the same state when nothing matches", () => {
    const empty = view();

    expect(viewStateReducer(state, { type: "removeFilter", key: "account" })).toBe(state);
    expect(viewStateReducer(empty, { type: "removeFilter", key: "service", op: "in" })).toBe(
      empty,
    );
  });
});

describe("replaceFilters", () => {
  it("canonicalises every clause, drops the empty ones and keeps the given order", () => {
    const next = viewStateReducer(view(), {
      type: "replaceFilters",
      filters: [
        clause("tag:team", "in", ["b", "a", "a"]),
        clause("service", "in", ["", ""]),
        clause("region", "not_in", ["us-east-1", "us-west-1"]),
      ],
    });

    expect(next.filters).toEqual([
      clause("tag:team", "in", ["a", "b"]),
      clause("region", "not_in", ["us-east-1", "us-west-1"]),
    ]);
  });

  it("returns the same state for an equal canonical list", () => {
    const state = view({
      filters: [clause("service", "in", ["a", "b"]), clause("region", "not_in", ["us-east-1"])],
    });

    const next = viewStateReducer(state, {
      type: "replaceFilters",
      filters: [
        clause("service", "in", ["b", "a"]),
        clause("region", "not_in", ["us-east-1", "us-east-1"]),
      ],
    });

    expect(next).toBe(state);
  });

  it("clears the filters when given nothing", () => {
    expect(
      viewStateReducer(view({ filters: [clause("service", "in", ["a"])] }), {
        type: "replaceFilters",
        filters: [],
      }).filters,
    ).toEqual([]);
  });
});

describe("setToggles", () => {
  it("sets only the fields that are present", () => {
    const state = view();

    const next = viewStateReducer(state, { type: "setToggles", includeCredits: false });
    expect(next.includeCredits).toBe(false);
    expect(next.includeMarketplace).toBe(true);

    const both = viewStateReducer(state, {
      type: "setToggles",
      includeCredits: false,
      includeMarketplace: false,
    });
    expect(both.includeCredits).toBe(false);
    expect(both.includeMarketplace).toBe(false);
  });

  it("returns the same state for equal values or an empty action", () => {
    const state = view({ includeCredits: false });

    expect(viewStateReducer(state, { type: "setToggles", includeCredits: false })).toBe(state);
    expect(viewStateReducer(state, { type: "setToggles", includeMarketplace: true })).toBe(state);
    expect(viewStateReducer(state, { type: "setToggles" })).toBe(state);
  });
});

describe("setExplorer", () => {
  it("shallow-merges the partial, keeping the other fields", () => {
    const next = viewStateReducer(view(), {
      type: "setExplorer",
      explorer: { groupBy: ["service", "region"], granularity: "day" },
    });

    expect(next.explorer).toEqual({
      groupBy: ["service", "region"],
      granularity: "day",
      chart: "bar",
    });
  });

  it("returns the same state when the partial changes nothing", () => {
    const state = view({
      explorer: { groupBy: ["service"], granularity: "week", chart: "line" },
    });

    expect(
      viewStateReducer(state, {
        type: "setExplorer",
        explorer: { groupBy: ["service"], granularity: "week", chart: "line" },
      }),
    ).toBe(state);
    expect(viewStateReducer(state, { type: "setExplorer", explorer: {} })).toBe(state);
  });
});

describe("setCompute", () => {
  it("sets the Compute tab group by", () => {
    const next = viewStateReducer(view(), {
      type: "setCompute",
      compute: { groupBy: "purchase_option" },
    });

    expect(next.compute).toEqual({ groupBy: "purchase_option" });
  });

  it("returns the same state when the group by does not change", () => {
    const state = view({ compute: { groupBy: "purchase_option" } });

    expect(
      viewStateReducer(state, {
        type: "setCompute",
        compute: { groupBy: "purchase_option" },
      }),
    ).toBe(state);
    expect(viewStateReducer(state, { type: "setCompute", compute: {} })).toBe(state);
  });
});

describe("setBreakdownPath", () => {
  it("deduplicates and keeps the order of the steps", () => {
    expect(
      viewStateReducer(view(), { type: "setBreakdownPath", path: ["a", "b", "a", "", "c"] })
        .breakdown.path,
    ).toEqual(["a", "b", "c"]);
  });

  it("returns the same state for an equal path", () => {
    const state = view({ breakdown: { levels: [], path: ["AmazonEC2", "t3.medium"] } });

    expect(
      viewStateReducer(state, {
        type: "setBreakdownPath",
        path: ["AmazonEC2", "t3.medium", "AmazonEC2"],
      }),
    ).toBe(state);
  });
});

describe("setBreakdownLevels", () => {
  it("sets the levels, dropping empties and repeats", () => {
    expect(
      viewStateReducer(view(), {
        type: "setBreakdownLevels",
        levels: ["region", "", "service", "region"],
      }).breakdown.levels,
    ).toEqual(["region", "service"]);
  });

  it("leaves the drill path alone", () => {
    const state = view({ breakdown: { levels: [], path: ["AmazonEC2"] } });

    expect(
      viewStateReducer(state, { type: "setBreakdownLevels", levels: ["service", "region"] })
        .breakdown,
    ).toEqual({ levels: ["service", "region"], path: ["AmazonEC2"] });
  });

  it("returns the same state for equal levels", () => {
    const state = view({ breakdown: { levels: ["service", "region"], path: [] } });

    expect(
      viewStateReducer(state, { type: "setBreakdownLevels", levels: ["service", "region"] }),
    ).toBe(state);
  });
});

describe("immutability", () => {
  it("never mutates a deep-frozen state", () => {
    const state = deepFreeze(
      view({
        filters: [
          clause("service", "in", ["AmazonEC2"]),
          clause("region", "not_in", ["eu-west-1"]),
        ],
        explorer: { groupBy: ["service"], granularity: "week", chart: "line" },
        breakdown: { levels: [], path: ["AmazonEC2"] },
      }),
    );
    const snapshot = structuredClone(state);

    const actions: ViewAction[] = [
      { type: "setTab", tab: "breakdown" },
      { type: "setRange", range: { from: "2026-02-01", to: "2026-02-28" } },
      { type: "setMeasure", measure: "unblended" },
      { type: "addFilter", filter: clause("service", "in", ["AmazonS3", "AmazonEC2"]) },
      { type: "removeFilter", key: "region" },
      { type: "replaceFilters", filters: [clause("account", "in", ["123"])] },
      { type: "setToggles", includeCredits: false },
      { type: "setExplorer", explorer: { granularity: "day" } },
      { type: "setCompute", compute: { groupBy: "purchase_option" } },
      { type: "setBreakdownPath", path: ["AmazonEC2", "t3.medium"] },
      { type: "setBreakdownLevels", levels: ["service", "region"] },
    ];

    for (const action of actions) viewStateReducer(state, action);

    expect(state).toEqual(snapshot);
  });

  it("returns the same state for an action it does not know", () => {
    const state = view();
    // Simulates a stale bundle or a hand-dispatched action; the union cannot express it.
    const unknown = { type: "explode" } as unknown as ViewAction;

    expect(viewStateReducer(state, unknown)).toBe(state);
  });
});
