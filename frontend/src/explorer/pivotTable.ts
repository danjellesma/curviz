/**
 * The Explorer's pivot table model (plan chunk 3.4): the second Explorer query's
 * `QueryResult` reshaped into the rows, period columns, totals and shares the card
 * renders.
 *
 * Pure, no React and no `fetch`, so the Vitest suite (node, no DOM) covers every decision
 * the card makes. Three rules from the chunk shape it:
 *
 * - **Every group value, not the top 8.** The card's query keeps the chart's bucket but
 *   drops `top_n`/`rank_over`, so this module receives all values and only reshapes them.
 * - **Sorted by Total descending, placeholders last.** A blank-looking "(untagged)" or
 *   "(none)" row must not lead the table, so `lib/sort.ts`'s placeholder rule applies
 *   exactly as it does in `DataTable`.
 * - **The totals row covers the selection, not the search.** A search narrows the body
 *   rows, while `periodTotals` and `grandTotal` stay sums over every row, which is what
 *   lets the card say so in its note.
 *
 * `Share` is a fraction of `grandTotal`, not of the shown period columns, so capping the
 * columns to the latest `PIVOT_PERIODS_MAX` never changes a row's share or total.
 */
import { toPivotRows } from "../data/pivot";
import { exportHeader, type CsvTable } from "../lib/csv";
import type { QueryResult } from "../data/source";
import { spansYears } from "../lib/dates";
import { compareNames, isPlaceholderName } from "../lib/sort";
import { dimensionValueLabel } from "../overview/labels";

/** Period columns the pivot table shows; older periods are hidden and counted. */
export const PIVOT_PERIODS_MAX = 24;

/** Rows the card shows before "Show all N"; printing and the CSV keep every row. */
export const PIVOT_ROWS_MAX = 50;

export interface CappedPeriods {
  /** The newest `max` periods, in the input order (oldest first, newest last). */
  periods: string[];
  /** How many earlier periods were left out. */
  hidden: number;
}

/** The latest `max` periods; `hidden` counts what was dropped from the front. */
export function capPeriods(
  periods: readonly string[],
  max: number = PIVOT_PERIODS_MAX,
): CappedPeriods {
  const limit = Number.isFinite(max) ? Math.max(0, Math.floor(max)) : 0;
  if (periods.length <= limit) return { periods: [...periods], hidden: 0 };
  return { periods: periods.slice(periods.length - limit), hidden: periods.length - limit };
}

export interface PivotTableRow {
  /** Stable row id: the raw group values, so two rows can never collide. */
  id: string;
  /** Display name: "name (id)" for an account, the short service name, or the raw group value otherwise. */
  name: string;
  /** The raw service code (service grouping only); used for sorting, search and CSV. */
  raw?: string;
  /** The raw group values, in `group_by` order. */
  key: string[];
  /** Cost per shown period; zero for a period without rows. */
  values: Record<string, number>;
  /** Cost over the whole range, hidden periods included. */
  total: number;
  /** Fraction of `grandTotal`; 0 when the selection totals zero. */
  share: number;
}

export interface PivotTableOptions {
  /** The first group key, or `null` for the ungrouped total. */
  groupKey: string | null;
  /** Account id -> display name, for the "name (id)" account label. */
  accountNames?: Record<string, string>;
  /** Raw search text; trimmed and matched case-insensitively. */
  search?: string;
  /** Period columns to keep; defaults to `PIVOT_PERIODS_MAX`. */
  maxPeriods?: number;
}

export interface PivotTable {
  /** The shown period columns, newest last. */
  periods: string[];
  /** Earlier periods left out of the columns; `total` and `share` still cover them. */
  hiddenPeriods: number;
  /** True when the shown headers need the year (§4.1). */
  spansMultipleYears: boolean;
  /** The rows to render: matches only, Total descending, placeholders last. */
  rows: PivotTableRow[];
  /** Per shown period, summed over **every** row, so the totals row covers all data. */
  periodTotals: Record<string, number>;
  /** Sum of every row's total, the search included. */
  grandTotal: number;
  /** 1, or 0 when there is nothing to divide. */
  grandShare: number;
  /** Rows before the search. */
  rowCount: number;
  /** Rows after the search. */
  matchCount: number;
}

