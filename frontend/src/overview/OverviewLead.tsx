/**
 * The Overview headline on the navy header: the total for the selected range with its change,
 * and the smaller numbers beside it. `useKpis` does the arithmetic; this only lays them out.
 */
import type { ReactElement } from "react";

import { deltaClass } from "../components/delta";
import { EmptyState } from "../components/EmptyState";
import type { Meta } from "../data/source";
import {
  formatCount,
  formatDelta,
  formatDeltaSpoken,
  formatMoneyCompact,
  formatMoneyExact,
} from "../lib/format";
import { measureLabel } from "../lib/measure";
import { useViewState } from "../state/context";
import { previousPeriodLabel } from "./kpi";
import { useKpis } from "./KpiRow";

export function OverviewLead({ meta }: { meta: Meta }): ReactElement {
  const { state } = useViewState();
  const { kpis, range, error, dimmed } = useKpis(meta);
  const { currency } = meta;

  if (error) return <EmptyState message="Could not load the headline numbers." hint={error} />;
  if (!kpis) return <div className="loading">Loading…</div>;

  const { delta, forecast } = kpis;
  const days = `${kpis.days} ${kpis.days === 1 ? "day" : "days"} of data`;
  return (
    <div className={dimmed ? "lead is-dimmed" : "lead"}>
      <div className="lead-main">
        <h2 className="lead-label">{measureLabel(state.measure)}</h2>
        <p className="lead-total" title={formatMoneyExact(kpis.total, currency)}>
          {formatMoneyCompact(kpis.total, currency)}
        </p>
        <p className="lead-note">
          <span className={deltaClass(delta.value)}>
            <span aria-hidden="true">{formatDelta(delta.value, delta.percent, { currency })}</span>
            <span className="sr-only">{formatDeltaSpoken(delta.value, delta.percent)}</span>
          </span>{" "}
          against {previousPeriodLabel(range)}
        </p>
      </div>
      <dl className="lead-stats">
        <div>
          <dt>Average per day</dt>
          <dd title={formatMoneyExact(kpis.averagePerDay, currency)}>
            {formatMoneyCompact(kpis.averagePerDay, currency)}
          </dd>
          <dd className="lead-stat-note">{days}</dd>
        </div>
        {forecast ? (
          <div>
            <dt>Run-rate forecast</dt>
            <dd title={formatMoneyExact(forecast.value, currency)}>
              {formatMoneyCompact(forecast.value, currency)}
            </dd>
            <dd className="lead-stat-note">
              {forecast.daysElapsed} of {forecast.daysInMonth} days elapsed
            </dd>
          </div>
        ) : null}
        <div>
          <dt>Services</dt>
          <dd>{formatCount(kpis.servicesWithSpend)}</dd>
          <dd className="lead-stat-note">with spend</dd>
        </div>
      </dl>
    </div>
  );
}
