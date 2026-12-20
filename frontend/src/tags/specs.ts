/**
 * The `/api/query` specs the Tags tab issues (plan chunk 5.5, §4.5).
 *
 * | spec | group by | why |
 * |---|---|---|
 * | `byValue` | `tag:<key>` | cost by tag value; its total and its "(untagged)" row also give the selected key's coverage |
 * | `untaggedByService` | `service` | untagged spend by service, filtered to the "(untagged)" value of the key |
 * | `total(key)` / `untagged(key)` | none | one tiny query each per key for the coverage table |
 *
 * Coverage for a key ignores the user's own filters *on that key* (a filter `team = web`
 * would make every other value "untagged" or zero), and both of its numbers use the same
 * filters, so tagged + untagged always equals the total. The untagged card applies the same
 * rule. The `byValue` card keeps every filter: clicking a bar narrows it, like the Overview.
 *
 * The total spec is the same for every key unless the user filters on a tag key, so React
 * Query answers most of them from one cache entry. The table is capped at `MAX_COVERAGE_KEYS`
 * keys (two requests per key at most), in the order `Meta.tag_keys` lists them.
 */
import { UNTAGGED, tagGroupKey } from "./coverage";
import type { Meta, QuerySpec } from "../data/source";
import { buildSpec } from "../state/spec";
import type { ViewState } from "../state/url";

/** Keys the per-key coverage table covers; each costs one more request. */
export const MAX_COVERAGE_KEYS = 12;

/** Bars in "Cost by tag value" and "Untagged by service" (§4.3 caps a bar chart at 12). */
export const TAG_BAR_ROWS = 12;

export interface CoverageSpecs {
  key: string;
  total: QuerySpec;
  untagged: QuerySpec;
}

/** `state` with every filter clause on `groupKey` removed. */
function withoutKeyFilters(state: ViewState, groupKey: string): ViewState {
  return { ...state, filters: state.filters.filter((clause) => clause.key !== groupKey) };
}

/** `state` narrowed to the key's "(untagged)" bucket, its own tag filters replaced. */
function untaggedScope(state: ViewState, key: string): ViewState {
  const groupKey = tagGroupKey(key);
  const scoped = withoutKeyFilters(state, groupKey);
  return { ...scoped, filters: [...scoped.filters, { key: groupKey, op: "in", values: [UNTAGGED] }] };
}

/** The total and untagged specs behind one key's coverage. */
export function buildCoverageSpecs(state: ViewState, meta: Meta, key: string): CoverageSpecs {
  return {
    key,
    total: buildSpec(withoutKeyFilters(state, tagGroupKey(key)), meta),
    untagged: buildSpec(untaggedScope(state, key), meta),
  };
}

/** The keys the coverage table shows and how many the cap left out. */
export function coverageKeys(tagKeys: readonly string[]): { keys: string[]; omitted: number } {
  return {
    keys: tagKeys.slice(0, MAX_COVERAGE_KEYS),
    omitted: Math.max(0, tagKeys.length - MAX_COVERAGE_KEYS),
  };
}

export interface TagQueries {
  byValue: QuerySpec;
  untaggedByService: QuerySpec;
}

export function buildTagQueries(state: ViewState, meta: Meta, key: string): TagQueries {
  return {
    byValue: buildSpec(state, meta, { group_by: [tagGroupKey(key)] }),
    untaggedByService: buildSpec(untaggedScope(state, key), meta, { group_by: ["service"] }),
  };
}
