import { afterEach, describe, expect, it, vi } from "vitest";

import {
  formatChangePercent,
  formatCount,
  formatDelta,
  formatDeltaSpoken,
  formatMoneyCompact,
  formatMoneyCompactSigned,
  formatMoneyExact,
  formatMoneyExactSigned,
  formatMoneySmart,
  formatMoneySmartSigned,
  formatPercent,
  formatPeriod,
  makeAxisMoneyFormatter,
} from "./format";

describe("formatMoneyExact", () => {
  it("matches the §4.1 examples", () => {
    expect(formatMoneyExact(1_234_567.89)).toBe("$1,234,567.89");
    expect(formatMoneyExact(0.42)).toBe("$0.42");
    expect(formatMoneyExact(0.004)).toBe("<$0.01");
    expect(formatMoneyExact(0)).toBe("$0.00");
  });

  it("signs tiny amounts and negatives", () => {
    expect(formatMoneyExact(-0.004)).toBe("-<$0.01");
    expect(formatMoneyExact(-1_234.5)).toBe("-$1,234.50");
    expect(formatMoneyExact(0.004, "EUR")).toBe("<€0.01");
  });

  it("normalizes zero and refuses non-finite input", () => {
    expect(formatMoneyExact(-0)).toBe("$0.00");
    expect(formatMoneyExact(Number.NaN)).toBe("—");
    expect(formatMoneyExact(Number.POSITIVE_INFINITY)).toBe("—");
  });

  it("rounds at the 999.995 boundary", () => {
    expect(formatMoneyExact(999.995)).toBe("$1,000.00");
    expect(formatMoneyExact(0.005)).toBe("$0.01");
  });

  it("uses the requested currency and locale", () => {
    expect(formatMoneyExact(1_234.5, "EUR")).toBe("€1,234.50");
    expect(formatMoneyExact(1_234.5, "EUR", "de-DE")).toBe("1.234,50\u00a0€");
  });

  it("falls back to a plain number for an unknown currency", () => {
    expect(formatMoneyExact(1_234.5, "ZZZ")).toBe("1,234.50");
    expect(formatMoneyExact(0.004, "ZZZ")).toBe("<0.01");
  });
});

describe("signed money", () => {
  it("puts a plus on increases, Intl's minus on decreases and nothing on zero", () => {
    expect(formatMoneyExactSigned(1_598.82)).toBe("+$1,598.82");
    expect(formatMoneyExactSigned(-12)).toBe("-$12.00");
    expect(formatMoneyExactSigned(0)).toBe("$0.00");
    expect(formatMoneyExactSigned(-0)).toBe("$0.00");
    expect(formatMoneySmartSigned(38_551)).toBe("+$38,551");
    expect(formatMoneySmartSigned(-3.4)).toBe("-$3.40");
    expect(formatMoneyCompactSigned(1_200)).toBe("+$1.20K");
    expect(formatMoneyCompactSigned(-340)).toBe("-$340");
    expect(formatMoneyCompactSigned(0)).toBe("$0");
  });

  it("signs amounts below a cent and leaves a non-finite value as a dash", () => {
    expect(formatMoneyExactSigned(0.004)).toBe("+<$0.01");
    expect(formatMoneyExactSigned(-0.004)).toBe("-<$0.01");
    expect(formatMoneyExactSigned(Number.POSITIVE_INFINITY)).toBe("—");
  });

  it("takes the currency and locale", () => {
    expect(formatMoneyExactSigned(1_234.5, "EUR", "de-DE")).toBe("+1.234,50\u00a0€");
  });
});

