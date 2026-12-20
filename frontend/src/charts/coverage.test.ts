import { describe, expect, it } from "vitest";

import {
  buildCoverageBarOption,
  coverageLabel,
  coverageLabelColor,
} from "./coverage";
import { seriesColors } from "./palette";
import { contrastRatio } from "./treemap";

type Series = {
  name: string;
  data: number[];
  label: { show: boolean; color: string; formatter: () => string };
  itemStyle: { borderRadius: unknown; color: string };
};
const build = (tagged: number, untagged: number) =>
  buildCoverageBarOption({ tagged, untagged, colors: seriesColors() }) as {
    series: Series[];
  };

describe("coverageLabel", () => {
  it("prints the compact value and the share", () => {
    expect(coverageLabel(1500, 2000)).toBe("$1.5K · 75%");
    expect(coverageLabel(0, 0)).toContain("0%");
  });
});

describe("coverageLabelColor", () => {
  it("picks black on light backgrounds", () => {
    for (const background of ["#257de0", "#8a8f98", "#338ced", "#96a1ae"]) {
      expect(coverageLabelColor(background)).toBe("#000000");
      expect(contrastRatio(background, coverageLabelColor(background))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("picks white on dark backgrounds", () => {
    expect(coverageLabelColor("#0e3d7e")).toBe("#ffffff");
    expect(contrastRatio("#0e3d7e", "#ffffff")).toBeGreaterThanOrEqual(4.5);
  });

  it("falls back to white for unparseable colors", () => {
    expect(coverageLabelColor("not-a-color")).toBe("#ffffff");
  });
});

describe("buildCoverageBarOption", () => {
  it("stacks tagged then untagged in one row, each labelled", () => {
    const { series } = build(750, 250);
    expect(series.map((s) => s.name)).toEqual(["Tagged", "Untagged"]);
    expect(series.map((s) => s.data[0])).toEqual([750, 250]);
    expect(series[0].label.formatter()).toContain("75%");
    expect(series[1].label.formatter()).toContain("25%");
    for (const segment of series) {
      expect(contrastRatio(segment.itemStyle.color, segment.label.color)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("hides the label of an empty segment and rounds the last visible end", () => {
    const { series } = build(100, 0);
    expect(series[1].label.show).toBe(false);
    expect(series[0].itemStyle.borderRadius).toEqual([0, 4, 4, 0]);
    expect(series[1].itemStyle.borderRadius).toBe(0);
  });
});
