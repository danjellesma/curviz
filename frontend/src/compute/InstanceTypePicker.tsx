/**
 * The Compute tab's instance-type picker: a searchable popover over `/api/values`, writing
 * the global `instance_type` filter clause (so it also appears in the FilterBar and URL).
 *
 * The interaction mirrors `filters/AddFilter.tsx`: a debounced search, a ranked checklist
 * that keeps already-ticked values visible (`mergeSelected`), Cancel/Apply, Escape and
 * outside-click closing. "(none)" is left out because the Compute tab's scope excludes it.
 */
import { useState, type ReactElement } from "react";

import { Chevron } from "../components/Chevron";
import { usePopover } from "../components/usePopover";
import { useValues } from "../data/hooks";
import { mergeSelected } from "../filters/filterLabels";
import { ValueChecklist } from "../filters/ValueChecklist";
import { useDebouncedValue } from "../filters/debounce";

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
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<string[]>([]);
  const debouncedQuery = useDebouncedValue(query);

  const { open, close, rootRef, triggerProps, popoverProps } = usePopover({
    onOpen: () => {
      setDraft([...selected]);
      setQuery("");
    },
  });

  const values = useValues(open ? "instance_type" : "", debouncedQuery, SEARCH_LIMIT);
  const rows = mergeSelected(values.data?.values ?? [], draft).filter(
    (row) => row.value !== NONE_VALUE,
  );
  const loading =
    open && rows.length === 0 && (values.isLoading || values.isFetching);

  const toggle = (value: string): void => {
    setDraft((current) =>
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value],
    );
  };

  const apply = (): void => {
    onApply(draft);
    close();
  };

  const label = triggerLabel(selected);
  const title =
    selected.length === 0 ? "All instance types" : `Instance types: ${selected.join(", ")}`;

  return (
    <div className="add-filter" ref={rootRef}>
      <button
        type="button"
        className="button add-filter-button compute-picker-trigger"
        aria-label="Instance types"
        title={title}
        {...triggerProps}
      >
        <span className="compute-picker-label">{label}</span>
        <span className="date-range-caret" aria-hidden="true">
          <Chevron />
        </span>
      </button>

      {open ? (
        <div
          {...popoverProps}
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

            <ValueChecklist
              rows={rows}
              selected={draft}
              onToggle={toggle}
              currency={currency}
              loading={loading}
              error={values.error}
              emptyText="No instance types match."
              more={values.data?.more ?? false}
            />

            <div className="date-range-actions">
              <button type="button" className="button" onClick={() => close()}>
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
