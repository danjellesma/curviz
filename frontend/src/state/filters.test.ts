import { describe, expect, it } from "vitest";

import { setDimensionFilter, setDimensionFilterValues } from "./filters";
import type { FilterClause } from "./url";

function clause(key: string, op: FilterClause["op"], values: string[]): FilterClause {
  return { key, op, values };
}

describe("setDimensionFilter", () => {
  const clauses = [
    clause("service", "in", ["AmazonEC2"]),
    clause("region", "in", ["eu-west-1"]),
    clause("service", "not_in", ["AmazonS3"]),
  ];

  it("replaces every clause for the key with one in clause, keeping the others' order", () => {
    const next = setDimensionFilter(clauses, "service", "AmazonS3");

    expect(next).toEqual([
      clause("region", "in", ["eu-west-1"]),
      clause("service", "in", ["AmazonS3"]),
    ]);
  });

  it("appends a clause when the key was not filtered", () => {
    expect(setDimensionFilter(clauses, "account", "123456789012")).toEqual([
      ...clauses,
      clause("account", "in", ["123456789012"]),
    ]);
  });

  it("removes the key's clauses for an undefined or empty value", () => {
    const withoutService = [
      clause("region", "in", ["eu-west-1"]),
    ];

    expect(setDimensionFilter(clauses, "service", undefined)).toEqual(withoutService);
    expect(setDimensionFilter(clauses, "service", "")).toEqual(withoutService);
  });

  it("does not mutate the input array", () => {
    const snapshot = structuredClone(clauses);
    const next = setDimensionFilter(clauses, "service", "AmazonS3");

    expect(clauses).toEqual(snapshot);
    expect(next).not.toBe(clauses);
  });
});

describe("setDimensionFilterValues", () => {
  const clauses = [
    clause("service", "in", ["AmazonEC2"]),
    clause("region", "in", ["eu-west-1"]),
  ];

  it("replaces every clause for the key with one clause of the given op and values", () => {
    expect(
      setDimensionFilterValues(clauses, "service", "not_in", ["Spot", "Spot", "", "Reserved"]),
    ).toEqual([
      clause("region", "in", ["eu-west-1"]),
      clause("service", "not_in", ["Spot", "Reserved"]),
    ]);
  });

  it("removes the key's clauses when no value is left", () => {
    expect(setDimensionFilterValues(clauses, "service", "in", ["", ""])).toEqual([
      clause("region", "in", ["eu-west-1"]),
    ]);
  });
});
