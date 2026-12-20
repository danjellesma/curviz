/**
 * The view-state codec: `ViewState` <-> query string (plan chunk 2.1, §3.3).
 *
 * All view state lives in the query string so a view can be reloaded and bookmarked
 * within a run, and restored again by a saved report. Everything here is pure: a
 * string goes in, a string or a state comes out. Nothing reads or writes `location`
 * or `history`, and the access token never passes through this module: it stays in
 * `location.hash`, where the codec does not look.
 *
 * Parameter names. §3.3 fixes `tab`, `from`, `to`, `m`, `f`, `g`, `gran`, `chart`,
 * `cr` and `mp`, and chunk 2.1 names `p` for the breakdown drill path. The rest are
 * short names chosen here:
 *
 * | name  | value |
 * |-------|-------|
 * | `tab` | a `TabId`; omitted for `overview` |
 * | `range`| a `RangePreset`; omitted for `last_3m` |
 * | `from` | first day (`YYYY-MM-DD`) of a custom range, replaces `range` |
 * | `to`   | last day (`YYYY-MM-DD`) of a custom range, replaces `range` |
 * | `m`    | a measure from `Meta.measures`; omitted for `net_amortized` |
 * | `f`    | one filter clause `<key>~<in|not_in>~<v1>,<v2>`; repeatable |
 * | `cr`   | `0` = credits excluded; omitted (`1`) when included |
 * | `mp`   | `0` = marketplace spend excluded; omitted (`1`) when included |
 * | `g`    | one explorer group key; repeatable, at most two, order kept; omitted for `service`, written as `none` for the ungrouped total |
 * | `gran` | explorer granularity, `day`, `week` or `month`; omitted for `auto` (chunk 3.3 computes day or month from the range) |
 * | `chart`| explorer chart, `bar`, `line` or `area`; omitted for `bar` |
 * | `cg`   | Compute tab group by, `instance_type` or `purchase_option`; omitted for `instance_type` |
 * | `bl`   | one breakdown level dimension; repeatable, at most three, order kept; omitted for the defaults (chunk 5.1) |
 * | `p`    | one breakdown drill level; repeatable, order kept |
 *
 * Encoding is canonical, so equal views give equal strings:
 *
 * - Parameters are written in the order of the table, with `f`, `g`, `bl` and `p` repeated.
 * - Filters are sorted by key then op, their values deduplicated and sorted. Group
 *   keys and drill levels keep their order, because that order changes the view.
 * - Values are percent-encoded with a custom rule (see `encodePart`), so a value can
 *   contain `,` or `~` without splitting its clause. Spaces are `%20`, never `+`.
 * - Defaults are omitted, except for a custom range, which replaces the preset.
 *   `encodeState` gets no `Meta`, so its defaults are the module constants below;
 *   `decodeState` takes the defaults that depend on the data from `Meta` (the
 *   preferred measure, `all` for an export shorter than three months, and the
 *   explorer group key: `service` when the export has that dimension, else none).
 *
 * Decoding never throws. Unknown or malformed parameters fall back to their defaults
 * silently, as §3.3 asks: a hand-edited or stale URL still opens a usable view.
 */
import type { FilterOp, GroupKey, Meta } from "../data/source";
import {
  addMonths,
  compareIsoDates,
  daysInMonth,
  formatIsoDate,
  parseIsoDate,
  type IsoDate,
} from "../lib/dates";
import { compareText } from "../lib/sort";

/**
 * Every tab the plan defines (§3.1), not only the ones built so far, so a URL never
 * loses its tab while the shell is being filled in. An unknown id reads as `overview`.
 */
export type TabId =
  | "overview"
  | "explorer"
  | "breakdown"
  | "trends"
  | "tags"
  | "resources"
  | "compute"
  | "discounts"
  | "commitments"
  | "reports"
  | "data";

/** The tab ids in tab-bar order (§3.1). */
export const TAB_IDS: readonly TabId[] = [
  "overview",
  "explorer",
  "breakdown",
  "trends",
  "tags",
  "resources",
  "compute",
  "discounts",
  "commitments",
  "reports",
  "data",
];

export type RangePreset =
  | "mtd"
  | "last_month"
  | "last_3m"
  | "last_6m"
  | "last_12m"
  | "ytd"
  | "all";

/** The presets in menu order (§chunk 2.4). */
export const RANGE_PRESETS: readonly RangePreset[] = [
  "mtd",
  "last_month",
  "last_3m",
  "last_6m",
  "last_12m",
  "ytd",
  "all",
];

