/**
 * The report model (plan chunk 7.1): what a saved report is, how it is stored in
 * `localStorage`, how a definition is imported and exported as JSON, and the built-in
 * templates. Pure: nothing here touches React, `window` or the network. Storage helpers
 * take a `StorageLike`, so Vitest (node, no DOM) covers them with a `Map`.
 *
 * A report is a *definition*, never data. It holds a view (the global part of
 * `ViewState`), an ordered list of blocks, and notes. The viewer (7.2) runs the same
 * queries the tabs run, so a block can never disagree with its tab.
 *
 * What "global part" means. A report's `view` is the part of `ViewState` that scopes every
 * query on every tab: the date `range`, the `measure`, the `filters`, and the two toggles
 * `includeCredits` and `includeMarketplace`. It leaves out `tab` (a report is not on a
 * tab) and the tab-local state, `explorer` and `breakdown`: those belong to one tab, and a
 * report block carries its own copy in `Block.settings`, so two blocks of the same kind can
 * differ. `viewFromState` takes the global part out of a `ViewState` ("Use current
 * filters") and `applyReportView` lays it over one, which is how 7.2 renders a block with
 * the ordinary tab components and `buildSpec`. `reportViewSearch` writes it with the URL
 * codec (`state/url.ts`) so a report can be opened as a normal view.
 *
 * Parsing is defensive and never throws. Stored or imported text that is not JSON, has
 * another schema version, is too large, or has the wrong shape is rejected with a message;
 * inside an accepted document, a report or block that is malformed (unknown block kind,
 * missing id) is dropped and counted; blocks of kinds that later builds removed are
 * ignored silently, without a warning. Settings are checked per kind and anything invalid
 * falls back to that kind's defaults, so a stale definition still opens.
 */
import type { FilterOp } from "../data/source";
import { COMPARISON_OPTIONS, type ComparisonKind } from "../trends/movers";
import {
  CHART_KINDS,
  DEFAULT_CHART,
  DEFAULT_COMPUTE_GROUP,
  DEFAULT_GRANULARITY,
  DEFAULT_MEASURE,
  DEFAULT_PRESET,
  RANGE_PRESETS,
  encodeState,
  type ChartKind,
  type FilterClause,
  type GranularityChoice,
  type RangePreset,
  type ViewRange,
  type ViewState,
} from "../state/url";

// ---------------------------------------------------------------------------
// Types.
// ---------------------------------------------------------------------------

/** The `localStorage` key; the `-v1` is the storage generation, not the schema version. */
export const REPORTS_STORAGE_KEY = "curviz-reports-v1";

/** Where reports were saved before the rename to curviz; read once when the new key is empty. */
export const LEGACY_REPORTS_STORAGE_KEY = "curview-reports-v1";

/** Version written into stored and exported documents; any other version is rejected. */
export const REPORT_SCHEMA_VERSION = 1;

/** Marks an exported file as a curviz report definition. */
export const REPORT_FILE_FORMAT = "curviz-report";

/** The format of files exported before the rename to curviz; still accepted on import. */
export const LEGACY_REPORT_FILE_FORMAT = "curview-report";

/** Limits that keep a hostile or broken file from exhausting memory or the page. */
export const LIMITS = {
  /** Bytes (UTF-16 code units) of JSON text accepted by an import or a storage read. */
  maxJsonLength: 512 * 1024,
  maxReports: 200,
  maxBlocks: 60,
  maxNameLength: 120,
  maxTitleLength: 120,
  maxNotesLength: 20_000,
  maxFilters: 40,
  maxFilterValues: 500,
  maxStringLength: 500,
  maxId: 80,
} as const;

/** The global part of `ViewState`: what scopes every block of a report. */
export type ReportView = Pick<
  ViewState,
  "range" | "measure" | "filters" | "includeCredits" | "includeMarketplace"
>;

/** The fixed list of block kinds, in the order the editor offers them. */
export const BLOCK_KINDS = [
  "kpis",
  "monthly_trend",
  "explorer_chart",
  "pivot_table",
  "top_services",
  "top_accounts",
  "movers",
  "treemap",
  "tags_coverage",
  "commitments",
] as const;

export type BlockKind = (typeof BLOCK_KINDS)[number];

