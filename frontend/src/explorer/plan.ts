/**
 * The one `/api/query` the Explorer tab issues (plan chunk 3.3, §4.5).
 *
 * Pure: the view state and `Meta` go in, the plan the tab renders from comes out. The
 * tab then hands `partial` to `useCostQuery`, which merges the global range, measure,
 * filters and toggles, so this module never repeats the header's decisions.
 *
 * Two shapes:
 *
 * - grouped: `group_by: [key]`, `top_n: 8`, `rank_over: "dataset"`. The server folds the
 *   rest of the group's values into "Other" and ranks over the whole export, so colors
 *   follow the entity and a filter does not repaint the remaining series (§4.2).
 * - ungrouped: one total series. `top_n`, `rank_over` and `group_by` stay out, because
 *   the server rejects `top_n` without a group by and an empty group list would only
 *   make the cache key noisier.
 *
 * The granularity is the resolved one (`effectiveGranularity`), not the URL's `auto`, and
 * the range is the resolved calendar span: the plan is also what the subtitle and the
 * dataZoom rule read, so they cannot disagree with the request.
 *
 * A third shape feeds the pivot table below the chart (chunk 3.4): the same bucket and
 * group key as the chart, but **without** `top_n`/`rank_over`, so the server returns every
 * group value instead of folding the tail into "Other". An ungrouped view has no second
 * request to make — `pivot` is then the chart's own spec, and React Query serves both
 * cards from one cache entry.
 */
import type { Meta, QuerySpec } from "../data/source";
import type { ViewState } from "../state/url";
import { resolveRange } from "../state/url";
import { effectiveGranularity, wantsDataZoom } from "./controls";

/** Named series before the server folds the rest into "Other" (§4.2, §4.3). */
export const EXPLORER_SERIES = 8;

/** The resolved day range as `YYYY-MM-DD`, either end may be empty without dates. */
export interface ExplorerRange {
  from: string;
  to: string;
}

export interface ExplorerPlan {
  /** Per-tab fields `useCostQuery` merges into the global spec. */
  partial: QuerySpec;
  /**
   * The pivot table's spec (chunk 3.4): the same bucket and group key, every value, no
   * `top_n`/`rank_over`. Equal to `partial` when nothing is grouped.
   */
  pivot: QuerySpec;
  /** The first group key, or `null` for the ungrouped total. */
  groupKey: string | null;
  /** What the chart actually buckets by (never `auto`). */
  granularity: "day" | "week" | "month";
  range: ExplorerRange;
  /** Whether long daily series get inside zoom. */
  dataZoom: boolean;
}

export function buildExplorerPlan(state: ViewState, meta: Meta): ExplorerPlan {
  const groupKey = state.explorer.groupBy[0] ?? null;
  const range = resolveRange(state.range, meta.date_max, meta.date_min);
  const granularity = effectiveGranularity(state.explorer.granularity, range.from, range.to);

  const partial: QuerySpec = { granularity };
  if (groupKey !== null) {
    partial.group_by = [groupKey];
    partial.top_n = EXPLORER_SERIES;
    partial.rank_over = "dataset";
  }

  // Every value: the same bucket and key, but no folding into "Other".
  const pivot: QuerySpec = { granularity };
  if (groupKey !== null) pivot.group_by = [groupKey];

  return {
    partial,
    pivot,
    groupKey,
    granularity,
    range,
    dataZoom: wantsDataZoom(granularity, range.from, range.to),
  };
}
