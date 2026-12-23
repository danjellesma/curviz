/**
 * Calendar arithmetic on ISO days. Everything is plain UTC calendar maths with no `Date`
 * formatting, so `2026-11-30` means the same day in every browser and in the Node tests.
 */

export interface IsoDate {
  year: number;
  /** 1-12. */
  month: number;
  day: number;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

/** Days in `month` (1-12) of `year`. */
export function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  if (month === 4 || month === 6 || month === 9 || month === 11) return 30;
  return 31;
}

/** A strict `YYYY-MM-DD` that names a real day, or `null`. */
export function parseIsoDate(text: string | null | undefined): IsoDate | null {
  if (!text) return null;
  const match = ISO_DATE.exec(text);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, "0");
}

export function formatIsoDate(date: IsoDate): string {
  return `${pad(date.year, 4)}-${pad(date.month, 2)}-${pad(date.day, 2)}`;
}

/** `date` moved by whole days; uses UTC ms so month and leap-year lengths are free. */
export function addDays(date: IsoDate, days: number): IsoDate {
  const ms = Date.UTC(date.year, date.month - 1, date.day) + days * 86_400_000;
  const shifted = new Date(ms);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

/** `date` moved by whole months, clamped to the target month's last day. */
export function addMonths(date: IsoDate, months: number): IsoDate {
  const index = date.year * 12 + (date.month - 1) + months;
  const year = Math.floor(index / 12);
  const month = index - year * 12 + 1;
  return { year, month, day: Math.min(date.day, daysInMonth(year, month)) };
}

/** True when the ISO dates cover more than one calendar year, so day labels need the year. */
export function spansYears(dates: readonly string[]): boolean {
  return new Set(dates.map((date) => date.slice(0, 4))).size > 1;
}

/** The first day of `date`'s month. */
export function monthStart(date: IsoDate): IsoDate {
  return { year: date.year, month: date.month, day: 1 };
}

/** The first and last day of the month `iso` falls in, or `null` when it is not a real day. */
export function monthSpan(iso: string): { from: string; to: string } | null {
  const date = parseIsoDate(iso);
  if (!date) return null;
  const last = daysInMonth(date.year, date.month);
  return { from: formatIsoDate(monthStart(date)), to: formatIsoDate({ ...date, day: last }) };
}

/** True when both dates fall in the same calendar month. */
export function sameMonth(a: IsoDate, b: IsoDate): boolean {
  return a.year === b.year && a.month === b.month;
}

export function compareIsoDates(a: IsoDate, b: IsoDate): number {
  if (a.year !== b.year) return a.year - b.year;
  if (a.month !== b.month) return a.month - b.month;
  return a.day - b.day;
}

/** Inclusive day count of `from`..`to`; 0 for an inverted or unparseable span. */
export function inclusiveDays(from: string, to: string): number {
  const start = parseIsoDate(from);
  const end = parseIsoDate(to);
  if (!start || !end) return 0;
  const span =
    (Date.UTC(end.year, end.month - 1, end.day) - Date.UTC(start.year, start.month - 1, start.day)) /
    86_400_000;
  return span < 0 ? 0 : span + 1;
}

/**
 * True when the two spans share at least one calendar month. The Overview uses it to
 * mention the shaded area only when the selected range is on the trend chart at all.
 */
export function monthsOverlap(
  a: { from: string; to: string },
  b: { from: string; to: string },
): boolean {
  const aLow = a.from.slice(0, 7);
  const aHigh = a.to.slice(0, 7);
  const bLow = b.from.slice(0, 7);
  const bHigh = b.to.slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(aLow) || !/^\d{4}-\d{2}$/.test(aHigh)) return false;
  if (!/^\d{4}-\d{2}$/.test(bLow) || !/^\d{4}-\d{2}$/.test(bHigh)) return false;
  return aLow <= bHigh && bLow <= aHigh;
}

/**
 * The equal-length span immediately before `from`..`to`: the previous period a KPI
 * compares against. `null` when either end is not a real day.
 *
 * Example: `2026-09-01..2026-09-30` (30 days) → `2026-08-02..2026-08-31`.
 */
export function previousRange(from: string, to: string): { from: string; to: string } | null {
  const start = parseIsoDate(from);
  const end = parseIsoDate(to);
  if (!start || !end || compareIsoDates(start, end) > 0) return null;
  const length = inclusiveDays(from, to);
  const previousTo = addDays(start, -1);
  const previousFrom = addDays(previousTo, -(length - 1));
  return { from: formatIsoDate(previousFrom), to: formatIsoDate(previousTo) };
}
