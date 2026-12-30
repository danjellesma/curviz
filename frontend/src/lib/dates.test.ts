import { describe, expect, it } from "vitest";

import {
  addDays,
  addMonths,
  compareIsoDates,
  daysInMonth,
  formatIsoDate,
  inclusiveDays,
  inclusiveMonths,
  isoMonth,
  monthSpan,
  monthStart,
  monthsOverlap,
  parseIsoDate,
  parseRange,
  previousRange,
  sameMonth,
  spansYears,
} from "./dates";

describe("parseIsoDate / formatIsoDate", () => {
  it("accepts a real calendar day", () => {
    expect(parseIsoDate("2026-11-17")).toEqual({ year: 2026, month: 11, day: 17 });
    expect(parseIsoDate("2024-02-29")).toEqual({ year: 2024, month: 2, day: 29 });
    expect(formatIsoDate({ year: 2026, month: 1, day: 5 })).toBe("2026-01-05");
  });

  it("rejects impossible or malformed days", () => {
    expect(parseIsoDate("2026-02-30")).toBeNull();
    expect(parseIsoDate("2025-02-29")).toBeNull();
    expect(parseIsoDate("2026-13-01")).toBeNull();
    expect(parseIsoDate("2026-1-01")).toBeNull();
    expect(parseIsoDate("")).toBeNull();
    expect(parseIsoDate(null)).toBeNull();
    expect(parseIsoDate(undefined)).toBeNull();
  });
});

describe("daysInMonth", () => {
  it("knows leap years and the 30-day months", () => {
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2000, 2)).toBe(29);
    expect(daysInMonth(1900, 2)).toBe(28);
    expect(daysInMonth(2026, 4)).toBe(30);
    expect(daysInMonth(2026, 11)).toBe(30);
    expect(daysInMonth(2026, 1)).toBe(31);
  });
});

describe("addDays", () => {
  it("crosses month, year and leap-day boundaries", () => {
    expect(formatIsoDate(addDays({ year: 2026, month: 12, day: 31 }, 1))).toBe("2027-01-01");
    expect(formatIsoDate(addDays({ year: 2026, month: 3, day: 1 }, -1))).toBe("2026-02-28");
    expect(formatIsoDate(addDays({ year: 2024, month: 2, day: 28 }, 1))).toBe("2024-02-29");
    expect(formatIsoDate(addDays({ year: 2024, month: 3, day: 1 }, -1))).toBe("2024-02-29");
  });
});

describe("monthStart / sameMonth / compareIsoDates", () => {
  it("moves to the first of the month", () => {
    expect(formatIsoDate(monthStart({ year: 2026, month: 11, day: 17 }))).toBe("2026-11-01");
  });

  it("compares year and month only", () => {
    expect(sameMonth({ year: 2026, month: 11, day: 1 }, { year: 2026, month: 11, day: 30 })).toBe(
      true,
    );
    expect(sameMonth({ year: 2026, month: 11, day: 30 }, { year: 2026, month: 12, day: 1 })).toBe(
      false,
    );
  });

  it("orders dates by year, month, then day", () => {
    expect(
      compareIsoDates({ year: 2025, month: 12, day: 31 }, { year: 2026, month: 1, day: 1 }),
    ).toBeLessThan(0);
    expect(compareIsoDates({ year: 2026, month: 3, day: 2 }, { year: 2026, month: 3, day: 2 })).toBe(
      0,
    );
  });
});

describe("inclusiveDays", () => {
  it("counts both ends", () => {
    expect(inclusiveDays("2026-09-01", "2026-09-30")).toBe(30);
    expect(inclusiveDays("2026-09-01", "2026-09-01")).toBe(1);
    expect(inclusiveDays("2026-01-01", "2026-12-31")).toBe(365);
    expect(inclusiveDays("2024-02-01", "2024-02-29")).toBe(29);
    // January 31 + February 28 + March 1.
    expect(inclusiveDays("2026-01-01", "2026-03-01")).toBe(60);
  });

  it("is 0 for an inverted or unparseable span", () => {
    expect(inclusiveDays("2026-09-30", "2026-09-01")).toBe(0);
    expect(inclusiveDays("", "2026-09-30")).toBe(0);
    expect(inclusiveDays("yesterday", "2026-02-01")).toBe(0);
  });
});

