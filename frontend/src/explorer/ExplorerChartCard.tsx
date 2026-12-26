/** The Explorer's chart of the current view: the time series `explorer/plan.ts` decides on. */
import { useCallback, useMemo, type ReactElement } from "react";

import { cardState, useCostQuery } from "../data/hooks";
import type { Meta } from "../data/source";
import { formatRangeLabel } from "../filters/dateRange";
import { measureLabel } from "../lib/measure";
import { useViewState } from "../state/context";
import { granularityLabel, groupLabel } from "./controls";
import { buildExplorerPlan } from "./plan";
import { TimeSeriesCard } from "./TimeSeriesCard";

export interface ExplorerChartCardProps {
  meta: Meta;
  title?: string;
  /** False for a printable report block: no click-to-filter. */
  interactive?: boolean;
}

export function ExplorerChartCard({
  meta,
  title,
  interactive = true,
}: ExplorerChartCardProps): ReactElement {
  const { state, dispatch } = useViewState();
  const plan = useMemo(() => buildExplorerPlan(state, meta), [state, meta]);
  const query = useCostQuery(plan.partial);
  const measure = measureLabel(state.measure);

  const select = useCallback(
    (value: string) => {
      if (plan.groupKey === null) return;
      dispatch({ type: "addFilter", filter: { key: plan.groupKey, op: "in", values: [value] } });
    },
    [dispatch, plan.groupKey],
  );

  return (
    <TimeSeriesCard
      title={title}
      data={query.data}
      groupKey={plan.groupKey}
      chartKind={state.explorer.chart}
      granularity={plan.granularity}
      dataZoom={plan.dataZoom}
      currency={meta.currency}
      measure={measure}
      subtitle={[
        measure,
        groupLabel(plan.groupKey),
        granularityLabel(plan.granularity).toLowerCase(),
        formatRangeLabel(plan.range.from, plan.range.to),
      ].join(" · ")}
      onSelect={interactive ? select : undefined}
      {...cardState(query)}
    />
  );
}
