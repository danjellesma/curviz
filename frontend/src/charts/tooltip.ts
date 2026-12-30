/**
 * Chart tooltips (docs/CONVENTIONS.md §4.4).
 *
 * Pure functions, so everything that decides what a tooltip says and where it sits can be
 * unit-tested without a DOM:
 *
 * - `tooltipHtml(params, ctx)` builds the markup. Class-only, every piece of data escaped: the
 *   page's `default-src 'self'` CSP blocks ECharts' own tooltip markup, which is inline-styled.
 * - `tooltipPosition(point, params, el, rect, size)` is the ECharts `position` callback: 16 px
 *   right of and above the pointer, flipped and confined so the box never leaves the chart and
 *   never sits over the hovered bar, whose pixels `hoveredMark` works out.
 */

import {
  formatMoneySmart,
  formatMoneySmartSigned,
  formatPercent,
  formatPeriod,
  type PeriodGranularity,
} from "../lib/format";
import { OTHER } from "../data/pivot";
import { seriesSlot } from "./palette";

/** Rows shown before the rest folds into "+N more"; the top 9 plus that line makes 10. */
export const MAX_ROWS = 10;

/** Names are cut after this many characters (ellipsis included); the table keeps the full name. */
export const NAME_LIMIT = 40;

/** Distance between the pointer and the box, in pixels. */
export const POINTER_GAP = 16;

/** Smallest distance between the hovered bar and the box, in pixels. */
export const MARK_GAP = 8;

/** Width kept clear around a hovered line point: its 6 px symbol and a little air. */
const LINE_MARK_PX = 8;

export interface TooltipContext {
  currency?: string;
  locale?: string;
  /** When set, an ISO date title is rendered with `formatPeriod` (§4.1). */
  granularity?: PeriodGranularity;
  /** Adds the year to day/week titles; set when the chart spans more than one year. */
  spansMultipleYears?: boolean;
  /** Dataset-wide series ranking; slot n of the palette goes to series n (§4.2). */
  ranking?: string[];
  /** Stacked charts get a Total row with a hairline above it. */
  total?: boolean;
  /** Stacked or grouped charts show each row's share of the total. */
  shares?: boolean;
  /** Optional display-name mapper; keys and ranking still use the raw series name. */
  labelFor?: (name: string) => string;
}

/** The bits of an ECharts tooltip param this module reads. */
interface TooltipParam {
  seriesName?: string;
  name?: string;
  value?: unknown;
  axisValue?: unknown;
  axisValueLabel?: string;
  /**
   * The data item as the option gave it: `delta: true` marks its value as a change, `amount`
   * replaces its value, `share` is its part of a whole the hovered item does not show, and
   * `parts` lists the rows behind one bar that is drawn as their sum.
   */
  data?: unknown;
  dataIndex?: number;
  seriesIndex?: number;
}

interface TooltipRow {
  name: string;
  value: number;
  /** A change, not an amount: it reads with a sign and wears the diverging pair (§4.2). */
  delta: boolean;
  /** Given by the data item; otherwise worked out from the rows when the context asks. */
  share: number | null;
}

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character] ?? character,
  );
}

/** Cut a name after `limit` characters (ellipsis included), counting code points, not bytes. */
export function truncateName(name: string, limit = NAME_LIMIT): string {
  const characters = [...name];
  if (characters.length <= limit) return name;
  return `${characters.slice(0, limit - 1).join("")}…`;
}

/** The title line. The text is escaped, not cut. */
export function tooltipTitle(text: string): string {
  return `<div class="curviz-tooltip-title">${escapeHtml(text)}</div>`;
}

export interface TooltipRowText {
  value: string;
  /** Cut to `NAME_LIMIT`. */
  name: string;
  /** The `curviz-key-N` suffix; without one the row has no color key. */
  slot?: string | number;
  share?: string;
}

