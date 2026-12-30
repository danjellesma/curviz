/**
 * The KPI row of a report (plan chunk 3.2; `OverviewLead` shows the same numbers on the Overview tab): total for the range with its delta, average per
 * day, the conditional run-rate forecast and the count of services with spend.
 *
 * The numbers are computed by `overview/kpi.ts`; this component only formats them. The
 * count is a plain tile rather than a `StatTile` because `StatTile` formats its value as
 * money, and a service count is not a currency amount.
 */
import { useMemo, type ReactElement } from "react";

import { StatTile } from "../components/StatTile";
import { EmptyState } from "../components/EmptyState";
import { cardState, useSpecQuery } from "../data/hooks";
import { toBreakdown } from "../data/pivot";
import type { Meta } from "../data/source";
import type { DateRange } from "../lib/dates";
import { formatCount, formatMoneyExact } from "../lib/format";
import { useViewState } from "../state/context";
import { computeKpis, type Kpis } from "./kpi";
import { countSpenders } from "./rankings";
import { buildOverviewQueries } from "./specs";

/** The headline numbers for the current view, once both periods have answered. */
export function useKpis(meta: Meta): {
  kpis: Kpis | null;
  range: DateRange;
  error: string | null;
  dimmed: boolean;
} {
  const { state } = useViewState();
  const queries = useMemo(() => buildOverviewQueries(state, meta), [state, meta]);
  const current = useSpecQuery(queries.services);
  const previous = useSpecQuery(queries.previousServices);
  const forecast = useSpecQuery(queries.forecast);
  const kpis = useMemo(() => {
    if (!current.data || !previous.data) return null;
    return computeKpis({
      total: current.data.total.cost,
      previousTotal: previous.data.total.cost,
      range: queries.range,
      dateMin: meta.date_min,
      dateMax: meta.date_max,
      monthToDateCost: forecast.data?.total.cost ?? null,
      servicesWithSpend: countSpenders(toBreakdown(current.data)),
    });
  }, [current.data, previous.data, forecast.data, queries.range, meta]);

  return { kpis, range: queries.range, ...cardState(current, previous) };
}

export function KpiRow({ meta }: { meta: Meta }): ReactElement {
  const { kpis, error } = useKpis(meta);
  const { currency } = meta;
  if (error) {
    return (
      <EmptyState message="Could not load the headline numbers." hint={error} />
    );
  }
  if (!kpis) {
    return <div className="loading">Loading…</div>;
  }

  return (
    <>
      <div className="overview-kpis">
        <StatTile
          label="Total cost"
          value={kpis.total}
          currency={currency}
          delta={kpis.delta}
        />
        <StatTile label="Average per day" value={kpis.averagePerDay} currency={currency} />
        {kpis.forecast ? (
          <StatTile
            label="Run-rate forecast"
            value={kpis.forecast.value}
            currency={currency}
          />
        ) : null}
        <div className="stat-tile">
          <div className="stat-label">Services with spend</div>
          <div className="stat-value" title={`${kpis.servicesWithSpend} services`}>
            {formatCount(kpis.servicesWithSpend)}
          </div>
        </div>
      </div>
      <p className="hint">
        Delta: the previous equal-length period. Average per day:{" "}
        {formatMoneyExact(kpis.averagePerDay, currency)} over {kpis.days}{" "}
        {kpis.days === 1 ? "day" : "days"} of data.
        {kpis.forecast
          ? ` Forecast: ${kpis.forecast.daysElapsed} of ${kpis.forecast.daysInMonth} days elapsed this month.`
          : ""}
      </p>
    </>
  );
}
