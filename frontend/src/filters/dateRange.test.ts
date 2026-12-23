import { describe, expect, it } from "vitest";

import { RANGE_PRESETS } from "../state/url";
import {
  PRESET_LABELS,
  clickedRange,
  formatRangeLabel,
  presetLabel,
  rangeLabel,
  validateCustomRange,
} from "./dateRange";

describe("preset labels", () => {
  it("labels every preset in RANGE_PRESETS", () => {
    const expected = [
      "Month to date",
      "Last month",
      "Last 3 months",
      "Last 6 months",
      "Last 12 months",
      "Year to date",
      "All time",
    ];
    expect(RANGE_PRESETS.map(presetLabel)).toEqual(expected);
  });

  it("has exactly one non-empty label per preset", () => {
    expect(Object.keys(PRESET_LABELS).sort()).toEqual([...RANGE_PRESETS].sort());
    for (const preset of RANGE_PRESETS) {
      expect(PRESET_LABELS[preset].length).toBeGreaterThan(0);
    }
  });

  it("reads a label straight off the table", () => {
    expect(presetLabel("last_3m")).toBe("Last 3 months");
  });
});

describe("formatRangeLabel", () => {
  it("writes one year when both ends share it", () => {
    expect(formatRangeLabel("2026-07-01", "2026-09-30")).toBe("Jul 1 – Sep 30, 2026");
  });

  it("writes both years across a year boundary", () => {
    expect(formatRangeLabel("2025-12-01", "2026-02-28")).toBe(
      "Dec 1, 2025 – Feb 28, 2026",
    );
  });

  it("copes with a leap day", () => {
    expect(formatRangeLabel("2024-02-01", "2024-02-29")).toBe("Feb 1 – Feb 29, 2024");
  });

  it("writes a single day once, with its year", () => {
    expect(formatRangeLabel("2024-02-29", "2024-02-29")).toBe("Feb 29, 2024");
  });

  it("falls back to All dates when an end is empty", () => {
    expect(formatRangeLabel("", "")).toBe("All dates");
    expect(formatRangeLabel("2026-07-01", "")).toBe("All dates");
    expect(formatRangeLabel("", "2026-07-01")).toBe("All dates");
  });

  it("falls back to All dates for garbage and impossible days", () => {
    expect(formatRangeLabel("not-a-date", "2026-07-01")).toBe("All dates");
    expect(formatRangeLabel("2026-07-01", "07/01/2026")).toBe("All dates");
    expect(formatRangeLabel("2026-02-30", "2026-03-01")).toBe("All dates");
  });

  it("honours the locale argument", () => {
    expect(formatRangeLabel("2026-07-01", "2026-09-30", "en-GB")).not.toBe(
      formatRangeLabel("2026-07-01", "2026-09-30", "en-US"),
    );
  });
});

describe("rangeLabel", () => {
  it("resolves a trailing preset against the export's last day", () => {
    expect(rangeLabel({ preset: "last_3m" }, "2024-01-01", "2026-09-30")).toBe(
      "Jul 1 – Sep 30, 2026",
    );
  });

  it("resolves year to date from January 1", () => {
    expect(rangeLabel({ preset: "ytd" }, "2025-06-01", "2026-09-30")).toBe(
      "Jan 1 – Sep 30, 2026",
    );
  });

  it("spans years when a trailing preset crosses New Year", () => {
    expect(rangeLabel({ preset: "last_3m" }, "2025-01-01", "2026-01-15")).toBe(
      "Nov 1, 2025 – Jan 31, 2026",
    );
  });

  it("passes a custom range through", () => {
    expect(rangeLabel({ from: "2026-03-04", to: "2026-03-04" })).toBe("Mar 4, 2026");
  });

  it("shows the whole export for all time", () => {
    expect(rangeLabel({ preset: "all" }, "2026-01-01", "2026-12-31")).toBe(
      "Jan 1 – Dec 31, 2026",
    );
  });

  it("falls back to All dates without any dates", () => {
    expect(rangeLabel({ preset: "last_3m" }, null, null)).toBe("All dates");
  });
});

