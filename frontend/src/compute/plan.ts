/**
 * The Compute tab's query plan (pure): the scope filters every request carries and the
 * three partial specs for the KPI strip, time-series card and matrix table.
 *
 * Every Compute request is scoped to EC2 instance spend: `service in ["AmazonEC2"]` and
 * `instance_type not_in ["(none)"]`. Those fixed clauses are merged with (never replacing)
 * the global filters, date range, measure and toggles through `buildSpec`; the tab passes
 * the scoped state and each partial to `useCostQuery`.
 *
 * Merging is intersection, not concatenation: the server ORs clauses that share a key, so
 * appending `instance_type not_in ["(none)"]` beside a user's `instance_type in ["m5.large"]`
 * would widen the selection to every non-null type. A global `in` clause is therefore
 * narrowed to the scope (and its excluded values removed), while a global `not_in` clause
 * is unioned with the scope's exclusion. If a global filter leaves no service or instance
 * type inside the scope, one impossible filter keeps the query empty instead of widening.
 */
import type { Meta, QuerySpec } from "../data/source";
import { effectiveGranularity, wantsDataZoom } from "../explorer/controls";
import { compareText } from "../lib/sort";
import type { FilterClause, ViewState } from "../state/url";
import { resolveRange } from "../state/url";

/** The service the tab is scoped to. */
export const EC2_SERVICE = "AmazonEC2";

/** The instance-type placeholder the tab excludes. */
export const NO_INSTANCE_TYPE = "(none)";

/** Matches no real row; used only when the global filters contradict the tab's scope. */
export const NO_MATCH_VALUE = "__curviz_no_match__";

/** Series folded before "Other" (§4.2, §4.3), as on the Explorer chart. */
export const COMPUTE_SERIES = 8;

export interface ComputeRange {
  from: string;
  to: string;
}

export interface ComputePlan {
  /** The view state with the scope filters merged into its global filters. */
  scopedState: ViewState;
  /** KPI strip: every purchase option, no period. */
  kpi: Partial<QuerySpec>;
  /** Chart: the chosen group key, top 8 of the scope over the whole dataset, auto bucket. */
  series: Partial<QuerySpec>;
  /** Matrix: instance types by purchase option, no period, every pair. */
  matrix: Partial<QuerySpec>;
  /** The resolved group key from the URL state. */
  groupBy: "instance_type" | "purchase_option";
  /** The bucket the chart actually uses (never auto). */
  granularity: "day" | "week" | "month";
  range: ComputeRange;
  dataZoom: boolean;
}

function uniqueSorted(values: Iterable<string>): string[] {
  return [...new Set(values)].filter((value) => value !== "").sort(compareText);
}

/**
 * The global filter clauses with the Compute tab's scope merged in. See the module
 * comment for the intersection rules; clauses on other keys are copied unchanged.
 */
export function scopeFilters(filters: readonly FilterClause[]): FilterClause[] {
  const serviceIn: string[] = [];
  const serviceNotIn: string[] = [];
  const instanceIn: string[] = [];
  const instanceNotIn: string[] = [];

  for (const clause of filters) {
    if (clause.key === "service") {
      (clause.op === "in" ? serviceIn : serviceNotIn).push(...clause.values);
    } else if (clause.key === "instance_type") {
      (clause.op === "in" ? instanceIn : instanceNotIn).push(...clause.values);
    }
  }

  // Service scope: EC2, intersected with any global in/not_in clauses on service.
  const serviceAllowed =
    serviceIn.length > 0
      ? uniqueSorted(serviceIn.filter((value) => value === EC2_SERVICE))
      : [EC2_SERVICE];
  const serviceContradiction =
    serviceAllowed.length === 0 ||
    (serviceIn.length === 0 && serviceNotIn.includes(EC2_SERVICE)) ||
    (serviceIn.length > 0 && serviceAllowed.every((value) => serviceNotIn.includes(value)));

  // Instance-type scope: an `in` clause keeps its values minus "(none)" and global not_in.
  const excludedInstances = uniqueSorted([...instanceNotIn, NO_INSTANCE_TYPE]);
  let instanceClause: FilterClause;
  let instanceContradiction = false;

  if (instanceIn.length > 0) {
    const allowed = uniqueSorted(
      instanceIn.filter(
        (value) => value !== NO_INSTANCE_TYPE && !excludedInstances.includes(value),
      ),
    );
    if (allowed.length === 0) instanceContradiction = true;
    instanceClause = { key: "instance_type", op: "in", values: allowed };
  } else {
    instanceClause = { key: "instance_type", op: "not_in", values: excludedInstances };
  }

  if (serviceContradiction || instanceContradiction) {
    instanceClause = { key: "instance_type", op: "in", values: [NO_MATCH_VALUE] };
  }

  const serviceClause: FilterClause = { key: "service", op: "in", values: [EC2_SERVICE] };

  // Keep other clauses in place; emit each scoped key once, at its first original spot.
  const result: FilterClause[] = [];
  let serviceEmitted = false;
  let instanceEmitted = false;
  for (const clause of filters) {
    if (clause.key === "service") {
      if (!serviceEmitted) {
        result.push(serviceClause);
        serviceEmitted = true;
      }
      continue;
    }
    if (clause.key === "instance_type") {
      if (!instanceEmitted) {
        result.push(instanceClause);
        instanceEmitted = true;
      }
      continue;
    }
    result.push({ ...clause, values: [...clause.values] });
  }
  if (!serviceEmitted) result.push(serviceClause);
  if (!instanceEmitted) result.push(instanceClause);

  return result;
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
    groupBy,
    granularity,
    range,
    dataZoom: wantsDataZoom(granularity, range.from, range.to),
  };
}
