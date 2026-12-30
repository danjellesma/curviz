/**
 * The Resources tab's requests and rows (plan chunk 5.6), as pure functions.
 *
 * `resource_monthly` is monthly, so the selected range snaps outward to whole months
 * (`snapToMonths`) and every request uses the snapped dates. The table needs six answers:
 *
 * | spec | range | group by | why |
 * |---|---|---|---|
 * | `current` | snapped | `resource_id`, top 50 | the rows, their cost and how many resources matched |
 * | `previous` | the same number of months before | `resource_id` | change vs the previous range |
 * | `spark` | 12 months ending with the snapped end | `resource_id`, month | the sparklines |
 * | `service`, `account`, `region` | snapped | `resource_id` + that key | the columns the table shows |
 *
 * Only `current` is known up front; the other five are narrowed to the ids it returned
 * (`detailSpecs`), so they stay at 50 resources each however large the export is. A query
 * that cannot name resources is never sent: a global filter on a dimension `resource_monthly`
 * lacks (charge type, a tag) is dropped by `resourceFilters` and listed so the tab can say so.
 * The server's `values` search finds the ids a search box matches (`searchFilter`).
 */
import type { Meta, QueryFilter, QueryResult, QuerySpec } from "../data/source";
import { normalizeSpec } from "../data/pivot";
import {
  addDays,
  daysInMonth,
  formatIsoDate,
  parseIsoDate,
} from "../lib/dates";
import { relativeChange } from "../lib/change";
import { formatDelta } from "../lib/format";
import type { FilterClause, ViewState } from "../state/url";
import { resolveRange } from "../state/url";

/** Rows of the table, and the resources that get a sparkline. */
export const RESOURCE_ROWS = 50;

/** Months a sparkline covers. */
export const SPARK_MONTHS = 12;

/** Longest id shown before it is cut in the middle. */
export const ID_DISPLAY_CHARS = 40;

/** The most ids a search can narrow the table to (the server's `values` limit). */
export const SEARCH_LIMIT = 200;

export interface MonthRange {
  from: string;
  to: string;
}

function monthIndex(year: number, month: number): number {
  return year * 12 + (month - 1);
}

function isoFromMonthIndex(index: number, day: number | "last"): string {
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return formatIsoDate({ year, month, day: day === "last" ? daysInMonth(year, month) : day });
}

/**
 * `range` widened to whole months: the first day of the first month to the last day of the
 * last. `null` for an empty or unreadable range (an export with no dates).
 */
export function snapToMonths(range: MonthRange): MonthRange | null {
  const from = parseIsoDate(range.from);
  const to = parseIsoDate(range.to);
  if (!from || !to) return null;
  return {
    from: isoFromMonthIndex(monthIndex(from.year, from.month), 1),
    to: isoFromMonthIndex(monthIndex(to.year, to.month), "last"),
  };
}

/** Whole months in `range` (which must already be snapped). */
export function monthCount(range: MonthRange): number {
  const from = parseIsoDate(range.from);
  const to = parseIsoDate(range.to);
  if (!from || !to) return 0;
  return Math.max(0, monthIndex(to.year, to.month) - monthIndex(from.year, from.month) + 1);
}

/** The same number of months immediately before `range` (already snapped). */
export function previousMonths(range: MonthRange): MonthRange | null {
  const from = parseIsoDate(range.from);
  const count = monthCount(range);
  if (!from || count === 0) return null;
  const start = monthIndex(from.year, from.month) - count;
  return {
    from: isoFromMonthIndex(start, 1),
    to: formatIsoDate(addDays(from, -1)),
  };
}

/** The `SPARK_MONTHS` months ending with the last month of `range`. */
export function sparkWindow(range: MonthRange): MonthRange | null {
  const to = parseIsoDate(range.to);
  if (!to) return null;
  return {
    from: isoFromMonthIndex(monthIndex(to.year, to.month) - (SPARK_MONTHS - 1), 1),
    to: range.to,
  };
}

/** True when snapping moved either end of the selected range. */
export function isSnapped(selected: MonthRange, snapped: MonthRange): boolean {
  return selected.from !== snapped.from || selected.to !== snapped.to;
}

/**
 * The global filters `resource_monthly` can honour, and the keys of the ones it cannot.
 * `usage_type` only counts when this export has it.
 */
export function resourceFilters(
  filters: readonly FilterClause[],
  meta: Meta,
): { kept: QueryFilter[]; dropped: string[] } {
  const allowed = new Set(["service", "account", "region"]);
  if ((meta.has ?? []).includes("usage_type")) allowed.add("usage_type");
  const kept: QueryFilter[] = [];
  const dropped: string[] = [];
  for (const clause of filters) {
    if (allowed.has(clause.key)) {
      kept.push({ key: clause.key, op: clause.op, values: [...clause.values] });
    } else if (!dropped.includes(clause.key)) {
      dropped.push(clause.key);
    }
  }
  return { kept, dropped };
}

/** A filter that keeps only `ids`; `null` when there is nothing to narrow to. */
export function idFilter(ids: readonly string[]): QueryFilter | null {
  return ids.length === 0 ? null : { key: "resource_id", op: "in", values: [...ids] };
}