/** Human labels for the editor's "add block" menu. */
export const BLOCK_LABELS: Record<BlockKind, string> = {
  kpis: "KPI tiles",
  monthly_trend: "Monthly trend",
  explorer_chart: "Explorer chart",
  pivot_table: "Pivot table",
  top_services: "Top services",
  top_accounts: "Top accounts",
  movers: "Movers",
  treemap: "Breakdown treemap",
  tags_coverage: "Tag coverage",
  commitments: "Commitments",
};

/** Explorer chart block: the Explorer tab's group-by, granularity and chart kind. */
export interface ExplorerChartSettings {
  groupBy: string[];
  granularity: GranularityChoice;
  chart: ChartKind;
}

/** Pivot table block: the Explorer's pivot, which shares its group-by and granularity. */
export interface PivotTableSettings {
  groupBy: string[];
  granularity: GranularityChoice;
}

/** Movers block: the Trends tab's dimension and comparison period. */
export interface MoversSettings {
  dimension: string;
  comparison: ComparisonKind;
}

/** Treemap block: the Breakdown tab's level dimensions, outermost first (empty = defaults). */
export interface TreemapSettings {
  levels: string[];
}

/** Tag coverage block: the Tags tab's tag key (`null` = the export's first key). */
export interface TagsCoverageSettings {
  tagKey: string | null;
}

/** Blocks whose source has no controls of its own. */
export type NoSettings = Record<string, never>;

/** Settings by kind. Kinds whose source tab has no controls take none. */
export interface BlockSettingsMap {
  kpis: NoSettings;
  monthly_trend: NoSettings;
  explorer_chart: ExplorerChartSettings;
  pivot_table: PivotTableSettings;
  top_services: NoSettings;
  top_accounts: NoSettings;
  movers: MoversSettings;
  treemap: TreemapSettings;
  tags_coverage: TagsCoverageSettings;
  commitments: NoSettings;
}

export type BlockOf<K extends BlockKind> = {
  id: string;
  kind: K;
  title?: string;
  settings: BlockSettingsMap[K];
};

/** A block, discriminated on `kind` so `settings` narrows with it. */
export type Block = { [K in BlockKind]: BlockOf<K> }[BlockKind];

export interface Report {
  id: string;
  name: string;
  /** ISO 8601 UTC timestamps. */
  created: string;
  updated: string;
  view: ReportView;
  blocks: Block[];
  /** Plain text; the viewer renders it as paragraphs, never as HTML. */
  notes: string;
}

