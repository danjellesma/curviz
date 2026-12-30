import { describe, expect, it } from "vitest";

import { cleanFilter, mergeFilters } from "./filters";
import type { QueryFilter } from "./source";

function filter(key: string, op: QueryFilter["op"], values: string[]): QueryFilter {
  return { key, op, values };
}

describe("cleanFilter", () => {
  it("drops empty values and repeats, sorts the rest and leaves its input alone", () => {
    const input = filter("service", "in", ["b", "", "a", "b"]);
    expect(cleanFilter(input)).toEqual(filter("service", "in", ["a", "b"]));
    expect(input.values).toEqual(["b", "", "a", "b"]);
  });
});

describe("mergeFilters", () => {
  it("merges one key and op, keeps in and not_in apart, and sorts by key then op", () => {
    const input = [
      filter("service", "not_in", ["d"]),
      filter("service", "in", ["c", "a"]),
      filter("account", "in", ["1"]),
      filter("service", "in", ["b", "a"]),
    ];
    const snapshot = structuredClone(input);
    expect(mergeFilters(input)).toEqual([
      filter("account", "in", ["1"]),
      filter("service", "in", ["a", "b", "c"]),
      filter("service", "not_in", ["d"]),
    ]);
    expect(input).toEqual(snapshot);
  });

  it("drops filters without a key or values, but keeps an empty value", () => {
    expect(
      mergeFilters([filter("", "in", ["a"]), filter("region", "in", []), filter("service", "in", [""])]),
    ).toEqual([filter("service", "in", [""])]);
  });
});
