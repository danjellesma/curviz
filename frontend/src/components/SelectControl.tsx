/** One labelled dropdown in a controls row (`.explorer-controls` or a report block's settings). */
import type { ReactElement } from "react";

export interface SelectOption<T extends string = string> {
  key: T;
  label: string;
  disabled?: boolean;
}

export interface SelectControlProps<T extends string> {
  /** The text above the dropdown. */
  label: string;
  /** The accessible name, when it says more than `label`. */
  name?: string;
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
}

export function SelectControl<T extends string>({
  label,
  name = label,
  value,
  options,
  onChange,
}: SelectControlProps<T>): ReactElement {
  return (
    <label className="explorer-control">
      <span>{label}</span>
      <select
        aria-label={name}
        value={value}
        onChange={(event) => onChange(event.target.value as T)}
      >
        {options.map((option) => (
          <option key={option.key} value={option.key} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
