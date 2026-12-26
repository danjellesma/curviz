/**
 * The tag-coverage bar (plan chunk 5.5, §4.3): one horizontal stacked bar split into
 * tagged and untagged spend, each segment labelled with its compact value and share.
 *
 * Pure like the other builders. Tagged wears series slot 1 and untagged the neutral
 * "Other" gray (§4.2: untagged is the remainder, not a named entity). The 2 px gap between
 * segments is a 1 px surface border on each side, and only the end of the last non-zero
 * segment is rounded (§4.3).
 */
import { formatMoneyCompact, formatPercent } from "../lib/format";
import type { Palette } from "./palette";
import { contrastRatio, parseHex } from "./treemap";

export interface CoverageBarInput {
  tagged: number;
  untagged: number;
  colors: Palette;
  currency?: string;
}

export const TAGGED_LABEL = "Tagged";
export const UNTAGGED_LABEL = "Untagged";

/** Gives Tagged the key of slot 1; Untagged is not ranked, so it gets the "Other" gray. */
export const COVERAGE_TOOLTIP = { ranking: [TAGGED_LABEL] };

/** White or black text, whichever has the higher WCAG contrast on `background`. */
export function coverageLabelColor(background: string): string {
  if (!parseHex(background)) return "#ffffff";
  return contrastRatio(background, "#ffffff") > contrastRatio(background, "#000000")
    ? "#ffffff"
    : "#000000";
}

/** "$1.20K · 82%" for a segment of `total`. */
export function coverageLabel(value: number, total: number, currency?: string): string {
  const share = total > 0 ? formatPercent(value / total) : formatPercent(0);
  return `${formatMoneyCompact(value, currency)} · ${share}`;
}

export function buildCoverageBarOption(input: CoverageBarInput): object {
  const total = input.tagged + input.untagged;
  const segments = [
    { name: TAGGED_LABEL, value: input.tagged, color: input.colors.series[0] },
    { name: UNTAGGED_LABEL, value: input.untagged, color: input.colors.other },
  ];
  const last = segments.reduce((index, segment, slot) => (segment.value > 0 ? slot : index), -1);

  return {
    animation: false,
    grid: { left: 8, right: 16, top: 8, bottom: 8, containLabel: true },
    legend: { show: true, top: 0, type: "scroll", textStyle: { color: input.colors.text } },
    tooltip: { trigger: "item" },
    xAxis: { type: "value", show: false, min: 0, max: total > 0 ? total : 1 },
    yAxis: { type: "category", data: [""], show: false },
    series: segments.map((segment, slot) => ({
      name: segment.name,
      type: "bar",
      stack: "coverage",
      barMaxWidth: 32,
      itemStyle: {
        color: segment.color,
        borderColor: input.colors.surface,
        borderWidth: 1,
        borderRadius: slot === last ? [0, 4, 4, 0] : 0,
      },
      label: {
        show: segment.value > 0,
        position: "inside",
        color: coverageLabelColor(segment.color),
        fontSize: 11,
        formatter: () => coverageLabel(segment.value, total, input.currency),
      },
      data: [{ value: segment.value, share: total > 0 ? segment.value / total : 0 }],
    })),
  };
}
