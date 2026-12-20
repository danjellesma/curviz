import { describe, expect, it } from "vitest";

import type { Meta } from "../data/source";
import { defaultState } from "../state/url";
import { MAX_COVERAGE_KEYS, buildCoverageSpecs, buildTagQueries, coverageKeys } from "./specs";

const meta: Meta = {
  currency: "USD",
  files: 1,
  warnings: [],
  tag_keys: ["team", "env"],
  measures: ["net_amortized"],
  date_min: "2026-01-01",
  date_max: "2026-11-17",
};

describe("buildTagQueries", () => {
  it("groups by the tag key and, for untagged spend, by service", () => {
    const queries = buildTagQueries(defaultState(meta), meta, "team");
    expect(queries.byValue.group_by).toEqual(["tag:team"]);
    expect(queries.untaggedByService.group_by).toEqual(["service"]);
    expect(queries.untaggedByService.filters).toEqual([
      { key: "tag:team", op: "in", values: ["(untagged)"] },
    ]);
  });

  it("replaces the user's own filter on the key but keeps the others", () => {
    const state = {
      ...defaultState(meta),
      filters: [
        { key: "tag:team", op: "in" as const, values: ["web"] },
        { key: "region", op: "in" as const, values: ["us-east-1"] },
      ],
    };
    const queries = buildTagQueries(state, meta, "team");
    expect(queries.byValue.filters).toHaveLength(2);
    expect(queries.untaggedByService.filters?.map((f) => f.key).sort()).toEqual([
      "region",
      "tag:team",
    ]);
    expect(
      queries.untaggedByService.filters?.find((f) => f.key === "tag:team")?.values,
    ).toEqual(["(untagged)"]);
  });
});

describe("buildCoverageSpecs", () => {
  it("shares one total spec between keys when no tag filter is set", () => {
    const state = defaultState(meta);
    expect(buildCoverageSpecs(state, meta, "team").total).toEqual(
      buildCoverageSpecs(state, meta, "env").total,
    );
  });

  it("scopes total and untagged to the same filters", () => {
    const state = {
      ...defaultState(meta),
      filters: [{ key: "tag:team", op: "in" as const, values: ["web"] }],
    };
    const specs = buildCoverageSpecs(state, meta, "team");
    expect(specs.total.filters ?? []).toEqual([]);
    expect(specs.untagged.filters).toHaveLength(1);
  });
});

describe("coverageKeys", () => {
  it("caps the table and reports what was left out", () => {
    const keys = Array.from({ length: MAX_COVERAGE_KEYS + 3 }, (_, i) => `k${i}`);
    const capped = coverageKeys(keys);
    expect(capped.keys).toHaveLength(MAX_COVERAGE_KEYS);
    expect(capped.omitted).toBe(3);
    expect(coverageKeys(["a"])).toEqual({ keys: ["a"], omitted: 0 });
  });
});
