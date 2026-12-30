/**
 * The date range button and its popover (plan chunk 2.4, §4.1).
 *
 * A thin controlled component: `dateRange.ts` owns every label and the validation, and
 * the popover (`usePopover`) only holds a draft of the custom span.
 */
import { useEffect, useRef, useState } from "react";
import type { JSX } from "react";

import { Chevron } from "../components/Chevron";
import { CheckIcon } from "../components/Icons";
import { usePopover } from "../components/usePopover";
import { nextRovingIndex } from "../lib/roving";
import { RANGE_PRESETS, resolveRange } from "../state/url";
import type { RangePreset, ViewRange } from "../state/url";
import { presetLabel, rangeLabel, validateCustomRange } from "./dateRange";

export interface DateRangeProps {
  value: ViewRange;
  onChange: (range: ViewRange) => void;
  dateMin?: string | null;
  dateMax?: string | null;
}

export function DateRange({ value, onChange, dateMin, dateMax }: DateRangeProps): JSX.Element {
  const [draft, setDraft] = useState(() => resolveRange(value, dateMax, dateMin));
  const { open, close, rootRef, triggerProps, popoverProps } = usePopover({
    onOpen: () => setDraft(resolveRange(value, dateMax, dateMin)),
  });
  const presetRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const preset: RangePreset | null = "preset" in value ? value.preset : null;
  const isCustom = preset === null;
  const check = validateCustomRange(draft.from, draft.to, dateMin, dateMax);

  // Once open, land on the selected preset, or the first row when the range is custom.
  useEffect(() => {
    if (!open) return;
    const selectedIndex = preset === null ? 0 : RANGE_PRESETS.indexOf(preset);
    const target = presetRefs.current[selectedIndex] ?? presetRefs.current[0];
    target?.focus();
  }, [open]);

  const selectPreset = (next: RangePreset): void => {
    onChange({ preset: next });
    close();
  };

  const applyCustom = (): void => {
    if (!check.ok) return;
    onChange({ from: draft.from, to: draft.to });
    close();
  };

  return (
    <div className="date-range" ref={rootRef}>
      <button
        type="button"
        className="button date-range-button"
        title={preset ? presetLabel(preset) : "Custom range"}
        {...triggerProps}
      >
        <span>{rangeLabel(value, dateMin, dateMax)}</span>
        <span className="date-range-caret" aria-hidden="true">
          <Chevron />
        </span>
      </button>

      {open ? (
        <div {...popoverProps} aria-label="Date range" className="date-range-popover">
          <div role="radiogroup" aria-label="Presets" className="date-range-presets">
            {RANGE_PRESETS.map((option, index) => {
              const selected = preset === option;
              const focusable = isCustom ? index === 0 : selected;
              return (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  tabIndex={focusable ? 0 : -1}
                  className="date-range-option"
                  ref={(node) => {
                    presetRefs.current[index] = node;
                  }}
                  onKeyDown={(event) => {
                    const next = nextRovingIndex(event.key, index, RANGE_PRESETS.length, "both");
                    if (next === null) return;
                    event.preventDefault();
                    presetRefs.current[next]?.focus();
                  }}
                  onClick={() => selectPreset(option)}
                >
                  <span className="date-range-check" aria-hidden="true">
                    {selected ? <CheckIcon /> : null}
                  </span>
                  {presetLabel(option)}
                </button>
              );
            })}
          </div>

          <div className="date-range-custom">
            <h3 className="date-range-custom-heading">
              <span className="date-range-check" aria-hidden="true">
                {isCustom ? <CheckIcon /> : null}
              </span>
              Custom
            </h3>

            <div className="date-range-fields">
              <label className="date-range-field">
                <span>From</span>
                <input
                  type="date"
                  value={draft.from}
                  min={dateMin ?? undefined}
                  max={dateMax ?? undefined}
                  onChange={(event) => setDraft({ ...draft, from: event.target.value })}
                />
              </label>
              <label className="date-range-field">
                <span>To</span>
                <input
                  type="date"
                  value={draft.to}
                  min={dateMin ?? undefined}
                  max={dateMax ?? undefined}
                  onChange={(event) => setDraft({ ...draft, to: event.target.value })}
                />
              </label>
            </div>

            {check.ok ? null : <p className="date-range-reason">{check.reason}</p>}

            <div className="date-range-actions">
              <button type="button" className="button" onClick={() => close()}>
                Cancel
              </button>
              <button
                type="button"
                className="button date-range-apply"
                disabled={!check.ok}
                onClick={applyCustom}
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
