/**
 * Tag coverage maths for the Tags tab (plan chunk 5.5). Pure: query numbers in, rows out.
 *
 * "Tagged" is everything that is not the backend's "(untagged)" bucket (`query.UNTAGGED`,
 * what a missing tag value reads as in a `tag:<key>` group), so
 * tagged = total - untagged, and coverage = tagged / total.
 */
import type { BreakdownEntry } from "../data/pivot";

/** `curviz.query.UNTAGGED`: how the backend reports a line item without the tag. */
export const UNTAGGED = "(untagged)";

/** The group/filter key of a tag key. */
export function tagGroupKey(key: string): string {
  return `tag:${key}`;
}

export interface Coverage {
  total: number;
  tagged: number;
  untagged: number;
  /** `tagged / total`, 0..1; `null` when there is no spend to cover. */
  coverage: number | null;
}

/** Coverage from the total and the untagged cost of one key. */
export function computeCoverage(total: number, untagged: number): Coverage {
  const safeTotal = Number.isFinite(total) ? total : 0;
  const safeUntagged = Number.isFinite(untagged) ? untagged : 0;
  const tagged = safeTotal - safeUntagged;
  return {
    total: safeTotal,
    tagged,
    untagged: safeUntagged,
    coverage: safeTotal > 0 ? tagged / safeTotal : null,
  };
}

export interface KeyCoverage extends Coverage {
  key: string;
}

/** One table row per key; a key whose queries have not answered yet is left out. */
export function coverageRows(
  keys: readonly string[],
  totals: ReadonlyMap<string, number | undefined>,
  untagged: ReadonlyMap<string, number | undefined>,
): KeyCoverage[] {
  const rows: KeyCoverage[] = [];
  for (const key of keys) {
    const total = totals.get(key);
    const missing = untagged.get(key);
    if (total === undefined || missing === undefined) continue;
    rows.push({ key, ...computeCoverage(total, missing) });
  }
  return rows;
}

/** Breakdown entries without the "(untagged)" bucket: the values that name something. */
export function taggedEntries(entries: readonly BreakdownEntry[]): BreakdownEntry[] {
  return entries.filter((entry) => entry.name !== UNTAGGED);
}

/** The cost of the "(untagged)" bucket in a by-value breakdown (0 when every line is tagged). */
export function untaggedCost(entries: readonly BreakdownEntry[]): number {
  return entries.find((entry) => entry.name === UNTAGGED)?.cost ?? 0;
}
