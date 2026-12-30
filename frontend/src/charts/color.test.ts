import { describe, expect, it } from "vitest";

import { contrastRatio, luminance, mix, parseHex, readableOn, toHex } from "./color";

describe("hex colors", () => {
  it("parses short and long hex and rejects the rest", () => {
    expect(parseHex("#fff")).toEqual([255, 255, 255]);
    expect(parseHex("#257de0")).toEqual([0x25, 0x7d, 0xe0]);
    expect(parseHex("rgb(1,2,3)")).toBeNull();
    expect(toHex([0x25, 0x7d, 0x0e])).toBe("#257d0e");
  });

  it("computes luminance and contrast like WCAG", () => {
    expect(luminance("#ffffff")).toBeCloseTo(1, 5);
    expect(luminance("#000000")).toBeCloseTo(0, 5);
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 1);
  });

  it("picks the text color with the higher contrast", () => {
    expect(readableOn("#0e3d7e", "#ffffff", "#000000")).toBe("#ffffff");
    expect(readableOn("#f2a600", "#ffffff", "#000000")).toBe("#000000");
  });

  it("mixes toward a target, within its ends, and leaves a non-hex color alone", () => {
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(mix("#000000", "#ffffff", 0)).toBe("#000000");
    expect(mix("#000000", "#ffffff", 2)).toBe("#ffffff");
    expect(mix("red", "#ffffff", 0.5)).toBe("red");
  });
});
