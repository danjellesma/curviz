import { describe, expect, it } from "vitest";

import { chartAriaLabel } from "./aria";

describe("chartAriaLabel", () => {
  it("names the chart kind, subject and range", () => {
    expect(
      chartAriaLabel({
        kind: "stacked bar",
        subject: "net amortized cost by service",
        range: "Jul 1 – Sep 30, 2026",
      }),
    ).toBe("Stacked bar chart: net amortized cost by service, Jul 1 – Sep 30, 2026");
  });

  it("omits a missing range", () => {
    expect(chartAriaLabel({ kind: "treemap", subject: "cost breakdown by service" })).toBe(
      "Treemap chart: cost breakdown by service",
    );
    expect(
      chartAriaLabel({ kind: "treemap", subject: "cost breakdown by service", range: null }),
    ).toBe("Treemap chart: cost breakdown by service");
  });

  it("omits a whitespace-only range", () => {
    expect(
      chartAriaLabel({ kind: "treemap", subject: "cost breakdown by service", range: "   " }),
    ).toBe("Treemap chart: cost breakdown by service");
  });

  it("collapses and trims whitespace and keeps the kind's remaining casing", () => {
    expect(
      chartAriaLabel({
        kind: "  diverging   bar ",
        subject: "  biggest   movers\n",
        range: "  Oct 2026  ",
      }),
    ).toBe("Diverging bar chart: biggest movers, Oct 2026");
  });
});
