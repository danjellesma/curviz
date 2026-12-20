import { describe, expect, it } from "vitest";

import type { Meta } from "../data/source";
import {
  CHART_OPTIONS,
  GRANULARITY_OPTIONS,
  NO_GROUP,
  daySpan,
  defaultGranularity,
  effectiveGranularity,
  groupColumnLabel,
  groupLabel,
  groupOptions,
  wantsDataZoom,
} from "./controls";

function meta(overrides: Partial<Meta> = {}): Meta {
  return {
    currency: "USD",
    files: 1,
    warnings: [],
    tag_keys: [],
    measures: ["net_amortized"],
    date_min: "2025-12-01",
    date_max: "2026-12-31",
    ...overrides,
  };
}

describe("groupOptions", () => {
  it("offers None first, then the dimensions and tag keys in picker order", () => {
    const options = groupOptions(
      meta({
        dimensions: [
          { key: "service", label: "Service", count: 15 },
          { key: "account", label: "Account", count: 6 },
        ],
        tag_keys: ["team", "env"],
      }),
    );

    expect(options).toEqual([
      { key: NO_GROUP, label: "None (total)" },
      { key: "service", label: "Service" },
      { key: "account", label: "Account" },
      { key: "tag:team", label: "tag: team" },
      { key: "tag:env", label: "tag: env" },
    ]);
  });

  it("deduplicates tag keys", () => {
    const options = groupOptions(
      meta({
        dimensions: [
          { key: "service", label: "Service", count: 1 },
          { key: "account", label: "Account", count: 1 },
        ],
        tag_keys: ["team", "team"],
      }),
    );

    expect(options.map((option) => option.key)).toEqual([
      NO_GROUP,
      "service",
      "account",
      "tag:team",
    ]);
  });

  it("is just None when the export has no dimensions or tags", () => {
    expect(groupOptions(meta())).toEqual([{ key: NO_GROUP, label: "None (total)" }]);
  });
});

describe("menu options", () => {
  it("lists the three granularities and the three chart forms", () => {
    expect(GRANULARITY_OPTIONS.map((option) => option.key)).toEqual(["day", "week", "month"]);
    expect(GRANULARITY_OPTIONS.map((option) => option.label)).toEqual(["Day", "Week", "Month"]);
    expect(CHART_OPTIONS.map((option) => option.key)).toEqual(["bar", "line", "area"]);
    expect(CHART_OPTIONS.map((option) => option.label)).toEqual([
      "Stacked bar",
      "Line",
      "Stacked area",
    ]);
  });
});

describe("daySpan", () => {
  it("counts both ends of the span", () => {
    expect(daySpan("2026-01-01", "2026-01-01")).toBe(1);
    expect(daySpan("2026-01-01", "2026-01-31")).toBe(31);
    // January 31 + February 28 + March 1.
    expect(daySpan("2026-01-01", "2026-03-01")).toBe(60);
    expect(daySpan("2024-02-01", "2024-02-29")).toBe(29);
  });

  it("is 0 for an inverted, unparseable or empty span", () => {
    expect(daySpan("2026-03-01", "2026-02-01")).toBe(0);
    expect(daySpan("yesterday", "2026-02-01")).toBe(0);
    expect(daySpan("", "")).toBe(0);
  });
});

describe("defaultGranularity", () => {
  it("uses day up to 62 days and month beyond it", () => {
    // 62 days: Jan 1 + 62 days lands on Mar 3 (31 + 28 + 3).
    expect(daySpan("2026-01-01", "2026-03-03")).toBe(62);
    expect(defaultGranularity("2026-01-01", "2026-03-03")).toBe("day");

    expect(daySpan("2026-01-01", "2026-03-04")).toBe(63);
    expect(defaultGranularity("2026-01-01", "2026-03-04")).toBe("month");
  });

  it("is day when the export has no dates at all", () => {
    expect(defaultGranularity("", "")).toBe("day");
  });
});

describe("effectiveGranularity", () => {
  it("computes the auto choice from the range", () => {
    expect(effectiveGranularity("auto", "2026-01-01", "2026-01-30")).toBe("day");
    expect(effectiveGranularity("auto", "2026-01-01", "2026-03-31")).toBe("month");
  });

  it("keeps an explicit day, week or month", () => {
    expect(effectiveGranularity("week", "2026-01-01", "2026-03-31")).toBe("week");
    expect(effectiveGranularity("day", "2026-01-01", "2026-03-31")).toBe("day");
    expect(effectiveGranularity("month", "2026-01-01", "2026-01-05")).toBe("month");
  });
});

describe("wantsDataZoom", () => {
  it("is false at 120 daily days and true above it", () => {
    // Jan 31 + Feb 28 + Mar 31 + Apr 30 = 120.
    expect(daySpan("2026-01-01", "2026-04-30")).toBe(120);
    expect(wantsDataZoom("day", "2026-01-01", "2026-04-30")).toBe(false);
    expect(wantsDataZoom("day", "2026-01-01", "2026-05-01")).toBe(true);
  });

  it("never zooms weekly or monthly buckets", () => {
    expect(wantsDataZoom("week", "2024-01-01", "2026-12-31")).toBe(false);
    expect(wantsDataZoom("month", "2024-01-01", "2026-12-31")).toBe(false);
  });
});

describe("groupLabel", () => {
  it("reads by <key>, or no grouping (total)", () => {
    expect(groupLabel("service")).toBe("by service");
    expect(groupLabel("tag:team")).toBe("by tag:team");
    expect(groupLabel(null)).toBe("no grouping (total)");
  });
});

describe("groupColumnLabel", () => {
  it("capitalises a dimension, keeps a tag key, and says Group without a grouping", () => {
    expect(groupColumnLabel("service")).toBe("Service");
    expect(groupColumnLabel("usage_type")).toBe("Usage type");
    expect(groupColumnLabel("tag:team")).toBe("tag: team");
    expect(groupColumnLabel(null)).toBe("Group");
    expect(groupColumnLabel(NO_GROUP)).toBe("Group");
  });
});
