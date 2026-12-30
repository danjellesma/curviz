import { describe, expect, it } from "vitest";

import type { Meta, QueryResult } from "../data/source";
import { defaultState } from "../state/url";
import type { ViewState } from "../state/url";
import {
  allLabel,
  breadcrumbs,
  buildBreakdownPlan,
  buildTableRows,
  clampPath,
  clickHint,
  drillFilters,
  levelLabel,
  otherScope,
  pathAfterLevelChange,
  resolveDims,
  shownDims,
  toBreakdownRows,
  valueLabel,
  withLevel,
} from "./plan";

const DIMENSIONS = [
  { key: "service", label: "Service", count: 5 },
  { key: "account", label: "Account", count: 2 },
  { key: "region", label: "Region", count: 3 },
  { key: "usage_type", label: "Usage type", count: 40 },
  { key: "charge_type", label: "Charge type", count: 4 },
];

function meta(overrides: Partial<Meta> = {}): Meta {
  return {
    currency: "USD",
    files: 1,
    warnings: [],
    tag_keys: [],
    measures: ["net_amortized"],
    date_min: "2026-01-01",
    date_max: "2026-12-31",
    dimensions: DIMENSIONS,
    ...overrides,
  };
}

function view(overrides: Partial<ViewState> = {}): ViewState {
  return { ...defaultState(meta()), ...overrides };
}

describe("resolveDims", () => {
  it("defaults to service, usage type and the next dimension", () => {
    expect(resolveDims(meta(), [])).toEqual(["service", "usage_type", "account"]);
  });

  it("falls back to the first other dimension when usage type is absent", () => {
    const noUsage = meta({ dimensions: DIMENSIONS.filter((d) => d.key !== "usage_type") });

    expect(resolveDims(noUsage, [])).toEqual(["service", "account", "region"]);
  });

  it("keeps stored keys and fills the gaps from the defaults", () => {
    expect(resolveDims(meta(), ["region"])).toEqual(["region", "service", "usage_type"]);
    expect(resolveDims(meta(), ["region", "account"])).toEqual(["region", "account", "service"]);
  });

  it("ignores unknown and repeated stored keys", () => {
    expect(resolveDims(meta(), ["nope", "service", "service"])).toEqual([
      "service",
      "usage_type",
      "account",
    ]);
  });

  it("offers tag keys like the Explorer group-by does", () => {
    expect(resolveDims(meta({ tag_keys: ["team"] }), ["tag:team"])).toEqual([
      "tag:team",
      "service",
      "usage_type",
    ]);
  });

  it("returns fewer levels when the export has fewer dimensions", () => {
    expect(resolveDims(meta({ dimensions: [DIMENSIONS[0]] }), [])).toEqual(["service"]);
    expect(resolveDims(meta({ dimensions: [] }), [])).toEqual([]);
  });
});

describe("withLevel", () => {
  it("sets a level", () => {
    expect(withLevel(["service", "usage_type"], 1, "region")).toEqual(["service", "region"]);
  });

  it("swaps with the level that already holds the key", () => {
    expect(withLevel(["service", "usage_type", "region"], 0, "region")).toEqual([
      "region",
      "usage_type",
      "service",
    ]);
  });
});

describe("path helpers", () => {
  it("keeps the leading steps whose level did not change", () => {
    const before = ["service", "usage_type", "region"];

    expect(pathAfterLevelChange(before, ["service", "usage_type", "account"], ["EC2", "Box"])).toEqual([
      "EC2",
      "Box",
    ]);
    expect(pathAfterLevelChange(before, ["service", "region", "usage_type"], ["EC2", "Box"])).toEqual(["EC2"]);
    expect(pathAfterLevelChange(before, ["region", "service", "usage_type"], ["EC2"])).toEqual([]);
  });

  it("cuts the path one level short of the last dimension", () => {
    expect(clampPath(["a", "b", "c"], ["x", "y", "z"])).toEqual(["a", "b"]);
    expect(clampPath(["a"], ["x"])).toEqual([]);
  });

  it("shows the next two levels after the path", () => {
    const dims = ["service", "usage_type", "region"];

    expect(shownDims(dims, [])).toEqual(["service", "usage_type"]);
    expect(shownDims(dims, ["EC2"])).toEqual(["usage_type", "region"]);
    expect(shownDims(dims, ["EC2", "Box"])).toEqual(["region"]);
  });
});

