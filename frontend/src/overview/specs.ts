/**
 * The `/api/query` specs the Overview tab issues (plan chunk 3.2, §4.5).
 *
 * One pure function decides every request, so the tab itself only wires hooks to cards:
 *
 * | spec | range | group by | why |
 * |---|---|---|---|
 * | `services` | selected | `service` | KPI total, services-with-spend count, Top services, movers (current) |
 * | `previousServices` | previous equal-length | `service` | KPI delta and movers (previous) |
 * | `trend` | last 12 months of data | `service`, month, top 8 | monthly trend |
 * | `accounts` | selected | `account` | Top accounts |
 * | `previousAccounts` | previous equal-length | `account` | the Top accounts change column |
 * | `forecast` | month to date | none | run-rate forecast, only when the month is incomplete |
 *
 * The short cards reuse the same request where they show the same numbers (the services
 * query feeds three of them), which is also what makes React Query's `["query", spec]`
 * key share one cache entry (§4.5). Colors keep following the entity: with
 * `rank_over: "dataset"` the server ranks services over the whole export, so a filter
 * never repaints the other series.
 *
 * `buildSpec` owns the merge with the global state; `withRange` swaps only the dates, for
 * the previous period, the 12-month trend window and the month-to-date forecast.
 */
import type { Meta, QuerySpec } from "../data/source";
import { normalizeSpec } from "../data/pivot";
import { buildSpec } from "../state/spec";
import type { ViewState } from "../state/url";
import { resolveRange } from "../state/url";
import type { DateRange } from "./kpi";
import { forecastWindow } from "./kpi";
import { previousRange } from "../lib/dates";

/** Named series in the monthly trend before the rest folds into "Other" (§4.2, §4.3). */
export const TREND_SERIES = 8;

/** Rows a top-services or top-accounts card shows (§4.3 caps a horizontal bar at 12). */
export const RANKING_ROWS = 10;

export interface OverviewQueries {
  services: QuerySpec;
  previousServices: QuerySpec;
  trend: QuerySpec;
  accounts: QuerySpec;
  previousAccounts: QuerySpec;
  forecast: QuerySpec | null;
  /** The resolved selected range, for the KPI math and the trend's shaded area. */
  range: DateRange;
  /** The 12 months the trend covers, for the shaded-area label. */
  trendRange: DateRange;
}

/** `spec` with its dates replaced (and re-normalised, so the key stays canonical). */
export function withRange(spec: QuerySpec, range: DateRange): QuerySpec {
  return normalizeSpec({ ...spec, start: range.from || null, end: range.to || null });
}

/** `spec` without dates, for an export that has none. */
function withoutRange(spec: QuerySpec): QuerySpec {
  return normalizeSpec({ ...spec, start: null, end: null });
}

export function buildOverviewQueries(state: ViewState, meta: Meta): OverviewQueries {
  const range = resolveRange(state.range, meta.date_max, meta.date_min);
  const trendRange = resolveRange({ preset: "last_12m" }, meta.date_max, meta.date_min);

  const services = buildSpec(state, meta, { group_by: ["service"] });
  const previous = previousRange(range.from, range.to);
  const before = (spec: QuerySpec): QuerySpec =>
    previous ? withRange(spec, previous) : withoutRange(spec);
  const accounts = buildSpec(state, meta, { group_by: ["account"] });

  const window = forecastWindow(range, meta.date_max);

  return {
    services,
    previousServices: before(services),
    trend: withRange(
      buildSpec(state, meta, {
        group_by: ["service"],
        granularity: "month",
        top_n: TREND_SERIES,
        rank_over: "dataset",
      }),
      trendRange,
    ),
    accounts,
    previousAccounts: before(accounts),
    forecast: window
      ? withRange(buildSpec(state, meta, { granularity: "none" }), window)
      : null,
    range,
    trendRange,
  };
}