/** One row (§4.4): color key, bold value, name and share. Every text is escaped here. */
export function tooltipRow({ value, name, slot, share }: TooltipRowText): string {
  return (
    `<div class="curviz-tooltip-row">` +
    (slot === undefined
      ? ""
      : `<span class="curviz-key curviz-key-${escapeHtml(String(slot))}"></span>`) +
    `<span class="curviz-tooltip-value">${escapeHtml(value)}</span>` +
    `<span class="curviz-tooltip-name">${escapeHtml(truncateName(name))}</span>` +
    (share === undefined ? "" : `<span class="curviz-tooltip-share">${escapeHtml(share)}</span>`) +
    `</div>`
  );
}

/** An axis value as a title: an ISO date reads as its period, anything else as it is. */
export function periodTitle(
  value: unknown,
  granularity: PeriodGranularity | undefined,
  options: { spansMultipleYears: boolean; locale?: string },
): string {
  const text = String(value ?? "");
  return granularity && /^\d{4}-\d{2}-\d{2}/.test(text)
    ? formatPeriod(text, granularity, options)
    : text;
}

/** An ECharts param's value as a number: plain, [x, y] pair, or `{value}` data item. */
export function paramNumber(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (Array.isArray(value)) return paramNumber(value[value.length - 1]);
  if (value && typeof value === "object" && "value" in value) {
    return paramNumber((value as { value: unknown }).value);
  }
  return 0;
}

function isDelta(data: unknown): boolean {
  return typeof data === "object" && data !== null && (data as { delta?: unknown }).delta === true;
}

/** The amount behind an item whose bar is only a hover target, else its plotted value. */
function amountOf(item: TooltipParam): number {
  const data = item.data;
  if (typeof data === "object" && data !== null && "amount" in data) {
    return paramNumber((data as { amount: unknown }).amount);
  }
  return paramNumber(item.value);
}

function shareOf(data: unknown): number | null {
  const share = (data as { share?: unknown } | null | undefined)?.share;
  return typeof share === "number" && Number.isFinite(share) ? share : null;
}

/** One item per part for a bar that carries `parts`; every other item unchanged. */
function expandParts(items: TooltipParam[]): TooltipParam[] {
  return items.flatMap((item) => {
    const parts = (item.data as { parts?: unknown } | null | undefined)?.parts;
    if (!Array.isArray(parts)) return [item];
    return (parts as { name: string; value: number }[]).map((part) => ({
      ...item,
      seriesName: part.name,
      value: part.value,
      data: undefined,
    }));
  });
}

function titleFor(param: TooltipParam, ctx: TooltipContext): string {
  return periodTitle(param.axisValue ?? param.axisValueLabel ?? param.name, ctx.granularity, {
    locale: ctx.locale,
    spansMultipleYears: ctx.spansMultipleYears ?? false,
  });
}

function moneyRow(row: TooltipRow, ctx: TooltipContext, share: number | null): string {
  const format = row.delta ? formatMoneySmartSigned : formatMoneySmart;
  const changeSlot = row.value < 0 ? "down" : "up";
  const entitySlot = row.name === OTHER ? null : seriesSlot(row.name, ctx.ranking ?? []);
  return tooltipRow({
    value: format(row.value, ctx.currency, ctx.locale),
    name: ctx.labelFor ? ctx.labelFor(row.name) : row.name,
    slot: row.delta ? changeSlot : (entitySlot ?? "other"),
    share: share === null ? undefined : formatPercent(share, ctx.locale),
  });
}

/**
 * The tooltip body: title, rows sorted largest first, a `+N more · $X` line past the cap, then an
 * optional Total row. Zero rows are omitted (§4.4); every name and the title are escaped and
 * truncated, so no data can be read as markup.
 */
