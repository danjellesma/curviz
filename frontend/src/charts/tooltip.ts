/**
 * Chart tooltips (docs/CONVENTIONS.md §4.4).
 *
 * Two pure functions, so everything that decides what a tooltip says and where it sits can be
 * unit-tested without a DOM:
 *
 * - `tooltipHtml(params, ctx)` builds the markup. Class-only, every piece of data escaped: the
 *   page's `default-src 'self'` CSP blocks ECharts' own tooltip markup, which is inline-styled.
 * - `tooltipPosition(point, params, el, rect, size)` is the ECharts `position` callback: 16 px
 *   right of and above the pointer, flipped and confined so the box never leaves the chart and
 *   never sits over the hovered column.
 */

import {
  formatMoneySmart,
  formatPercent,
  formatPeriod,
  type PeriodGranularity,
} from "../lib/format";
import { SERIES_SLOTS } from "./palette";

/** Rows shown before the rest folds into "+N more"; the top 9 plus that line makes 10. */
export const MAX_ROWS = 10;

/** Names are cut after this many characters (ellipsis included); the table keeps the full name. */
export const NAME_LIMIT = 40;

/** Distance between the pointer and the box, in pixels. */
export const POINTER_GAP = 16;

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
}

interface TooltipRow {
  name: string;
  value: number;
}

export function escapeHtml(value: string): string {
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

/** The `curviz-key-N` slot for a series name, or "other" past the eighth slot. */
function keySlot(name: string, ranking: string[]): string {
  if (name === "Other") return "other";
  const index = ranking.indexOf(name);
  if (index < 0 || index >= SERIES_SLOTS) return "other";
  return String(index + 1);
}

/** A tooltip param's value as a number: plain, [x, y] pair, or `{value}` data item. */
function toNumber(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (Array.isArray(value)) return toNumber(value[value.length - 1]);
  if (value && typeof value === "object" && "value" in value) {
    return toNumber((value as { value: unknown }).value);
  }
  return 0;
}

function titleFor(param: TooltipParam | undefined, ctx: TooltipContext): string {
  if (!param) return "";
  const raw = param.axisValue ?? param.axisValueLabel ?? param.name ?? "";
  const text = String(raw);
  if (ctx.granularity && /^\d{4}-\d{2}-\d{2}/.test(text)) {
    return formatPeriod(text, ctx.granularity, {
      locale: ctx.locale,
      spansMultipleYears: ctx.spansMultipleYears ?? false,
    });
  }
  return text;
}

function moneyRow(row: TooltipRow, ctx: TooltipContext, share: number | null): string {
  const money = formatMoneySmart(row.value, ctx.currency, ctx.locale);
  const slot = keySlot(row.name, ctx.ranking ?? []);
  const label = ctx.labelFor ? ctx.labelFor(row.name) : row.name;
  const shareHtml =
    share === null
      ? ""
      : `<span class="curviz-tooltip-share">${escapeHtml(formatPercent(share, ctx.locale))}</span>`;
  return (
    `<div class="curviz-tooltip-row">` +
    `<span class="curviz-key curviz-key-${slot}"></span>` +
    `<span class="curviz-tooltip-value">${escapeHtml(money)}</span>` +
    `<span class="curviz-tooltip-name">${escapeHtml(truncateName(label))}</span>` +
    shareHtml +
    `</div>`
  );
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
  const title = escapeHtml(
    itemTrigger ? String(items[0].name ?? "") : titleFor(items[0], ctx),
  );

  const rows: TooltipRow[] = items
    .map((item) => ({
      name: (itemTrigger ? (item.seriesName ?? "") : (item.seriesName ?? item.name ?? "")) || "",
      value: toNumber(item.value),
    }))
    .filter((row) => row.value !== 0)
    .sort((a, b) => b.value - a.value);

  const total = rows.reduce((sum, row) => sum + row.value, 0);
  // More than ten rows: show the top nine and fold the rest into one line, so the box keeps its
  // ten-line height instead of growing with the number of series (§4.4).
  const capped = rows.length > MAX_ROWS;
  const shown = capped ? rows.slice(0, MAX_ROWS - 1) : rows;
  const folded = capped ? rows.slice(MAX_ROWS - 1) : [];

  const parts: string[] = [`<div class="curviz-tooltip-title">${title}</div>`];

  if (rows.length === 0) {
    parts.push(`<div class="curviz-tooltip-row"><span class="curviz-tooltip-name">—</span></div>`);
    return parts.join("");
  }

  const share = (value: number): number | null =>
    ctx.shares && total !== 0 ? value / total : null;

  for (const row of shown) parts.push(moneyRow(row, ctx, share(row.value)));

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

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/**
 * Where to put the box (§4.4): 16 px right of and 16 px above the pointer, flipped to the left
 * when it would cross the right edge and below when it would cross the top, then confined to the
 * view. When it fits on neither side of the pointer, it is pushed to the far edge, which keeps
 * the hovered column visible whenever the box is narrower than half the view.
 *
 * Signature matches ECharts' `position` callback; `params`, `el` and `rect` are accepted and
 * ignored so it can be passed straight through.
 */
export function tooltipPosition(
  point: [number, number] | { x: number; y: number },
  _params?: unknown,
  _el?: unknown,
  _rect?: unknown,
  size?: TooltipBoxSize,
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

  let y = originY - POINTER_GAP - height;
  if (y < 0) y = originY + POINTER_GAP;
  y = clamp(y, 0, viewHeight - height);

  const right = originX + POINTER_GAP;
  const left = originX - POINTER_GAP - width;
  let x: number;
  if (right + width <= viewWidth) x = right;
  else if (left >= 0) x = left;
  // Neither side has room: put the box on the far side of the pointer.
  else x = originX <= viewWidth / 2 ? viewWidth - width : 0;
  x = clamp(x, 0, viewWidth - width);

  return [x, y];
}
