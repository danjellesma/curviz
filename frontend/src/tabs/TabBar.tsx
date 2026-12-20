/**
 * The tab bar (plan chunk 2.3, WAI-ARIA tabs pattern).
 *
 * A pure roster: it renders the tabs it is given and reports the one the user picked.
 * The same mechanism drives the keyboard — `nextTabIndex` decides where a key goes, and
 * this component focuses that button and selects it, so arrow keys move focus *and*
 * selection while Tab leaves the bar entirely (roving `tabindex`).
 */
import { useRef } from "react";
import type { KeyboardEvent } from "react";

import type { TabId } from "../state/url";
import { nextTabIndex } from "./keyboard";
import type { TabDefinition } from "./registry";

export interface TabBarProps {
  /** The tabs to show, in order (§3.1). */
  tabs: readonly TabDefinition[];
  active: TabId;
  onSelect: (id: TabId) => void;
}

export function TabBar({ tabs, active, onSelect }: TabBarProps): React.JSX.Element {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const activeIndex = tabs.findIndex((tab) => tab.id === active);

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, from: number): void {
    const next = nextTabIndex(event.key, from, tabs.length);
    if (next === null) return;
    const target = tabs[next];
    if (!target) return;
    event.preventDefault();
    buttons.current[next]?.focus();
    onSelect(target.id);
  }

  return (
    <div className="tab-bar" role="tablist" aria-label="Views">
      {tabs.map((tab, position) => {
        const selected = position === activeIndex;
        return (
          <button
            key={tab.id}
            ref={(element) => {
              buttons.current[position] = element;
            }}
            type="button"
            role="tab"
            id={`tab-${tab.id}`}
            className="tab"
            aria-selected={selected}
            aria-controls={`tabpanel-${tab.id}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onSelect(tab.id)}
            onKeyDown={(event) => handleKeyDown(event, position)}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
