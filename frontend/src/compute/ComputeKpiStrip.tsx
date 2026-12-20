/**
 * The Compute tab's KPI strip: total EC2 instance spend plus one tile per purchase option
 * with its amount and share of that total, from the single grouped query in
 * `compute/plan.ts`.
 *
 * `compute/model.ts` does the arithmetic; this component only formats the tiles, in the
 * Overview KPI row's style.
 */
import { useMemo, type ReactElement } from "react";

import { EmptyState } from "../components/EmptyState";
import { StatTile } from "../components/StatTile";
import type { QueryResult } from "../data/source";
import { formatPercent } from "../lib/format";
import { buildPurchaseKpi } from "./model";

export interface ComputeKpiStripProps {
  data: QueryResult | undefined;
  currency: string;
  /** True while the first result has not arrived yet. */
  loading: boolean;
  error?: string | null;
}

export function ComputeKpiStrip({
  data,
  currency,
  loading,
  error,
}: ComputeKpiStripProps): ReactElement {
  const kpi = useMemo(() => (data ? buildPurchaseKpi(data) : null), [data]);

  if (error) {
    return <EmptyState message="Could not load EC2 instance spend." hint={error} />;
  }
  if (!kpi) {
    return (
      <div className="loading">
        {loading ? "Loading…" : "Nothing to show for this selection."}
      </div>
    );
  }

  return (
    <div className="overview-kpis">
      <StatTile label="EC2 instance spend" value={kpi.total} currency={currency} />
      {kpi.options.map((option) => (
        <StatTile
          key={option.name}
          label={`${option.name} · ${formatPercent(option.share)}`}
          value={option.cost}
          currency={currency}
        />
      ))}
    </div>
  );
}
