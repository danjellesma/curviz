/**
 * The cost waterfall (plan chunk 6.2): horizontal bars from public on-demand cost to net
 * amortized cost, one row per step. Pure like the other builders.
 *
 * A stacked bar with a transparent base series (the plan's design). Rows read top to bottom,
 * so long step names sit on the axis instead of under it. Colors carry meaning, not rank
 * (§4.2): levels are the neutral gray, a step that adds cost wears `up` and a step that
 * removes cost wears `down`, the same pair the Overview's movers use.
 *
 * Levels can be negative (credits larger than the bill), so a bar is split into a base, a
 * part above zero and a part below it; for any range only the parts it touches are non-zero.
 */
import { formatMoneyCompact, formatMoneySmart, formatPercent, makeAxisMoneyFormatter } from "../lib/format";
import type { WaterfallRow } from "../discounts/waterfall";
import { axisInterval, axisMax } from "./options";
import { escapeHtml, truncateName } from "./tooltip";
import { signedCompactMoney, type OverviewColors } from "./overview";

export interface WaterfallBar {
  /** The invisible spacer from zero to the near end of the bar. */
  base: number;
  /** The part of the bar above zero. */
  above: number;
  /** The part of the bar below zero (zero or negative). */
  below: number;
}

/** Split the span `from`..`to` into its stack parts. */
export function waterfallBar(from: number, to: number): WaterfallBar {
  const low = Math.min(from, to);
  const high = Math.max(from, to);
  if (low >= 0) return { base: low, above: high - low, below: 0 };
  if (high <= 0) return { base: high, above: 0, below: low - high };
  return { base: 0, above: high, below: low };
}

export interface WaterfallInput {
  rows: readonly WaterfallRow[];
  colors: OverviewColors;
  currency?: string;
}

/** The compact label drawn at the end of a bar: signed for a change, plain for a level. */
export function waterfallLabel(row: WaterfallRow, currency?: string): string {
  return row.kind === "total"
    ? formatMoneyCompact(row.value, currency)
    : signedCompactMoney(row.value, currency);
}

export function waterfallColor(row: WaterfallRow, colors: OverviewColors): string {
  if (row.kind === "total") return colors.other;
  return row.value > 0 ? colors.up : colors.down;
}

function signedMoney(value: number, currency?: string): string {
  const text = formatMoneySmart(value, currency);
  return value > 0 ? `+${text}` : text;
}

/** The tooltip body for one row: class-only markup, every value escaped (§4.4). */
export function waterfallTooltipHtml(row: WaterfallRow, currency?: string): string {
  const line = (value: string, name: string): string =>
    `<div class="curviz-tooltip-row">` +
    `<span class="curviz-tooltip-value">${escapeHtml(value)}</span>` +
    `<span class="curviz-tooltip-name">${escapeHtml(name)}</span>` +
    `</div>`;
  const parts = [`<div class="curviz-tooltip-title">${escapeHtml(truncateName(row.label))}</div>`];
  if (row.kind === "total") {
    parts.push(line(formatMoneySmart(row.value, currency), "Amount"));
    if (row.share !== null && row.id !== "on_demand") {
      parts.push(line(formatPercent(row.share), "of public on-demand cost"));
    }
  } else {
    parts.push(line(signedMoney(row.value, currency), "Change"));
    if (row.share !== null) parts.push(line(formatPercent(row.share), "of public on-demand cost"));
    parts.push(line(formatMoneySmart(row.to, currency), "Running total"));
  }
  return parts.join("");
}

export function buildWaterfallOption(input: WaterfallInput): object {
  const { rows, colors, currency } = input;
  const bars = rows.map((row) => waterfallBar(row.from, row.to));
  const highest = Math.max(0, ...bars.map((bar) => bar.base + bar.above));
  const lowest = Math.min(0, ...bars.map((bar) => bar.base + bar.below));
  const maxAbs = Math.max(highest, -lowest);
  const interval = axisInterval(maxAbs);
  const max = axisMax(highest, interval);
  const min = lowest < 0 ? -(axisMax(-lowest, interval) ?? 0) : undefined;
  const axisMoney = makeAxisMoneyFormatter(maxAbs, { interval, currency });

  // A label sits on the part of the bar that is larger, so it never lands in empty space.
  const part = (pick: "above" | "below") => (row: WaterfallRow, bar: WaterfallBar) => {
    const carries = Math.abs(bar[pick]) >= Math.abs(pick === "above" ? bar.below : bar.above);
    return {
      value: bar[pick],
      itemStyle: { color: waterfallColor(row, colors), borderRadius: 0 },
      label: {
        show: carries && Math.abs(bar[pick]) > 0,
        position: pick === "above" ? "right" : "left",
        formatter: waterfallLabel(row, currency),
      },
    };
  };
  const above = part("above");
  const below = part("below");

  const bar = (name: string, data: unknown[], extra: object = {}) => ({
    name,
    type: "bar",
    stack: "waterfall",
    barMaxWidth: 24,
    data,
    ...extra,
  });

  return {
    animation: false,
    // The right inset leaves room for the signed label drawn past the end of a bar.
    grid: { left: 8, right: 72, top: 8, bottom: 8, containLabel: true },
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
      formatter: (params: unknown) => {
        const first = Array.isArray(params) ? (params[0] as { dataIndex?: number }) : undefined;
        const row = first?.dataIndex === undefined ? undefined : rows[first.dataIndex];
        return row ? waterfallTooltipHtml(row, currency) : "";
      },
    },
    xAxis: {
      type: "value",
      scale: false,
      ...(interval > 0 ? { interval } : {}),
      ...(max !== undefined ? { max } : {}),
      ...(min !== undefined ? { min } : {}),
      axisLine: { lineStyle: { color: colors.line } },
      axisLabel: { formatter: axisMoney, color: colors.muted },
      splitLine: { lineStyle: { color: colors.line } },
    },
    yAxis: {
      type: "category",
      inverse: true,
      data: rows.map((row) => row.label),
      axisTick: { show: false },
      axisLine: { lineStyle: { color: colors.line } },
      axisLabel: { hideOverlap: true, color: colors.text, width: 180, overflow: "truncate" },
    },
    series: [
      bar("Base", bars.map((entry) => entry.base), {
        silent: true,
        itemStyle: { color: "transparent", borderColor: "transparent" },
      }),
      bar("Above zero", rows.map((row, index) => above(row, bars[index])), {
        label: { show: true, color: colors.text, fontSize: 11 },
      }),
      bar("Below zero", rows.map((row, index) => below(row, bars[index])), {
        label: { show: true, color: colors.text, fontSize: 11 },
      }),
    ],
  };
}
