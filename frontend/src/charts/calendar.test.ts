import { describe, expect, it } from "vitest";

import {
  buildCalendarModel,
  buildCalendarOption,
  calendarTooltipHtml,
  monthLabels,
  weekdayIndex,
} from "./calendar";

const colors = {
  series: [],
  other: "#8a8f98",
  text: "#1d232b",
  muted: "#68717d",
  line: "#dfe3e8",
  surface: "#ffffff",
};
const ramp = ["#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"];

describe("buildCalendarModel", () => {
  it("puts Monday on row 0 and starts a new column each Monday", () => {
    // 2026-03-04 is a Wednesday.
    const model = buildCalendarModel(
      { from: "2026-03-04", to: "2026-03-10" },
      new Map([["2026-03-04", 5]]),
    );
    expect(model?.weeks).toEqual(["2026-03-02", "2026-03-09"]);
    expect(model?.cells[0]).toMatchObject({ date: "2026-03-04", week: 0, weekday: 2, value: 5 });
    expect(model?.cells[5]).toMatchObject({ date: "2026-03-09", week: 1, weekday: 0, value: 0 });
    expect(model?.cells).toHaveLength(7);
  });

  it("draws only the days of the span, so the rest of the week is empty", () => {
    const model = buildCalendarModel({ from: "2026-03-04", to: "2026-03-05" }, new Map());
    expect(model?.cells.map((cell) => cell.weekday)).toEqual([2, 3]);
  });

  it("tracks the value range and rejects an empty span", () => {
    const model = buildCalendarModel(
      { from: "2026-03-02", to: "2026-03-04" },
      new Map([
        ["2026-03-02", 10],
        ["2026-03-03", 40],
      ]),
    );
    expect([model?.min, model?.max]).toEqual([0, 40]);
    expect(buildCalendarModel({ from: "2026-03-05", to: "2026-03-04" }, new Map())).toBeNull();
    expect(buildCalendarModel({ from: "", to: "" }, new Map())).toBeNull();
  });

  it("knows the weekday", () => {
    expect(weekdayIndex({ year: 2026, month: 3, day: 8 })).toBe(6);
  });
});

describe("monthLabels", () => {
  it("labels the week that holds the 1st and the first column when the next label is far", () => {
    const model = buildCalendarModel({ from: "2026-01-02", to: "2026-03-20" }, new Map());
    const labels = monthLabels(model!);
    expect(labels[0]).toBe("Jan");
    expect(labels[model!.cells.find((cell) => cell.date === "2026-02-01")!.week]).toBe("Feb");
    expect(labels.filter(Boolean)).toEqual(["Jan", "Feb", "Mar"]);
  });

  it("does not stack the first label on a month start one week later", () => {
    const model = buildCalendarModel({ from: "2026-01-28", to: "2026-02-20" }, new Map());
    expect(monthLabels(model!).filter(Boolean)).toEqual(["Feb"]);
  });

  it("adds the year to January and the first label across years", () => {
    const model = buildCalendarModel({ from: "2025-11-03", to: "2026-02-15" }, new Map());
    expect(monthLabels(model!).filter(Boolean)).toEqual(["Nov 2025", "Dec", "Jan 2026", "Feb"]);
  });
});

describe("buildCalendarOption", () => {
  const model = buildCalendarModel(
    { from: "2026-03-02", to: "2026-03-15" },
    new Map([
      ["2026-03-02", 1200],
      ["2026-03-03", 3400],
    ]),
  )!;
  const option = buildCalendarOption({ model, colors, ramp, currency: "USD", measure: "Unblended cost" }) as any;

  it("is a heatmap with a cell per drawn day on week and weekday axes", () => {
    expect(option.series[0].type).toBe("heatmap");
    expect(option.series[0].data).toHaveLength(14);
    expect(option.series[0].data[1]).toEqual({ value: [0, 1, 3400], date: "2026-03-03" });
    expect(option.xAxis.data.slice(0, 2)).toEqual(["2026-03-02", "2026-03-09"]);
    expect(option.yAxis.data[0]).toBe("Mon");
    expect(option.yAxis.inverse).toBe(true);
  });

  it("colors the ramp from the sequential steps with formatted money bounds", () => {
    expect(option.visualMap.inRange.color).toEqual(ramp);
    expect([option.visualMap.min, option.visualMap.max]).toEqual([0, 3400]);
    expect(option.visualMap.text).toEqual(["$3.40K", "$0"]);
    expect(option.visualMap.formatter(3400)).toBe("$3.40K");
    expect(option.visualMap.formatter(0)).toBe("$0");
  });

  it("keeps the ramp usable when every day costs the same", () => {
    const flat = buildCalendarModel({ from: "2026-03-02", to: "2026-03-03" }, new Map([["2026-03-02", 5], ["2026-03-03", 5]]))!;
    const flatOption = buildCalendarOption({ model: flat, colors, ramp, measure: "Cost" }) as any;
    expect(flatOption.visualMap.max).toBeGreaterThan(flatOption.visualMap.min);
  });

  it("draws a single day at a month's cell width, on a ramp from zero", () => {
    const day = buildCalendarModel({ from: "2026-03-04", to: "2026-03-04" }, new Map([["2026-03-04", 1200]]))!;
    const dayOption = buildCalendarOption({ model: day, colors, ramp, currency: "USD", measure: "Cost" }) as any;
    expect(dayOption.series[0].data).toEqual([{ value: [0, 2, 1200], date: "2026-03-04" }]);
    expect(dayOption.xAxis.data).toEqual(["2026-03-02", "2026-03-09", "2026-03-16", "2026-03-23", "2026-03-30"]);
    expect(dayOption.xAxis.axisLabel.formatter("2026-03-02", 0)).toBe("Mar");
    expect(dayOption.visualMap.text).toEqual(["$1.20K", "$0"]);
  });

  it("adds no columns to a span that fills the grid", () => {
    const long = buildCalendarModel({ from: "2026-01-01", to: "2026-03-31" }, new Map())!;
    const longOption = buildCalendarOption({ model: long, colors, ramp, measure: "Cost" }) as any;
    expect(longOption.xAxis.data).toEqual(long.weeks);
  });

  it("builds a tooltip with the date and smart money, escaped", () => {
    const html = calendarTooltipHtml({ data: { date: "2026-03-03" }, value: [0, 1, 3400] }, "USD", "A <b>cost</b>");
    expect(html).toContain("Mar 3, 2026");
    expect(html).toContain("$3,400");
    expect(html).toContain("A &lt;b&gt;cost&lt;/b&gt;");
    expect(calendarTooltipHtml({}, "USD", "Cost")).toBe("");
  });

  it("labels the week columns by month", () => {
    expect(option.xAxis.axisLabel.formatter("2026-03-02", 0)).toBe("Mar");
    expect(option.xAxis.axisLabel.formatter("2026-03-09", 1)).toBe("");
  });
});
