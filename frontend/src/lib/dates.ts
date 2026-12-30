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

/** An inclusive span of `YYYY-MM-DD` days; both ends are `""` for an export without dates. */
export interface DateRange {
  from: string;
  to: string;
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
export function monthSpan(iso: string): DateRange | null {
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

/**
 * Both ends of `from`..`to` as dates, or `null` unless each is a real day and they are in
 * order. The date picker checks the ends itself, because it names what is wrong.
 */
export function parseRange(
  from: string | null | undefined,
  to: string | null | undefined,
): { start: IsoDate; end: IsoDate } | null {
  const start = parseIsoDate(from);
  const end = parseIsoDate(to);
  return start && end && compareIsoDates(start, end) <= 0 ? { start, end } : null;
}

/** Inclusive day count of `from`..`to`; 0 for an inverted or unparseable span. */
export function inclusiveDays(from: string, to: string): number {
  const span = parseRange(from, to);
  if (!span) return 0;
  const { start, end } = span;
  return (
    (Date.UTC(end.year, end.month - 1, end.day) - Date.UTC(start.year, start.month - 1, start.day)) /
      86_400_000 +
    1
  );
}

/** Calendar months touched by `start`..`end`, both included; below 1 when they are inverted. */
export function inclusiveMonths(start: IsoDate, end: IsoDate): number {
  return end.year * 12 + end.month - (start.year * 12 + start.month) + 1;
}

/** The `YYYY-MM` that `text` starts with, or `null` when it starts with something else. */
export function isoMonth(text: string): string | null {
  const month = text.slice(0, 7);
  return /^\d{4}-\d{2}$/.test(month) ? month : null;
}

/**
 * True when the two spans share at least one calendar month. The Overview uses it to
 * mention the shaded area only when the selected range is on the trend chart at all.
 */
export function monthsOverlap(a: DateRange, b: DateRange): boolean {
  const [aLow, aHigh, bLow, bHigh] = [a.from, a.to, b.from, b.to].map(isoMonth);
  if (!aLow || !aHigh || !bLow || !bHigh) return false;
  return aLow <= bHigh && bLow <= aHigh;
}

/**
 * The equal-length span immediately before `from`..`to`: the previous period a KPI
 * compares against. `null` when either end is not a real day.
 *
 * Example: `2026-09-01..2026-09-30` (30 days) → `2026-08-02..2026-08-31`.
 */
export function previousRange(from: string, to: string): DateRange | null {
  const start = parseRange(from, to)?.start;
  if (!start) return null;
  const previousTo = addDays(start, -1);
  const previousFrom = addDays(previousTo, -(inclusiveDays(from, to) - 1));
  return { from: formatIsoDate(previousFrom), to: formatIsoDate(previousTo) };
}
