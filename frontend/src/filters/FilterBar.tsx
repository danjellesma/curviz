/**
 * The global filter row (plan chunk 2.5, §3.2).
 *
 * Left to right: the date range, the cost measure, "+ Filter", a chip per active clause,
 * "Clear all" and the credits/marketplace toggles. The row reads the provider itself; the
 * page only hands it `Meta`. It is one slim row that stays pinned at the top of the window.
 *
 * Editing a chip reopens the picker on that clause. `handleApply` removes the clause
 * being edited before adding the new terms, so a changed value list replaces it instead
 * of leaving two clauses that both apply. `editRequest` carries a `seq` because clicking
 * the same chip twice must reopen the picker: an object with a new identity does that
 * where the clause alone would not.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { JSX } from "react";

import type { Meta } from "../data/source";
import { measureLabel } from "../lib/measure";
import { useViewState } from "../state/context";
import type { FilterClause } from "../state/url";
import { AddFilter } from "./AddFilter";
import { DateRange } from "./DateRange";
import { FilterChips } from "./FilterChips";

export function FilterBar({ meta }: { meta: Meta }): JSX.Element {
  const { state, dispatch } = useViewState();
  const [editRequest, setEditRequest] = useState<{
    clause: FilterClause;
    seq: number;
  } | null>(null);
  const seq = useRef(0);
  const dockRef = useRef<HTMLDivElement>(null);

  // The bar is pinned while the page scrolls (filterBar.css) and grows with its chips, so its
  // height is published for the scroll offset that keeps focused elements out from under it.
  useEffect(() => {
    const dock = dockRef.current;
    if (!dock) return;
    const root = document.documentElement;
    const observer = new ResizeObserver(() => {
      root.style.setProperty("--filter-dock-height", `${dock.offsetHeight}px`);
    });
    observer.observe(dock);
    return () => observer.disconnect();
  }, []);

  const requestEdit = useCallback((clause: FilterClause) => {
    seq.current += 1;
    setEditRequest({ clause, seq: seq.current });
  }, []);

  const handleApply = useCallback(
    (clause: FilterClause, previous: FilterClause | null) => {
      if (previous !== null) {
        dispatch({ type: "removeFilter", key: previous.key, op: previous.op });
      }
      dispatch({ type: "addFilter", filter: clause });
    },
    [dispatch],
  );

  return (
    <div className="filter-dock" ref={dockRef}>
      <section className="card filter-bar" aria-label="Filters">
        <div className="filter filter-date">
          <span className="sr-only">Date range</span>
          <DateRange
            value={state.range}
            onChange={(range) => dispatch({ type: "setRange", range })}
            dateMin={meta.date_min}
            dateMax={meta.date_max}
          />
        </div>

        <label className="filter filter-measure">
          <span className="sr-only">Cost</span>
          <select
            aria-label="Cost measure"
            value={state.measure}
            onChange={(event) => dispatch({ type: "setMeasure", measure: event.target.value })}
          >
            {meta.measures.map((name) => (
              <option key={name} value={name}>
                {measureLabel(name)}
              </option>
            ))}
          </select>
        </label>

        <div className="filter filter-add">
          <span className="sr-only">Filters</span>
          <AddFilter meta={meta} editRequest={editRequest} onApply={handleApply} />
        </div>

        <FilterChips
          clauses={state.filters}
          accountNames={meta.account_names}
          onEdit={requestEdit}
          onRemove={(clause) =>
            dispatch({ type: "removeFilter", key: clause.key, op: clause.op })
          }
        />

        {state.filters.length > 0 ? (
          <button
            type="button"
            className="button filter-clear"
            onClick={() => dispatch({ type: "replaceFilters", filters: [] })}
          >
            Clear all
          </button>
        ) : null}

        <div className="filter filter-checkboxes">
          <span>Include</span>
          <div className="filter-checkbox-row">
            <label className="checkbox">
              <input
                type="checkbox"
                checked={state.includeCredits}
                onChange={(event) =>
                  dispatch({ type: "setToggles", includeCredits: event.target.checked })
                }
              />
              Credits
            </label>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={state.includeMarketplace}
                onChange={(event) =>
                  dispatch({ type: "setToggles", includeMarketplace: event.target.checked })
                }
              />
              Marketplace spend
            </label>
          </div>
        </div>
      </section>
    </div>
  );
}
