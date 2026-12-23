/**
 * Chart PNG export (plan chunk 4.2, §4.6).
 *
 * The chart's own canvas has no title, so the export is composited onto a taller canvas with a
 * 56 px header band: the card title, then one subtitle line (measure, range, filters). The
 * layout math, the subtitle text, the truncation and the light/dark recolor are pure functions
 * with tests; `compositeChartImage` and `canvasToBlob` are the thin canvas glue around them.
 *
 * Sizes below are CSS pixels at 1x; the canvas is scaled by `pixelRatio` (2 for exports).
 */

/** Pixel ratio of every export: crisp text and bars on a high-density screen. */
export const EXPORT_PIXEL_RATIO = 2;

/** Height of the header band at 1x. */
export const HEADER_HEIGHT = 56;
/** Left and right padding of the header text at 1x. */
export const HEADER_PADDING = 24;
export const TITLE_FONT_PX = 16;
export const SUBTITLE_FONT_PX = 12;
/** Alphabetic baselines inside the band at 1x. */
const TITLE_BASELINE = 26;
const SUBTITLE_BASELINE = 44;

export const SUBTITLE_SEPARATOR = " · ";

/** Measures a string in CSS pixels in the font the caller has already set. */
export type MeasureText = (text: string) => number;

export interface HeaderLayout {
  /** Canvas size in device pixels. */
  width: number;
  height: number;
  /** The chart is drawn below the band, at this device-pixel offset. */
  chartTop: number;
  /** Text origin and widest allowed text, in 1x CSS pixels (the context is scaled). */
  textLeft: number;
  textMaxWidth: number;
  titleBaseline: number;
  subtitleBaseline: number;
  /** Header band height in 1x CSS pixels. */
  bandHeight: number;
}

/** Where everything goes for a chart canvas of `chartWidth` x `chartHeight` device pixels. */
export function headerLayout(
  chartWidth: number,
  chartHeight: number,
  pixelRatio: number,
): HeaderLayout {
  const cssWidth = chartWidth / pixelRatio;
  return {
    width: chartWidth,
    height: chartHeight + Math.round(HEADER_HEIGHT * pixelRatio),
    chartTop: Math.round(HEADER_HEIGHT * pixelRatio),
    textLeft: HEADER_PADDING,
    textMaxWidth: Math.max(0, cssWidth - 2 * HEADER_PADDING),
    titleBaseline: TITLE_BASELINE,
    subtitleBaseline: SUBTITLE_BASELINE,
    bandHeight: HEADER_HEIGHT,
  };
}

/** The subtitle line: the non-empty parts joined with ` · `. */
export function composeSubtitle(parts: ReadonlyArray<string | null | undefined>): string {
  return parts
    .map((part) => (part ?? "").trim())
    .filter((part) => part !== "")
    .join(SUBTITLE_SEPARATOR);
}

/**
 * `text` shortened with a trailing `…` until `measure` says it fits in `maxWidth`. Text that
 * already fits comes back unchanged; nothing fits in zero width, so the result is `""`.
 */
export function truncateToWidth(text: string, maxWidth: number, measure: MeasureText): string {
  if (text === "" || measure(text) <= maxWidth) return text;
  const ellipsis = "…";
  if (measure(ellipsis) > maxWidth) return "";

  const chars = Array.from(text);
  let low = 0;
  let high = chars.length;
  // Longest prefix whose text plus an ellipsis fits; widths grow with length.
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    const candidate = `${chars.slice(0, middle).join("").trimEnd()}${ellipsis}`;
    if (measure(candidate) <= maxWidth) low = middle;
    else high = middle - 1;
  }
  return `${chars.slice(0, low).join("").trimEnd()}${ellipsis}`;
}

/** The colors the header band draws with. */
export interface ExportColors {
  surface: string;
  text: string;
  muted: string;
  line: string;
}

export interface HeaderText {
  title: string;
  subtitle: string;
}

/** The minimal 2D-context surface the compositing needs; a real context satisfies it. */
export type DrawContext = Pick<
  CanvasRenderingContext2D,
  | "fillRect"
  | "fillText"
  | "drawImage"
  | "setTransform"
  | "measureText"
  | "fillStyle"
  | "font"
  | "textBaseline"
  | "textAlign"
>;

/**
 * A new canvas holding the header band over `chart`. `fontFamily` is the page's, so the
 * export reads like the card it came from. Returns `null` when no 2D context is available.
 */
export function compositeChartImage(
  chart: HTMLCanvasElement,
  header: HeaderText,
  colors: ExportColors,
  fontFamily: string,
  pixelRatio: number = EXPORT_PIXEL_RATIO,
): HTMLCanvasElement | null {
  const layout = headerLayout(chart.width, chart.height, pixelRatio);
  const canvas = document.createElement("canvas");
  canvas.width = layout.width;
  canvas.height = layout.height;
  const context = canvas.getContext("2d");
  if (!context) return null;

  context.fillStyle = colors.surface;
  context.fillRect(0, 0, layout.width, layout.height);
  context.drawImage(chart, 0, layout.chartTop);

  // From here on everything is in 1x CSS pixels.
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  context.textBaseline = "alphabetic";
  context.textAlign = "left";

  context.font = `600 ${TITLE_FONT_PX}px ${fontFamily}`;
  context.fillStyle = colors.text;
  const title = truncateToWidth(header.title, layout.textMaxWidth, (text) =>
    context.measureText(text).width,
  );
  context.fillText(title, layout.textLeft, layout.titleBaseline);

  context.font = `400 ${SUBTITLE_FONT_PX}px ${fontFamily}`;
  context.fillStyle = colors.muted;
  const subtitle = truncateToWidth(header.subtitle, layout.textMaxWidth, (text) =>
    context.measureText(text).width,
  );
  context.fillText(subtitle, layout.textLeft, layout.subtitleBaseline);

  // A hairline under the band separates it from the plot.
  context.fillStyle = colors.line;
  context.fillRect(0, layout.bandHeight - 1, layout.width / pixelRatio, 1);
  return canvas;
}