describe("formatMoneySmart", () => {
  it("matches the §4.1 examples", () => {
    expect(formatMoneySmart(999.99)).toBe("$999.99");
    expect(formatMoneySmart(12_345)).toBe("$12,345");
    expect(formatMoneySmart(1_234_567)).toBe("$1.23M");
    expect(formatMoneySmart(45.6e9)).toBe("$45.6B");
  });

  it("shows cents only for partial dollars below $1,000", () => {
    expect(formatMoneySmart(52)).toBe("$52");
    expect(formatMoneySmart(987)).toBe("$987");
    expect(formatMoneySmart(0)).toBe("$0");
    expect(formatMoneySmart(-0)).toBe("$0");
    expect(formatMoneySmart(3.4)).toBe("$3.40");
    expect(formatMoneySmart(-3.4)).toBe("-$3.40");
  });

  it("groups whole dollars up to a million", () => {
    expect(formatMoneySmart(-12_345)).toBe("-$12,345");
    expect(formatMoneySmart(999_999.5)).toBe("$1,000,000");
  });

  it("compacts from a million up", () => {
    expect(formatMoneySmart(1e9)).toBe("$1.00B");
    expect(formatMoneySmart(-4.2e9)).toBe("-$4.20B");
  });

  it("keeps the tiny, boundary and non-finite edges", () => {
    expect(formatMoneySmart(0.004)).toBe("<$0.01");
    expect(formatMoneySmart(999.995)).toBe("$1,000.00");
    expect(formatMoneySmart(Number.NaN)).toBe("—");
  });
});

describe("formatMoneyCompact", () => {
  it("matches the §4.1 examples", () => {
    expect(formatMoneyCompact(12_300)).toBe("$12.3K");
    expect(formatMoneyCompact(1_230_000)).toBe("$1.23M");
    expect(formatMoneyCompact(3_100_000)).toBe("$3.10M");
    expect(formatMoneyCompact(469_000)).toBe("$469K");
    expect(formatMoneyCompact(987)).toBe("$987");
  });

  it("mirrors smart below a thousand and compacts above", () => {
    expect(formatMoneyCompact(999.99)).toBe("$999.99");
    expect(formatMoneyCompact(12_345)).toBe("$12.3K");
    expect(formatMoneyCompact(0)).toBe("$0");
    expect(formatMoneyCompact(-4.2e9)).toBe("-$4.20B");
  });

  it("passes currency through and falls back for an unknown one", () => {
    expect(formatMoneyCompact(12_300, "EUR")).toBe("€12.3K");
    expect(formatMoneyCompact(12_300, "ZZZ")).toBe("12.3K");
    expect(formatMoneyCompact(Number.NaN)).toBe("—");
  });
});

describe("makeAxisMoneyFormatter", () => {
  it("keeps a sub-$10 axis at two decimals and no unit", () => {
    const axis = makeAxisMoneyFormatter(8, { interval: 2.5 });
    expect([0, 2.5, 5, 7.5].map(axis)).toEqual(["$0.00", "$2.50", "$5.00", "$7.50"]);
    expect(axis(-2.5)).toBe("-$2.50");
  });

  it("formats a hundreds axis with no unit", () => {
    const axis = makeAxisMoneyFormatter(950, { interval: 250 });
    expect([0, 250, 500, 750, 950].map(axis)).toEqual([
      "$0",
      "$250",
      "$500",
      "$750",
      "$950",
    ]);
  });

  it("chooses one unit for the whole axis", () => {
    expect([0, 10_000, 20_000, 45_000].map(makeAxisMoneyFormatter(45_000, { interval: 10_000 }))).toEqual([
      "$0",
      "$10K",
      "$20K",
      "$45K",
    ]);
    expect(
      [0, 500_000, 1_000_000, 1_500_000].map(
        makeAxisMoneyFormatter(1_500_000, { interval: 500_000 }),
      ),
    ).toEqual(["$0", "$0.5M", "$1.0M", "$1.5M"]);
    expect(
      [0, 500e6, 1e9, 1.5e9, 2.3e9].map(makeAxisMoneyFormatter(2.3e9, { interval: 500e6 })),
    ).toEqual(["$0", "$0.5B", "$1.0B", "$1.5B", "$2.3B"]);
  });

  it("prints distinct labels for a 0.25M tick interval", () => {
    const axis = makeAxisMoneyFormatter(1_500_000, { interval: 250_000 });
    const out = [0, 250_000, 500_000, 750_000, 1_000_000, 1_250_000, 1_500_000].map(axis);
    expect(out).toEqual(["$0", "$0.3M", "$0.5M", "$0.8M", "$1.0M", "$1.3M", "$1.5M"]);
    expect(new Set(out).size).toBe(out.length);
  });

  it("switches unit exactly at 1K, 1M and 1B", () => {
    expect([0, 500, 1_000].map(makeAxisMoneyFormatter(1_000, { interval: 500 }))).toEqual([
      "$0",
      "$0.5K",
      "$1.0K",
    ]);
    expect(
      [0, 500_000, 1_000_000].map(makeAxisMoneyFormatter(1_000_000, { interval: 500_000 })),
    ).toEqual(["$0", "$0.5M", "$1.0M"]);
    expect(
      [0, 500_000_000, 1_000_000_000].map(
        makeAxisMoneyFormatter(1_000_000_000, { interval: 500_000_000 }),
      ),
    ).toEqual(["$0", "$0.5B", "$1.0B"]);
  });

  it("handles a zero max, a non-finite tick and an unknown currency", () => {
    const axis = makeAxisMoneyFormatter(0, { interval: 1 });
    expect(axis(0)).toBe("$0.00");
    expect(axis(Number.NaN)).toBe("—");
    const plain = makeAxisMoneyFormatter(45_000, { interval: 10_000, currency: "ZZZ" });
    expect(plain(20_000)).toBe("20K");
  });
});

