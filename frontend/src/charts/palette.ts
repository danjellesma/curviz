export interface Palette {
  series: string[];
  other: string;
  text: string;
  muted: string;
  line: string;
  surface: string;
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

/** Read the page palette from CSS variables once per call; a fresh object each
 * time so callers can safely hold onto it across a theme change. */
export function seriesColors(): Palette {
  if (typeof document === "undefined") return { ...FALLBACK, series: [...FALLBACK.series] };

  const style = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string): string =>
    style.getPropertyValue(name).trim() || fallback;

  const series: string[] = [];
  for (let slot = 1; slot <= SERIES_SLOTS; slot += 1) {
    series.push(read(`--series-${slot}`, FALLBACK.series[slot - 1]));
  }

  return {
    series,
    other: read("--other", FALLBACK.other),
    text: read("--text", FALLBACK.text),
    muted: read("--muted", FALLBACK.muted),
    line: read("--line", FALLBACK.line),
    surface: read("--surface", FALLBACK.surface),
  };
}

/** The color an entity wears: its slot in the dataset-wide ranking, or "Other".
 *
 * Color follows the entity, never its rank in the current view, so `ranking`
 * must be the full ordered list over the whole dataset — filtering entities out
 * of the view must not repaint the rest. Call this per render with a freshly
 * read `seriesColors()` so a theme switch repaints the chart. */
export function colorFor(name: string, ranking: string[], colors: Palette): string {
  if (name === "Other") return colors.other;

  const index = ranking.indexOf(name);
  if (index < 0 || index >= SERIES_SLOTS || index >= colors.series.length) return colors.other;
  return colors.series[index];
}

/** Light-mode `--seq-1…--seq-7`, for the node tests. */
const FALLBACK_RAMP = ["#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"];

/** The sequential ramp (`--seq-1…--seq-7`), low to high, read from the page's current theme. */
export function sequentialRamp(): string[] {
  if (typeof document === "undefined") return [...FALLBACK_RAMP];
  const style = getComputedStyle(document.documentElement);
  return FALLBACK_RAMP.map(
    (fallback, index) => style.getPropertyValue(`--seq-${index + 1}`).trim() || fallback,
  );
}
