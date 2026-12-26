/**
 * The Breakdown tab's treemap (plan chunk 5.1, §4.2, §4.3, §4.4).
 *
 * Pure, like `charts/overview.ts`: the flat query rows, the dataset ranking, the palette and
 * the label function come in, a tile tree and an ECharts option go out, so the node Vitest
 * suite covers every decision without ECharts. The rules it encodes:
 *
 * - **Only positive spend is a tile.** A rectangle cannot have a negative area, so credits and
 *   refunds are left out of the tree and returned in `excluded`; the card words them in a note
 *   and keeps them in the table.
 * - **At most 8 top-level tiles and 12 children per parent.** The rest fold into one gray
 *   "Other" tile (§4.2). The folded top-level tile has no children and no value to drill into;
 *   the tab opens it instead, by drawing `leavesInOther` with this same builder.
 * - **Color follows the entity.** A top-level tile wears `colorFor(value, ranking)`, the slot of
 *   its value in the dataset ranking; its children wear lighter tints of that color, so a
 *   filter that removes entities does not repaint the rest. A named value past the slots wears
 *   one of `neutralShades`, chosen by its place in the same ranking, so only "Other" is
 *   Other's gray.
 * - **Text never wears a series color.** Each label is the better-contrasting of two fixed
 *   text colors on its tile (`labelColorFor`).
 * - **Drilling is ours.** ECharts' own zoom-on-click, roam and breadcrumb are all off; every
 *   tile (children included) carries the raw value of its top-level ancestor in `drill`, and
 *   the card turns a click into a path change.
 *
 * The tile height is not set here: the card passes the `tree` height class to `Chart` (§4.3).
 */
import { formatMoneyCompact, formatMoneySmart, formatPercent } from "../lib/format";
import { colorFor, SERIES_SLOTS, type Palette } from "./palette";
import { escapeHtml, truncateName } from "./tooltip";

/** Top-level tiles before the rest fold into "Other" (§4.2: at most 8 named series). */
export const TOP_TILES = 8;

/** Children per top-level tile before the rest fold into "Other". */
export const CHILD_TILES = 12;

/** The folded tile's name, the same word every other chart uses. */
export const OTHER_TILE = "Other";

/** Tiles below this share of the total are too small to fit their labels. */
export const TREEMAP_MIN_LABEL_SHARE = 0.012;

/** Whether a tile of `value` out of `total` is big enough to show its label. */
export function treemapLabelVisible(value: number, total: number): boolean {
  if (!Number.isFinite(value) || !Number.isFinite(total) || total <= 0 || value <= 0) return false;
  return value / total >= TREEMAP_MIN_LABEL_SHARE;
}

/** Label colors on a tile: white or the light theme's text color, whichever contrasts more. */
export const LABEL_LIGHT = "#ffffff";
export const LABEL_DARK = "#1d232b";

/** One query row: the raw group values (outermost first) and their cost. */
export interface TreemapLeaf {
  keys: string[];
  cost: number;
}

/** A leaf that cannot be a tile, with its path as the labels show it. */
export interface ExcludedLeaf {
  path: string[];
  cost: number;
}

/** One ECharts treemap data item, with the extra fields the tooltip and the click read. */
export interface TreemapNode {
  name: string;
  value: number;
  /** Labels from the top-level tile down to this one. */
  path: string[];
  /** Raw value of the top-level ancestor, or `null` for the folded "Other" (no real value). */
  drill: string | null;
  /** The `curviz-key-N` suffix of the top-level entity: `1`..`8` or `other`. */
  slot: string;
  itemStyle: { color: string; borderColor?: string; borderWidth?: number };
  label: { color: string; show: boolean };
  /** The header over a tile's children sits on the page, not on a tile: page text color. */
  upperLabel: { color: string; show: boolean };
  children?: TreemapNode[];
}

