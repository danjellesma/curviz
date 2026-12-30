/**
 * The Compute tab's pure model: purchase-option vocabulary, the bulk filter helpers the
 * controls write, and the two table shapes its grouped queries come back as.
 *
 * Nothing here touches React or the DOM, so the Vitest suite covers the decisions the
 * controls and cards make without a browser.
 */
import { toBreakdown } from "../data/pivot";
import type { QueryResult, ValueRow } from "../data/source";
import { mergeSelected } from "../filters/filterLabels";
import { compareNames, compareText, isPlaceholderName } from "../lib/sort";
import { setDimensionFilterValues } from "../state/filters";
import type { FilterClause } from "../state/url";

/** The purchase-option values the toggle group offers, in display order. */
export const PURCHASE_OPTIONS = ["On-Demand", "Reserved", "Savings Plan", "Spot"] as const;

/** The server's catch-all purchase option; it has no toggle but appears in cards. */
export const OTHER_PURCHASE_OPTION = "Other";

/** Every purchase-option value the backend can return, in display/column order. */
export const ALL_PURCHASE_OPTIONS = [...PURCHASE_OPTIONS, OTHER_PURCHASE_OPTION] as const;

export interface ComputeGroupOption {
  key: "instance_type" | "purchase_option";
  label: string;
}

/** The Compute tab's grouping choices, in menu order. */
export const COMPUTE_GROUP_OPTIONS: readonly ComputeGroupOption[] = [
  { key: "instance_type", label: "Instance type" },
  { key: "purchase_option", label: "Purchase option" },
];

/** Canonical purchase-option columns/rows first, unknown values after, names sorted. */
function orderOptions(names: Iterable<string>): string[] {
  const present = new Set(names);
  const ordered: string[] = [];
  for (const option of ALL_PURCHASE_OPTIONS) {
    if (present.delete(option)) ordered.push(option);
  }
  for (const extra of [...present].sort(compareText)) ordered.push(extra);
  return ordered;
}

/**
 * Which of the four toggleable purchase options are active under `filters`.
 *
 * No clause means all four. An `in` clause narrows to its values and a `not_in` clause
 * removes its values; if both are present both apply (intersection). Unknown values (such
 * as "Other") do not add a toggle but stay in the data through a `not_in` filter.
 */
export function activePurchaseOptions(filters: readonly FilterClause[]): string[] {
  const active = new Set<string>(PURCHASE_OPTIONS);
  for (const clause of filters) {
    if (clause.key !== "purchase_option") continue;
    if (clause.op === "in") {
      const allowed = new Set(clause.values);
      for (const value of [...active]) if (!allowed.has(value)) active.delete(value);
    } else {
      for (const value of clause.values) active.delete(value);
    }
  }
  return PURCHASE_OPTIONS.filter((option) => active.has(option));
}

/**
 * Toggle one purchase option in the global filters. While all four are active the key has
 * no clause; otherwise the inactive ones become a single `not_in` clause, which keeps
 * "Other" visible.
 */
export function togglePurchaseOption(
  filters: FilterClause[],
  option: string,
): FilterClause[] {
  const active = new Set(activePurchaseOptions(filters));
  if (active.has(option)) active.delete(option);
  else active.add(option);

  const excluded = PURCHASE_OPTIONS.filter((value) => !active.has(value));
  if (excluded.length === 0) {
    return filters.filter((clause) => clause.key !== "purchase_option");
  }
  return setDimensionFilterValues(filters, "purchase_option", "not_in", excluded);
}

/** The instance types currently kept by an `in` clause, or an empty selection. */
export function selectedInstanceTypes(filters: readonly FilterClause[]): string[] {
  const values = new Set<string>();
  for (const clause of filters) {
    if (clause.key !== "instance_type" || clause.op !== "in") continue;
    for (const value of clause.values) if (value !== "(none)") values.add(value);
  }
  return [...values].sort(compareText);
}

/** Rows the instance-type picker lists before it asks for a narrower search. */
export const PICKER_ROWS = 100;

/**
 * The picker's rows from the `group_by: ["instance_type"]` query: the types that contain
 * `search`, the costliest first, and whether more matched than are listed. Ticked values stay
 * in the list even when the search or the tab's scope leaves them out, so they can be unticked.
 */
