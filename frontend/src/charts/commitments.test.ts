import { describe, expect, it } from "vitest";

import {
  buildCoverageByServiceOption,
  buildUtilizationOption,
  coverageTooltipHtml,
  utilizationTooltipHtml,
} from "./commitments";
import { seriesColors } from "./palette";

const colors = seriesColors();

const input = {
  periods: ["2026-01-01", "2026-02-01"],
  lines: [
    { kind: "savings_plan" as const, name: "Savings Plans", values: [0.8, 0.9] },
    { kind: "reservation" as const, name: "Reservations", values: [null, 1] },
  ],
  colors,
  granularity: "month" as const,
};

type Opt = {
  legend: { show: boolean };
  grid?: { left: number; right: number; top: number; bottom: number; containLabel: boolean };
  yAxis: { min: number; max: number; axisLabel: { formatter: (v: number) => string } };
  xAxis: {
    min?: number;
    max?: number;
    data?: string[];
    boundaryGap?: boolean;
    axisLabel: { formatter: (v: never) => string; margin?: number };
  };
  series: { name: string; data: unknown[]; lineStyle?: { color: string }; label?: { formatter: (p: unknown) => string } }[];
  tooltip: { formatter: (p: unknown) => string };
};

describe("buildUtilizationOption", () => {
  const option = buildUtilizationOption(input) as Opt;

  it("fixes the value axis to 0..100% and keeps x labels clear of 0%", () => {
    expect(option.yAxis.min).toBe(0);
    expect(option.yAxis.max).toBe(1);
    expect((option.xAxis.axisLabel as { margin?: number }).margin).toBeGreaterThanOrEqual(14);
    expect(option.yAxis.axisLabel.formatter(0.25)).toBe("25%");
    expect(option.yAxis.axisLabel.formatter(0)).toBe("0%");
    expect(option.yAxis.axisLabel.formatter(1)).toBe("100%");
  });

  it("insets the categories and leaves breathing room around the plot", () => {
    expect(option.xAxis.boundaryGap).toBe(true);
    expect(option.grid?.containLabel).toBe(true);
    expect(option.grid?.right).toBeGreaterThan(0);
    expect(option.grid?.left).toBe(12);
    expect(option.grid?.bottom).toBe(12);
  });

  it("draws a line per kind in its own slot and keeps gaps as null", () => {
    expect(option.series.map((s) => s.name)).toEqual(["Savings Plans", "Reservations"]);
    expect(option.series[0].lineStyle?.color).toBe(colors.series[0]);
    expect(option.series[1].lineStyle?.color).toBe(colors.series[1]);
    expect(option.series[1].data).toEqual([null, 1]);
    expect(option.legend.show).toBe(true);
  });

  it("keeps a lone kind's slot and hides its legend", () => {
    const only = buildUtilizationOption({ ...input, lines: [input.lines[1]] }) as Opt;
    expect(only.legend.show).toBe(false);
    expect(only.series[0].lineStyle?.color).toBe(colors.series[1]);
  });

  it("labels the axis periods", () => {
    expect((option.xAxis.axisLabel.formatter as (v: string) => string)("2026-01-01")).toBe("Jan 2026");
  });
});

describe("utilizationTooltipHtml", () => {
  it("shows the period and a percent per kind, escaped", () => {
    const html = utilizationTooltipHtml(
      [
        { seriesName: "Savings Plans", axisValue: "2026-02-01", value: 0.9 },
        { seriesName: "<b>x</b>", axisValue: "2026-02-01", value: null },
      ],
      input,
    );
    expect(html).toContain("Feb");
    expect(html).toContain("90%");
    expect(html).toContain("—");
    expect(html).toContain("curviz-key-1");
    expect(html).not.toContain("<b>");
    expect(html).not.toContain("style=");
  });
});

describe("buildCoverageByServiceOption", () => {
  const entries = [
    { service: "AmazonEC2", coverage: 0.75, covered: 300, eligible: 100 },
    { service: "AmazonRDS", coverage: 0.05, covered: 5, eligible: 95 },
  ];
  const option = buildCoverageByServiceOption({ entries, colors, currency: "USD" }) as Opt;

  it("uses a 0..100% axis, the services as categories and a percent label", () => {
    expect(option.xAxis.min).toBe(0);
    expect(option.xAxis.max).toBe(1);
    expect(option.series[0].data).toEqual([0.75, 0.05]);
    expect(option.series[0].label?.formatter({ value: 0.75 })).toBe("75%");
    expect(option.series[0].label?.formatter({ value: 0.05 })).toBe("5.0%");
  });

  it("builds the tooltip from the hovered entry", () => {
    const html = option.tooltip.formatter({ dataIndex: 1 });
    expect(html).toContain("AmazonRDS");
    expect(html).toContain("5.0%");
    expect(option.tooltip.formatter({ dataIndex: 9 })).toBe("");
  });

  it("escapes the service and shows a dash for unknown eligible spend", () => {
    const html = coverageTooltipHtml(
      { service: "<i>", coverage: 0.5, covered: 1, eligible: null },
      "USD",
    );
    expect(html).not.toContain("<i>");
    expect(html).toContain("—");
  });
});