/** `canvas.toBlob` as a promise; `null` when the browser cannot encode a PNG. */
export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/png");
  });
}

// --- Light background -------------------------------------------------------------------

/**
 * Every theme variable a chart option can carry a value of. Order is priority: when two
 * variables share a value in the dark theme (a sequential step can equal a series color) the
 * first one decides the light color.
 */
export const THEME_COLOR_VARS: readonly string[] = [
  "--surface",
  "--text",
  "--muted",
  "--line",
  "--series-1",
  "--series-2",
  "--series-3",
  "--series-4",
  "--series-5",
  "--series-6",
  "--series-7",
  "--series-8",
  "--other",
  "--div-up",
  "--div-down",
  "--div-mid",
  "--delta-up",
  "--delta-down",
  "--track",
  "--shade",
  "--seq-1",
  "--seq-2",
  "--seq-3",
  "--seq-4",
  "--seq-5",
  "--seq-6",
  "--seq-7",
];

/** Variable name to its value in one theme. */
export type ColorSnapshot = Record<string, string>;

/** A color as a map key: lower case, no whitespace (`rgba(1, 2, 3, .1)` equals `rgba(1,2,3,.1)`). */
function colorKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, "");
}

/** Dark value to light value, for every variable both snapshots define. */
export function buildColorMap(
  from: ColorSnapshot,
  to: ColorSnapshot,
  names: readonly string[] = THEME_COLOR_VARS,
): Map<string, string> {
  const map = new Map<string, string>();
  for (const name of names) {
    const source = from[name];
    const target = to[name];
    if (!source || !target) continue;
    const key = colorKey(source);
    if (!map.has(key)) map.set(key, target);
  }
  return map;
}

/** `THEME_COLOR_VARS` with the sequential steps first: in a `visualMap` a shared value is a ramp step. */
const SEQUENTIAL_FIRST: readonly string[] = [
  ...THEME_COLOR_VARS.filter((name) => name.startsWith("--seq-")),
  ...THEME_COLOR_VARS.filter((name) => !name.startsWith("--seq-")),
];

/**
 * `option` in the `to` palette. Like `recolorOption` with `buildColorMap(from, to)`, except
 * that a `visualMap` is recolored with the sequential steps taking priority. The dark ramp's
 * `--seq-4` equals `--series-1` (`#338ced`), and series colors win everywhere else, so a
 * ramp stop would otherwise come out as the light series blue instead of the light `--seq-4`.
 */
export function recolorChartOption<T>(option: T, from: ColorSnapshot, to: ColorSnapshot): T {
  const recolored = recolorOption(option, buildColorMap(from, to));
  if (typeof option !== "object" || option === null || !("visualMap" in option)) return recolored;
  return {
    ...recolored,
    visualMap: recolorOption(
      (option as { visualMap: unknown }).visualMap,
      buildColorMap(from, to, SEQUENTIAL_FIRST),
    ),
  };
}

/**
 * A deep copy of an ECharts option with every string that is exactly a mapped color
 * replaced. Functions (formatters) are kept as they are; only plain objects and arrays are
 * walked. Pure: the input is not changed.
 */
export function recolorOption<T>(value: T, map: ReadonlyMap<string, string>): T {
  return recolor(value, map, 0) as T;
}

const MAX_DEPTH = 40;

function recolor(value: unknown, map: ReadonlyMap<string, string>, depth: number): unknown {
  if (typeof value === "string") return map.get(colorKey(value)) ?? value;
  if (depth > MAX_DEPTH || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((entry) => recolor(entry, map, depth + 1));
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    out[key] = recolor(entry, map, depth + 1);
  }
  return out;
}

/** The current values of the theme variables. */
export function readColorSnapshot(): ColorSnapshot {
  const style = getComputedStyle(document.documentElement);
  const snapshot: ColorSnapshot = {};
  for (const name of THEME_COLOR_VARS) {
    snapshot[name] = style.getPropertyValue(name).trim();
  }
  return snapshot;
}

/**
 * The variables as `theme` resolves them, read by switching `data-theme` for the length of
 * this synchronous call (style is recomputed on read, nothing paints in between) and then
 * restoring it. Charts and the page never see the other theme.
 */
export function readColorSnapshotIn(theme: "light" | "dark"): ColorSnapshot {
  const root = document.documentElement;
  const previous = root.dataset.theme;
  root.dataset.theme = theme;
  try {
    return readColorSnapshot();
  } finally {
    if (previous === undefined) delete root.dataset.theme;
    else root.dataset.theme = previous;
  }
}

/** The header colors from a snapshot. */
export function exportColorsFrom(snapshot: ColorSnapshot): ExportColors {
  return {
    surface: snapshot["--surface"] || "#ffffff",
    text: snapshot["--text"] || "#1d232b",
    muted: snapshot["--muted"] || "#68717d",
    line: snapshot["--line"] || "#dfe3e8",
  };
}
