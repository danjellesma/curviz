/**
 * The Compute tab's query plan (pure): the scope filters every request carries and the
 * specs for the KPI strip, time-series card, matrix table and instance-type picker.
 *
 * Every Compute request is scoped to EC2 instance spend: `service in ["AmazonEC2"]` and
 * `instance_type not_in ["(none)"]`. Those fixed clauses are merged with (never replacing)
 * the global filters, date range, measure and toggles through `buildSpec`; the tab passes
 * the scoped state and each partial to `useCostQuery`.
 *
 * The server joins filters with AND, except that it adds up the `in` values of one key. So
 * the instance-type exclusion can simply be added, and narrows whatever the user picked, but
 * `service in ["AmazonEC2"]` beside a user's `service in ["AmazonS3"]` would widen the
 * selection to both. The scope therefore replaces the user's `service in` clause, with a
 * value that matches no row when the user picked only other services.
 */
import { mergeFilters } from "../data/filters";
import type { Meta, QuerySpec } from "../data/source";
import { effectiveGranularity, wantsDataZoom } from "../explorer/controls";
import type { DateRange } from "../lib/dates";
import type { FilterClause, ViewState } from "../state/url";
import { buildSpec } from "../state/spec";
import { resolveRange } from "../state/url";

/** The service the tab is scoped to. */
export const EC2_SERVICE = "AmazonEC2";

/** The instance-type placeholder the tab excludes. */
export const NO_INSTANCE_TYPE = "(none)";

/** Matches no real row; used only when the user filters to other services than the tab's. */
export const NO_MATCH_VALUE = "__curviz_no_match__";

/** Series folded before "Other" (§4.2, §4.3), as on the Explorer chart. */
export const COMPUTE_SERIES = 8;

export interface ComputePlan {
  /** The view state with the scope filters merged into its global filters. */
  scopedState: ViewState;
  /** KPI strip: every purchase option, no period. */
  kpi: Partial<QuerySpec>;
  /** Chart: the chosen group key, top 8 of the scope over the whole dataset, auto bucket. */
  series: Partial<QuerySpec>;
  /** Matrix: instance types by purchase option, no period, every pair. */
  matrix: Partial<QuerySpec>;
  /**
   * The instance-type picker, complete: every type the tab can show and its cost, under the
   * same range and filters as the cards except the picker's own.
   */
  instanceTypes: QuerySpec;
  /** The resolved group key from the URL state. */
  groupBy: "instance_type" | "purchase_option";
  /** The bucket the chart actually uses (never auto). */
  granularity: "day" | "week" | "month";
  range: DateRange;
  dataZoom: boolean;
}

/**
 * The global filter clauses with the Compute tab's scope added. See the module comment for
 * why `service` is replaced and everything else is only added to.
 */
export function scopeFilters(filters: readonly FilterClause[]): FilterClause[] {
  const picked = filters.filter((clause) => clause.key === "service" && clause.op === "in");
  const inScope =
    picked.length === 0 || picked.some((clause) => clause.values.includes(EC2_SERVICE));
  return mergeFilters([
    ...filters.filter((clause) => !picked.includes(clause)),
    { key: "service", op: "in", values: [inScope ? EC2_SERVICE : NO_MATCH_VALUE] },
    { key: "instance_type", op: "not_in", values: [NO_INSTANCE_TYPE] },
  ]);
}

/** `state` with the scope filters merged into its global filters. */
export function scopeState(state: ViewState): ViewState {
  return { ...state, filters: scopeFilters(state.filters) };
}

export function buildComputePlan(state: ViewState, meta: Meta): ComputePlan {
  const scopedState = scopeState(state);
  const range = resolveRange(state.range, meta.date_max, meta.date_min);
  const granularity = effectiveGranularity("auto", range.from, range.to);
  const groupBy = state.compute.groupBy;

  return {
    scopedState,
    kpi: { group_by: ["purchase_option"] },
    series: {
      group_by: [groupBy],
      granularity,
      top_n: COMPUTE_SERIES,
      rank_over: "dataset",
      // Ranked inside the tab's own scope, so "(none)" and other services' instance types take
      // no slot. Without the user's filters, so those never repaint the chart.
      rank_filters: scopeFilters([]),
    },
    matrix: { group_by: ["instance_type", "purchase_option"] },
    instanceTypes: buildSpec(
      scopeState({
        ...state,
        filters: state.filters.filter((clause) => clause.key !== "instance_type"),
      }),
      meta,
      { group_by: ["instance_type"] },
    ),
    groupBy,
    granularity,
    range,
    dataZoom: wantsDataZoom(granularity, range.from, range.to),
  };
}
