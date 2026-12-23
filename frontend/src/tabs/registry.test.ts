import { describe, expect, it } from "vitest";

import { groupStarts, tabs } from "./registry";

describe("groupStarts", () => {
  it("marks the first tab of the second and third group of the full bar", () => {
    const ids = tabs.map((tab) => tab.id);
    const starts = groupStarts(ids);
    expect(ids.filter((_, index) => starts[index])).toEqual(["discounts", "reports"]);
  });

  it("draws nothing for a group without visible tabs", () => {
    expect(groupStarts(["overview", "tags", "reports", "data"])).toEqual([
      false,
      false,
      true,
      false,
    ]);
    expect(groupStarts(["commitments", "data"])).toEqual([false, true]);
    expect(groupStarts([])).toEqual([]);
  });
});