export function tooltipHtml(params: unknown, ctx: TooltipContext = {}): string {
  if (params === null || params === undefined) return "";
  const items: TooltipParam[] = Array.isArray(params)
    ? (params as TooltipParam[])
    : [params as TooltipParam];
  if (items.length === 0) return "";

  // A single param object means an item trigger (horizontal bar, treemap, heatmap): the title is
  // the category and the one row is the series. An array means an axis trigger: the title is the
  // period and every row is a series.
  const itemTrigger = !Array.isArray(params);
  const title = itemTrigger ? String(items[0].name ?? "") : titleFor(items[0], ctx);

  const rows: TooltipRow[] = expandParts(items)
    .map((item) => ({
      name: (itemTrigger ? (item.seriesName ?? "") : (item.seriesName ?? item.name ?? "")) || "",
      value: amountOf(item),
      delta: isDelta(item.data),
      share: shareOf(item.data),
    }))
    .filter((row) => row.value !== 0)
    .sort((a, b) => b.value - a.value);

  const total = rows.reduce((sum, row) => sum + row.value, 0);
  // More than ten rows: show the top nine and fold the rest into one line, so the box keeps its
  // ten-line height instead of growing with the number of series (§4.4).
  const capped = rows.length > MAX_ROWS;
  const shown = capped ? rows.slice(0, MAX_ROWS - 1) : rows;
  const folded = capped ? rows.slice(MAX_ROWS - 1) : [];

  // A chart with one unnamed category has no title to show.
  const parts: string[] = title === "" ? [] : [tooltipTitle(title)];

  if (rows.length === 0) {
    parts.push(`<div class="curviz-tooltip-row"><span class="curviz-tooltip-name">—</span></div>`);
    return parts.join("");
  }

  const share = (value: number): number | null =>
    ctx.shares && total !== 0 ? value / total : null;

  for (const row of shown) parts.push(moneyRow(row, ctx, row.share ?? share(row.value)));

  if (folded.length > 0) {
    const moreTotal = folded.reduce((sum, row) => sum + row.value, 0);
    const moreMoney = formatMoneySmart(moreTotal, ctx.currency, ctx.locale);
    parts.push(
      `<div class="curviz-tooltip-more">${escapeHtml(
        `+${folded.length} more · ${moreMoney}`,
      )}</div>`,
    );
  }

  if (ctx.total) {
    parts.push(
      `<div class="curviz-tooltip-total">` +
        `<span class="curviz-tooltip-name">Total</span>` +
        `<span class="curviz-tooltip-value">${escapeHtml(
          formatMoneySmart(total, ctx.currency, ctx.locale),
        )}</span>` +
        `</div>`,
    );
  }

  return parts.join("");
}

export interface TooltipBoxSize {
  /** Size of the tooltip box itself. */
  contentSize?: ArrayLike<number>;
  /** Size of the chart view the box has to stay inside. */
  viewSize?: ArrayLike<number>;
}

/** The pixels the hovered bar or point covers along the category axis. */
export interface HoveredMark {
  /** "x" for columns and lines, "y" for horizontal bars. */
  axis: "x" | "y";
  from: number;
  to: number;
}

/** The parts of an ECharts option `hoveredMark` reads. */
interface MarkOption {
  xAxis?: unknown;
  yAxis?: unknown;
  series?: unknown;
}

function isCategoryAxis(axes: unknown): boolean {
  const axis: unknown = Array.isArray(axes) ? axes[0] : axes;
  return (axis as { type?: unknown } | undefined)?.type === "category";
}

/**
 * The pixel range of the hovered bar (or line point), or `undefined` for a chart without a
 * category axis of bars or lines (treemap, heatmap).
 *
 * `toPixel` is `chart.convertToPixel` for one axis; it follows the inside zoom. A bar is
 * `barMaxWidth` wide, or at most the distance to the next category when that is smaller: in a
 * band much wider than its bar the box may use the empty part.
 */
