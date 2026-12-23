/**
 * Ranking and movers for the Overview cards (plan chunk 3.2).
 *
 * `data/pivot.ts` returns breakdown entries in the *dataset* ranking, which is what
 * colors follow (§4.2). The cards instead show "the top 10 by cost in this view", so
 * `topRanking` re-sorts the same entries — without touching the colors, which stay bound
 * to each entity through `colorFor`.
 *
 * `selectMovers` compares the current and previous period per service: the five largest
 * increases and the five largest decreases, "new" and "gone" services included. A service
 * whose cost is unchanged is not a mover and is left out.
 */
import { compareText } from "../lib/sort";

export interface RankingCost {
  name: string;
  cost: number;
}

/**
 * Each entry with its change against `previous`: the amount, and the ratio to the previous cost
 * (`null` when there was none, which reads "new"). A ratio follows the sign of the change.
 */
export function withChanges<T extends RankingCost>(
  entries: readonly T[],
  previous: readonly RankingCost[],
): (T & { change: number; changeRatio: number | null })[] {
  const before = new Map(previous.map((entry) => [entry.name, entry.cost]));
  return entries.map((entry) => {
    const base = before.get(entry.name) ?? 0;
    const change = entry.cost - base;
    return { ...entry, change, changeRatio: base === 0 ? null : change / Math.abs(base) };
  });
}

/**
 * The `limit` costliest entries, re-sorted by cost descending and ties by name. Entries
 * with a zero (or non-finite) cost are not ranked: a service a filter removed from the
 * range is not a "top service" at $0.00.
 */
export function topRanking<T extends RankingCost>(
  entries: readonly T[],
  limit: number,
): T[] {
  const size = Math.max(0, Math.floor(limit));
  return entries
    .filter((entry) => Number.isFinite(entry.cost) && entry.cost !== 0)
    .sort((a, b) => b.cost - a.cost || compareText(a.name, b.name))
    .slice(0, size);
}

/** How many entries carry a non-zero cost in this view. */
export function countSpenders(entries: readonly RankingCost[]): number {
  return entries.filter((entry) => Number.isFinite(entry.cost) && entry.cost !== 0).length;
}

export interface Mover {
  name: string;
  current: number;
  previous: number;
  /** `current - previous`; positive is a cost increase. */
  change: number;
}

export interface MoverSelection {
  /** Largest increases first. */
  increases: Mover[];
  /** Largest decreases first (most negative change). */
  decreases: Mover[];
}

/** Whether a filter can name this value: an empty one would clear the filter instead. */
export function isFilterableValue(value: string): boolean {
  return value !== "";
}

/** The raw value behind bar `index`, or `null` when there is none to filter by. */
export function clickedValue(
  bars: readonly { name: string }[],
  index: number | undefined,
): string | null {
  const name = index === undefined ? undefined : bars[index]?.name;
  return name !== undefined && isFilterableValue(name) ? name : null;
}

/** Union of both periods' names as `current - previous` changes. */
export function toMovers(
  current: readonly RankingCost[],
  previous: readonly RankingCost[],
): Mover[] {
  const costs = new Map<string, { current: number; previous: number }>();
  for (const entry of current) {
    const cost = Number.isFinite(entry.cost) ? entry.cost : 0;
    costs.set(entry.name, { current: cost, previous: 0 });
  }
  for (const entry of previous) {
    const cost = Number.isFinite(entry.cost) ? entry.cost : 0;
    const known = costs.get(entry.name);
    if (known) known.previous = cost;
    else costs.set(entry.name, { current: 0, previous: cost });
  }

  const movers: Mover[] = [];
  for (const [name, { current: now, previous: before }] of costs) {
    const change = now - before;
    if (change !== 0) movers.push({ name, current: now, previous: before, change });
  }
  return movers;
}

/**
 * The `limit` biggest increases and the `limit` biggest decreases between the two
 * periods. Ties break by name so the card is stable between renders.
 */
export function selectMovers(
  current: readonly RankingCost[],
  previous: readonly RankingCost[],
  limit = 5,
): MoverSelection {
  const size = Math.max(0, Math.floor(limit));
  const movers = toMovers(current, previous);

  const increases = movers
    .filter((mover) => mover.change > 0)
    .sort((a, b) => b.change - a.change || compareText(a.name, b.name))
    .slice(0, size);
  const decreases = movers
    .filter((mover) => mover.change < 0)
    .sort((a, b) => a.change - b.change || compareText(a.name, b.name))
    .slice(0, size);

  return { increases, decreases };
}

/** Increases first, then decreases: the top-to-bottom order of the diverging chart. */
export function orderedMovers(selection: MoverSelection): Mover[] {
  return [...selection.increases, ...selection.decreases];
}
