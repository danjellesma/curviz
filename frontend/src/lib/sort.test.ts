import { describe, expect, it } from "vitest";

import { PLACEHOLDER_NAMES, compareNames, compareText, isPlaceholderName, sortedUnique } from "./sort";

describe("compareNames", () => {
  it("orders CamelCase service names case-insensitively and naturally", () => {
    const sorted = ["AWSLambda", "AWSELB", "AmazonEC2"].sort(compareNames);
    expect(sorted).toEqual(["AmazonEC2", "AWSELB", "AWSLambda"]);
  });

  it("orders embedded numbers numerically", () => {
    expect(compareNames("cc-2", "cc-10")).toBeLessThan(0);
    const sorted = ["cc-10", "cc-1", "cc-2"].sort(compareNames);
    expect(sorted).toEqual(["cc-1", "cc-2", "cc-10"]);
  });

  it("ignores case", () => {
    expect(compareNames("amazon ec2", "Amazon EC2")).toBe(0);
    expect(compareNames("b", "A")).toBeGreaterThan(0);
    expect(compareNames("A", "b")).toBeLessThan(0);
  });
});

describe("isPlaceholderName", () => {
  it("recognizes exactly the placeholder names", () => {
    expect(PLACEHOLDER_NAMES).toEqual(["(none)", "(untagged)", "Other"]);
    for (const name of PLACEHOLDER_NAMES) expect(isPlaceholderName(name)).toBe(true);
    expect(isPlaceholderName("other")).toBe(false);
    expect(isPlaceholderName("(None)")).toBe(false);
    expect(isPlaceholderName("Amazon EC2")).toBe(false);
  });
});

describe("compareText", () => {
  it("orders by code unit, whatever the locale", () => {
    expect(["b", "a", "B", "a"].sort(compareText)).toEqual(["B", "a", "a", "b"]);
  });
});

describe("sortedUnique", () => {
  it("drops repeats and sorts by code unit, keeping an empty value", () => {
    expect(sortedUnique(["b", "a", "", "B", "a"])).toEqual(["", "B", "a", "b"]);
  });
});