export function hoveredMark(
  option: object,
  params: unknown,
  toPixel: (axis: "x" | "y", index: number) => number,
): HoveredMark | undefined {
  const { xAxis, yAxis, series: allSeries } = option as MarkOption;
  const items = (Array.isArray(params) ? params : [params]) as (TooltipParam | undefined)[];
  const index = items[0]?.dataIndex;
  if (typeof index !== "number" || index < 0 || !Array.isArray(allSeries)) return undefined;
  const axis = isCategoryAxis(xAxis) ? "x" : isCategoryAxis(yAxis) ? "y" : null;
  if (!axis) return undefined;

  let size = 0;
  for (const item of items) {
    const series = allSeries[item?.seriesIndex ?? -1] as
      | { type?: string; barMaxWidth?: unknown }
      | undefined;
    if (series?.type === "line") size = Math.max(size, LINE_MARK_PX);
    if (series?.type === "bar") {
      const cap = series.barMaxWidth;
      size = Math.max(size, typeof cap === "number" ? cap : Number.POSITIVE_INFINITY);
    }
  }
  if (size === 0) return undefined;

  const center = toPixel(axis, index);
  // One category alone has no neighbor to measure, and ECharts then answers the same pixel.
  const band = Math.abs(toPixel(axis, index + 1) - center);
  if (band > 0) size = Math.min(size, band);
  if (!Number.isFinite(center) || !Number.isFinite(size)) return undefined;
  return { axis, from: center - size / 2, to: center + size / 2 };
}

/**
 * Where the box starts on one axis: past the pointer and the mark on the preferred side, else on
 * the other side, else against the edge of the side with more room.
 */
function placeBeside(
  pointer: number,
  box: number,
  view: number,
  prefer: "before" | "after",
  mark?: { from: number; to: number },
): number {
  const from = mark ? mark.from : pointer;
  const to = mark ? mark.to : pointer;
  const after = mark ? Math.max(pointer + POINTER_GAP, to + MARK_GAP) : pointer + POINTER_GAP;
  const before =
    (mark ? Math.min(pointer - POINTER_GAP, from - MARK_GAP) : pointer - POINTER_GAP) - box;
  const fitsAfter = after + box <= view;
  const fitsBefore = before >= 0;
  if (prefer === "after" ? fitsAfter : fitsAfter && !fitsBefore) return after;
  if (fitsBefore) return before;
  return view - to >= from ? Math.max(0, view - box) : 0;
}

/**
 * Where to put the box (§4.4): 16 px right of and 16 px above the pointer, flipped to the left
 * when it would cross the right edge and below when it would cross the top, then confined to the
 * view. `mark` is the hovered bar: a column is cleared sideways, a horizontal bar above or below.
 * When neither side has room the box goes to the edge of the roomier side.
 *
 * Signature matches ECharts' `position` callback plus `mark`; `params`, `el` and `rect` are
 * accepted and ignored.
 */
export function tooltipPosition(
  point: [number, number] | { x: number; y: number },
  _params?: unknown,
  _el?: unknown,
  _rect?: unknown,
  size?: TooltipBoxSize,
  mark?: HoveredMark,
): [number, number] {
  const px = Array.isArray(point) ? Number(point[0]) : point.x;
  const py = Array.isArray(point) ? Number(point[1]) : point.y;
  const width = Number(size?.contentSize?.[0]);
  const height = Number(size?.contentSize?.[1]);
  const viewWidth = Number(size?.viewSize?.[0]);
  const viewHeight = Number(size?.viewSize?.[1]);

  const originX = Number.isFinite(px) ? px : 0;
  const originY = Number.isFinite(py) ? py : 0;
  if (!(width > 0) || !(height > 0)) return [originX + POINTER_GAP, originY - POINTER_GAP];
  // No view size (not expected from ECharts): place the box, skip the confinement.
  if (!(viewWidth > 0) || !(viewHeight > 0)) {
    return [originX + POINTER_GAP, originY - POINTER_GAP - height];
  }

  const column = mark?.axis === "x" ? mark : undefined;
  const row = mark?.axis === "y" ? mark : undefined;
  return [
    placeBeside(originX, width, viewWidth, "after", column),
    placeBeside(originY, height, viewHeight, "before", row),
  ];
}