/** A preset, or an explicit inclusive `YYYY-MM-DD` span. */
export type ViewRange = { preset: RangePreset } | { from: string; to: string };

export type ChartKind = "bar" | "line" | "area";

/** The explorer's chart kinds in menu order. */
export const CHART_KINDS: readonly ChartKind[] = ["bar", "line", "area"];

/**
 * The explorer's granularity as the URL stores it. `auto` means "computed from the
 * resolved range by chunk 3.3" (month when the range spans more than 62 days, else
 * day), so the URL only carries a granularity the user actually chose.
 */
export type GranularityChoice = "auto" | "day" | "week" | "month";

/** One filter clause; the same shape `QuerySpec.filters` takes. */
export interface FilterClause {
  key: GroupKey;
  op: FilterOp;
  values: string[];
}

export interface ExplorerState {
  groupBy: GroupKey[];
  granularity: GranularityChoice;
  chart: ChartKind;
}

/**
 * The breakdown tab's state: the level dimensions the two selects (and the third one that
 * appears after a drill) picked, and the drill path, the group values drilled through,
 * outermost first. `levels` is empty for the defaults, which depend on the export
 * (`breakdown/plan.ts` resolves them against `Meta`).
 */
export interface BreakdownState {
  levels: string[];
  path: string[];
}

/** The Compute tab's allowed group-by keys. */
export type ComputeGroupKey = "instance_type" | "purchase_option";

/** The Compute tab's group-by choices in menu order. */
export const COMPUTE_GROUP_KEYS: readonly ComputeGroupKey[] = [
  "instance_type",
  "purchase_option",
];

export interface ComputeState {
  groupBy: ComputeGroupKey;
}

export interface ViewState {
  tab: TabId;
  range: ViewRange;
  measure: string;
  filters: FilterClause[];
  includeCredits: boolean;
  includeMarketplace: boolean;
  explorer: ExplorerState;
  breakdown: BreakdownState;
  compute: ComputeState;
}

export const DEFAULT_TAB: TabId = "overview";

/**
 * The preset `encodeState` treats as omitted. `decodeState` may pick `all` instead for
 * a short export (see `defaultPreset`); a state that uses `all` therefore always writes
 * `range=all`, which decodes back to itself.
 */
export const DEFAULT_PRESET: RangePreset = "last_3m";

/** `encodeState`'s default measure: the server's own `DEFAULT_MEASURE`. */
export const DEFAULT_MEASURE = "net_amortized";

/**
 * `encodeState`'s default granularity. Chunk 3.3 computes day (short ranges) or month
 * (over 62 days) from the resolved range, so "no explicit choice" is the resting state
 * and only a user-chosen day/week/month is written to the URL.
 */
export const DEFAULT_GRANULARITY: GranularityChoice = "auto";

export const DEFAULT_CHART: ChartKind = "bar";

/** The explorer's default group key: omitted from the URL when it is the only one. */
export const DEFAULT_GROUP_KEY = "service";

/** The `g` value that writes "None (total)" explicitly. */
export const NO_GROUP_KEY = "none";

export const DEFAULT_COMPUTE_GROUP: ComputeGroupKey = "instance_type";

/** Measures best first: the ones that answer "what did it really cost" lead. */
const MEASURE_PREFERENCE = ["net_amortized", "amortized", "net", "unblended"];

const TAB_SET = new Set<string>(TAB_IDS);
const PRESET_SET = new Set<string>(RANGE_PRESETS);
/** The granularities a URL may name; `auto` and junk both read as the default. */
const GRANULARITY_SET = new Set<string>(["day", "week", "month"]);
const CHART_SET = new Set<string>(CHART_KINDS);
const COMPUTE_GROUP_SET = new Set<string>(COMPUTE_GROUP_KEYS);

/** Codepoint order: locale-independent, so equal values always sort the same way. */
/** Calendar months touched by `start`..`end`, inclusive; `null` when unparseable. */
function countMonths(start: IsoDate | null, end: IsoDate | null): number | null {
  if (!start || !end) return null;
  return (end.year * 12 + end.month) - (start.year * 12 + start.month) + 1;
}

// ---------------------------------------------------------------------------
// Defaults read from `Meta`.
// ---------------------------------------------------------------------------

/**
 * The measure a fresh view starts on: the first of `net_amortized`, `amortized`,
 * `net`, `unblended` the export supports, else whatever it offers first.
 */
export function defaultMeasure(meta: Meta): string {
  const measures = meta.measures ?? [];
  for (const measure of MEASURE_PREFERENCE) {
    if (measures.includes(measure)) return measure;
  }
  return measures[0] ?? DEFAULT_MEASURE;
}

