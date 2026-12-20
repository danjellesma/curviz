/**
 * The view-state reducer: pure transitions over `ViewState` (plan chunk 2.2).
 *
 * It lives apart from `ViewStateProvider` so every transition is testable without React:
 * actions go in, a state comes out, and nothing here reads `location`, writes history or
 * schedules effects. The provider owns the impure half — decoding the URL, writing it
 * back, listening to `popstate`.
 *
 * Every action except `hydrate` returns the state object it was given when it would
 * change nothing: the same tab, preset, measure or custom range, equal toggles, an equal
 * (already canonical) filter list, an equal drill path. React effects keyed on state —
 * the URL writer above all — then do not fire for a redundant click. `hydrate` alone
 * always adopts the object it is given, because its callers (`popstate`, the first
 * `Meta`) have just decoded a URL and want that exact state.
 *
 * Filters are canonicalised on the way in: empty values dropped, the rest deduplicated
 * and sorted in codepoint order, so an equal view always holds an equal list. Clauses
 * are addressed by `(key, op)`, matching how the server treats them.
 */
import type { FilterOp, GroupKey } from "../data/source";
import { compareText } from "../lib/sort";
import type {
  ComputeState,
  ExplorerState,
  FilterClause,
  TabId,
  ViewRange,
  ViewState,
} from "./url";

export type ViewAction =
  | { type: "hydrate"; state: ViewState }
  | { type: "setTab"; tab: TabId }
  | { type: "setRange"; range: ViewRange }
  | { type: "setMeasure"; measure: string }
  | { type: "addFilter"; filter: FilterClause }
  | { type: "removeFilter"; key: GroupKey; op?: FilterOp }
  | { type: "replaceFilters"; filters: FilterClause[] }
  | { type: "setToggles"; includeCredits?: boolean; includeMarketplace?: boolean }
  | { type: "setExplorer"; explorer: Partial<ExplorerState> }
  | { type: "setCompute"; compute: Partial<ComputeState> }
  | { type: "setBreakdownPath"; path: string[] }
  | { type: "setBreakdownLevels"; levels: string[] };

/** Codepoint order: locale-independent, so equal values always sort the same way. */
/** One clause with empty values dropped and the rest deduplicated and sorted. */
function canonicalClause(clause: FilterClause): FilterClause {
  const values = [...new Set(clause.values)].filter((value) => value !== "").sort(compareText);
  return { key: clause.key, op: clause.op, values };
}

/** A drill path with empty steps dropped and repeats removed, first-seen order kept. */
function canonicalPath(path: string[]): string[] {
  const seen = new Set<string>();
  const steps: string[] = [];
  for (const step of path) {
    if (step !== "" && !seen.has(step)) {
      seen.add(step);
      steps.push(step);
    }
  }
  return steps;
}

function sameStrings(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function sameFilters(a: FilterClause[], b: FilterClause[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (clause, index) =>
        clause.key === b[index].key &&
        clause.op === b[index].op &&
        sameStrings(clause.values, b[index].values),
    )
  );
}

function sameRanges(a: ViewRange, b: ViewRange): boolean {
  if ("preset" in a) return "preset" in b && a.preset === b.preset;
  return "preset" in b ? false : a.from === b.from && a.to === b.to;
}

function sameExplorer(a: ExplorerState, b: ExplorerState): boolean {
  return (
    a.granularity === b.granularity &&
    a.chart === b.chart &&
    sameStrings(a.groupBy, b.groupBy)
  );
}

function sameCompute(a: ComputeState, b: ComputeState): boolean {
  return a.groupBy === b.groupBy;
}

export function viewStateReducer(state: ViewState, action: ViewAction): ViewState {
  switch (action.type) {
    case "hydrate":
      return action.state;

    case "setTab": {
      if (action.tab === state.tab) return state;
      return { ...state, tab: action.tab };
    }

    case "setRange": {
      if (sameRanges(action.range, state.range)) return state;
      return { ...state, range: action.range };
    }

    case "setMeasure": {
      if (action.measure === state.measure) return state;
      return { ...state, measure: action.measure };
    }

    case "addFilter": {
      const clause = canonicalClause(action.filter);
      if (!clause.values.length) return state;

      const index = state.filters.findIndex(
        (existing) => existing.key === clause.key && existing.op === clause.op,
      );
      if (index < 0) return { ...state, filters: [...state.filters, clause] };
      if (sameStrings(state.filters[index].values, clause.values)) return state;

      const filters = [...state.filters];
      filters[index] = clause;
      return { ...state, filters };
    }

    case "removeFilter": {
      const filters = state.filters.filter((clause) =>
        action.op === undefined
          ? clause.key !== action.key
          : !(clause.key === action.key && clause.op === action.op),
      );
      if (filters.length === state.filters.length) return state;
      return { ...state, filters };
    }

    case "replaceFilters": {
      const filters = action.filters
        .map(canonicalClause)
        .filter((clause) => clause.values.length > 0);
      if (sameFilters(filters, state.filters)) return state;
      return { ...state, filters };
    }

    case "setToggles": {
      const includeCredits = action.includeCredits ?? state.includeCredits;
      const includeMarketplace = action.includeMarketplace ?? state.includeMarketplace;
      if (
        includeCredits === state.includeCredits &&
        includeMarketplace === state.includeMarketplace
      ) {
        return state;
      }
      return { ...state, includeCredits, includeMarketplace };
    }

    case "setExplorer": {
      const explorer: ExplorerState = {
        groupBy: action.explorer.groupBy ?? state.explorer.groupBy,
        granularity: action.explorer.granularity ?? state.explorer.granularity,
        chart: action.explorer.chart ?? state.explorer.chart,
      };
      if (sameExplorer(explorer, state.explorer)) return state;
      return { ...state, explorer };
    }

    case "setCompute": {
      const compute: ComputeState = {
        groupBy: action.compute.groupBy ?? state.compute.groupBy,
      };
      if (sameCompute(compute, state.compute)) return state;
      return { ...state, compute };
    }

    case "setBreakdownPath": {
      const path = canonicalPath(action.path);
      if (sameStrings(path, state.breakdown.path)) return state;
      return { ...state, breakdown: { ...state.breakdown, path } };
    }

    case "setBreakdownLevels": {
      const levels = canonicalPath(action.levels);
      if (sameStrings(levels, state.breakdown.levels)) return state;
      return { ...state, breakdown: { ...state.breakdown, levels } };
    }

    // A hand-edited URL, an old bundle or a future action reaches here: keep the view.
    default:
      return state;
  }
}
