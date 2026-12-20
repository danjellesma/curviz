/**
 * Small helpers over the view state's filter clauses (plan chunk 2.2).
 */
import type { GroupKey } from "../data/source";
import type { FilterClause } from "./url";

/**
 * `clauses` with every clause for `key` replaced by a single `in` clause, or removed when
 * `value` is undefined or empty. Other clauses keep their order; the new clause goes last.
 * The input array is never mutated; the result is always a fresh array.
 */
export function setDimensionFilter(
  clauses: FilterClause[],
  key: GroupKey,
  value: string | undefined,
): FilterClause[] {
  return setDimensionFilterValues(
    clauses,
    key,
    "in",
    value === undefined || value === "" ? [] : [value],
  );
}

/**
 * `clauses` with every clause for `key` replaced by one clause with `values` (deduplicated,
 * empty values dropped), or removed when nothing is left. Other clauses keep their order;
 * the new clause goes last. The input array is never mutated.
 */
export function setDimensionFilterValues(
  clauses: FilterClause[],
  key: GroupKey,
  op: FilterClause["op"],
  values: readonly string[],
): FilterClause[] {
  const kept = clauses.filter((clause) => clause.key !== key);
  const unique = [...new Set(values)].filter((value) => value !== "");
  if (unique.length === 0) return kept;
  return [...kept, { key, op, values: unique }];
}
