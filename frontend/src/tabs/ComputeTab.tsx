/**
 * The Compute tab: EC2 instance spend by instance type and purchase option.
 *
 * Every query is scoped to EC2 instances by `compute/plan.ts` (service in AmazonEC2,
 * instance_type not in "(none)") and then merged with the global range, measure, filters
 * and toggles through `buildSpec`/`useCostQuery`. Three cards read three grouped queries:
 * the KPI strip (by purchase option), the stacked time series (by the chosen key, top 8
 * over the dataset ranking so colors never move with a filter) and the matrix table
 * (instance type × purchase option).
 */
import { useCallback, useMemo, type ReactElement } from "react";

import { ComputeControls } from "../compute/ComputeControls";
import { ComputeKpiStrip } from "../compute/ComputeKpiStrip";
import { ComputeMatrixCard } from "../compute/ComputeMatrixCard";
import { COMPUTE_GROUP_OPTIONS, togglePurchaseOption } from "../compute/model";
import { buildComputePlan } from "../compute/plan";
import { cardState, queryError, useCostQuery } from "../data/hooks";
import { TimeSeriesCard } from "../explorer/TimeSeriesCard";
import { formatRangeLabel } from "../filters/dateRange";
import { measureLabel } from "../lib/measure";
import { useViewState } from "../state/context";
import { setDimensionFilterValues } from "../state/filters";
import type { ComputeGroupKey } from "../state/url";
import type { TabProps } from "./registry";

export function ComputeTab({ meta }: TabProps): ReactElement {
  const { state, dispatch } = useViewState();
  const plan = useMemo(() => buildComputePlan(state, meta), [state, meta]);

  const kpiQuery = useCostQuery(plan.kpi, plan.scopedState);
  const seriesQuery = useCostQuery(plan.series, plan.scopedState);
  const matrixQuery = useCostQuery(plan.matrix, plan.scopedState);

  const selectGroup = useCallback(
    (groupBy: ComputeGroupKey) => {
      dispatch({ type: "setCompute", compute: { groupBy } });
    },
    [dispatch],
  );

  const togglePurchase = useCallback(
    (option: string) => {
      dispatch({
        type: "replaceFilters",
        filters: togglePurchaseOption(state.filters, option),
      });
    },
    [dispatch, state.filters],
  );

  const applyInstances = useCallback(
    (values: string[]) => {
      dispatch({
        type: "replaceFilters",
        filters: setDimensionFilterValues(state.filters, "instance_type", "in", values),
      });
    },
    [dispatch, state.filters],
  );

  const selectSeries = useCallback(
    (value: string) => {
      dispatch({
        type: "addFilter",
        filter: { key: plan.groupBy, op: "in", values: [value] },
      });
    },
    [dispatch, plan.groupBy],
  );

  const selectInstance = useCallback(
    (instanceType: string) => {
      dispatch({
        type: "addFilter",
        filter: { key: "instance_type", op: "in", values: [instanceType] },
      });
    },
    [dispatch],
  );

  const measure = measureLabel(state.measure);
  const rangeLabel = formatRangeLabel(plan.range.from, plan.range.to);
  const groupLabel =
    COMPUTE_GROUP_OPTIONS.find((option) => option.key === plan.groupBy)?.label.toLowerCase() ??
    plan.groupBy;

  return (
    <>
      <ComputeControls
        meta={meta}
        groupBy={state.compute.groupBy}
        instanceTypes={plan.instanceTypes}
        filters={state.filters}
        onGroupChange={selectGroup}
        onTogglePurchaseOption={togglePurchase}
        onApplyInstanceTypes={applyInstances}
      />

      <p className="hint">Amazon EC2 instance usage only.</p>

      <ComputeKpiStrip
        data={kpiQuery.data}
        currency={meta.currency}
        loading={kpiQuery.isPending}
        error={queryError(kpiQuery)}
      />

      <TimeSeriesCard
        data={seriesQuery.data}
        groupKey={plan.groupBy}
        chartKind="bar"
        granularity={plan.granularity}
        dataZoom={plan.dataZoom}
        currency={meta.currency}
        measure={measure}
        title="EC2 instance spend over time"
        subtitle={`${measure} · EC2 instance spend by ${groupLabel} · ${plan.granularity} · ${rangeLabel}`}
        {...cardState(seriesQuery)}
        onSelect={selectSeries}
      />

      <ComputeMatrixCard
        data={matrixQuery.data}
        currency={meta.currency}
        subtitle={`${measure} · instance type by purchase option · ${rangeLabel}`}
        {...cardState(matrixQuery)}
        onSelect={selectInstance}
      />
    </>
  );
}
