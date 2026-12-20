/**
 * Option builders for the Commitments tab (plan chunk 6.3, §4.3, §4.4).
 *
 * Pure, like the other builders in this folder: colors, labels and numbers come in through
 * the input. Both charts use a 0-100% value axis (a ratio is not money, so the money axis
 * helpers do not apply) and carry their own tooltip, because the shared one formats every
 * value as money.
 *
 * - `buildUtilizationOption`: one line per commitment kind. A kind wears a fixed palette
 *   slot (Savings Plans 1, Reservations 2), so it keeps its color when the other is absent.
 * - `buildCoverageByServiceOption`: horizontal bars, one per service, each labelled with its
 *   percent. All bars share one color: the bar length is the measure, not an entity.
 */
import { spansYears } from "../lib/dates";
import type { CommitmentKind } from "../data/source";
import { formatMoneySmart, formatPercent, formatPeriod } from "../lib/format";
import type { PeriodGranularity } from "../lib/format";
import { symbolVisible } from "./timeSeries";
import type { Palette } from "./palette";
import { escapeHtml, truncateName } from "./tooltip";

/** The tooltip slot (`curviz-key-N`) and palette index of each kind. */
export const KIND_SLOT: Record<CommitmentKind, number> = { savings_plan: 1, reservation: 2 };

/** Axis ticks every quarter, so the labels read 0%, 25%, 50%, 75%, 100%. */
const PERCENT_AXIS = { type: "value", min: 0, max: 1, interval: 0.25 } as const;

/** "0%", "25%", "100%": the axis ticks are whole quarters, so no decimals ("0.0%"). */
export function axisPercent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

export interface UtilizationLineInput {
  kind: CommitmentKind;
  /** Display name, e.g. "Savings Plans". */
  name: string;
  /** One value per period, 0..1; `null` leaves a gap. */
  values: (number | null)[];
}

export interface UtilizationInput {
  /** ISO dates, axis order. */
  periods: string[];
  lines: UtilizationLineInput[];
  colors: Palette;
  granularity: PeriodGranularity;
}

interface AxisParam {
  seriesName?: string;
  axisValue?: unknown;
  value?: unknown;
}

function ratio(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Tooltip markup for the utilization lines: the period, then one percent row per kind. */
export function utilizationTooltipHtml(
  params: unknown,
  input: Pick<UtilizationInput, "granularity" | "periods" | "lines">,
): string {
  const items = (Array.isArray(params) ? params : [params]) as AxisParam[];
  const first = items[0];
  if (!first) return "";
  const raw = String(first.axisValue ?? "");
  const title = /^\d{4}-\d{2}-\d{2}/.test(raw)
    ? formatPeriod(raw, input.granularity, { spansMultipleYears: spansYears(input.periods) })
    : raw;
  const parts = [`<div class="curviz-tooltip-title">${escapeHtml(title)}</div>`];
  for (const item of items) {
    const line = input.lines.find((entry) => entry.name === item.seriesName);
    const value = ratio(item.value);
    const slot = line ? KIND_SLOT[line.kind] : "other";
    parts.push(
      `<div class="curviz-tooltip-row">` +
        `<span class="curviz-key curviz-key-${slot}"></span>` +
        `<span class="curviz-tooltip-value">${escapeHtml(value === null ? "—" : formatPercent(value))}</span>` +
        `<span class="curviz-tooltip-name">${escapeHtml(truncateName(item.seriesName ?? ""))}</span>` +
        `</div>`,
    );
  }
  return parts.join("");
}

export function buildUtilizationOption(input: UtilizationInput): object {
  const legend = input.lines.length >= 2;
  const multiYear = spansYears(input.periods);
  return {
    animation: false,
    grid: { left: 12, right: 24, top: legend ? 48 : 12, bottom: 12, containLabel: true },
    legend: { show: legend, top: 0, type: "scroll", textStyle: { color: input.colors.text } },
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "line" },
      formatter: (params: unknown) => utilizationTooltipHtml(params, input),
    },
    xAxis: {
      type: "category",
      data: [...input.periods],
      boundaryGap: true,
      axisTick: { show: false },
      axisLine: { lineStyle: { color: input.colors.line } },
      axisLabel: {
        hideOverlap: true,
        rotate: 0,
        // Pushed down so the first week label clears the y-axis "0%" label.
        margin: 14,
        color: input.colors.muted,
        formatter: (value: string) =>
          formatPeriod(value, input.granularity, { spansMultipleYears: multiYear }),
      },
    },
    yAxis: {
      ...PERCENT_AXIS,
      axisLine: { lineStyle: { color: input.colors.line } },
      axisLabel: { formatter: axisPercent, color: input.colors.muted },
      splitLine: { lineStyle: { color: input.colors.line } },
    },
    series: input.lines.map((line) => {
      const color = input.colors.series[KIND_SLOT[line.kind] - 1] ?? input.colors.other;
      return {
        name: line.name,
        type: "line",
        lineStyle: { width: 2, color },
        itemStyle: { color },
        symbol: "circle",
        symbolSize: 6,
        showSymbol: symbolVisible(line.values.map((value) => value ?? 0)),
        connectNulls: false,
        data: [...line.values],
      };
    }),
  };
}

