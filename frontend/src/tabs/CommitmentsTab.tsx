/**
 * The Commitments tab (plan chunk 6.3): how well Savings Plans and reservations are used
 * and how much of the eligible on-demand spend they cover.
 *
 * KPI tiles (utilization, coverage, savings), utilization over time per kind, coverage by
 * service and the commitment table, all from one `/api/commitments` answer
 * (`commitments/queries.ts`). The endpoint ignores filters other than service, account and
 * region; the tab says which ones it left out. Every formula lives in `curviz.commitments`.
 */
import { useMemo, type ReactElement } from "react";

import { CommitmentsTableCard } from "../commitments/CommitmentsTableCard";
import { CoverageByServiceCard } from "../commitments/CoverageByServiceCard";
import { UtilizationCard } from "../commitments/UtilizationCard";
import { coverageRows, ignoredFiltersNote } from "../commitments/model";
import { useCommitmentsQuery } from "../commitments/queries";
import { EmptyState } from "../components/EmptyState";
import { StatTile } from "../components/StatTile";
import { cardState } from "../data/hooks";
import { formatRangeLabel } from "../filters/dateRange";
import { useViewState } from "../state/context";
import { resolveRange } from "../state/url";
import type { TabProps } from "./registry";

export function CommitmentsTab({ meta }: TabProps): ReactElement {
  const { state } = useViewState();
  const query = useCommitmentsQuery(meta);
  const data = query.data;
  const { error, dimmed } = cardState(query);

  const rows = useMemo(() => (data ? coverageRows(data) : []), [data]);

  const range = resolveRange(state.range, meta.date_max, meta.date_min);
  const subtitle = formatRangeLabel(range.from, range.to);
  const note = data ? ignoredFiltersNote(data.filters_ignored) : null;
  const emptyText = query.isPending ? "Loading…" : "No commitments in this selection.";
  const currency = data?.currency ?? meta.currency;

  const total = data?.total;
  const tiles = total ? (
    <div className="overview-kpis">
      <StatTile label="Utilization" kind="percent" value={total.utilization} />
      {data.coverage_available ? (
        <StatTile label="Coverage" kind="percent" value={total.coverage} />
      ) : null}
      {data.savings_available ? (
        <StatTile label="Savings" value={total.savings} currency={currency} />
      ) : null}
      {data.savings_available ? (
        <StatTile label="Net savings" value={total.net_savings} currency={currency} />
      ) : null}
      <StatTile label="Unused commitment" value={total.unused_cost} currency={currency} />
    </div>
  ) : null;

  return (
    <>
      {error && !data ? (
        <section className="card">
          <EmptyState message="Could not load the commitments." hint={error} />
        </section>
      ) : null}
      {tiles}
      <p className="hint">
        Utilization: the share of the commitment that usage absorbed. Coverage: on-demand cost
        the commitments covered over that plus eligible on-demand usage left uncovered. Savings:
        on-demand equivalent minus effective cost; net savings also subtract the unused commitment.
        {data && !data.coverage_available
          ? " Coverage and savings need the public on-demand cost column, which this export lacks."
          : ""}
      </p>
      {note ? <p className="hint">{note}</p> : null}

      <div className="overview-grid">
        <UtilizationCard
          data={data}
          subtitle={subtitle}
          emptyText={emptyText}
          error={error}
          dimmed={dimmed}
        />
        <CoverageByServiceCard
          rows={rows}
          currency={currency}
          subtitle={subtitle}
          emptyText={
            data && !data.coverage_available
              ? "Coverage needs the public on-demand cost column."
              : emptyText
          }
          error={error}
          dimmed={dimmed}
        />
        <div className="overview-wide">
          <CommitmentsTableCard
            rows={data?.commitments ?? []}
            more={data?.commitments_more ?? false}
            currency={currency}
            subtitle={subtitle}
            emptyText={emptyText}
            error={error}
            dimmed={dimmed}
          />
        </div>
      </div>
    </>
  );
}
