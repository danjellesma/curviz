import { describe, expect, it } from "vitest";

import {
  EXPORT_PIXEL_RATIO,
  HEADER_HEIGHT,
  HEADER_PADDING,
  THEME_COLOR_VARS,
  buildColorMap,
  composeSubtitle,
  exportColorsFrom,
  headerLayout,
  recolorChartOption,
  recolorOption,
  truncateToWidth,
} from "./exportImage";

/** Ten pixels a character: easy to reason about. */
const measure = (text: string): number => Array.from(text).length * 10;

describe("headerLayout", () => {
  it("scales the 56 px band and keeps the chart's own pixels", () => {
    const layout = headerLayout(1600, 800, 2);
    expect(layout.height).toBe(800 + HEADER_HEIGHT * 2);
    expect(layout.chartTop).toBe(HEADER_HEIGHT * 2);
    expect(layout.width).toBe(1600);
  });

  it("allows text between 24 px paddings in CSS pixels", () => {
    const layout = headerLayout(1600, 800, EXPORT_PIXEL_RATIO);
    expect(layout.textLeft).toBe(HEADER_PADDING);
    expect(layout.textMaxWidth).toBe(800 - 2 * HEADER_PADDING);
    expect(layout.subtitleBaseline).toBeLessThan(layout.bandHeight);
    expect(layout.titleBaseline).toBeLessThan(layout.subtitleBaseline);
  });

  it("never allows a negative text width", () => {
    expect(headerLayout(20, 20, 1).textMaxWidth).toBe(0);
  });
});

describe("composeSubtitle", () => {
  it("joins the parts with a middle dot and skips empty ones", () => {
    expect(
      composeSubtitle(["Net amortized cost", "Jul 1 – Sep 30, 2026", "", null, "service: EC2, S3"]),
    ).toBe("Net amortized cost · Jul 1 – Sep 30, 2026 · service: EC2, S3");
  });

  it("is empty with nothing to say", () => {
    expect(composeSubtitle([undefined, " "])).toBe("");
  });
});

describe("truncateToWidth", () => {
  it("keeps text that fits", () => {
    expect(truncateToWidth("abcde", 50, measure)).toBe("abcde");
  });

  it("cuts to the longest prefix plus an ellipsis that fits", () => {
    expect(truncateToWidth("abcdefghij", 55, measure)).toBe("abcd…");
    expect(measure(truncateToWidth("abcdefghij", 55, measure))).toBeLessThanOrEqual(55);
  });

  it("does not leave a space before the ellipsis", () => {
    expect(truncateToWidth("ab cdefgh", 40, measure)).toBe("ab…");
  });

  it("returns nothing when not even an ellipsis fits", () => {
    expect(truncateToWidth("abc", 5, measure)).toBe("");
    expect(truncateToWidth("abc", 0, measure)).toBe("");
  });

  it("counts a surrogate pair as one character", () => {
    expect(truncateToWidth("😀😀😀😀😀😀", 30, measure)).toBe("😀😀…");
  });
});

describe("color mapping", () => {
  const dark = { "--surface": "#1a2027", "--text": "#e6ecf2", "--series-1": "#338ced", "--seq-4": "#338ced", "--shade": "rgba(51, 140, 237, 0.18)" };
  const light = { "--surface": "#ffffff", "--text": "#1d232b", "--series-1": "#257de0", "--seq-4": "#338ced", "--shade": "rgba(37, 125, 224, 0.1)" };
  const map = buildColorMap(dark, light);

  it("maps dark values to light, the earlier variable winning a shared value", () => {
    expect(map.get("#338ced")).toBe("#257de0");
    expect(map.get("#1a2027")).toBe("#ffffff");
  });

  it("recolors nested options, arrays and rgba strings without touching the input", () => {
    const option = {
      color: ["#338ced", "#abcdef"],
      textStyle: { color: "#E6ECF2" },
      series: [{ markArea: { itemStyle: { color: "rgba(51,140,237,0.18)" } }, name: "#1a2027x" }],
      formatter: () => "kept",
    };
    const out = recolorOption(option, map);
    expect(out.color).toEqual(["#257de0", "#abcdef"]);
    expect(out.textStyle.color).toBe("#1d232b");
    expect(out.series[0].markArea.itemStyle.color).toBe("rgba(37, 125, 224, 0.1)");
    expect(out.series[0].name).toBe("#1a2027x");
    expect(out.formatter).toBe(option.formatter);
    expect(option.color[0]).toBe("#338ced");
  });

  it("lists the variables the header and the chart colors need", () => {
    for (const name of ["--surface", "--text", "--muted", "--line", "--series-8", "--other"]) {
      expect(THEME_COLOR_VARS).toContain(name);
    }
  });

  it("falls back to light defaults for a missing variable", () => {
    expect(exportColorsFrom({}).surface).toBe("#ffffff");
  });
});

describe("recolorChartOption", () => {
  // The real values: the dark ramp's --seq-4 is the dark --series-1, while the light --seq-4
  // is a different blue from the light --series-1.
  const dark = {
    "--surface": "#1a2027",
    "--series-1": "#338ced",
    "--seq-1": "#0e3d7e",
    "--seq-4": "#338ced",
    "--seq-7": "#cce3fd",
  };
  const light = {
    "--surface": "#ffffff",
    "--series-1": "#257de0",
    "--seq-1": "#cce3fd",
    "--seq-4": "#338ced",
    "--seq-7": "#0e3d7e",
  };

  it("maps a visualMap ramp position by position, the sequential steps winning a shared value", () => {
    const option = {
      color: ["#338ced"],
      visualMap: { inRange: { color: ["#0e3d7e", "#338ced", "#cce3fd"] } },
      series: [{ itemStyle: { color: "#338ced", borderColor: "#1a2027" } }],
    };
    const out = recolorChartOption(option, dark, light);
    // The series keeps the series color, the ramp stop keeps its own step.
    expect(out.series[0].itemStyle.color).toBe("#257de0");
    expect(out.series[0].itemStyle.borderColor).toBe("#ffffff");
    expect(out.visualMap.inRange.color).toEqual(["#cce3fd", "#338ced", "#0e3d7e"]);
    // The plain mapping would have turned the middle stop into the light series blue.
    expect(recolorOption(option, buildColorMap(dark, light)).visualMap.inRange.color[1]).toBe(
      "#257de0",
    );
  });

  it("handles a visualMap array and an option without one", () => {
    const out = recolorChartOption({ visualMap: [{ inRange: { color: ["#338ced"] } }] }, dark, light);
    expect(out.visualMap[0].inRange.color).toEqual(["#338ced"]);
    expect(recolorChartOption({ color: ["#338ced"] }, dark, light)).toEqual({ color: ["#257de0"] });
  });

  it("does not change its input", () => {
    const option = { visualMap: { inRange: { color: ["#0e3d7e"] } } };
    recolorChartOption(option, dark, light);
    expect(option.visualMap.inRange.color).toEqual(["#0e3d7e"]);
  });
});
