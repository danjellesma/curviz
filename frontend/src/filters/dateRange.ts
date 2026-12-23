/**
 * Labels and validation for the date range control (plan chunk 2.4).
 *
 * Dates here are strict `YYYY-MM-DD` calendar days, worked on as text: no `Date`, no
 * timezone and no locale-dependent parsing. Comparison is plain string comparison,
 * which is exact for zero-padded ISO days. Display goes through `formatPeriod`, which
 * formats in UTC; the separator is U+2013 with spaces, as in §4.1's `Jul 1 – Sep 30, 2026`.
 */
import type { RangePreset, ViewRange } from "../state/url";
import { resolveRange } from "../state/url";
import { parseIsoDate } from "../lib/dates";
import { formatPeriod } from "../lib/format";

/** The preset rows' human names, one per `RangePreset`. */
export const PRESET_LABELS: Record<RangePreset, string> = {
  mtd: "Month to date",
  last_month: "Last month",
  last_3m: "Last 3 months",
  last_6m: "Last 6 months",
  last_12m: "Last 12 months",
  ytd: "Year to date",
  all: "All time",
};

/** The row label for `preset`; total over every `RangePreset`. */
export function presetLabel(preset: RangePreset): string {
  return PRESET_LABELS[preset];
}

/** A strict `YYYY-MM-DD` naming a real calendar day (leap years included). */
function isIsoDate(value: string): boolean {
  return parseIsoDate(value) !== null;
}

/**
 * `from`..`to` as one label: `Jul 1 – Sep 30, 2026` when both ends share a year,
 * `Dec 1, 2025 – Feb 28, 2026` across years, and one date (`Jul 1, 2026`) for a
 * single day. An empty or unparseable end means the export has no dates: "All dates".
 */
export function formatRangeLabel(from: string, to: string, locale = "en-US"): string {
  if (!isIsoDate(from) || !isIsoDate(to)) return "All dates";

  if (from === to) {
    return formatPeriod(from, "day", { locale, spansMultipleYears: true });
  }

  if (from.slice(0, 4) === to.slice(0, 4)) {
    const start = formatPeriod(from, "day", { locale });
    const end = formatPeriod(to, "day", { locale });
    return `${start} – ${end}, ${from.slice(0, 4)}`;
  }

  const start = formatPeriod(from, "day", { locale, spansMultipleYears: true });
  const end = formatPeriod(to, "day", { locale, spansMultipleYears: true });
  return `${start} – ${end}`;
}

/**
 * The resolved label for `range`. The dates are passed to `resolveRange` as
 * `dateMax` then `dateMin`, because presets anchor on the export's last day.
 */
export function rangeLabel(
  range: ViewRange,
  dateMin?: string | null,
  dateMax?: string | null,
  locale = "en-US",
): string {
  const { from, to } = resolveRange(range, dateMax, dateMin);
  return formatRangeLabel(from, to, locale);
}

/**
 * The range a click on a charted month or day selects: `span` cut to the export's dates, or
 * `null` when nothing is left of it or it is what `current` (the resolved range) shows already.
 */
export function clickedRange(
  span: { from: string; to: string } | null,
  current: { from: string; to: string },
  dateMin?: string | null,
  dateMax?: string | null,
): { from: string; to: string } | null {
  if (!span || !isIsoDate(span.from) || !isIsoDate(span.to)) return null;
  const from = dateMin && isIsoDate(dateMin) && dateMin > span.from ? dateMin : span.from;
  const to = dateMax && isIsoDate(dateMax) && dateMax < span.to ? dateMax : span.to;
  if (from > to || (from === current.from && to === current.to)) return null;
  return { from, to };
}

export type RangeCheck = { ok: true } | { ok: false; reason: string };

/**
 * Whether a custom span may be applied. The checks run in a fixed order so the user
 * sees one reason at a time: both ends, then order, then the export's bounds. A
 * `dateMin`/`dateMax` that is missing or unparseable is ignored, and nothing is
 * clamped — the caller decides what to do with a rejected span.
 */
export function validateCustomRange(
  from: string,
  to: string,
  dateMin?: string | null,
  dateMax?: string | null,
): RangeCheck {
  if (!isIsoDate(from) || !isIsoDate(to)) {
    return { ok: false, reason: "Choose a start and end date." };
  }

  if (from > to) {
    return { ok: false, reason: "The start date must be on or before the end date." };
  }

  const min = typeof dateMin === "string" && isIsoDate(dateMin) ? dateMin : null;
  if (min && from < min) {
    const bound = formatPeriod(min, "day", { spansMultipleYears: true });
    return { ok: false, reason: `The start date cannot be before ${bound}.` };
  }

  const max = typeof dateMax === "string" && isIsoDate(dateMax) ? dateMax : null;
  if (max && to > max) {
    const bound = formatPeriod(max, "day", { spansMultipleYears: true });
    return { ok: false, reason: `The end date cannot be after ${bound}.` };
  }

  return { ok: true };
}
