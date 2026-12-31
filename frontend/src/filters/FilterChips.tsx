/**
 * One chip per active filter clause (plan chunk 2.5, §3.2).
 *
 * Each chip is two sibling buttons — the label opens the clause for editing, the cross
 * removes it — because a button inside a button is invalid. The text and its untruncated
 * `title` twin come from `filterLabels.ts`; the row holds no state and only reports the
 * clause that was clicked. The container stays in the layout even when empty (the CSS
 * gives it no border), so the row's gaps do not shift as filters come and go.
 */
import type { JSX } from "react";

import { CloseIcon } from "../components/Icons";
import type { FilterClause } from "../state/url";
import { filterChipHoverTitle, filterChipLabel } from "./filterLabels";

export interface FilterChipsProps {
  clauses: FilterClause[];
  accountNames?: Record<string, string> | null;
  onEdit: (clause: FilterClause) => void;
  onRemove: (clause: FilterClause) => void;
}

export function FilterChips({
  clauses,
  accountNames,
  onEdit,
  onRemove,
}: FilterChipsProps): JSX.Element {
  return (
    <div className="filter-chips" role="group" aria-label="Active filters">
      {clauses.map((clause, index) => {
        const title = filterChipHoverTitle(clause, accountNames);
        return (
          <span className="chip" key={`${clause.key}~${clause.op}~${index}`}>
            <button
              type="button"
              className="chip-label"
              title={title}
              onClick={() => onEdit(clause)}
            >
              {filterChipLabel(clause, accountNames)}
            </button>
            <button
              type="button"
              className="chip-remove"
              aria-label={`Remove filter ${title}`}
              onClick={() => onRemove(clause)}
            >
              <CloseIcon />
            </button>
          </span>
        );
      })}
    </div>
  );
}
