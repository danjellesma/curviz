/**
 * The Explorer tab's control vocabulary (plan chunk 3.3): group-by choices, granularity
 * and chart options, and the range rules that turn "auto" into day or month.
 *
 * Pure, so the Vitest suite (node, no DOM) covers every decision the controls row and the
 * card subtitle make. The controls themselves only render these lists and dispatch.
 *
 * Two rules from §4.3 and the chunk decide the maths:
 *
 * - the granularity default is *computed*: month when the resolved range spans more than
 *   62 days, else day. Only an explicit choice is stored in the URL (`state/url.ts`), so
 *   `effectiveGranularity` is the single place "auto" becomes a real bucket;
 * - inside `dataZoom` is offered for long daily ranges only (over 120 days). A monthly or
 *   weekly chart has few enough buckets that zooming would be noise.
 *
 * "No grouping" is the empty string, the value a `<select>` can carry, while the plan and
 * the query layer see `null` for an absent group key.
 */
import type { Meta } from "../data/source";
import { filterDimensionOptions } from "../filters/filterLabels";
import type { ChartKind, GranularityChoice } from "../state/url";

/** The select value that means "no grouping"; `groupBy` is empty for it. */
export const NO_GROUP = "";

/** Days in a month used by the computed granularity: 62 is "more than two months". */
export const GRANULARITY_MONTH_DAYS = 62;

/** Daily ranges longer than this get inside `dataZoom` (§chunk 3.3). */
export const DATA_ZOOM_DAYS = 120;

/**
 * The group-by choices: "None (total)" first, then every present dimension and tag key.
 * `filterDimensionOptions` already merges `Meta.dimensions`
 * and the tag keys; keys are deduplicated again here so the select can never carry two
 * options with one value.
 */
export function groupOptions(meta: Meta): { key: string; label: string }[] {
  const options: { key: string; label: string }[] = [
    { key: NO_GROUP, label: "None (total)" },
  ];
  const seen = new Set<string>([NO_GROUP]);
  for (const option of filterDimensionOptions(meta)) {
    if (seen.has(option.key)) continue;
    seen.add(option.key);
    options.push({ key: option.key, label: option.label });
  }
  return options;
}

export interface GranularityOption {
  key: "day" | "week" | "month";
  label: string;
}

/** The granularity choices, in menu order. */
export const GRANULARITY_OPTIONS: readonly GranularityOption[] = [
  { key: "day", label: "Day" },
  { key: "week", label: "Week" },
  { key: "month", label: "Month" },
];

/** The menu label of a bucket, as the card subtitles name it. */
export function granularityLabel(granularity: GranularityOption["key"]): string {
  return GRANULARITY_OPTIONS.find((option) => option.key === granularity)?.label ?? granularity;
}

/** The chart forms §4.3 allows for a time series, in menu order. */
export const CHART_OPTIONS: readonly { key: ChartKind; label: string }[] = [
  { key: "bar", label: "Stacked bar" },
  { key: "line", label: "Line" },
  { key: "area", label: "Stacked area" },
];

const DAY_MS = 86_400_000;

/**
 * Inclusive day count of `from`..`to`, both `YYYY-MM-DD`. Plain UTC millisecond maths, so
 * month and leap-year lengths cost nothing and the answer is timezone-free. 0 for an
 * unparseable or inverted span (and for the empty span of an export without dates).
 */
export function daySpan(from: string, to: string): number {
  if (!from || !to) return 0;
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
  const span = Math.round((end - start) / DAY_MS);
  return span < 0 ? 0 : span + 1;
}

/** Day for ranges up to 62 days, month beyond that (the chunk's computed default). */
export function defaultGranularity(from: string, to: string): "day" | "month" {
  return daySpan(from, to) > GRANULARITY_MONTH_DAYS ? "month" : "day";
}

/** The bucket the chart actually uses: an explicit choice, or the computed default. */
export function effectiveGranularity(
  choice: GranularityChoice,
  from: string,
  to: string,
): "day" | "week" | "month" {
  if (choice === "auto") return defaultGranularity(from, to);
  return choice;
}

/** Inside zoom is for long daily series only; weekly and monthly buckets stay fixed. */
export function wantsDataZoom(
  granularity: "day" | "week" | "month",
  from: string,
  to: string,
): boolean {
  return granularity === "day" && daySpan(from, to) > DATA_ZOOM_DAYS;
}

/** The card subtitle's grouping phrase: `by service`, or `no grouping (total)`. */
export function groupLabel(key: string | null): string {
  return key === null ? "no grouping (total)" : `by ${key}`;
}

/**
 * The table's first column header for a group key: "Group" without a grouping (the far
 * right column is the total), the tag key's own `tag: <key>` form, else the key with
 * underscores as spaces and a capital first letter (`service` → "Service",
 * `usage_type` → "Usage type").
 */
export function groupColumnLabel(key: string | null): string {
  if (key === null || key === NO_GROUP) return "Group";
  if (key.startsWith("tag:")) return `tag: ${key.slice(4)}`;
  const text = key.replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
