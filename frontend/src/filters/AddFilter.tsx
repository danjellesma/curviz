/**
 * The "+ Filter" button and its two-step popover (plan chunk 2.5, §3.2).
 *
 * Step one picks a dimension (or tag key) from `filterDimensionOptions`; step two is the
 * searchable value list from `/api/values`, ranked by cost, with an Include/Exclude
 * switch and checkboxes. The free text is debounced, so typing a word sends one request
 * rather than one per keystroke. Ticked values are merged back in (`mergeSelected`) so a
 * value the current search hides stays visible and can still be unticked.
 *
 * As with `DateRange`, there is no portal and no inline positioning (CSP
 * `default-src 'self'`): the popover is an absolutely positioned sibling inside
 * `.add-filter`, styled entirely by theme.css, and it reuses the date-range popover rules.
 * The draft (dimension, op, ticks, search) lives here and is thrown away on close; the
 * parent only hears about it through `onApply`.
 */
import { useEffect, useId, useRef, useState } from "react";
import type { JSX, KeyboardEvent as ReactKeyboardEvent } from "react";

import { useValues } from "../data/hooks";
import type { FilterOp, GroupKey, Meta } from "../data/source";
import { formatCount, formatMoneyCompact } from "../lib/format";
import { dimensionValueLabel, dimensionValueTitle } from "../overview/labels";
import type { FilterClause } from "../state/url";
import { useDebouncedValue } from "./debounce";
import { filterDimensionOptions, mergeSelected } from "./filterLabels";
import { nextRadioIndex } from "./radio";

export interface AddFilterProps {
  meta: Meta;
  /** A clause to open the popover on, from clicking a chip. `seq` makes a repeat click reopen. */
  editRequest: { clause: FilterClause; seq: number } | null;
  onApply: (clause: FilterClause, previous: FilterClause | null) => void;
}

