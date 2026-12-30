/**
 * Pure helpers that turn a `QueryResult` into what charts and tables need (plan chunk 1.5).
 *
 * The server answers in a column-oriented "long" shape: one row per period and group, with
 * every value zero-filled. Charts want one array of values per series, tables want one row
 * per group, so the reshaping happens here, with no React and no `fetch`.
 */
import { exportHeader, type CsvTable } from "../lib/csv";
import { compareText } from "../lib/sort";
import type { CellValue, GroupKey, QueryFilter, QueryResult, QuerySpec } from "./source";

/** The bucket the server folds `top_n` overflow into. Always the last series and row. */
export const OTHER = "Other";

/** Series name for a query without a group by: its one series is the selection total. */
const TOTAL = "Total";

const PERIOD_COLUMN = "period";
const COST_COLUMN = "cost";

/** The non-dimension columns of a `QueryResult`, in the order the server appends them. */
const METRIC_COLUMNS = new Set([COST_COLUMN, "usage_amount", "line_items"]);

const DEFAULTS = {
  granularity: "none",
  rank_over: "dataset",
  source: "daily",
} as const;

/** Codepoint order: locale-independent, so equal values always sort the same way. */
/**
 * `spec` with every default left out and every filter canonical, so two specs that mean the
 * same view serialize to the same string (React Query cache keys depend on that).
 *
 * Field order is fixed by construction: the returned object is rebuilt in `QuerySpec`
 * declaration order, whatever order the input used.
 */
export function normalizeSpec(spec: QuerySpec): QuerySpec {
  const normalized: QuerySpec = {};

  const measure = spec.measure ?? null;
  if (measure) normalized.measure = measure;
  if (spec.start) normalized.start = spec.start;
  if (spec.end) normalized.end = spec.end;

  const filters = normalizeFilters(spec.filters ?? []);
  if (filters.length) normalized.filters = filters;

  if (spec.include_credits === false) normalized.include_credits = false;
  if (spec.include_marketplace === false) normalized.include_marketplace = false;

  const groupBy = (spec.group_by ?? []).filter((key) => key !== "");
  if (groupBy.length) normalized.group_by = groupBy;

  const granularity = spec.granularity ?? DEFAULTS.granularity;
  if (granularity !== DEFAULTS.granularity) normalized.granularity = granularity;

  if (spec.top_n !== null && spec.top_n !== undefined) normalized.top_n = spec.top_n;

  const rankOver = spec.rank_over ?? DEFAULTS.rank_over;
  if (rankOver !== DEFAULTS.rank_over) normalized.rank_over = rankOver;

  const rankFilters = normalizeFilters(spec.rank_filters ?? []);
  if (rankFilters.length) normalized.rank_filters = rankFilters;

  const source = spec.source ?? DEFAULTS.source;
  if (source !== DEFAULTS.source) normalized.source = source;

  return normalized;
}

/**
 * Filters merged, deduplicated, sorted and stripped of empty ones. The server merges the
 * values of filters with the same key and op too, so merging them here is lossless.
 */
function normalizeFilters(filters: QueryFilter[]): QueryFilter[] {
  const merged = new Map<string, { key: GroupKey; op: QueryFilter["op"]; values: Set<string> }>();
  for (const filter of filters) {
    if (!filter?.key || !filter.values?.length) continue;
    const id = `${filter.op}\u0000${filter.key}`;
    let entry = merged.get(id);
    if (!entry) {
      entry = { key: filter.key, op: filter.op, values: new Set() };
      merged.set(id, entry);
    }
    for (const value of filter.values) entry.values.add(value);
  }

  const normalized: QueryFilter[] = [];
  for (const entry of merged.values()) {
    if (!entry.values.size) continue;
    normalized.push({
      key: entry.key,
      op: entry.op,
      values: [...entry.values].sort(compareText),
    });
  }
  normalized.sort((a, b) => compareText(a.key, b.key) || compareText(a.op, b.op));
  return normalized;
}