describe("drillFilters", () => {
  it("adds one in-filter per step", () => {
    expect(drillFilters([], ["service", "region"], ["EC2", "eu"])).toEqual([
      { key: "service", op: "in", values: ["EC2"] },
      { key: "region", op: "in", values: ["eu"] },
    ]);
  });

  it("narrows an in-filter on the same key instead of widening it", () => {
    const filters = [
      { key: "service", op: "in" as const, values: ["EC2", "S3"] },
      { key: "region", op: "not_in" as const, values: ["us"] },
    ];

    expect(drillFilters(filters, ["service"], ["EC2"])).toEqual([
      { key: "region", op: "not_in", values: ["us"] },
      { key: "service", op: "in", values: ["EC2"] },
    ]);
  });

  it("keeps an exclusion on the drilled key beside the step", () => {
    const filters = [{ key: "service", op: "not_in" as const, values: ["Tax"] }];

    expect(drillFilters(filters, ["service"], ["EC2"])).toEqual([
      { key: "service", op: "not_in", values: ["Tax"] },
      { key: "service", op: "in", values: ["EC2"] },
    ]);
  });

  it("does not change its input", () => {
    const filters = [{ key: "service", op: "in" as const, values: ["EC2", "S3"] }];
    drillFilters(filters, ["service"], ["EC2"]);

    expect(filters[0].values).toEqual(["EC2", "S3"]);
  });
});

describe("buildBreakdownPlan", () => {
  it("groups by both keys with no period and no top_n", () => {
    const plan = buildBreakdownPlan(view(), meta());

    expect(plan.dims).toEqual(["service", "usage_type", "account"]);
    expect(plan.shown).toEqual(["service", "usage_type"]);
    expect(plan.spec.group_by).toEqual(["service", "usage_type"]);
    expect(plan.spec.granularity).toBeUndefined();
    expect(plan.spec.top_n).toBeUndefined();
    expect(plan.spec.filters).toBeUndefined();
  });

  it("drills: the path becomes a filter and level 2 the top level", () => {
    const plan = buildBreakdownPlan(
      view({ breakdown: { levels: [], path: ["AmazonEC2"] } }),
      meta(),
    );

    expect(plan.shown).toEqual(["usage_type", "account"]);
    expect(plan.spec.group_by).toEqual(["usage_type", "account"]);
    expect(plan.spec.filters).toEqual([{ key: "service", op: "in", values: ["AmazonEC2"] }]);
  });

  it("keeps the global filters, range and measure", () => {
    const plan = buildBreakdownPlan(
      view({
        measure: "unblended",
        range: { from: "2026-02-01", to: "2026-02-28" },
        filters: [{ key: "region", op: "in", values: ["eu"] }],
        breakdown: { levels: [], path: ["EC2"] },
      }),
      meta(),
    );

    expect(plan.spec.measure).toBe("unblended");
    expect(plan.spec.start).toBe("2026-02-01");
    expect(plan.spec.filters).toEqual([
      { key: "region", op: "in", values: ["eu"] },
      { key: "service", op: "in", values: ["EC2"] },
    ]);
  });

  it("clamps a path longer than the levels allow", () => {
    const plan = buildBreakdownPlan(
      view({ breakdown: { levels: [], path: ["a", "b", "c", "d"] } }),
      meta(),
    );

    expect(plan.path).toEqual(["a", "b"]);
    expect(plan.shown).toEqual(["account"]);
  });
});

