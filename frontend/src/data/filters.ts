/**
 * The canonical forms of a filter list, shared by the view state, the URL, saved reports and
 * the query layer, so an equal selection is always an equal list.
 */
import { compareText, sortedUnique } from "../lib/sort";
import type { QueryFilter } from "./source";

/** One filter as a person picks it: empty values dropped, the rest deduplicated and sorted. */
export function cleanFilter(filter: QueryFilter): QueryFilter {
  return {
    key: filter.key,
    op: filter.op,
    values: sortedUnique(filter.values.filter((value) => value !== "")),
  };
}

/** Filters in order of key, then op. */
export function compareFilters(a: QueryFilter, b: QueryFilter): number {
  return compareText(a.key, b.key) || compareText(a.op, b.op);
}

/**
 * One filter per key and op, sorted, without the ones that have no key or no values. The
 * server merges the values of filters with the same key and op too, so nothing is lost. An
 * empty value stays: the server compares it like any other, and dropping it would widen the
 * query.
 */
export function mergeFilters(filters: readonly QueryFilter[]): QueryFilter[] {
  const merged = new Map<string, QueryFilter>();
  for (const { key, op, values } of filters) {
    if (!key || !values?.length) continue;
    const id = `${op}\u0000${key}`;
    merged.set(id, { key, op, values: [...(merged.get(id)?.values ?? []), ...values] });
  }
  return [...merged.values()]
    .map((filter) => ({ ...filter, values: sortedUnique(filter.values) }))
    .sort(compareFilters);
}