describe("formatPercent", () => {
  it("matches the §4.1 examples", () => {
    expect(formatPercent(0.042)).toBe("4.2%");
    expect(formatPercent(0.37)).toBe("37%");
    expect(formatPercent(0.0004)).toBe("<0.1%");
  });

  it("treats the argument as a fraction and keeps the edges", () => {
    expect(formatPercent(0.008)).toBe("0.8%");
    expect(formatPercent(0.1)).toBe("10%");
    expect(formatPercent(-0.042)).toBe("-4.2%");
    expect(formatPercent(-0.0004)).toBe("<0.1%");
  });

  it("renders zero, -0 and non-finite input", () => {
    expect(formatPercent(0)).toBe("0.0%");
    expect(formatPercent(-0)).toBe("0.0%");
    expect(formatPercent(Number.NaN)).toBe("—");
  });

  it("respects a locale", () => {
    expect(formatPercent(0.042, "de-DE")).toBe("4,2\u00a0%");
  });
});

describe("formatDelta", () => {
  it("matches the §4.1 examples", () => {
    expect(formatDelta(1204, 0.12)).toBe("▲ $1,204 (+12%)");
    expect(formatDelta(-3.4, -0.008)).toBe("▼ $3.40 (−0.8%)");
    expect(formatDelta(52, null)).toBe("▲ $52 (new)");
  });

  it("takes the glyph from the value and the sign from the percent", () => {
    expect(formatDelta(-52, null)).toBe("▼ $52 (new)");
    expect(formatDelta(-3.4, 0.008)).toBe("▼ $3.40 (+0.8%)");
    expect(formatDelta(0, 0)).toBe("▲ $0 (0.0%)");
    expect(formatDelta(3.4, -0.008)).toBe("▲ $3.40 (−0.8%)");
  });

  it("passes currency through and refuses non-finite input", () => {
    expect(formatDelta(1204, 0.12, { currency: "EUR" })).toBe("▲ €1,204 (+12%)");
    expect(formatDelta(Number.NaN, 0.1)).toBe("—");
  });
});

describe("formatDeltaSpoken", () => {
  it("speaks the direction and the percent", () => {
    expect(formatDeltaSpoken(1204, 0.12)).toBe("up 12 percent");
    expect(formatDeltaSpoken(-340, -0.03)).toBe("down 3 percent");
    expect(formatDeltaSpoken(-0.002, -0.0005)).toBe("down less than 0.1 percent");
  });

  it("uses the value for the direction and the percent only for the magnitude", () => {
    expect(formatDeltaSpoken(3.4, -0.008)).toBe("up 0.8 percent");
  });

  it("says unchanged for zero and non-finite values", () => {
    expect(formatDeltaSpoken(0, 0)).toBe("unchanged");
    expect(formatDeltaSpoken(0, null)).toBe("unchanged");
    expect(formatDeltaSpoken(Number.NaN, 0.1)).toBe("unchanged");
  });

  it("calls a missing percent new", () => {
    expect(formatDeltaSpoken(52, null)).toBe("up, new");
    expect(formatDeltaSpoken(-52, null)).toBe("down, new");
  });

  it("keeps the spoken percent word under another locale", () => {
    expect(formatDeltaSpoken(1204, 0.12, "de-DE")).toBe("up 12 percent");
    expect(formatDeltaSpoken(1204, 0.042, "de-DE")).toBe("up 4,2 percent");
  });
});

