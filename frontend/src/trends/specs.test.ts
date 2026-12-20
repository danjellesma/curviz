import { describe, expect, it } from "vitest";

import type { Meta } from "../data/source";
import { defaultState, type ViewState } from "../state/url";
import { CALENDAR_MAX_DAYS, buildTrendsQueries, capCalendarSpan, moversChoice } from "./specs";

const meta = {
  currency: "USD",
  files: 1,
  warnings: [],
  tag_keys: [],
  measures: ["unblended"],
  date_min: "2025-01-01",
  date_max: "2026-06-30",
} as Meta;

describe("capCalendarSpan", () => {
  it("keeps a range of up to a year", () => {
    const range = { from: "2026-01-01", to: "2026-12-31" };
    expect(capCalendarSpan(range)).toEqual({ span: range, capped: false });
  });

  it("cuts a longer range to its last 365 days", () => {
    const { span, capped } = capCalendarSpan({ from: "2025-01-01", to: "2026-06-30" });
    expect(capped).toBe(true);
    expect(span).toEqual({ from: "2025-07-01", to: "2026-06-30" });
    expect(CALENDAR_MAX_DAYS).toBe(365);
  });
});

describe("buildTrendsQueries", () => {
  const state: ViewState = {
    ...defaultState(meta),
    range: { from: "2026-06-01", to: "2026-06-30" },
  };

  it("groups the current and comparison specs by the dimension over two windows", () => {
    const queries = buildTrendsQueries(state, meta, "account", "previous");
    expect(queries.current.group_by).toEqual(["account"]);
    expect(queries.current.start).toBe("2026-06-01");
    expect(queries.comparison?.group_by).toEqual(["account"]);
    expect(queries.comparison?.start).toBe("2026-05-02");
    expect(queries.comparison?.end).toBe("2026-05-31");
  });

  it("compares with the same dates a year earlier", () => {
    const queries = buildTrendsQueries(state, meta, "service", "year");
    expect(queries.comparison?.start).toBe("2025-06-01");
    expect(queries.comparison?.end).toBe("2025-06-30");
  });

  it("asks for one total per day over the range", () => {
    const queries = buildTrendsQueries(state, meta, "service", "previous");
    expect(queries.daily.granularity).toBe("day");
    expect(queries.daily.group_by).toBeUndefined();
    expect(queries.calendarCapped).toBe(false);
  });
});

describe("moversChoice", () => {
  const known = {
    ...meta,
    dimensions: [{ key: "service", label: "Service", count: 3 }],
    tag_keys: ["team"],
  } as Meta;
  const state: ViewState = {
    ...defaultState(meta),
    range: { from: "2026-06-01", to: "2026-06-30" },
  };

  it("keeps a dimension and a comparison the export can serve", () => {
    const choice = moversChoice(state, known, "tag:team", "year");
    expect(choice.dimension).toBe("tag:team");
    expect(choice.options.map((option) => option.key)).toContain("tag:team");
    expect(choice.comparison).toBe("year");
  });

  it("falls back for a tag key or an earlier year the export lacks", () => {
    const early: ViewState = { ...state, range: { from: "2025-02-01", to: "2025-02-28" } };
    const choice = moversChoice(early, known, "tag:gone", "year");
    expect(choice.dimension).toBe("service");
    expect(choice.dimensionLabel).toBe("Service");
    expect(choice.comparison).toBe("previous");
  });
});
