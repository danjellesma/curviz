/**
 * The Explorer's controls row (plan chunk 3.3): Group by, Granularity and Chart.
 *
 * One row of three labelled selects per §3.2 ("per-tab controls sit at the top of that
 * tab's content"). Every choice and label comes from `explorer/controls.ts`; this file
 * only renders the dropdowns and reports the picked value.
 *
 * Granularity shows the *effective* bucket (the tab passes the resolved day/week/month),
 * so a range that computed "month" from `auto` reads Month. Every pick is an explicit
 * choice, which is what the URL stores; the computed default is restored only by removing
 * the `gran` parameter again.
 */
import type { ReactElement } from "react";

import { SelectControl } from "../components/SelectControl";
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
      <SelectControl
        label="Group by"
        value={groupKey ?? NO_GROUP}
        options={groupOptions(meta)}
        onChange={(key) => onGroupChange(key === NO_GROUP ? null : key)}
      />
      <SelectControl
        label="Granularity"
        value={granularity}
        options={GRANULARITY_OPTIONS}
        onChange={onGranularityChange}
      />
      <SelectControl label="Chart" value={chart} options={CHART_OPTIONS} onChange={onChartChange} />
    </div>
  );
}
