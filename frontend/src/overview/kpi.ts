/**
 * The Overview KPIs (plan chunk 3.2, §4.1).
 *
 * Everything the header tiles show is computed here from plain numbers, so the tile row
 * needs no arithmetic of its own:
 *
 * - the total for the selected range and its change against the previous equal-length
 *   range (`formatDelta` wants the money delta and the percent, `null` when the base is 0);
 * - the average per day, over the days of the range the export actually covers;
 * - the run-rate forecast, which only exists when the range ends in the data's last month
 *   and that month is incomplete: month-to-date spend ÷ days elapsed × days in the month,
 *   with `meta.date_max` standing in for "today" (an export is historical).
 *
 * The forecast window is also what `overview/specs.ts` asks the server for, so the
 * condition lives in exactly one place.
 */
import { relativeChange } from "../lib/change";
import type { IsoDate } from "../lib/dates";
import {
  compareIsoDates,
  daysInMonth,
  formatIsoDate,
  inclusiveDays,
  monthStart,
  parseIsoDate,
  sameMonth,
} from "../lib/dates";

export interface DateRange {
  from: string;
  to: string;
}

export interface ForecastWindow extends DateRange {
  /** Days of the last month that have data, i.e. `dateMax`'s day of month. */
  daysElapsed: number;
  daysInMonth: number;
}

/**
 * The month-to-date span the forecast extrapolates, or `null` when the selected range
 * does not end in the data's last month or that month already has every day.
 *
 * Presets resolve to calendar month ends, which can sit past `dateMax` (the server clamps
 * them), so the test compares months rather than days.
 */
export function forecastWindow(
  range: DateRange,
  dateMax: string | null | undefined,
): ForecastWindow | null {
  const end = parseIsoDate(dateMax);
  const rangeEnd = parseIsoDate(range.to);
  if (!end || !rangeEnd || !sameMonth(rangeEnd, end)) return null;
  const length = daysInMonth(end.year, end.month);
  if (end.day >= length) return null;
  return {
    from: formatIsoDate(monthStart(end)),
    to: formatIsoDate(end),
    daysElapsed: end.day,
    daysInMonth: length,
  };
}

/** Spend so far scaled to the whole month; 0 when no day has elapsed yet. */
export function forecastValue(costSoFar: number, window: ForecastWindow): number {
  if (!Number.isFinite(costSoFar) || window.daysElapsed <= 0) return 0;
  return (costSoFar / window.daysElapsed) * window.daysInMonth;
}

/**
 * Days of `range` the export covers: the span clamped to `dateMin`..`dateMax`. An export
 * without bounds uses the range as asked. 0 for an empty or inverted span.
 */
export function coveredDays(
  range: DateRange,
  dateMin?: string | null,
  dateMax?: string | null,
): number {
  const start = parseIsoDate(range.from);
  const end = parseIsoDate(range.to);
  if (!start || !end) return 0;
  const low = parseIsoDate(dateMin);
  const high = parseIsoDate(dateMax);
  let coveredFrom: IsoDate = start;
  let coveredTo: IsoDate = end;
  if (low && compareIsoDates(coveredFrom, low) < 0) coveredFrom = low;
  if (high && compareIsoDates(coveredTo, high) > 0) coveredTo = high;
  return inclusiveDays(formatIsoDate(coveredFrom), formatIsoDate(coveredTo));
}

/** Total divided by the covered days; 0 when the range covers no day. */
export function averagePerDay(
  total: number,
  range: DateRange,
  dateMin?: string | null,
  dateMax?: string | null,
): number {
  const days = coveredDays(range, dateMin, dateMax);
  return days > 0 && Number.isFinite(total) ? total / days : 0;
}

export interface Delta {
  value: number;
  /** `null` when the previous total is 0: the tile then reads "(new)" (§4.1). */
  percent: number | null;
}

/** Absolute and relative change of `total` against `previous`. */
export function computeDelta(total: number, previous: number): Delta {
  const before = Number.isFinite(previous) ? previous : 0;
  const value = (Number.isFinite(total) ? total : 0) - before;
  return { value, percent: relativeChange(value, before) };
}

export interface KpiInput {
  /** Total cost for the selected range, under the current filters. */
  total: number;
  /** Total cost for the previous equal-length range. */
  previousTotal: number;
  range: DateRange;
  dateMin?: string | null;
  dateMax?: string | null;
  /** Cost of `forecastWindow`'s span, or `null` when no forecast query ran. */
  monthToDateCost: number | null;
  /** Group values with a non-zero cost in the range. */
  servicesWithSpend: number;
}

export interface Kpis {
  total: number;
  delta: Delta;
  averagePerDay: number;
  /** Days of the range the export covers, the divisor behind `averagePerDay`. */
  days: number;
  servicesWithSpend: number;
  forecast: (ForecastWindow & { value: number }) | null;
}

/** "the previous 91 days": what a change over `range` is measured against. */
export function previousPeriodLabel(range: DateRange): string {
  const days = inclusiveDays(range.from, range.to);
  if (days <= 0) return "the previous period";
  return days === 1 ? "the previous day" : `the previous ${days} days`;
}

/** Every headline number for the KPI row, from the two range totals. */
export function computeKpis(input: KpiInput): Kpis {
  const window = forecastWindow(input.range, input.dateMax);
  const forecast =
    window && input.monthToDateCost !== null
      ? { ...window, value: forecastValue(input.monthToDateCost, window) }
      : null;

  return {
    total: input.total,
    delta: computeDelta(input.total, input.previousTotal),
    averagePerDay: averagePerDay(input.total, input.range, input.dateMin, input.dateMax),
    days: coveredDays(input.range, input.dateMin, input.dateMax),
    servicesWithSpend: input.servicesWithSpend,
    forecast,
  };
}
