/**
 * The ranked checklist of a value picker ("+ Filter", the Compute tab's instance types): the
 * rows with their cost, or the one line that says why there are none.
 */
import type { ReactElement } from "react";

import type { ValueRow } from "../data/source";
import { formatMoneyCompact } from "../lib/format";

export interface ValueChecklistProps {
  rows: readonly ValueRow[];
  selected: readonly string[];
  onToggle: (value: string) => void;
  currency: string;
  loading: boolean;
  error: Error | null;
  /** The line shown when nothing matches the search. */
  emptyText: string;
  /** What the costs cover, shown above the rows. */
  note?: string;
  /** True when the server left out values that match. */
  more: boolean;
  /** How a value reads, when that is not the value itself. */
  labelFor?: (value: string) => string;
  /** Its tooltip, if it needs one. */
  titleFor?: (value: string) => string | undefined;
}

export function ValueChecklist({
  rows,
  selected,
  onToggle,
  currency,
  loading,
  error,
  emptyText,
  note,
  more,
  labelFor = (value) => value,
  titleFor,
}: ValueChecklistProps): ReactElement {
  const message = error ? error.message : loading ? "Loading…" : rows.length === 0 ? emptyText : null;
  return (
    <>
      {message !== null ? (
        <p className="filter-empty">{message}</p>
      ) : (
        <>
          {note ? <p className="filter-values-note">{note}</p> : null}
          <ul className="filter-values">
          {rows.map((row) => (
            <li key={row.value}>
              <label className="filter-value">
                <input
                  type="checkbox"
                  checked={selected.includes(row.value)}
                  onChange={() => onToggle(row.value)}
                />
                <span className="filter-value-name" title={titleFor?.(row.value)}>
                  {labelFor(row.value)}
                </span>
                <span className="filter-value-cost">{formatMoneyCompact(row.cost, currency)}</span>
              </label>
            </li>
          ))}
          </ul>
        </>
      )}

      {more ? (
        <p className="filter-empty">More values match — keep typing to narrow.</p>
      ) : null}
    </>
  );
}