/**
 * The preset a fresh view starts on: `last_3m`, or `all` when the export covers fewer
 * than three calendar months (or has no dates at all) — three months of nothing is a
 * worse opening view than everything there is.
 */
export function defaultPreset(meta: Meta): RangePreset {
  const start = parseIsoDate(meta.date_min);
  const end = parseIsoDate(meta.date_max);
  const months = countMonths(start, end);
  if (months === null) return "all";
  return months < 3 ? "all" : DEFAULT_PRESET;
}

/**
 * The explorer group key a fresh view starts on: `service` when the export can group
 * by it, else no grouping (`[]`). Encoded states omit `service` and write `g=none` for
 * the ungrouped total.
 */
export function defaultGroupBy(meta: Meta): string[] {
  const dimensions = meta.dimensions ?? [];
  return dimensions.some((dimension) => dimension.key === DEFAULT_GROUP_KEY)
    ? [DEFAULT_GROUP_KEY]
    : [];
}

/** The state a request without any parameters opens on. */
export function defaultState(meta: Meta): ViewState {
  return {
    tab: DEFAULT_TAB,
    range: { preset: defaultPreset(meta) },
    measure: defaultMeasure(meta),
    filters: [],
    includeCredits: true,
    includeMarketplace: true,
    explorer: {
      groupBy: defaultGroupBy(meta),
      granularity: DEFAULT_GRANULARITY,
      chart: DEFAULT_CHART,
    },
    breakdown: { levels: [], path: [] },
    compute: { groupBy: DEFAULT_COMPUTE_GROUP },
  };
}

// ---------------------------------------------------------------------------
// Encoding.
// ---------------------------------------------------------------------------

/**
 * Percent-encode one value. `encodeURIComponent` already escapes `,`, `&`, `=`, `#`,
 * `%` and `+`, but leaves `~` and `'` alone; `~` separates a filter clause, so it is
 * escaped by hand. Spaces become `%20` (never `+`), which keeps `decodeURIComponent`
 * the only decoder needed.
 */
function encodePart(value: string): string {
  return encodeURIComponent(value).replace(/~/g, "%7E");
}

/** Filters in canonical form: values deduplicated and sorted, clauses sorted. */
function canonicalFilters(filters: FilterClause[]): FilterClause[] {
  const canonical = filters.map((filter) => ({
    key: filter.key,
    op: filter.op,
    values: [...new Set(filter.values)].sort(compareText),
  }));
  canonical.sort((a, b) => compareText(a.key, b.key) || compareText(a.op, b.op));
  return canonical;
}

function isPresetRange(range: ViewRange): range is { preset: RangePreset } {
  return "preset" in range;
}

/**
 * `state` as a query string without its `?`, or `""` when every field is at its
 * default. Parameter order, filter canonicalization and default omission are fixed,
 * so two states that mean the same view produce the same string.
 */
export function encodeState(state: ViewState): string {
  const params: string[] = [];
  const set = (name: string, value: string): void => {
    params.push(`${name}=${encodePart(value)}`);
  };

  if (state.tab !== DEFAULT_TAB) set("tab", state.tab);

  if (isPresetRange(state.range)) {
    if (state.range.preset !== DEFAULT_PRESET) set("range", state.range.preset);
  } else {
    // A custom span replaces the preset; `range` is not written beside it.
    set("from", state.range.from);
    set("to", state.range.to);
  }

  if (state.measure !== DEFAULT_MEASURE) set("m", state.measure);

  for (const filter of canonicalFilters(state.filters)) {
    const values = filter.values.map(encodePart).join(",");
    params.push(`f=${encodePart(filter.key)}~${filter.op}~${values}`);
  }

  if (!state.includeCredits) set("cr", "0");
  if (!state.includeMarketplace) set("mp", "0");

  const groupBy = state.explorer.groupBy;
  if (groupBy.length === 0) {
    set("g", NO_GROUP_KEY);
  } else if (!(groupBy.length === 1 && groupBy[0] === DEFAULT_GROUP_KEY)) {
    for (const key of groupBy) set("g", key);
  }

  if (state.explorer.granularity !== DEFAULT_GRANULARITY) {
    set("gran", state.explorer.granularity);
  }
  if (state.explorer.chart !== DEFAULT_CHART) set("chart", state.explorer.chart);

  if (state.compute.groupBy !== DEFAULT_COMPUTE_GROUP) {
    set("cg", state.compute.groupBy);
  }

  for (const key of state.breakdown.levels) set("bl", key);
  for (const step of state.breakdown.path) set("p", step);

  return params.join("&");
}

