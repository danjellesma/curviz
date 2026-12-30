import { describe, expect, it } from "vitest";

import {
  averagePerDay,
  computeDelta,
  computeKpis,
  coveredDays,
  forecastValue,
  forecastWindow,
  previousPeriodLabel,
} from "./kpi";

describe("forecastWindow", () => {
  it("covers the incomplete last month up to date_max", () => {
    expect(forecastWindow({ from: "2026-09-01", to: "2026-11-30" }, "2026-11-17")).toEqual({
      from: "2026-11-01",
      to: "2026-11-17",
      daysElapsed: 17,
      daysInMonth: 30,
    });
  });

  it("is null when the last month is complete", () => {
    expect(forecastWindow({ from: "2026-09-01", to: "2026-11-30" }, "2026-11-30")).toBeNull();
  });

  it("is null when the range does not end in the data's last month", () => {
    expect(forecastWindow({ from: "2026-08-01", to: "2026-10-31" }, "2026-11-17")).toBeNull();
  });

  it("is null without a data end", () => {
    expect(forecastWindow({ from: "2026-09-01", to: "2026-11-30" }, null)).toBeNull();
  });

  it("uses the leap February when that is the last month", () => {
    expect(forecastWindow({ from: "2024-01-01", to: "2024-02-29" }, "2024-02-10")).toMatchObject({
      from: "2024-02-01",
      to: "2024-02-10",
      daysElapsed: 10,
      daysInMonth: 29,
    });
  });
});

describe("forecastValue", () => {
  const window = {
    from: "2026-11-01",
    to: "2026-11-17",
    daysElapsed: 17,
    daysInMonth: 30,
  };

  it("scales month-to-date spend to the whole month", () => {
    expect(forecastValue(170, window)).toBeCloseTo(300, 10);
  });

  it("is 0 when no day has elapsed or the cost is not a number", () => {
    expect(forecastValue(170, { ...window, daysElapsed: 0 })).toBe(0);
    expect(forecastValue(Number.NaN, window)).toBe(0);
  });
});

describe("coveredDays / averagePerDay", () => {
  it("clamps the range to the export's bounds", () => {
    expect(coveredDays({ from: "2026-09-01", to: "2026-11-30" }, "2026-01-01", "2026-11-17")).toBe(
      78,
    );
    expect(coveredDays({ from: "2026-09-01", to: "2026-09-30" }, "2026-01-01", "2026-11-17")).toBe(
      30,
    );
  });

  it("falls back to the range when the export has no dates", () => {
    expect(coveredDays({ from: "2026-09-01", to: "2026-09-30" }, null, null)).toBe(30);
  });

  it("is 0 for a range outside the data", () => {
    expect(coveredDays({ from: "2027-01-01", to: "2027-01-31" }, "2026-01-01", "2026-11-17")).toBe(
      0,
    );
  });

  it("divides the total by the covered days", () => {
    expect(averagePerDay(780, { from: "2026-09-01", to: "2026-11-30" }, "2026-01-01", "2026-11-17")).toBe(
      10,
    );
    expect(averagePerDay(500, { from: "2027-01-01", to: "2027-01-31" }, "2026-01-01", "2026-11-17")).toBe(
      0,
    );
  });
});

describe("computeDelta", () => {
  it("reports the money change and the percent", () => {
    expect(computeDelta(110, 100)).toEqual({ value: 10, percent: 0.1 });
    expect(computeDelta(80, 100).value).toBe(-20);
  });

  it("reads a rise from a negative total as a rise", () => {
    expect(computeDelta(50, -100)).toEqual({ value: 150, percent: 1.5 });
  });

  it("has no percent when the previous total is 0", () => {
    expect(computeDelta(52, 0)).toEqual({ value: 52, percent: null });
    expect(computeDelta(0, 0)).toEqual({ value: 0, percent: null });
  });
});

describe("computeKpis", () => {
  it("assembles the tiles, including the forecast on an incomplete month", () => {
    const kpis = computeKpis({
      total: 3400,
      previousTotal: 3000,
      range: { from: "2026-09-01", to: "2026-11-30" },
      dateMin: "2026-01-01",
      dateMax: "2026-11-17",
      monthToDateCost: 170,
      servicesWithSpend: 12,
    });

    expect(kpis.total).toBe(3400);
    expect(kpis.delta).toEqual({ value: 400, percent: 400 / 3000 });
    expect(kpis.days).toBe(78);
    expect(kpis.averagePerDay).toBeCloseTo(3400 / 78, 10);
    expect(kpis.servicesWithSpend).toBe(12);
    expect(kpis.forecast).toMatchObject({
      daysElapsed: 17,
      daysInMonth: 30,
      value: 300,
    });
  });

  it("has no forecast tile on a complete month even when a cost was passed", () => {
    const kpis = computeKpis({
      total: 3400,
      previousTotal: 3000,
      range: { from: "2026-09-01", to: "2026-11-30" },
      dateMax: "2026-11-30",
      monthToDateCost: 170,
      servicesWithSpend: 12,
    });

    expect(kpis.forecast).toBeNull();
  });

  it("has no forecast tile when the forecast query has not run", () => {
    const kpis = computeKpis({
      total: 3400,
      previousTotal: 0,
      range: { from: "2026-09-01", to: "2026-11-30" },
      dateMax: "2026-11-17",
      monthToDateCost: null,
      servicesWithSpend: 0,
    });

    expect(kpis.delta.percent).toBeNull();
    expect(kpis.forecast).toBeNull();
  });
});

describe("previousPeriodLabel", () => {
  it("counts the days of the selected range", () => {
    expect(previousPeriodLabel({ from: "2026-09-01", to: "2026-11-30" })).toBe("the previous 91 days");
    expect(previousPeriodLabel({ from: "2026-09-01", to: "2026-09-01" })).toBe("the previous day");
    expect(previousPeriodLabel({ from: "", to: "" })).toBe("the previous period");
  });
});
