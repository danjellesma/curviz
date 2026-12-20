/**
 * The Explorer's controls row (plan chunk 3.3): Group by, Granularity and Chart.
 *
 * One row of three labelled selects per §3.2 ("per-tab controls sit at the top of that
 * tab's content"). Every choice and label comes from `explorer/controls.ts`; this file
 * only renders the `<select>`s and reports the picked value.
 *
 * Granularity shows the *effective* bucket (the tab passes the resolved day/week/month),
 * so a range that computed "month" from `auto` reads Month. Every pick is an explicit
 * choice, which is what the URL stores; the computed default is restored only by removing
 * the `gran` parameter again.
 */
import type { ReactElement } from "react";

import type { Meta } from "../data/source";
import type { ChartKind } from "../state/url";
import { CHART_OPTIONS, GRANULARITY_OPTIONS, NO_GROUP, groupOptions } from "./controls";

export interface ExplorerControlsProps {
  meta: Meta;
  /** The first group key, or `null` for the ungrouped total. */
  groupKey: string | null;
  /** The bucket the chart actually uses, never `auto`. */
  granularity: "day" | "week" | "month";
  chart: ChartKind;
  /** `null` means "None (total)". */
  onGroupChange: (key: string | null) => void;
  onGranularityChange: (granularity: "day" | "week" | "month") => void;
  onChartChange: (chart: ChartKind) => void;
}

export function ExplorerControls({
  meta,
  groupKey,
  granularity,
  chart,
  onGroupChange,
  onGranularityChange,
  onChartChange,
}: ExplorerControlsProps): ReactElement {
  return (
    <div className="explorer-controls">
      <label className="explorer-control">
        <span>Group by</span>
        <select
          aria-label="Group by"
          value={groupKey ?? NO_GROUP}
          onChange={(event) =>
            onGroupChange(event.target.value === NO_GROUP ? null : event.target.value)
          }
        >
          {groupOptions(meta).map((option) => (
            <option key={option.key} value={option.key}>
              {option.label}
            </option>
          ))}
        </select>
      </label>

      <label className="explorer-control">
        <span>Granularity</span>
        <select
          aria-label="Granularity"
          value={granularity}
          onChange={(event) =>
            onGranularityChange(event.target.value as "day" | "week" | "month")
          }
        >
          {GRANULARITY_OPTIONS.map((option) => (
            <option key={option.key} value={option.key}>
              {option.label}
            </option>
          ))}
        </select>
      </label>

      <label className="explorer-control">
        <span>Chart</span>
        <select
          aria-label="Chart"
          value={chart}
          onChange={(event) => onChartChange(event.target.value as ChartKind)}
        >
          {CHART_OPTIONS.map((option) => (
            <option key={option.key} value={option.key}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
