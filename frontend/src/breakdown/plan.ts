/**
 * The Breakdown tab's decisions (plan chunk 5.1, §3.1, §3.3): which dimensions are the
 * levels, what a drill path means, and the one `/api/query` the tab issues.
 *
 * Pure, so the node Vitest suite covers the rules; the components only render and dispatch.
 *
 * **Levels.** The tab composes up to three dimensions: the two selects choose levels 1 and 2,
 * and a third select appears once a drill makes level 2 the top level. `resolveDims` turns
 * the URL's `bl` list into the dimensions actually used: a stored key the export cannot
 * group by, or one repeated, falls back to the defaults (service, then usage type, then the
 * first dimension left), so a stale link still opens a usable view. An export without
 * `usage_type` falls back to the first other dimension for level 2.
 *
 * **Drill.** A path of N values means "level 1 = path[0], ..., level N = path[N-1]" and the
 * treemap shows the next two levels: `dims.slice(N, N + 2)`. Each path value is a filter of
 * the query, merged with the global ones by intersection (the server adds up the `in` values
 * of one key, and a drill must narrow, never widen, what the header selected). The path stops one level
 * short of the last dimension: the last level is always drawn.
 *
 * **Query.** `group_by` the shown levels, no period (`granularity` stays `none`), no `top_n`:
 * every row comes back and `charts/treemap.ts` folds the tail, so the table behind the toggle
 * can list what the tiles fold and "Other" can be opened without another query. How deep it is
 * open is the tab's own state, never part of the path. `rank_over` is the default `dataset`, so `QueryResult.ranking`
 * is the shown top level over the whole export and tile colors do not change with a filter.
 */
import { OTHER_TILE } from "../charts/treemap";
import type { Meta, QueryResult, QuerySpec } from "../data/source";
import { groupColumnLabel, groupOptions, NO_GROUP } from "../explorer/controls";
import { dimensionValueLabel } from "../overview/labels";
import { buildSpec } from "../state/spec";
import type { FilterClause, ViewState } from "../state/url";

/** At most this many level dimensions (level 3 appears after a drill). */
export const MAX_LEVELS = 3;

const DEFAULT_FIRST = "service";
const DEFAULT_SECOND = "usage_type";

/** Every dimension and tag key the export can group by, in the group-by menu's order. */
export function levelOptions(meta: Meta): { key: string; label: string }[] {
  return groupOptions(meta).filter((option) => option.key !== NO_GROUP);
}

/**
 * The level dimensions in use, up to `MAX_LEVELS`, never repeating a key. Stored keys win
 * where valid; the gaps fill from service, usage type, then the menu order.
 */
export function resolveDims(meta: Meta, stored: readonly string[]): string[] {
  const available = levelOptions(meta).map((option) => option.key);
  const preferred = [DEFAULT_FIRST, DEFAULT_SECOND].filter((key) => available.includes(key));
  const fallbackOrder = [...preferred, ...available.filter((key) => !preferred.includes(key))];

  const dims: string[] = [];
  const count = Math.min(MAX_LEVELS, available.length);
  for (let index = 0; index < count; index += 1) {
    const wanted = stored[index];
    const key =
      wanted !== undefined && available.includes(wanted) && !dims.includes(wanted)
        ? wanted
        : fallbackOrder.find((candidate) => !dims.includes(candidate));
    if (key !== undefined) dims.push(key);
  }
  return dims;
}

/** `dims` with level `index` set to `key`; a key already used elsewhere swaps places. */
export function withLevel(dims: readonly string[], index: number, key: string): string[] {
  const next = [...dims];
  const previous = next[index];
  const other = next.indexOf(key);
  if (other >= 0 && other !== index && previous !== undefined) next[other] = previous;
  next[index] = key;
  return next;
}

/**
 * The drill path that survives a change of levels: the leading steps whose level did not
 * change. A step's value belongs to one dimension, so it means nothing under another.
 */
export function pathAfterLevelChange(
  before: readonly string[],
  after: readonly string[],
  path: readonly string[],
): string[] {
  const kept: string[] = [];
  for (let index = 0; index < path.length; index += 1) {
    if (before[index] !== after[index]) break;
    kept.push(path[index]);
  }
  return kept;
}

/** The path cut to what `dims` can drill through: one level short of the last dimension. */
export function clampPath(path: readonly string[], dims: readonly string[]): string[] {
  return path.slice(0, Math.max(dims.length - 1, 0));
}

/** The two (or one) levels the treemap shows once `path` is drilled through. */
export function shownDims(dims: readonly string[], path: readonly string[]): string[] {
  return dims.slice(path.length, path.length + 2);
}

/**
 * The global filters with every drill step applied. A step on a key the header already
 * filters with `in` replaces that clause's values (a tile only exists inside the header's
 * selection, so the value was among them); any other clause stays.
 */
export function drillFilters(
  filters: readonly FilterClause[],
  dims: readonly string[],
  path: readonly string[],
): FilterClause[] {
  let next = filters.map((clause) => ({ ...clause, values: [...clause.values] }));
  path.forEach((value, index) => {
    const key = dims[index];
    if (key === undefined) return;
    next = next.filter((clause) => !(clause.key === key && clause.op === "in"));
    next.push({ key, op: "in", values: [value] });
  });
  return next;
}

