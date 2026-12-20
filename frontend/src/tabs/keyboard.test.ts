import { describe, expect, it } from "vitest";

import { nextTabIndex } from "./keyboard";

describe("nextTabIndex", () => {
  it("moves right with ArrowRight and wraps at the end", () => {
    expect(nextTabIndex("ArrowRight", 0, 4)).toBe(1);
    expect(nextTabIndex("ArrowRight", 2, 4)).toBe(3);
    expect(nextTabIndex("ArrowRight", 3, 4)).toBe(0);
  });

  it("moves left with ArrowLeft and wraps at the start", () => {
    expect(nextTabIndex("ArrowLeft", 3, 4)).toBe(2);
    expect(nextTabIndex("ArrowLeft", 1, 4)).toBe(0);
    expect(nextTabIndex("ArrowLeft", 0, 4)).toBe(3);
  });

  it("jumps to the ends with Home and End", () => {
    expect(nextTabIndex("Home", 2, 5)).toBe(0);
    expect(nextTabIndex("End", 2, 5)).toBe(4);
  });

  it("stays put when there is only one tab", () => {
    expect(nextTabIndex("ArrowRight", 0, 1)).toBe(0);
    expect(nextTabIndex("ArrowLeft", 0, 1)).toBe(0);
    expect(nextTabIndex("Home", 0, 1)).toBe(0);
    expect(nextTabIndex("End", 0, 1)).toBe(0);
  });

  it("ignores keys the tab pattern does not own", () => {
    expect(nextTabIndex("ArrowDown", 1, 4)).toBeNull();
    expect(nextTabIndex("Tab", 1, 4)).toBeNull();
    expect(nextTabIndex("Enter", 1, 4)).toBeNull();
    expect(nextTabIndex("a", 1, 4)).toBeNull();
  });

  it("has nowhere to go without tabs", () => {
    expect(nextTabIndex("ArrowRight", 0, 0)).toBeNull();
    expect(nextTabIndex("Home", 0, 0)).toBeNull();
  });
});
