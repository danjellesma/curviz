/**
 * The Breakdown tab (plan chunk 5.1): composition as a treemap of two dimensions, with
 * drill-down through a breadcrumb.
 *
 * Composition only. `breakdown/plan.ts` resolves the level dimensions and the drill path from
 * the view state and builds the one query; `charts/treemap.ts` builds the tiles. The levels
 * and the path live in the URL (`bl`, `p`), so a reload or a bookmark lands on the same view.
 */
import { useCallback, useMemo, type ReactElement } from "react";

import { BreakdownCard } from "../breakdown/BreakdownCard";
import { BreakdownControls } from "../breakdown/BreakdownControls";
import {
  breadcrumbs,
  buildBreakdownPlan,
  MAX_LEVELS,
  pathAfterLevelChange,
  withLevel,
} from "../breakdown/plan";
import { EmptyState } from "../components/EmptyState";
import { useViewState } from "../state/context";
import type { TabProps } from "./registry";

export function BreakdownTab({ meta }: TabProps): ReactElement {
  const { state, dispatch } = useViewState();
  const plan = useMemo(() => buildBreakdownPlan(state, meta), [state, meta]);

  const setLevel = useCallback(
    (index: number, key: string) => {
      const next = withLevel(plan.dims, index, key);
      dispatch({ type: "setBreakdownLevels", levels: next });
      dispatch({
        type: "setBreakdownPath",
        path: pathAfterLevelChange(plan.dims, next, plan.path),
      });
    },
    [dispatch, plan.dims, plan.path],
  );

  const setPath = useCallback(
    (path: string[]) => dispatch({ type: "setBreakdownPath", path }),
    [dispatch],
  );

  const drill = useCallback(
    (value: string) => setPath([...plan.path, value]),
    [setPath, plan.path],
  );

  if (plan.dims.length < 2) {
    return (
      <EmptyState
        message="The breakdown needs two dimensions to compose."
        hint="This export offers fewer than two dimensions to group by."
      />
    );
  }

  const crumbs = breadcrumbs(meta, plan.dims, plan.path, meta.account_names);
  // Level 3 appears once a drill makes level 2 the top level and a third dimension exists.
  const selects = plan.path.length > 0 ? Math.min(MAX_LEVELS, plan.dims.length) : 2;

  return (
    <>
      <BreakdownControls
        meta={meta}
        dims={plan.dims}
        selects={selects}
        crumbs={crumbs}
        onLevelChange={setLevel}
        onCrumb={setPath}
      />
      <BreakdownCard meta={meta} onDrill={drill} />
    </>
  );
}
