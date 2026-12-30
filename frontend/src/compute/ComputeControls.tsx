/**
 * The Compute tab's per-tab controls: Group by, the purchase-option toggle group and the
 * instance-type picker.
 *
 * Group by lives in the URL (`cg`); the toggles and picker read and write the GLOBAL filter
 * clauses for `purchase_option` / `instance_type`, so they show up in the FilterBar and the
 * query string like any other filter. The pure helpers in `compute/model.ts` decide what
 * each toggle means.
 */
import { useId, type ReactElement } from "react";

import { SelectControl } from "../components/SelectControl";
import type { Meta, QuerySpec } from "../data/source";
import type { FilterClause, ComputeGroupKey } from "../state/url";
import { InstanceTypePicker } from "./InstanceTypePicker";
import {
  COMPUTE_GROUP_OPTIONS,
  PURCHASE_OPTIONS,
  activePurchaseOptions,
  selectedInstanceTypes,
} from "./model";

export interface ComputeControlsProps {
  meta: Meta;
  groupBy: ComputeGroupKey;
  /** What the instance-type picker asks for, `ComputePlan.instanceTypes`. */
  instanceTypes: QuerySpec;
  /** The global filter clauses, read to reflect the toggles and picker. */
  filters: FilterClause[];
  onGroupChange: (groupBy: ComputeGroupKey) => void;
  onTogglePurchaseOption: (option: string) => void;
  onApplyInstanceTypes: (values: string[]) => void;
}

export function ComputeControls({
  meta,
  groupBy,
  instanceTypes,
  filters,
  onGroupChange,
  onTogglePurchaseOption,
  onApplyInstanceTypes,
}: ComputeControlsProps): ReactElement {
  const purchaseLabelId = useId();
  const active = new Set(activePurchaseOptions(filters));
  const selected = selectedInstanceTypes(filters);

  return (
    <div className="explorer-controls">
      <SelectControl
        label="Group by"
        value={groupBy}
        options={COMPUTE_GROUP_OPTIONS}
        onChange={onGroupChange}
      />

      <div className="explorer-control compute-purchase-control">
        <span id={purchaseLabelId}>Purchase option</span>
        <div
          className="filter-op compute-toggle-group"
          role="group"
          aria-labelledby={purchaseLabelId}
        >
          {PURCHASE_OPTIONS.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={active.has(option)}
              className="filter-op-option"
              onClick={() => onTogglePurchaseOption(option)}
            >
              {option}
            </button>
          ))}
        </div>
      </div>

      <div className="explorer-control compute-instance-control">
        <span>Instance types</span>
        <InstanceTypePicker
          selected={selected}
          spec={instanceTypes}
          currency={meta.currency}
          onApply={onApplyInstanceTypes}
        />
      </div>
    </div>
  );
}