export function AddFilter({ meta, editRequest, onApply }: AddFilterProps): JSX.Element {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState<GroupKey>("");
  const [op, setOp] = useState<FilterOp>("in");
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query);

  const popoverId = useId();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const firstDimensionRef = useRef<HTMLButtonElement>(null);
  const opRefs = useRef<Array<HTMLButtonElement | null>>([null, null]);
  const searchRef = useRef<HTMLInputElement>(null);
  /** The clause being edited, removed first so the new terms replace it instead of adding a twin. */
  const previousRef = useRef<FilterClause | null>(null);

  const dimensions = filterDimensionOptions(meta);
  const dimensionLabel = dimensions.find((option) => option.key === key)?.label ?? key;

  // Called on every render, as hooks must be: the query itself is enabled only once a
  // dimension is picked, so the picker step passes `""` and asks for nothing.
  const values = useValues(key, debouncedQuery, 100);
  const rows = mergeSelected(values.data?.values ?? [], selected);
  const loading = key !== "" && rows.length === 0 && (values.isLoading || values.isFetching);

  const reset = (): void => {
    setKey("");
    setOp("in");
    setSelected([]);
    setQuery("");
    previousRef.current = null;
  };

  const close = (): void => {
    setOpen(false);
    reset();
    triggerRef.current?.focus();
  };

  // A chip asked to be edited: seed every field from its clause and go straight to the
  // values step. The request object is new per click, so a repeat click reopens.
  useEffect(() => {
    if (!editRequest) return;
    setKey(editRequest.clause.key);
    setOp(editRequest.clause.op);
    setSelected(editRequest.clause.values);
    setQuery("");
    previousRef.current = editRequest.clause;
    setOpen(true);
  }, [editRequest]);

  // Land on the first dimension, or on the search box once a dimension is picked.
  useEffect(() => {
    if (!open) return;
    if (key === "") firstDimensionRef.current?.focus();
    else searchRef.current?.focus();
  }, [open, key]);

  // Escape closes and returns to the trigger; a pointer press anywhere outside the
  // wrapper closes without moving focus. Both live on `document` only while open.
  useEffect(() => {
    if (!open) return;

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      close();
    };

    const onPointerDown = (event: PointerEvent): void => {
      const wrapper = wrapperRef.current;
      if (wrapper && wrapper.contains(event.target as Node)) return;
      setOpen(false);
      reset();
    };

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  const openPicker = (): void => {
    reset();
    setOpen(true);
  };

  const chooseDimension = (next: GroupKey): void => {
    setKey(next);
    setOp("in");
    setSelected([]);
    setQuery("");
    previousRef.current = null;
  };

  const back = (): void => {
    setKey("");
    setOp("in");
    setSelected([]);
    setQuery("");
    previousRef.current = null;
  };

  const moveOp = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number): void => {
    const next = nextRadioIndex(event.key, index, 2);
    if (next === null) return;
    event.preventDefault();
    setOp(next === 0 ? "in" : "not_in");
    opRefs.current[next]?.focus();
  };

  const toggle = (value: string): void => {
    setSelected((current) =>
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value],
    );
  };

  const apply = (): void => {
    if (selected.length === 0) return;
    onApply({ key, op, values: selected }, previousRef.current);
    close();
  };

  return (
    <div className="add-filter" ref={wrapperRef}>
      <button
        type="button"
        className="button add-filter-button"
        title="Add a filter (press f)"
        aria-keyshortcuts="f"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        ref={triggerRef}
        onClick={() => {
          if (open) close();
          else openPicker();
        }}
      >
        + Filter
      </button>

      {open ? (
        <div
          id={popoverId}
          role="dialog"
          aria-label="Add filter"
          className="date-range-popover add-filter-popover"
        >
          {key === "" ? (
            <div className="date-range-presets">
              {dimensions.map((option, index) => (
                <button
                  key={option.key}
                  type="button"
                  className="date-range-option filter-dimension"
                  ref={(node) => {
                    if (index === 0) firstDimensionRef.current = node;
                  }}
                  onClick={() => chooseDimension(option.key)}
                >
                  <span>{option.label}</span>
                  {option.count === undefined ? null : (
                    <span className="filter-dimension-count">{formatCount(option.count)}</span>
                  )}
                </button>
              ))}
            </div>
          ) : (
            <div className="filter-step">
              <button type="button" className="filter-change" onClick={back}>
                ‹ {dimensionLabel}
              </button>

              <input
                type="search"
                className="filter-search"
                aria-label="Search values"
                placeholder="Search values"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                ref={searchRef}
              />

              <div className="filter-op" role="radiogroup" aria-label="Match">
                <button
                  type="button"
                  role="radio"
                  aria-checked={op === "in"}
                  tabIndex={op === "in" ? 0 : -1}
                  className="filter-op-option"
                  ref={(node) => {
                    opRefs.current[0] = node;
                  }}
                  onKeyDown={(event) => moveOp(event, 0)}
                  onClick={() => setOp("in")}
                >
                  Include
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={op === "not_in"}
                  tabIndex={op === "not_in" ? 0 : -1}
                  className="filter-op-option"
                  ref={(node) => {
                    opRefs.current[1] = node;
                  }}
                  onKeyDown={(event) => moveOp(event, 1)}
                  onClick={() => setOp("not_in")}
                >
                  Exclude
                </button>
              </div>

              {values.error ? (
                <p className="filter-empty">{values.error.message}</p>
              ) : loading ? (
                <p className="filter-empty">Loading…</p>
              ) : rows.length === 0 ? (
                <p className="filter-empty">No values match.</p>
              ) : (
                <ul className="filter-values">
                  {rows.map((row) => (
                    <li key={row.value}>
                      <label className="filter-value">
                        <input
                          type="checkbox"
                          checked={selected.includes(row.value)}
                          onChange={() => toggle(row.value)}
                        />
                        <span
                          className="filter-value-name"
                          title={dimensionValueTitle(key, row.value, meta.account_names)}
                        >
                          {dimensionValueLabel(key, row.value, meta.account_names)}
                        </span>
                        <span className="filter-value-cost">
                          {formatMoneyCompact(row.cost, meta.currency)}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}

              {values.data?.more ? (
                <p className="filter-empty">More values match — keep typing to narrow.</p>
              ) : null}

              <div className="date-range-actions">
                <button type="button" className="button" onClick={close}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="button date-range-apply"
                  disabled={selected.length === 0}
                  onClick={apply}
                >
                  Apply
                </button>
              </div>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
