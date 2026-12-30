import { describe, expect, it } from "vitest";

import { nextRovingIndex } from "./roving";

describe("nextRovingIndex", () => {
  it("moves both ways and wraps at the ends", () => {
    expect(nextRovingIndex("ArrowRight", 0, 3, "both")).toBe(1);
    expect(nextRovingIndex("ArrowRight", 2, 3, "both")).toBe(0);
    expect(nextRovingIndex("ArrowDown", 2, 3, "both")).toBe(0);
    expect(nextRovingIndex("ArrowLeft", 0, 3, "both")).toBe(2);
    expect(nextRovingIndex("ArrowUp", 1, 3, "both")).toBe(0);
  });

  it("leaves the other axis's arrow keys to the browser", () => {
    expect(nextRovingIndex("ArrowDown", 0, 3, "vertical")).toBe(1);
    expect(nextRovingIndex("ArrowUp", 0, 3, "vertical")).toBe(2);
    expect(nextRovingIndex("ArrowRight", 0, 3, "vertical")).toBeNull();
    expect(nextRovingIndex("ArrowLeft", 0, 3, "vertical")).toBeNull();
    expect(nextRovingIndex("ArrowRight", 0, 3, "horizontal")).toBe(1);
    expect(nextRovingIndex("ArrowLeft", 0, 3, "horizontal")).toBe(2);
    expect(nextRovingIndex("ArrowDown", 0, 3, "horizontal")).toBeNull();
    expect(nextRovingIndex("ArrowUp", 0, 3, "horizontal")).toBeNull();
  });

  it("jumps to the ends with Home and End on every axis", () => {
    for (const axis of ["vertical", "horizontal", "both"] as const) {
      expect(nextRovingIndex("Home", 2, 5, axis)).toBe(0);
      expect(nextRovingIndex("End", 2, 5, axis)).toBe(4);
    }
  });

  it("stays on the only item when there is one", () => {
    expect(nextRovingIndex("ArrowRight", 0, 1, "both")).toBe(0);
    expect(nextRovingIndex("ArrowUp", 0, 1, "both")).toBe(0);
  });

  it("ignores other keys, and has nowhere to go without items", () => {
    for (const key of ["Enter", " ", "Tab", "a"]) {
      expect(nextRovingIndex(key, 1, 3, "both")).toBeNull();
    }
    expect(nextRovingIndex("ArrowRight", 0, 0, "both")).toBeNull();
    expect(nextRovingIndex("End", 0, -1, "both")).toBeNull();
  });
});