/** Indexes of the group columns: everything that is not `period` or a metric. */
function groupColumnIndexes(result: QueryResult): number[] {
  const indexes: number[] = [];
  result.columns.forEach((column, index) => {
    if (column !== PERIOD_COLUMN && !METRIC_COLUMNS.has(column)) indexes.push(index);
  });
  return indexes;
}

function columnIndex(result: QueryResult, column: string): number {
  return result.columns.indexOf(column);
}

function toNumber(value: CellValue | undefined): number {
  return typeof value === "number" ? value : Number(value ?? 0);
}

/** Periods in the order the rows carry them (the server orders by period). */
function collectPeriods(result: QueryResult): string[] {
  const index = columnIndex(result, PERIOD_COLUMN);
  if (index < 0) return [];
  const periods: string[] = [];
  const seen = new Set<string>();
  for (const row of result.rows) {
    const period = String(row[index]);
    if (!seen.has(period)) {
      seen.add(period);
      periods.push(period);
    }
  }
  return periods;
}

/**
 * Names ordered by the dataset ranking -- color follows the entity, not its rank here --
 * with names the ranking does not know appended in first-seen order, and `Other` always
 * last.
 */
function rankNames(names: Iterable<string>, ranking: string[]): string[] {
  const seen = new Set(names);
  const ordered: string[] = [];
  for (const name of ranking) {
    if (name !== OTHER && seen.has(name)) {
      ordered.push(name);
      seen.delete(name);
    }
  }
  const hasOther = seen.delete(OTHER);
  for (const name of seen) ordered.push(name);
  if (hasOther) ordered.push(OTHER);
  return ordered;
}

export interface Series {
  name: string;
  /** One value per period, in `periods` order, zero where the group had no rows. */
  values: number[];
}

export interface SeriesResult {
  periods: string[];
  series: Series[];
}

/**
 * Rows as one value array per series, for a time series chart.
 *
 * Returns nothing when the result has no `period` column (granularity `none`) or no rows:
 * there is no time axis to draw. A query without a group by yields one series named
 * `Total`.
 */
export function toSeries(result: QueryResult): SeriesResult {
  const periods = collectPeriods(result);
  const costIndex = columnIndex(result, COST_COLUMN);
  if (!periods.length || costIndex < 0) return { periods: [], series: [] };

  const periodIndex = columnIndex(result, PERIOD_COLUMN);
  const groupIndex = groupColumnIndexes(result)[0];
  const periodSlots = new Map(periods.map((period, index) => [period, index]));

  const values = new Map<string, number[]>();
  for (const row of result.rows) {
    const name = groupIndex === undefined ? TOTAL : String(row[groupIndex]);
    let series = values.get(name);
    if (!series) {
      series = periods.map(() => 0);
      values.set(name, series);
    }
    const period = String(row[periodIndex]);
    series[periodSlots.get(period) ?? 0] += toNumber(row[costIndex]);
  }

  return {
    periods,
    series: rankNames(values.keys(), result.ranking).map((name) => ({
      name,
      values: values.get(name) ?? periods.map(() => 0),
    })),
  };
}

export interface PivotRow {
  /** The group values of this row, in `group_by` order; empty for an ungrouped query. */
  key: string[];
  /** Cost per period; zero for a period with no rows. Empty without a period column. */
  values: Record<string, number>;
  total: number;
}

export interface PivotRowsResult {
  rows: PivotRow[];
  periods: string[];
}

/**
 * Rows transposed for a table: one row per group, one column per period, plus the row
 * total. Rows follow the dataset ranking (`Other` last), so a table reads in the same
 * order as the chart beside it.
 */