describe("validateCustomRange", () => {
  it("accepts a span inside the bounds", () => {
    expect(
      validateCustomRange("2026-07-01", "2026-07-31", "2026-01-01", "2026-12-31"),
    ).toEqual({ ok: true });
  });

  it("asks for both ends when either is missing or not a day", () => {
    const reason = { ok: false, reason: "Choose a start and end date." };
    expect(validateCustomRange("", "2026-07-31")).toEqual(reason);
    expect(validateCustomRange("2026-07-01", "")).toEqual(reason);
    expect(validateCustomRange("", "")).toEqual(reason);
    expect(validateCustomRange("2026-7-1", "2026-07-31")).toEqual(reason);
  });

  it("rejects a day the calendar does not have", () => {
    expect(validateCustomRange("2026-02-30", "2026-03-01")).toEqual({
      ok: false,
      reason: "Choose a start and end date.",
    });
    expect(validateCustomRange("2026-13-01", "2026-12-01")).toEqual({
      ok: false,
      reason: "Choose a start and end date.",
    });
  });

  it("rejects an inverted span", () => {
    expect(validateCustomRange("2026-08-01", "2026-07-01")).toEqual({
      ok: false,
      reason: "The start date must be on or before the end date.",
    });
  });

  it("rejects a start before the export's first day", () => {
    expect(validateCustomRange("2025-12-31", "2026-07-01", "2026-01-01", "2026-12-31")).toEqual({
      ok: false,
      reason: "The start date cannot be before Jan 1, 2026.",
    });
  });

  it("rejects an end after the export's last day", () => {
    expect(validateCustomRange("2026-07-01", "2027-01-01", "2026-01-01", "2026-12-31")).toEqual({
      ok: false,
      reason: "The end date cannot be after Dec 31, 2026.",
    });
  });

  it("accepts a single day and spans that touch the bounds", () => {
    expect(validateCustomRange("2026-07-01", "2026-07-01")).toEqual({ ok: true });
    expect(
      validateCustomRange("2026-01-01", "2026-12-31", "2026-01-01", "2026-12-31"),
    ).toEqual({ ok: true });
  });

  it("skips the bound checks when a bound is missing", () => {
    expect(validateCustomRange("2000-01-01", "2030-12-31")).toEqual({ ok: true });
    expect(validateCustomRange("2000-01-01", "2030-12-31", null, null)).toEqual({ ok: true });
  });

  it("ignores a bound that is not a parseable day", () => {
    expect(validateCustomRange("2000-01-01", "2030-12-31", "yesterday", "2026-02-30")).toEqual({
      ok: true,
    });
  });

  it("accepts a real leap day and rejects one in a common year", () => {
    expect(validateCustomRange("2024-02-29", "2024-02-29")).toEqual({ ok: true });
    expect(validateCustomRange("2023-02-29", "2023-03-01")).toEqual({
      ok: false,
      reason: "Choose a start and end date.",
    });
  });
});

describe("clickedRange", () => {
  const year = { from: "2026-01-10", to: "2026-11-17" };
  const september = { from: "2026-09-01", to: "2026-09-30" };

  it("keeps a span inside the export's dates", () => {
    expect(clickedRange(september, year, year.from, year.to)).toEqual(september);
    expect(clickedRange(september, year)).toEqual(september);
  });

  it("cuts the first and last month to the days the export has", () => {
    expect(clickedRange({ from: "2026-01-01", to: "2026-01-31" }, year, year.from, year.to)).toEqual({
      from: "2026-01-10",
      to: "2026-01-31",
    });
    expect(clickedRange({ from: "2026-11-01", to: "2026-11-30" }, year, year.from, year.to)).toEqual({
      from: "2026-11-01",
      to: "2026-11-17",
    });
  });

  it("is null when the span is the current range already, after the cut", () => {
    const month = { from: "2026-11-01", to: "2026-11-30" };
    expect(clickedRange(september, september, year.from, year.to)).toBeNull();
    expect(clickedRange(month, { from: "2026-11-01", to: "2026-11-17" }, year.from, year.to)).toBeNull();
  });

  it("is null for no span and for one outside the export", () => {
    expect(clickedRange(null, year)).toBeNull();
    expect(clickedRange({ from: "2025-01-01", to: "2025-01-31" }, year, year.from, year.to)).toBeNull();
  });
});
