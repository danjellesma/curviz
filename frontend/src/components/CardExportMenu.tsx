/**
 * The single "⋯" menu in a card's header (replaces the old row of export pills).
 *
 * One ghost icon button opens a popover with every export/copy action the card currently
 * offers, built from the contributions registered by `ChartActions` and `TableActions`.
 * `useMenu` makes it a WAI-ARIA menu button; activating an action closes the menu and returns
 * focus to the button, while a checkbox leaves it open.
 */
import { useEffect, type ReactElement } from "react";

import {
  buildCardMenuEntries,
  focusableMenuEntries,
  mergeCardContributions,
  type CardExportContribution,
} from "./cardMenu";
import { CheckIcon } from "./Icons";
import { useMenu } from "./usePopover";
import "./export.css";

function DotsIcon(): ReactElement {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <circle cx="3" cy="8" r="1.4" fill="currentColor" />
      <circle cx="8" cy="8" r="1.4" fill="currentColor" />
      <circle cx="13" cy="8" r="1.4" fill="currentColor" />
    </svg>
  );
}

export interface CardExportMenuProps {
  /** The card title, used for the trigger's accessible name. */
  title: string;
  /** Contributions from the chart and table actions mounted inside this card. */
  contributions: readonly CardExportContribution[];
}

export function CardExportMenu({
  title,
  contributions,
}: CardExportMenuProps): ReactElement | null {
  const { open, close, rootRef, triggerProps, menuProps } = useMenu();
  const { chart, table, density, status } = mergeCardContributions(contributions);
  const entries = buildCardMenuEntries(chart, table, density);
  const focusableCount = focusableMenuEntries(entries).length;

  // The actions can disappear while the menu is open, e.g. when the card starts loading.
  useEffect(() => {
    if (focusableCount === 0) close(false);
  }, [focusableCount]);

  if (entries.length === 0) return null;

  return (
    <div className="card-export-menu" ref={rootRef}>
      <span className="card-export-status" role="status">
        {status}
      </span>
      <button
        type="button"
        className="card-export-trigger"
        aria-label={`Export ${title}`}
        title={density ? "Export, copy and row density" : "Export and copy"}
        {...triggerProps}
      >
        <DotsIcon />
      </button>
      {open ? (
        <div className="card-export-list" aria-label={`Export ${title}`} {...menuProps}>
          {entries.map((entry) => {
            if (entry.kind === "separator") {
              return (
                <div
                  key={entry.id}
                  className="card-export-separator"
                  role="separator"
                />
              );
            }
            if (entry.kind === "checkbox") {
              return (
                <button
                  key={entry.id}
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={entry.checked}
                  title={entry.title}
                  onClick={() => entry.onChange(!entry.checked)}
                >
                  <span className="card-export-check" aria-hidden="true">
                    {entry.checked ? <CheckIcon /> : null}
                  </span>
                  {entry.label}
                </button>
              );
            }
            return (
              <button
                key={entry.id}
                type="button"
                role="menuitem"
                title={entry.title}
                onClick={() => {
                  close();
                  void entry.onSelect();
                }}
              >
                {entry.label}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
