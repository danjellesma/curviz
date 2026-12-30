/**
 * The `/api/query` specs the Trends tab issues (plan chunks 5.2, 5.3, §4.5).
 *
 * | spec | range | group by | why |
 * |---|---|---|---|
 * | `current` | selected | the chosen dimension | movers, current period |
 * | `comparison` | previous period or same period last year | the chosen dimension | movers, the other period |
 * | `daily` | selected, or its last 365 days | none, per day | calendar heatmap |
 *
 * `buildSpec` owns the merge with the global state and `withRange` swaps only the dates, as
 * on the Overview, so a window another tab asks for too shares one React Query cache entry.
 */
import type { Meta, QuerySpec } from "../data/source";
import { filterDimensionOptions, type FilterDimensionOption } from "../filters/filterLabels";
import { inclusiveDays, type DateRange } from "../lib/dates";
import { withRange } from "../overview/specs";
import { buildSpec } from "../state/spec";
import type { ViewState } from "../state/url";
import { resolveRange } from "../state/url";
import { comparisonRange, effectiveComparison, shiftIso, type ComparisonKind } from "./movers";

/** What the movers card compares by until something else is picked. */
export const DEFAULT_DIMENSION = "service";

/** The longest span the calendar draws (§chunk 5.3): a year of weeks. */
export const CALENDAR_MAX_DAYS = 365;

export interface TrendsQueries {
  current: QuerySpec;
  /** `null` when the comparison span is not a real range (an export without dates). */
  comparison: QuerySpec | null;
  daily: QuerySpec;
  range: DateRange;
  comparisonSpan: DateRange | null;
  /** The days the calendar covers: `range`, or its last 365 days. */
  calendarSpan: DateRange;
  /** True when `range` was longer than a year and the calendar shows its end. */
  calendarCapped: boolean;
}

/** `range` cut to its last `CALENDAR_MAX_DAYS` days. */
export function capCalendarSpan(range: DateRange): { span: DateRange; capped: boolean } {
  if (inclusiveDays(range.from, range.to) <= CALENDAR_MAX_DAYS) {
    return { span: range, capped: false };
  }
  return { span: { from: shiftIso(range.to, -(CALENDAR_MAX_DAYS - 1)), to: range.to }, capped: true };
}

export interface MoversChoice {
  /** The dimensions and tag keys to pick from. */
  options: FilterDimensionOption[];
  dimension: string;
  dimensionLabel: string;
  comparison: ComparisonKind;
}

/**
 * The dimension and comparison to show for what was picked (or saved in a report): the first
 * dimension this export has and the previous period stand in for a choice it cannot serve.
 */
export function moversChoice(
  state: ViewState,
  meta: Meta,
  dimension: string,
  comparison: ComparisonKind,
): MoversChoice {
  const options = filterDimensionOptions(meta);
  const option = options.find((entry) => entry.key === dimension) ?? options[0];
  return {
    options,
    dimension: option?.key ?? DEFAULT_DIMENSION,
    dimensionLabel: option?.label ?? DEFAULT_DIMENSION,
    comparison: effectiveComparison(
      comparison,
      resolveRange(state.range, meta.date_max, meta.date_min),
      meta.date_min,
    ),
  };
}

export function buildTrendsQueries(
  state: ViewState,
  meta: Meta,
  dimension: string,
  comparison: ComparisonKind,
): TrendsQueries {
  const range = resolveRange(state.range, meta.date_max, meta.date_min);
  const current = buildSpec(state, meta, { group_by: [dimension] });
  const comparisonSpan = comparisonRange(comparison, range);
  const { span: calendarSpan, capped } = capCalendarSpan(range);
  const daily = buildSpec(state, meta, { granularity: "day" });

  return {
    current,
    comparison: comparisonSpan ? withRange(current, comparisonSpan) : null,
    daily: capped ? withRange(daily, calendarSpan) : daily,
    range,
    comparisonSpan,
    calendarSpan,
    calendarCapped: capped,
  };
}