export function instanceTypeChoices(
  result: QueryResult | undefined,
  search: string,
  ticked: string[],
): { rows: ValueRow[]; more: boolean } {
  const text = search.toLowerCase();
  const matches = toBreakdown(result)
    .filter((entry) => entry.name.toLowerCase().includes(text))
    .map((entry) => ({ value: entry.name, cost: entry.cost }))
    .sort((a, b) => b.cost - a.cost || compareText(a.value, b.value));
  return {
    rows: mergeSelected(matches.slice(0, PICKER_ROWS), ticked),
    more: matches.length > PICKER_ROWS,
  };
}

// ---------------------------------------------------------------------------
// KPI strip.
// ---------------------------------------------------------------------------

export interface PurchaseOptionKpi {
  name: string;
  cost: number;
  /** Fraction of `total`; 0 when the selection totals zero. */
  share: number;
}

export interface ComputeKpi {
  total: number;
  options: PurchaseOptionKpi[];
}

function toNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : Number(value ?? 0) || 0;
}

/**
 * The KPI strip's numbers from the `group_by: ["purchase_option"]` query: total EC2 spend
 * and one amount/share per purchase option present in the result.
 */
export function buildPurchaseKpi(result: QueryResult): ComputeKpi {
  const optionIndex = result.columns.indexOf("purchase_option");
  const costIndex = result.columns.indexOf("cost");
  const costs = new Map<string, number>();

  if (optionIndex >= 0 && costIndex >= 0) {
    for (const row of result.rows) {
      const name = String(row[optionIndex] ?? "");
      if (!name) continue;
      costs.set(name, (costs.get(name) ?? 0) + toNumber(row[costIndex]));
    }
  }

  const summed = [...costs.values()].reduce((sum, cost) => sum + cost, 0);
  const declared = result.total?.cost;
  const total = typeof declared === "number" && Number.isFinite(declared) ? declared : summed;

  const options = orderOptions(costs.keys()).map((name) => {
    const cost = costs.get(name) ?? 0;
    return { name, cost, share: total === 0 ? 0 : cost / total };
  });

  return { total, options };
}

// ---------------------------------------------------------------------------
// Matrix table.
// ---------------------------------------------------------------------------

export interface ComputeMatrixRow {
  instance_type: string;
  values: Record<string, number>;
  total: number;
}

export interface ComputeMatrix {
  /** Purchase-option columns present in the result, in canonical order. */
  options: string[];
  /** Rows sorted by Total descending, placeholders last. */
  rows: ComputeMatrixRow[];
  /** Sum of every row total. */
  total: number;
}

/**
 * Pivot `group_by: ["instance_type", "purchase_option"]` rows into one row per instance
 * type and one column per purchase option present, plus a row total. Sorted by Total
 * descending with placeholder instance types ("(none)") last, as the tables everywhere do.
 */
export function buildMatrix(result: QueryResult): ComputeMatrix {
  const instanceIndex = result.columns.indexOf("instance_type");
  const optionIndex = result.columns.indexOf("purchase_option");
  const costIndex = result.columns.indexOf("cost");

  const byInstance = new Map<string, { values: Map<string, number>; total: number }>();
  if (instanceIndex >= 0 && optionIndex >= 0 && costIndex >= 0) {
    for (const row of result.rows) {
      const instanceType = String(row[instanceIndex] ?? "");
      const option = String(row[optionIndex] ?? "");
      if (!instanceType || !option) continue;
      const cost = toNumber(row[costIndex]);
      let entry = byInstance.get(instanceType);
      if (!entry) {
        entry = { values: new Map(), total: 0 };
        byInstance.set(instanceType, entry);
      }
      entry.values.set(option, (entry.values.get(option) ?? 0) + cost);
      entry.total += cost;
    }
  }

  const options = orderOptions(
    [...byInstance.values()].flatMap((entry) => [...entry.values.keys()]),
  );

  const rows: ComputeMatrixRow[] = [...byInstance.entries()].map(([instanceType, entry]) => {
    const values: Record<string, number> = {};
    for (const option of options) values[option] = entry.values.get(option) ?? 0;
    return { instance_type: instanceType, values, total: entry.total };
  });

  rows.sort((a, b) => {
    const aPlaceholder = isPlaceholderName(a.instance_type);
    const bPlaceholder = isPlaceholderName(b.instance_type);
    if (aPlaceholder !== bPlaceholder) return aPlaceholder ? 1 : -1;
    if (aPlaceholder && bPlaceholder) return compareNames(a.instance_type, b.instance_type);
    if (a.total !== b.total) return b.total - a.total;
    return compareNames(a.instance_type, b.instance_type);
  });

  const total = rows.reduce((sum, row) => sum + row.total, 0);
  return { options, rows, total };
}
