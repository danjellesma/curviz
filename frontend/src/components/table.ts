/**
 * Pure helpers behind DataTable (docs/CONVENTIONS.md §4.1).
 *
 * Everything here is DOM-free: cell text, comparison, sorting (placeholders last), totals,
 * the row limit and the header-click state machine. The component only renders the result.
 */

import type { ReactNode } from "react";

import {
  formatCount,
  formatMoneyExact,
  formatMoneyExactSigned,
  formatPercent,
} from "../lib/format";
import { exportHeader, type CsvTable } from "../lib/csv";
import { compareNames } from "../lib/sort";

/** "change" is money with a "+" before a rise; everything but the cell text treats it as "money". */
export type ColumnKind = "text" | "money" | "change" | "percent" | "count";

/** The kinds whose columns add up, so they get a figure in the totals row. */
export function isSummable(kind: ColumnKind): boolean {
  return kind === "money" || kind === "change" || kind === "count";
}

export interface DataTableColumn<T> {
  /** Stable id, also used as the sort id. */
  id: string;
  header: string;
  kind: ColumnKind;
  /** "text" columns return a string; the numeric kinds return a number. null = missing. */
  value: (row: T) => string | number | null | undefined;
  /** Sort descending on the first click (default true; text columns normally false). */
  descFirst?: boolean;
  /** Draws the cell instead of the formatted `value` (a sparkline, a truncated id). */
  cell?: (row: T) => ReactNode;
  /** False leaves the column out of the CSV and clipboard export (default true). */
  exported?: boolean;
  /**
   * Text columns only: show at most this many characters, cut in the middle, in monospace,
   * with the full text in the cell's `title` (ARNs, resource ids). The CSV keeps the full text.
   */
  middle?: number;
}

export interface DataTableSort {
  id: string;
  desc: boolean;
}

const EM_DASH = "—";
const DEFAULT_LOCALE = "en-US";
const DEFAULT_CURRENCY = "USD";

function isFiniteNumber(value: string | number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isMissing(value: string | number | null | undefined, kind: ColumnKind): boolean {
  if (value === null || value === undefined) return true;
  if (kind === "text") return typeof value === "number" && !Number.isFinite(value);
  return !isFiniteNumber(value);
}

/**
 * Cell text per kind: money is exact two-decimal money (tables always show the exact value,
 * §4.1), change is the same with a "+" before a rise, percent takes a fraction, count is grouped. Missing or non-finite values read "—".
 */
export function formatCell<T>(
  column: DataTableColumn<T>,
  value: string | number | null | undefined,
  currency = DEFAULT_CURRENCY,
  locale = DEFAULT_LOCALE,
): string {
  if (value === null || value === undefined) return EM_DASH;
  if (column.kind === "text") {
    if (typeof value === "number") return Number.isFinite(value) ? String(value) : EM_DASH;
    return value;
  }
  if (!isFiniteNumber(value)) return EM_DASH;
  switch (column.kind) {
    case "money":
      return formatMoneyExact(value, currency, locale);
    case "change":
      return formatMoneyExactSigned(value, currency, locale);
    case "percent":
      return formatPercent(value, locale);
    case "count":
      return formatCount(value, locale);
  }
}

/**
 * Ascending/descending compare for one column: natural case-insensitive text (`compareNames`),
 * numeric otherwise. Missing values sort last in both directions, and a direction flip never
 * moves them. Equal numeric values compare 0 so a stable sort keeps input order.
 */
export function compareCellValues(
  a: string | number | null | undefined,
  b: string | number | null | undefined,
  kind: ColumnKind,
  desc: boolean,
): number {
  const aMissing = isMissing(a, kind);
  const bMissing = isMissing(b, kind);
  if (aMissing || bMissing) {
    if (aMissing === bMissing) return 0;
    return aMissing ? 1 : -1;
  }

  const direction = desc ? -1 : 1;
  if (kind === "text") return compareNames(String(a), String(b)) * direction;

  const left = a as number;
  const right = b as number;
  if (left === right) return 0;
  return (left < right ? -1 : 1) * direction;
}

/** The first text column carries the row's name, for the placeholder rule. */
function placeholderName<T>(
  row: T,
  column: DataTableColumn<T> | undefined,
  names: ReadonlySet<string>,
): string | null {
  if (!column) return null;
  const value = column.value(row);
  if (value === null || value === undefined) return null;
  const name = String(value).trim();
  return names.has(name) ? name : null;
}

/**
 * Sorted copy; never mutates the input. A null sort returns a copy in input order.
 *
 * Rows whose first text-column value is in `placeholderNames` always come last in both
 * directions, ordered by name ascending — the same rule as `lib/sort.ts`, so "(none)",
 * "(untagged)" and "Other" never lead a table.
 */
export function sortRows<T>(
  columns: readonly DataTableColumn<T>[],
  rows: readonly T[],
  sort: DataTableSort | null,
  options: { placeholderNames?: readonly string[] } = {},
): T[] {
  if (!sort) return [...rows];
  const column = columns.find((entry) => entry.id === sort.id);
  if (!column) return [...rows];

  const textColumn = columns.find((entry) => entry.kind === "text");
  const placeholders: ReadonlySet<string> = new Set(options.placeholderNames ?? []);

  const decorated = rows.map((row, index) => ({
    row,
    index,
    placeholder: placeholderName(row, textColumn, placeholders),
  }));

  decorated.sort((a, b) => {
    const aPlaceholder = a.placeholder !== null;
    const bPlaceholder = b.placeholder !== null;
    if (aPlaceholder || bPlaceholder) {
      if (aPlaceholder && bPlaceholder) {
        return compareNames(a.placeholder as string, b.placeholder as string);
      }
      return aPlaceholder ? 1 : -1;
    }
    const compared = compareCellValues(
      column.value(a.row),
      column.value(b.row),
      column.kind,
      sort.desc,
    );
    return compared !== 0 ? compared : a.index - b.index;
  });

  return decorated.map((entry) => entry.row);
}

/** Sum of the money, change and count columns; text and percent columns are omitted. */
export function computeTotals<T>(
  columns: readonly DataTableColumn<T>[],
  rows: readonly T[],
): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const column of columns) {
    if (!isSummable(column.kind)) continue;
    let sum = 0;
    for (const row of rows) {
      const value = column.value(row);
      if (isFiniteNumber(value)) sum += value;
    }
    totals[column.id] = sum;
  }
  return totals;
}