describe("parseRange", () => {
  it("reads both ends of a span, a single day included", () => {
    const day = { year: 2026, month: 9, day: 1 };
    expect(parseRange("2026-09-01", "2026-09-30")).toEqual({ start: day, end: { ...day, day: 30 } });
    expect(parseRange("2026-09-01", "2026-09-01")).toEqual({ start: day, end: day });
  });

  it("is null for an inverted span or an end that is not a real day", () => {
    expect(parseRange("2026-09-30", "2026-09-01")).toBeNull();
    expect(parseRange("2026-02-01", "2026-02-30")).toBeNull();
    expect(parseRange("", "2026-09-30")).toBeNull();
    expect(parseRange("2026-09-01", null)).toBeNull();
  });
});

describe("inclusiveMonths", () => {
  it("counts every month the span touches", () => {
    const at = (year: number, month: number, day: number) => ({ year, month, day });
    expect(inclusiveMonths(at(2026, 3, 31), at(2026, 3, 31))).toBe(1);
    expect(inclusiveMonths(at(2025, 12, 31), at(2026, 2, 1))).toBe(3);
  });
});

describe("isoMonth", () => {
  it("is the month of a day or a month, and null for anything else", () => {
    expect(isoMonth("2026-09-15")).toBe("2026-09");
    expect(isoMonth("2026-09")).toBe("2026-09");
    expect(isoMonth("")).toBeNull();
    expect(isoMonth("Total")).toBeNull();
  });
});

describe("monthsOverlap", () => {
  it("is true when the spans share a month", () => {
    expect(
      monthsOverlap(
        { from: "2026-09-01", to: "2026-11-30" },
        { from: "2025-12-01", to: "2026-11-30" },
      ),
    ).toBe(true);
    expect(
      monthsOverlap({ from: "2026-11-17", to: "2026-11-30" }, { from: "2025-12-01", to: "2026-11-30" }),
    ).toBe(true);
  });

  it("is false when they do not touch", () => {
    expect(
      monthsOverlap(
        { from: "2027-01-01", to: "2027-01-31" },
        { from: "2025-12-01", to: "2026-11-30" },
      ),
    ).toBe(false);
    expect(monthsOverlap({ from: "", to: "" }, { from: "2025-12-01", to: "2026-11-30" })).toBe(
      false,
    );
  });
});

describe("previousRange", () => {
  it("shifts the span back by its own length", () => {
    expect(previousRange("2026-09-01", "2026-09-30")).toEqual({
      from: "2026-08-02",
      to: "2026-08-31",
    });
  });

  it("handles a single day", () => {
    expect(previousRange("2026-09-01", "2026-09-01")).toEqual({
      from: "2026-08-31",
      to: "2026-08-31",
    });
  });

  it("crosses a year boundary", () => {
    expect(previousRange("2026-01-01", "2026-01-31")).toEqual({
      from: "2025-12-01",
      to: "2025-12-31",
    });
  });

  it("is null when an end is not a day or the span is inverted", () => {
    expect(previousRange("", "2026-09-30")).toBeNull();
    expect(previousRange("2026-09-30", "2026-09-01")).toBeNull();
  });
});

describe("spansYears", () => {
  it("is true only when the dates cover two calendar years", () => {
    expect(spansYears(["2026-11-01", "2026-12-01"])).toBe(false);
    expect(spansYears(["2025-12-01", "2026-01-01"])).toBe(true);
    expect(spansYears([])).toBe(false);
  });
});

describe("addMonths", () => {
  it("clamps to the target month's last day and crosses years", () => {
    expect(addMonths({ year: 2026, month: 3, day: 31 }, -1)).toEqual({ year: 2026, month: 2, day: 28 });
    expect(addMonths({ year: 2026, month: 1, day: 15 }, -2)).toEqual({ year: 2025, month: 11, day: 15 });
  });
});

describe("monthSpan", () => {
  it("covers the whole month, leap years included", () => {
    expect(monthSpan("2026-09-01")).toEqual({ from: "2026-09-01", to: "2026-09-30" });
    expect(monthSpan("2024-02-15")).toEqual({ from: "2024-02-01", to: "2024-02-29" });
  });

  it("is null for something that is not a day", () => {
    expect(monthSpan("2026-09")).toBeNull();
    expect(monthSpan("")).toBeNull();
  });
});