export interface CoverageBarEntry {
  service: string;
  /** 0..1. */
  coverage: number;
  covered: number;
  eligible: number | null;
}

export interface CoverageByServiceInput {
  /** Display order, top first. */
  entries: CoverageBarEntry[];
  colors: Palette;
  currency?: string;
}

/** Tooltip markup for one service bar: the service, its coverage and the two money figures. */
export function coverageTooltipHtml(entry: CoverageBarEntry, currency?: string): string {
  const row = (name: string, value: string, slot?: number): string =>
    `<div class="curviz-tooltip-row">` +
    (slot ? `<span class="curviz-key curviz-key-${slot}"></span>` : "") +
    `<span class="curviz-tooltip-value">${escapeHtml(value)}</span>` +
    `<span class="curviz-tooltip-name">${escapeHtml(name)}</span>` +
    `</div>`;
  return (
    `<div class="curviz-tooltip-title">${escapeHtml(truncateName(entry.service))}</div>` +
    row("Coverage", formatPercent(entry.coverage), 1) +
    row("Covered (on demand)", formatMoneySmart(entry.covered, currency)) +
    row(
      "Not covered",
      entry.eligible === null ? "—" : formatMoneySmart(entry.eligible, currency),
    )
  );
}

export function buildCoverageByServiceOption(input: CoverageByServiceInput): object {
  const color = input.colors.series[0];
  return {
    animation: false,
    grid: { left: 8, right: 48, top: 8, bottom: 8, containLabel: true },
    tooltip: {
      trigger: "item",
      formatter: (params: unknown) => {
        const index = (params as { dataIndex?: number }).dataIndex ?? -1;
        const entry = input.entries[index];
        return entry ? coverageTooltipHtml(entry, input.currency) : "";
      },
    },
    xAxis: {
      ...PERCENT_AXIS,
      axisLine: { lineStyle: { color: input.colors.line } },
      axisLabel: { formatter: axisPercent, color: input.colors.muted },
      splitLine: { lineStyle: { color: input.colors.line } },
    },
    yAxis: {
      type: "category",
      inverse: true,
      data: input.entries.map((entry) => entry.service),
      axisTick: { show: false },
      axisLine: { lineStyle: { color: input.colors.line } },
      axisLabel: { hideOverlap: true, color: input.colors.muted },
    },
    series: [
      {
        name: "Coverage",
        type: "bar",
        barMaxWidth: 32,
        itemStyle: { color, borderRadius: [0, 4, 4, 0] },
        data: input.entries.map((entry) => entry.coverage),
        label: {
          show: true,
          position: "right",
          color: input.colors.text,
          fontSize: 11,
          formatter: (params: unknown) => {
            const value = ratio((params as { value?: unknown }).value);
            return value === null ? "" : formatPercent(value);
          },
        },
      },
    ],
  };
}