export function toPivotRows(result: QueryResult): PivotRowsResult {
  const periods = collectPeriods(result);
  const periodIndex = columnIndex(result, PERIOD_COLUMN);
  const costIndex = columnIndex(result, COST_COLUMN);
  const groupIndexes = groupColumnIndexes(result);

  const rows = new Map<string, PivotRow>();
  for (const row of result.rows) {
    const key = groupIndexes.map((index) => String(row[index]));
    const id = JSON.stringify(key);
    let pivot = rows.get(id);
    if (!pivot) {
      const values: Record<string, number> = {};
      for (const period of periods) values[period] = 0;
      pivot = { key, values, total: 0 };
      rows.set(id, pivot);
    }
    const cost = costIndex < 0 ? 0 : toNumber(row[costIndex]);
    pivot.total += cost;
    if (periodIndex >= 0) {
      const period = String(row[periodIndex]);
      pivot.values[period] = (pivot.values[period] ?? 0) + cost;
    }
  }

  const order = rankNames(
    [...rows.values()].map((row) => row.key[0] ?? ""),
    result.ranking,
  );
  const rank = new Map(order.map((name, index) => [name, index]));
  const sorted = [...rows.values()].sort((a, b) => {
    const firstKey = rank.get(a.key[0] ?? "") ?? order.length;
    const secondKey = rank.get(b.key[0] ?? "") ?? order.length;
    if (firstKey !== secondKey) return firstKey - secondKey;
    for (let index = 1; index < Math.max(a.key.length, b.key.length); index += 1) {
      const compared = compareText(a.key[index] ?? "", b.key[index] ?? "");
      if (compared !== 0) return compared;
    }
    return 0;
  });

  return { rows: sorted, periods };
}

export interface BreakdownEntry {
  name: string;
  cost: number;
  /** Fraction of `QueryResult.total.cost`; 0 when the total is 0. */
  share: number;
}

/**
 * Cost per value of the first group key, in ranking order with `Other` last, and each
 * value's share of the selection. Empty when the query has no group by, or no answer yet.
 */
export function toBreakdown(result: QueryResult | undefined): BreakdownEntry[] {
  if (!result) return [];
  const groupIndex = groupColumnIndexes(result)[0];
  const costIndex = columnIndex(result, COST_COLUMN);
  if (groupIndex === undefined || costIndex < 0) return [];

  const costs = new Map<string, number>();
  for (const row of result.rows) {
    const name = String(row[groupIndex]);
    costs.set(name, (costs.get(name) ?? 0) + toNumber(row[costIndex]));
  }

  const total = result.total?.cost ?? 0;
  return rankNames(costs.keys(), result.ranking).map((name) => {
    const cost = costs.get(name) ?? 0;
    return { name, cost, share: total ? cost / total : 0 };
  });
}

export interface PivotCsvOptions {
  /** Currency code for the money header names; default USD. */
  currency?: string;
  /** Header of the first column; default "Period". */
  periodHeader?: string;
}

/** Series names can slug to the same column name; the second one gets `_2`, then `_3`. */
function uniqueHeaders(names: readonly string[]): string[] {
  const used = new Map<string, number>();
  return names.map((name) => {
    const seen = used.get(name) ?? 0;
    used.set(name, seen + 1);
    return seen === 0 ? name : `${name}_${seen + 1}`;
  });
}

/**
 * The chart data behind a time series as a CSV table (plan chunk 4.1, §4.6): one row per
 * period, one money column per series, raw values. This is the shape a spreadsheet wants
 * for a quick pivot, while the on-screen table keeps its series-as-rows orientation.
 *
 * Money headers carry the currency (`amazon_ec2_usd`), and nothing is rounded.
 */
export function pivotToCsvTable(
  pivot: { periods: readonly string[]; series: readonly Series[] },
  { currency = "USD", periodHeader = "Period" }: PivotCsvOptions = {},
): CsvTable {
  const { periods, series } = pivot;
  const header = [
    exportHeader(periodHeader, "text"),
    ...uniqueHeaders(series.map((entry) => exportHeader(entry.name, "money", currency))),
  ];
  const rows = periods.map((period, index) => [
    period,
    ...series.map((entry) => entry.values[index] ?? 0),
  ]);
  return { header, rows };
}

