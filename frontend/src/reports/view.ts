/**
 * Pure helpers for the Reports tab (plan chunk 7.2): how a report block maps onto the
 * ordinary tab `ViewState`, how titles and notes are rendered, how the scope line reads,
 * and the small immutable edits the editor makes.
 *
 * Nothing here touches React or the DOM. The viewer wraps each block in a nested
 * `ViewStateContext` built by `reportBlockState`, so the block's cards run the same
 * queries and planners their source tab runs, under the report's saved view and the
 * block's own settings — never the live global filters.
 */
import type { Meta } from "../data/source";
import { printSummary } from "../lib/print";
import {
  DEFAULT_CHART,
  DEFAULT_COMPUTE_GROUP,
  DEFAULT_GRANULARITY,
  type ViewState,
} from "../state/url";
import {
  applyReportView,
  normalizeSettings,
  type Block,
  type BlockKind,
  type Report,
  type TagsCoverageSettings,
} from "./model";

/** Default card titles when a block has no custom title. */
export const DEFAULT_BLOCK_TITLES: Record<BlockKind, string> = {
  kpis: "KPI tiles",
  monthly_trend: "Monthly trend",
  explorer_chart: "Cost over time",
  pivot_table: "Cost table",
  top_services: "Top services",
  top_accounts: "Top accounts",
  movers: "Biggest movers",
  treemap: "Cost breakdown",
  tags_coverage: "Tag coverage",
  commitments: "Commitments",
};

function pad(value: number, width: number): string {
  return String(value).padStart(width, "0");
}

/**
 * The report's generation timestamp in UTC, stable across time zones:
 * `2026-12-14 12:34 UTC`.
 */
export function formatGeneratedUtc(date: Date): string {
  if (Number.isNaN(date.getTime())) return "";
  return (
    `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1, 2)}-${pad(date.getUTCDate(), 2)} ` +
    `${pad(date.getUTCHours(), 2)}:${pad(date.getUTCMinutes(), 2)} UTC`
  );
}

/**
 * Plain-text notes as paragraphs. Blank lines separate paragraphs, CRLF is normalised,
 * empty paragraphs are dropped and leading/trailing whitespace is trimmed. Single line
 * breaks inside a paragraph are kept (the viewer styles notes with `white-space: pre-wrap`).
 */
export function notesParagraphs(notes: string): string[] {
  return notes
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n+/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== "");
}

/** The block's custom title when set, else the default for its kind. */
export function blockTitle(block: { kind: BlockKind; title?: string }): string {
  const custom = block.title?.trim();
  return custom ? custom : DEFAULT_BLOCK_TITLES[block.kind];
}

/**
 * The `ViewState` a block renders under: the report's saved global view plus the block's
 * tab-local settings mapped to the source tab's state. `tab` is `reports`, so the cards'
 * export paths name this tab and resolve the report's range.
 */
export function reportBlockState(report: Report, block: Block): ViewState {
  const base: ViewState = {
    tab: "reports",
    range: report.view.range,
    measure: report.view.measure,
    filters: report.view.filters,
    includeCredits: report.view.includeCredits,
    includeMarketplace: report.view.includeMarketplace,
    explorer: { groupBy: [], granularity: DEFAULT_GRANULARITY, chart: DEFAULT_CHART },
    breakdown: { levels: [], path: [] },
    compute: { groupBy: DEFAULT_COMPUTE_GROUP },
  };
  const state = applyReportView(base, report.view);

  switch (block.kind) {
    case "explorer_chart":
      return {
        ...state,
        explorer: {
          groupBy: [...block.settings.groupBy],
          granularity: block.settings.granularity,
          chart: block.settings.chart,
        },
      };
    case "pivot_table":
      // The pivot shares the Explorer's tab-local state: `buildExplorerPlan` reads
      // `state.explorer`, even though the pivot only uses its group key and granularity.
      return {
        ...state,
        explorer: {
          groupBy: [...block.settings.groupBy],
          granularity: block.settings.granularity,
          chart: DEFAULT_CHART,
        },
      };
    case "treemap":
      return {
        ...state,
        breakdown: { levels: [...block.settings.levels], path: [] },
      };
    default:
      return state;
  }
}

/** The scope line under the report title: measure, range, filters and toggles. */
export function reportScopeSummary(
  report: Pick<Report, "view">,
  meta: Pick<Meta, "date_min" | "date_max" | "account_names"> | null,
): string {
  return printSummary({ ...report.view, meta });
}

/**
 * The tag key a coverage block uses: its own stored key when the export has it, else the
 * export's first key, else `null` when the export has no tags.
 */
export function tagCoverageKey(
  meta: Pick<Meta, "tag_keys">,
  settings: TagsCoverageSettings,
): string | null {
  const keys = meta.tag_keys;
  if (settings.tagKey !== null && keys.includes(settings.tagKey)) return settings.tagKey;
  return keys[0] ?? null;
}

/** `block` with its settings patched and run through the model's per-kind normaliser. */
export function withBlockSettings(block: Block, patch: Record<string, unknown>): Block {
  return {
    ...block,
    settings: normalizeSettings(block.kind, { ...block.settings, ...patch }),
  } as Block;
}

/** `block` with its optional title set; an empty string clears it back to the default. */
export function withBlockTitle(block: Block, title: string): Block {
  const next = { ...block };
  if (title === "") delete next.title;
  else next.title = title;
  return next;
}