/** The part of the Web Storage API the helpers use. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

// ---------------------------------------------------------------------------
// Settings: defaults and validation.
// ---------------------------------------------------------------------------

const GRANULARITIES: readonly string[] = ["auto", "day", "week", "month"];
const COMPARISONS: readonly string[] = COMPARISON_OPTIONS.map((option) => option.key);
const DEFAULT_MOVERS_DIMENSION = "service";

/** The settings a new block of `kind` starts with. */
export function defaultSettings<K extends BlockKind>(kind: K): BlockSettingsMap[K];
export function defaultSettings(kind: BlockKind): BlockSettingsMap[BlockKind] {
  switch (kind) {
    case "explorer_chart":
      return { groupBy: [], granularity: DEFAULT_GRANULARITY, chart: DEFAULT_CHART };
    case "pivot_table":
      return { groupBy: [], granularity: DEFAULT_GRANULARITY };
    case "movers":
      return { dimension: DEFAULT_MOVERS_DIMENSION, comparison: "previous" };
    case "treemap":
      return { levels: [] };
    case "tags_coverage":
      return { tagKey: null };
    default:
      return {};
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A non-empty string within the length limit, else `undefined`. */
function readText(value: unknown, max: number = LIMITS.maxStringLength): string | undefined {
  return typeof value === "string" && value !== "" && value.length <= max ? value : undefined;
}

/** A list of distinct non-empty strings, at most `max` long, junk entries dropped. */
function readKeys(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return [];
  const keys: string[] = [];
  for (const entry of value) {
    const text = readText(entry);
    if (text !== undefined && !keys.includes(text)) keys.push(text);
    if (keys.length >= max) break;
  }
  return keys;
}

function readEnum<T extends string>(value: unknown, allowed: readonly string[], fallback: T): T {
  return typeof value === "string" && allowed.includes(value) ? (value as T) : fallback;
}

/** `raw` coerced to valid settings for `kind`; invalid fields take their defaults. */
export function normalizeSettings<K extends BlockKind>(
  kind: K,
  raw: unknown,
): BlockSettingsMap[K];
export function normalizeSettings(kind: BlockKind, raw: unknown): BlockSettingsMap[BlockKind] {
  const input = isRecord(raw) ? raw : {};
  switch (kind) {
    case "explorer_chart":
      return {
        groupBy: readKeys(input.groupBy, 2),
        granularity: readEnum<GranularityChoice>(
          input.granularity,
          GRANULARITIES,
          DEFAULT_GRANULARITY,
        ),
        chart: readEnum<ChartKind>(input.chart, CHART_KINDS, DEFAULT_CHART),
      };
    case "pivot_table":
      return {
        groupBy: readKeys(input.groupBy, 2),
        granularity: readEnum<GranularityChoice>(
          input.granularity,
          GRANULARITIES,
          DEFAULT_GRANULARITY,
        ),
      };
    case "movers":
      return {
        dimension: readText(input.dimension) ?? DEFAULT_MOVERS_DIMENSION,
        comparison: readEnum<ComparisonKind>(input.comparison, COMPARISONS, "previous"),
      };
    case "treemap":
      return { levels: readKeys(input.levels, 3) };
    case "tags_coverage":
      return { tagKey: readText(input.tagKey) ?? null };
    default:
      return {};
  }
}

// ---------------------------------------------------------------------------
// The view: global part of ViewState.
// ---------------------------------------------------------------------------

/** The view a new report starts with: the codec's own defaults. */
export function defaultReportView(): ReportView {
  return {
    range: { preset: DEFAULT_PRESET },
    measure: DEFAULT_MEASURE,
    filters: [],
    includeCredits: true,
    includeMarketplace: true,
  };
}

/** The global part of `state` as a fresh object ("Use current filters"). */
export function viewFromState(state: ViewState): ReportView {
  return {
    range: "preset" in state.range ? { preset: state.range.preset } : { ...state.range },
    measure: state.measure,
    filters: state.filters.map((clause) => ({ ...clause, values: [...clause.values] })),
    includeCredits: state.includeCredits,
    includeMarketplace: state.includeMarketplace,
  };
}

/** `state` with its global part replaced by the report's; tab-local state is kept. */
export function applyReportView(state: ViewState, view: ReportView): ViewState {
  return { ...state, ...viewFromState({ ...state, ...view }) };
}

/**
 * The report's view as a query string (no `?`), written by the URL codec with every
 * tab-local field at its default, so a report can be opened as an ordinary view.
 */
export function reportViewSearch(view: ReportView, tab: ViewState["tab"] = "overview"): string {
  return encodeState({
    ...applyReportView(
      {
        tab,
        range: view.range,
        measure: view.measure,
        filters: [],
        includeCredits: true,
        includeMarketplace: true,
        explorer: { groupBy: [], granularity: DEFAULT_GRANULARITY, chart: DEFAULT_CHART },
        breakdown: { levels: [], path: [] },
        compute: { groupBy: DEFAULT_COMPUTE_GROUP },
      },
      view,
    ),
  });
}

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const PRESETS: readonly string[] = RANGE_PRESETS;

function isIsoDay(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = ISO_DAY.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

function readRange(value: unknown): ViewRange {
  if (isRecord(value)) {
    if (typeof value.preset === "string" && PRESETS.includes(value.preset)) {
      return { preset: value.preset as RangePreset };
    }
    if (isIsoDay(value.from) && isIsoDay(value.to) && value.from <= value.to) {
      return { from: value.from, to: value.to };
    }
  }
  return { preset: DEFAULT_PRESET };
}

function readFilters(value: unknown): FilterClause[] {
  if (!Array.isArray(value)) return [];
  const clauses: FilterClause[] = [];
  for (const entry of value) {
    if (clauses.length >= LIMITS.maxFilters) break;
    if (!isRecord(entry)) continue;
    const key = readText(entry.key);
    if (key === undefined || (entry.op !== "in" && entry.op !== "not_in")) continue;
    if (!Array.isArray(entry.values)) continue;
    const values = [
      ...new Set(
        entry.values
          .slice(0, LIMITS.maxFilterValues)
          .filter((v): v is string => typeof v === "string" && v !== "" && v.length <= LIMITS.maxStringLength),
      ),
    ].sort((a, b) => (a === b ? 0 : a < b ? -1 : 1));
    if (values.length) clauses.push({ key, op: entry.op as FilterOp, values });
  }
  return clauses;
}

/** `raw` coerced to a valid view; each invalid part takes its default. */
export function normalizeView(raw: unknown): ReportView {
  const input = isRecord(raw) ? raw : {};
  return {
    range: readRange(input.range),
    measure: readText(input.measure) ?? DEFAULT_MEASURE,
    filters: readFilters(input.filters),
    includeCredits: input.includeCredits !== false,
    includeMarketplace: input.includeMarketplace !== false,
  };
}

// ---------------------------------------------------------------------------
// Construction and edits (all return new objects).
// ---------------------------------------------------------------------------

/** Dependencies that make construction deterministic in tests. */
export interface Env {
  now: () => string;
  newId: () => string;
}

/** A random id of the form `r-xxxxxxxx-xxxx`. Not a secret; only unique within a browser. */
function randomId(): string {
  const cryptoApi = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (cryptoApi?.randomUUID) return cryptoApi.randomUUID();
  return `r-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
}

export const defaultEnv: Env = { now: () => new Date().toISOString(), newId: randomId };

/** A new block of `kind` with default settings (and `settings` merged over them). */
export function createBlock<K extends BlockKind>(
  kind: K,
  env: Env = defaultEnv,
  overrides: Partial<BlockSettingsMap[K]> = {},
  title?: string,
): BlockOf<K> {
  const settings = normalizeSettings(kind, { ...defaultSettings(kind), ...overrides });
  const block: BlockOf<K> = { id: env.newId(), kind, settings };
  if (title) block.title = title;
  return block;
}

export function createReport(
  name: string,
  view: ReportView = defaultReportView(),
  env: Env = defaultEnv,
): Report {
  const stamp = env.now();
  return {
    id: env.newId(),
    name: name.slice(0, LIMITS.maxNameLength),
    created: stamp,
    updated: stamp,
    view,
    blocks: [],
    notes: "",
  };
}

/** The report with `changes` applied and `updated` set to now. */
export function touch(report: Report, changes: Partial<Omit<Report, "id" | "created">>, env: Env = defaultEnv): Report {
  return { ...report, ...changes, updated: env.now() };
}

/** `blocks` with the block at `index` moved by `delta` places; unchanged at the ends. */
export function moveBlock(blocks: readonly Block[], index: number, delta: -1 | 1): Block[] {
  const target = index + delta;
  if (index < 0 || index >= blocks.length || target < 0 || target >= blocks.length) {
    return [...blocks];
  }
  const next = [...blocks];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function removeBlock(blocks: readonly Block[], id: string): Block[] {
  return blocks.filter((block) => block.id !== id);
}

/** The list with `report` replacing the one of the same id, or appended when new. */
export function upsertReport(reports: readonly Report[], report: Report): Report[] {
  const index = reports.findIndex((existing) => existing.id === report.id);
  if (index < 0) return [...reports, report];
  const next = [...reports];
  next[index] = report;
  return next;
}

export function deleteReport(reports: readonly Report[], id: string): Report[] {
  return reports.filter((report) => report.id !== id);
}

// ---------------------------------------------------------------------------
// Templates.
// ---------------------------------------------------------------------------

export interface ReportTemplate {
  id: string;
  name: string;
  description: string;
  /** Notes the new report starts with. */
  notes: string;
  blocks: ReadonlyArray<{ kind: BlockKind; title?: string; settings?: Record<string, unknown> }>;
}

export const TEMPLATES: readonly ReportTemplate[] = [
  {
    id: "monthly",
    name: "Monthly cost report",
    description: "Headline numbers, the monthly trend, the biggest services and accounts, and what moved.",
    notes: "",
    blocks: [
      { kind: "kpis" },
      { kind: "monthly_trend" },
      { kind: "top_services" },
      { kind: "top_accounts" },
      { kind: "movers" },
    ],
  },
  {
    id: "tagging",
    name: "Tagging review",
    description: "How much spend carries a tag, and where the untagged spend sits.",
    notes: "",
    blocks: [
      { kind: "kpis" },
      { kind: "tags_coverage" },
      { kind: "top_accounts", title: "Accounts by spend" },
      { kind: "pivot_table", title: "Spend by account", settings: { groupBy: ["account"] } },
    ],
  },
  {
    id: "commitments",
    name: "Commitments review",
    description: "Savings Plan and reservation utilization and coverage, with the spend behind them.",
    notes: "",
    blocks: [
      { kind: "kpis" },
      { kind: "commitments" },
      { kind: "top_services" },
      { kind: "monthly_trend" },
    ],
  },
];

/** A new report from the template `id`, scoped to `view`; `undefined` for an unknown id. */
export function createFromTemplate(
  id: string,
  view: ReportView = defaultReportView(),
  env: Env = defaultEnv,
): Report | undefined {
  const template = TEMPLATES.find((candidate) => candidate.id === id);
  if (!template) return undefined;
  const report = createReport(template.name, view, env);
  report.notes = template.notes;
  report.blocks = template.blocks.map((entry) => {
    const block = {
      id: env.newId(),
      kind: entry.kind,
      settings: normalizeSettings(entry.kind, { ...defaultSettings(entry.kind), ...entry.settings }),
    } as Block;
    if (entry.title) block.title = entry.title;
    return block;
  });
  return report;
}

// ---------------------------------------------------------------------------
// Defensive parsing.
// ---------------------------------------------------------------------------

const KIND_SET: ReadonlySet<string> = new Set(BLOCK_KINDS);

/**
 * Block kinds that earlier builds saved or exported. They are silently ignored when
 * parsing old reports (not counted as dropped), so stale definitions still open cleanly.
 */
const REMOVED_BLOCK_KINDS: ReadonlySet<string> = new Set(["anomalies"]);

/** Counts of what a parse threw away, so the UI can say so. */
export interface ParseNotes {
  droppedBlocks: number;
  droppedReports: number;
}

/**
 * One report from untrusted JSON. `null` when it lacks the essentials (a name); an
 * invalid block is dropped and counted in `notes`; duplicate block ids are made unique.
 */
export function parseReport(raw: unknown, notes: ParseNotes, env: Env = defaultEnv): Report | null {
  if (!isRecord(raw)) return null;
  const name = readText(raw.name, LIMITS.maxNameLength);
  if (name === undefined) return null;

  const now = env.now();
  const stamp = (value: unknown): string =>
    typeof value === "string" && !Number.isNaN(Date.parse(value)) && value.length <= 40 ? value : now;
  const created = stamp(raw.created);

  const seen = new Set<string>();
  const blocks: Block[] = [];
  const rawBlocks = Array.isArray(raw.blocks) ? raw.blocks : [];
  for (const entry of rawBlocks) {
    if (isRecord(entry) && typeof entry.kind === "string" && REMOVED_BLOCK_KINDS.has(entry.kind)) {
      continue;
    }
    if (blocks.length >= LIMITS.maxBlocks) {
      notes.droppedBlocks += 1;
      continue;
    }
    if (!isRecord(entry) || typeof entry.kind !== "string" || !KIND_SET.has(entry.kind)) {
      notes.droppedBlocks += 1;
      continue;
    }
    const kind = entry.kind as BlockKind;
    let id = readText(entry.id, LIMITS.maxId);
    if (id === undefined || seen.has(id)) id = env.newId();
    seen.add(id);
    const block = { id, kind, settings: normalizeSettings(kind, entry.settings) } as Block;
    const title = readText(entry.title, LIMITS.maxTitleLength);
    if (title !== undefined) block.title = title;
    blocks.push(block);
  }

  return {
    id: readText(raw.id, LIMITS.maxId) ?? env.newId(),
    name,
    created,
    updated: stamp(raw.updated ?? created),
    view: normalizeView(raw.view),
    blocks,
    notes: typeof raw.notes === "string" ? raw.notes.slice(0, LIMITS.maxNotesLength) : "",
  };
}

function parseJson(text: unknown): Result<unknown> {
  if (typeof text !== "string") return { ok: false, error: "Nothing to read." };
  if (text.length > LIMITS.maxJsonLength) {
    return { ok: false, error: "The file is too large to be a report." };
  }
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, error: "The text is not valid JSON." };
  }
}

function checkVersion(doc: Record<string, unknown>): string | null {
  if (doc.version === REPORT_SCHEMA_VERSION) return null;
  return typeof doc.version === "number"
    ? `This report uses schema version ${doc.version}; this build reads version ${REPORT_SCHEMA_VERSION}.`
    : "The document has no schema version.";
}

// ---------------------------------------------------------------------------
// Storage.
// ---------------------------------------------------------------------------

export interface LoadedReports {
  reports: Report[];
  /** Why nothing (or not everything) was read; `null` when the load was clean. */
  warning: string | null;
}

/** Parse the stored document. Never throws; a bad document gives no reports and a warning. */
export function parseStoredReports(text: string | null, env: Env = defaultEnv): LoadedReports {
  if (text === null) return { reports: [], warning: null };
  const json = parseJson(text);
  if (!json.ok) return { reports: [], warning: `Saved reports were ignored: ${json.error}` };
  if (!isRecord(json.value)) return { reports: [], warning: "Saved reports were ignored: unexpected shape." };
  const versionError = checkVersion(json.value);
  if (versionError) return { reports: [], warning: `Saved reports were ignored: ${versionError}` };

  const notes: ParseNotes = { droppedBlocks: 0, droppedReports: 0 };
  const entries = Array.isArray(json.value.reports) ? json.value.reports : [];
  const reports: Report[] = [];
  const ids = new Set<string>();
  for (const entry of entries) {
    const report = reports.length < LIMITS.maxReports ? parseReport(entry, notes, env) : null;
    if (!report || ids.has(report.id)) {
      notes.droppedReports += 1;
      continue;
    }
    ids.add(report.id);
    reports.push(report);
  }
  const dropped = [
    notes.droppedReports ? `${notes.droppedReports} report(s)` : "",
    notes.droppedBlocks ? `${notes.droppedBlocks} block(s)` : "",
  ].filter(Boolean);
  return {
    reports,
    warning: dropped.length ? `Some saved items were unreadable and dropped: ${dropped.join(", ")}.` : null,
  };
}

export function serializeStoredReports(reports: readonly Report[]): string {
  return JSON.stringify({ version: REPORT_SCHEMA_VERSION, reports });
}

/** Read saved reports from `storage`. A storage that throws (blocked, disabled) reads as empty. */
export function loadReports(storage: StorageLike | null | undefined, env: Env = defaultEnv): LoadedReports {
  let text: string | null;
  try {
    text = storage ? storage.getItem(REPORTS_STORAGE_KEY) : null;
    if (text === null && storage) {
      // Carry reports saved under the old name over to the new key, once.
      text = storage.getItem(LEGACY_REPORTS_STORAGE_KEY);
      if (text !== null) {
        try {
          storage.setItem(REPORTS_STORAGE_KEY, text);
        } catch {
          // Still readable from the old key next time.
        }
      }
    }
  } catch {
    return { reports: [], warning: "Saved reports could not be read: storage is unavailable." };
  }
  return parseStoredReports(text, env);
}

/** Write the reports; returns an error message when storage is unavailable or full. */
export function saveReports(
  storage: StorageLike | null | undefined,
  reports: readonly Report[],
): string | null {
  if (!storage) return "Storage is unavailable; the reports were not saved.";
  try {
    storage.setItem(REPORTS_STORAGE_KEY, serializeStoredReports(reports));
    return null;
  } catch {
    return "The reports could not be saved: storage is full or blocked.";
  }
}

// ---------------------------------------------------------------------------
// Import and export of one definition.
// ---------------------------------------------------------------------------

/** One report as a JSON file body: its definition only, never data. Ids are kept out. */
export function exportReport(report: Report): string {
  return JSON.stringify(
    {
      format: REPORT_FILE_FORMAT,
      version: REPORT_SCHEMA_VERSION,
      report: {
        name: report.name,
        view: report.view,
        blocks: report.blocks.map(({ kind, title, settings }) => ({ kind, ...(title ? { title } : {}), settings })),
        notes: report.notes,
      },
    },
    null,
    2,
  );
}

/**
 * A report from an exported file. The report gets a fresh id and fresh timestamps so an
 * import never overwrites a saved report. Never throws.
 */
export function importReport(text: string, env: Env = defaultEnv): Result<{ report: Report; notes: ParseNotes }> {
  const json = parseJson(text);
  if (!json.ok) return json;
  const doc = json.value;
  if (!isRecord(doc) || (doc.format !== REPORT_FILE_FORMAT && doc.format !== LEGACY_REPORT_FILE_FORMAT)) {
    return { ok: false, error: "This is not a curviz report file." };
  }
  const versionError = checkVersion(doc);
  if (versionError) return { ok: false, error: versionError };

  const notes: ParseNotes = { droppedBlocks: 0, droppedReports: 0 };
  const source = isRecord(doc.report) ? { ...doc.report, id: undefined, created: undefined, updated: undefined } : null;
  const report = parseReport(source, notes, env);
  if (!report) return { ok: false, error: "The report has no name." };
  return { ok: true, value: { report, notes } };
}

/** A filename-safe slug for the download: `curviz-report-<name>.json`. */
export function exportFilename(report: Report): string {
  const slug = report.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `curviz-report-${slug || "untitled"}.json`;
}
