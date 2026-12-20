import { describe, expect, it } from "vitest";

import { nextRadioIndex } from "./radio";

describe("nextRadioIndex", () => {
  it("moves right and down, wrapping at the end", () => {
    expect(nextRadioIndex("ArrowRight", 0, 3)).toBe(1);
    expect(nextRadioIndex("ArrowRight", 2, 3)).toBe(0);
    expect(nextRadioIndex("ArrowDown", 1, 3)).toBe(2);
    expect(nextRadioIndex("ArrowDown", 2, 3)).toBe(0);
  });

  it("moves left and up, wrapping at the start", () => {
    expect(nextRadioIndex("ArrowLeft", 2, 3)).toBe(1);
    expect(nextRadioIndex("ArrowLeft", 0, 3)).toBe(2);
    expect(nextRadioIndex("ArrowUp", 1, 3)).toBe(0);
    expect(nextRadioIndex("ArrowUp", 0, 3)).toBe(2);
  });

  it("jumps to the ends with Home and End", () => {
    expect(nextRadioIndex("Home", 2, 5)).toBe(0);
    expect(nextRadioIndex("End", 2, 5)).toBe(4);
  });

  it("stays on the only option when there is one", () => {
    expect(nextRadioIndex("ArrowRight", 0, 1)).toBe(0);
    expect(nextRadioIndex("ArrowLeft", 0, 1)).toBe(0);
    expect(nextRadioIndex("Home", 0, 1)).toBe(0);
    expect(nextRadioIndex("End", 0, 1)).toBe(0);
  });

  it("ignores keys the radio pattern does not own", () => {
    expect(nextRadioIndex("Enter", 1, 3)).toBeNull();
    expect(nextRadioIndex(" ", 1, 3)).toBeNull();
    expect(nextRadioIndex("Tab", 1, 3)).toBeNull();
    expect(nextRadioIndex("a", 1, 3)).toBeNull();
  });

  it("has nowhere to go without options", () => {
    expect(nextRadioIndex("ArrowRight", 0, 0)).toBeNull();
    expect(nextRadioIndex("Home", 0, 0)).toBeNull();
    expect(nextRadioIndex("End", 0, -1)).toBeNull();
  });
});