describe("labels", () => {
  it("words the root crumb from the dimension label", () => {
    expect(allLabel(meta(), "service")).toBe("All services");
    expect(allLabel(meta(), "usage_type")).toBe("All usage types");
    expect(allLabel(meta({ tag_keys: ["team"] }), "tag:team")).toBe("All tag: team values");
  });

  it("falls back to the column label for an unknown key", () => {
    expect(levelLabel(meta(), "mystery_key")).toBe("Mystery key");
  });

  it("names accounts like the rest of the app and shortens services", () => {
    expect(valueLabel("account", "123", { "123": "Prod" })).toBe("Prod (123)");
    expect(valueLabel("service", "AmazonEC2")).toBe("EC2");
    expect(valueLabel("region", "123", { "123": "Prod" })).toBe("123");
  });

  it("builds the breadcrumb with a friendly label and raw path per crumb", () => {
    const crumbs = breadcrumbs(meta(), ["service", "usage_type"], ["AmazonEC2"]);

    expect(crumbs).toEqual([
      { label: "All services", path: [] },
      { label: "EC2", path: ["AmazonEC2"] },
    ]);
  });

  it("adds a crumb per opened Other that keeps the real path", () => {
    const crumbs = breadcrumbs(meta(), ["service", "usage_type"], ["AmazonEC2"], undefined, 2);

    expect(crumbs.slice(2)).toEqual([
      { label: "Other", path: ["AmazonEC2"], other: 1 },
      { label: "Other", path: ["AmazonEC2"], other: 2 },
    ]);
  });

  it("mentions Other in the hint only when it can be opened", () => {
    expect(clickHint(true, true)).toContain("Other");
    expect(clickHint(true, false)).toBe("Click a tile to drill into it.");
    expect(clickHint(false, true)).toContain("Other");
    expect(clickHint(false, false)).toBeNull();
  });
});

describe("otherScope", () => {
  const scope = (overrides: Partial<ViewState> = {}) =>
    otherScope(buildBreakdownPlan(view(overrides), meta()));

  it("changes with the path, levels, filters, measure and range, and only then", () => {
    const changed = [
      scope({ breakdown: { levels: [], path: ["EC2"] } }),
      scope({ breakdown: { levels: ["service", "usage_type", "region"], path: [] } }),
      scope({ filters: [{ key: "region", op: "in", values: ["us-east-1"] }] }),
      scope({ measure: "unblended" }),
      scope({ range: { from: "2026-02-01", to: "2026-02-28" } as ViewState["range"] }),
    ];

    expect(scope()).toBe(scope());
    expect(new Set([scope(), ...changed]).size).toBe(changed.length + 1);
  });
});

describe("rows", () => {
  const result: QueryResult = {
    measure: "net_amortized",
    currency: "USD",
    start: null,
    end: null,
    granularity: "none",
    columns: ["service", "usage_type", "cost", "usage_amount", "line_items"],
    rows: [
      ["EC2", "Box", 75, 1, 1],
      ["EC2", "Credit", -25, 0, 1],
      ["S3", "Storage", 25, 1, 1],
    ],
    ranking: ["EC2", "S3"],
    total: { cost: 75, line_items: 3 },
    folded: 0,
  };

  it("reads the group columns and the cost", () => {
    expect(toBreakdownRows(result, 2)).toEqual([
      { keys: ["EC2", "Box"], cost: 75 },
      { keys: ["EC2", "Credit"], cost: -25 },
      { keys: ["S3", "Storage"], cost: 25 },
    ]);
  });

  it("returns no rows without a cost column", () => {
    expect(toBreakdownRows({ ...result, columns: ["service"] }, 1)).toEqual([]);
  });

  it("shares against the positive total and keeps negative rows", () => {
    const rows = buildTableRows(toBreakdownRows(result, 2), (_level, raw) => raw);

    expect(rows.map((row) => row.share)).toEqual([0.75, -0.25, 0.25]);
    expect(rows[1].names).toEqual(["EC2", "Credit"]);
    expect(rows[1].keys).toEqual(["EC2", "Credit"]);
    expect(rows[1].drill).toBe("EC2");
  });

  it("keeps the raw keys while display labels stay friendly", () => {
    const rows = buildTableRows(
      [{ keys: ["AmazonEC2", "Box"], cost: 10 }],
      (level, raw) => valueLabel(level === 0 ? "service" : "usage_type", raw),
    );

    expect(rows[0].names).toEqual(["EC2", "Box"]);
    expect(rows[0].keys).toEqual(["AmazonEC2", "Box"]);
    expect(rows[0].drill).toBe("AmazonEC2");
  });
});
