/**
 * The Compute tab's instance-type picker: a searchable popover over `/api/values`, writing
 * the global `instance_type` filter clause (so it also appears in the FilterBar and URL).
 *
 * The interaction mirrors `filters/AddFilter.tsx`: a debounced search, a ranked checklist
 * that keeps already-ticked values visible (`mergeSelected`), Cancel/Apply, Escape and
 * outside-click closing. "(none)" is left out because the Compute tab's scope excludes it.
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";

import { Chevron } from "../components/Chevron";
import { useValues } from "../data/hooks";
import { mergeSelected } from "../filters/filterLabels";
import { useDebouncedValue } from "../filters/debounce";
import { formatMoneyCompact } from "../lib/format";

const SEARCH_LIMIT = 100;
const NONE_VALUE = "(none)";

export interface InstanceTypePickerProps {
  /** The instance types kept by the current global filter clause. */
  selected: string[];
  currency: string;
  onApply: (values: string[]) => void;
}

function triggerLabel(selected: readonly string[]): string {
  if (selected.length === 0) return "All instance types";
  if (selected.length === 1) return selected[0];
  return `${selected[0]} +${selected.length - 1}`;
}

export function InstanceTypePicker({
  selected,
  currency,
  onApply,
}: InstanceTypePickerProps): ReactElement {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<string[]>([]);
  const debouncedQuery = useDebouncedValue(query);

  const popoverId = useId();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const values = useValues(open ? "instance_type" : "", debouncedQuery, SEARCH_LIMIT);
  const rows = mergeSelected(values.data?.values ?? [], draft).filter(
    (row) => row.value !== NONE_VALUE,
  );
  const loading =
    open && rows.length === 0 && (values.isLoading || values.isFetching);

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    const onPointerDown = (event: PointerEvent): void => {
      const wrapper = wrapperRef.current;
      if (wrapper && wrapper.contains(event.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  const openPicker = (): void => {
    setDraft([...selected]);
    setQuery("");
    setOpen(true);
  };

  const close = (): void => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  const toggle = (value: string): void => {
    setDraft((current) =>
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value],
    );
  };

  const apply = (): void => {
    onApply(draft);
    setOpen(false);
  };

  const label = triggerLabel(selected);
  const title =
    selected.length === 0 ? "All instance types" : `Instance types: ${selected.join(", ")}`;

  return (
    <div className="add-filter" ref={wrapperRef}>
      <button
        type="button"
        className="button add-filter-button compute-picker-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        aria-label="Instance types"
        title={title}
        ref={triggerRef}
        onClick={() => {
          if (open) close();
          else openPicker();
        }}
      >
        <span className="compute-picker-label">{label}</span>
        <span className="date-range-caret" aria-hidden="true">
          <Chevron />
        </span>
      </button>

      {open ? (
        <div
          id={popoverId}
          role="dialog"
          aria-label="Choose instance types"
          className="date-range-popover add-filter-popover"
        >
          <div className="filter-step">
            <input
              type="search"
              className="filter-search"
              aria-label="Search instance types"
              placeholder="Search instance types"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />

            {values.error ? (
              <p className="filter-empty">{values.error.message}</p>
            ) : loading ? (
              <p className="filter-empty">Loading…</p>
            ) : rows.length === 0 ? (
              <p className="filter-empty">No instance types match.</p>
            ) : (
              <ul className="filter-values">
                {rows.map((row) => (
                  <li key={row.value}>
                    <label className="filter-value">
                      <input
                        type="checkbox"
                        checked={draft.includes(row.value)}
                        onChange={() => toggle(row.value)}
                      />
                      <span className="filter-value-name">{row.value}</span>
                      <span className="filter-value-cost">
                        {formatMoneyCompact(row.cost, currency)}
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
              <button type="button" className="button date-range-apply" onClick={apply}>
                Apply
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