export interface ResourceContext {
  /** The selected range snapped to months, or `null` when the export has no dates. */
  range: MonthRange | null;
  /** The selected range as the header shows it. */
  selected: MonthRange;
  dropped: string[];
  /** The global filters resources can honour, for the follow-up requests too. */
  kept: QueryFilter[];
  current: QuerySpec;
}

/**
 * The top-resources request for the global view, narrowed to `searchIds` when a search is
 * active (`null` means no search). Ranking is over the selection, so the table lists the
 * costliest resources of the snapped range.
 */
export function buildCurrentSpec(
  state: ViewState,
  meta: Meta,
  searchIds: readonly string[] | null,
): ResourceContext {
  const selected = resolveRange(state.range, meta.date_max, meta.date_min);
  const range = snapToMonths(selected);
  const { kept, dropped } = resourceFilters(state.filters, meta);
  const narrowed = searchIds === null ? null : idFilter(searchIds);
  return {
    range,
    selected,
    dropped,
    kept,
    current: normalizeSpec({
      measure: state.measure,
      start: range?.from ?? null,
      end: range?.to ?? null,
      filters: narrowed ? [...kept, narrowed] : kept,
      group_by: ["resource_id"],
      top_n: RESOURCE_ROWS,
      rank_over: "selection",
      source: "resources",
    }),
  };
}

export interface DetailSpecs {
  previous: QuerySpec | null;
  spark: QuerySpec | null;
  service: QuerySpec;
  account: QuerySpec;
  region: QuerySpec;
}

/**
 * The five follow-up requests for the resources `current` returned. They carry the same
 * `kept` filters, so a filtered cost is never compared with an unfiltered earlier one.
 */
export function detailSpecs(
  measure: string,
  range: MonthRange | null,
  ids: readonly string[],
  kept: readonly QueryFilter[] = [],
): DetailSpecs {
  const narrowed = idFilter(ids);
  const filters = narrowed ? [...kept, narrowed] : [...kept];
  const base = (extra: Partial<QuerySpec>, window: MonthRange | null): QuerySpec =>
    normalizeSpec({
      measure,
      start: window?.from ?? null,
      end: window?.to ?? null,
      filters,
      source: "resources",
      ...extra,
    });
  const previous = range ? previousMonths(range) : null;
  const spark = range ? sparkWindow(range) : null;
  return {
    previous: previous ? base({ group_by: ["resource_id"] }, previous) : null,
    spark: spark ? base({ group_by: ["resource_id"], granularity: "month" }, spark) : null,
    service: base({ group_by: ["resource_id", "service"] }, range),
    account: base({ group_by: ["resource_id", "account"] }, range),
    region: base({ group_by: ["resource_id", "region"] }, range),
  };
}

export interface ResourceRow {
  id: string;
  service: string;
  account: string;
  region: string;
  cost: number;
  /** Cost in the previous range; `null` while it loads. */
  previous: number | null;
  /** `cost - previous`; `null` while the previous range loads. */
  change: number | null;
  /** `relativeChange`; `null` when the previous cost is 0 or unknown. */
  changePercent: number | null;
  /** Monthly costs, oldest first; empty when the sparkline has not loaded. */
  trend: number[];
  /** The first day of each month in `trend`; a month without a record has no entry. */
  trendMonths: string[];
}

/** Resource id -> cost, for a `group_by: ["resource_id"]` result. */
function costById(result: QueryResult | undefined): Map<string, number> {
  const map = new Map<string, number>();
  if (!result) return map;
  const col = result.columns.indexOf("resource_id");
  const cost = result.columns.indexOf("cost");
  for (const row of result.rows) {
    const id = String(row[col]);
    map.set(id, (map.get(id) ?? 0) + Number(row[cost]));
  }
  return map;
}

/** Resource id -> the value of the second group key with the most cost. */
function attributeById(result: QueryResult | undefined, key: string): Map<string, string> {
  const best = new Map<string, { value: string; cost: number }>();
  if (!result) return new Map();
  const idCol = result.columns.indexOf("resource_id");
  const keyCol = result.columns.indexOf(key);
  const costCol = result.columns.indexOf("cost");
  for (const row of result.rows) {
    const id = String(row[idCol]);
    const cost = Number(row[costCol]);
    const seen = best.get(id);
    if (!seen || cost > seen.cost) best.set(id, { value: String(row[keyCol]), cost });
  }
  return new Map([...best].map(([id, entry]) => [id, entry.value]));
}

interface Trend {
  months: string[];
  costs: number[];
}

/** Resource id -> months and their costs, oldest first, for the sparkline query. */
function trendById(result: QueryResult | undefined): Map<string, Trend> {
  const periods = new Map<string, Map<string, number>>();
  if (!result) return new Map();
  const periodCol = result.columns.indexOf("period");
  const idCol = result.columns.indexOf("resource_id");
  const costCol = result.columns.indexOf("cost");
  for (const row of result.rows) {
    const id = String(row[idCol]);
    const byPeriod = periods.get(id) ?? new Map<string, number>();
    byPeriod.set(String(row[periodCol]), Number(row[costCol]));
    periods.set(id, byPeriod);
  }
  const trends = new Map<string, Trend>();
  for (const [id, byPeriod] of periods) {
    const ordered = [...byPeriod].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    trends.set(id, {
      months: ordered.map(([month]) => month),
      costs: ordered.map(([, cost]) => cost),
    });
  }
  return trends;
}

