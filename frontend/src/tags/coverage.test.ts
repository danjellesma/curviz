import { describe, expect, it } from "vitest";

import type { BreakdownEntry } from "../data/pivot";
import {
  UNTAGGED,
  computeCoverage,
  coverageRows,
  tagGroupKey,
  taggedEntries,
  untaggedCost,
} from "./coverage";

const entry = (name: string, cost: number): BreakdownEntry => ({ name, cost, share: 0 });

describe("computeCoverage", () => {
  it("splits the total into tagged and untagged", () => {
    expect(computeCoverage(200, 50)).toEqual({
      total: 200,
      tagged: 150,
      untagged: 50,
      coverage: 0.75,
    });
  });

  it("has no coverage ratio without spend", () => {
    expect(computeCoverage(0, 0).coverage).toBeNull();
  });

  it("reads non-finite numbers as zero", () => {
    expect(computeCoverage(100, Number.NaN)).toMatchObject({ tagged: 100, coverage: 1 });
  });
});

describe("coverageRows", () => {
  it("builds one row per key and skips keys still loading", () => {
    const rows = coverageRows(
      ["team", "env", "app"],
      new Map([["team", 100], ["env", 100], ["app", undefined]]),
      new Map([["team", 25], ["env", undefined], ["app", 1]]),
    );
    expect(rows).toEqual([{ key: "team", total: 100, tagged: 75, untagged: 25, coverage: 0.75 }]);
  });
});

describe("tag values", () => {
  it("drops the untagged bucket and reads its cost", () => {
    const entries = [entry("web", 10), entry(UNTAGGED, 4), entry("db", 6)];
    expect(taggedEntries(entries).map((e) => e.name)).toEqual(["web", "db"]);
    expect(untaggedCost(entries)).toBe(4);
    expect(untaggedCost([entry("web", 1)])).toBe(0);
  });

  it("prefixes the group key", () => {
    expect(tagGroupKey("team")).toBe("tag:team");
  });
});
