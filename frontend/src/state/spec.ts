/**
 * The global view state merged into a `QuerySpec` (plan chunk 2.2, §4.5).
 *
 * Every tab shares the same range, measure, filters and toggles; only the per-tab
 * `partial` differs. `buildSpec` is the single place that combines them, so the merge
 * order lives in a pure function with tests rather than in each hook.
 *
 * Callers must use the returned object as the React Query key: it is `normalizeSpec`'s
 * output, so two views that mean the same thing produce the same key and share one
 * cache entry. Normalising here, once, is what makes that true.
 */
import type { Meta, QuerySpec } from "../data/source";
import { normalizeSpec } from "../data/pivot";
import type { ViewState } from "./url";
import { resolveRange } from "./url";

/** `null` rather than `undefined`: `normalizeSpec` drops both from the key. */
function orNull(value: string): string | null {
  return value === "" ? null : value;
}

/**
 * The global view state merged into a `QuerySpec` and normalised.
 *
 * The state owns `measure`, the resolved `start`/`end`, `filters` and both toggles, so a
 * caller cannot scope a query away from the header; `partial` supplies the per-tab
 * fields (`group_by`, `granularity`, `top_n`, `rank_over`, `source`) and anything else
 * this chunk does not name. An export with no dates resolves to an empty span, which is
 * left out so the server does not see `start=""`.
 */
export function buildSpec(
  state: ViewState,
  meta: Meta,
  partial: Partial<QuerySpec> = {},
): QuerySpec {
  const { from, to } = resolveRange(state.range, meta.date_max, meta.date_min);

  return normalizeSpec({
    ...partial,
    measure: state.measure,
    start: orNull(from),
    end: orNull(to),
    filters: state.filters.map((clause) => ({
      key: clause.key,
      op: clause.op,
      values: [...clause.values],
    })),
    include_credits: state.includeCredits,
    include_marketplace: state.includeMarketplace,
  });
}
