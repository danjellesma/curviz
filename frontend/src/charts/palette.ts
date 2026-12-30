import { OTHER } from "../data/pivot";

export interface Palette {
  series: string[];
  other: string;
  text: string;
  muted: string;
  line: string;
  surface: string;
}

/** The palette plus what the ranked lists, movers, waterfall and trend draw with. */
export interface ChartColors extends Palette {
  /** The diverging pair: a cost increase and a decrease. */
  up: string;
  down: string;
  /** The band behind the selected range. */
  shade: string;
  /** Text-safe change colors, the empty part of a list bar and the hovered row. */
  deltaUp: string;
  deltaDown: string;
  track: string;
  hover: string;
  /** Bars outside the selected range on a plain surface: a quiet step of the accent's hue. */
  rest: string;
}

/** At most this many named series per chart; the rest fold into "Other", which
 * is always last in the stack and legend (see docs/CONVENTIONS.md §4.2). */
export const SERIES_SLOTS = 8;

/** Light-mode palette: what the CSS variables resolve to before any stylesheet
 * is applied, and what the node test environment sees. */
const FALLBACK: Palette = {
  series: [
    "#257de0",
    "#f47230",
    "#00b894",
    "#f2a600",
    "#ee7fac",
    "#008a17",
    "#6a4ce2",
    "#ec4647",
  ],
  other: "#8a8f98",
  text: "#1d232b",
  muted: "#68717d",
  line: "#dfe3e8",
  surface: "#ffffff",
};

const FALLBACK_EXTRA = {
  up: "#f18a59",
  down: "#257de0",
  shade: "rgba(37, 125, 224, 0.10)",
  deltaUp: "#b45309",
  deltaDown: "#1a68c7",
  track: "#edf1f7",
  hover: "rgba(120, 140, 160, 0.13)",
  rest: "#9dc8f7",
};

/**
 * Reads CSS variables of the page's current theme. The fallback is for a variable that is not
 * set, and for node, where there is no page. Get a new reader per render, so that a theme
 * switch repaints the chart.
 */
export function themeReader(): (name: string, fallback?: string) => string {
  if (typeof document === "undefined") return (_name, fallback = "") => fallback;
  const style = getComputedStyle(document.documentElement);
  return (name, fallback = "") => style.getPropertyValue(name).trim() || fallback;
}

/** Read the page palette from CSS variables once per call; a fresh object each
 * time so callers can safely hold onto it across a theme change. */
export function seriesColors(): Palette {
  const read = themeReader();
  return {
    series: FALLBACK.series.map((fallback, index) => read(`--series-${index + 1}`, fallback)),
    other: read("--other", FALLBACK.other),
    text: read("--text", FALLBACK.text),
    muted: read("--muted", FALLBACK.muted),
    line: read("--line", FALLBACK.line),
    surface: read("--surface", FALLBACK.surface),
  };
}

/** `seriesColors` with the change, list and range colors. */
export function chartColors(): ChartColors {
  const read = themeReader();
  return {
    ...seriesColors(),
    up: read("--div-up", FALLBACK_EXTRA.up),
    down: read("--div-down", FALLBACK_EXTRA.down),
    shade: read("--shade", FALLBACK_EXTRA.shade),
    deltaUp: read("--delta-up", FALLBACK_EXTRA.deltaUp),
    deltaDown: read("--delta-down", FALLBACK_EXTRA.deltaDown),
    track: read("--track", FALLBACK_EXTRA.track),
    hover: read("--hover", FALLBACK_EXTRA.hover),
    rest: read("--seq-2", FALLBACK_EXTRA.rest),
  };
}

/** The palette slot (1..8) of `name` in the dataset-wide ranking, or `null` past the last one. */
export function seriesSlot(name: string, ranking: readonly string[]): number | null {
  const index = ranking.indexOf(name);
  return index < 0 || index >= SERIES_SLOTS ? null : index + 1;
}

/** The color an entity wears: its slot in the dataset-wide ranking, or "Other".
 *
 * Color follows the entity, never its rank in the current view, so `ranking`
 * must be the full ordered list over the whole dataset — filtering entities out
 * of the view must not repaint the rest. Call this per render with a freshly
 * read `seriesColors()` so a theme switch repaints the chart. */
export function colorFor(name: string, ranking: readonly string[], colors: Palette): string {
  const slot = name === OTHER ? null : seriesSlot(name, ranking);
  return slot === null ? colors.other : (colors.series[slot - 1] ?? colors.other);
}

/** Light-mode `--seq-1…--seq-7`, for the node tests. */
const FALLBACK_RAMP = ["#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"];

/** The sequential ramp (`--seq-1…--seq-7`), low to high, read from the page's current theme. */
export function sequentialRamp(): string[] {
  const read = themeReader();
  return FALLBACK_RAMP.map((fallback, index) => read(`--seq-${index + 1}`, fallback));
}