/** `showAll` or no limit → all rows; otherwise the first `limit` rows. */
export function limitRows<T>(
  rows: readonly T[],
  limit: number | undefined,
  showAll: boolean,
): T[] {
  if (showAll || limit === undefined || !Number.isFinite(limit)) return [...rows];
  return rows.slice(0, Math.max(0, Math.floor(limit)));
}

/**
 * The value a ranking table's name column exposes for sorting, search and export. Service
 * rankings pass `rawValue` so exports keep raw product codes while the cell shows the short
 * name; every other dimension keeps the friendly display label ("name (id)" for accounts).
 */
export function rankingNameValue(
  name: string,
  labelFor: (value: string) => string,
  rawValue = false,
): string {
  return rawValue ? name : labelFor(name);
}

/**
 * Next sorting state for a header click: the same column flips direction, another column
 * starts at its `descFirst` (default true, numeric columns; text columns pass false).
 */
export function nextSort(
  current: DataTableSort | null,
  id: string,
  descFirst = true,
): DataTableSort {
  if (current && current.id === id) return { id, desc: !current.desc };
  return { id, desc: descFirst };
}

/**
 * The table as raw cells for CSV/TSV (plan chunk 4.1, §4.6): the column kinds decide the
 * cells and the header names, so money is a number with a currency-suffixed header
 * (`cost_usd`), percent stays a fraction, and a missing value is an empty cell. Nothing is
 * formatted: no rounding, no grouping, no symbol.
 */
export function toCsvTable<T>(
  columns: readonly DataTableColumn<T>[],
  rows: readonly T[],
  currency = DEFAULT_CURRENCY,
): CsvTable {
  const exported = columns.filter((column) => column.exported !== false);
  const header = exported.map((column) =>
    exportHeader(column.header, column.kind === "change" ? "money" : column.kind, currency),
  );
  const cells = rows.map((row) =>
    exported.map((column) => {
      const value = column.value(row);
      if (column.kind === "text") {
        return value === null || value === undefined ? "" : String(value);
      }
      return isFiniteNumber(value) ? value : null;
    }),
  );
  return { header, rows: cells };
}