export interface ResourceAnswers {
  current: QueryResult | undefined;
  previous?: QueryResult | undefined;
  spark?: QueryResult | undefined;
  service?: QueryResult | undefined;
  account?: QueryResult | undefined;
  region?: QueryResult | undefined;
}

/** The ids of the table, costliest first; the folded "Other" row is not a resource. */
export function resourceIds(current: QueryResult | undefined): string[] {
  if (!current) return [];
  const idCol = current.columns.indexOf("resource_id");
  const costCol = current.columns.indexOf("cost");
  return current.rows
    .filter((row) => !(row[idCol] === "Other" && current.folded > 0))
    .map((row) => ({ id: String(row[idCol]), cost: Number(row[costCol]) }))
    .sort((a, b) => b.cost - a.cost || (a.id < b.id ? -1 : 1))
    .map((row) => row.id);
}

/** How many resources matched the selection: the listed ones and those folded into "Other". */
export function matchedResources(current: QueryResult | undefined): number {
  return current ? resourceIds(current).length + current.folded : 0;
}

/** The table rows from the answers; the follow-up columns fill in as they arrive. */
export function buildResourceRows(answers: ResourceAnswers): ResourceRow[] {
  const ids = resourceIds(answers.current);
  const current = costById(answers.current);
  const previous = answers.previous ? costById(answers.previous) : null;
  const service = attributeById(answers.service, "service");
  const account = attributeById(answers.account, "account");
  const region = attributeById(answers.region, "region");
  const trends = trendById(answers.spark);
  return ids.map((id) => {
    const cost = current.get(id) ?? 0;
    const before = previous ? (previous.get(id) ?? 0) : null;
    const change = before === null ? null : cost - before;
    return {
      id,
      service: service.get(id) ?? "",
      account: account.get(id) ?? "",
      region: region.get(id) ?? "",
      cost,
      previous: before,
      change,
      changePercent: before === null || change === null ? null : relativeChange(change, before),
      trend: trends.get(id)?.costs ?? [],
      trendMonths: trends.get(id)?.months ?? [],
    };
  });
}

export interface MonthlyCost {
  /** First day of the month, ISO. */
  month: string;
  /** `null` when the export has no record of the resource in that month. */
  cost: number | null;
}

/** The row's trend with its month names, oldest first; a gap inside it is a `null` month. */
export function monthlyCosts(row: Pick<ResourceRow, "trend" | "trendMonths">): MonthlyCost[] {
  const first = parseIsoDate(row.trendMonths[0] ?? "");
  const last = parseIsoDate(row.trendMonths[row.trendMonths.length - 1] ?? "");
  if (!first || !last) return [];
  const costs = new Map(row.trendMonths.map((month, index) => [month, row.trend[index]]));
  const months: MonthlyCost[] = [];
  const end = monthIndex(last.year, last.month);
  for (let index = monthIndex(first.year, first.month); index <= end; index += 1) {
    const month = isoFromMonthIndex(index, 1);
    months.push({ month, cost: costs.get(month) ?? null });
  }
  return months;
}

/**
 * Where each cost's bar starts and how long it is, in percent of the bar column. All bars share
 * one scale that includes 0, so a credit runs left of the line the costs start from.
 */
export function costBars(costs: readonly (number | null)[]): { x: number; width: number }[] {
  const known = costs.filter((cost): cost is number => cost !== null);
  const low = Math.min(0, ...known);
  const span = Math.max(0, ...known) - low;
  return costs.map((cost) => {
    if (cost === null || span === 0) return { x: 0, width: 0 };
    return {
      x: round(((Math.min(0, cost) - low) / span) * 100),
      width: round((Math.abs(cost) / span) * 100),
    };
  });
}

/** The change against the previous months with its percent; "—" while that is unknown. */
export function changeText(
  row: Pick<ResourceRow, "change" | "changePercent">,
  currency: string,
): string {
  if (row.change === null) return "—";
  if (row.change === 0) return "No change";
  return formatDelta(row.change, row.changePercent, { currency });
}

/**
 * The `points` of an SVG polyline for `values`, scaled to `width` x `height` with `pad`
 * of room on every side. Each line uses its own range (a sparkline shows shape, not size);
 * a flat line sits in the middle. Fewer than two values draw nothing.
 */
export function sparklinePoints(
  values: readonly number[],
  width: number,
  height: number,
  pad = 2,
): string {
  if (values.length < 2) return "";
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = high - low;
  const usableWidth = width - pad * 2;
  const usableHeight = height - pad * 2;
  return values
    .map((value, index) => {
      const x = pad + (usableWidth * index) / (values.length - 1);
      const y = span === 0 ? height / 2 : pad + usableHeight * (1 - (value - low) / span);
      return `${round(x)},${round(y)}`;
    })
    .join(" ");
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
