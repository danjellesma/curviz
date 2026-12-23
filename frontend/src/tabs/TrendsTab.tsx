/**
 * The Trends tab (plan chunks 5.2 and 5.3): what changed against an earlier period, and
 * how daily cost lays out over the calendar. The movers card and the daily cost calendar
 * are the two cards under the controls.
 *
 * Composition only: `trends/specs.ts` decides the requests, `trends/movers.ts` and
 * `charts/calendar.ts` do the maths, and the two cards render it. The dimension and the
 * comparison live in component state: the URL codec has no parameter for them (`g` belongs
 * to the Explorer), so they reset when the tab is left, as the Tags tab's key does.
 */
import { useMemo, useState, type ReactElement } from "react";

import { cardState, useSpecQuery } from "../data/hooks";
import { clickedRange, formatRangeLabel } from "../filters/dateRange";
import { measureLabel } from "../lib/measure";
import { useViewState } from "../state/context";
import { CalendarCard } from "../trends/CalendarCard";
import { TrendMoversCard } from "../trends/MoversCard";
import { COMPARISON_OPTIONS, availableComparisons, type ComparisonKind } from "../trends/movers";
import { DEFAULT_DIMENSION, buildTrendsQueries, moversChoice } from "../trends/specs";
import type { TabProps } from "./registry";

export function TrendsTab({ meta }: TabProps): ReactElement {
  const { state, dispatch } = useViewState();
  const [chosenDimension, setDimension] = useState<string>(DEFAULT_DIMENSION);
  const [chosenComparison, setComparison] = useState<ComparisonKind>("previous");

  const { options, dimension, comparison } = moversChoice(
    state,
    meta,
    chosenDimension,
    chosenComparison,
  );
  const queries = useMemo(
    () => buildTrendsQueries(state, meta, dimension, comparison),
    [state, meta, dimension, comparison],
  );
  const offered = availableComparisons(queries.range, meta.date_min);
  const daily = useSpecQuery(queries.daily);
  const measure = measureLabel(state.measure);
  const selectDay = (day: string) => {
    const span = { from: day, to: day };
    const range = clickedRange(span, queries.range, meta.date_min, meta.date_max);
    if (range) dispatch({ type: "setRange", range });
  };

  return (
    <>
      <div className="explorer-controls">
        <label className="explorer-control">
          <span>Dimension</span>
          <select
            aria-label="Dimension"
            value={dimension}
            onChange={(event) => setDimension(event.target.value)}
          >
            {options.map((option) => (
              <option key={option.key} value={option.key}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="explorer-control">
          <span>Compare with</span>
          <select
            aria-label="Compare with"
            value={comparison}
            onChange={(event) => setComparison(event.target.value as ComparisonKind)}
          >
            {COMPARISON_OPTIONS.map((option) => (
              <option
                key={option.key}
                value={option.key}
                disabled={option.key !== "previous" && !offered.includes(option.key)}
              >
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <TrendMoversCard meta={meta} dimension={dimension} comparison={comparison} interactive />

      <CalendarCard
        data={daily.data}
        span={queries.calendarSpan}
        dataMin={meta.date_min}
        dataMax={meta.date_max}
        capped={queries.calendarCapped}
        currency={meta.currency}
        measure={measure}
        subtitle={`${measure} · per day · ${formatRangeLabel(queries.calendarSpan.from, queries.calendarSpan.to)}`}
        onSelectDay={selectDay}
        emptyText="No daily spend for this selection."
        {...cardState(daily)}
      />
    </>
  );
}
