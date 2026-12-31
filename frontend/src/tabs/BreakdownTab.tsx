/**
 * The Breakdown tab: composition as a treemap of up to three dimensions, two at a time, with
 * drill-down through a breadcrumb.
 *
 * Composition only. `breakdown/plan.ts` resolves the level dimensions and the drill path from
 * the view state and builds the one query; `charts/treemap.ts` builds the tiles. The levels
 * and the path live in the URL (`bl`, `p`), so a reload or a bookmark lands on the same view.
 * An opened "Other" is local state: it names no real value, so it stays out of the URL, and it
 * closes when anything else about the view changes.
 */
import { useCallback, useMemo, useState, type ReactElement } from "react";

import { BreakdownCard } from "../breakdown/BreakdownCard";
import { BreakdownControls } from "../breakdown/BreakdownControls";
import {
  breadcrumbs,
  buildBreakdownPlan,
  MAX_LEVELS,
  otherScope,
  pathAfterLevelChange,
  withLevel,
  type Crumb,
} from "../breakdown/plan";
import { EmptyState } from "../components/EmptyState";
import { useViewState } from "../state/context";
import type { TabProps } from "./registry";

export function BreakdownTab({ meta }: TabProps): ReactElement {
  const { state, dispatch } = useViewState();
  const plan = useMemo(() => buildBreakdownPlan(state, meta), [state, meta]);

  const scope = otherScope(plan);
  const [other, setOther] = useState({ scope, depth: 0 });
  // Reset while rendering, so no frame shows the new view with the old "Other" open.
  if (other.scope !== scope) setOther({ scope, depth: 0 });
  const otherDepth = other.scope === scope ? other.depth : 0;
  const openOther = useCallback(
    () => setOther((current) => ({ ...current, depth: current.depth + 1 })),
    [],
  );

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

  const goToCrumb = useCallback(
    (crumb: Crumb) => {
      setOther((current) => ({ ...current, depth: crumb.other ?? 0 }));
      // Going back out of "Other" leaves the path as it is: no new history entry.
      if (crumb.path.length !== plan.path.length) setPath(crumb.path);
    },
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

  const crumbs = breadcrumbs(meta, plan.dims, plan.path, meta.account_names, otherDepth);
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
        onCrumb={goToCrumb}
      />
      <BreakdownCard
        meta={meta}
        onDrill={drill}
        otherDepth={otherDepth}
        onOpenOther={openOther}
      />
    </>
  );
}
