/**
 * Pure helpers behind the Data tab (plan chunk 3.5, §4.1).
 *
 * Everything the tab shows that is more than markup lives here, so the component stays
 * thin: the export facts (files, date span, currency, cache), the measure list with the
 * current one marked, the dimension rows with their distinct counts, and the labels for
 * the requirements a hidden tab is missing. `meta` is the only input, so each function is
 * testable without React, a DOM or the server.
 */
import type { Meta } from "../data/source";
import { formatRangeLabel } from "../filters/dateRange";
import { formatCount } from "../lib/format";
import { measureLabel } from "../lib/measure";
import type { TabRequirement } from "./registry";

const DEFAULT_LOCALE = "en-US";

/** Where `Dataset.meta()["cache_status"]` says the summary came from. */
export type CacheStatus = "hit" | "built" | "miss";

export interface CacheFact {
  status: CacheStatus;
  /** The word shown next to "Cache": "Hit", "Built" or "Miss". */
  label: string;
  /** One sentence saying what that means, in the same words the tab uses elsewhere. */
  hint: string;
}

const CACHE_FACTS: Record<CacheStatus, { label: string; hint: string }> = {
  hit: {
    label: "Hit",
    hint: "This run reused a saved summary instead of reading the Parquet files.",
  },
  built: {
    label: "Built",
    hint: "This run read the Parquet files and saved a summary for next time.",
  },
  miss: {
    label: "Miss",
    hint: "This run read the Parquet files without a summary cache (disabled, or the cache directory is not writable).",
  },
};

/**
 * The cache status to show, or null when `meta` does not carry one (an older response, or
 * a fixture). `cached` alone cannot tell "built" from "miss", so the row is left out
 * rather than guessed.
 */
export function cacheFact(meta: Meta): CacheFact | null {
  const status = meta.cache_status;
  if (status !== "hit" && status !== "built" && status !== "miss") return null;
  return { status, ...CACHE_FACTS[status] };
}

export type ExportFactId = "source" | "files" | "dates" | "currency" | "cache";

export interface ExportFact {
  id: ExportFactId;
  label: string;
  value: string;
  hint?: string;
}

/**
 * The export's date span: `Jul 1 – Sep 30, 2026` when both ends share a year,
 * `Dec 1, 2025 – Feb 28, 2026` across years, one date for a one-day export, and an em
 * dash when the export holds no rows.
 */
export function formatDateSpan(
  dateMin: string | null | undefined,
  dateMax: string | null | undefined,
  locale = DEFAULT_LOCALE,
): string {
  if (!dateMin || !dateMax) return "—";
  return formatRangeLabel(dateMin, dateMax, locale);
}

/** The "Export" card's facts, in reading order: source (S3 only), files, date span, currency, cache. */
export function exportFacts(meta: Meta, locale = DEFAULT_LOCALE): ExportFact[] {
  const facts: ExportFact[] = [];
  if (meta.source) {
    facts.push({
      id: "source",
      label: "Source",
      value: meta.source,
      hint: "Read from S3. This page works from the summary on this computer.",
    });
  }
  facts.push(
    {
      id: "files",
      label: "Files read",
      value: `${formatCount(meta.files, locale)} ${meta.files === 1 ? "file" : "files"}`,
    },
    {
      id: "dates",
      label: "Date span",
      value: formatDateSpan(meta.date_min, meta.date_max, locale),
    },
    { id: "currency", label: "Currency", value: meta.currency },
  );
  const cache = cacheFact(meta);
  if (cache) {
    facts.push({ id: "cache", label: "Cache", value: cache.label, hint: cache.hint });
  }
  return facts;
}

export interface DimensionRow {
  key: string;
  label: string;
  /** Distinct values; null when `meta` lists the dimension without a count. */
  count: number | null;
}

const DIMENSION_LABELS: Record<string, string> = {
  service: "Service",
  account: "Account",
  region: "Region",
  charge_type: "Charge type",
  instance_type: "Instance type",
  purchase_option: "Purchase option",
};

/** The display label for a dimension key, falling back to the raw key. */
export function dimensionLabel(key: string): string {
  return DIMENSION_LABELS[key] ?? key;
}

/**
 * The dimensions this export can group by, with their distinct value counts.
 *
 * `meta.dimensions` is the source; a `Meta` without it lists none.
 */
export function dimensionRows(meta: Meta): DimensionRow[] {
  return (meta.dimensions ?? []).map((dimension) => ({
    key: dimension.key,
    label: dimension.label || dimensionLabel(dimension.key),
    count: Number.isFinite(dimension.count) ? dimension.count : null,
  }));
}

export interface MeasureRow {
  name: string;
  label: string;
  /** True for the measure the page is currently totalling with. */
  current: boolean;
}

/** One row per measure the export supports, with the current one marked. */
export function measureRows(
  measures: readonly string[],
  current: string | null | undefined,
): MeasureRow[] {
  return measures.map((name) => ({
    name,
    label: measureLabel(name),
    current: name === current,
  }));
}

const REQUIREMENT_LABELS: Record<string, string> = {
  tags: "tags",
  resources: "the resource table",
  usage_type: "usage type",
  commitments: "commitment columns",
  public_on_demand_cost: "public on-demand cost",
};

/** How a missing tab requirement reads inside a sentence. */
export function requirementLabel(requirement: TabRequirement): string {
  return REQUIREMENT_LABELS[requirement] ?? dimensionLabel(requirement).toLowerCase();
}
