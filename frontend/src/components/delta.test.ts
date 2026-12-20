import { describe, expect, it } from "vitest";

import { deltaClass, deltaDirection } from "./delta";

describe("deltaDirection", () => {
  it("reads a positive delta as up (rising cost)", () => {
    expect(deltaDirection(1)).toBe("up");
    expect(deltaDirection(0.0001)).toBe("up");
    expect(deltaDirection(Number.POSITIVE_INFINITY)).toBe("flat");
  });

  it("reads a negative delta as down", () => {
    expect(deltaDirection(-1)).toBe("down");
    expect(deltaDirection(-0.5)).toBe("down");
    expect(deltaDirection(Number.NEGATIVE_INFINITY)).toBe("flat");
  });

  it("reads zero and non-finite values as flat", () => {
    expect(deltaDirection(0)).toBe("flat");
    expect(deltaDirection(-0)).toBe("flat");
    expect(deltaDirection(Number.NaN)).toBe("flat");
  });
});

describe("deltaClass", () => {
  it("builds the tile class from the direction", () => {
    expect(deltaClass(12)).toBe("stat-delta stat-delta-up");
    expect(deltaClass(-3)).toBe("stat-delta stat-delta-down");
    expect(deltaClass(0)).toBe("stat-delta stat-delta-flat");
    expect(deltaClass(Number.NaN)).toBe("stat-delta stat-delta-flat");
  });
});