// ---------------------------------------------------------------------------
// Decoding.
// ---------------------------------------------------------------------------

interface RawParams {
  /** First value of each name; our single-valued parameters only ever have one. */
  single: Map<string, string>;
  /** Every value of a repeated parameter, in URL order. */
  multiple: Map<string, string[]>;
}

/**
 * Split a query string into raw, still-encoded name/value pairs.
 *
 * `URLSearchParams` is not used: it decodes `%2C` before we get to split a filter's
 * value list on `,`, which would blur a value's own comma with the separator. Names
 * are ASCII literals and are not decoded; values are decoded where they are needed.
 */
function readParams(search: string): RawParams {
  const text = search.startsWith("?") ? search.slice(1) : search;
  const single = new Map<string, string>();
  const multiple = new Map<string, string[]>();
  for (const part of text.split("&")) {
    if (!part) continue;
    const equals = part.indexOf("=");
    const name = equals < 0 ? part : part.slice(0, equals);
    const raw = equals < 0 ? "" : part.slice(equals + 1);
    if (!single.has(name)) single.set(name, raw);
    const list = multiple.get(name);
    if (list) list.push(raw);
    else multiple.set(name, [raw]);
  }
  return { single, multiple };
}

/** Decode one value; a malformed percent sequence is kept as it was typed. */
function decodePart(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** Filter clauses from the raw `f` values; malformed clauses are dropped. */
function readFilters(raw: string[] = []): FilterClause[] {
  const clauses: FilterClause[] = [];
  for (const item of raw) {
    const first = item.indexOf("~");
    if (first < 0) continue;
    const second = item.indexOf("~", first + 1);
    if (second < 0) continue;

    const key = decodePart(item.slice(0, first));
    const op = item.slice(first + 1, second);
    if (!key || (op !== "in" && op !== "not_in")) continue;

    const values = item
      .slice(second + 1)
      .split(",")
      .map(decodePart)
      .filter((value) => value !== "");
    if (!values.length) continue;

    clauses.push({ key, op, values });
  }
  return canonicalFilters(clauses);
}

/**
 * Explorer group keys from `g`: omitted (or only empty values) means the `Meta`
 * default, `none` means the ungrouped total. Empty values and duplicates are dropped,
 * at most two keys are kept.
 */
function readGroupBy(raw: string[] | undefined, meta: Meta): string[] {
  const values = (raw ?? []).map(decodePart).filter((value) => value !== "");
  if (!values.length) return defaultGroupBy(meta);

  const keys: string[] = [];
  for (const key of values) {
    if (key === NO_GROUP_KEY) continue;
    if (!keys.includes(key)) keys.push(key);
    if (keys.length >= 2) break;
  }
  return keys;
}

/** Decoded, non-empty, deduplicated keys from a repeated parameter, at most `limit`. */
function readKeys(raw: string[] = [], limit = Number.POSITIVE_INFINITY): string[] {
  const keys: string[] = [];
  for (const item of raw) {
    const key = decodePart(item);
    if (key && !keys.includes(key)) keys.push(key);
    if (keys.length >= limit) break;
  }
  return keys;
}

function readTab(raw: string | undefined): TabId {
  const text = decodePart(raw ?? "");
  return TAB_SET.has(text) ? (text as TabId) : DEFAULT_TAB;
}

function readRange(single: Map<string, string>, meta: Meta): ViewRange {
  const from = parseIsoDate(decodePart(single.get("from") ?? ""));
  const to = parseIsoDate(decodePart(single.get("to") ?? ""));
  if (from && to && compareIsoDates(from, to) <= 0) {
    return { from: formatIsoDate(from), to: formatIsoDate(to) };
  }

  const preset = decodePart(single.get("range") ?? "");
  if (PRESET_SET.has(preset)) return { preset: preset as RangePreset };
  return { preset: defaultPreset(meta) };
}

function readMeasure(raw: string | undefined, meta: Meta): string {
  const text = decodePart(raw ?? "");
  const measures = meta.measures ?? [];
  if (text && (!measures.length || measures.includes(text))) return text;
  return defaultMeasure(meta);
}

/**
 * Parse `search` into a `ViewState`. `search` may carry its leading `?`.
 *
 * Unknown tabs read as `overview`, unknown presets, measures, granularities and chart
 * kinds as their defaults, and a malformed or inverted custom range as the default
 * preset. A filter clause that is not exactly `<key>~<in|not_in>~<values>` is dropped;
 * filter keys are not checked against `Meta` (a tag key is not in `dimensions`, and
 * 2.2's query layer is where an unsupported key is resolved).
 */
export function decodeState(search: string, meta: Meta): ViewState {
  const { single, multiple } = readParams(search);

  return {
    tab: readTab(single.get("tab")),
    range: readRange(single, meta),
    measure: readMeasure(single.get("m"), meta),
    filters: readFilters(multiple.get("f")),
    includeCredits: decodePart(single.get("cr") ?? "") !== "0",
    includeMarketplace: decodePart(single.get("mp") ?? "") !== "0",
    explorer: {
      groupBy: readGroupBy(multiple.get("g"), meta),
      granularity: readGranularity(single.get("gran")),
      chart: readChart(single.get("chart")),
    },
    breakdown: { levels: readKeys(multiple.get("bl"), 3), path: readKeys(multiple.get("p")) },
    compute: { groupBy: readComputeGroup(single.get("cg")) },
  };
}

function readComputeGroup(raw: string | undefined): ComputeGroupKey {
  const text = decodePart(raw ?? "");
  return COMPUTE_GROUP_SET.has(text) ? (text as ComputeGroupKey) : DEFAULT_COMPUTE_GROUP;
}

function readGranularity(raw: string | undefined): GranularityChoice {
  const text = decodePart(raw ?? "");
  return GRANULARITY_SET.has(text) ? (text as GranularityChoice) : DEFAULT_GRANULARITY;
}

function readChart(raw: string | undefined): ChartKind {
  const text = decodePart(raw ?? "");
  return CHART_SET.has(text) ? (text as ChartKind) : DEFAULT_CHART;
}

// ---------------------------------------------------------------------------
// Ranges.
// ---------------------------------------------------------------------------

/**
 * The inclusive day span a range stands for, as `{ from, to }` in `YYYY-MM-DD`.
 *
 * Presets are relative to the data, never to today (§2.1): an export is historical,
 * so "last 3 months" means the three calendar months ending with `dateMax`'s month,
 * and "year to date" ends on `dateMax`. A range can therefore reach past `dateMax`
 * into the trailing month or beyond `dateMin`; the server clamps it to the data
 * (chunk 1.3), and charts want the calendar boundary for their labels.
 *
 * An export with no parseable date has no range: both ends come back `""`.
 */
export function resolveRange(
  range: ViewRange,
  dateMax?: string | null,
  dateMin?: string | null,
): { from: string; to: string } {
  const start = parseIsoDate(dateMin);
  // An export with only one date still has a day to anchor on.
  const end = parseIsoDate(dateMax) ?? start;

  if (isCustomRange(range)) {
    const from = parseIsoDate(range.from);
    const to = parseIsoDate(range.to);
    if (from && to && compareIsoDates(from, to) <= 0) {
      return { from: formatIsoDate(from), to: formatIsoDate(to) };
    }
    return resolvePreset("all", { start, end });
  }

  return resolvePreset(range.preset, { start, end });
}

function isCustomRange(range: ViewRange): range is { from: string; to: string } {
  return !isPresetRange(range);
}

function resolvePreset(
  preset: RangePreset,
  dates: { start: IsoDate | null; end: IsoDate | null },
): { from: string; to: string } {
  const end = dates.end;
  const start = dates.start;
  if (!end) return { from: "", to: "" };

  switch (preset) {
    case "mtd":
      return { from: formatIsoDate({ ...end, day: 1 }), to: formatIsoDate(end) };

    case "last_month": {
      const month = addMonths({ ...end, day: 1 }, -1);
      const last = daysInMonth(month.year, month.month);
      return { from: formatIsoDate({ ...month, day: 1 }), to: formatIsoDate({ ...month, day: last }) };
    }

    case "last_3m":
      return trailingMonths(end, 3);

    case "last_6m":
      return trailingMonths(end, 6);

    case "last_12m":
      return trailingMonths(end, 12);

    case "ytd":
      return { from: formatIsoDate({ year: end.year, month: 1, day: 1 }), to: formatIsoDate(end) };

    case "all":
      return { from: formatIsoDate(start ?? end), to: formatIsoDate(end) };
  }
}

/** The `count` calendar months ending with `end`'s month, first day to last day. */
function trailingMonths(end: IsoDate, count: number): { from: string; to: string } {
  const first = addMonths({ ...end, day: 1 }, -(count - 1));
  return {
    from: formatIsoDate({ ...first, day: 1 }),
    to: formatIsoDate({ year: end.year, month: end.month, day: daysInMonth(end.year, end.month) }),
  };
}