/**
 * The row's display name: `dimensionValueLabel` for a grouped row ("name (id)" for
 * accounts, short names for services, the raw group value otherwise), and "Total" for
 * an ungrouped query.
 */
export function pivotRowName(
  key: readonly string[],
  groupKey: string | null,
  accountNames?: Record<string, string>,
): string {
  const value = key[0];
  if (value === undefined) return "Total";
  return dimensionValueLabel(groupKey, value, accountNames);
}

/**
 * Total descending, then raw name ascending; placeholder values always last, ordered by
 * display name — the same rule `DataTable` applies through `sortRows`.
 */
export function comparePivotRows(a: PivotTableRow, b: PivotTableRow): number {
  const aPlaceholder = isPlaceholderName(a.name);
  const bPlaceholder = isPlaceholderName(b.name);
  if (aPlaceholder !== bPlaceholder) return aPlaceholder ? 1 : -1;
  if (aPlaceholder) return compareNames(a.name, b.name);
  if (a.total !== b.total) return a.total > b.total ? -1 : 1;
  return compareNames(a.raw ?? a.name, b.raw ?? b.name);
}

/**
 * The card's whole model from one `QueryResult`.
 *
 * Rows keep their full `total` even though only the latest `maxPeriods` columns are
 * shown, and `periodTotals`/`grandTotal` are summed before the search is applied, so a
 * filtered table still shows the selection's true totals.
 */
export function buildPivotTable(result: QueryResult, options: PivotTableOptions): PivotTable {
  const { rows: sourceRows, periods: sourcePeriods } = toPivotRows(result);
  const capped = capPeriods(sourcePeriods, options.maxPeriods ?? PIVOT_PERIODS_MAX);

  const grandTotal = sourceRows.reduce((sum, row) => sum + row.total, 0);

  const periodTotals: Record<string, number> = {};
  for (const period of capped.periods) periodTotals[period] = 0;

  const rows: PivotTableRow[] = sourceRows.map((row) => {
    const values: Record<string, number> = {};
    for (const period of capped.periods) {
      const value = row.values[period] ?? 0;
      values[period] = value;
      periodTotals[period] = (periodTotals[period] ?? 0) + value;
    }
    const raw = options.groupKey === "service" ? (row.key[0] ?? "Total") : undefined;
    return {
      id: JSON.stringify(row.key),
      name: pivotRowName(row.key, options.groupKey, options.accountNames),
      ...(raw === undefined ? {} : { raw }),
      key: row.key,
      values,
      total: row.total,
      share: grandTotal === 0 ? 0 : row.total / grandTotal,
    };
  });

  const needle = (options.search ?? "").trim().toLowerCase();
  const matches = needle
    ? rows.filter(
        (row) =>
          row.name.toLowerCase().includes(needle) ||
          (row.raw ?? "").toLowerCase().includes(needle),
      )
    : [...rows];
  matches.sort(comparePivotRows);

  return {
    periods: capped.periods,
    hiddenPeriods: capped.hidden,
    spansMultipleYears: spansYears(capped.periods),
    rows: matches,
    periodTotals,
    grandTotal,
    grandShare: grandTotal === 0 ? 0 : 1,
    rowCount: rows.length,
    matchCount: matches.length,
  };
}

/**
 * The pivot table as CSV cells (chunk 4.1, §4.6): the rows the card shows (the search
 * applies), every period of the range rather than the latest 24, then Total and Share.
 * Raw numbers; money headers carry the currency, share stays a fraction.
 */
export function pivotTableToCsv(
  table: PivotTable,
  nameHeader: string,
  currency = "USD",
): CsvTable {
  const code = currency.trim().toLowerCase() || "usd";
  const header = [
    exportHeader(nameHeader, "text"),
    ...table.periods.map((period) => `${period}_${code}`),
    exportHeader("Total", "money", currency),
    "share",
  ];
  const rows = table.rows.map((row) => [
    row.raw ?? row.name,
    ...table.periods.map((period) => row.values[period] ?? 0),
    row.total,
    row.share,
  ]);
  return { header, rows };
}
