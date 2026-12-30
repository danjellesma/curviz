/**
 * The Trends tab's movers maths (plan chunk 5.2): which period a range is compared with,
 * whether the export covers it, and the biggest absolute changes with their "New" and
 * "Gone" status.
 *
 * `overview/rankings.ts` already pairs two periods per name (`toMovers`) and the Overview's
 * card picks five increases and five decreases from it. Here the cut is different (the ten
 * largest *absolute* changes, either direction), so only the pairing is reused.
 */
import type { SelectOption } from "../components/SelectControl";
import type { RankingCost } from "../overview/rankings";
import { relativeChange } from "../lib/change";
import { compareText } from "../lib/sort";
import { toMovers, type Mover } from "../overview/rankings";
import {
  addDays,
  addMonths,
  formatIsoDate,
  parseIsoDate,
  parseRange,
  previousRange,
  type DateRange,
} from "../lib/dates";

export type ComparisonKind = "previous" | "year";

export interface ComparisonOption {
  key: ComparisonKind;
  label: string;
}

export const COMPARISON_OPTIONS: readonly ComparisonOption[] = [
  { key: "previous", label: "Previous period" },
  { key: "year", label: "Same period last year" },
];

/** Bars in the diverging chart (§4.3 caps a horizontal bar at 12 rows). */
export const MOVER_BARS = 10;

/**
 * The span `range` is compared with, or `null` when either end is not a real day. A year
 * before 29 February is 28 February.
 */
export function comparisonRange(kind: ComparisonKind, range: DateRange): DateRange | null {
  if (kind === "previous") return previousRange(range.from, range.to);
  const span = parseRange(range.from, range.to);
  if (!span) return null;
  return {
    from: formatIsoDate(addMonths(span.start, -12)),
    to: formatIsoDate(addMonths(span.end, -12)),
  };
}

/**
 * True when the export has data for the whole comparison span: it starts on or after the
 * first day of the export. An export without dates covers nothing.
 */
export function comparisonCovered(span: DateRange | null, dateMin: string | null | undefined): boolean {
  if (!span || !dateMin) return false;
  return span.from >= dateMin;
}

/** The comparison kinds the data supports for `range`, in menu order. */
export function availableComparisons(
  range: DateRange,
  dateMin: string | null | undefined,
): ComparisonKind[] {
  return COMPARISON_OPTIONS.map((option) => option.key).filter((kind) =>
    comparisonCovered(comparisonRange(kind, range), dateMin),
  );
}

/** The "Compare with" choices; one the data does not cover is disabled, except the default. */
export function comparisonOptions(
  range: DateRange,
  dateMin: string | null | undefined,
): SelectOption<ComparisonKind>[] {
  const offered = availableComparisons(range, dateMin);
  return COMPARISON_OPTIONS.map((option) => ({
    ...option,
    disabled: option.key !== "previous" && !offered.includes(option.key),
  }));
}

/**
 * The comparison to use: the picked one while the data covers it, else "previous period",
 * which is always offered (a partly covered span just reads as "new" values).
 */
export function effectiveComparison(
  chosen: ComparisonKind,
  range: DateRange,
  dateMin: string | null | undefined,
): ComparisonKind {
  if (chosen === "previous") return "previous";
  return availableComparisons(range, dateMin).includes(chosen) ? chosen : "previous";
}

export type MoverStatus = "new" | "gone" | null;

export interface TrendMover extends Mover {
  /** `relativeChange`, or `null` when the previous period had no cost ("new"). */
  changePct: number | null;
  /** "new": nothing before, cost now; "gone": cost before, nothing now. */
  status: MoverStatus;
}

/** Every name whose cost changed, with change %, status, and the largest absolute change first. */
export function trendMovers(
  current: readonly RankingCost[],
  previous: readonly RankingCost[],
): TrendMover[] {
  return toMovers(current, previous)
    .map<TrendMover>((mover) => ({
      ...mover,
      changePct: relativeChange(mover.change, mover.previous),
      status: mover.previous === 0 ? "new" : mover.current === 0 ? "gone" : null,
    }))
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || compareText(a.name, b.name));
}

/** The label of the status badge column; empty for an ordinary change. */
export function statusLabel(status: MoverStatus): string {
  if (status === "new") return "New";
  if (status === "gone") return "Gone";
  return "";
}

/** The date `days` from `iso`, for the calendar's 365-day cap. */
export function shiftIso(iso: string, days: number): string {
  const date = parseIsoDate(iso);
  return date ? formatIsoDate(addDays(date, days)) : iso;
}
