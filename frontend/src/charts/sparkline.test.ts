import { describe, expect, it } from "vitest";

import { sparklineOption } from "./sparkline";

interface SparklineShape {
  animation?: boolean;
  grid?: Record<string, unknown>;
  tooltip?: { show?: boolean };
  xAxis?: { type?: string; show?: boolean; boundaryGap?: boolean; data?: string[] };
  yAxis?: { type?: string; show?: boolean; scale?: boolean };
  series?: Array<Record<string, unknown>>;
}

function option(values: readonly number[]): SparklineShape {
  return sparklineOption(values) as unknown as SparklineShape;
}

describe("sparklineOption", () => {
  it("draws a plain line with no axes, gridlines, labels, tooltip or animation", () => {
    const result = option([2, 4, 3]);
    expect(result.animation).toBe(false);
    expect(result.tooltip).toEqual({ show: false });
    expect(result.grid).toEqual({ left: 0, right: 0, top: 2, bottom: 2, containLabel: false });
    expect(result.xAxis).toEqual({
      type: "category",
      show: false,
      boundaryGap: false,
      data: ["0", "1", "2"],
    });
    expect(result.yAxis).toEqual({ type: "value", show: false, scale: true });
  });

  it("emits exactly one silent line series with the values in order", () => {
    const result = option([2, 4, 3]);
    expect(result.series).toHaveLength(1);
    expect(result.series?.[0]).toEqual({
      type: "line",
      data: [2, 4, 3],
      showSymbol: false,
      silent: true,
      lineStyle: { width: 2 },
      emphasis: { disabled: true },
    });
  });

  it("copies the values so later mutation of the input cannot leak in", () => {
    const values = [1, 2];
    const result = option(values);
    values.push(3);
    expect(result.series?.[0]?.data).toEqual([1, 2]);
    expect(result.xAxis?.data).toEqual(["0", "1"]);
  });

  it("handles an empty series without throwing", () => {
    expect(() => sparklineOption([])).not.toThrow();
    const result = option([]);
    expect(result.series?.[0]?.data).toEqual([]);
    expect(result.xAxis?.data).toEqual([]);
  });

  it("handles a single point without throwing", () => {
    const result = option([42]);
    expect(result.series?.[0]?.data).toEqual([42]);
    expect(result.xAxis?.data).toEqual(["0"]);
  });
});
