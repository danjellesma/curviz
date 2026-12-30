/**
 * The Compute tab's instance-type picker: a searchable popover that writes the global
 * `instance_type` filter clause (so it also appears in the FilterBar and URL).
 *
 * It looks and closes like `filters/AddFilter.tsx`, but lists only what the tab can show: the
 * types and costs come from the tab's own scoped query (`ComputePlan.instanceTypes`), which
 * is sent when the popover opens and searched in the browser.
 */
import { useState, type ReactElement } from "react";

import { Chevron } from "../components/Chevron";
import { usePopover } from "../components/usePopover";
import { useSpecQuery } from "../data/hooks";
import type { QuerySpec } from "../data/source";
import { ValueChecklist } from "../filters/ValueChecklist";
import { instanceTypeChoices } from "./model";

export interface InstanceTypePickerProps {
  /** The instance types kept by the current global filter clause. */
  selected: string[];
  /** `ComputePlan.instanceTypes`. */
  spec: QuerySpec;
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
  spec,
  currency,
  onApply,
}: InstanceTypePickerProps): ReactElement {
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<string[]>([]);

  const { open, close, rootRef, triggerProps, popoverProps } = usePopover({
    onOpen: () => {
      setDraft([...selected]);
      setQuery("");
    },
  });

  const types = useSpecQuery(open ? spec : null);
  const { rows, more } = instanceTypeChoices(types.data, query, draft);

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
              loading={rows.length === 0 && types.isFetching}
              error={types.error}
              emptyText="No instance types match."
              more={more}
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