export interface TreemapInput {
  leaves: readonly TreemapLeaf[];
  /** Dataset-wide ranking of the top-level values, so a tile keeps its entity's color. */
  ranking: readonly string[];
  colors: Palette;
  /** How a raw value is shown at a level (0 = top), e.g. an account as "name (id)". */
  labelFor: (level: number, raw: string) => string;
}

export interface TreemapTree {
  nodes: TreemapNode[];
  /** Sum of the tiles: the positive spend, the denominator of every share. */
  total: number;
  /** Non-positive leaves, most negative first. */
  excluded: ExcludedLeaf[];
}

// ---------------------------------------------------------------------------
// Color helpers.
// ---------------------------------------------------------------------------

/** `#rgb` or `#rrggbb` as `[r, g, b]` (0..255), or `null` for anything else. */
export function parseHex(color: string): [number, number, number] | null {
  const text = color.trim();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(text);
  if (short) return [short[1], short[2], short[3]].map((digit) => parseInt(digit + digit, 16)) as [number, number, number];
  const long = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(text);
  if (long) return [long[1], long[2], long[3]].map((pair) => parseInt(pair, 16)) as [number, number, number];
  return null;
}

/** WCAG relative luminance of a hex color; 0 for one that does not parse. */
export function luminance(color: string): number {
  const rgb = parseHex(color);
  if (!rgb) return 0;
  const [r, g, b] = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two hex colors (1..21). */
export function contrastRatio(a: string, b: string): number {
  const first = luminance(a);
  const second = luminance(b);
  const [light, dark] = first >= second ? [first, second] : [second, first];
  return (light + 0.05) / (dark + 0.05);
}

/** White or dark text, whichever has the higher contrast on `background`. */
export function labelColorFor(background: string): string {
  if (!parseHex(background)) return LABEL_DARK;
  return contrastRatio(background, LABEL_LIGHT) > contrastRatio(background, LABEL_DARK)
    ? LABEL_LIGHT
    : LABEL_DARK;
}

function toHex(channels: readonly number[]): string {
  return `#${channels.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

/** `color` moved `amount` (0..1) of the way to `target`; unchanged when either is not hex. */
export function mix(color: string, target: string, amount: number): string {
  const from = parseHex(color);
  const to = parseHex(target);
  if (!from || !to) return color;
  const t = Math.min(Math.max(amount, 0), 1);
  return toHex(from.map((channel, index) => Math.round(channel + (to[index] - channel) * t)));
}

/** `color` moved `amount` (0..1) of the way to white; unchanged when it is not a hex color. */
export function tint(color: string, amount: number): string {
  return mix(color, "#ffffff", amount);
}

/** Each further child is a step lighter than the one before it, up to this much. */
const MAX_TINT = 0.36;
const TINT_STEP = 0.06;

/** The tint of the n-th child (0 = the parent's own color). */
export function childTint(index: number): number {
  return Math.min(Math.max(index, 0) * TINT_STEP, MAX_TINT);
}

/** The `curviz-key-N` suffix of a top-level value: its dataset slot, else `other`. */
export function slotFor(raw: string, ranking: readonly string[]): string {
  const index = ranking.indexOf(raw);
  return index < 0 || index >= SERIES_SLOTS ? "other" : String(index + 1);
}

/** How far each neutral sits from Other's gray toward the surface; neighbours differ most. */
const NEUTRAL_STEPS = [0.42, 0.72, 0.57, 0.84];

/**
 * The fills of named values without a color slot: Other's gray moved toward the surface, in a
 * cool and a warm version (red and blue swapped), so none is Other's gray or a series color.
 * They stay on the surface's side of the gray, which keeps every label at 4.5:1 or better.
 */
export function neutralShades(colors: Palette): string[] {
  const rgb = parseHex(colors.other);
  const warm = rgb ? toHex([...rgb].reverse()) : colors.other;
  return [colors.other, warm].flatMap((gray) =>
    NEUTRAL_STEPS.map((step) => mix(gray, colors.surface, step)),
  );
}

/** The neutral of `raw`: by its place in the dataset ranking, or by its name when unranked. */
export function neutralFor(raw: string, ranking: readonly string[], colors: Palette): string {
  const shades = neutralShades(colors);
  const index = ranking.indexOf(raw);
  const key =
    index >= 0
      ? Math.max(index - SERIES_SLOTS, 0)
      : Array.from(raw).reduce((sum, char) => (sum * 31 + (char.codePointAt(0) ?? 0)) % 65521, 7);
  return shades[key % shades.length];
}

// ---------------------------------------------------------------------------
// The tile tree.
// ---------------------------------------------------------------------------

function byValueDesc<T extends { value: number; name: string }>(a: T, b: T): number {
  if (b.value !== a.value) return b.value - a.value;
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}

interface Bucket {
  raw: string;
  value: number;
  children: Map<string, number>;
}

function node(
  textColor: string,
  name: string,
  value: number,
  path: string[],
  drill: string | null,
  slot: string,
  color: string,
  total: number,
): TreemapNode {
  const text = labelColorFor(color);
  const show = treemapLabelVisible(value, total);
  return {
    name,
    value,
    path,
    drill,
    slot,
    itemStyle: { color },
    label: { color: text, show },
    upperLabel: { color: textColor, show },
  };
}

/** Positive spend grouped by the first key and then the second, largest first, unfolded. */
function rankedBuckets(
  leaves: readonly TreemapLeaf[],
  labelFor: TreemapInput["labelFor"],
): (Bucket & { name: string })[] {
  const buckets = new Map<string, Bucket>();
  for (const leaf of leaves) {
    if (!isTile(leaf)) continue;
    const [first, second] = leaf.keys;
    let bucket = buckets.get(first);
    if (!bucket) {
      bucket = { raw: first, value: 0, children: new Map() };
      buckets.set(first, bucket);
    }
    bucket.value += leaf.cost;
    if (second !== undefined) {
      bucket.children.set(second, (bucket.children.get(second) ?? 0) + leaf.cost);
    }
  }
  return [...buckets.values()]
    .map((bucket) => ({ ...bucket, name: labelFor(0, bucket.raw) }))
    .sort(byValueDesc);
}

function isTile(leaf: TreemapLeaf): boolean {
  return leaf.cost > 0 && Number.isFinite(leaf.cost);
}

/**
 * The leaves behind the top-level "Other" once it has been opened `depth` times: every row,
 * credits included, of the values past the first `depth * TOP_TILES`. A value with no positive
 * spend was never part of the tile, so it is not here either. `depth` 0 is all of `leaves`.
 */
export function leavesInOther<T extends TreemapLeaf>(
  leaves: readonly T[],
  labelFor: TreemapInput["labelFor"],
  depth: number,
): T[] {
  if (depth <= 0) return [...leaves];
  const inside = new Set(
    rankedBuckets(leaves, labelFor)
      .slice(depth * TOP_TILES)
      .map((bucket) => bucket.raw),
  );
  return leaves.filter((leaf) => inside.has(leaf.keys[0]));
}

/** Whether the tree has a folded top-level "Other" (a value really named that is not one). */
export function hasFoldedOther(nodes: readonly TreemapNode[]): boolean {
  return nodes.some((tile) => tile.drill === null);
}

/**
 * The tile tree of `leaves`: positive spend grouped by the first key, then by the second.
 * A leaf with one key gives a flat list of tiles. Rows with the same keys add up.
 */
export function buildTreemapTree(input: TreemapInput): TreemapTree {
  const { colors, ranking, labelFor } = input;
  const excluded: ExcludedLeaf[] = input.leaves
    .filter((leaf) => !isTile(leaf))
    .map((leaf) => ({
      path: leaf.keys.map((raw, level) => labelFor(level, raw)),
      cost: leaf.cost,
    }))
    .sort((a, b) => a.cost - b.cost);

  const ordered = rankedBuckets(input.leaves, labelFor);
  const total = ordered.reduce((sum, bucket) => sum + bucket.value, 0);
  const kept = ordered.slice(0, TOP_TILES);
  const folded = ordered.slice(TOP_TILES);

  const nodes: TreemapNode[] = kept.map((bucket) => {
    const slot = slotFor(bucket.raw, ranking);
    const neutral = slot === "other";
    const color = neutral
      ? neutralFor(bucket.raw, ranking, colors)
      : colorFor(bucket.raw, [...ranking], colors);
    // A neutral is close to the surface, so its tiles get an outline. Only leaf tiles: on a
    // parent, ECharts would paint the header and the gaps in the border color.
    const outlined = (tile: TreemapNode): TreemapNode =>
      neutral
        ? { ...tile, itemStyle: { ...tile.itemStyle, borderColor: colors.other, borderWidth: 1 } }
        : tile;
    const top = node(
      colors.text,
      bucket.name,
      bucket.value,
      [bucket.name],
      bucket.raw,
      slot,
      color,
      total,
    );
    if (bucket.children.size === 0) return outlined(top);

    const children = [...bucket.children]
      .map(([raw, value]) => ({ raw, value, name: labelFor(1, raw) }))
      .sort(byValueDesc);
    const shown = children.slice(0, CHILD_TILES);
    const rest = children.slice(CHILD_TILES);
    top.children = shown.map((child, index) =>
      outlined(
        node(
          colors.text,
          child.name,
          child.value,
          [bucket.name, child.name],
          bucket.raw,
          slot,
          // Toward the surface for a neutral, so in dark mode it never nears Other's gray.
          mix(color, neutral ? colors.surface : "#ffffff", childTint(index)),
          total,
        ),
      ),
    );
    if (rest.length > 0) {
      const value = rest.reduce((sum, child) => sum + child.value, 0);
      top.children.push(
        node(
          colors.text,
          OTHER_TILE,
          value,
          [bucket.name, OTHER_TILE],
          bucket.raw,
          slot,
          colors.other,
          total,
        ),
      );
    }
    return top;
  });

  if (folded.length > 0) {
    const value = folded.reduce((sum, bucket) => sum + bucket.value, 0);
    nodes.push(
      node(colors.text, OTHER_TILE, value, [OTHER_TILE], null, "other", colors.other, total),
    );
  }

  return { nodes, total, excluded };
}

// ---------------------------------------------------------------------------
// Tooltip and option.
// ---------------------------------------------------------------------------

export interface TreemapTooltipContext {
  currency?: string;
  /** The tiles' total, the denominator of the share. */
  total: number;
}

/** What the tooltip reads of an ECharts treemap param: the node's own data item. */
interface TreemapParam {
  name?: string;
  value?: unknown;
  data?: Partial<TreemapNode>;
}

/**
 * The §4.4 item tooltip: the path as the title, then one row with the entity key, the value
 * first in bold (`formatMoneySmart`), the name and the share of the tiles' total. Class-only
 * markup; every piece of text passes `escapeHtml`.
 */
export function treemapTooltipHtml(params: unknown, ctx: TreemapTooltipContext): string {
  const param = (params ?? {}) as TreemapParam;
  const data = param.data ?? {};
  // The series' virtual root (a gap between tiles) has neither a data item nor a name.
  if (!Array.isArray(param.data?.path) && !param.name) return "";
  const name = data.name ?? param.name ?? "";
  const path = data.path && data.path.length > 0 ? data.path : [name];
  const raw = data.value ?? param.value;
  const value = typeof raw === "number" && Number.isFinite(raw) ? raw : 0;
  const slot = data.slot ?? "other";
  const share = ctx.total > 0 ? value / ctx.total : null;

  const shareHtml =
    share === null
      ? ""
      : `<span class="curviz-tooltip-share">${escapeHtml(formatPercent(share))}</span>`;
  return (
    `<div class="curviz-tooltip-title">${escapeHtml(truncateName(path.join(" › "), 80))}</div>` +
    `<div class="curviz-tooltip-row">` +
    `<span class="curviz-key curviz-key-${escapeHtml(slot)}"></span>` +
    `<span class="curviz-tooltip-value">${escapeHtml(formatMoneySmart(value, ctx.currency))}</span>` +
    `<span class="curviz-tooltip-name">${escapeHtml(truncateName(name))}</span>` +
    shareHtml +
    `</div>`
  );
}

export interface TreemapOptionInput {
  nodes: TreemapNode[];
  total: number;
  colors: Palette;
  currency?: string;
}

/**
 * The treemap option. Zoom, roam, the built-in breadcrumb and animation are off; tiles are
 * separated by 2 px of surface; the label is the name over the compact value and ECharts
 * truncates it to the tile, so a tile too small for text stays blank (§4.3).
 */
export function buildTreemapOption(input: TreemapOptionInput): object {
  const { colors, currency } = input;
  const tileValue = (params: unknown): number => {
    const { value } = (params ?? {}) as { value?: unknown };
    return typeof value === "number" ? value : 0;
  };
  const tileText = (params: unknown): [string, string] => {
    const { name } = (params ?? {}) as { name?: string };
    return [name ?? "", formatMoneyCompact(tileValue(params), currency)];
  };
  const border = { borderColor: colors.surface, borderWidth: 0, gapWidth: 2 };
  return {
    animation: false,
    tooltip: {
      trigger: "item",
      formatter: (params: unknown) =>
        treemapTooltipHtml(params, { currency, total: input.total }),
    },
    series: [
      {
        type: "treemap",
        roam: false,
        nodeClick: false,
        breadcrumb: { show: false },
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
        squareRatio: 1,
        itemStyle: border,
        label: {
          show: true,
          position: "insideTopLeft",
          overflow: "truncate",
          fontSize: 12,
          lineHeight: 16,
          formatter: (params: unknown) => {
            if (!treemapLabelVisible(tileValue(params), input.total)) return "";
            const [name, money] = tileText(params);
            return `${name}\n${money}`;
          },
        },
        // `levels[0]` is the series' virtual root (no header, or it would show a bare total);
        // `levels[1]` is the top-level tiles, whose header names them over their children.
        upperLabel: { show: false },
        levels: [
          { itemStyle: { ...border, gapWidth: 3 } },
          {
            itemStyle: { ...border, gapWidth: 1 },
            upperLabel: {
              show: true,
              height: 22,
              position: "insideLeft",
              overflow: "truncate",
              fontSize: 12,
              fontWeight: 600,
              formatter: (params: unknown) => {
                if (!treemapLabelVisible(tileValue(params), input.total)) return "";
                const [name, money] = tileText(params);
                return `${name}  ${money}`;
              },
            },
          },
        ],
        data: input.nodes,
      },
    ],
  };
}

/** How many excluded leaves the note names before "and N more". */
export const NOTE_LEAVES = 3;

/**
 * The note under the chart for spend a tile cannot show, or `null` when there is none:
 * the biggest negatives by path and amount, then a count of the rest.
 */
export function excludedNote(
  excluded: readonly ExcludedLeaf[],
  currency?: string,
): string | null {
  if (excluded.length === 0) return null;
  const named = excluded
    .slice(0, NOTE_LEAVES)
    .map((leaf) => `${leaf.path.join(" › ")} ${formatMoneySmart(leaf.cost, currency)}`)
    .join(", ");
  const more = excluded.length - NOTE_LEAVES;
  return (
    `Tiles and their totals leave out zero and negative spend, such as credits: ${named}` +
    `${more > 0 ? `, and ${more} more` : ""}. The table includes them.`
  );
}
