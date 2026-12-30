import { describe, expect, it } from "vitest";

import { relativeChange } from "./change";

describe("relativeChange", () => {
  it("is the change over the previous cost", () => {
    expect(relativeChange(10, 100)).toBe(0.1);
    expect(relativeChange(-20, 100)).toBe(-0.2);
    expect(relativeChange(0, 100)).toBe(0);
  });

  it("keeps the sign of the change when the previous cost was negative", () => {
    expect(relativeChange(150, -100)).toBe(1.5);
    expect(relativeChange(-50, -100)).toBe(-0.5);
  });

  it("is null when there was no previous cost", () => {
    expect(relativeChange(5, 0)).toBeNull();
  });
});