describe("formatCount", () => {
  it("matches the §4.1 examples", () => {
    expect(formatCount(34_650)).toBe("34,650");
    expect(formatCount(12_400_000)).toBe("12.4M");
  });

  it("groups below a million and compacts at three significant digits", () => {
    expect(formatCount(1_000_000)).toBe("1M");
    expect(formatCount(999_999)).toBe("999,999");
    expect(formatCount(1_234_567)).toBe("1.23M");
    expect(formatCount(-34_650)).toBe("-34,650");
    expect(formatCount(0)).toBe("0");
    expect(formatCount(-0)).toBe("0");
    expect(formatCount(Number.NaN)).toBe("—");
  });
});

describe("formatPeriod", () => {
  it("matches the §4.1 examples", () => {
    expect(formatPeriod("2026-10-03", "day")).toBe("Oct 3");
    expect(formatPeriod("2026-09-28", "week")).toBe("Wk of Sep 28");
    expect(formatPeriod("2026-10-01", "month")).toBe("Oct 2026");
  });

  it("adds the year to day and week labels only for a multi-year range", () => {
    expect(formatPeriod("2026-10-03", "day", { spansMultipleYears: true })).toBe("Oct 3, 2026");
    expect(formatPeriod("2026-09-28", "week", { spansMultipleYears: true })).toBe(
      "Wk of Sep 28, 2026",
    );
    expect(formatPeriod("2026-10-01", "month", { spansMultipleYears: true })).toBe("Oct 2026");
  });

  it("stays in UTC and rejects a bad date", () => {
    expect(formatPeriod("2026-10-04T01:00:00+02:00", "day")).toBe("Oct 3");
    expect(formatPeriod("not-a-date", "day")).toBe("—");
  });
});

describe("formatChangePercent", () => {
  it("signs the percent and names a change from nothing", () => {
    expect(formatChangePercent(0.053)).toBe("+5.3%");
    expect(formatChangePercent(-0.14)).toBe("−14%");
    expect(formatChangePercent(0)).toBe("0.0%");
    expect(formatChangePercent(null)).toBe("new");
  });
});

describe("formatter reuse", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("builds an Intl formatter once per locale, currency and digits", () => {
    formatMoneyExact(1, "SEK", "sv-SE");
    formatPercent(0.5, "sv-SE");
    formatPeriod("2026-09-01", "month", { locale: "sv-SE" });
    const number = vi.spyOn(Intl, "NumberFormat");
    const date = vi.spyOn(Intl, "DateTimeFormat");

    formatMoneyExact(2, "SEK", "sv-SE");
    formatPercent(0.6, "sv-SE");
    formatPeriod("2026-10-01", "month", { locale: "sv-SE" });
    expect(number).not.toHaveBeenCalled();
    expect(date).not.toHaveBeenCalled();

    formatMoneyExact(2, "NOK", "sv-SE");
    expect(number).toHaveBeenCalled();
  });

  it("keeps currencies, locales and digits apart", () => {
    expect(formatMoneyExact(1_234.5, "USD")).toBe("$1,234.50");
    expect(formatMoneyExact(1_234.5, "EUR")).toBe("€1,234.50");
    expect(formatMoneySmart(1_234.5, "USD")).toBe("$1,235");
    expect(formatMoneyExact(1_234.5, "ZZZ")).toBe("1,234.50");
    expect(formatMoneyExact(1_234.5, "USD", "de-DE")).toBe("1.234,50\u00a0$");
    expect(formatMoneyExact(1_234.5, "USD")).toBe("$1,234.50");
  });
});
