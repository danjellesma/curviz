/**
 * The Explorer tab (plan chunks 3.3 and 3.4): AWS Cost Explorer's core view — one time
 * series of the current selection, grouped by any dimension or tag key, at day/week/month
 * granularity, as a stacked bar, line or stacked area, and below it a pivot table of every
 * value against the periods.
 *
 * The tab owns the controls; `explorer/plan.ts` decides the requests and the effective
 * bucket from the view state, and the two cards ask for them and render the answers.
 *
 * **Two queries.** The chart asks for the top 8 values plus "Other" (colors follow the
 * dataset ranking, §4.2); the pivot table asks for every value of the same grouping and
 * bucket, because a table that hides rows cannot show a share of the whole. Ungrouped, both
 * specs are the same view and React Query answers the two cards from one cache entry.
 *
 * **Default view.** Group by opens on "None (total)". The URL codec's `g` parameter has
 * no default group key (`state/url.ts`), so the Explorer shows the selection's total
 * rather than inventing a dimension the user did not ask for; picking one from the
 * controls writes `g=<key>` and the chart splits into the top 8 values plus Other.
 *
 * Clicking a series or a table row adds an include filter for that value (§chunk 3.3);
 * the card ignores the ungrouped total and the folded "Other".
 */
import { useCallback, useMemo, type ReactElement } from "react";

import { ExplorerChartCard } from "../explorer/ExplorerChartCard";
import { ExplorerControls } from "../explorer/ExplorerControls";
import { PivotTableCard } from "../explorer/PivotTableCard";
import { buildExplorerPlan } from "../explorer/plan";
import { useViewState } from "../state/context";
import type { ChartKind } from "../state/url";
import type { TabProps } from "./registry";

export function ExplorerTab({ meta }: TabProps): ReactElement {
  const { state, dispatch } = useViewState();
  const plan = useMemo(() => buildExplorerPlan(state, meta), [state, meta]);

  const selectGroup = useCallback(
    (key: string | null) => {
      dispatch({
        type: "setExplorer",
        explorer: { groupBy: key === null ? [] : [key] },
      });
    },
    [dispatch],
  );

  const selectGranularity = useCallback(
    (granularity: "day" | "week" | "month") => {
      dispatch({ type: "setExplorer", explorer: { granularity } });
    },
    [dispatch],
  );

  const selectChart = useCallback(
    (chart: ChartKind) => {
      dispatch({ type: "setExplorer", explorer: { chart } });
    },
    [dispatch],
  );

  return (
    <>
      <ExplorerControls
        meta={meta}
        groupKey={plan.groupKey}
        granularity={plan.granularity}
        chart={state.explorer.chart}
        onGroupChange={selectGroup}
        onGranularityChange={selectGranularity}
        onChartChange={selectChart}
      />

      <ExplorerChartCard meta={meta} />
      <PivotTableCard meta={meta} />
    </>
  );
}