/** The plan the tab renders from. */
export interface BreakdownPlan {
  /** Every level dimension, resolved. */
  dims: string[];
  /** The drill path, cut to what `dims` can drill. */
  path: string[];
  /** The dimensions the treemap shows now (1 or 2). */
  shown: string[];
  /** The complete, normalised query for `useSpecQuery`. */
  spec: QuerySpec;
}

export function buildBreakdownPlan(state: ViewState, meta: Meta): BreakdownPlan {
  const dims = resolveDims(meta, state.breakdown.levels);
  const path = clampPath(state.breakdown.path, dims);
  const shown = shownDims(dims, path);
  const drilled: ViewState = { ...state, filters: drillFilters(state.filters, dims, path) };
  const spec = buildSpec(drilled, meta, shown.length > 0 ? { group_by: shown } : {});
  return { dims, path, shown, spec };
}

// ---------------------------------------------------------------------------
// Labels.
// ---------------------------------------------------------------------------

/** A dimension's label as the group-by menu words it, e.g. `Usage type`. */
export function levelLabel(meta: Meta, key: string): string {
  return levelOptions(meta).find((option) => option.key === key)?.label ?? groupColumnLabel(key);
}

/** "All services", "All usage types", "All tag: team values": the breadcrumb's root. */
export function allLabel(meta: Meta, key: string): string {
  const label = levelLabel(meta, key);
  if (key.startsWith("tag:")) return `All ${label} values`;
  const lower = label.toLowerCase();
  return `All ${lower.endsWith("s") ? lower : `${lower}s`}`;
}

/** A raw value as the chart and the table show it: accounts as "name (id)", services short. */
export function valueLabel(key: string, raw: string, accountNames?: Record<string, string>): string {
  return dimensionValueLabel(key, raw, accountNames);
}

export interface Crumb {
  label: string;
  /** The drill path that crumb returns to. */
  path: string[];
  /** How many times "Other" is opened at that crumb; absent on a crumb of a real value. */
  other?: number;
}

/**
 * `All services › EC2 › Other`: one crumb per path step, the root first, then one per time
 * "Other" has been opened. An "Other" crumb keeps the real path: it is never a path value.
 */
export function breadcrumbs(
  meta: Meta,
  dims: readonly string[],
  path: readonly string[],
  accountNames?: Record<string, string>,
  otherDepth = 0,
): Crumb[] {
  const crumbs: Crumb[] = [{ label: allLabel(meta, dims[0] ?? ""), path: [] }];
  path.forEach((value, index) => {
    crumbs.push({
      label: valueLabel(dims[index] ?? "", value, accountNames),
      path: path.slice(0, index + 1),
    });
  });
  for (let other = 1; other <= otherDepth; other += 1) {
    crumbs.push({ label: OTHER_TILE, path: [...path], other });
  }
  return crumbs;
}

/** What identifies the view "Other" was opened in: when it changes, "Other" closes again. */
export function otherScope(plan: BreakdownPlan): string {
  return JSON.stringify([plan.dims, plan.path, plan.spec]);
}

/** The hint under the chart for what a click does, or `null` when it does nothing. */
export function clickHint(canDrill: boolean, canOpenOther: boolean): string | null {
  if (canDrill && canOpenOther) {
    return "Click a tile to drill into it, or Other to see the values it holds.";
  }
  if (canDrill) return "Click a tile to drill into it.";
  return canOpenOther ? "Click Other to see the values it holds." : null;
}

// ---------------------------------------------------------------------------
// Rows.
// ---------------------------------------------------------------------------

/** One row of the query as the treemap and the table read it. */
export interface BreakdownRow {
  /** Raw group values, one per shown level. */
  keys: string[];
  cost: number;
}

/** The result's rows as `BreakdownRow`s: the group columns, then `cost`. */
export function toBreakdownRows(result: QueryResult, levelCount: number): BreakdownRow[] {
  const costIndex = result.columns.indexOf("cost");
  if (costIndex < 0) return [];
  const rows: BreakdownRow[] = [];
  for (const row of result.rows) {
    const cost = row[costIndex];
    if (typeof cost !== "number") continue;
    rows.push({ keys: row.slice(0, levelCount).map(String), cost });
  }
  return rows;
}

export interface TableRow {
  id: string;
  /** Raw group values, one per shown level (used for sorting and exports). */
  keys: string[];
  /** Display labels, one per shown level. */
  names: string[];
  cost: number;
  /** Fraction of the positive total; negative for credits. 0 when nothing is positive. */
  share: number;
  /** The raw top-level value, to drill from a table row. */
  drill: string;
}

/**
 * The table rows: every row of the result, credits included, each with its share of the
 * positive total (the same denominator as the tooltip, so the two never disagree).
 */
export function buildTableRows(
  rows: readonly BreakdownRow[],
  labelFor: (level: number, raw: string) => string,
): TableRow[] {
  const total = rows.reduce((sum, row) => sum + (row.cost > 0 ? row.cost : 0), 0);
  return rows.map((row) => ({
    id: JSON.stringify(row.keys),
    keys: [...row.keys],
    names: row.keys.map((raw, level) => labelFor(level, raw)),
    cost: row.cost,
    share: total > 0 ? row.cost / total : 0,
    drill: row.keys[0] ?? "",
  }));
}

