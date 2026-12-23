/**
 * The single "⋯" menu in a card's header (replaces the old row of export pills).
 *
 * One ghost icon button opens a popover with every export/copy action the card currently
 * offers, built from the contributions registered by `ChartActions` and `TableActions`.
 * A WAI-ARIA menu button: `aria-haspopup`, `aria-expanded`, Escape and click-outside close
 * and refocus the button, Up/Down/Home/End move between the items, and activating an action
 * closes the menu and returns focus to the trigger.
 */
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from "react";

import {
  buildCardMenuEntries,
  focusableMenuEntries,
  mergeCardContributions,
  type CardExportContribution,
} from "./cardMenu";
import { nextMenuIndex } from "./exportMenu";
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
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const items = useRef<Array<HTMLButtonElement | null>>([]);
  const menuId = useId();

  const { chart, table, density, status } = mergeCardContributions(contributions);
  const entries = buildCardMenuEntries(chart, table, density);
  const focusableCount = focusableMenuEntries(entries).length;

  const close = (refocus: boolean): void => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  };

  useEffect(() => {
    if (focusableCount === 0) setOpen(false);
  }, [focusableCount]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event: PointerEvent): void => {
      if (!root.current?.contains(event.target as Node)) close(true);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  useEffect(() => {
    if (open) items.current[0]?.focus();
  }, [open]);

  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      close(true);
      return;
    }
    if (event.key === "Tab") {
      setOpen(false);
      return;
    }
    const current = items.current.slice(0, focusableCount).findIndex(
      (item) => item === document.activeElement,
    );
    const next = nextMenuIndex(event.key, current, focusableCount);
    if (next === null) return;
    event.preventDefault();
    items.current[next]?.focus();
  };

  const onTriggerKey = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === "ArrowDown" && !open) {
      event.preventDefault();
      setOpen(true);
    }
  };

  if (entries.length === 0) return null;

  let focusIndex = 0;

  return (
    <div className="card-export-menu" ref={root}>
      <span className="card-export-status" role="status">
        {status}
      </span>
      <button
        type="button"
        className="card-export-trigger"
        ref={trigger}
        aria-label={`Export ${title}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        title={density ? "Export, copy and row density" : "Export and copy"}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={onTriggerKey}
      >
        <DotsIcon />
      </button>
      {open ? (
        <div
          className="card-export-list"
          role="menu"
          id={menuId}
          aria-label={`Export ${title}`}
          onKeyDown={onMenuKey}
        >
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
            const index = focusIndex;
            focusIndex += 1;
            if (entry.kind === "checkbox") {
              return (
                <button
                  key={entry.id}
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={entry.checked}
                  title={entry.title}
                  ref={(node) => {
                    items.current[index] = node;
                  }}
                  onClick={() => entry.onChange(!entry.checked)}
                >
                  <span className="card-export-check" aria-hidden="true">
                    {entry.checked ? "✓" : ""}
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
                ref={(node) => {
                  items.current[index] = node;
                }}
                onClick={() => {
                  close(true);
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
