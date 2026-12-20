import { describe, expect, it } from "vitest";

import { nextMenuIndex } from "./exportMenu";

describe("nextMenuIndex", () => {
  it("wraps in both directions", () => {
    expect(nextMenuIndex("ArrowDown", 1, 2)).toBe(0);
    expect(nextMenuIndex("ArrowUp", 0, 2)).toBe(1);
  });
  it("jumps to the ends", () => {
    expect(nextMenuIndex("Home", 1, 3)).toBe(0);
    expect(nextMenuIndex("End", 0, 3)).toBe(2);
  });
  it("ignores other keys and empty menus", () => {
    expect(nextMenuIndex("a", 0, 2)).toBeNull();
    expect(nextMenuIndex("ArrowDown", 0, 0)).toBeNull();
  });
});
