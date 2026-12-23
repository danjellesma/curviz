/**
 * How a view change is written to the browser history: a new entry, the current one, or not
 * at all. Pure, so the rules are tested without a browser; `ViewStateProvider` does the write.
 *
 * Every deliberate change (tab, filter, date range, measure, …) gets its own entry, so Back
 * undoes it. Two cases reuse the current entry instead:
 *
 * - a state that was itself read from the URL (the first load, Back, Forward). Writing it
 *   back only normalises the spelling, and a new entry there would cut off Forward;
 * - a change of the same kind right after the last one, so ticking through three presets is
 *   one step back and not three. Tabs are exempt: each visited tab stays reachable.
 */
import type { ViewState } from "./url";

export type ChangeKind =
  | "tab"
  | "range"
  | "measure"
  | "filters"
  | "toggles"
  | "explorer"
  | "breakdown"
  | "compute"
  | "mixed";

export type HistoryWrite = "push" | "replace" | "none";

/** Changes of one kind closer together than this share a history entry. */
export const COALESCE_MS = 1000;

/** The last entry this page pushed, kept while later changes may still fold into it. */
export interface LastEntry {
  kind: ChangeKind;
  /** When the entry was last written, in ms. */
  at: number;
  /** The query string of the entry before it. */
  base: string;
}

/**
 * What changed between two states, or `null` for nothing. The reducer keeps the identity of
 * every part it does not touch, so comparing references is enough.
 */
export function changeKind(before: ViewState, after: ViewState): ChangeKind | null {
  const kinds: ChangeKind[] = [];
  if (before.tab !== after.tab) kinds.push("tab");
  if (before.range !== after.range) kinds.push("range");
  if (before.measure !== after.measure) kinds.push("measure");
  if (before.filters !== after.filters) kinds.push("filters");
  if (
    before.includeCredits !== after.includeCredits ||
    before.includeMarketplace !== after.includeMarketplace
  ) {
    kinds.push("toggles");
  }
  if (before.explorer !== after.explorer) kinds.push("explorer");
  if (before.breakdown !== after.breakdown) kinds.push("breakdown");
  if (before.compute !== after.compute) kinds.push("compute");

  if (kinds.length === 0) return null;
  return kinds.length === 1 ? kinds[0] : "mixed";
}

export interface HistoryInput {
  /** The query string in the address bar, and the one the new state encodes to. */
  current: string;
  next: string;
  /** True when the state was decoded from the URL rather than changed by the user. */
  fromUrl: boolean;
  kind: ChangeKind | null;
  last: LastEntry | null;
  now: number;
}

export interface HistoryDecision {
  write: HistoryWrite;
  last: LastEntry | null;
}

export function decideHistory(input: HistoryInput): HistoryDecision {
  const { current, next, fromUrl, kind, last, now } = input;

  // Nothing may fold into an entry the user navigated to: it is not the one just written.
  if (fromUrl) return { write: next === current ? "none" : "replace", last: null };
  if (next === current) return { write: "none", last };
  if (kind === null) return { write: "replace", last };

  const folds =
    last !== null &&
    kind !== "tab" &&
    kind === last.kind &&
    now - last.at < COALESCE_MS &&
    // Undoing the change by hand would leave two equal entries, and a Back that does nothing.
    next !== last.base;
  if (folds) return { write: "replace", last: { ...last, at: now } };

  return { write: "push", last: { kind, at: now, base: current } };
}
